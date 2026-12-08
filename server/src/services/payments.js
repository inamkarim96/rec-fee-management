import { writeAudit } from '../audit.js';
import {
  HttpError,
  formatPaisa,
  getSetting,
  nextCounter,
  nowIso,
  padNumber,
  periodOf,
  todayPKT,
} from '../util.js';
import {
  assertStudentClassAtDate,
  ensureStudentObligations,
  expectedThrough,
  paidThrough,
  paymentStatusFor,
  studentFinancials,
} from './fees.js';
import { sessionForDate } from './sessions.js';

export const PAYMENT_METHODS = ['cash', 'bank', 'online', 'other'];

function methodLabel(method) {
  return { cash: 'Cash', bank: 'Bank Transfer', online: 'Online', other: 'Other' }[method] ?? method;
}

function nextDocumentNumber(db, type, paymentDate) {
  const year = paymentDate.slice(0, 4);
  const seq = nextCounter(db, `${type}_${year}`);
  if (type === 'txn') {
    const prefix = getSetting(db, 'transaction_prefix', 'TXN');
    return `${prefix}-${year}-${padNumber(seq)}`;
  }
  const prefix = getSetting(db, 'receipt_prefix', 'RCP');
  return `${prefix}-${year}-${padNumber(seq)}`;
}

function organizationName(db) {
  return getSetting(db, 'org_name', 'REC Islamabad (JK)');
}

function getPaymentRow(db, id) {
  return db
    .prepare(
      `SELECT p.*, s.name AS student_name, s.registration_no, s.father_name,
              c.name AS class_name, sess.name AS session_name, u.full_name AS entered_by_name,
              r.id AS receipt_id, r.receipt_no, r.status AS receipt_status,
              rev.reason AS reversal_reason, rev.created_at AS reversal_created_at,
              ru.full_name AS reversed_by_name,
              repl.id AS replacement_id, repl.transaction_no AS replacement_transaction_no
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       LEFT JOIN academic_sessions sess ON sess.id = p.session_id
       JOIN users u ON u.id = p.entered_by
       LEFT JOIN receipts r ON r.payment_id = p.id
       LEFT JOIN payment_reversals rev ON rev.payment_id = p.id
       LEFT JOIN users ru ON ru.id = rev.reversed_by
       LEFT JOIN payment_corrections pc ON pc.original_payment_id = p.id
       LEFT JOIN payments repl ON repl.id = pc.replacement_payment_id
       WHERE p.id = ?`,
    )
    .get(id);
}

export function serializePayment(row) {
  if (!row) return null;
  return {
    id: row.id,
    transactionNo: row.transaction_no,
    studentId: row.student_id,
    studentName: row.student_name,
    registrationNo: row.registration_no,
    fatherName: row.father_name,
    classId: row.class_id,
    className: row.class_name,
    sessionId: row.session_id ?? null,
    sessionName: row.session_name ?? null,
    paymentDate: row.payment_date,
    amountPaisa: row.amount_paisa,
    amount: formatPaisa(row.amount_paisa, { symbol: true }),
    method: row.method,
    methodLabel: methodLabel(row.method),
    reference: row.reference,
    remarks: row.remarks,
    status: row.status,
    enteredBy: row.entered_by,
    enteredByName: row.entered_by_name,
    createdAt: row.created_at,
    reversedAt: row.reversed_at,
    reversalReason: row.reversal_reason ?? null,
    reversalCreatedAt: row.reversal_created_at ?? null,
    reversedByName: row.reversed_by_name ?? null,
    replacesPaymentId: row.replaces_payment_id ?? null,
    replacementId: row.replacement_id ?? null,
    replacementTransactionNo: row.replacement_transaction_no ?? null,
    receiptId: row.receipt_id ?? null,
    receiptNo: row.receipt_no ?? null,
    receiptStatus: row.receipt_status ?? null,
  };
}

export function getPayment(db, id) {
  const row = getPaymentRow(db, id);
  if (!row) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  return serializePayment(row);
}

