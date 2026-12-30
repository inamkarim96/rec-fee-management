import {
  addDays,
  addMonths,
  currentPeriodPKT,
  formatDateLong,
  formatPaisa,
  monthEnd,
  monthLabel,
  monthStart,
  nowIso,
  periodsBetween,
  periodOf,
  todayPKT,
} from '../util.js';
import {
  allocatePaymentPool,
  ensureAllObligations,
  feeComponentTotals,
  netComponents,
} from './contributions.js';
import { sessionObligationRows, sessionPeriods, sessionRow, sessionSummary } from './sessions.js';
import { getPaymentMethods, methodLabelMap, resolveMethodLabel } from './paymentMethods.js';
import { duesMemberSql, isTransportOnlyMode, loadFeeFlags } from './feeSettings.js';

export function methodLabel(method, methodsOrMap = null) {
  return resolveMethodLabel(method, methodsOrMap);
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

// Mutually exclusive buckets used by the paid/partial/no-payment counts:
// fully paid (including overpaid), partly paid, and nothing paid at all.
function paymentBucket(expected, paid) {
  if (paid > 0 && paid >= expected) return 'paid';
  if (paid > 0) return 'partial';
  return expected > 0 ? 'noPayment' : 'none';
}

function sumRows(rows, key) {
  return rows.reduce((acc, row) => acc + Number(row[key] || 0), 0);
}

async function studentMetaMap(db) {
  const map = new Map();
  for (const row of await db.all(
    `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id`,
  )) {
    map.set(row.id, row);
  }
  return map;
}

async function paymentRowsForPeriod(db, { from, to, classId, studentId, method }) {
  const where = ["p.status = 'posted'", 'p.payment_date BETWEEN $1 AND $2'];
  const params = [from, to];
  if (classId) {
    params.push(classId);
    where.push(`p.class_id = $${params.length}`);
  }
  if (studentId) {
    params.push(studentId);
    where.push(`p.student_id = $${params.length}`);
  }
  if (method) {
    params.push(method);
    where.push(`p.method = $${params.length}`);
  }
  return db.all(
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
    params,
  );
}

export async function buildDailyReport(db, { date, classId, studentId, method, search, sessionId }) {
  const where = ["p.status = 'posted'", 'p.payment_date = $1'];
  const params = [date];
  if (classId) {
    params.push(Number(classId));
    where.push(`p.class_id = $${params.length}`);
  }
  if (studentId) {
    params.push(Number(studentId));
    where.push(`p.student_id = $${params.length}`);
  }
  if (method) {
    params.push(method);
    where.push(`p.method = $${params.length}`);
  }
  if (sessionId) {
    params.push(Number(sessionId));
    where.push(`p.session_id = $${params.length}`);
  }
  if (search) {
    const q = `%${search}%`;
    const a = `$${params.push(q)}`;
    const b = `$${params.push(q)}`;
    const c = `$${params.push(q)}`;
    where.push(`(s.name ILIKE ${a} OR s.registration_no ILIKE ${b} OR p.transaction_no ILIKE ${c})`);
  }
  const rows = await db.all(
    `SELECT p.id, p.student_id, p.transaction_no, p.payment_date, p.amount_paisa, p.method, p.reference,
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
    params,
  );

  const classBreakdown = await db.all(
    `SELECT c.id AS class_id, c.name AS class_name, COUNT(DISTINCT p.student_id) AS students,
            COUNT(*) AS transactions, SUM(p.amount_paisa) AS total_paisa
     FROM payments p
     JOIN students s ON s.id = p.student_id
     JOIN classes c ON c.id = p.class_id
     WHERE ${where.join(' AND ')}
     GROUP BY c.id, c.name ORDER BY c.sort_order, c.name`,
    params,
  );

  const methodBreakdown = await db.all(
    `SELECT p.method, COUNT(*) AS transactions, SUM(p.amount_paisa) AS total_paisa
     FROM payments p JOIN students s ON s.id = p.student_id
     WHERE ${where.join(' AND ')} GROUP BY p.method`,
    params,
  );

  const excluded = await db.get(
    `SELECT COUNT(*) AS count, COALESCE(SUM(p.amount_paisa), 0) AS total
     FROM payments p
     WHERE p.payment_date = $1 AND p.status != 'posted'`,
    [date],
  );

  const totalPaisa = sumRows(rows, 'amount_paisa');
  const classMap = new Map();
  if (classId) {
    const klass = await db.get('SELECT name FROM classes WHERE id = $1', [Number(classId)]);
    if (klass) classMap.set(Number(classId), klass.name);
  }
  const labelMap = methodLabelMap(await getPaymentMethods(db));

  return {
    kind: 'daily',
    title: 'Daily Contribution Collection Report',
    date,
    filters: {
      date,
      classId: classId ? Number(classId) : null,
      className: classId ? classMap.get(Number(classId)) ?? 'Class' : 'All Classes',
      method: method || null,
      methodLabel: method ? methodLabel(method, labelMap) : 'All Methods',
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
      methodLabel: methodLabel(r.method, labelMap),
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
      methodLabel: methodLabel(m.method, labelMap),
      transactions: m.transactions,
      totalPaisa: m.total_paisa,
    })),
    grandTotalPaisa: totalPaisa,
  };
}

async function buildMonthlyReportCore(db, { month, classId, search, sessionId }) {
  const period = month;
  const start = monthStart(period);
  const end = monthEnd(period);

  const monthObligationParams = [period];
  const monthObligationFilter = sessionId
    ? ` AND session_id = $${monthObligationParams.push(Number(sessionId))}`
    : '';
  const monthPaymentParams = [start, end];
  const monthPaymentFilter = sessionId
    ? ` AND p.session_id = $${monthPaymentParams.push(Number(sessionId))}`
    : '';
  const cumulativeExpectedParams = [period];
  const cumulativeExpectedFilter = sessionId
    ? ` AND session_id = $${cumulativeExpectedParams.push(Number(sessionId))}`
    : '';
  const cumulativePaidParams = [end];
  const cumulativePaidFilter = sessionId
    ? ` AND session_id = $${cumulativePaidParams.push(Number(sessionId))}`
    : '';

  // All report inputs are independent; fetch them in one parallel batch.
  const [
    meta,
    classes,
    monthObligationRows,
    monthPaymentRows,
    paymentMethods,
    cumulativeExpectedRows,
    cumulativePaidRows,
    outstandingRows,
    feeFlags,
  ] = await Promise.all([
    studentMetaMap(db),
    db.all('SELECT * FROM classes ORDER BY sort_order, name'),
    db.all(
      `SELECT student_id, class_id, amount_due_paisa, method, detail,
              tuition_paisa, transport_paisa, other_paisa, discount_paisa, session_id
       FROM fee_obligations WHERE period = $1${monthObligationFilter}`,
      monthObligationParams,
    ),
    db.all(
      `SELECT p.student_id, p.payment_date, p.amount_paisa, p.method, p.transaction_no,
              p.class_id, r.receipt_no
       FROM payments p LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.status = 'posted' AND p.payment_date BETWEEN $1 AND $2
         ${monthPaymentFilter}
       ORDER BY p.payment_date ASC, p.id ASC`,
      monthPaymentParams,
    ),
    getPaymentMethods(db),
    db.all(
      `SELECT student_id, SUM(amount_due_paisa) AS total
       FROM fee_obligations WHERE period <= $1${cumulativeExpectedFilter}
       GROUP BY student_id`,
      cumulativeExpectedParams,
    ),
    db.all(
      `SELECT student_id, SUM(amount_paisa) AS total FROM payments
       WHERE status = 'posted' AND payment_date <= $1${cumulativePaidFilter}
       GROUP BY student_id`,
      cumulativePaidParams,
    ),
    // A payment belongs to its receipt month. Excess in one month does not
    // automatically settle another month's obligations.
    db.all(
      `WITH paid AS (
         SELECT student_id, substr(payment_date, 1, 7) AS period, SUM(amount_paisa) AS total
         FROM payments WHERE status = 'posted' AND payment_date <= $1${sessionId ? ' AND session_id = $3' : ''}
         GROUP BY student_id, substr(payment_date, 1, 7)
       )
       SELECT o.student_id, SUM(GREATEST(0, o.amount_due_paisa - COALESCE(p.total, 0))) AS outstanding
       FROM fee_obligations o
       LEFT JOIN paid p ON p.student_id = o.student_id AND p.period = o.period
       WHERE o.period <= $2${sessionId ? ' AND o.session_id = $3' : ''}
       GROUP BY o.student_id`,
      sessionId ? [end, period, Number(sessionId)] : [end, period],
    ),
    loadFeeFlags(db),
  ]);

  const classById = new Map(classes.map((c) => [c.id, c]));
  const monthObligations = new Map();
  for (const row of monthObligationRows) {
    monthObligations.set(row.student_id, row);
  }
  const labelMap = methodLabelMap(paymentMethods);
  const monthPayments = new Map();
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
      methodLabel: methodLabel(p.method, labelMap),
      transactionNo: p.transaction_no,
      receiptNo: p.receipt_no,
    });
  }

  const cumulativeExpected = new Map();
  for (const row of cumulativeExpectedRows) {
    cumulativeExpected.set(row.student_id, row.total);
  }
  const cumulativePaid = new Map();
  for (const row of cumulativePaidRows) {
    cumulativePaid.set(row.student_id, row.total);
  }
  const outstandingByStudent = new Map();
  for (const row of outstandingRows) {
    outstandingByStudent.set(row.student_id, row.outstanding);
  }

  const transportOnlyMode = !feeFlags.tuitionFeeEnabled && !feeFlags.otherFeeEnabled;
  const isDuesMember = (student) =>
    Boolean(student) &&
    student.status === 'active' &&
    (!transportOnlyMode || Number(student.transport_enabled) === 1);

  const activeByClass = new Map();
  for (const s of meta.values()) {
    if (!s.class_id || !isDuesMember(s)) continue;
    activeByClass.set(s.class_id, (activeByClass.get(s.class_id) ?? 0) + 1);
  }

  // Dynamically include every student who has a fee obligation or payment in
  // this month, plus active students eligible under current fee category settings.
  const cohort = new Set(monthPayments.keys());
  for (const studentId of monthObligations.keys()) {
    cohort.add(studentId);
  }
  for (const s of meta.values()) {
    if (isDuesMember(s)) cohort.add(s.id);
  }

  const rows = [];
  for (const studentId of cohort) {
    const student = meta.get(studentId);
    if (!student) continue;
    const obligation = monthObligations.get(studentId);
    const payment = monthPayments.get(studentId);
    const duesEligible = isDuesMember(student);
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
    // Only students in the current dues cohort contribute expected/outstanding
    // amounts. Payments from inactive or out-of-cohort students still count as
    // collection, but must not inflate dues or be flagged as overpayments.
    const monthExpected = duesEligible ? obligation?.amount_due_paisa ?? 0 : 0;
    const monthPaid = payment?.totalPaisa ?? 0;
    const paymentBasis = duesEligible ? (obligation ? monthExpected : monthPaid) : monthPaid;
    const expectedTotal = duesEligible ? cumulativeExpected.get(studentId) ?? 0 : 0;
    const paidTotal = cumulativePaid.get(studentId) ?? 0;
    const outstanding = duesEligible ? outstandingByStudent.get(studentId) ?? 0 : 0;
    const klass = classById.get(reportClassId);
    rows.push({
      studentId,
      studentName: student.name,
      registrationNo: student.registration_no,
      fatherName: student.father_name,
      studentStatus: student.status,
      duesEligible,
      classId: reportClassId,
      className: klass?.name ?? student.class_name ?? '—',
      classSort: klass?.sort_order ?? 999,
      monthExpectedPaisa: monthExpected,
      monthPaidPaisa: monthPaid,
      monthPaymentBasisPaisa: paymentBasis,
      monthOverpaidPaisa: Math.max(0, monthPaid - paymentBasis),
      monthOutstandingPaisa: Math.max(0, monthExpected - monthPaid),
      tuitionExpectedPaisa: duesEligible ? obligation?.tuition_paisa ?? 0 : 0,
      transportExpectedPaisa: duesEligible ? obligation?.transport_paisa ?? 0 : 0,
      otherExpectedPaisa: duesEligible ? obligation?.other_paisa ?? 0 : 0,
      discountPaisa: duesEligible ? obligation?.discount_paisa ?? 0 : 0,
      sessionId: obligation?.session_id ?? (sessionId ? Number(sessionId) : null),
      paymentDates: payment?.dates ?? [],
      paymentCount: payment?.count ?? 0,
      overallExpectedPaisa: expectedTotal,
      overallPaidPaisa: paidTotal,
      outstandingPaisa: outstanding,
      status: paymentStatus(paymentBasis, monthPaid),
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
      monthOutstandingPaisa: 0,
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
        monthOutstandingPaisa: 0,
        overpaidPaisa: 0,
        tuitionExpectedPaisa: 0,
        transportExpectedPaisa: 0,
        otherExpectedPaisa: 0,
        discountPaisa: 0,
      });
    }
    const cs = classSummaryMap.get(row.classId);
    cs.totalStudents += 1;
    const bucket = paymentBucket(row.monthPaymentBasisPaisa, row.monthPaidPaisa);
    if (bucket === 'paid') cs.studentsPaid += 1;
    else if (bucket === 'partial') cs.studentsPartial += 1;
    else if (bucket === 'noPayment') cs.studentsNoPayment += 1;
    cs.transactions += row.paymentCount;
    cs.collectionPaisa += row.monthPaidPaisa;
    cs.expectedPaisa += row.monthExpectedPaisa;
    cs.outstandingPaisa += row.outstandingPaisa;
    cs.monthOutstandingPaisa += row.monthOutstandingPaisa;
    cs.overpaidPaisa += row.monthOverpaidPaisa;
    cs.tuitionExpectedPaisa += row.tuitionExpectedPaisa;
    cs.transportExpectedPaisa += row.transportExpectedPaisa;
    cs.otherExpectedPaisa += row.otherExpectedPaisa;
    cs.discountPaisa += row.discountPaisa;
  }
  const classSummary = [...classSummaryMap.values()]
    .filter((c) => c.totalStudents > 0 && (!classId || c.classId === Number(classId)))
    .sort((a, b) => a.classSort - b.classSort || a.className.localeCompare(b.className));

  const totalExpected = sumRows(rows, 'monthExpectedPaisa');
  const totalCollection = sumRows(rows, 'monthPaidPaisa');
  const totalOutstanding = sumRows(rows, 'outstandingPaisa');
  const monthOutstanding = sumRows(rows, 'monthOutstandingPaisa');
  const totalOverpaid = rows.reduce(
    (acc, r) => acc + r.monthOverpaidPaisa,
    0,
  );
  const dayWiseCollection = rows.reduce(
    (sum, row) => sum + row.paymentDates.reduce((amount, payment) => amount + payment.amountPaisa, 0),
    0,
  );
  const classWiseCollection = classSummary.reduce((sum, row) => sum + row.collectionPaisa, 0);
  const reconciliation = {
    dayWiseDifferencePaisa: dayWiseCollection - totalCollection,
    classWiseDifferencePaisa: classWiseCollection - totalCollection,
  };
  const componentTotals = await feeComponentTotals(db, {
    fromPeriod: period,
    toPeriod: period,
    classId: classId ? Number(classId) : undefined,
    sessionId: sessionId ? Number(sessionId) : undefined,
    activeTransportOnly: transportOnlyMode,
  });
  const expectedComponents = rows.reduce(
    (totals, row) => ({
      tuitionExpectedPaisa: totals.tuitionExpectedPaisa + row.tuitionExpectedPaisa,
      transportExpectedPaisa: totals.transportExpectedPaisa + row.transportExpectedPaisa,
      otherExpectedPaisa: totals.otherExpectedPaisa + row.otherExpectedPaisa,
      discountPaisa: totals.discountPaisa + row.discountPaisa,
    }),
    { tuitionExpectedPaisa: 0, transportExpectedPaisa: 0, otherExpectedPaisa: 0, discountPaisa: 0 },
  );
  const summary = {
    totalStudents: rows.length,
    activeStudents: [...meta.values()].filter(
      (s) => isDuesMember(s) && (!classId || s.class_id === Number(classId)),
    ).length,
    activeTransportStudents: [...meta.values()].filter(
      (s) =>
        s.status === 'active' &&
        Number(s.transport_enabled) === 1 &&
        (!classId || s.class_id === Number(classId)),
    ).length,
    studentsPaid: rows.filter(
      (r) => paymentBucket(r.monthPaymentBasisPaisa, r.monthPaidPaisa) === 'paid',
    ).length,
    studentsPartial: rows.filter(
      (r) => paymentBucket(r.monthPaymentBasisPaisa, r.monthPaidPaisa) === 'partial',
    ).length,
    studentsNoPayment: rows.filter(
      (r) => paymentBucket(r.monthPaymentBasisPaisa, r.monthPaidPaisa) === 'noPayment',
    ).length,
    totalTransactions: sumRows(rows, 'paymentCount'),
    totalCollectionPaisa: totalCollection,
    totalCollection: formatPaisa(totalCollection, { symbol: true }),
    totalExpectedPaisa: totalExpected,
    totalExpected: formatPaisa(totalExpected, { symbol: true }),
    monthOutstandingPaisa: monthOutstanding,
    totalOutstandingPaisa: totalOutstanding,
    totalOutstanding: formatPaisa(totalOutstanding, { symbol: true }),
    totalOverpaidPaisa: totalOverpaid,
    collectionRate: totalExpected > 0 ? round2((totalCollection / totalExpected) * 100) : 0,
    tuitionExpectedPaisa: expectedComponents.tuitionExpectedPaisa,
    transportExpectedPaisa: expectedComponents.transportExpectedPaisa,
    otherExpectedPaisa: expectedComponents.otherExpectedPaisa,
    discountPaisa: expectedComponents.discountPaisa,
    tuitionCollectedPaisa: componentTotals.tuitionCollectedPaisa,
    transportCollectedPaisa: componentTotals.transportCollectedPaisa,
    otherCollectedPaisa: componentTotals.otherCollectedPaisa,
  };

  return {
    kind: 'monthly',
    title: 'Monthly Contribution Collection Report',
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
    reconciliation,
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

export async function buildMonthlyReport(db, options) {
  await ensureAllObligations(db);
  return buildMonthlyReportCore(db, options);
}

export async function buildMonthlyReports(db, { months, classId, search, sessionId }) {
  await ensureAllObligations(db);
  const reports = [];
  for (const month of months) {
    reports.push(await buildMonthlyReportCore(db, { month, classId, search, sessionId }));
  }
  return reports;
}

export function combineMonthlyReports(reports, { fromMonth, toMonth } = {}) {
  if (!reports.length) {
    throw new Error('At least one monthly report is required.');
  }
  const ordered = [...reports].sort((a, b) => a.month.localeCompare(b.month));
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const totalExpected = ordered.reduce((sum, r) => sum + r.summary.totalExpectedPaisa, 0);
  const totalCollection = ordered.reduce((sum, r) => sum + r.summary.totalCollectionPaisa, 0);
  const totalTransactions = ordered.reduce((sum, r) => sum + r.summary.totalTransactions, 0);
  const monthOutstanding = ordered.reduce(
    (sum, r) => sum + r.rows.reduce((rowSum, row) => rowSum + row.monthOutstandingPaisa, 0),
    0,
  );
  const summary = {
    totalMonths: ordered.length,
    totalTransactions,
    totalCollectionPaisa: totalCollection,
    totalOverpaidPaisa: ordered.reduce((sum, r) => sum + r.summary.totalOverpaidPaisa, 0),
    totalExpectedPaisa: totalExpected,
    monthOutstandingPaisa: monthOutstanding,
    totalOutstandingPaisa: last.summary.totalOutstandingPaisa,
    totalCollection: formatPaisa(totalCollection, { symbol: true }),
    totalExpected: formatPaisa(totalExpected, { symbol: true }),
    totalOutstanding: formatPaisa(last.summary.totalOutstandingPaisa, { symbol: true }),
    collectionRate: totalExpected > 0 ? round2((totalCollection / totalExpected) * 100) : 0,
  };
  const studentScope = ordered.find((r) => r.filters.studentScope)?.filters.studentScope ?? null;
  return {
    kind: 'monthly-range',
    title: 'Monthly Contribution Collection Report',
    fromMonth: first.month,
    toMonth: last.month,
    months: ordered.map((r) => r.month),
    from: first.from,
    to: last.to,
    filters: {
      fromMonth: first.month,
      toMonth: last.month,
      months: ordered.map((r) => r.month),
      classId: first.filters.classId,
      className: first.filters.className,
      search: first.filters.search,
      sessionId: first.filters.sessionId,
      studentScope,
    },
    summary,
    reports: ordered,
    grandTotalPaisa: totalCollection,
  };
}

export async function buildClassWiseReport(db, { from, to, classId, sessionId, includeDetail = false }) {
  await ensureAllObligations(db);
  const startPeriod = periodOf(from);
  const endPeriod = periodOf(to);
  const periods = periodsBetween(startPeriod, endPeriod);
  const feeFlags = await loadFeeFlags(db);
  const duesPredicate = duesMemberSql('s', feeFlags);

  const rangeExpectedParams = [startPeriod, endPeriod];
  const rangeExpectedFilter = sessionId
    ? ` AND session_id = $${rangeExpectedParams.push(Number(sessionId))}`
    : '';
  const overallExpectedParams = [endPeriod];
  const overallExpectedFilter = sessionId
    ? ` AND session_id = $${overallExpectedParams.push(Number(sessionId))}`
    : '';
  const rangePaidParams = [from, to];
  const rangePaidFilter = sessionId
    ? ` AND session_id = $${rangePaidParams.push(Number(sessionId))}`
    : '';
  const overallPaidParams = [to];
  const overallPaidFilter = sessionId
    ? ` AND session_id = $${overallPaidParams.push(Number(sessionId))}`
    : '';
  // Individual payment rows for the selected range, grouped per class/student so
  // the report can show them Excel-style underneath each student.
  const paymentDetailParams = [from, to];
  const paymentDetailFilters = [];
  if (sessionId) {
    paymentDetailFilters.push(` AND p.session_id = $${paymentDetailParams.push(Number(sessionId))}`);
  }
  if (classId) {
    paymentDetailFilters.push(` AND p.class_id = $${paymentDetailParams.push(Number(classId))}`);
  }
  const paymentDetailFilter = paymentDetailFilters.join('');

  const [
    meta,
    classes,
    paymentMethods,
    rangeExpectedRows,
    overallExpectedRows,
    rangePaidRows,
    overallPaidRows,
    rangePaymentRows,
  ] = await Promise.all([
    studentMetaMap(db),
    db.all('SELECT * FROM classes ORDER BY sort_order, name'),
    getPaymentMethods(db),
    db.all(
      `SELECT o.class_id, o.student_id, SUM(o.amount_due_paisa) AS total,
              SUM(o.tuition_paisa) AS tuition, SUM(o.transport_paisa) AS transport,
              SUM(o.other_paisa) AS other, SUM(o.discount_paisa) AS discount
       FROM fee_obligations o
       JOIN students s ON s.id = o.student_id AND ${duesPredicate}
       WHERE o.period BETWEEN $1 AND $2${rangeExpectedFilter}
       GROUP BY o.class_id, o.student_id`,
      rangeExpectedParams,
    ),
    db.all(
      `SELECT o.class_id, o.student_id, SUM(o.amount_due_paisa) AS total
       FROM fee_obligations o
       JOIN students s ON s.id = o.student_id AND ${duesPredicate}
       WHERE o.period <= $1${overallExpectedFilter}
       GROUP BY o.class_id, o.student_id`,
      overallExpectedParams,
    ),
    db.all(
      `SELECT class_id, student_id, SUM(amount_paisa) AS total, COUNT(*) AS count
       FROM payments WHERE status = 'posted' AND payment_date BETWEEN $1 AND $2
         ${rangePaidFilter}
       GROUP BY class_id, student_id`,
      rangePaidParams,
    ),
    db.all(
      `SELECT class_id, student_id, SUM(amount_paisa) AS total
       FROM payments WHERE status = 'posted' AND payment_date <= $1
         ${overallPaidFilter}
       GROUP BY class_id, student_id`,
      overallPaidParams,
    ),
    includeDetail
      ? db.all(
          `SELECT p.id, p.student_id, p.class_id, p.transaction_no, p.payment_date,
                  p.amount_paisa, p.method, p.reference, p.remarks, r.receipt_no
           FROM payments p
           JOIN students s ON s.id = p.student_id
           LEFT JOIN receipts r ON r.payment_id = p.id
           WHERE p.status = 'posted' AND p.payment_date BETWEEN $1 AND $2${paymentDetailFilter}
           ORDER BY p.payment_date ASC, p.id ASC`,
          paymentDetailParams,
        )
      : Promise.resolve([]),
  ]);

  const transportOnlyMode = isTransportOnlyMode(feeFlags);
  const labelMap = methodLabelMap(paymentMethods);
  const isReportStudent = (studentId) => {
    const student = meta.get(studentId);
    return (
      Boolean(student) &&
      student.status === 'active' &&
      (!transportOnlyMode || Number(student.transport_enabled) === 1)
    );
  };

  const rangeExpected = new Map();
  for (const row of rangeExpectedRows) {
    rangeExpected.set(`${row.class_id}:${row.student_id}`, row);
  }
  const overallExpected = new Map();
  for (const row of overallExpectedRows) {
    overallExpected.set(`${row.class_id}:${row.student_id}`, row.total);
  }
  const rangePaid = new Map();
  for (const row of rangePaidRows) {
    rangePaid.set(`${row.class_id}:${row.student_id}`, row);
  }
  const overallPaid = new Map();
  for (const row of overallPaidRows) {
    overallPaid.set(`${row.class_id}:${row.student_id}`, row.total);
  }
  const paymentsByStudent = new Map();
  const rangePayments = rangePaymentRows;
  for (const row of rangePaymentRows) {
    const key = `${row.class_id}:${row.student_id}`;
    const list = paymentsByStudent.get(key) ?? [];
    list.push({
      id: row.id,
      paymentDate: row.payment_date,
      amountPaisa: Number(row.amount_paisa) || 0,
      method: row.method,
      methodLabel: methodLabel(row.method, labelMap),
      receiptNo: row.receipt_no ?? null,
      transactionNo: row.transaction_no,
      reference: row.reference ?? null,
      remarks: row.remarks ?? null,
    });
    paymentsByStudent.set(key, list);
  }

  // Day-wise and month-wise views of the same payments, always carrying the
  // student's name so every export format lists who paid and when.
  const classNames = new Map(classes.map((c) => [c.id, c.name]));
  const buildGroupedPayments = (byMonth) => {
    const groups = new Map();
    for (const row of rangePayments) {
      const key = byMonth ? row.payment_date.slice(0, 7) : row.payment_date;
      const student = meta.get(row.student_id);
      const group = groups.get(key) ?? {
        key,
        label: byMonth ? monthLabel(key) : formatDateLong(key),
        studentIds: new Set(),
        transactions: 0,
        amountPaisa: 0,
        rows: [],
      };
      group.studentIds.add(row.student_id);
      group.transactions += 1;
      group.amountPaisa += Number(row.amount_paisa) || 0;
      group.rows.push({
        paymentDate: row.payment_date,
        studentId: row.student_id,
        studentName: student?.name ?? '—',
        registrationNo: student?.registration_no ?? '—',
        className: classNames.get(row.class_id) ?? '—',
        receiptNo: row.receipt_no ?? null,
        transactionNo: row.transaction_no,
        method: row.method,
        methodLabel: methodLabel(row.method, labelMap),
        amountPaisa: Number(row.amount_paisa) || 0,
        reference: row.reference ?? null,
        remarks: row.remarks ?? null,
        groupKey: key,
        groupLabel: byMonth ? monthLabel(key) : formatDateLong(key),
      });
      groups.set(key, group);
    }
    return [...groups.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(({ studentIds, ...group }) => ({
        ...group,
        students: studentIds.size,
        rows: group.rows.sort(
          (a, b) =>
            a.paymentDate.localeCompare(b.paymentDate) || a.studentName.localeCompare(b.studentName),
        ),
      }));
  };
  const paymentGroups = {
    byDay: buildGroupedPayments(false),
    byMonth: buildGroupedPayments(true),
  };
  const activeCountByClass = new Map();
  for (const s of meta.values()) {
    if (s.class_id && isReportStudent(s.id)) {
      activeCountByClass.set(s.class_id, (activeCountByClass.get(s.class_id) ?? 0) + 1);
    }
  }
  const activeStudentIdsInScope = new Set();
  for (const s of meta.values()) {
    if (isReportStudent(s.id) && (!classId || s.class_id === Number(classId))) {
      activeStudentIdsInScope.add(s.id);
    }
  }
  const paidStudentIds = new Set();
  const outstandingStudentIds = new Set();

  const result = [];
  const componentJobs = [];
  for (const klass of classes) {
    if (classId && klass.id !== Number(classId)) continue;
    const studentIds = new Set();
    for (const s of meta.values()) {
      if (s.class_id === klass.id && isReportStudent(s.id)) studentIds.add(s.id);
    }
    for (const key of rangeExpected.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id && meta.has(sid)) studentIds.add(sid);
    }
    for (const key of rangePaid.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id && meta.has(sid)) studentIds.add(sid);
    }
    for (const key of overallExpected.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id && meta.has(sid)) studentIds.add(sid);
    }
    for (const key of overallPaid.keys()) {
      const [cid, sid] = key.split(':').map(Number);
      if (cid === klass.id && meta.has(sid)) studentIds.add(sid);
    }
    if (studentIds.size === 0) {
      if (classId) {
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
          lifetimeExpectedPaisa: 0,
          lifetimePaidPaisa: 0,
          studentsWithOutstanding: 0,
          detail: [],
        });
      }
      continue;
    }

    let collectionPaisa = 0;
    let expectedPaisa = 0;
    let outstandingPaisa = 0;
    let lifetimeExpectedPaisa = 0;
    let lifetimePaidPaisa = 0;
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
      lifetimeExpectedPaisa += expOverall;
      lifetimePaidPaisa += paidOverall;
      transactions += paidRangeRow?.count ?? 0;
      tuitionExpectedPaisa += expRangeRow?.tuition ?? 0;
      transportExpectedPaisa += expRangeRow?.transport ?? 0;
      otherExpectedPaisa += expRangeRow?.other ?? 0;
      discountPaisa += expRangeRow?.discount ?? 0;
      if (paymentBucket(expRange, paidRange) === 'paid') {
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
          // Range figures (selected from/to) for period performance.
          expectedPaisa: expRange,
          paidPaisa: paidRange,
          // Lifetime figures up to the report end date for the true remaining contribution.
          lifetimeExpectedPaisa: expOverall,
          lifetimePaidPaisa: paidOverall,
          outstandingPaisa: outstanding,
          tuitionExpectedPaisa: expRangeRow?.tuition ?? 0,
          transportExpectedPaisa: expRangeRow?.transport ?? 0,
          otherExpectedPaisa: expRangeRow?.other ?? 0,
          discountPaisa: expRangeRow?.discount ?? 0,
          payments: paymentsByStudent.get(key) ?? [],
          status: paymentStatus(expRange, paidRange),
        });
      }
    }
    detail.sort((a, b) => a.studentName.localeCompare(b.studentName));
    const slot = result.length;
    result.push(null);
    // Component totals are independent per class; fetch them concurrently
    // instead of waiting on each class one after another.
    componentJobs.push(
      feeComponentTotals(db, {
        fromDate: from,
        toDate: to,
        classId: klass.id,
        sessionId: sessionId ? Number(sessionId) : undefined,
      }).then((classComponents) => {
        result[slot] = {
          classId: klass.id,
          className: klass.name,
          active: Boolean(klass.active),
          totalStudents: activeCountByClass.get(klass.id) ?? 0,
          studentsPaid,
          transactions,
          collectionPaisa,
          expectedPaisa,
          outstandingPaisa,
          lifetimeExpectedPaisa,
          lifetimePaidPaisa,
          studentsWithOutstanding,
          tuitionExpectedPaisa,
          transportExpectedPaisa,
          otherExpectedPaisa,
          discountPaisa,
          tuitionCollectedPaisa: classComponents.tuitionCollectedPaisa,
          transportCollectedPaisa: classComponents.transportCollectedPaisa,
          otherCollectedPaisa: classComponents.otherCollectedPaisa,
          detail,
        };
      }),
    );
  }
  await Promise.all(componentJobs);

  const totals = {
    totalStudents: activeStudentIdsInScope.size,
    studentsPaid: paidStudentIds.size,
    transactions: sumRows(result, 'transactions'),
    collectionPaisa: sumRows(result, 'collectionPaisa'),
    expectedPaisa: sumRows(result, 'expectedPaisa'),
    outstandingPaisa: sumRows(result, 'outstandingPaisa'),
    lifetimeExpectedPaisa: sumRows(result, 'lifetimeExpectedPaisa'),
    lifetimePaidPaisa: sumRows(result, 'lifetimePaidPaisa'),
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
    paymentGroups,
  };
}

export async function buildStudentStatement(db, studentId, { from, to } = {}) {
  await ensureAllObligations(db);
  const student = await db.get(
    `SELECT s.*, c.name AS class_name, tv.code AS van_code, tv.name AS van_name
     FROM students s
     LEFT JOIN classes c ON c.id = s.class_id
     LEFT JOIN transport_vans tv ON tv.id = s.van_id
     WHERE s.id = $1`,
    [studentId],
  );
  if (!student) return null;
  const obligations = (
    await db.all(
      `SELECT fo.*, c.name AS class_name FROM fee_obligations fo
       JOIN classes c ON c.id = fo.class_id
       WHERE fo.student_id = $1 ORDER BY fo.period ASC`,
      [studentId],
    )
  ).map((o) => ({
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
  const labelMap = methodLabelMap(await getPaymentMethods(db));
  const payments = (
    await db.all(
      `SELECT p.*, r.receipt_no, r.status AS receipt_status, c.name AS class_name,
              u.full_name AS entered_by_name
       FROM payments p
       LEFT JOIN receipts r ON r.payment_id = p.id
       JOIN classes c ON c.id = p.class_id
       JOIN users u ON u.id = p.entered_by
       WHERE p.student_id = $1
       ORDER BY p.payment_date ASC, p.id ASC`,
      [studentId],
    )
  ).map((p) => ({
    id: p.id,
    transactionNo: p.transaction_no,
    receiptNo: p.receipt_no,
    paymentDate: p.payment_date,
    createdAt: p.created_at,
    amountPaisa: p.amount_paisa,
    method: p.method,
    methodLabel: methodLabel(p.method, labelMap),
    className: p.class_name,
    status: p.status,
    reference: p.reference,
    remarks: p.remarks,
    enteredByName: p.entered_by_name,
  }));
  const history = (
    await db.all(
      `SELECT h.*, c.name AS class_name FROM student_class_history h
       JOIN classes c ON c.id = h.class_id
       WHERE h.student_id = $1 ORDER BY h.start_date ASC, h.id ASC`,
      [studentId],
    )
  ).map((h) => ({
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
    title: 'Student Contribution Statement',
    student: {
      id: student.id,
      registrationNo: student.registration_no,
      name: student.name,
      fatherName: student.father_name,
      contact: student.contact,
      admissionDate: student.admission_date,
      classId: student.class_id,
      className: student.class_name,
      status: student.status,
      statusDate: student.status_date,
      feeMethod: student.fee_method,
      transportFeePaisa: student.transport_fee_paisa ?? null,
      transportEnabled: Boolean(student.transport_enabled),
      vanId: student.van_id ?? null,
      vanCode: student.van_code ?? null,
      vanName: student.van_name ?? null,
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

// Session totals use the same posted payments and scheduled obligations as
// session reports. Aggregate each side separately to avoid multiplying rows.
export function sessionPaymentPosition(expected, paid) {
  const expectedPaisa = Math.max(0, Number(expected) || 0);
  const paidPaisa = Math.max(0, Number(paid) || 0);
  const status = paidPaisa > expectedPaisa ? 'OVERPAID'
    : expectedPaisa === 0 ? 'NO_DUES'
      : paidPaisa === expectedPaisa ? 'PAID'
        : paidPaisa > 0 ? 'PARTIAL' : 'UNPAID';
  return {
    expectedPaisa,
    paidPaisa,
    outstandingPaisa: Math.max(0, expectedPaisa - paidPaisa),
    overpaidPaisa: Math.max(0, paidPaisa - expectedPaisa),
    ratio: expectedPaisa > 0 ? paidPaisa / expectedPaisa : null,
    status,
  };
}

export async function buildSessionPaymentPositions(db, sessionId) {
  await ensureAllObligations(db);
  const session = await sessionRow(db, sessionId);
  if (!session) return null;
  const feeFlags = await loadFeeFlags(db);
  const duesPredicate = duesMemberSql('s', feeFlags);
  const expectedByStudent = new Map();
  for (const row of await sessionObligationRows(db, sessionId, feeFlags)) {
    expectedByStudent.set(row.student_id, (expectedByStudent.get(row.student_id) ?? 0) + row.amount_due_paisa);
  }
  const rows = await db.all(
    `WITH obligations AS (
       SELECT o.student_id, SUM(o.amount_due_paisa) AS expected
       FROM fee_obligations o JOIN academic_sessions a ON a.id = o.session_id
       JOIN students s ON s.id = o.student_id AND ${duesPredicate}
       WHERE o.session_id = $1 AND o.period BETWEEN substr(a.start_date, 1, 7) AND substr(a.end_date, 1, 7)
       GROUP BY o.student_id
     ), paid AS (
       SELECT p.student_id, SUM(p.amount_paisa) AS total
       FROM payments p JOIN academic_sessions a ON a.id = p.session_id
       WHERE p.session_id = $1 AND p.status = 'posted' AND p.payment_date BETWEEN a.start_date AND a.end_date
       GROUP BY p.student_id
     ), cohort AS (
       SELECT student_id FROM student_enrollments WHERE session_id = $1
       UNION SELECT student_id FROM obligations
       UNION SELECT student_id FROM paid
     )
     SELECT s.id, s.name, s.registration_no, c.name AS class_name,
            COALESCE(o.expected, 0) AS expected, COALESCE(p.total, 0) AS paid
     FROM cohort
     JOIN students s ON s.id = cohort.student_id
     LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.session_id = $1
     LEFT JOIN classes c ON c.id = e.class_id
     LEFT JOIN obligations o ON o.student_id = s.id
     LEFT JOIN paid p ON p.student_id = s.id
     ORDER BY LOWER(s.name), s.id`,
    [Number(sessionId)],
  );
  return {
    session: serializeSessionLite(session),
    students: rows.map((row) => ({
      studentId: row.id,
      name: row.name,
      registrationNo: row.registration_no,
      className: row.class_name ?? null,
      ...sessionPaymentPosition(expectedByStudent.get(row.id) ?? 0, row.paid),
    })),
  };
}

export async function buildDashboardOverview(db, { date, month, sessionId }) {
  await ensureAllObligations(db);
  const today = date || todayPKT();
  const period = month || currentPeriodPKT();
  const start = monthStart(period);
  const end = monthEnd(period);
  const year = period.slice(0, 4);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const session = sessionId ? await sessionRow(db, sessionId) : null;
  const sessionParam = sessionId ? Number(sessionId) : null;
  const feeFlags = await loadFeeFlags(db);
  const transportOnlyMode = isTransportOnlyMode(feeFlags);
  // Expected dues and outstanding always belong to the active dues cohort,
  // regardless of which fee categories are enabled.
  const studentDuesSql = duesMemberSql('s', feeFlags);
  const studentScopeSql = transportOnlyMode
    ? "status = 'active' AND transport_enabled = 1"
    : '1 = 1';

  const scalar = async (sql, params = []) => (await db.get(sql, params)) ?? {};

  const todayParams = [today];
  const todayFilter = sessionParam ? ` AND session_id = $${todayParams.push(sessionParam)}` : '';
  const monthParams = [start, end];
  const monthFilter = sessionParam ? ` AND session_id = $${monthParams.push(sessionParam)}` : '';
  const yearParams = [yearStart, yearEnd];
  const yearFilter = sessionParam ? ` AND session_id = $${yearParams.push(sessionParam)}` : '';
  const allParams = [];
  const allFilter = sessionParam ? ` AND session_id = $${allParams.push(sessionParam)}` : '';
  const expectedParams = [];
  const expectedFilter = sessionParam ? ` AND session_id = $${expectedParams.push(sessionParam)}` : '';
  const balanceParams = sessionParam ? [period, start, end, sessionParam] : [period, start, end];
  const promotedParams = sessionParam ? [sessionParam] : [];
  const promotedFilter = sessionParam ? ' AND to_session_id = $1' : '';
  const vanObsParams = [period];
  const vanObsFilter = sessionParam ? ` AND o.session_id = $${vanObsParams.push(sessionParam)}` : '';
  const vanPayParams = [start, end];
  const vanPayFilter = sessionParam ? ` AND p.session_id = $${vanPayParams.push(sessionParam)}` : '';
  const seriesFrom = addDays(today, -13);
  const seriesParams = [seriesFrom, today];
  const seriesFilter = sessionParam
    ? ` AND p.session_id = $${seriesParams.push(sessionParam)}`
    : '';
  const monthSeqParams = [start, end];
  const monthSeqFilter = sessionParam
    ? ` AND p.session_id = $${monthSeqParams.push(sessionParam)}`
    : '';
  const daySeqParams = [today];
  const daySeqFilter = sessionParam
    ? ` AND p.session_id = $${daySeqParams.push(sessionParam)}`
    : '';
  const allSeqParams = [];
  const allSeqFilter = sessionParam
    ? ` AND p.session_id = $${allSeqParams.push(sessionParam)}`
    : '';
  const monthObligationParams = [period];
  const monthObligationFilter = sessionParam
    ? ` AND o.session_id = $${monthObligationParams.push(sessionParam)}`
    : '';
  const allObligationParams = [];
  const allObligationFilter = sessionParam
    ? ` AND o.session_id = $${allObligationParams.push(sessionParam)}`
    : '';
  const monthStudentParams = [start, end, period];
  const monthStudentSessionIndex = sessionParam
    ? monthStudentParams.push(sessionParam)
    : null;
  const studentPaySessionFilter = monthStudentSessionIndex
    ? ` AND p.session_id = $${monthStudentSessionIndex}`
    : '';
  const studentObligationSessionFilter = monthStudentSessionIndex
    ? ` AND o.session_id = $${monthStudentSessionIndex}`
    : '';

  // Every dashboard query is independent, so run them concurrently. Each remote
  // Postgres round-trip costs ~300ms and sequential queries made this page crawl.
  const [
    todayStats,
    monthStats,
    yearStats,
    allStats,
    expectedRow,
    balanceStats,
    studentStats,
    promotedStats,
    classCountRow,
    receiptCountRow,
    componentTotals,
    seriesRows,
    monthDailyRows,
    classes,
    monthExpByClassRows,
    monthPayByClassRows,
    todayPayByClassRows,
    allPayByClassRows,
    allExpByClassRows,
    activeByClassRows,
    monthStudentRows,
    vans,
    transportStudentRows,
    vanObsRows,
    vanPayRows,
    labelMap,
  ] = await Promise.all([
    scalar(
      `SELECT COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions,
              COUNT(DISTINCT p.student_id) AS students
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date = $1${todayFilter}`,
      todayParams,
    ),
    scalar(
      `SELECT COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions,
              COUNT(DISTINCT p.student_id) AS students
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN $1 AND $2${monthFilter}`,
      monthParams,
    ),
    scalar(
      `SELECT COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN $1 AND $2${yearFilter}`,
      yearParams,
    ),
    scalar(
      `SELECT COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions,
              COUNT(DISTINCT p.student_id) AS students
       FROM payments p
       WHERE p.status = 'posted'${allFilter}`,
      allParams,
    ),
    scalar(
      `SELECT COALESCE(SUM(o.amount_due_paisa), 0) AS total
       FROM fee_obligations o JOIN students s ON s.id = o.student_id
       WHERE ${studentDuesSql}${expectedFilter}`,
      expectedParams,
    ),
    scalar(
      `SELECT
         COALESCE(SUM(CASE WHEN expected > paid THEN expected - paid ELSE 0 END), 0) AS outstanding,
         COALESCE(SUM(CASE WHEN paid > expected THEN paid - expected ELSE 0 END), 0) AS overpaid
       FROM (
         SELECT s.id,
           COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o
             WHERE o.student_id = s.id AND o.period = $1${sessionParam ? ' AND o.session_id = $4' : ''}), 0) AS expected,
           COALESCE((SELECT SUM(amount_paisa) FROM payments p
             WHERE p.student_id = s.id AND p.status = 'posted' AND p.payment_date BETWEEN $2 AND $3${sessionParam ? ' AND p.session_id = $4' : ''}), 0) AS paid
         FROM students s
         WHERE ${studentDuesSql}
       ) AS balances`,
      balanceParams,
    ),
    scalar(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN status = 'active' AND transport_enabled = 1 THEN 1 ELSE 0 END) AS active_transport,
              SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive,
              SUM(CASE WHEN status = 'transferred' THEN 1 ELSE 0 END) AS transferred,
              SUM(CASE WHEN status = 'graduated' THEN 1 ELSE 0 END) AS graduated,
              SUM(CASE WHEN status = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
              SUM(CASE WHEN admission_date BETWEEN $1 AND $2 THEN 1 ELSE 0 END) AS newly_registered
       FROM students
       WHERE ${studentScopeSql}`,
      [start, end],
    ),
    scalar(
      `SELECT COUNT(*) AS total FROM promotion_records
       WHERE status = 'applied'${promotedFilter}`,
      promotedParams,
    ),
    scalar('SELECT COUNT(*) AS c FROM classes WHERE active = 1'),
    scalar(
      `SELECT COUNT(*) AS c FROM receipts r
       JOIN payments p ON p.id = r.payment_id
       JOIN students s ON s.id = p.student_id
       WHERE r.status = $1 AND ${studentDuesSql}`,
      ['active'],
    ),
    feeComponentTotals(db, {
      fromPeriod: period,
      toPeriod: period,
      sessionId: sessionParam,
      activeTransportOnly: transportOnlyMode,
      activeDuesOnly: true,
    }),
    db.all(
      `SELECT p.payment_date, SUM(p.amount_paisa) AS total, COUNT(*) AS transactions
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN $1 AND $2${seriesFilter}
       GROUP BY p.payment_date`,
      seriesParams,
    ),
    db.all(
      `SELECT p.payment_date, SUM(p.amount_paisa) AS total, COUNT(*) AS transactions
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN $1 AND $2${monthSeqFilter}
       GROUP BY p.payment_date`,
      monthSeqParams,
    ),
    db.all('SELECT * FROM classes ORDER BY sort_order, name'),
    db.all(
      `SELECT o.class_id, SUM(o.amount_due_paisa) AS total, COUNT(DISTINCT o.student_id) AS students
       FROM fee_obligations o JOIN students s ON s.id = o.student_id
       WHERE o.period = $1 AND ${studentDuesSql}${monthObligationFilter}
       GROUP BY o.class_id`,
      monthObligationParams,
    ),
    db.all(
      `SELECT p.class_id, SUM(p.amount_paisa) AS total, COUNT(*) AS transactions,
              COUNT(DISTINCT p.student_id) AS students
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN $1 AND $2${monthSeqFilter}
       GROUP BY p.class_id`,
      monthSeqParams,
    ),
    db.all(
      `SELECT p.class_id, SUM(p.amount_paisa) AS total
       FROM payments p
       WHERE p.status = 'posted'
         AND p.payment_date = $1${daySeqFilter}
       GROUP BY p.class_id`,
      daySeqParams,
    ),
    db.all(
      `SELECT p.class_id, SUM(p.amount_paisa) AS total
       FROM payments p
       WHERE p.status = 'posted'${allSeqFilter}
       GROUP BY p.class_id`,
      allSeqParams,
    ),
    db.all(
      `SELECT o.class_id, SUM(o.amount_due_paisa) AS total
       FROM fee_obligations o JOIN students s ON s.id = o.student_id
       WHERE ${studentDuesSql}${allObligationFilter}
       GROUP BY o.class_id`,
      allObligationParams,
    ),
    db.all(
      `SELECT class_id, COUNT(*) AS c FROM students
       WHERE status = 'active' AND transport_enabled = 1 AND class_id IS NOT NULL
       GROUP BY class_id`,
    ),
    db.all(
      `SELECT o.class_id, o.student_id, o.amount_due_paisa AS expected,
              COALESCE(p.paid, 0) AS paid
       FROM fee_obligations o
       JOIN students s ON s.id = o.student_id
       LEFT JOIN (
         SELECT p.student_id, SUM(p.amount_paisa) AS paid
         FROM payments p
         WHERE p.status = 'posted' AND p.payment_date BETWEEN $1 AND $2${studentPaySessionFilter}
         GROUP BY p.student_id
       ) p ON p.student_id = o.student_id
       WHERE o.period = $3 AND ${studentDuesSql}${studentObligationSessionFilter}`,
      monthStudentParams,
    ),
    db.all('SELECT * FROM transport_vans ORDER BY sort_order, LOWER(code), id'),
    db.all(
      `SELECT s.id, s.name, s.father_name, s.registration_no, s.class_id,
              c.name AS class_name, s.van_id, s.transport_fee_paisa,
              tv.code AS van_code, tv.name AS van_name
       FROM students s
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN transport_vans tv ON tv.id = s.van_id
       WHERE s.status = 'active' AND s.transport_enabled = 1
       ORDER BY CASE WHEN c.sort_order IS NULL THEN 1 ELSE 0 END, c.sort_order,
                LOWER(s.name), s.id`,
    ),
    db.all(
      `SELECT o.id, o.student_id, o.period, o.amount_due_paisa, o.tuition_paisa,
              o.transport_paisa, o.other_paisa, o.discount_paisa,
              s.transport_enabled, s.van_id
       FROM fee_obligations o
       JOIN students s ON s.id = o.student_id
       WHERE o.period = $1 AND ${duesMemberSql('s', feeFlags)}${vanObsFilter}`,
      vanObsParams,
    ),
    db.all(
      `SELECT p.student_id, COALESCE(SUM(p.amount_paisa), 0) AS paid
       FROM payments p
       WHERE p.status = 'posted' AND p.payment_date BETWEEN $1 AND $2${vanPayFilter}
       GROUP BY p.student_id`,
      vanPayParams,
    ),
    getPaymentMethods(db).then(methodLabelMap),
  ]);

  const expectedTotal = expectedRow.total;
  const classCount = classCountRow.c;
  const receiptCount = receiptCountRow.c;
  const seriesMap = new Map(seriesRows.map((r) => [r.payment_date, r]));
  const last14Days = [];
  for (let i = 0; i < 14; i += 1) {
    const d = addDays(seriesFrom, i);
    const row = seriesMap.get(d);
    last14Days.push({ date: d, totalPaisa: row?.total ?? 0, transactions: row?.transactions ?? 0 });
  }

  const monthDailyMap = new Map(monthDailyRows.map((r) => [r.payment_date, r]));
  const daysInMonth = Number(end.slice(8, 10));
  const monthDaily = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const day = `${period}-${String(d).padStart(2, '0')}`;
    const row = monthDailyMap.get(day);
    monthDaily.push({ date: day, totalPaisa: row?.total ?? 0, transactions: row?.transactions ?? 0 });
  }

  const monthExpByClass = new Map(monthExpByClassRows.map((r) => [r.class_id, r]));
  const monthPayByClass = new Map(monthPayByClassRows.map((r) => [r.class_id, r]));
  const todayPayByClass = new Map(todayPayByClassRows.map((r) => [r.class_id, r]));
  const allPayByClass = new Map(allPayByClassRows.map((r) => [r.class_id, r]));
  const allExpByClass = new Map(allExpByClassRows.map((r) => [r.class_id, r]));
  const activeByClass = new Map(activeByClassRows.map((r) => [r.class_id, r.c]));
  const partialByClass = new Map();
  const outstandingByClass = new Map();
  for (const row of monthStudentRows) {
    const expected = Number(row.expected) || 0;
    const paid = Number(row.paid) || 0;
    const entry = partialByClass.get(row.class_id) ?? {
      partial: 0,
      pending: 0,
      paid: 0,
    };
    const bucket = paymentBucket(expected, paid);
    if (bucket === 'paid') entry.paid += 1;
    else if (bucket === 'partial') entry.partial += 1;
    else if (bucket === 'noPayment') entry.pending += 1;
    partialByClass.set(row.class_id, entry);
    outstandingByClass.set(
      row.class_id,
      (outstandingByClass.get(row.class_id) ?? 0) + Math.max(0, expected - paid),
    );
  }

  const classCards = classes
    .map((c) => {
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
        studentsPaid: counts.paid,
        studentsPartial: counts.partial,
        studentsPending: counts.pending,
        todayCollectionPaisa: todayPayByClass.get(c.id)?.total ?? 0,
        monthCollectionPaisa: paid,
        overallCollectionPaisa: allPaid,
        monthExpectedPaisa: exp,
        overallExpectedPaisa: allExp,
        outstandingPaisa: outstandingByClass.get(c.id) ?? 0,
        monthTransactions: monthPayByClass.get(c.id)?.transactions ?? 0,
      };
    })
    .filter(
      (card) =>
        card.totalStudents > 0 ||
        card.monthExpectedPaisa > 0 ||
        card.monthCollectionPaisa > 0 ||
        card.overallExpectedPaisa > 0 ||
        card.overallCollectionPaisa > 0,
    );

  const vanStats = new Map(
    vans.map((v) => [
      v.id,
      {
        vanId: v.id,
        code: v.code,
        name: v.name,
        driverName: v.driver_name ?? null,
        driverPhone: v.driver_phone ?? null,
        monthlyFeePaisa: Number(v.monthly_fee_paisa) || 0,
        capacity: v.capacity != null ? Number(v.capacity) : null,
        active: Boolean(v.active),
        sortOrder: Number(v.sort_order) || 0,
        studentCount: 0,
        monthExpectedPaisa: 0,
        monthCollectedPaisa: 0,
        monthOutstandingPaisa: 0,
      },
    ]),
  );
  const unassignedTransportStats = {
    vanId: null,
    code: 'UNASSIGNED',
    name: 'Unassigned Van',
    driverName: null,
    driverPhone: null,
    monthlyFeePaisa: 0,
    capacity: null,
    active: true,
    sortOrder: 9999,
    studentCount: 0,
    monthExpectedPaisa: 0,
    monthCollectedPaisa: 0,
    monthOutstandingPaisa: 0,
  };
  for (const row of transportStudentRows) {
    const target =
      row.van_id && vanStats.has(row.van_id) ? vanStats.get(row.van_id) : unassignedTransportStats;
    target.studentCount += 1;
  }
  const vanPayMap = new Map(vanPayRows.map((r) => [r.student_id, Number(r.paid) || 0]));
  for (const row of vanObsRows) {
    if (!row.transport_enabled && !(row.transport_paisa > 0)) continue;
    const allocation = allocatePaymentPool([row], vanPayMap.get(row.student_id) ?? 0);
    const expectedTransport = Math.max(0, Number(row.transport_paisa) || 0);
    const collectedTransport = Math.max(0, allocation.transportPaidPaisa || 0);
    if (expectedTransport <= 0 && collectedTransport <= 0 && !row.transport_enabled) continue;
    const target =
      row.van_id && vanStats.has(row.van_id) ? vanStats.get(row.van_id) : unassignedTransportStats;
    target.monthExpectedPaisa += expectedTransport;
    target.monthCollectedPaisa += collectedTransport;
    target.monthOutstandingPaisa += Math.max(0, expectedTransport - collectedTransport);
  }
  const vanCards = [...vanStats.values()];
  if (
    unassignedTransportStats.studentCount > 0 ||
    unassignedTransportStats.monthExpectedPaisa > 0 ||
    unassignedTransportStats.monthCollectedPaisa > 0
  ) {
    vanCards.push(unassignedTransportStats);
  }

  const monthObsByStudent = new Map();
  for (const row of vanObsRows) {
    const rows = monthObsByStudent.get(row.student_id);
    if (rows) rows.push(row);
    else monthObsByStudent.set(row.student_id, [row]);
  }
  const transportStudents = transportStudentRows.map((row) => {
    const obligations = monthObsByStudent.get(row.id) ?? [];
    const paidPaisa = vanPayMap.get(row.id) ?? 0;
    const allocation = allocatePaymentPool(obligations, paidPaisa);
    const monthExpectedPaisa = obligations.reduce(
      (total, item) => total + Math.max(0, Number(item.transport_paisa) || 0),
      0,
    );
    const monthCollectedPaisa = Math.max(
      0,
      Math.min(monthExpectedPaisa, Number(allocation.transportPaidPaisa) || 0),
    );
    return {
      studentId: row.id,
      name: row.name,
      fatherName: row.father_name ?? null,
      registrationNo: row.registration_no,
      classId: row.class_id ?? null,
      className: row.class_name ?? null,
      vanId: row.van_id ?? null,
      vanCode: row.van_code ?? null,
      vanName: row.van_name ?? null,
      customTransportFeePaisa: row.transport_fee_paisa ?? null,
      monthExpectedPaisa,
      monthCollectedPaisa,
      monthOutstandingPaisa: Math.max(0, monthExpectedPaisa - monthCollectedPaisa),
    };
  });

  const recent = (
    await db.all(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.method,
              s.name AS student_name, s.registration_no, c.name AS class_name,
              r.receipt_no, r.status AS receipt_status
       FROM payments p
       JOIN students s ON s.id = p.student_id
       JOIN classes c ON c.id = p.class_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       ${transportOnlyMode ? "WHERE s.status = 'active' AND s.transport_enabled = 1" : ''}
       ORDER BY p.created_at DESC, p.id DESC LIMIT 8`,
    )
  ).map((p) => ({
    id: p.id,
    transactionNo: p.transaction_no,
    paymentDate: p.payment_date,
    amountPaisa: p.amount_paisa,
    method: p.method,
    methodLabel: methodLabel(p.method, labelMap),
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
      monthExpectedPaisa: componentTotals.expectedPaisa,
      totalExpectedPaisa: expectedTotal,
      // Outstanding is calculated per student. Overpayments remain in collections.
      outstandingPaisa: Number(balanceStats.outstanding) || 0,
      overpaidPaisa: Number(balanceStats.overpaid) || 0,
      netOutstandingPaisa: expectedTotal - (allStats.total ?? 0),
      totalStudents: studentStats.total ?? 0,
      activeStudents: studentStats.active ?? 0,
      activeTransportStudents: studentStats.active_transport ?? 0,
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
    vanCards,
    transportStudents,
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
export async function buildSessionReport(db, sessionId) {
  await ensureAllObligations(db);
  const session = await sessionRow(db, sessionId);
  if (!session) return null;
  const id = Number(sessionId);
  const feeFlags = await loadFeeFlags(db);

  const summary = await sessionSummary(db, id, feeFlags);
  const periods = sessionPeriods(session);

  const componentTotals = await feeComponentTotals(db, {
    sessionId: id,
    fromPeriod: session.start_date.slice(0, 7),
    toPeriod: session.end_date.slice(0, 7),
    activeTransportOnly: isTransportOnlyMode(feeFlags),
  });

  const obligations = await sessionObligationRows(db, id, feeFlags);
  const monthMap = new Map();
  const classMap = new Map();
  const expectedByStudentPeriod = new Map();
  for (const row of obligations) {
    for (const [map, key] of [[monthMap, row.period], [classMap, row.class_id]]) {
      const total = map.get(key) ?? { expected: 0, tuition: 0, transport: 0, other: 0, discount: 0 };
      total.expected += row.amount_due_paisa;
      total.tuition += row.tuition_paisa;
      total.transport += row.transport_paisa;
      total.other += row.other_paisa;
      total.discount += row.discount_paisa;
      map.set(key, total);
    }
    const key = `${row.student_id}:${row.period}`;
    const entry = expectedByStudentPeriod.get(key);
    if (entry) entry.expected += row.amount_due_paisa;
    else expectedByStudentPeriod.set(key, { expected: row.amount_due_paisa, classId: row.class_id });
  }
  const monthCollected = new Map(
    (
      await db.all(
        `SELECT substr(p.payment_date, 1, 7) AS period,
                COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions
         FROM payments p
         WHERE p.status = 'posted' AND p.session_id = $1 AND p.payment_date BETWEEN $2 AND $3
         GROUP BY period`,
        [id, session.start_date, session.end_date],
      )
    ).map((r) => [r.period, r]),
  );
  const paidByStudentPeriod = new Map(
    (
      await db.all(
        `SELECT p.student_id, substr(p.payment_date, 1, 7) AS period,
                COALESCE(SUM(p.amount_paisa), 0) AS total
         FROM payments p
         WHERE p.status = 'posted' AND p.session_id = $1 AND p.payment_date BETWEEN $2 AND $3
         GROUP BY p.student_id, substr(p.payment_date, 1, 7)`,
        [id, session.start_date, session.end_date],
      )
    ).map((r) => [`${r.student_id}:${r.period}`, Number(r.total) || 0]),
  );
  const outstandingByMonth = new Map();
  const outstandingByClass = new Map();
  for (const [key, entry] of expectedByStudentPeriod) {
    const paid = paidByStudentPeriod.get(key) ?? 0;
    const outstanding = Math.max(0, entry.expected - paid);
    const period = key.slice(key.indexOf(':') + 1);
    outstandingByMonth.set(period, (outstandingByMonth.get(period) ?? 0) + outstanding);
    outstandingByClass.set(
      entry.classId,
      (outstandingByClass.get(entry.classId) ?? 0) + outstanding,
    );
  }
  const months = periods.map((period) => {
    const row = monthMap.get(period);
    const collected = monthCollected.get(period);
    return {
      period,
      monthLabel: monthLabel(period),
      expectedPaisa: row?.expected ?? 0,
      collectedPaisa: collected?.total ?? 0,
      outstandingPaisa: outstandingByMonth.get(period) ?? 0,
      transactions: collected?.transactions ?? 0,
      tuitionPaisa: row?.tuition ?? 0,
      transportPaisa: row?.transport ?? 0,
      otherPaisa: row?.other ?? 0,
      discountPaisa: row?.discount ?? 0,
    };
  });

  const classRows = await db.all(
    `SELECT c.id, c.name, c.sort_order,
            COUNT(DISTINCT e.student_id) AS students
     FROM classes c
     LEFT JOIN student_enrollments e ON e.class_id = c.id AND e.session_id = $1
     GROUP BY c.id ORDER BY c.sort_order, c.name`,
    [id],
  );
  const classCollected = new Map(
    (
      await db.all(
        `SELECT p.class_id, COALESCE(SUM(p.amount_paisa), 0) AS total, COUNT(*) AS transactions
         FROM payments p
         WHERE p.status = 'posted' AND p.session_id = $1 AND p.payment_date BETWEEN $2 AND $3
         GROUP BY p.class_id`,
        [id, session.start_date, session.end_date],
      )
    ).map((r) => [r.class_id, r]),
  );
  const classes = classRows.map((row) => {
    const collected = classCollected.get(row.id);
    const expected = classMap.get(row.id) ?? { expected: 0, tuition: 0, transport: 0, other: 0, discount: 0 };
    return {
      classId: row.id,
      className: row.name,
      sortOrder: row.sort_order,
      students: row.students,
      expectedPaisa: expected.expected,
      collectedPaisa: collected?.total ?? 0,
      outstandingPaisa: outstandingByClass.get(row.id) ?? 0,
      transactions: collected?.transactions ?? 0,
      tuitionPaisa: expected.tuition,
      transportPaisa: expected.transport,
      otherPaisa: expected.other,
      discountPaisa: expected.discount,
    };
  });

  return {
    session: serializeSessionLite(session),
    feeFlags,
    counts: summary.counts,
    money: {
      ...summary.money,
      outstandingPaisa: months.reduce((total, month) => total + month.outstandingPaisa, 0),
      tuitionCollectedPaisa: componentTotals.tuitionCollectedPaisa,
      transportCollectedPaisa: componentTotals.transportCollectedPaisa,
      otherCollectedPaisa: componentTotals.otherCollectedPaisa,
    },
    months,
    classes,
    generatedAt: nowIso(),
  };
}

export async function buildClassDetail(db, classId, { date, month }) {
  const overview = await buildDashboardOverview(db, { date, month });
  const card = overview.classCards.find((c) => c.classId === Number(classId));
  const klass = await db.get('SELECT * FROM classes WHERE id = $1', [Number(classId)]);
  if (!klass) return null;
  const students = await db.all(
    `SELECT s.*, c.name AS class_name FROM students s
     LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.class_id = $1 ORDER BY s.name`,
    [Number(classId)],
  );
  const monthStartDate = monthStart(month || currentPeriodPKT());
  const monthEndDate = monthEnd(month || currentPeriodPKT());
  const studentFinancials = await db.all(
    `SELECT s.id,
      COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o WHERE o.student_id = s.id), 0) AS expected,
      COALESCE((SELECT SUM(amount_paisa) FROM payments p WHERE p.student_id = s.id AND p.status = 'posted'), 0) AS paid,
      COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations o WHERE o.student_id = s.id AND o.period BETWEEN $1 AND $2), 0) AS month_expected,
      COALESCE((SELECT SUM(amount_paisa) FROM payments p WHERE p.student_id = s.id AND p.status = 'posted' AND p.payment_date BETWEEN $3 AND $4), 0) AS month_paid
     FROM students s WHERE s.class_id = $5`,
    [periodOf(monthStartDate), periodOf(monthEndDate), monthStartDate, monthEndDate, Number(classId)],
  );
  const finMap = new Map(studentFinancials.map((f) => [f.id, f]));
  const monthPayments = (
    await db.all(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.method,
              p.reference, p.remarks, s.name AS student_name, s.registration_no,
              r.receipt_no
       FROM payments p
       JOIN students s ON s.id = p.student_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.class_id = $1 AND p.status = 'posted'
         AND p.payment_date BETWEEN $2 AND $3
       ORDER BY p.payment_date DESC, p.id DESC`,
      [Number(classId), monthStartDate, monthEndDate],
    )
  ).map((p) => ({
    id: p.id,
    transactionNo: p.transaction_no,
    paymentDate: p.payment_date,
    amountPaisa: Number(p.amount_paisa) || 0,
    method: p.method,
    methodLabel: methodLabel(p.method),
    reference: p.reference ?? null,
    remarks: p.remarks ?? null,
    studentName: p.student_name,
    registrationNo: p.registration_no,
    receiptNo: p.receipt_no ?? null,
  }));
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
    monthPayments,
    monthLabel: overview.monthLabel,
    date: overview.date,
    month: overview.month,
  };
}

export async function globalSearch(db, q) {
  const term = `%${q}%`;
  // Trigram GIN indexes accelerate these leading-wildcard ILIKE searches.
  // Run the three independent lookups in parallel.
  const [students, payments, classes] = await Promise.all([
    db.all(
      `SELECT s.id, s.registration_no, s.name, s.father_name, s.status, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.name ILIKE $1 OR s.registration_no ILIKE $2 OR s.father_name ILIKE $3
       ORDER BY s.name LIMIT 6`,
      [term, term, term],
    ),
    db.all(
      `SELECT p.id, p.transaction_no, p.payment_date, p.amount_paisa, p.status,
              s.name AS student_name, s.registration_no, r.receipt_no
       FROM payments p JOIN students s ON s.id = p.student_id
       LEFT JOIN receipts r ON r.payment_id = p.id
       WHERE p.transaction_no ILIKE $1 OR r.receipt_no ILIKE $2
       ORDER BY p.id DESC LIMIT 6`,
      [term, term],
    ),
    db.all(
      `SELECT id, name, active FROM classes WHERE name ILIKE $1 ORDER BY sort_order LIMIT 5`,
      [term],
    ),
  ]);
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
