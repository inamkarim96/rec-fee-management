import express from 'express';
import { z } from 'zod';
import { hasPermission, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, getSetting, HttpError, isValidDateString, nowIso, validate } from '../util.js';
import {
  activateSession,
  closeSession,
  createSession,
  enrollExistingStudents,
  listSessions,
  requireSession,
  serializeSession,
  sessionStudents,
  sessionEnrollmentCandidates,
  sessionSummary,
  updateSession,
  upsertEnrollment,
} from '../services/sessions.js';
import { buildSessionReport } from '../services/reports.js';
import { loadFeeFlags } from '../services/feeSettings.js';
import { buildReportDocument } from '../export/document.js';
import { renderReportPdf } from '../export/pdf.js';
import { renderReportExcel, renderReportCsv } from '../export/excel.js';

const router = express.Router();

const dateField = z
  .string()
  .refine((v) => isValidDateString(v), 'Enter a valid date (YYYY-MM-DD).');

const sessionSchema = z.object({
  name: z.string().trim().min(1, 'Session name is required.').max(80),
  startDate: dateField,
  endDate: dateField,
  isCurrent: z.boolean().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

function sessionSnapshot(row) {
  if (!row) return null;
  return {
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    isCurrent: Boolean(row.is_current),
    notes: row.notes,
  };
}

router.get(
  '/',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json({ rows: await listSessions(db) });
  }),
);

router.get(
  '/:id',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const summary = await sessionSummary(db, Number(req.params.id));
    res.json(summary);
  }),
);

router.get(
  '/:id/students',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    const rows = await sessionStudents(db, session.id, {
      classId: req.query.classId ? Number(req.query.classId) : undefined,
    });
    res.json({ session: serializeSession(session), rows, total: rows.length });
  }),
);

router.get(
  '/:id/enrollment-candidates',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    res.json(await sessionEnrollmentCandidates(db, session.id));
  }),
);

router.get(
  '/:id/report',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    res.json(await buildSessionReport(db, session.id));
  }),
);

router.get(
  '/:id/report/export',
  requirePermission('sessions.view'),
  asyncHandler(async (req, res) => {
    if (!hasPermission(req.user, 'reports.export')) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to export reports.');
    }
    const format = String(req.query.format || 'csv').toLowerCase();
    if (!['pdf', 'excel', 'csv'].includes(format)) {
      throw new HttpError(422, 'INVALID_FORMAT', 'Format must be pdf, excel or csv.');
    }
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    const report = { kind: 'session', ...(await buildSessionReport(db, session.id)) };
    const feeFlags = await loadFeeFlags(db);
    const model = buildReportDocument(report, {
      orgName: await getSetting(db, 'org_name', 'REC Islamabad (JK)'),
      generatedBy: req.user.fullName,
      generatedAt: nowIso(),
      tuitionFeeEnabled: feeFlags.tuitionFeeEnabled,
      otherFeeEnabled: feeFlags.otherFeeEnabled,
    });
    const base = model.filename.replace(/[^A-Za-z0-9._-]/g, '-');
    await writeAudit(db, {
      user: req.user,
      action: 'report.export',
      entityType: 'report',
      entityId: 'session',
      newValues: { format, sessionId: session.id, filename: `${base}.${format === 'excel' ? 'xlsx' : format}` },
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
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
    res.send(renderReportCsv(model));
  }),
);

router.post(
  '/',
  requirePermission('sessions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(sessionSchema, req.body);
    const row = await createSession(db, data, req.user);
    await writeAudit(db, {
      user: req.user,
      action: 'session.create',
      entityType: 'academic_session',
      entityId: row.id,
      newValues: sessionSnapshot(row),
    });
    res.status(201).json({ session: serializeSession(row) });
  }),
);

router.put(
  '/:id',
  requirePermission('sessions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await requireSession(db, id);
    const data = validate(sessionSchema.partial(), req.body);
    const row = await updateSession(db, id, data);
    await writeAudit(db, {
      user: req.user,
      action: 'session.update',
      entityType: 'academic_session',
      entityId: id,
      oldValues: sessionSnapshot(old),
      newValues: sessionSnapshot(row),
    });
    res.json({ session: serializeSession(row) });
  }),
);

router.post(
  '/:id/activate',
  requirePermission('sessions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await requireSession(db, id);
    const row = await activateSession(db, id);
    await writeAudit(db, {
      user: req.user,
      action: 'session.activate',
      entityType: 'academic_session',
      entityId: id,
      oldValues: { status: old.status, isCurrent: Boolean(old.is_current) },
      newValues: { status: row.status, isCurrent: Boolean(row.is_current) },
      reason: req.body?.reason || null,
    });
    res.json({ session: serializeSession(row) });
  }),
);

router.post(
  '/:id/close',
  requirePermission('sessions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await requireSession(db, id);
    const row = await closeSession(db, id, req.user, req.body?.reason || null);
    await writeAudit(db, {
      user: req.user,
      action: 'session.close',
      entityType: 'academic_session',
      entityId: id,
      oldValues: { status: old.status, isCurrent: Boolean(old.is_current) },
      newValues: { status: row.status, isCurrent: Boolean(row.is_current) },
      reason: req.body?.reason || null,
    });
    res.json({ session: serializeSession(row) });
  }),
);

const enrollSchema = z.object({
  studentId: z.coerce.number().int().positive(),
  classId: z.coerce.number().int().positive().optional(),
  enrolledOn: dateField.optional(),
});

router.post(
  '/:id/enroll',
  requirePermission('promotions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    const data = validate(enrollSchema, req.body);
    const student = await db.get('SELECT * FROM students WHERE id = $1', [data.studentId]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const classId = data.classId || student.class_id;
    if (!classId) throw new HttpError(422, 'CLASS_REQUIRED', 'Select a class for this enrollment.');
    const klass = await db.get('SELECT * FROM classes WHERE id = $1', [classId]);
    if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    const enrollment = await upsertEnrollment(db, {
      studentId: student.id,
      sessionId: session.id,
      classId,
      status: 'enrolled',
      date: data.enrolledOn || session.start_date,
    });
    await writeAudit(db, {
      user: req.user,
      action: 'session.enroll',
      entityType: 'student',
      entityId: student.id,
      newValues: {
        sessionId: session.id,
        sessionName: session.name,
        classId,
        className: klass.name,
      },
      reason: req.body?.reason || null,
    });
    res.status(201).json({ enrollment });
  }),
);

router.post(
  '/:id/enroll-existing',
  requirePermission('promotions.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const session = await requireSession(db, req.params.id);
    const result = await enrollExistingStudents(db, session);
    if (result.enrolled > 0) {
      await writeAudit(db, {
        user: req.user,
        action: 'session.enroll_existing',
        entityType: 'academic_session',
        entityId: session.id,
        newValues: {
          sessionName: session.name,
          enrolled: result.enrolled,
          remainingEligible: result.eligible,
          missingClass: result.missing_class,
        },
        reason: req.body?.reason || null,
      });
    }
    res.json({ ...result, session: serializeSession(session) });
  }),
);

export default router;
