import { formatDateLong, formatDateTimePKT, formatPaisa, nowIso } from '../util.js';
import { methodLabel } from '../services/reports.js';

const STATUS_LABELS = {
  PAID: 'Paid',
  PARTIAL: 'Partial',
  UNPAID: 'Unpaid',
  OVERPAID: 'Overpaid',
  NO_DUES: 'No dues',
  posted: 'Posted',
  reversed: 'Reversed',
  corrected: 'Corrected',
  active: 'Active',
  inactive: 'Inactive',
  transferred: 'Transferred',
  graduated: 'Graduated',
  withdrawn: 'Withdrawn',
};

function statusLabel(value) {
  return STATUS_LABELS[value] ?? value ?? '—';
}

function money(value) {
  return formatPaisa(value, { symbol: true });
}

function dateLabel(value) {
  return value ? formatDateLong(value) : '—';
}

function method(value) {
  return methodLabel(value);
}

const COL = {
  sr: { key: 'srNo', label: 'Sr.', width: 26, type: 'number', align: 'right' },
  student: { key: 'studentName', label: 'Student Name', width: 100, type: 'text' },
  father: { key: 'fatherName', label: "Father's Name", width: 100, type: 'text' },
  reg: { key: 'registrationNo', label: 'Registration No.', width: 70, type: 'text' },
  className: { key: 'className', label: 'Class', width: 52, type: 'text' },
  date: { key: 'paymentDate', label: 'Payment Date', width: 58, type: 'date' },
  entryDate: { key: 'createdAt', label: 'Entry Date', width: 76, type: 'datetime' },
  amount: { key: 'amountPaisa', label: 'Amount Paid', width: 68, type: 'money', align: 'right' },
  method: { key: 'methodLabel', label: 'Method', width: 55, type: 'text' },
  receipt: { key: 'receiptNo', label: 'Receipt No.', width: 76, type: 'text' },
  txn: { key: 'transactionNo', label: 'Transaction No.', width: 86, type: 'text' },
  enteredBy: { key: 'enteredByName', label: 'Entered By', width: 78, type: 'text' },
};

function col(key, overrides = {}) {
  return { ...COL[key], ...overrides };
}

function totalRow(label, value, type = 'money') {
  return { label, value, type };
}

function monthlyStudentStatusRank(row) {
  if (row.status === 'OVERPAID') return 0;
  if (row.status === 'PAID') return 1;
  if (row.status === 'PARTIAL') return 2;
  return 3;
}

function formatCell(value, type) {
  if (value == null || value === '') return '—';
  if (type === 'money') return money(value);
  if (type === 'date') return dateLabel(value);
  if (type === 'datetime') return formatDateTimePKT(value);
  if (type === 'percent') return `${Number(value).toFixed(1)}%`;
  if (type === 'status') return statusLabel(value);
  if (type === 'number') return new Intl.NumberFormat('en-PK').format(value);
  return String(value);
}

export { formatCell, money, dateLabel, method, statusLabel };