export function getReceipt(db, idOrNo) {
  const row = db
    .prepare(
      `SELECT r.*, p.transaction_no, p.status AS payment_status, p.reversed_at,
              s.name AS student_name, s.registration_no, s.father_name,
              c.name AS class_name, u.full_name AS entered_by_name
       FROM receipts r
       JOIN payments p ON p.id = r.payment_id
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       JOIN users u ON u.id = p.entered_by
       WHERE r.id = ? OR r.receipt_no = ?`,
    )
    .get(String(idOrNo), String(idOrNo));
  if (!row) throw new HttpError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found.');
  return {
    id: row.id,
    receiptNo: row.receipt_no,
    paymentId: row.payment_id,
    transactionNo: row.transaction_no,
    status: row.status,
    paymentStatus: row.payment_status,
    createdAt: row.created_at,
    snapshot: JSON.parse(row.snapshot),
    studentName: row.student_name,
    registrationNo: row.registration_no,
    fatherName: row.father_name,
    className: row.class_name,
    enteredByName: row.entered_by_name,
  };
}

function validateStudentAndClass(db, { studentId, classId, paymentDate }) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  const klass = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
  if (paymentDate > todayPKT()) {
    throw new HttpError(422, 'FUTURE_PAYMENT_DATE', 'Payment date cannot be in the future.');
  }
  if (paymentDate < student.admission_date) {
    throw new HttpError(
      422,
      'BEFORE_ADMISSION',
      `Payment date is before the student's admission date (${student.admission_date}).`,
    );
  }
  const check = assertStudentClassAtDate(db, studentId, classId, paymentDate);
  if (!check.ok) {
    throw new HttpError(422, 'CLASS_MISMATCH', check.message, {
      actualClass: check.actualClass ?? null,
    });
  }
  return { student, klass };
}

function findExistingByIdempotencyKey(db, key) {
  if (!key) return null;
  return db
    .prepare(
      `SELECT p.id, r.id AS receipt_id FROM payments p
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.idempotency_key = ?`,
    )
    .get(key);
}

function findPossibleDuplicate(db, { studentId, amountPaisa, paymentDate, method }) {
  const since = new Date(Date.now() - 120 * 1000).toISOString();
  return db
    .prepare(
      `SELECT p.*, r.receipt_no FROM payments p
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.student_id = ? AND p.amount_paisa = ? AND p.payment_date = ?
         AND p.method = ? AND p.status = 'posted' AND p.created_at >= ?
       ORDER BY p.id DESC LIMIT 1`,
    )
    .get(studentId, amountPaisa, paymentDate, method, since);
}

/**
 * Insert a payment + receipt + audit row. Caller must wrap in a transaction.
 */
function insertPaymentCore(db, data, user, { replacesPaymentId = null } = {}) {
  const { student, klass } = data;
  const ts = nowIso();
  const transactionNo = nextDocumentNumber(db, 'txn', data.paymentDate);
  const receiptNo = nextDocumentNumber(db, 'receipt', data.paymentDate);

  const expectedToDatePaisa = expectedThrough(db, student.id, periodOf(data.paymentDate));
  const paidBeforePaisa = paidThrough(db, student.id, data.paymentDate);
  const previousBalancePaisa = expectedToDatePaisa - paidBeforePaisa;
  const remainingBalancePaisa = previousBalancePaisa - data.amountPaisa;
  const totalPaidToDatePaisa = paidBeforePaisa + data.amountPaisa;
  const session = sessionForDate(db, data.paymentDate);

  const result = db
    .prepare(
      `INSERT INTO payments
        (transaction_no, student_id, class_id, session_id, payment_date, amount_paisa, method,
         reference, remarks, status, idempotency_key, entered_by, created_at, replaces_payment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)`,
    )
    .run(
      transactionNo,
      student.id,
      klass.id,
      session?.id ?? null,
      data.paymentDate,
      data.amountPaisa,
      data.method,
      data.reference || null,
      data.remarks || null,
      data.idempotencyKey || null,
      user.id,
      ts,
      replacesPaymentId,
    );
  const paymentId = Number(result.lastInsertRowid);

  const snapshot = {
    organizationName: organizationName(db),
    receiptNo,
    transactionNo,
    studentName: student.name,
    registrationNo: student.registration_no,
    fatherName: student.father_name,
    className: klass.name,
    sessionName: session?.name ?? null,
    paymentDate: data.paymentDate,
    amountPaisa: data.amountPaisa,
    method: data.method,
    methodLabel: methodLabel(data.method),
    reference: data.reference || null,
    remarks: data.remarks || null,
    previousBalancePaisa,
    remainingBalancePaisa,
    expectedToDatePaisa,
    totalPaidToDatePaisa,
    accountantName: user.fullName,
    generatedAt: ts,
    status: 'active',
    voidReason: null,
    voidedAt: null,
    replacesReceiptNo: data.replacesReceiptNo || null,
  };

  const receiptResult = db
    .prepare(
      `INSERT INTO receipts (receipt_no, payment_id, snapshot, status, created_at)
       VALUES (?, ?, ?, 'active', ?)`,
    )
    .run(receiptNo, paymentId, JSON.stringify(snapshot), ts);

  writeAudit(db, {
    user,
    action: replacesPaymentId ? 'payment.correct' : 'payment.create',
    entityType: 'payment',
    entityId: paymentId,
    newValues: {
      transactionNo,
      receiptNo,
      studentId: student.id,
      registrationNo: student.registration_no,
      classId: klass.id,
      className: klass.name,
      paymentDate: data.paymentDate,
      amountPaisa: data.amountPaisa,
      method: data.method,
      reference: data.reference || null,
      replacesPaymentId,
    },
  });

  return { paymentId, receiptId: Number(receiptResult.lastInsertRowid), transactionNo, receiptNo };
}

