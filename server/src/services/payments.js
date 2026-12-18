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
} from './contributions.js';
import { sessionForDate } from './sessions.js';
import {
  getActivePaymentMethods,
  getDefaultPaymentMethod,
  getPaymentMethods,
  methodLabelMap,
  resolveMethodLabel,
} from './paymentMethods.js';

export const PAYMENT_METHODS = ['cash', 'bank', 'online', 'other'];

function methodLabel(method, labelMap = null) {
  return resolveMethodLabel(method, labelMap);
}

async function resolvePaymentMethod(db, rawMethod) {
  if (!rawMethod) {
    return getDefaultPaymentMethod(db);
  }
  const normalized = String(rawMethod).trim().toLowerCase();
  const active = await getActivePaymentMethods(db);
  if (!active.some((m) => m.value === normalized)) {
    throw new HttpError(
      422,
      'INVALID_METHOD',
      `Payment method "${rawMethod}" is not enabled. Choose an active payment method.`,
    );
  }
  return normalized;
}

async function nextDocumentNumber(db, type, paymentDate) {
  const year = paymentDate.slice(0, 4);
  const seq = await nextCounter(db, `${type}_${year}`);
  if (type === 'txn') {
    const prefix = await getSetting(db, 'transaction_prefix', 'TXN');
    return `${prefix}-${year}-${padNumber(seq)}`;
  }
  const prefix = await getSetting(db, 'receipt_prefix', 'RCP');
  return `${prefix}-${year}-${padNumber(seq)}`;
}

async function organizationName(db) {
  return getSetting(db, 'org_name', 'REC Islamabad (JK)');
}