export function buildReportDocument(
  report,
  {
    orgName,
    generatedBy,
    generatedAt = nowIso(),
    tuitionFeeEnabled = true,
    otherFeeEnabled = true,
  },
) {
  const tuitionEnabled = report.feeFlags?.tuitionFeeEnabled ?? tuitionFeeEnabled;
  const otherEnabled = report.feeFlags?.otherFeeEnabled ?? otherFeeEnabled;
  const meta = [{ label: 'Organization', value: orgName }];
  const summary = [];
  const tables = [];
  let title = report.title;
  let subtitle = '';
  let filename = 'report';
  let reportKind = report.kind;

  if (report.kind === 'student-directory') {
    subtitle = 'Students by class';
    filename = 'student-directory';
    const transportTotal =
      report.transportStudents ??
      report.classes.reduce(
        (total, klass) => total + klass.rows.filter((row) => row.transportEnabled).length,
        0,
      );
    summary.push(
      { label: 'Students', value: String(report.totalStudents) },
      { label: 'Transport Students', value: String(transportTotal) },
      { label: 'Classes', value: String(report.classes.length) },
    );
    const columns = [
      col('reg'),
      col('student', { width: 108 }),
      col('father', { width: 96 }),
      { key: 'admissionDate', label: 'Admission Date', width: 64, type: 'date' },
      { key: 'status', label: 'Status', width: 50, type: 'status' },
      {
        key: 'transportLabel',
        label: 'Transport',
        width: 46,
        type: 'text',
        value: (row) => (row.transportEnabled ? 'Yes' : 'No'),
      },
      {
        key: 'vanLabel',
        label: 'Van',
        width: 78,
        type: 'text',
        value: (row) => {
          if (!row.transportEnabled) return '—';
          const parts = [row.vanCode, row.vanName].filter(Boolean);
          return parts.length ? parts.join(' · ') : 'Unassigned';
        },
      },
    ];
    for (const klass of report.classes) {
      tables.push({ title: klass.name, columns, rows: klass.rows });
    }
    if (!tables.length) tables.push({ title: 'Students', columns, rows: [] });
  } else if (report.kind === 'daily') {
    subtitle = `${dateLabel(report.date)} · ${report.filters.className}`;
    filename = `daily-collection-${report.date}`;
    meta.push(
      { label: 'Report', value: 'Daily Contribution Collection' },
      { label: 'Date', value: dateLabel(report.date) },
      { label: 'Class', value: report.filters.className },
      { label: 'Payment Method', value: report.filters.methodLabel },
    );
    summary.push(
      { label: 'Students Paid', value: String(report.summary.totalStudents) },
      { label: 'Transactions', value: String(report.summary.totalTransactions) },
      { label: 'Total Collection', value: money(report.summary.totalCollectionPaisa) },
      {
        label: 'Void / Corrected (excluded)',
        value: `${report.summary.excludedTransactions} · ${money(report.summary.excludedAmountPaisa)}`,
      },
    );
    tables.push({
      title: 'Payment Transactions',
      columns: [
        col('sr'),
        col('student', { width: 105 }),
        col('reg', { width: 64 }),
        col('className', { width: 48 }),
        col('date', { width: 58 }),
        col('amount', { width: 66 }),
        col('method', { width: 50 }),
      ],
      rows: report.rows,
      totals: {
        studentName: 'Grand Total',
        amountPaisa: report.summary.totalCollectionPaisa,
      },
    });
    tables.push({
      title: 'Class-Wise Collection',
      columns: [
        { key: 'className', label: 'Class', width: 200, type: 'text' },
        { key: 'students', label: 'Students', width: 70, type: 'number', align: 'right' },
        { key: 'transactions', label: 'Transactions', width: 80, type: 'number', align: 'right' },
        { key: 'totalPaisa', label: 'Collection', width: 110, type: 'money', align: 'right' },
      ],
      rows: report.classBreakdown,
      totals: {
        className: 'Total',
        students: report.summary.totalStudents,
        transactions: report.summary.totalTransactions,
        totalPaisa: report.summary.totalCollectionPaisa,
      },
    });
  } else if (report.kind === 'monthly-range') {
    const reports = report.reports ?? [];
    const first = reports[0];
    const last = reports[reports.length - 1];
    const periodText =
      reports.length <= 1
        ? first?.monthLabel ?? ''
        : `${first?.monthLabel ?? ''} to ${last?.monthLabel ?? ''}`;
    subtitle = `${periodText} - ${first?.filters.className ?? 'All Classes'}`;
    filename = `monthly-collection-${report.fromMonth}-to-${report.toMonth}`;
    meta.push(
      { label: 'Report', value: 'Monthly Contribution Collection (Multiple Months)' },
      {
        label: 'Months',
        value: `${periodText} (${reports.length} month${reports.length === 1 ? '' : 's'})`,
      },
      { label: 'Class', value: first?.filters.className ?? 'All Classes' },
      { label: 'Contribution Period', value: `${dateLabel(report.from)} to ${dateLabel(report.to)}` },
    );
    if (report.filters.studentScope) {
      meta.push({ label: 'Student Scope', value: report.filters.studentScope });
    }
    summary.push(
      { label: 'Months Included', value: String(report.summary.totalMonths) },
      { label: 'Transactions', value: String(report.summary.totalTransactions) },
      { label: 'Collection excluding overpaid', value: money(report.summary.totalCollectionPaisa - report.summary.totalOverpaidPaisa) },
      { label: 'Overpaid', value: money(report.summary.totalOverpaidPaisa) },
      { label: 'Total Collection (incl. overpaid)', value: money(report.summary.totalCollectionPaisa) },
      { label: 'Expected Contributions', value: money(report.summary.totalExpectedPaisa) },
      { label: 'Collection Rate', value: `${report.summary.collectionRate}%` },
      {
        label: 'Outstanding (period end)',
        value: money(report.summary.totalOutstandingPaisa),
      },
    );

    tables.push({
      title: 'Monthly Summary',
      columns: [
        { key: 'monthLabel', label: 'Month', width: 82, type: 'text' },
        { key: 'totalStudents', label: 'Students', width: 46, type: 'number', align: 'right' },
        { key: 'studentsPaid', label: 'Paid', width: 34, type: 'number', align: 'right' },
        { key: 'studentsPartial', label: 'Partial', width: 38, type: 'number', align: 'right' },
        { key: 'studentsNoPayment', label: 'No Pay', width: 40, type: 'number', align: 'right' },
        { key: 'totalTransactions', label: 'Txns', width: 36, type: 'number', align: 'right' },
        { key: 'totalExpectedPaisa', label: 'Expected', width: 64, type: 'money', align: 'right' },
        { key: 'totalCollectionPaisa', label: 'Collected', width: 64, type: 'money', align: 'right' },
        { key: 'totalOverpaidPaisa', label: 'Overpaid', width: 55, type: 'money', align: 'right' },
        { key: 'collectionRate', label: 'Rate', width: 38, type: 'percent', align: 'right' },
      ],
      rows: reports.map((monthly) => ({
        ...monthly.summary,
        month: monthly.month,
        monthLabel: monthly.monthLabel,
      })),
      totals: {
        monthLabel: 'Total',
        totalTransactions: report.summary.totalTransactions,
        totalExpectedPaisa: report.summary.totalExpectedPaisa,
        totalCollectionPaisa: report.summary.totalCollectionPaisa,
        collectionRate: report.summary.collectionRate,
      },
    });

    const studentRows = [];
    for (const monthly of reports) {
      const sortedRows = [...monthly.rows].sort(
        (a, b) =>
          monthlyStudentStatusRank(a) - monthlyStudentStatusRank(b) ||
          a.classSort - b.classSort ||
          a.studentName.localeCompare(b.studentName, undefined, { sensitivity: 'base' }),
      );
      for (const row of sortedRows) {
        studentRows.push({
          ...row,
          month: monthly.month,
          monthLabel: monthly.monthLabel,
        });
      }
    }
    tables.push({
      title: 'Student Payment Details',
      columns: [
        { key: 'monthLabel', label: 'Month', width: 58, type: 'text' },
        { key: 'studentName', label: 'Student', width: 86, type: 'text' },
        { key: 'registrationNo', label: 'Reg. No.', width: 56, type: 'text' },
        { key: 'className', label: 'Class', width: 40, type: 'text' },
        {
          key: 'paymentDatesText',
          label: 'Payment Dates',
          width: 104,
          type: 'text',
          value: (row) =>
            row.paymentDates.length
              ? row.paymentDates
                  .map((d) => `${d.date.slice(8, 10)} ${dateLabel(d.date).slice(3)}`)
                  .join(', ')
              : '-',
        },
        { key: 'monthPaidPaisa', label: 'Paid', width: 56, type: 'money', align: 'right' },
        { key: 'monthOverpaidPaisa', label: 'Overpaid', width: 55, type: 'money', align: 'right' },
        { key: 'monthExpectedPaisa', label: 'Expected', width: 54, type: 'money', align: 'right' },
        { key: 'monthPaymentBasisPaisa', label: 'Payment basis', width: 58, type: 'money', align: 'right' },
        { key: 'status', label: 'Status', width: 32, type: 'status' },
      ],
      rows: studentRows,
      totals: {
        studentName: 'Grand Total',
        monthPaidPaisa: report.summary.totalCollectionPaisa,
        monthOverpaidPaisa: report.summary.totalOverpaidPaisa,
        monthExpectedPaisa: report.summary.totalExpectedPaisa,
      },
    });

    const dayWiseGroups = new Map();
    for (const monthly of reports) {
      for (const row of monthly.rows) {
        for (const payment of row.paymentDates ?? []) {
          const group = dayWiseGroups.get(payment.date) ?? {
            key: payment.date,
            label: dateLabel(payment.date),
            rows: [],
          };
          group.rows.push({
            groupLabel: dateLabel(payment.date),
            monthLabel: monthly.monthLabel,
            studentName: row.studentName,
            registrationNo: row.registrationNo,
            className: row.className,
            receiptNo: payment.receiptNo ?? null,
            methodLabel: payment.methodLabel,
            amountPaisa: payment.amountPaisa,
          });
          dayWiseGroups.set(payment.date, group);
        }
      }
    }
    if (dayWiseGroups.size) {
      tables.push({
        title: 'Day-wise Collection',
        columns: [
          { key: 'monthLabel', label: 'Month', width: 58, type: 'text' },
          { key: 'groupLabel', label: 'Payment Date', width: 78, type: 'text' },
          { key: 'studentName', label: 'Student', width: 88, type: 'text' },
          { key: 'registrationNo', label: 'Reg. No.', width: 54, type: 'text' },
          { key: 'className', label: 'Class', width: 44, type: 'text' },
          { key: 'methodLabel', label: 'Method', width: 46, type: 'text' },
          { key: 'amountPaisa', label: 'Amount', width: 52, type: 'money', align: 'right' },
        ],
        rows: [...dayWiseGroups.values()]
          .sort((a, b) => a.key.localeCompare(b.key))
          .flatMap((group) => group.rows),
        totals: { groupLabel: 'Total Collected', amountPaisa: report.summary.totalCollectionPaisa },
      });
    }

    const classRows = reports.flatMap((monthly) =>
      monthly.classSummary.map((row) => ({
        ...row,
        month: monthly.month,
        monthLabel: monthly.monthLabel,
      })),
    );
    if (classRows.length) {
      tables.push({
        title: 'Class-Wise Summary by Month',
        columns: [
          { key: 'monthLabel', label: 'Month', width: 64, type: 'text' },
          { key: 'className', label: 'Class', width: 72, type: 'text' },
          { key: 'totalStudents', label: 'Students', width: 44, type: 'number', align: 'right' },
          { key: 'studentsPaid', label: 'Paid', width: 34, type: 'number', align: 'right' },
          { key: 'studentsPartial', label: 'Partial', width: 38, type: 'number', align: 'right' },
          { key: 'studentsNoPayment', label: 'No Pay', width: 38, type: 'number', align: 'right' },
          { key: 'transactions', label: 'Txns', width: 34, type: 'number', align: 'right' },
          { key: 'collectionPaisa', label: 'Collection', width: 64, type: 'money', align: 'right' },
          { key: 'expectedPaisa', label: 'Expected', width: 62, type: 'money', align: 'right' },
        ],
        rows: classRows,
        totals: {
          monthLabel: 'Grand Total',
          transactions: report.summary.totalTransactions,
          collectionPaisa: report.summary.totalCollectionPaisa,
          expectedPaisa: report.summary.totalExpectedPaisa,
        },
      });
    }
  } else if (report.kind === 'monthly') {
    subtitle = `${report.monthLabel} · ${report.filters.className}`;
    filename = `monthly-collection-${report.month}`;
    meta.push(
      { label: 'Report', value: 'Monthly Contribution Collection' },
      { label: 'Month', value: report.monthLabel },
      { label: 'Class', value: report.filters.className },
      { label: 'Contribution Period', value: `${dateLabel(report.from)} to ${dateLabel(report.to)}` },
    );
    if (report.filters.studentScope) {
      meta.push({ label: 'Student Scope', value: report.filters.studentScope });
    }
    summary.push(
      { label: 'Students in Report', value: String(report.summary.totalStudents) },
      { label: 'Students Paid', value: String(report.summary.studentsPaid) },
      { label: 'Partial Payments', value: String(report.summary.studentsPartial) },
      { label: 'No Payment', value: String(report.summary.studentsNoPayment) },
      { label: 'Transactions', value: String(report.summary.totalTransactions) },
      { label: 'Collection excluding overpaid', value: money(report.summary.totalCollectionPaisa - report.summary.totalOverpaidPaisa) },
      { label: 'Overpaid', value: money(report.summary.totalOverpaidPaisa) },
      { label: 'Monthly Collection (incl. overpaid)', value: money(report.summary.totalCollectionPaisa) },
      { label: 'Expected Contributions', value: money(report.summary.totalExpectedPaisa) },
      { label: 'Collection Rate', value: `${report.summary.collectionRate}%` },
    );
    tables.push({
      title: 'Student Payment Details',
      columns: [
        { key: 'studentName', label: 'Student', width: 90, type: 'text' },
        { key: 'registrationNo', label: 'Reg. No.', width: 58, type: 'text' },
        { key: 'className', label: 'Class', width: 42, type: 'text' },
        {
          key: 'paymentDatesText',
          label: 'Payment Dates',
          width: 118,
          type: 'text',
          value: (row) =>
            row.paymentDates.length
              ? row.paymentDates.map((d) => `${d.date.slice(8, 10)} ${dateLabel(d.date).slice(3)}`).join(', ')
              : '—',
        },
        { key: 'monthPaidPaisa', label: 'Paid', width: 58, type: 'money', align: 'right' },
        { key: 'monthOverpaidPaisa', label: 'Overpaid', width: 55, type: 'money', align: 'right' },
        { key: 'monthExpectedPaisa', label: 'Expected', width: 55, type: 'money', align: 'right' },
        { key: 'monthPaymentBasisPaisa', label: 'Payment basis', width: 58, type: 'money', align: 'right' },
        { key: 'status', label: 'Status', width: 32, type: 'status' },
      ],
      rows: [...report.rows].sort(
        (a, b) =>
          monthlyStudentStatusRank(a) - monthlyStudentStatusRank(b) ||
          a.classSort - b.classSort ||
          a.studentName.localeCompare(b.studentName, undefined, { sensitivity: 'base' }),
      ),
      totals: {
        studentName: 'Grand Total',
        monthPaidPaisa: report.summary.totalCollectionPaisa,
        monthOverpaidPaisa: report.summary.totalOverpaidPaisa,
        monthExpectedPaisa: report.summary.totalExpectedPaisa,
      },
    });
    const dayWiseGroups = new Map();
    for (const row of report.rows) {
      for (const payment of row.paymentDates ?? []) {
        const group = dayWiseGroups.get(payment.date) ?? {
          key: payment.date,
          label: dateLabel(payment.date),
          rows: [],
        };
        group.rows.push({
          groupLabel: dateLabel(payment.date),
          studentName: row.studentName,
          registrationNo: row.registrationNo,
          className: row.className,
          receiptNo: payment.receiptNo ?? null,
          methodLabel: payment.methodLabel,
          amountPaisa: payment.amountPaisa,
        });
        dayWiseGroups.set(payment.date, group);
      }
    }
    if (dayWiseGroups.size) {
      tables.push({
        title: 'Day-wise Collection',
        columns: [
          { key: 'groupLabel', label: 'Payment Date', width: 78, type: 'text' },
          { key: 'studentName', label: 'Student', width: 88, type: 'text' },
          { key: 'registrationNo', label: 'Reg. No.', width: 54, type: 'text' },
          { key: 'className', label: 'Class', width: 44, type: 'text' },
          { key: 'methodLabel', label: 'Method', width: 46, type: 'text' },
          { key: 'amountPaisa', label: 'Amount', width: 52, type: 'money', align: 'right' },
        ],
        rows: [...dayWiseGroups.values()]
          .sort((a, b) => a.key.localeCompare(b.key))
          .flatMap((group) => group.rows),
        totals: { groupLabel: 'Total Collected', amountPaisa: report.summary.totalCollectionPaisa },
      });
    }
    tables.push({
      title: 'Class-Wise Monthly Summary',
      columns: [
        { key: 'className', label: 'Class', width: 90, type: 'text' },
        { key: 'totalStudents', label: 'Students', width: 48, type: 'number', align: 'right' },
        { key: 'studentsPaid', label: 'Paid', width: 40, type: 'number', align: 'right' },
        { key: 'studentsPartial', label: 'Partial', width: 42, type: 'number', align: 'right' },
        { key: 'studentsNoPayment', label: 'No Pay', width: 44, type: 'number', align: 'right' },
        { key: 'transactions', label: 'Txns', width: 38, type: 'number', align: 'right' },
        { key: 'collectionPaisa', label: 'Collection', width: 70, type: 'money', align: 'right' },
        { key: 'expectedPaisa', label: 'Expected', width: 65, type: 'money', align: 'right' },
      ],
      rows: report.classSummary,
      totals: {
        className: 'Grand Total',
        totalStudents: report.summary.totalStudents,
        studentsPaid: report.summary.studentsPaid,
        studentsPartial: report.summary.studentsPartial,
        studentsNoPayment: report.summary.studentsNoPayment,
        transactions: report.summary.totalTransactions,
        collectionPaisa: report.summary.totalCollectionPaisa,
        expectedPaisa: report.summary.totalExpectedPaisa,
      },
    });
  } else if (report.kind === 'class-wise') {
    subtitle = `${dateLabel(report.from)} to ${dateLabel(report.to)} · ${report.filters.className}`;
    filename = `class-wise-${report.from}-to-${report.to}`;
    meta.push(
      { label: 'Report', value: 'Class-Wise Financial Report' },
      { label: 'From', value: dateLabel(report.from) },
      { label: 'To', value: dateLabel(report.to) },
      { label: 'Class', value: report.filters.className },
    );
    summary.push(
      { label: 'Students', value: String(report.totals.totalStudents) },
      { label: 'Students Paid', value: String(report.totals.studentsPaid) },
      { label: 'Transactions', value: String(report.totals.transactions) },
      { label: 'Collection (Range)', value: money(report.totals.collectionPaisa) },
      { label: 'Expected (Range)', value: money(report.totals.expectedPaisa) },
      { label: 'Remaining (All Time)', value: money(report.totals.outstandingPaisa) },
      { label: 'Billed (All Time)', value: money(report.totals.lifetimeExpectedPaisa) },
      { label: 'Paid (All Time)', value: money(report.totals.lifetimePaidPaisa) },
    );
    const detail = report.classes.flatMap((c) =>
      (c.detail || []).map((d) => ({ ...d, className: c.className })),
    );
    if (detail.length) {
      tables.push({
        title: report.filters.classId ? `${report.filters.className} — Student Detail` : 'Student Detail',
        columns: [
          { key: 'className', label: 'Class', width: 48, type: 'text' },
          { key: 'studentName', label: 'Student', width: 95, type: 'text' },
          { key: 'registrationNo', label: 'Reg. No.', width: 62, type: 'text' },
          { key: 'lifetimeExpectedPaisa', label: 'Billed (All)', width: 62, type: 'money', align: 'right' },
          { key: 'lifetimePaidPaisa', label: 'Paid (All)', width: 60, type: 'money', align: 'right' },
          { key: 'outstandingPaisa', label: 'Remaining', width: 62, type: 'money', align: 'right' },
          { key: 'paidPaisa', label: 'Paid (Range)', width: 60, type: 'money', align: 'right' },
          { key: 'status', label: 'Status', width: 40, type: 'status' },
        ],
        rows: detail,
        totals: {
          studentName: 'Total',
          lifetimeExpectedPaisa: report.totals.lifetimeExpectedPaisa,
          lifetimePaidPaisa: report.totals.lifetimePaidPaisa,
          outstandingPaisa: report.totals.outstandingPaisa,
          paidPaisa: report.totals.collectionPaisa,
        },
      });
    }
    tables.push({
      title: 'Class-Wise Summary',
      columns: [
        { key: 'className', label: 'Class', width: 120, type: 'text' },
        { key: 'totalStudents', label: 'Students', width: 48, type: 'number', align: 'right' },
        { key: 'studentsPaid', label: 'Paid', width: 40, type: 'number', align: 'right' },
        { key: 'transactions', label: 'Txns', width: 38, type: 'number', align: 'right' },
        { key: 'collectionPaisa', label: 'Collection (Range)', width: 68, type: 'money', align: 'right' },
        { key: 'expectedPaisa', label: 'Expected (Range)', width: 64, type: 'money', align: 'right' },
        { key: 'lifetimeExpectedPaisa', label: 'Billed (All)', width: 62, type: 'money', align: 'right' },
        { key: 'lifetimePaidPaisa', label: 'Paid (All)', width: 60, type: 'money', align: 'right' },
        { key: 'outstandingPaisa', label: 'Remaining (All)', width: 70, type: 'money', align: 'right' },
      ],
      rows: report.classes,
      totals: {
        className: 'Grand Total',
        totalStudents: report.totals.totalStudents,
        studentsPaid: report.totals.studentsPaid,
        transactions: report.totals.transactions,
        collectionPaisa: report.totals.collectionPaisa,
        expectedPaisa: report.totals.expectedPaisa,
        lifetimeExpectedPaisa: report.totals.lifetimeExpectedPaisa,
        lifetimePaidPaisa: report.totals.lifetimePaidPaisa,
        outstandingPaisa: report.totals.outstandingPaisa,
      },
    });
    const dayGroups = report.paymentGroups?.byDay ?? [];
    const monthGroups = report.paymentGroups?.byMonth ?? [];
    const groupedRows = (groups) =>
      groups.flatMap((group) => group.rows.map((row) => ({ ...row, groupLabel: group.label })));
    const groupedColumns = (label, width) => [
      { key: 'groupLabel', label, width, type: 'text' },
      { key: 'studentName', label: 'Student', width: 88, type: 'text' },
      { key: 'registrationNo', label: 'Reg. No.', width: 54, type: 'text' },
      { key: 'className', label: 'Class', width: 44, type: 'text' },
      { key: 'methodLabel', label: 'Method', width: 46, type: 'text' },
      { key: 'amountPaisa', label: 'Amount', width: 52, type: 'money', align: 'right' },
    ];
    const groupedTable = (title, groupLabel, width, groups) => ({
      title,
      columns: groupedColumns(groupLabel, width),
      rows: groupedRows(groups),
      totals: { groupLabel: 'Total Collected', amountPaisa: report.totals.collectionPaisa },
    });
    if (dayGroups.length) {
      tables.push(groupedTable('Day-wise Collection', 'Payment Date', 78, dayGroups));
    }
    if (monthGroups.length) {
      tables.push(groupedTable('Month-wise Collection', 'Month', 78, monthGroups));
    }
    const paymentDetail = report.classes.flatMap((c) =>
      (c.detail || []).flatMap((d) =>
        (d.payments || []).map((p) => ({
          ...p,
          className: c.className,
          studentName: d.studentName,
          registrationNo: d.registrationNo,
        })),
      ),
    );
    if (paymentDetail.length) {
      tables.push({
        title: 'Payment Detail (rows)',
        columns: [
          { key: 'paymentDate', label: 'Date', width: 58, type: 'date' },
          { key: 'studentName', label: 'Student', width: 100, type: 'text' },
          { key: 'registrationNo', label: 'Reg. No.', width: 64, type: 'text' },
          { key: 'methodLabel', label: 'Method', width: 52, type: 'text' },
          { key: 'amountPaisa', label: 'Amount', width: 60, type: 'money', align: 'right' },
          { key: 'remarks', label: 'Remarks', width: 92, type: 'text' },
        ],
        rows: paymentDetail,
        totals: {
          studentName: 'Total Collected (Range)',
          amountPaisa: report.totals.collectionPaisa,
        },
      });
    }
  } else if (report.kind === 'student-statement') {
    subtitle = `${report.student.name} · ${report.student.registrationNo} · ${report.student.className ?? 'No class'}`;
    filename = `statement-${report.student.registrationNo}`;
    meta.push(
      { label: 'Report', value: 'Student Contribution Statement' },
      { label: 'Student', value: report.student.name },
      { label: 'Registration No.', value: report.student.registrationNo },
      { label: "Father's Name", value: report.student.fatherName },
      { label: 'Class', value: report.student.className ?? '—' },
      { label: 'Admission Date', value: dateLabel(report.student.admissionDate) },
      { label: 'Status', value: statusLabel(report.student.status.toUpperCase()) },
    );
    summary.push(
      { label: 'Total Expected', value: money(report.expectedPaisa) },
      { label: 'Total Paid', value: money(report.paidPaisa) },
      { label: 'Outstanding', value: money(report.outstandingPaisa) },
      { label: 'Overpaid', value: money(report.overpaidPaisa) },
      { label: 'Contribution Status', value: statusLabel(report.status) },
    );
    tables.push({
      title: 'Contribution Obligations',
      columns: [
        { key: 'period', label: 'Contribution Month', width: 90, type: 'text' },
        { key: 'className', label: 'Class', width: 100, type: 'text' },
        { key: 'methodLabel', label: 'Method', width: 100, type: 'text' },
        { key: 'days', label: 'Class Days', width: 80, type: 'number', align: 'right' },
        { key: 'amountPaisa', label: 'Expected Contribution', width: 120, type: 'money', align: 'right' },
      ],
      rows: report.obligations.map((o) => ({
        ...o,
        methodLabel: o.method === 'class_day' ? 'Class-day' : 'Monthly',
        days: o.detail?.classDays ?? '—',
      })),
      totals: { period: 'Total Expected', amountPaisa: report.expectedPaisa },
    });
    tables.push({
      title: 'Payment History',
      columns: [
        { key: 'paymentDate', label: 'Payment Date', width: 64, type: 'date' },
        { key: 'createdAt', label: 'Entry Date', width: 90, type: 'datetime' },
        { key: 'period', label: 'Month', width: 58, type: 'text', value: (r) => r.paymentDate.slice(0, 7) },
        { key: 'amountPaisa', label: 'Amount', width: 65, type: 'money', align: 'right' },
        { key: 'methodLabel', label: 'Method', width: 58, type: 'text' },
        { key: 'status', label: 'Status', width: 50, type: 'status' },
      ],
      rows: report.payments,
      totals: { methodLabel: 'Total Paid (valid payments)', amountPaisa: report.paidPaisa },
    });
  } else if (report.kind === 'session') {
    const s = report.session;
    title = 'Academic Session Report';
    subtitle = `${s.name} · ${dateLabel(s.startDate)} to ${dateLabel(s.endDate)}`;
    filename = `session-${s.name}`.replace(/[^A-Za-z0-9._-]/g, '-');
    meta.push(
      { label: 'Report', value: 'Academic Session Report' },
      { label: 'Session', value: s.name },
      { label: 'Period', value: `${dateLabel(s.startDate)} to ${dateLabel(s.endDate)}` },
      { label: 'Status', value: statusLabel(s.status) },
    );
    summary.push(
      { label: 'Enrolled Students', value: String(report.counts.enrolled) },
      { label: 'Promoted', value: String(report.counts.promoted) },
      { label: 'Repeated', value: String(report.counts.repeated) },
      { label: 'Graduated', value: String(report.counts.graduated) },
      { label: 'Withdrawn', value: String(report.counts.withdrawn) },
      { label: 'Expected Contributions', value: money(report.money.expectedPaisa) },
      { label: 'Collected', value: money(report.money.collectedPaisa) },
      { label: 'Outstanding', value: money(report.money.outstandingPaisa) },
      { label: 'Discounts', value: money(report.money.discountPaisa) },
    );
    tables.push({
      title: 'Monthly Breakdown',
      columns: [
        { key: 'monthLabel', label: 'Month', width: 85, type: 'text' },
        { key: 'expectedPaisa', label: 'Expected', width: 72, type: 'money', align: 'right' },
        { key: 'collectedPaisa', label: 'Collected', width: 72, type: 'money', align: 'right' },
        { key: 'outstandingPaisa', label: 'Outstanding', width: 78, type: 'money', align: 'right' },
        ...(tuitionEnabled ? [{ key: 'tuitionPaisa', label: 'Tuition', width: 66, type: 'money', align: 'right' }] : []),
        { key: 'transportPaisa', label: 'Transport', width: 66, type: 'money', align: 'right' },
        ...(otherEnabled ? [{ key: 'otherPaisa', label: 'Other', width: 58, type: 'money', align: 'right' }] : []),
        { key: 'discountPaisa', label: 'Discount', width: 64, type: 'money', align: 'right' },
      ],
      rows: report.months,
      totals: {
        monthLabel: 'Total',
        expectedPaisa: report.money.expectedPaisa,
        collectedPaisa: report.money.collectedPaisa,
        outstandingPaisa: report.money.outstandingPaisa,
        tuitionPaisa: report.money.tuitionPaisa,
        transportPaisa: report.money.transportPaisa,
        otherPaisa: report.money.otherPaisa,
        discountPaisa: report.money.discountPaisa,
      },
    });
    tables.push({
      title: 'Class Breakdown',
      columns: [
        { key: 'className', label: 'Class', width: 120, type: 'text' },
        { key: 'students', label: 'Students', width: 60, type: 'number', align: 'right' },
        { key: 'expectedPaisa', label: 'Expected', width: 80, type: 'money', align: 'right' },
        { key: 'collectedPaisa', label: 'Collected', width: 80, type: 'money', align: 'right' },
        { key: 'outstandingPaisa', label: 'Outstanding', width: 90, type: 'money', align: 'right' },
        { key: 'transportPaisa', label: 'Transport', width: 78, type: 'money', align: 'right' },
        { key: 'discountPaisa', label: 'Discount', width: 72, type: 'money', align: 'right' },
      ],
      rows: report.classes,
      totals: {
        className: 'Total',
        students: report.counts.total,
        expectedPaisa: report.money.expectedPaisa,
        collectedPaisa: report.money.collectedPaisa,
        outstandingPaisa: report.money.outstandingPaisa,
        transportPaisa: report.money.transportPaisa,
        discountPaisa: report.money.discountPaisa,
      },
    });
  }

  return {
    kind: reportKind,
    title,
    subtitle,
    filename,
    meta,
    summary,
    tables,
    generatedBy,
    generatedAt,
    orgName,
  };
}

export function buildReceiptDocument(receipt) {
  const s = receipt.snapshot;
  return {
    kind: 'receipt',
    title: 'Contribution Payment Receipt',
    filename: `receipt-${s.receiptNo}`,
    orgName: s.organizationName,
    receiptNo: s.receiptNo,
    transactionNo: s.transactionNo,
    status: s.status,
    studentName: s.studentName,
    registrationNo: s.registrationNo,
    fatherName: s.fatherName,
    className: s.className,
    paymentDate: s.paymentDate,
    amountPaisa: s.amountPaisa,
    methodLabel: s.methodLabel,
    reference: s.reference,
    remarks: s.remarks,
    previousBalancePaisa: s.previousBalancePaisa,
    remainingBalancePaisa: s.remainingBalancePaisa,
    expectedToDatePaisa: s.expectedToDatePaisa,
    totalPaidToDatePaisa: s.totalPaidToDatePaisa,
    accountantName: s.accountantName,
    generatedAt: s.generatedAt,
    voidReason: s.voidReason,
    voidedAt: s.voidedAt,
    voidedBy: s.voidedBy,
  };
}