export function createPayment(db, input, user) {
  const { student, klass } = validateStudentAndClass(db, input);
  const existing = findExistingByIdempotencyKey(db, input.idempotencyKey);
  if (existing) {
    return {
      duplicate: true,
      payment: getPayment(db, existing.id),
      receipt: getReceipt(db, existing.receipt_id),
    };
  }
  ensureStudentObligations(db, student.id);
  if (!input.confirmDuplicate) {
    const possible = findPossibleDuplicate(db, input);
    if (possible) {
      throw new HttpError(
        409,
        'POSSIBLE_DUPLICATE',
        'A similar payment was recorded moments ago. Please confirm this is not a duplicate entry.',
        {
          existingPaymentId: possible.id,
          existingTransactionNo: possible.transaction_no,
          existingReceiptNo: possible.receipt_no,
          existingCreatedAt: possible.created_at,
        },
      );
    }
  }

  const tx = db.transaction(() => insertPaymentCore(db, { ...input, student, klass }, user));
  let created;
  try {
    created = tx();
  } catch (err) {
    if (String(err?.code || '').includes('SQLITE_CONSTRAINT') && input.idempotencyKey) {
      const again = findExistingByIdempotencyKey(db, input.idempotencyKey);
      if (again) {
        return {
          duplicate: true,
          payment: getPayment(db, again.id),
          receipt: getReceipt(db, again.receipt_id),
        };
      }
    }
    throw err;
  }
  return {
    duplicate: false,
    payment: getPayment(db, created.paymentId),
    receipt: getReceipt(db, created.receiptId),
  };
}

function voidReceipt(db, paymentId, reason, user) {
  const receipt = db.prepare('SELECT * FROM receipts WHERE payment_id = ?').get(paymentId);
  if (!receipt) return;
  const snapshot = JSON.parse(receipt.snapshot);
  snapshot.status = 'void';
  snapshot.voidReason = reason;
  snapshot.voidedAt = nowIso();
  snapshot.voidedBy = user.fullName;
  db.prepare('UPDATE receipts SET status = ?, snapshot = ? WHERE id = ?').run(
    'void',
    JSON.stringify(snapshot),
    receipt.id,
  );
}

export function reversePayment(db, paymentId, reason, user) {
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!payment) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  if (payment.status !== 'posted') {
    throw new HttpError(
      409,
      'PAYMENT_NOT_REVERSIBLE',
      `Only posted payments can be reversed. This payment is already ${payment.status}.`,
    );
  }
  const ts = nowIso();
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE payments SET status = 'reversed', reversed_at = ? WHERE id = ?`,
    ).run(ts, paymentId);
    db.prepare(
      `INSERT INTO payment_reversals (payment_id, reason, reversed_by, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(paymentId, reason, user.id, ts);
    voidReceipt(db, paymentId, reason, user);
    writeAudit(db, {
      user,
      action: 'payment.reverse',
      entityType: 'payment',
      entityId: paymentId,
      oldValues: {
        status: payment.status,
        amountPaisa: payment.amount_paisa,
        transactionNo: payment.transaction_no,
        studentId: payment.student_id,
      },
      newValues: { status: 'reversed' },
      reason,
    });
  });
  tx();
  return getPayment(db, paymentId);
}