async function getPaymentRow(db, id) {
  return db.get(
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
     WHERE p.id = $1`,
    [id],
  );
}

export function serializePayment(row, labelMap = null) {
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
    methodLabel: methodLabel(row.method, labelMap),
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

export async function getPayment(db, id) {
  const row = await getPaymentRow(db, id);
  if (!row) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  const labelMap = methodLabelMap(await getPaymentMethods(db));
  return serializePayment(row, labelMap);
}

export async function getReceipt(db, idOrNo) {
  const row = await db.get(
    `SELECT r.*, p.transaction_no, p.status AS payment_status, p.reversed_at,
            s.name AS student_name, s.registration_no, s.father_name,
            c.name AS class_name, u.full_name AS entered_by_name
     FROM receipts r
     JOIN payments p ON p.id = r.payment_id
     JOIN students s ON s.id = p.student_id
     JOIN classes c ON c.id = p.class_id
     JOIN users u ON u.id = p.entered_by
     WHERE r.id::text = $1 OR r.receipt_no = $2`,
    [String(idOrNo), String(idOrNo)],
  );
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

async function validateStudentAndClass(db, { studentId, classId, paymentDate }) {
  const student = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
  if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  const klass = await db.get('SELECT * FROM classes WHERE id = $1', [classId]);
  if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
  if (paymentDate > todayPKT()) {
    throw new HttpError(422, 'FUTURE_PAYMENT_DATE', 'Payment date cannot be in the future.');
  }
  // Backdated payments are allowed: a fee (or an earlier installment) can be
  // recorded with a date before the student's admission date. Only future dates
  // are rejected.
  const check = await assertStudentClassAtDate(db, studentId, classId, paymentDate);
  if (!check.ok) {
    throw new HttpError(422, 'CLASS_MISMATCH', check.message, {
      actualClass: check.actualClass ?? null,
    });
  }
  return { student, klass };
}

async function findExistingByIdempotencyKey(db, key) {
  if (!key) return null;
  return db.get(
    `SELECT p.id, r.id AS receipt_id FROM payments p
     LEFT JOIN receipts r ON r.payment_id = p.id
     WHERE p.idempotency_key = $1`,
    [key],
  );
}

async function findPossibleDuplicate(db, { studentId, amountPaisa, paymentDate, method }) {
  const since = new Date(Date.now() - 120 * 1000).toISOString();
  return db.get(
    `SELECT p.*, r.receipt_no FROM payments p
     LEFT JOIN receipts r ON r.payment_id = p.id
     WHERE p.student_id = $1 AND p.amount_paisa = $2 AND p.payment_date = $3
       AND p.method = $4 AND p.status = 'posted' AND p.created_at >= $5
     ORDER BY p.id DESC LIMIT 1`,
    [studentId, amountPaisa, paymentDate, method, since],
  );
}

/**
 * Insert a payment + receipt + audit row. Caller must wrap in a transaction.
 */
async function insertPaymentCore(db, data, user, { replacesPaymentId = null } = {}) {
  const { student, klass } = data;
  const ts = nowIso();
  const transactionNo = await nextDocumentNumber(db, 'txn', data.paymentDate);
  const receiptNo = await nextDocumentNumber(db, 'receipt', data.paymentDate);

  const expectedToDatePaisa = await expectedThrough(db, student.id, periodOf(data.paymentDate));
  const paidBeforePaisa = await paidThrough(db, student.id, data.paymentDate);
  const previousBalancePaisa = expectedToDatePaisa - paidBeforePaisa;
  const remainingBalancePaisa = previousBalancePaisa - data.amountPaisa;
  const totalPaidToDatePaisa = paidBeforePaisa + data.amountPaisa;
  const session = await sessionForDate(db, data.paymentDate);

  const result = await db.run(
    `INSERT INTO payments
      (transaction_no, student_id, class_id, session_id, payment_date, amount_paisa, method,
       reference, remarks, status, idempotency_key, entered_by, created_at, replaces_payment_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'posted', $10, $11, $12, $13)
     RETURNING id`,
    [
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
    ],
  );
  const paymentId = Number(result.lastInsertRowid);

  const labelMap = methodLabelMap(await getPaymentMethods(db));
  const snapshot = {
    organizationName: await organizationName(db),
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
    methodLabel: methodLabel(data.method, labelMap),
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

  const receiptResult = await db.run(
    `INSERT INTO receipts (receipt_no, payment_id, snapshot, status, created_at)
     VALUES ($1, $2, $3, 'active', $4)
     RETURNING id`,
    [receiptNo, paymentId, JSON.stringify(snapshot), ts],
  );

  await writeAudit(db, {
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

export async function createPayment(db, input, user) {
  const resolvedMethod = await resolvePaymentMethod(db, input.method);
  const normalizedInput = { ...input, method: resolvedMethod };
  const { student, klass } = await validateStudentAndClass(db, normalizedInput);
  const existing = await findExistingByIdempotencyKey(db, normalizedInput.idempotencyKey);
  if (existing) {
    return {
      duplicate: true,
      payment: await getPayment(db, existing.id),
      receipt: await getReceipt(db, existing.receipt_id),
    };
  }
  await ensureStudentObligations(db, student.id);
  if (!normalizedInput.confirmDuplicate) {
    const possible = await findPossibleDuplicate(db, normalizedInput);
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

  let created;
  try {
    created = await db.transaction(async (tx) =>
      insertPaymentCore(tx, { ...normalizedInput, student, klass }, user),
    );
  } catch (err) {
    const code = String(err?.code || '');
    if ((code.includes('SQLITE_CONSTRAINT') || code === '23505') && normalizedInput.idempotencyKey) {
      const again = await findExistingByIdempotencyKey(db, normalizedInput.idempotencyKey);
      if (again) {
        return {
          duplicate: true,
          payment: await getPayment(db, again.id),
          receipt: await getReceipt(db, again.receipt_id),
        };
      }
    }
    throw err;
  }
  return {
    duplicate: false,
    payment: await getPayment(db, created.paymentId),
    receipt: await getReceipt(db, created.receiptId),
  };
}

async function voidReceipt(db, paymentId, reason, user) {
  const receipt = await db.get('SELECT * FROM receipts WHERE payment_id = $1', [paymentId]);
  if (!receipt) return;
  const snapshot = JSON.parse(receipt.snapshot);
  snapshot.status = 'void';
  snapshot.voidReason = reason;
  snapshot.voidedAt = nowIso();
  snapshot.voidedBy = user.fullName;
  await db.run('UPDATE receipts SET status = $1, snapshot = $2 WHERE id = $3', [
    'void',
    JSON.stringify(snapshot),
    receipt.id,
  ]);
}

export async function reversePayment(db, paymentId, reason, user) {
  const payment = await db.get('SELECT * FROM payments WHERE id = $1', [paymentId]);
  if (!payment) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  if (payment.status !== 'posted') {
    throw new HttpError(
      409,
      'PAYMENT_NOT_REVERSIBLE',
      `Only posted payments can be reversed. This payment is already ${payment.status}.`,
    );
  }
  const ts = nowIso();
  await db.transaction(async (tx) => {
    const updated = await tx.run(`UPDATE payments SET status = 'reversed', reversed_at = $1 WHERE id = $2 AND status = 'posted'`, [
      ts,
      paymentId,
    ]);
    if (!updated.rowCount) throw new HttpError(409, 'PAYMENT_NOT_REVERSIBLE', 'This payment has already been updated. Refresh the records.');
    await tx.run(
      `INSERT INTO payment_reversals (payment_id, reason, reversed_by, created_at)
       VALUES ($1, $2, $3, $4)`,
      [paymentId, reason, user.id, ts],
    );
    await voidReceipt(tx, paymentId, reason, user);
    await writeAudit(tx, {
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
  return getPayment(db, paymentId);
}

export async function correctPayment(db, paymentId, input, reason, user) {
  const original = await db.get('SELECT * FROM payments WHERE id = $1', [paymentId]);
  if (!original) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  if (original.status !== 'posted') {
    throw new HttpError(
      409,
      'PAYMENT_NOT_CORRECTABLE',
      `Only posted payments can be corrected. This payment is already ${original.status}.`,
    );
  }
  const resolvedMethod = await resolvePaymentMethod(db, input.method);
  const normalizedInput = { ...input, method: resolvedMethod };
  const { student, klass } = await validateStudentAndClass(db, normalizedInput);
  await ensureStudentObligations(db, student.id);
  if (!normalizedInput.confirmDuplicate) {
    const possible = await findPossibleDuplicate(db, normalizedInput);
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
  const originalReceipt = await db.get('SELECT receipt_no FROM receipts WHERE payment_id = $1', [
    paymentId,
  ]);
  const ts = nowIso();
  const created = await db.transaction(async (tx) => {
    const updated = await tx.run(`UPDATE payments SET status = 'corrected', reversed_at = $1 WHERE id = $2 AND status = 'posted'`, [
      ts,
      paymentId,
    ]);
    if (!updated.rowCount) throw new HttpError(409, 'PAYMENT_NOT_CORRECTABLE', 'This payment has already been updated. Refresh the records.');
    await voidReceipt(tx, paymentId, `Corrected: ${reason}`, user);
    const newPayment = await insertPaymentCore(
      tx,
      { ...normalizedInput, student, klass, replacesReceiptNo: originalReceipt?.receipt_no ?? null },
      user,
      { replacesPaymentId: paymentId },
    );
    await tx.run(
      `INSERT INTO payment_corrections
        (original_payment_id, replacement_payment_id, reason, corrected_by, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [paymentId, newPayment.paymentId, reason, user.id, ts],
    );
    await writeAudit(tx, {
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
        replacementPaymentId: newPayment.paymentId,
        replacementTransactionNo: newPayment.transactionNo,
        studentId: student.id,
        classId: klass.id,
        paymentDate: normalizedInput.paymentDate,
        amountPaisa: normalizedInput.amountPaisa,
        method: normalizedInput.method,
        reference: normalizedInput.reference || null,
        remarks: normalizedInput.remarks || null,
      },
      reason,
    });
    return newPayment;
  });
  return {
    original: await getPayment(db, paymentId),
    replacement: await getPayment(db, created.paymentId),
    receipt: await getReceipt(db, created.receiptId),
  };
}

