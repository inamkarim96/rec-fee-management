import express from 'express';
import { hasPermission, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  getSetting,
  HttpError,
  isValidDateString,
  isValidPeriod,
  monthEnd,
  monthStart,
  nowIso,
  todayPKT,
} from '../util.js';
import {
  buildClassWiseReport,
  buildDailyReport,
  buildMonthlyReport,
  buildStudentStatement,
} from '../services/reports.js';
import { getPaymentMethods } from '../services/paymentMethods.js';
import { buildReportDocument } from '../export/document.js';
import { renderReportPdf } from '../export/pdf.js';
import { renderReportExcel, renderReportCsv } from '../export/excel.js';

const router = express.Router();

function ensureExport(req) {
  if (!hasPermission(req.user, 'reports.export')) {
    throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to export reports.');
  }
}

function formatOf(req) {
  const format = String(req.query.format || 'json').toLowerCase();
  if (!['json', 'pdf', 'excel', 'csv'].includes(format)) {
    throw new HttpError(422, 'INVALID_FORMAT', 'Format must be json, pdf, excel or csv.');
  }
  return format;
}

function paidStudentsOnly(report) {
  const rows = report.rows.filter((row) => row.status === 'PAID' || row.status === 'OVERPAID');
  const byClass = new Map();
  for (const row of rows) {
    const item = byClass.get(row.classId) ?? {
      classId: row.classId,
      className: row.className,
      classSort: row.classSort,
      active: true,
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
    };
    item.totalStudents += 1;
    item.activeStudents += 1;
    item.studentsPaid += 1;
    item.transactions += row.paymentCount;
    item.collectionPaisa += row.monthPaidPaisa;
    item.expectedPaisa += row.monthExpectedPaisa;
    item.outstandingPaisa += row.outstandingPaisa;
    item.tuitionExpectedPaisa += row.tuitionExpectedPaisa;
    item.transportExpectedPaisa += row.transportExpectedPaisa;
    item.otherExpectedPaisa += row.otherExpectedPaisa;
    item.discountPaisa += row.discountPaisa;
    byClass.set(row.classId, item);
  }
  const total = (key) => rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
  const collection = total('monthPaidPaisa');
  const expected = total('monthExpectedPaisa');
  const summary = {
    ...report.summary,
    totalStudents: rows.length,
    activeStudents: rows.length,
    studentsPaid: rows.length,
    studentsPartial: 0,
    studentsNoPayment: 0,
    totalTransactions: total('paymentCount'),
    totalCollectionPaisa: collection,
    totalExpectedPaisa: expected,
    totalOutstandingPaisa: total('outstandingPaisa'),
    totalOverpaidPaisa: rows.reduce((sum, row) => sum + Math.max(0, row.overallPaidPaisa - row.overallExpectedPaisa), 0),
    collectionRate: expected > 0 ? Math.round((collection / expected) * 10000) / 100 : 0,
    tuitionExpectedPaisa: total('tuitionExpectedPaisa'),
    transportExpectedPaisa: total('transportExpectedPaisa'),
    otherExpectedPaisa: total('otherExpectedPaisa'),
    discountPaisa: total('discountPaisa'),
  };
  return {
    ...report,
    title: `${report.title} — Fully Paid Students Only`,
    filters: { ...report.filters, studentScope: 'Fully paid students only' },
    summary,
    rows,
    classSummary: [...byClass.values()].sort((a, b) => a.classSort - b.classSort || a.className.localeCompare(b.className)),
    grandTotal: {
      totalStudents: rows.length,
      studentsPaid: rows.length,
      transactions: summary.totalTransactions,
      collectionPaisa: collection,
      expectedPaisa: expected,
      outstandingPaisa: summary.totalOutstandingPaisa,
    },
    grandTotalPaisa: collection,
  };
}

async function respond(req, res, report, format) {
  if (format === 'json') {
    res.json(report);
    return;
  }
  ensureExport(req);
  const db = getDb();
  const model = buildReportDocument(report, {
    orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
    generatedBy: req.user.fullName,
    generatedAt: nowIso(),
  });
  const base = model.filename.replace(/[^A-Za-z0-9._-]/g, '-');
  await writeAudit(db, {
    user: req.user,
    action: 'report.export',
    entityType: 'report',
    entityId: report.kind,
    newValues: {
      format,
      filters: report.filters ?? { date: report.date, month: report.month, from: report.from, to: report.to },
      filename: `${base}.${format === 'excel' ? 'xlsx' : format}`,
    },
  });
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'pdf') {
    const buffer = await renderReportPdf(model);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`);
    res.send(buffer);
    return;
  }
  if (format === 'excel') {
    const buffer = await renderReportExcel(model);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    res.send(Buffer.from(buffer));
    return;
  }
  const csv = renderReportCsv(model);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
  res.send(csv);
}

router.get(
  '/daily',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const date = req.query.date ? String(req.query.date) : todayPKT();
    if (!isValidDateString(date)) {
      throw new HttpError(422, 'INVALID_DATE', 'Enter a valid report date.');
    }
    const classId = req.query.classId ? Number(req.query.classId) : undefined;
    const method = req.query.method ? String(req.query.method).trim().toLowerCase() : undefined;
    const configuredMethods = await getPaymentMethods(db);
    if (method && !configuredMethods.some((m) => m.value === method)) {
      throw new HttpError(422, 'INVALID_METHOD', 'Invalid payment method filter.');
    }
    const report = await buildDailyReport(db, {
      date,
      classId,
      method,
      studentId: req.query.studentId ? Number(req.query.studentId) : undefined,
      search: req.query.search || undefined,
      sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
    });
    await respond(req, res, report, formatOf(req));
  }),
);

router.get(
  '/monthly',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const month = req.query.month ? String(req.query.month) : currentPeriodPKT();
    if (!isValidPeriod(month)) {
      throw new HttpError(422, 'INVALID_MONTH', 'Enter a valid month (YYYY-MM).');
    }
    let report = await buildMonthlyReport(db, {
      month,
      classId: req.query.classId ? Number(req.query.classId) : undefined,
      search: req.query.search || undefined,
      sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
    });
    const format = formatOf(req);
    if (format !== 'json' && String(req.query.studentScope || '') === 'paid') {
      report = paidStudentsOnly(report);
    }
    await respond(req, res, report, format);
  }),
);

router.get(
  '/class-wise',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const period = currentPeriodPKT();
    const from = req.query.from ? String(req.query.from) : monthStart(period);
    const to = req.query.to ? String(req.query.to) : monthEnd(period);
    if (!isValidDateString(from) || !isValidDateString(to)) {
      throw new HttpError(422, 'INVALID_DATE', 'Enter a valid date range.');
    }
    if (from > to) {
      throw new HttpError(422, 'INVALID_RANGE', 'The start date cannot be after the end date.');
    }
    const report = await buildClassWiseReport(db, {
      from,
      to,
      classId: req.query.classId ? Number(req.query.classId) : undefined,
      sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
      includeDetail: true,
    });
    await respond(req, res, report, formatOf(req));
  }),
);

router.get(
  '/student/:id',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const statement = await buildStudentStatement(db, Number(req.params.id), {
      from: req.query.from || undefined,
      to: req.query.to || undefined,
    });
    if (!statement) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    await respond(req, res, statement, formatOf(req));
  }),
);

export default router;