export function correctPayment(db, paymentId, input, reason, user) {
  const original = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!original) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  if (original.status !== 'posted') {
    throw new HttpError(
      409,
      'PAYMENT_NOT_CORRECTABLE',
      `Only posted payments can be corrected. This payment is already ${original.status}.`,
    );
  }
  const { student, klass } = validateStudentAndClass(db, input);
  ensureStudentObligations(db, student.id);
  if (!input.confirmDuplicate) {
    const possible = findPossibleDuplicate(db, input);
    if (possible && possible.id !== paymentId) {
      throw new HttpError(
        409,
        'POSSIBLE_DUPLICATE',
        'A similar payment was recorded moments ago. Please confirm this is not a duplicate entry.',
        {
          existingPaymentId: possible.id,
          existingTransactionNo: possible.transaction_no,
          existingReceiptNo: possible.receipt_no,
          existingCreatedAt: possible.created_at,
        },
      );
    }
  }
  const originalReceipt = db
    .prepare('SELECT receipt_no FROM receipts WHERE payment_id = ?')
    .get(paymentId);
  const ts = nowIso();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE payments SET status = 'corrected', reversed_at = ? WHERE id = ?`).run(
      ts,
      paymentId,
    );
    voidReceipt(db, paymentId, `Corrected: ${reason}`, user);
    const created = insertPaymentCore(
      db,
      { ...input, student, klass, replacesReceiptNo: originalReceipt?.receipt_no ?? null },
      user,
      { replacesPaymentId: paymentId },
    );
    db.prepare(
      `INSERT INTO payment_corrections
        (original_payment_id, replacement_payment_id, reason, corrected_by, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(paymentId, created.paymentId, reason, user.id, ts);
    writeAudit(db, {
      user,
      action: 'payment.correct',
      entityType: 'payment',
      entityId: paymentId,
      oldValues: {
        status: original.status,
        transactionNo: original.transaction_no,
        studentId: original.student_id,
        classId: original.class_id,
        paymentDate: original.payment_date,
        amountPaisa: original.amount_paisa,
        method: original.method,
        reference: original.reference,
        remarks: original.remarks,
      },
      newValues: {
        status: 'corrected',
        replacementPaymentId: created.paymentId,
        replacementTransactionNo: created.transactionNo,
        studentId: student.id,
        classId: klass.id,
        paymentDate: input.paymentDate,
        amountPaisa: input.amountPaisa,
        method: input.method,
        reference: input.reference || null,
        remarks: input.remarks || null,
      },
      reason,
    });
    return created;
  });
  const created = tx();
  return {
    original: getPayment(db, paymentId),
    replacement: getPayment(db, created.paymentId),
    receipt: getReceipt(db, created.receiptId),
  };
}