export async function listPayments(db, filters = {}) {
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
  const ph = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (date) where.push(`p.payment_date = ${ph(date)}`);
  if (from) where.push(`p.payment_date >= ${ph(from)}`);
  if (to) where.push(`p.payment_date <= ${ph(to)}`);
  if (studentId) where.push(`p.student_id = ${ph(studentId)}`);
  if (classId) where.push(`p.class_id = ${ph(classId)}`);
  if (method) where.push(`p.method = ${ph(method)}`);
  if (status && status !== 'all') where.push(`p.status = ${ph(status)}`);
  if (search) {
    const q = `%${search}%`;
    where.push(
      `(s.name ILIKE ${ph(q)} OR s.registration_no ILIKE ${ph(q)} OR s.father_name ILIKE ${ph(q)} OR p.transaction_no ILIKE ${ph(q)} OR r.receipt_no ILIKE ${ph(q)})`,
    );
  }
  if (studentSearch) {
    const q = `%${studentSearch}%`;
    where.push(`(s.name ILIKE ${ph(q)} OR s.registration_no ILIKE ${ph(q)})`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `FROM payments p
    JOIN students s ON s.id = p.student_id
    JOIN classes c ON c.id = p.class_id
    LEFT JOIN academic_sessions sess ON sess.id = p.session_id
    JOIN users u ON u.id = p.entered_by
    LEFT JOIN receipts r ON r.payment_id = p.id`;
  const total = (await db.get(`SELECT COUNT(*) AS c ${base} ${clause}`, params)).c;
  const sum = (
    await db.get(`SELECT COALESCE(SUM(p.amount_paisa), 0) AS s ${base} ${clause}`, params)
  ).s;
  const labelMap = methodLabelMap(await getPaymentMethods(db));
  const rows = (
    await db.all(
      `SELECT p.*, s.name AS student_name, s.registration_no, s.father_name,
              c.name AS class_name, sess.name AS session_name, u.full_name AS entered_by_name,
              r.id AS receipt_id, r.receipt_no, r.status AS receipt_status
       ${base} ${clause}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
  ).map((row) => serializePayment(row, labelMap));
  return { rows, total, sumPaisa: sum, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export async function paymentLedgerForStudent(db, studentId, filters = {}) {
  const { from, to, month, year, sessionId, page = 1, pageSize = 50 } = filters;
  const where = [];
  const params = [];
  const ph = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  where.push(`p.student_id = ${ph(studentId)}`);
  if (from) where.push(`p.payment_date >= ${ph(from)}`);
  if (to) where.push(`p.payment_date <= ${ph(to)}`);
  if (month) where.push(`substr(p.payment_date, 1, 7) = ${ph(month)}`);
  if (year) where.push(`substr(p.payment_date, 1, 4) = ${ph(String(year))}`);
  if (sessionId === 'none') where.push('p.session_id IS NULL');
  else if (sessionId) where.push(`p.session_id = ${ph(Number(sessionId))}`);
  const clause = `WHERE ${where.join(' AND ')}`;
  const total = (await db.get(`SELECT COUNT(*) AS c FROM payments p ${clause}`, params)).c;
  const labelMap = methodLabelMap(await getPaymentMethods(db));
  const rows = (
    await db.all(
      `SELECT p.*, r.id AS receipt_id, r.receipt_no, r.status AS receipt_status,
              sess.name AS session_name, u.full_name AS entered_by_name,
              s.name AS student_name, s.registration_no, s.father_name, c.name AS class_name
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       LEFT JOIN academic_sessions sess ON sess.id = p.session_id
       JOIN users u ON u.id = p.entered_by
       ${clause}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
  ).map((row) => serializePayment(row, labelMap));
  const sum = (
    await db.get(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM payments p
       ${clause} AND status = 'posted'`,
      params,
    )
  ).s;
  return { rows, total, sumPaisa: sum, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export async function listReceipts(db, filters = {}) {
  const { page = 1, pageSize = 20, search, from, to, studentId, classId, status } = filters;
  const where = [];
  const params = [];
  const ph = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (search) {
    const q = `%${search}%`;
    where.push(
      `(r.receipt_no ILIKE ${ph(q)} OR p.transaction_no ILIKE ${ph(q)} OR s.name ILIKE ${ph(q)} OR s.registration_no ILIKE ${ph(q)})`,
    );
  }
  if (from) where.push(`p.payment_date >= ${ph(from)}`);
  if (to) where.push(`p.payment_date <= ${ph(to)}`);
  if (studentId) where.push(`p.student_id = ${ph(studentId)}`);
  if (classId) where.push(`p.class_id = ${ph(classId)}`);
  if (status && status !== 'all') where.push(`r.status = ${ph(status)}`);
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const base = `FROM receipts r
    JOIN payments p ON p.id = r.payment_id
    JOIN students s ON s.id = p.student_id
    JOIN classes c ON c.id = p.class_id`;
  const total = (await db.get(`SELECT COUNT(*) AS c ${base} ${clause}`, params)).c;
  const labelMap = methodLabelMap(await getPaymentMethods(db));
  const rows = (
    await db.all(
      `SELECT r.id, r.receipt_no, r.status, r.created_at, p.transaction_no, p.payment_date,
              p.amount_paisa, p.method, p.status AS payment_status,
              s.name AS student_name, s.registration_no, c.name AS class_name
       ${base} ${clause}
       ORDER BY r.created_at DESC, r.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
  ).map((r) => ({
    id: r.id,
    receiptNo: r.receipt_no,
    status: r.status,
    createdAt: r.created_at,
    transactionNo: r.transaction_no,
    paymentDate: r.payment_date,
    amountPaisa: r.amount_paisa,
    amount: formatPaisa(r.amount_paisa, { symbol: true }),
    method: r.method,
    methodLabel: methodLabel(r.method, labelMap),
    paymentStatus: r.payment_status,
    studentName: r.student_name,
    registrationNo: r.registration_no,
    className: r.class_name,
  }));
  return { rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export async function paymentSummaryForStudent(db, studentId, asOfDate = todayPKT()) {
  const financials = await studentFinancials(db, studentId, { asOfDate });
  return {
    ...financials,
    status: paymentStatusFor(financials.expectedPaisa, financials.paidPaisa),
  };
}
