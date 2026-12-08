import {
  addDays,
  addMonths,
  currentPeriodPKT,
  formatPaisa,
  monthEnd,
  monthLabel,
  monthStart,
  nowIso,
  periodsBetween,
  periodOf,
  todayPKT,
} from '../util.js';
import { ensureAllObligations, feeComponentTotals } from './fees.js';
import { sessionPeriods, sessionRow, sessionSummary } from './sessions.js';

const METHOD_LABELS = { cash: 'Cash', bank: 'Bank Transfer', online: 'Online', other: 'Other' };
export function methodLabel(method) {
  return METHOD_LABELS[method] ?? method;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function paymentStatus(expected, paid) {
  if (expected === 0 && paid === 0) return 'NO_DUES';
  if (paid > expected) return 'OVERPAID';
  if (paid === expected) return 'PAID';
  if (paid > 0) return 'PARTIAL';
  return 'UNPAID';
}

function sumRows(rows, key) {
  return rows.reduce((acc, row) => acc + Number(row[key] || 0), 0);
}

function studentMetaMap(db) {
  const map = new Map();
  for (const row of db
    .prepare(
      `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id`,
    )
    .all()) {
    map.set(row.id, row);
  }
  return map;
}

function paymentRowsForPeriod(db, { from, to, classId, studentId, method }) {
  const where = ["p.status = 'posted'", 'p.payment_date BETWEEN ? AND ?'];
  const params = [from, to];
  if (classId) {
    where.push('p.class_id = ?');
    params.push(classId);
  }
  if (studentId) {
    where.push('p.student_id = ?');
    params.push(studentId);
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  return db
    .prepare(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.method, p.student_id,
              p.class_id, p.created_at, p.reference, p.remarks,
              s.name AS student_name, s.registration_no, s.father_name,
              c.name AS class_name, u.full_name AS entered_by_name,
              r.receipt_no
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       JOIN users u ON u.id = p.entered_by
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE ${where.join(' AND ')}
       ORDER BY p.payment_date ASC, p.id ASC`,
    )
    .all(...params);
}

export function buildDailyReport(db, { date, classId, studentId, method, search, sessionId }) {
  const filters = { date };
  if (classId) filters.classId = Number(classId);
  if (studentId) filters.studentId = Number(studentId);
  if (method) filters.method = method;
  if (sessionId) filters.sessionId = Number(sessionId);
  const where = ["p.status = 'posted'", 'p.payment_date = ?'];
  const params = [date];
  if (classId) {
    where.push('p.class_id = ?');
    params.push(Number(classId));
  }
  if (studentId) {
    where.push('p.student_id = ?');
    params.push(Number(studentId));
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  if (sessionId) {
    where.push('p.session_id = ?');
    params.push(Number(sessionId));
  }
  if (search) {
    where.push('(s.name LIKE ? OR s.registration_no LIKE ? OR p.transaction_no LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  const rows = db
    .prepare(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.method, p.reference,
              p.remarks, p.created_at, s.name AS student_name, s.registration_no,
              s.father_name, c.name AS class_name, c.id AS class_id,
              u.full_name AS entered_by_name, r.receipt_no
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       JOIN users u ON u.id = p.entered_by
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE ${where.join(' AND ')}
       ORDER BY p.id ASC`,
    )
    .all(...params);

  const classBreakdown = db
    .prepare(
      `SELECT c.id AS class_id, c.name AS class_name, COUNT(DISTINCT p.student_id) AS students,
              COUNT(*) AS transactions, SUM(p.amount_paisa) AS total_paisa
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       WHERE ${where.join(' AND ')}
       GROUP BY c.id, c.name ORDER BY c.sort_order, c.name`,
    )
    .all(...params);

  const methodBreakdown = db
    .prepare(
      `SELECT p.method, COUNT(*) AS transactions, SUM(p.amount_paisa) AS total_paisa
       FROM payments p JOIN students s ON s.id = p.student_id
       WHERE ${where.join(' AND ')} GROUP BY p.method`,
    )
    .all(...params);

  const excluded = db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount_paisa), 0) AS total
       FROM payments WHERE payment_date = ? AND status != 'posted'`,
    )
    .get(date);

  const totalPaisa = sumRows(rows, 'amount_paisa');
  const classMap = new Map();
  if (classId) {
    const klass = db.prepare('SELECT name FROM classes WHERE id = ?').get(Number(classId));
    if (klass) classMap.set(Number(classId), klass.name);
  }

  return {
    kind: 'daily',
    title: 'Daily Fee Collection Report',
    date,
    filters: {
      date,
      classId: classId ? Number(classId) : null,
      className: classId ? classMap.get(Number(classId)) ?? 'Class' : 'All Classes',
      method: method || null,
      methodLabel: method ? methodLabel(method) : 'All Methods',
      studentId: studentId ? Number(studentId) : null,
      search: search || null,
      sessionId: sessionId ? Number(sessionId) : null,
    },
    summary: {
      totalStudents: new Set(rows.map((r) => r.student_id)).size,
      totalTransactions: rows.length,
      totalCollectionPaisa: totalPaisa,
      totalCollection: formatPaisa(totalPaisa, { symbol: true }),
      excludedTransactions: excluded.count,
      excludedAmountPaisa: excluded.total,
    },
    rows: rows.map((r, i) => ({
      srNo: i + 1,
      paymentId: r.id,
      transactionNo: r.transaction_no,
      receiptNo: r.receipt_no,
      studentName: r.student_name,
      registrationNo: r.registration_no,
      fatherName: r.father_name,
      classId: r.class_id,
      className: r.class_name,
      paymentDate: r.payment_date,
      amountPaisa: r.amount_paisa,
      method: r.method,
      methodLabel: methodLabel(r.method),
      reference: r.reference,
      remarks: r.remarks,
      enteredByName: r.entered_by_name,
      createdAt: r.created_at,
    })),
    classBreakdown: classBreakdown.map((c) => ({
      classId: c.class_id,
      className: c.class_name,
      students: c.students,
      transactions: c.transactions,
      totalPaisa: c.total_paisa,
    })),
    methodBreakdown: methodBreakdown.map((m) => ({
      method: m.method,
      methodLabel: methodLabel(m.method),
      transactions: m.transactions,
      totalPaisa: m.total_paisa,
    })),
    grandTotalPaisa: totalPaisa,
  };
}

export function buildMonthlyReport(db, { month, classId, search, sessionId }) {
  ensureAllObligations(db);
  const period = month;
  const start = monthStart(period);
  const end = monthEnd(period);
  const meta = studentMetaMap(db);
  const classes = db.prepare('SELECT * FROM classes ORDER BY sort_order, name').all();
  const classById = new Map(classes.map((c) => [c.id, c]));

  const monthObligations = new Map();
  for (const row of db
    .prepare(
      `SELECT student_id, class_id, amount_due_paisa, method, detail,
              tuition_paisa, transport_paisa, other_paisa, discount_paisa, session_id
       FROM fee_obligations WHERE period = ?${sessionId ? ' AND session_id = ?' : ''}`,
    )
    .all(...(sessionId ? [period, Number(sessionId)] : [period]))) {
    monthObligations.set(row.student_id, row);
  }

  const monthPayments = new Map();
  const monthPaymentRows = db
    .prepare(
      `SELECT p.student_id, p.payment_date, p.amount_paisa, p.method, p.transaction_no,
              p.class_id, r.receipt_no
       FROM payments p LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.status = 'posted' AND p.payment_date BETWEEN ? AND ?
         ${sessionId ? 'AND p.session_id = ?' : ''}
       ORDER BY p.payment_date ASC, p.id ASC`,
    )
    .all(...(sessionId ? [start, end, Number(sessionId)] : [start, end]));
  for (const p of monthPaymentRows) {
    if (!monthPayments.has(p.student_id)) {
      monthPayments.set(p.student_id, { totalPaisa: 0, count: 0, dates: [], classId: p.class_id });
    }
    const entry = monthPayments.get(p.student_id);
    entry.totalPaisa += p.amount_paisa;
    entry.count += 1;
    entry.classId = p.class_id;
    entry.dates.push({
      date: p.payment_date,
      amountPaisa: p.amount_paisa,
      method: p.method,
      methodLabel: methodLabel(p.method),
      transactionNo: p.transaction_no,
      receiptNo: p.receipt_no,
    });
  }

  const cumulativeExpected = new Map();
  for (const row of db
    .prepare(
      `SELECT student_id, SUM(amount_due_paisa) AS total
       FROM fee_obligations WHERE period <= ?${sessionId ? ' AND session_id = ?' : ''}
       GROUP BY student_id`,
    )
    .all(...(sessionId ? [period, Number(sessionId)] : [period]))) {
    cumulativeExpected.set(row.student_id, row.total);
  }
  const cumulativePaid = new Map();
  for (const row of db
    .prepare(
      `SELECT student_id, SUM(amount_paisa) AS total FROM payments
       WHERE status = 'posted' AND payment_date <= ?${sessionId ? ' AND session_id = ?' : ''}
       GROUP BY student_id`,
    )
    .all(...(sessionId ? [end, Number(sessionId)] : [end]))) {
    cumulativePaid.set(row.student_id, row.total);
  }

  const activeByClass = new Map();
  for (const s of meta.values()) {
    if (s.status !== 'active' || !s.class_id) continue;
    activeByClass.set(s.class_id, (activeByClass.get(s.class_id) ?? 0) + 1);
  }

  const cohort = new Set();
  for (const s of meta.values()) {
    if (s.status === 'active') cohort.add(s.id);
    if (monthObligations.has(s.id)) cohort.add(s.id);
    if (monthPayments.has(s.id)) cohort.add(s.id);
    if ((cumulativeExpected.get(s.id) ?? 0) > 0) cohort.add(s.id);
  }

  const rows = [];
  for (const studentId of cohort) {
    const student = meta.get(studentId);
    if (!student) continue;
    const obligation = monthObligations.get(studentId);
    const payment = monthPayments.get(studentId);
    const reportClassId =
      obligation?.class_id ?? payment?.classId ?? student.class_id ?? null;
    if (classId && Number(reportClassId) !== Number(classId)) {
      continue;
    }
    if (
      search &&
      !`${student.name} ${student.registration_no} ${student.father_name}`
        .toLowerCase()
        .includes(search.toLowerCase())
    ) {
      continue;
    }
    const monthExpected = obligation?.amount_due_paisa ?? 0;
    const monthPaid = payment?.totalPaisa ?? 0;
    const expectedTotal = cumulativeExpected.get(studentId) ?? 0;
    const paidTotal = cumulativePaid.get(studentId) ?? 0;
    const outstanding = Math.max(0, expectedTotal - paidTotal);
    const klass = classById.get(reportClassId);
    rows.push({
      studentId,
      studentName: student.name,
      registrationNo: student.registration_no,
      fatherName: student.father_name,
      studentStatus: student.status,
      classId: reportClassId,
      className: klass?.name ?? student.class_name ?? '—',
      classSort: klass?.sort_order ?? 999,
      monthExpectedPaisa: monthExpected,
      monthPaidPaisa: monthPaid,
      monthOutstandingPaisa: Math.max(0, monthExpected - monthPaid),
      tuitionExpectedPaisa: obligation?.tuition_paisa ?? 0,
      transportExpectedPaisa: obligation?.transport_paisa ?? 0,
      otherExpectedPaisa: obligation?.other_paisa ?? 0,
      discountPaisa: obligation?.discount_paisa ?? 0,
      sessionId: obligation?.session_id ?? (sessionId ? Number(sessionId) : null),
      paymentDates: payment?.dates ?? [],
      paymentCount: payment?.count ?? 0,
      overallExpectedPaisa: expectedTotal,
      overallPaidPaisa: paidTotal,
      outstandingPaisa: outstanding,
      status: paymentStatus(monthExpected, monthPaid),
      feeMethod: obligation?.method ?? null,
    });
  }
  rows.sort(
    (a, b) =>
      a.classSort - b.classSort ||
      a.studentName.localeCompare(b.studentName, undefined, { sensitivity: 'base' }),
  );

  const classSummaryMap = new Map();
  for (const c of classes) {
    classSummaryMap.set(c.id, {
      classId: c.id,
      className: c.name,
      classSort: c.sort_order,
      active: Boolean(c.active),
      totalStudents: 0,
      activeStudents: activeByClass.get(c.id) ?? 0,
      studentsPaid: 0,
      studentsPartial: 0,
      studentsNoPayment: 0,
      transactions: 0,
      collectionPaisa: 0,
      expectedPaisa: 0,
      outstandingPaisa: 0,
      overpaidPaisa: 0,
      tuitionExpectedPaisa: 0,
      transportExpectedPaisa: 0,
      otherExpectedPaisa: 0,
      discountPaisa: 0,
    });
  }
  for (const row of rows) {
    if (!classSummaryMap.has(row.classId)) {
      classSummaryMap.set(row.classId, {
        classId: row.classId,
        className: row.className,
        classSort: row.classSort,
        active: false,
        totalStudents: 0,
        activeStudents: 0,
        studentsPaid: 0,
        studentsPartial: 0,
        studentsNoPayment: 0,
        transactions: 0,
        collectionPaisa: 0,
        expectedPaisa: 0,
        outstandingPaisa: 0,
        overpaidPaisa: 0,
        tuitionExpectedPaisa: 0,
        transportExpectedPaisa: 0,
        otherExpectedPaisa: 0,
        discountPaisa: 0,
      });
    }
    const cs = classSummaryMap.get(row.classId);
    cs.totalStudents += 1;
    if (row.monthPaidPaisa > 0) cs.studentsPaid += 1;
    if (
      row.monthExpectedPaisa > 0 &&
      row.monthPaidPaisa > 0 &&
      row.monthPaidPaisa < row.monthExpectedPaisa
    ) {
      cs.studentsPartial += 1;
    }
    if (row.monthExpectedPaisa > 0 && row.monthPaidPaisa === 0) cs.studentsNoPayment += 1;
    cs.transactions += row.paymentCount;
    cs.collectionPaisa += row.monthPaidPaisa;
    cs.expectedPaisa += row.monthExpectedPaisa;
    cs.outstandingPaisa += row.outstandingPaisa;
    cs.overpaidPaisa += Math.max(0, row.overallPaidPaisa - row.overallExpectedPaisa);
    cs.tuitionExpectedPaisa += row.tuitionExpectedPaisa;
    cs.transportExpectedPaisa += row.transportExpectedPaisa;
    cs.otherExpectedPaisa += row.otherExpectedPaisa;
    cs.discountPaisa += row.discountPaisa;
  }
  const classSummary = [...classSummaryMap.values()]
    .filter((c) => !classId || c.classId === Number(classId) || c.collectionPaisa > 0)
    .sort((a, b) => a.classSort - b.classSort || a.className.localeCompare(b.className));

  const totalExpected = sumRows(rows, 'monthExpectedPaisa');
  const totalCollection = sumRows(rows, 'monthPaidPaisa');
  const totalOutstanding = sumRows(rows, 'outstandingPaisa');
  const totalOverpaid = rows.reduce(
    (acc, r) => acc + Math.max(0, r.overallPaidPaisa - r.overallExpectedPaisa),
    0,
  );
  const componentTotals = feeComponentTotals(db, {
    fromPeriod: period,
    toPeriod: period,
    classId: classId ? Number(classId) : undefined,
    sessionId: sessionId ? Number(sessionId) : undefined,
  });
  const summary = {
    totalStudents: rows.length,
    activeStudents: [...meta.values()].filter(
      (s) => s.status === 'active' && (!classId || s.class_id === Number(classId)),
    ).length,
    studentsPaid: rows.filter((r) => r.monthPaidPaisa > 0).length,
    studentsPartial: rows.filter(
      (r) => r.monthExpectedPaisa > 0 && r.monthPaidPaisa > 0 && r.monthPaidPaisa < r.monthExpectedPaisa,
    ).length,
    studentsNoPayment: rows.filter((r) => r.monthExpectedPaisa > 0 && r.monthPaidPaisa === 0)
      .length,
    totalTransactions: sumRows(rows, 'paymentCount'),
    totalCollectionPaisa: totalCollection,
    totalCollection: formatPaisa(totalCollection, { symbol: true }),
    totalExpectedPaisa: totalExpected,
    totalExpected: formatPaisa(totalExpected, { symbol: true }),
    totalOutstandingPaisa: totalOutstanding,
    totalOutstanding: formatPaisa(totalOutstanding, { symbol: true }),
    totalOverpaidPaisa: totalOverpaid,
    collectionRate: totalExpected > 0 ? round2((totalCollection / totalExpected) * 100) : 0,
    tuitionExpectedPaisa: componentTotals.tuitionExpectedPaisa,
    transportExpectedPaisa: componentTotals.transportExpectedPaisa,
    otherExpectedPaisa: componentTotals.otherExpectedPaisa,
    discountPaisa: componentTotals.discountPaisa,
    tuitionCollectedPaisa: componentTotals.tuitionCollectedPaisa,
    transportCollectedPaisa: componentTotals.transportCollectedPaisa,
    otherCollectedPaisa: componentTotals.otherCollectedPaisa,
  };

  return {
    kind: 'monthly',
    title: 'Monthly Fee Collection Report',
    month: period,
    monthLabel: monthLabel(period),
    from: start,
    to: end,
    filters: {
      month: period,
      classId: classId ? Number(classId) : null,
      className: classId
        ? classById.get(Number(classId))?.name ?? 'Class'
        : 'All Classes',
      search: search || null,
      sessionId: sessionId ? Number(sessionId) : null,
    },
    summary,
    rows,
    classSummary,
    grandTotal: {
      totalStudents: summary.totalStudents,
      studentsPaid: summary.studentsPaid,
      transactions: summary.totalTransactions,
      collectionPaisa: totalCollection,
      expectedPaisa: totalExpected,
      outstandingPaisa: totalOutstanding,
    },
    grandTotalPaisa: totalCollection,
  };
}

export function buildClassWiseReport(db, { from, to, classId, sessionId, includeDetail = false }) {
  ensureAllObligations(db);
  const startPeriod = periodOf(from);
  const endPeriod = periodOf(to);
  const periods = periodsBetween(startPeriod, endPeriod);
  const meta = studentMetaMap(db);
  const classes = db.prepare('SELECT * FROM classes ORDER BY sort_order, name').all();

  const rangeExpected = new Map();
  for (const row of db
    .prepare(
      `SELECT class_id, student_id, SUM(amount_due_paisa) AS total,
              SUM(tuition_paisa) AS tuition, SUM(transport_paisa) AS transport,
              SUM(other_paisa) AS other, SUM(discount_paisa) AS discount
       FROM fee_obligations WHERE period BETWEEN ? AND ?${sessionId ? ' AND session_id = ?' : ''}
       GROUP BY class_id, student_id`,
    )
    .all(...(sessionId ? [startPeriod, endPeriod, Number(sessionId)] : [startPeriod, endPeriod]))) {
    rangeExpected.set(`${row.class_id}:${row.student_id}`, row);
  }
  const overallExpected = new Map();
  for (const row of db
    .prepare(
      `SELECT class_id, student_id, SUM(amount_due_paisa) AS total
       FROM fee_obligations WHERE period <= ?${sessionId ? ' AND session_id = ?' : ''}
       GROUP BY class_id, student_id`,
    )
    .all(...(sessionId ? [endPeriod, Number(sessionId)] : [endPeriod]))) {
    overallExpected.set(`${row.class_id}:${row.student_id}`, row.total);
  }
  const rangePaid = new Map();
  for (const row of db
    .prepare(
      `SELECT class_id, student_id, SUM(amount_paisa) AS total, COUNT(*) AS count
       FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?
         ${sessionId ? 'AND session_id = ?' : ''}
       GROUP BY class_id, student_id`,
    )
    .all(...(sessionId ? [from, to, Number(sessionId)] : [from, to]))) {
    rangePaid.set(`${row.class_id}:${row.student_id}`, row);
  }
  const overallPaid = new Map();
  for (const row of db
    .prepare(
      `SELECT class_id, student_id, SUM(amount_paisa) AS total
       FROM payments WHERE status = 'posted' AND payment_date <= ?
         ${sessionId ? 'AND session_id = ?' : ''}
       GROUP BY class_id, student_id`,
    )
    .all(...(sessionId ? [to, Number(sessionId)] : [to]))) {
    overallPaid.set(`${row.class_id}:${row.student_id}`, row.total);
  }
  const activeCountByClass = new Map();
  for (const s of meta.values()) {
    if (s.status === 'active' && s.class_id) {
      activeCountByClass.set(s.class_id, (activeCountByClass.get(s.class_id) ?? 0) + 1);
    }
  }
  const activeStudentIdsInScope = new Set();
  for (const s of meta.values()) {
    if (s.status === 'active' && (!classId || s.class_id === Number(classId))) {
      activeStudentIdsInScope.add(s.id);
    }
  }
  const paidStudentIds = new Set();
  const outstandingStudentIds = new Set();

  const result = [];
  for (const klass of classes) {
    if (classId && klass.id !== Number(classId)) continue;
    const studentIds = new Set();
    for (const s of meta.values()) {
      if (s.class_id === klass.id && s.status === 'active') studentIds.add(s.id);
    }
    for (const key of rangeExpected.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id) studentIds.add(sid);
    }
    for (const key of rangePaid.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id) studentIds.add(sid);
    }
    for (const key of overallExpected.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id) studentIds.add(sid);
    }
    if (studentIds.size === 0) {
      if (!classId) {
        result.push({
          classId: klass.id,
          className: klass.name,
          active: Boolean(klass.active),
          totalStudents: 0,
          studentsPaid: 0,
          transactions: 0,
          collectionPaisa: 0,
          expectedPaisa: 0,
          outstandingPaisa: 0,
          studentsWithOutstanding: 0,
          detail: [],
        });
      }
      continue;
    }

    let collectionPaisa = 0;
    let expectedPaisa = 0;
    let outstandingPaisa = 0;
    let transactions = 0;
    let studentsPaid = 0;
    let studentsWithOutstanding = 0;
    let tuitionExpectedPaisa = 0;
    let transportExpectedPaisa = 0;
    let otherExpectedPaisa = 0;
    let discountPaisa = 0;
    const detail = [];
    for (const sid of studentIds) {
      const s = meta.get(sid);
      if (!s) continue;
      const key = `${klass.id}:${sid}`;
      const expRangeRow = rangeExpected.get(key);
      const expRange = expRangeRow?.total ?? 0;
      const paidRangeRow = rangePaid.get(key);
      const paidRange = paidRangeRow?.total ?? 0;
      const expOverall = overallExpected.get(key) ?? 0;
      const paidOverall = overallPaid.get(key) ?? 0;
      const outstanding = Math.max(0, expOverall - paidOverall);
      expectedPaisa += expRange;
      collectionPaisa += paidRange;
      outstandingPaisa += outstanding;
      transactions += paidRangeRow?.count ?? 0;
      tuitionExpectedPaisa += expRangeRow?.tuition ?? 0;
      transportExpectedPaisa += expRangeRow?.transport ?? 0;
      otherExpectedPaisa += expRangeRow?.other ?? 0;
      discountPaisa += expRangeRow?.discount ?? 0;
      if (paidRange > 0) {
        studentsPaid += 1;
        paidStudentIds.add(sid);
      }
      if (outstanding > 0) {
        studentsWithOutstanding += 1;
        outstandingStudentIds.add(sid);
      }
      if (includeDetail) {
        detail.push({
          studentId: sid,
          studentName: s.name,
          registrationNo: s.registration_no,
          fatherName: s.father_name,
          studentStatus: s.status,
          expectedPaisa: expRange,
          paidPaisa: paidRange,
          outstandingPaisa: outstanding,
          tuitionExpectedPaisa: expRangeRow?.tuition ?? 0,
          transportExpectedPaisa: expRangeRow?.transport ?? 0,
          otherExpectedPaisa: expRangeRow?.other ?? 0,
          discountPaisa: expRangeRow?.discount ?? 0,
          status: paymentStatus(expRange, paidRange),
        });
      }
    }
    detail.sort((a, b) => a.studentName.localeCompare(b.studentName));
    const classComponents = feeComponentTotals(db, {
      fromDate: from,
      toDate: to,
      classId: klass.id,
      sessionId: sessionId ? Number(sessionId) : undefined,
    });
    result.push({
      classId: klass.id,
      className: klass.name,
      active: Boolean(klass.active),
      totalStudents: activeCountByClass.get(klass.id) ?? 0,
      studentsPaid,
      transactions,
      collectionPaisa,
      expectedPaisa,
      outstandingPaisa,
      studentsWithOutstanding,
      tuitionExpectedPaisa,
      transportExpectedPaisa,
      otherExpectedPaisa,
      discountPaisa,
      tuitionCollectedPaisa: classComponents.tuitionCollectedPaisa,
      transportCollectedPaisa: classComponents.transportCollectedPaisa,
      otherCollectedPaisa: classComponents.otherCollectedPaisa,
      detail,
    });
  }

  const totals = {
    totalStudents: activeStudentIdsInScope.size,
    studentsPaid: paidStudentIds.size,
    transactions: sumRows(result, 'transactions'),
    collectionPaisa: sumRows(result, 'collectionPaisa'),
    expectedPaisa: sumRows(result, 'expectedPaisa'),
    outstandingPaisa: sumRows(result, 'outstandingPaisa'),
    studentsWithOutstanding: outstandingStudentIds.size,
    tuitionExpectedPaisa: sumRows(result, 'tuitionExpectedPaisa'),
    transportExpectedPaisa: sumRows(result, 'transportExpectedPaisa'),
    otherExpectedPaisa: sumRows(result, 'otherExpectedPaisa'),
    discountPaisa: sumRows(result, 'discountPaisa'),
    tuitionCollectedPaisa: sumRows(result, 'tuitionCollectedPaisa'),
    transportCollectedPaisa: sumRows(result, 'transportCollectedPaisa'),
    otherCollectedPaisa: sumRows(result, 'otherCollectedPaisa'),
  };

  return {
    kind: 'class-wise',
    title: 'Class-Wise Financial Report',
    from,
    to,
    fromPeriod: startPeriod,
    toPeriod: endPeriod,
    filters: {
      from,
      to,
      classId: classId ? Number(classId) : null,
      className: classId
        ? classes.find((c) => c.id === Number(classId))?.name ?? 'Class'
        : 'All Classes',
      sessionId: sessionId ? Number(sessionId) : null,
    },
    classes: result,
    totals,
    grandTotalPaisa: totals.collectionPaisa,
  };
}

export function buildStudentStatement(db, studentId, { from, to } = {}) {
  ensureAllObligations(db);
  const student = db
    .prepare(
      `SELECT s.*, c.name AS class_name FROM students s
       LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`,
    )
    .get(studentId);
  if (!student) return null;
  const obligations = db
    .prepare(
      `SELECT fo.*, c.name AS class_name FROM fee_obligations fo
       JOIN classes c ON c.id = fo.class_id
       WHERE fo.student_id = ? ORDER BY fo.period ASC`,
    )
    .all(studentId)
    .map((o) => ({
      period: o.period,
      sessionId: o.session_id,
      className: o.class_name,
      method: o.method,
      amountPaisa: o.amount_due_paisa,
      tuitionPaisa: o.tuition_paisa ?? 0,
      transportPaisa: o.transport_paisa ?? 0,
      otherPaisa: o.other_paisa ?? 0,
      discountPaisa: o.discount_paisa ?? 0,
      proration: o.proration ? JSON.parse(o.proration) : null,
      detail: o.detail ? JSON.parse(o.detail) : null,
    }));
  const payments = db
    .prepare(
      `SELECT p.*, r.receipt_no, r.status AS receipt_status, c.name AS class_name,
              u.full_name AS entered_by_name
       FROM payments p
       LEFT JOIN receipts r ON r.payment_id = p.id
       JOIN classes c ON c.id = p.class_id
       JOIN users u ON u.id = p.entered_by
       WHERE p.student_id = ?
       ORDER BY p.payment_date ASC, p.id ASC`,
    )
    .all(studentId)
    .map((p) => ({
      id: p.id,
      transactionNo: p.transaction_no,
      receiptNo: p.receipt_no,
      paymentDate: p.payment_date,
      createdAt: p.created_at,
      amountPaisa: p.amount_paisa,
      method: p.method,
      methodLabel: methodLabel(p.method),
      className: p.class_name,
      status: p.status,
      reference: p.reference,
      remarks: p.remarks,
      enteredByName: p.entered_by_name,
    }));
  const history = db
    .prepare(
      `SELECT h.*, c.name AS class_name FROM student_class_history h
       JOIN classes c ON c.id = h.class_id
       WHERE h.student_id = ? ORDER BY h.start_date ASC, h.id ASC`,
    )
    .all(studentId)
    .map((h) => ({
      classId: h.class_id,
      className: h.class_name,
      startDate: h.start_date,
      endDate: h.end_date,
      reason: h.reason,
    }));
  const expectedPaisa = obligations
    .filter((o) => o.period <= currentPeriodPKT())
    .reduce((a, o) => a + o.amountPaisa, 0);
  const paidPaisa = payments
    .filter((p) => p.status === 'posted')
    .reduce((a, p) => a + p.amountPaisa, 0);
  const filteredPayments =
    from || to
      ? payments.filter(
          (p) => (!from || p.paymentDate >= from) && (!to || p.paymentDate <= to),
        )
      : payments;
  return {
    kind: 'student-statement',
    title: 'Student Fee Statement',
    student: {
      id: student.id,
      registrationNo: student.registration_no,
      name: student.name,
      fatherName: student.father_name,
      contact: student.contact,
      admissionDate: student.admission_date,
      className: student.class_name,
      status: student.status,
      statusDate: student.status_date,
      feeMethod: student.fee_method,
      transportFeePaisa: student.transport_fee_paisa ?? null,
      transportEnabled: Boolean(student.transport_enabled),
    },
    expectedPaisa,
    paidPaisa,
    outstandingPaisa: Math.max(0, expectedPaisa - paidPaisa),
    overpaidPaisa: Math.max(0, paidPaisa - expectedPaisa),
    status: paymentStatus(expectedPaisa, paidPaisa),
    obligations,
    payments: filteredPayments,
    allPayments: payments,
    classHistory: history,
    from: from || null,
    to: to || null,
  };
}

export function buildDashboardOverview(db, { date, month, sessionId }) {
  ensureAllObligations(db);
  const today = date || todayPKT();
  const period = month || currentPeriodPKT();
  const start = monthStart(period);
  const end = monthEnd(period);
  const year = period.slice(0, 4);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const session = sessionId ? sessionRow(db, sessionId) : null;
  const sessionFilter = sessionId ? ' AND session_id = ?' : '';
  const sessionParam = sessionId ? Number(sessionId) : undefined;

  const scalar = (sql, ...params) => db.prepare(sql).get(...params) ?? {};
  const todayStats = scalar(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions,
            COUNT(DISTINCT student_id) AS students
     FROM payments WHERE status = 'posted' AND payment_date = ?${sessionFilter}`,
    ...(sessionParam ? [today, sessionParam] : [today]),
  );
  const monthStats = scalar(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions,
            COUNT(DISTINCT student_id) AS students
     FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?${sessionFilter}`,
    ...(sessionParam ? [start, end, sessionParam] : [start, end]),
  );
  const yearStats = scalar(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions
     FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?${sessionFilter}`,
    ...(sessionParam ? [yearStart, yearEnd, sessionParam] : [yearStart, yearEnd]),
  );
  const allStats = scalar(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions,
            COUNT(DISTINCT student_id) AS students
     FROM payments WHERE status = 'posted'${sessionFilter}`,
    ...(sessionParam ? [sessionParam] : []),
  );
  const expectedTotal = scalar(
    `SELECT COALESCE(SUM(amount_due_paisa), 0) AS total FROM fee_obligations
     WHERE 1 = 1${sessionFilter}`,
    ...(sessionParam ? [sessionParam] : []),
  ).total;
  const balanceStats = scalar(
    `SELECT
       COALESCE(SUM(CASE WHEN expected > paid THEN expected - paid ELSE 0 END), 0) AS outstanding,
       COALESCE(SUM(CASE WHEN paid > expected THEN paid - expected ELSE 0 END), 0) AS overpaid
     FROM (
       SELECT s.id,
         COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o
           WHERE o.student_id = s.id${sessionFilter.replace('session_id', 'o.session_id')}), 0) AS expected,
         COALESCE((SELECT SUM(amount_paisa) FROM payments p
           WHERE p.student_id = s.id AND p.status = 'posted'${sessionFilter.replace('session_id', 'p.session_id')}), 0) AS paid
       FROM students s
     )`,
    ...(sessionParam ? [sessionParam, sessionParam] : []),
  );
  const studentStats = scalar(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive,
            SUM(CASE WHEN status = 'transferred' THEN 1 ELSE 0 END) AS transferred,
            SUM(CASE WHEN status = 'graduated' THEN 1 ELSE 0 END) AS graduated,
            SUM(CASE WHEN status = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
            SUM(CASE WHEN admission_date BETWEEN ? AND ? THEN 1 ELSE 0 END) AS newly_registered
     FROM students`,
    start,
    end,
  );
  const promotedStats = scalar(
    `SELECT COUNT(*) AS total FROM promotion_records
     WHERE status = 'applied'${sessionId ? ' AND to_session_id = ?' : ''}`,
    ...(sessionParam ? [sessionParam] : []),
  );
  const classCount = scalar('SELECT COUNT(*) AS c FROM classes WHERE active = 1').c;
  const receiptCount = scalar('SELECT COUNT(*) AS c FROM receipts WHERE status = ?', 'active').c;
  const componentTotals = feeComponentTotals(db, {
    fromPeriod: period,
    toPeriod: period,
    sessionId: sessionParam,
  });

  const seriesFrom = addDays(today, -13);
  const seriesRows = db
    .prepare(
      `SELECT payment_date, SUM(amount_paisa) AS total, COUNT(*) AS transactions
       FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?
       GROUP BY payment_date`,
    )
    .all(seriesFrom, today);
  const seriesMap = new Map(seriesRows.map((r) => [r.payment_date, r]));
  const last14Days = [];
  for (let i = 0; i < 14; i += 1) {
    const d = addDays(seriesFrom, i);
    const row = seriesMap.get(d);
    last14Days.push({ date: d, totalPaisa: row?.total ?? 0, transactions: row?.transactions ?? 0 });
  }

  const monthDailyRows = db
    .prepare(
      `SELECT payment_date, SUM(amount_paisa) AS total, COUNT(*) AS transactions
       FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?
       GROUP BY payment_date`,
    )
    .all(start, end);
  const monthDailyMap = new Map(monthDailyRows.map((r) => [r.payment_date, r]));
  const daysInMonth = Number(end.slice(8, 10));
  const monthDaily = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const day = `${period}-${String(d).padStart(2, '0')}`;
    const row = monthDailyMap.get(day);
    monthDaily.push({ date: day, totalPaisa: row?.total ?? 0, transactions: row?.transactions ?? 0 });
  }

  const classes = db.prepare('SELECT * FROM classes ORDER BY sort_order, name').all();
  const monthExpByClass = new Map(
    db
      .prepare(
        `SELECT class_id, SUM(amount_due_paisa) AS total, COUNT(DISTINCT student_id) AS students
         FROM fee_obligations WHERE period = ? GROUP BY class_id`,
      )
      .all(period)
      .map((r) => [r.class_id, r]),
  );
  const monthPayByClass = new Map(
    db
      .prepare(
        `SELECT class_id, SUM(amount_paisa) AS total, COUNT(*) AS transactions,
                COUNT(DISTINCT student_id) AS students
         FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?
         GROUP BY class_id`,
      )
      .all(start, end)
      .map((r) => [r.class_id, r]),
  );
  const todayPayByClass = new Map(
    db
      .prepare(
        `SELECT class_id, SUM(amount_paisa) AS total FROM payments
         WHERE status = 'posted' AND payment_date = ? GROUP BY class_id`,
      )
      .all(today)
      .map((r) => [r.class_id, r]),
  );
  const allPayByClass = new Map(
    db
      .prepare(
        `SELECT class_id, SUM(amount_paisa) AS total FROM payments
         WHERE status = 'posted' GROUP BY class_id`,
      )
      .all()
      .map((r) => [r.class_id, r]),
  );
  const allExpByClass = new Map(
    db
      .prepare(
        `SELECT class_id, SUM(amount_due_paisa) AS total FROM fee_obligations GROUP BY class_id`,
      )
      .all()
      .map((r) => [r.class_id, r]),
  );
  const activeByClass = new Map(
    db
      .prepare(
        `SELECT class_id, COUNT(*) AS c FROM students
         WHERE status = 'active' AND class_id IS NOT NULL GROUP BY class_id`,
      )
      .all()
      .map((r) => [r.class_id, r.c]),
  );
  const partialByClass = new Map();
  const monthStudentRows = db
    .prepare(
      `SELECT o.class_id, o.student_id, o.amount_due_paisa AS expected,
              COALESCE(p.paid, 0) AS paid
       FROM fee_obligations o
       LEFT JOIN (
         SELECT class_id, student_id, SUM(amount_paisa) AS paid
         FROM payments WHERE status = 'posted' AND payment_date BETWEEN ? AND ?
         GROUP BY class_id, student_id
       ) p ON p.class_id = o.class_id AND p.student_id = o.student_id
       WHERE o.period = ?`,
    )
    .all(start, end, period);
  for (const row of monthStudentRows) {
    const entry = partialByClass.get(row.class_id) ?? {
      partial: 0,
      pending: 0,
      paid: 0,
    };
    if (row.paid > 0) entry.paid += 1;
    if (row.paid > 0 && row.paid < row.expected) entry.partial += 1;
    if (row.paid < row.expected) entry.pending += 1;
    partialByClass.set(row.class_id, entry);
  }

  const classCards = classes.map((c) => {
    const exp = monthExpByClass.get(c.id)?.total ?? 0;
    const paid = monthPayByClass.get(c.id)?.total ?? 0;
    const allExp = allExpByClass.get(c.id)?.total ?? 0;
    const allPaid = allPayByClass.get(c.id)?.total ?? 0;
    const counts = partialByClass.get(c.id) ?? { partial: 0, pending: 0, paid: 0 };
    return {
      classId: c.id,
      className: c.name,
      active: Boolean(c.active),
      sortOrder: c.sort_order,
      totalStudents: activeByClass.get(c.id) ?? 0,
      studentsPaid: monthPayByClass.get(c.id)?.students ?? 0,
      studentsPartial: counts.partial,
      studentsPending: counts.pending,
      todayCollectionPaisa: todayPayByClass.get(c.id)?.total ?? 0,
      monthCollectionPaisa: paid,
      overallCollectionPaisa: allPaid,
      monthExpectedPaisa: exp,
      overallExpectedPaisa: allExp,
      outstandingPaisa: Math.max(0, allExp - allPaid),
      monthTransactions: monthPayByClass.get(c.id)?.transactions ?? 0,
    };
  });

  const recent = db
    .prepare(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.method,
              s.name AS student_name, s.registration_no, c.name AS class_name,
              r.receipt_no, r.status AS receipt_status
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       ORDER BY p.created_at DESC, p.id DESC LIMIT 8`,
    )
    .all()
    .map((p) => ({
      id: p.id,
      transactionNo: p.transaction_no,
      paymentDate: p.payment_date,
      amountPaisa: p.amount_paisa,
      method: p.method,
      methodLabel: methodLabel(p.method),
      studentName: p.student_name,
      registrationNo: p.registration_no,
      className: p.class_name,
      receiptNo: p.receipt_no,
      receiptStatus: p.receipt_status,
    }));

  return {
    date: today,
    month: period,
    monthLabel: monthLabel(period),
    session: session ? serializeSessionLite(session) : null,
    kpis: {
      todayCollectionPaisa: todayStats.total ?? 0,
      todayTransactions: todayStats.transactions ?? 0,
      todayStudents: todayStats.students ?? 0,
      monthCollectionPaisa: monthStats.total ?? 0,
      monthTransactions: monthStats.transactions ?? 0,
      monthStudents: monthStats.students ?? 0,
      yearCollectionPaisa: yearStats.total ?? 0,
      yearTransactions: yearStats.transactions ?? 0,
      totalCollectionPaisa: allStats.total ?? 0,
      totalTransactions: allStats.transactions ?? 0,
      totalPaidStudents: allStats.students ?? 0,
      totalExpectedPaisa: expectedTotal,
      outstandingPaisa: balanceStats.outstanding ?? 0,
      overpaidPaisa: balanceStats.overpaid ?? 0,
      netOutstandingPaisa: expectedTotal - (allStats.total ?? 0),
      totalStudents: studentStats.total ?? 0,
      activeStudents: studentStats.active ?? 0,
      inactiveStudents: studentStats.inactive ?? 0,
      transferredStudents: studentStats.transferred ?? 0,
      graduatedStudents: studentStats.graduated ?? 0,
      withdrawnStudents: studentStats.withdrawn ?? 0,
      newlyRegistered: studentStats.newly_registered ?? 0,
      promotedStudents: promotedStats.total ?? 0,
      totalClasses: classCount ?? 0,
      activeReceipts: receiptCount ?? 0,
      monthTuitionPaisa: componentTotals.tuitionExpectedPaisa,
      monthTransportPaisa: componentTotals.transportExpectedPaisa,
      monthOtherPaisa: componentTotals.otherExpectedPaisa,
      monthDiscountPaisa: componentTotals.discountPaisa,
      monthTuitionCollectedPaisa: componentTotals.tuitionCollectedPaisa,
      monthTransportCollectedPaisa: componentTotals.transportCollectedPaisa,
      monthOtherCollectedPaisa: componentTotals.otherCollectedPaisa,
    },
    last14Days,
    monthDaily,
    classCards,
    recentPayments: recent,
  };
}

function serializeSessionLite(session) {
  if (!session) return null;
  return {
    id: session.id,
    name: session.name,
    startDate: session.start_date,
    endDate: session.end_date,
    status: session.status,
    isCurrent: Boolean(session.is_current),
  };
}

/**
 * Full financial + lifecycle report for a single academic session.
 * Used by the sessions API and PDF/Excel exports.
 */
export function buildSessionReport(db, sessionId) {
  ensureAllObligations(db);
  const session = sessionRow(db, sessionId);
  if (!session) return null;
  const id = Number(sessionId);

  const summary = sessionSummary(db, id);
  const periods = sessionPeriods(session);

  const componentTotals = feeComponentTotals(db, { sessionId: id });

  const monthRows = db
    .prepare(
      `SELECT period,
              COALESCE(SUM(amount_due_paisa), 0) AS expected,
              COALESCE(SUM(tuition_paisa), 0) AS tuition,
              COALESCE(SUM(transport_paisa), 0) AS transport,
              COALESCE(SUM(other_paisa), 0) AS other,
              COALESCE(SUM(discount_paisa), 0) AS discount
       FROM fee_obligations WHERE session_id = ?
       GROUP BY period ORDER BY period ASC`,
    )
    .all(id);
  const monthCollected = new Map(
    db
      .prepare(
        `SELECT substr(payment_date, 1, 7) AS period,
                COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions
         FROM payments WHERE status = 'posted' AND session_id = ?
         GROUP BY period`,
      )
      .all(id)
      .map((r) => [r.period, r]),
  );
  const months = periods.map((period) => {
    const row = monthRows.find((r) => r.period === period);
    const collected = monthCollected.get(period);
    return {
      period,
      monthLabel: monthLabel(period),
      expectedPaisa: row?.expected ?? 0,
      collectedPaisa: collected?.total ?? 0,
      outstandingPaisa: Math.max(0, (row?.expected ?? 0) - (collected?.total ?? 0)),
      transactions: collected?.transactions ?? 0,
      tuitionPaisa: row?.tuition ?? 0,
      transportPaisa: row?.transport ?? 0,
      otherPaisa: row?.other ?? 0,
      discountPaisa: row?.discount ?? 0,
    };
  });

  const classRows = db
    .prepare(
      `SELECT c.id, c.name, c.sort_order,
              COUNT(DISTINCT e.student_id) AS students,
              COALESCE(SUM(o.amount_due_paisa), 0) AS expected,
              COALESCE(SUM(o.tuition_paisa), 0) AS tuition,
              COALESCE(SUM(o.transport_paisa), 0) AS transport,
              COALESCE(SUM(o.other_paisa), 0) AS other,
              COALESCE(SUM(o.discount_paisa), 0) AS discount
       FROM classes c
       LEFT JOIN student_enrollments e ON e.class_id = c.id AND e.session_id = ?
       LEFT JOIN fee_obligations o ON o.class_id = c.id AND o.session_id = ?
       GROUP BY c.id ORDER BY c.sort_order, c.name`,
    )
    .all(id, id);
  const classCollected = new Map(
    db
      .prepare(
        `SELECT class_id, COALESCE(SUM(amount_paisa), 0) AS total, COUNT(*) AS transactions
         FROM payments WHERE status = 'posted' AND session_id = ?
         GROUP BY class_id`,
      )
      .all(id)
      .map((r) => [r.class_id, r]),
  );
  const classes = classRows.map((row) => {
    const collected = classCollected.get(row.id);
    return {
      classId: row.id,
      className: row.name,
      sortOrder: row.sort_order,
      students: row.students,
      expectedPaisa: row.expected,
      collectedPaisa: collected?.total ?? 0,
      outstandingPaisa: Math.max(0, row.expected - (collected?.total ?? 0)),
      transactions: collected?.transactions ?? 0,
      tuitionPaisa: row.tuition,
      transportPaisa: row.transport,
      otherPaisa: row.other,
      discountPaisa: row.discount,
    };
  });

  return {
    session: serializeSessionLite(session),
    counts: summary.counts,
    money: {
      ...summary.money,
      tuitionCollectedPaisa: componentTotals.tuitionCollectedPaisa,
      transportCollectedPaisa: componentTotals.transportCollectedPaisa,
      otherCollectedPaisa: componentTotals.otherCollectedPaisa,
    },
    months,
    classes,
    generatedAt: nowIso(),
  };
}

export function buildClassDetail(db, classId, { date, month }) {
  const overview = buildDashboardOverview(db, { date, month });
  const card = overview.classCards.find((c) => c.classId === Number(classId));
  const klass = db.prepare('SELECT * FROM classes WHERE id = ?').get(Number(classId));
  if (!klass) return null;
  const students = db
    .prepare(
      `SELECT s.*, c.name AS class_name FROM students s
       LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.class_id = ? ORDER BY s.name`,
    )
    .all(Number(classId));
  const monthStartDate = monthStart(month || currentPeriodPKT());
  const monthEndDate = monthEnd(month || currentPeriodPKT());
  const studentFinancials = db
    .prepare(
      `SELECT s.id,
        COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o WHERE o.student_id = s.id), 0) AS expected,
        COALESCE((SELECT SUM(amount_paisa) FROM payments p WHERE p.student_id = s.id AND p.status = 'posted'), 0) AS paid,
        COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o WHERE o.student_id = s.id AND o.period BETWEEN ? AND ?), 0) AS month_expected,
        COALESCE((SELECT SUM(amount_paisa) FROM payments p WHERE p.student_id = s.id AND p.status = 'posted' AND p.payment_date BETWEEN ? AND ?), 0) AS month_paid
       FROM students s WHERE s.class_id = ?`,
    )
    .all(periodOf(monthStartDate), periodOf(monthEndDate), monthStartDate, monthEndDate, Number(classId));
  const finMap = new Map(studentFinancials.map((f) => [f.id, f]));
  return {
    class: { id: klass.id, name: klass.name, active: Boolean(klass.active), code: klass.code },
    card: card ?? null,
    students: students.map((s) => {
      const f = finMap.get(s.id) ?? { expected: 0, paid: 0, month_expected: 0, month_paid: 0 };
      return {
        id: s.id,
        registrationNo: s.registration_no,
        name: s.name,
        fatherName: s.father_name,
        contact: s.contact,
        status: s.status,
        admissionDate: s.admission_date,
        monthExpectedPaisa: f.month_expected,
        monthPaidPaisa: f.month_paid,
        expectedPaisa: f.expected,
        paidPaisa: f.paid,
        outstandingPaisa: Math.max(0, f.expected - f.paid),
        paymentStatus: paymentStatus(f.expected, f.paid),
      };
    }),
    recentPayments: overview.recentPayments.filter((p) => p.className === klass.name),
    monthLabel: overview.monthLabel,
    date: overview.date,
    month: overview.month,
  };
}

export function globalSearch(db, q) {
  const term = `%${q}%`;
  const students = db
    .prepare(
      `SELECT s.id, s.registration_no, s.name, s.father_name, s.status, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.name LIKE ? OR s.registration_no LIKE ? OR s.father_name LIKE ?
       ORDER BY s.name LIMIT 6`,
    )
    .all(term, term, term);
  const payments = db
    .prepare(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.status,
              s.name AS student_name, s.registration_no, r.receipt_no
       FROM payments p JOIN students s ON s.id = p.student_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.transaction_no LIKE ? OR r.receipt_no LIKE ?
       ORDER BY p.id DESC LIMIT 6`,
    )
    .all(term, term);
  const classes = db
    .prepare(
      `SELECT id, name, active FROM classes WHERE name LIKE ? ORDER BY sort_order LIMIT 5`,
    )
    .all(term);
  return {
    query: q,
    students: students.map((s) => ({
      id: s.id,
      registrationNo: s.registration_no,
      name: s.name,
      fatherName: s.father_name,
      className: s.class_name,
      status: s.status,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      transactionNo: p.transaction_no,
      receiptNo: p.receipt_no,
      paymentDate: p.payment_date,
      amountPaisa: p.amount_paisa,
      studentName: p.student_name,
      registrationNo: p.registration_no,
      status: p.status,
    })),
    classes,
  };
}