export function listPayments(db, filters = {}) {
  const {
    page = 1,
    pageSize = 20,
    from,
    to,
    date,
    studentId,
    classId,
    method,
    status,
    search,
    studentSearch,
  } = filters;
  const where = [];
  const params = [];
  if (date) {
    where.push('p.payment_date = ?');
    params.push(date);
  }
  if (from) {
    where.push('p.payment_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('p.payment_date <= ?');
    params.push(to);
  }
  if (studentId) {
    where.push('p.student_id = ?');
    params.push(studentId);
  }
  if (classId) {
    where.push('p.class_id = ?');
    params.push(classId);
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  if (status && status !== 'all') {
    where.push('p.status = ?');
    params.push(status);
  }
  if (search) {
    where.push(
      '(s.name LIKE ? OR s.registration_no LIKE ? OR s.father_name LIKE ? OR p.transaction_no LIKE ? OR r.receipt_no LIKE ?)',
    );
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }
  if (studentSearch) {
    where.push('(s.name LIKE ? OR s.registration_no LIKE ?)');
    const q = `%${studentSearch}%`;
    params.push(q, q);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `FROM payments p
    JOIN students s ON s.id = p.student_id
    JOIN classes c ON c.id = p.class_id
    LEFT JOIN academic_sessions sess ON sess.id = p.session_id
    JOIN users u ON u.id = p.entered_by
    LEFT JOIN receipts r ON r.payment_id = p.id`;
  const total = db.prepare(`SELECT COUNT(*) AS c ${base} ${clause}`).get(...params).c;
  const sum = db
    .prepare(`SELECT COALESCE(SUM(p.amount_paisa), 0) AS s ${base} ${clause}`)
    .get(...params).s;
  const rows = db
    .prepare(
      `SELECT p.*, s.name AS student_name, s.registration_no, s.father_name,
              c.name AS class_name, sess.name AS session_name, u.full_name AS entered_by_name,
              r.id AS receipt_id, r.receipt_no, r.status AS receipt_status
       ${base} ${clause}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(serializePayment);
  return { rows, total, sumPaisa: sum, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export function paymentLedgerForStudent(db, studentId, filters = {}) {
  const { from, to, month, year, page = 1, pageSize = 50 } = filters;
  const where = ['p.student_id = ?'];
  const params = [studentId];
  if (from) {
    where.push('p.payment_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('p.payment_date <= ?');
    params.push(to);
  }
  if (month) {
    where.push("substr(p.payment_date, 1, 7) = ?");
    params.push(month);
  }
  if (year) {
    where.push("substr(p.payment_date, 1, 4) = ?");
    params.push(String(year));
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const total = db
    .prepare(`SELECT COUNT(*) AS c FROM payments p ${clause}`)
    .get(...params).c;
  const rows = db
    .prepare(
      `SELECT p.*, r.id AS receipt_id, r.receipt_no, r.status AS receipt_status,
              sess.name AS session_name, u.full_name AS entered_by_name
       FROM payments p
       LEFT JOIN receipts r ON r.payment_id = p.id
       LEFT JOIN academic_sessions sess ON sess.id = p.session_id
       JOIN users u ON u.id = p.entered_by
       ${clause}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(serializePayment);
  const sum = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM payments p
       ${clause} AND status = 'posted'`,
    )
    .get(...params).s;
  return { rows, total, sumPaisa: sum, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export function listReceipts(db, filters = {}) {
  const { page = 1, pageSize = 20, search, from, to, studentId, classId, status } = filters;
  const where = [];
  const params = [];
  if (search) {
    where.push(
      '(r.receipt_no LIKE ? OR p.transaction_no LIKE ? OR s.name LIKE ? OR s.registration_no LIKE ?)',
    );
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }
  if (from) {
    where.push('p.payment_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('p.payment_date <= ?');
    params.push(to);
  }
  if (studentId) {
    where.push('p.student_id = ?');
    params.push(studentId);
  }
  if (classId) {
    where.push('p.class_id = ?');
    params.push(classId);
  }
  if (status && status !== 'all') {
    where.push('r.status = ?');
    params.push(status);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `FROM receipts r
    JOIN payments p ON p.id = r.payment_id
    JOIN students s ON s.id = p.student_id
    JOIN classes c ON c.id = p.class_id`;
  const total = db.prepare(`SELECT COUNT(*) AS c ${base} ${clause}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT r.id, r.receipt_no, r.status, r.created_at, p.transaction_no, p.payment_date,
              p.amount_paisa, p.method, p.status AS payment_status,
              s.name AS student_name, s.registration_no, c.name AS class_name
       ${base} ${clause}
       ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map((r) => ({
      id: r.id,
      receiptNo: r.receipt_no,
      status: r.status,
      createdAt: r.created_at,
      transactionNo: r.transaction_no,
      paymentDate: r.payment_date,
      amountPaisa: r.amount_paisa,
      amount: formatPaisa(r.amount_paisa, { symbol: true }),
      method: r.method,
      methodLabel: methodLabel(r.method),
      paymentStatus: r.payment_status,
      studentName: r.student_name,
      registrationNo: r.registration_no,
      className: r.class_name,
    }));
  return { rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export function paymentSummaryForStudent(db, studentId, asOfDate = todayPKT()) {
  const financials = studentFinancials(db, studentId, { asOfDate });
  return {
    ...financials,
    status: paymentStatusFor(financials.expectedPaisa, financials.paidPaisa),
  };
}
