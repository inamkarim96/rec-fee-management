import express from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { isSuperAdmin, requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  currentPeriodPKT,
  HttpError,
  isValidDateString,
  nowIso,
  parseMoneyToPaisa,
  parsePagination,
  todayPKT,
  validate,
} from '../util.js';
import {
  classAtDate,
  ensureAllObligations,
  markStudentObligationsStale,
  studentFinancials,
  waiveUnpaidTransport,
} from '../services/contributions.js';
import { paymentLedgerForStudent } from '../services/payments.js';
import { buildStudentStatement } from '../services/reports.js';
import {
  closeEnrollmentForDate,
  currentSession,
  ensureEnrollmentForDate,
  serializeSession,
  sessionForDate,
  studentEnrollments,
} from '../services/sessions.js';
import { promotionHistory } from '../services/promotions.js';
import { searchStudentOptions } from '../services/studentSearch.js';

const router = express.Router();

export const STUDENT_STATUSES = [
  'active',
  'inactive',
  'transferred',
  'graduated',
  'withdrawn',
];

const dateField = z
  .string()
  .refine((v) => isValidDateString(v), 'Enter a valid date (YYYY-MM-DD).');

const optionalMoney = z.union([z.string(), z.number()]).optional().nullable();

const studentBase = z.object({
  registrationNo: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(1, 'Student name is required.').max(120),
  fatherName: z.string().trim().max(120).optional().nullable(),
  contact: z.string().trim().max(40).optional().nullable(),
  admissionDate: dateField,
  classId: z.coerce.number().int().positive(),
  feeMethod: z.enum(['monthly', 'class_day']).optional(),
  monthlyFee: optionalMoney,
  classDayRate: optionalMoney,
  transportFee: optionalMoney,
  transportEnabled: z.boolean().optional(),
  vanId: z.coerce.number().int().positive().optional().nullable(),
  status: z.enum(STUDENT_STATUSES).optional(),
  statusDate: dateField.optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const studentUpdate = studentBase.omit({ registrationNo: true }).partial().extend({
  classEffectiveDate: dateField.optional(),
  reason: z.string().trim().max(500).optional(),
  transportEffectivePeriod: z.string().optional(),
});

function parseOptionalMoney(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return parseMoneyToPaisa(value);
}

/**
 * A Super Admin may undo an accidental class change made today, but only by
 * returning to the immediately previous class from the same-day open entry.
 */
async function findSameDayClassRevert(db, { studentId, open, targetClassId, transferDate, user }) {
  if (!open || !isSuperAdmin(user)) return null;
  const today = todayPKT();
  if (transferDate !== today || open.start_date !== transferDate) return null;
  const previous = await db.get(
    `SELECT * FROM student_class_history
     WHERE student_id = $1 AND end_date = $2 AND id <> $3
     ORDER BY start_date DESC, id DESC LIMIT 1`,
    [studentId, transferDate, open.id],
  );
  if (!previous || previous.class_id !== targetClassId) return null;
  return previous;
}

async function restorePreviousClass(tx, { studentId, open, previous, classId, date }) {
  await tx.run('DELETE FROM student_class_history WHERE id = $1', [open.id]);
  await tx.run('UPDATE student_class_history SET end_date = NULL WHERE id = $1', [previous.id]);
  await ensureEnrollmentForDate(tx, studentId, classId, date);
}

function studentSnapshot(s) {
  return {
    registrationNo: s.registration_no,
    name: s.name,
    fatherName: s.father_name,
    contact: s.contact,
    admissionDate: s.admission_date,
    classId: s.class_id,
    feeMethod: s.fee_method,
    monthlyFeePaisa: s.monthly_fee_paisa,
    classDayRatePaisa: s.class_day_rate_paisa,
    transportFeePaisa: s.transport_fee_paisa,
    transportEnabled: Boolean(s.transport_enabled),
    vanId: s.van_id ?? null,
    status: s.status,
    statusDate: s.status_date,
    notes: s.notes,
  };
}

async function requireClass(db, classId, { mustBeActive = false } = {}) {
  const klass = await db.get('SELECT * FROM classes WHERE id = $1', [classId]);
  if (!klass) throw new HttpError(404, 'CLASS_NOT_FOUND', 'Class not found.');
  if (mustBeActive && !klass.active) {
    throw new HttpError(422, 'CLASS_INACTIVE', 'This class is inactive. Select an active class.');
  }
  return klass;
}

async function requireVan(db, vanId) {
  if (vanId === undefined || vanId === null) return null;
  const van = await db.get('SELECT * FROM transport_vans WHERE id = $1', [Number(vanId)]);
  if (!van) throw new HttpError(404, 'VAN_NOT_FOUND', 'Transport van not found.');
  return van;
}

async function assertRegistrationFree(db, registrationNo, excludeId = null) {
  const duplicate = excludeId
    ? await db.get('SELECT id FROM students WHERE LOWER(registration_no) = LOWER($1) AND id != $2', [
        registrationNo,
        excludeId,
      ])
    : await db.get('SELECT id FROM students WHERE LOWER(registration_no) = LOWER($1)', [
        registrationNo,
      ]);
  if (duplicate) {
    throw new HttpError(
      409,
      'REGISTRATION_EXISTS',
      'A student with this registration number already exists.',
    );
  }
}

const MAX_REGISTRATION_SEQUENCE_SQL = `
  COALESCE((
    SELECT MAX(registration_no::BIGINT)
    FROM students
    WHERE registration_no ~ '^[0-9]{1,18}$'
  ), 0),
  COALESCE((
    SELECT MAX(split_part(registration_no, '-', 3)::BIGINT)
    FROM students
    WHERE registration_no ~* '^REC-[0-9]{4}-[0-9]{1,18}$'
  ), 0),
  COALESCE((
    SELECT MAX(substring(registration_no from 4)::BIGINT)
    FROM students
    WHERE registration_no ~* '^STU[0-9]{1,18}$'
  ), 0)`;

function formatRegistrationNo(sequence) {
  return `STU${String(sequence).padStart(3, '0')}`;
}

function registrationSequence(registrationNo) {
  const value = String(registrationNo ?? '').trim();
  if (/^\d{1,18}$/.test(value)) return BigInt(value).toString();
  const stuMatch = /^STU-?([0-9]{1,18})$/i.exec(value);
  if (stuMatch) return BigInt(stuMatch[1]).toString();
  const match = /^REC-[0-9]{4}-([0-9]{1,18})$/i.exec(value);
  return match ? BigInt(match[1]).toString() : null;
}

async function assignNextRegistrationNo(db) {
  // Updating the single counter row serializes allocations across concurrent API
  // requests and also accounts for manually numbered students imported later.
  for (;;) {
    const row = await db.get(
      `UPDATE student_registration_counter
       SET last_number = GREATEST(
         last_number,
         ${MAX_REGISTRATION_SEQUENCE_SQL}
       ) + 1
       WHERE id = 1
       RETURNING last_number`,
    );
    if (!row) throw new HttpError(500, 'REGISTRATION_COUNTER_MISSING', 'Student registration numbering is not initialized.');
    const registrationNo = formatRegistrationNo(row.last_number);
    const existing = await db.get(
      'SELECT id FROM students WHERE LOWER(registration_no) = LOWER($1)',
      [registrationNo],
    );
    if (!existing) return registrationNo;
  }
}

async function syncRegistrationCounter(db, registrationNo) {
  const numericValue = registrationSequence(registrationNo);
  if (numericValue === null) return;
  await db.run(
    `UPDATE student_registration_counter
     SET last_number = GREATEST(last_number, $1::BIGINT)
     WHERE id = 1`,
    [numericValue],
  );
}

async function insertStudentRecord(db, data, user, ts) {
  const monthlyFee = parseOptionalMoney(data.monthlyFee) ?? null;
  const classDayRate = parseOptionalMoney(data.classDayRate) ?? null;
  const transportFee = parseOptionalMoney(data.transportFee) ?? null;
  const feeMethod = data.feeMethod || 'monthly';
  const status = data.status || 'active';
  const statusDate =
    status === 'active'
      ? null
      : data.statusDate || data.admissionDate || todayPKT();
  const result = await db.run(
    `INSERT INTO students
      (registration_no, name, father_name, contact, admission_date, class_id, fee_method,
       monthly_fee_paisa, class_day_rate_paisa, transport_fee_paisa, transport_enabled, van_id,
       status, status_date, notes, obligations_stale, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 1, $16, $17)
     RETURNING id`,
    [
      data.registrationNo,
      data.name,
      data.fatherName,
      data.contact || null,
      data.admissionDate,
      data.classId,
      feeMethod,
      monthlyFee,
      classDayRate,
      transportFee,
      data.transportEnabled ? 1 : 0,
      data.transportEnabled ? data.vanId ?? null : null,
      status,
      statusDate,
      data.notes || null,
      ts,
      ts,
    ],
  );
  const id = Number(result.lastInsertRowid);
  await db.run(
    `INSERT INTO student_class_history
      (student_id, class_id, start_date, end_date, reason, created_by, created_at)
     VALUES ($1, $2, $3, NULL, 'Initial admission', $4, $5)`,
    [id, data.classId, data.admissionDate, user.id, ts],
  );
  await ensureEnrollmentForDate(db, id, data.classId, data.admissionDate);
  if (status !== 'active') {
    await closeEnrollmentForDate(db, id, statusDate, status);
  }
  return id;
}

async function handleStudentOptions(req, res) {
  const db = getDb();
  const rows = await searchStudentOptions(db, {
    search: String(req.query.search || ''),
    fatherName: String(req.query.fatherName || ''),
    classId: req.query.classId ? Number(req.query.classId) : null,
    sessionId: req.query.sessionId ? Number(req.query.sessionId) : null,
    activeSessionOnly: req.query.activeSessionOnly === '1' || req.query.activeSessionOnly === 'true',
    transportOnly: req.query.transportOnly === '1' || req.query.transportOnly === 'true',
    includeInactive: req.query.includeInactive === '1' || req.query.includeInactive === 'true',
    limit: req.query.limit ? Number(req.query.limit) : 30,
  });
  res.json({ rows });
}

router.get('/options', requirePermission('students.view'), asyncHandler(async (req, res) => handleStudentOptions(req, res)));
router.get('/autocomplete', requirePermission('students.view'), asyncHandler(async (req, res) => handleStudentOptions(req, res)));

router.get(
  '/',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    await ensureAllObligations(db);
    const { page, pageSize, offset } = parsePagination(req.query, { defaultSize: 20 });
    const search = String(req.query.search || '').trim();
    const classId = req.query.classId ? Number(req.query.classId) : null;
    const sessionId = req.query.sessionId ? Number(req.query.sessionId) : null;
    const status = String(req.query.status || 'all');
    const transportOnly =
      req.query.transportOnly === '1' || req.query.transportOnly === 'true';
    const where = [];
    const params = [];
    const ph = (value) => {
      params.push(value);
      return `$${params.length}`;
    };

    const enrollmentJoin = sessionId
      ? `JOIN student_enrollments e ON e.student_id = s.id AND e.session_id = ${ph(sessionId)}`
      : '';
    const classJoin = sessionId
      ? 'LEFT JOIN classes c ON c.id = e.class_id'
      : 'LEFT JOIN classes c ON c.id = s.class_id';
    const vanJoin = 'LEFT JOIN transport_vans tv ON tv.id = s.van_id';
    const classColumn = sessionId ? 'e.class_id' : 's.class_id';

    if (search) {
      const q = `%${search}%`;
      where.push(
        `(s.name ILIKE ${ph(q)} OR s.registration_no ILIKE ${ph(q)} OR s.father_name ILIKE ${ph(q)} OR s.contact ILIKE ${ph(q)})`,
      );
    }
    if (classId) {
      where.push(`${classColumn} = ${ph(classId)}`);
    }
    if (status !== 'all') {
      where.push(`s.status = ${ph(status)}`);
    }
    if (transportOnly) {
      where.push('s.transport_enabled = 1');
    }
    if (!transportOnly && req.query.transport === 'used') where.push('s.transport_enabled = 1');
    if (!transportOnly && req.query.transport === 'none') where.push('COALESCE(s.transport_enabled, 0) = 0');
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (
      await db.get(`SELECT COUNT(*) AS c FROM students s ${enrollmentJoin} ${clause}`, params)
    ).c;
    const rows = (
      await db.all(
        `SELECT s.*, c.name AS class_name, ${classColumn} AS display_class_id,
           tv.code AS van_code, tv.name AS van_name,
           (SELECT COALESCE(SUM(o.amount_due_paisa), 0) FROM fee_obligations o
             WHERE o.student_id = s.id) AS expected_paisa,
           (SELECT COALESCE(SUM(p.amount_paisa), 0) FROM payments p
             WHERE p.student_id = s.id AND p.status = 'posted') AS paid_paisa,
           (SELECT COUNT(*) FROM payments p WHERE p.student_id = s.id) AS payment_count
         FROM students s ${enrollmentJoin} ${classJoin} ${vanJoin}
         ${clause}
         ORDER BY LOWER(s.name)
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      )
    ).map((s) => {
      const expected = s.expected_paisa;
      const paid = s.paid_paisa;
      return {
        id: s.id,
        registrationNo: s.registration_no,
        name: s.name,
        fatherName: s.father_name,
        contact: s.contact,
        admissionDate: s.admission_date,
        classId: s.display_class_id,
        className: s.class_name,
        feeMethod: s.fee_method,
        monthlyFeePaisa: s.monthly_fee_paisa,
        classDayRatePaisa: s.class_day_rate_paisa,
        transportFeePaisa: s.transport_fee_paisa,
        transportEnabled: Boolean(s.transport_enabled),
        vanId: s.van_id ?? null,
        vanCode: s.van_code ?? null,
        vanName: s.van_name ?? null,
        status: s.status,
        statusDate: s.status_date,
        expectedPaisa: expected,
        paidPaisa: paid,
        outstandingPaisa: Math.max(0, expected - paid),
        overpaidPaisa: Math.max(0, paid - expected),
        paymentCount: s.payment_count,
        feeStatus:
          expected === 0 && paid === 0
            ? 'NO_DUES'
            : paid > expected
              ? 'OVERPAID'
              : paid === expected
                ? 'PAID'
                : paid > 0
                  ? 'PARTIAL'
                  : 'UNPAID',
      };
    });
    res.json({ rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  }),
);

router.post(
  '/',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(studentBase, req.body);
    if (data.admissionDate > todayPKT()) {
      throw new HttpError(422, 'FUTURE_ADMISSION', 'Admission date cannot be in the future.');
    }
    await requireClass(db, data.classId, { mustBeActive: true });
    if (data.vanId) await requireVan(db, data.vanId);
    if (data.statusDate && data.statusDate > todayPKT()) {
      throw new HttpError(422, 'FUTURE_STATUS_DATE', 'Status date cannot be in the future.');
    }
    const ts = nowIso();
    const id = await db.transaction(async (tx) => {
      let registrationNo;
      if (data.registrationNo) {
        await assertRegistrationFree(tx, data.registrationNo);
        await syncRegistrationCounter(tx, data.registrationNo);
        registrationNo = data.registrationNo;
      } else {
        registrationNo = await assignNextRegistrationNo(tx);
      }
      const newId = await insertStudentRecord(tx, { ...data, registrationNo }, req.user, ts);
      await writeAudit(tx, {
        user: req.user,
        action: 'student.create',
        entityType: 'student',
        entityId: newId,
        newValues: {
          registrationNo,
          name: data.name,
          fatherName: data.fatherName,
          classId: data.classId,
          admissionDate: data.admissionDate,
          status: data.status || 'active',
          transportEnabled: Boolean(data.transportEnabled),
        },
      });
      return newId;
    });
    const student = await db.get('SELECT * FROM students WHERE id = $1', [id]);
    res.status(201).json({
      student,
      financials: await studentFinancials(db, id),
    });
  }),
);

/* --------------------------------------------------------------------------
 * Bulk import (CSV or XLSX). Raw bytes are parsed into rows, then each row is
 * validated and inserted independently so one bad row cannot abort the batch.
 * -------------------------------------------------------------------------- */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIASES = {
  registrationno: 'registrationNo',
  registration_no: 'registrationNo',
  'registration number': 'registrationNo',
  'registration no': 'registrationNo',
  'reg no': 'registrationNo',
  'reg. no': 'registrationNo',
  regno: 'registrationNo',
  name: 'name',
  'student name': 'name',
  fathername: 'fatherName',
  father_name: 'fatherName',
  "father's name": 'fatherName',
  'father name': 'fatherName',
  class: 'className',
  classname: 'className',
  class_name: 'className',
  'class name': 'className',
  admissiondate: 'admissionDate',
  admission_date: 'admissionDate',
  'admission date': 'admissionDate',
  contact: 'contact',
  phone: 'contact',
  'contact number': 'contact',
  monthlycontribution: 'monthlyFee',
  monthly_contribution: 'monthlyFee',
  'monthly contribution': 'monthlyFee',
  'expected monthly contribution': 'monthlyFee',
  monthlyfee: 'monthlyFee',
  monthly_fee: 'monthlyFee',
  'monthly fee': 'monthlyFee',
  'expected monthly fee': 'monthlyFee',
  transportcontribution: 'transportFee',
  transport_contribution: 'transportFee',
  'transport contribution': 'transportFee',
  transportfee: 'transportFee',
  transport_fee: 'transportFee',
  'transport fee': 'transportFee',
  transportenabled: 'transportEnabled',
  transport_enabled: 'transportEnabled',
  'transport enabled': 'transportEnabled',
  status: 'status',
  notes: 'notes',
  remarks: 'notes',
};

function normalizeHeader(value) {
  const key = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return HEADER_ALIASES[key] ?? null;
}

function toIsoDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

function truthy(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'enabled', 'applicable'].includes(text);
}

async function readImportRows(buffer) {
  if (!buffer || buffer.length === 0) {
    throw new HttpError(422, 'EMPTY_FILE', 'The uploaded file is empty.');
  }
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (isZip) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new HttpError(422, 'EMPTY_FILE', 'The workbook has no sheets.');
    const rows = [];
    sheet.eachRow((row) => {
      const values = [];
      row.eachCell({ includeEmpty: true }, (cell) => {
        const value = cell.value;
        if (value && typeof value === 'object' && 'text' in value) values.push(value.text);
        else if (value && typeof value === 'object' && 'result' in value) values.push(value.result);
        else values.push(value);
      });
      rows.push(values);
    });
    return rows;
  }
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  return parseCsv(text);
}

router.post(
  '/import',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = await readImportRows(Buffer.isBuffer(req.body) ? req.body : Buffer.from(''));
    if (rows.length < 2) {
      throw new HttpError(422, 'EMPTY_FILE', 'The file must contain a header row and at least one student.');
    }
    const headers = rows[0].map(normalizeHeader);
    if (!headers.includes('name')) {
      throw new HttpError(
        422,
        'INVALID_HEADERS',
        'The file must include a "Student Name" column. Registration numbers are assigned automatically when blank.',
      );
    }
    const classes = await db.all('SELECT id, name, code FROM classes');
    const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c]));
    const classByCode = new Map(
      classes.filter((c) => c.code).map((c) => [String(c.code).trim().toLowerCase(), c]),
    );
    const created = [];
    const errors = [];
    const ts = nowIso();
    for (let r = 1; r < rows.length; r += 1) {
      const raw = rows[r];
      const record = {};
      headers.forEach((key, index) => {
        if (key) record[key] = raw[index];
      });
      const line = r + 1;
      try {
        const suppliedRegistrationNo = String(record.registrationNo ?? '').trim();
        const name = String(record.name ?? '').trim();
        const fatherName = String(record.fatherName ?? '').trim();
        if (!name) {
          throw new HttpError(422, 'MISSING_FIELDS', 'Student name is required.');
        }
        const classKey = String(record.className ?? '').trim().toLowerCase();
        const klass = classByName.get(classKey) ?? classByCode.get(classKey);
        if (!klass) {
          throw new HttpError(422, 'CLASS_NOT_FOUND', `Unknown class "${record.className ?? ''}".`);
        }
        const admissionDate = toIsoDate(record.admissionDate) || todayPKT();
        if (admissionDate > todayPKT()) {
          throw new HttpError(422, 'FUTURE_ADMISSION', 'Admission date cannot be in the future.');
        }
        const status = STUDENT_STATUSES.includes(String(record.status ?? '').trim().toLowerCase())
          ? String(record.status).trim().toLowerCase()
          : 'active';
        const data = {
          registrationNo: suppliedRegistrationNo || null,
          name,
          fatherName,
          contact: record.contact ? String(record.contact).trim() : null,
          admissionDate,
          classId: klass.id,
          feeMethod: 'monthly',
          monthlyFee: record.monthlyFee ? String(record.monthlyFee).trim() : null,
          classDayRate: null,
          transportFee: record.transportFee ? String(record.transportFee).trim() : null,
          transportEnabled: truthy(record.transportEnabled),
          status,
          notes: record.notes ? String(record.notes).trim() : null,
        };
        const { id, registrationNo } = await db.transaction(async (tx) => {
          if (data.registrationNo) {
            await assertRegistrationFree(tx, data.registrationNo);
            await syncRegistrationCounter(tx, data.registrationNo);
          }
          const assignedRegistrationNo = data.registrationNo || await assignNextRegistrationNo(tx);
          const newId = await insertStudentRecord(
            tx,
            { ...data, registrationNo: assignedRegistrationNo },
            req.user,
            ts,
          );
          return { id: newId, registrationNo: assignedRegistrationNo };
        });
        await writeAudit(db, {
          user: req.user,
          action: 'student.import',
          entityType: 'student',
          entityId: id,
          newValues: { registrationNo, name, classId: klass.id, admissionDate },
        });
        created.push({ id, registrationNo, name, className: klass.name });
      } catch (err) {
        errors.push({ line, message: err instanceof HttpError ? err.message : 'Could not import this row.' });
      }
    }
    res.status(created.length ? 201 : 422).json({
      total: rows.length - 1,
      createdCount: created.length,
      created,
      errorCount: errors.length,
      errors,
    });
  }),
);

router.get(
  '/next-registration-number',
  requirePermission('students.manage'),
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const row = await db.get(
      `SELECT GREATEST(
         last_number,
         ${MAX_REGISTRATION_SEQUENCE_SQL}
       ) + 1 AS next_number
       FROM student_registration_counter
       WHERE id = 1`,
    );
    if (!row) throw new HttpError(500, 'REGISTRATION_COUNTER_MISSING', 'Student registration numbering is not initialized.');
    res.json({ registrationNo: formatRegistrationNo(row.next_number) });
  }),
);

router.get(
  '/:id',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const statement = await buildStudentStatement(db, id);
    if (!statement) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const ledger = await paymentLedgerForStudent(db, id, { page: 1, pageSize: 20 });
    res.json({
      student: statement.student,
      financials: {
        expectedPaisa: statement.expectedPaisa,
        paidPaisa: statement.paidPaisa,
        outstandingPaisa: statement.outstandingPaisa,
        overpaidPaisa: statement.overpaidPaisa,
        status: statement.status,
      },
      obligations: statement.obligations,
      classHistory: statement.classHistory,
      enrollments: await studentEnrollments(db, id),
      promotions: await promotionHistory(db, { studentId: id, limit: 100 }),
      payments: ledger.rows,
      paymentTotal: ledger.total,
      paymentPages: ledger.totalPages,
      paymentSumPaisa: ledger.sumPaisa,
      currentPeriod: currentPeriodPKT(),
      today: todayPKT(),
    });
  }),
);

router.put(
  '/:id',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const old = await db.get('SELECT * FROM students WHERE id = $1', [id]);
    if (!old) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const data = validate(studentUpdate, req.body);

    if (data.admissionDate && data.admissionDate > todayPKT()) {
      throw new HttpError(422, 'FUTURE_ADMISSION', 'Admission date cannot be in the future.');
    }
    if (data.classId) await requireClass(db, data.classId);
    if (data.vanId) await requireVan(db, data.vanId);
    if (data.admissionDate) {
      const earliestRow = await db.get(
        `SELECT MIN(payment_date) AS d FROM payments WHERE student_id = $1 AND status = 'posted'`,
        [id],
      );
      const earliest = earliestRow.d;
      if (earliest && data.admissionDate > earliest) {
        throw new HttpError(
          422,
          'ADMISSION_AFTER_PAYMENT',
          `Admission date cannot be after existing payment dates (earliest ${earliest}).`,
        );
      }
    }

    const monthlyFee = parseOptionalMoney(data.monthlyFee);
    const classDayRate = parseOptionalMoney(data.classDayRate);
    const transportFee = parseOptionalMoney(data.transportFee);
    const nextTransportEnabled =
      data.transportEnabled === undefined ? old.transport_enabled : data.transportEnabled ? 1 : 0;
    const nextVanId =
      nextTransportEnabled === 0
        ? null
        : data.vanId === undefined
          ? old.van_id
          : data.vanId;
    const vanChanged = nextVanId !== old.van_id;
    const transportChanged =
      nextTransportEnabled !== old.transport_enabled || vanChanged ||
      (transportFee !== undefined && transportFee !== old.transport_fee_paisa);
    if (transportChanged && data.transportEffectivePeriod && data.transportEffectivePeriod !== currentPeriodPKT()) {
      throw new HttpError(409, 'PERIOD_CHANGED', 'The current month has changed. Refresh and review the transport update again.');
    }
    const feeChanged =
      (data.feeMethod !== undefined && data.feeMethod !== old.fee_method) ||
      (monthlyFee !== undefined && monthlyFee !== old.monthly_fee_paisa) ||
      (classDayRate !== undefined && classDayRate !== old.class_day_rate_paisa) ||
      (transportFee !== undefined && transportFee !== old.transport_fee_paisa) ||
      nextTransportEnabled !== old.transport_enabled ||
      vanChanged;
    const admissionChanged =
      data.admissionDate !== undefined && data.admissionDate !== old.admission_date;
    const classChanged = data.classId !== undefined && data.classId !== old.class_id;
    const statusChanged = data.status !== undefined && data.status !== old.status;
    const transferDate = data.classEffectiveDate || todayPKT();
    if (classChanged) {
      if (transferDate > todayPKT()) {
        throw new HttpError(422, 'FUTURE_TRANSFER', 'Class change date cannot be in the future.');
      }
      if (transferDate < (data.admissionDate || old.admission_date)) {
        throw new HttpError(422, 'TRANSFER_BEFORE_ADMISSION', 'Class change date is before admission.');
      }
    }

    const ts = nowIso();
    await db.transaction(async (tx) => {
      const nextStatus = data.status ?? old.status;
      const nextStatusDate =
        nextStatus === 'active'
          ? null
          : statusChanged
            ? data.statusDate || todayPKT()
            : old.status_date;
      await tx.run(
        `UPDATE students SET
           name = $1, father_name = $2, contact = $3, admission_date = $4,
           class_id = $5, fee_method = $6, monthly_fee_paisa = $7, class_day_rate_paisa = $8,
           transport_fee_paisa = $9, transport_enabled = $10, van_id = $11, status = $12, status_date = $13,
           notes = $14, updated_at = $15, obligations_stale = $16
         WHERE id = $17`,
        [
          data.name ?? old.name,
          data.fatherName ?? old.father_name,
          data.contact === undefined ? old.contact : data.contact || null,
          data.admissionDate ?? old.admission_date,
          data.classId ?? old.class_id,
          data.feeMethod ?? old.fee_method,
          monthlyFee === undefined ? old.monthly_fee_paisa : monthlyFee,
          classDayRate === undefined ? old.class_day_rate_paisa : classDayRate,
          transportFee === undefined ? old.transport_fee_paisa : transportFee,
          nextTransportEnabled,
          nextVanId,
          nextStatus,
          nextStatusDate,
          data.notes === undefined ? old.notes : data.notes || null,
          ts,
          feeChanged || admissionChanged || classChanged || statusChanged ? 1 : old.obligations_stale,
          id,
        ],
      );
      if (transportChanged) {
        // Capture the previous configuration before recording the current month's
        // change, so rebuilding an older month uses its original transport settings.
        await tx.run(
          `INSERT INTO student_transport_history
             (student_id, effective_period, enabled, van_id, fee_paisa, reason, created_by, created_at)
           VALUES ($1, '0000-01', $2, $3, $4, 'Previous transport configuration', $5, $6)
           ON CONFLICT (student_id, effective_period) DO NOTHING`,
          [id, old.transport_enabled, old.van_id ?? null, old.transport_fee_paisa ?? null, req.user.id, ts],
        );
        await tx.run(
          `INSERT INTO student_transport_history
             (student_id, effective_period, enabled, van_id, fee_paisa, reason, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (student_id, effective_period) DO UPDATE SET
             enabled = EXCLUDED.enabled, van_id = EXCLUDED.van_id, fee_paisa = EXCLUDED.fee_paisa,
             reason = EXCLUDED.reason, created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at`,
          [id, currentPeriodPKT(), nextTransportEnabled, nextVanId ?? null,
            transportFee === undefined ? old.transport_fee_paisa : transportFee,
            req.body?.reason || null, req.user.id, ts],
        );
        await writeAudit(tx, {
          user: req.user, action: 'student.transport.update', entityType: 'student', entityId: id,
          oldValues: { enabled: Boolean(old.transport_enabled), vanId: old.van_id ?? null, feePaisa: old.transport_fee_paisa ?? null },
          newValues: { effectivePeriod: currentPeriodPKT(), enabled: Boolean(nextTransportEnabled), vanId: nextVanId ?? null,
            feePaisa: transportFee === undefined ? old.transport_fee_paisa : transportFee },
          reason: req.body?.reason || null,
        });
      }
      if (admissionChanged) {
        const earliest = await tx.get(
          `SELECT id FROM student_class_history WHERE student_id = $1
           ORDER BY start_date ASC, id ASC LIMIT 1`,
          [id],
        );
        if (earliest) {
          await tx.run('UPDATE student_class_history SET start_date = $1 WHERE id = $2', [
            data.admissionDate,
            earliest.id,
          ]);
        }
      }
      if (classChanged) {
        const open = await tx.get(
          `SELECT * FROM student_class_history WHERE student_id = $1 AND end_date IS NULL
           ORDER BY start_date DESC, id DESC LIMIT 1`,
          [id],
        );
        const revertFrom =
          open && transferDate <= open.start_date
            ? await findSameDayClassRevert(tx, {
                studentId: id,
                open,
                targetClassId: data.classId,
                transferDate,
                user: req.user,
              })
            : null;
        if (revertFrom) {
          await restorePreviousClass(tx, {
            studentId: id,
            open,
            previous: revertFrom,
            classId: data.classId,
            date: transferDate,
          });
          await writeAudit(tx, {
            user: req.user,
            action: 'student.class_revert',
            entityType: 'student',
            entityId: id,
            oldValues: { classId: open.class_id, classStartDate: open.start_date },
            newValues: { classId: data.classId, restoredClassStartDate: revertFrom.start_date },
            reason: req.body?.reason || 'Super Admin reverted an accidental same-day class change',
          });
        } else {
          if (open && transferDate <= open.start_date) {
            throw new HttpError(
              422,
              'INVALID_TRANSFER_DATE',
              `Class change date must be after the current class start date (${open.start_date}).`,
            );
          }
          await tx.run(
            `UPDATE student_class_history SET end_date = $1
             WHERE student_id = $2 AND end_date IS NULL`,
            [transferDate, id],
          );
          await tx.run(
            `INSERT INTO student_class_history
              (student_id, class_id, start_date, end_date, reason, created_by, created_at)
             VALUES ($1, $2, $3, NULL, $4, $5, $6)`,
            [
              id,
              data.classId,
              transferDate,
              req.body?.reason || 'Class updated via student edit',
              req.user.id,
              ts,
            ],
          );
          await ensureEnrollmentForDate(tx, id, data.classId, transferDate);
        }
      }
      if (statusChanged) {
        if (nextStatus === 'active') {
          await ensureEnrollmentForDate(tx, id, data.classId ?? old.class_id, todayPKT());
        } else {
          await closeEnrollmentForDate(tx, id, nextStatusDate || todayPKT(), nextStatus);
        }
      }
      if (Number(nextTransportEnabled) !== 1) {
        await waiveUnpaidTransport(tx, id);
      }
      const updated = await tx.get('SELECT * FROM students WHERE id = $1', [id]);
      await writeAudit(tx, {
        user: req.user,
        action: 'student.update',
        entityType: 'student',
        entityId: id,
        oldValues: studentSnapshot(old),
        newValues: studentSnapshot(updated),
        reason: req.body?.reason || null,
      });
    });
    res.json({
      student: await db.get('SELECT * FROM students WHERE id = $1', [id]),
      financials: await studentFinancials(db, id),
    });
  }),
);

const transferSchema = z.object({
  classId: z.coerce.number().int().positive(),
  date: dateField,
  reason: z.string().trim().min(3, 'Please provide a reason.').max(300),
});

router.post(
  '/:id/transfer',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const student = await db.get('SELECT * FROM students WHERE id = $1', [id]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    if (student.status !== 'active') {
      throw new HttpError(422, 'STUDENT_NOT_ACTIVE', 'Only active students can be transferred.');
    }
    const data = validate(transferSchema, req.body);
    if (data.date > todayPKT()) {
      throw new HttpError(422, 'FUTURE_TRANSFER', 'Transfer date cannot be in the future.');
    }
    if (data.date < student.admission_date) {
      throw new HttpError(422, 'TRANSFER_BEFORE_ADMISSION', 'Transfer date is before admission.');
    }
    if (data.classId === student.class_id) {
      throw new HttpError(422, 'SAME_CLASS', 'Student is already in this class.');
    }
    await requireClass(db, data.classId, { mustBeActive: true });
    const open = await db.get(
      `SELECT * FROM student_class_history WHERE student_id = $1 AND end_date IS NULL
       ORDER BY start_date DESC, id DESC LIMIT 1`,
      [id],
    );
    const revertFrom =
      open && data.date <= open.start_date
        ? await findSameDayClassRevert(db, {
            studentId: id,
            open,
            targetClassId: data.classId,
            transferDate: data.date,
            user: req.user,
          })
        : null;
    if (open && data.date <= open.start_date && !revertFrom) {
      throw new HttpError(
        422,
        'INVALID_TRANSFER_DATE',
        `Transfer date must be after the current class start date (${open.start_date}).`,
      );
    }
    const ts = nowIso();
    await db.transaction(async (tx) => {
      if (revertFrom) {
        await restorePreviousClass(tx, {
          studentId: id,
          open,
          previous: revertFrom,
          classId: data.classId,
          date: data.date,
        });
      } else {
        await tx.run(
          `UPDATE student_class_history SET end_date = $1 WHERE student_id = $2 AND end_date IS NULL`,
          [data.date, id],
        );
        await tx.run(
          `INSERT INTO student_class_history
            (student_id, class_id, start_date, end_date, reason, created_by, created_at)
           VALUES ($1, $2, $3, NULL, $4, $5, $6)`,
          [id, data.classId, data.date, data.reason, req.user.id, ts],
        );
        await ensureEnrollmentForDate(tx, id, data.classId, data.date);
      }
      await tx.run(
        `UPDATE students SET class_id = $1, obligations_stale = 1, updated_at = $2 WHERE id = $3`,
        [data.classId, ts, id],
      );
      await writeAudit(tx, {
        user: req.user,
        action: revertFrom ? 'student.class_revert' : 'student.transfer',
        entityType: 'student',
        entityId: id,
        oldValues: { classId: student.class_id },
        newValues: {
          classId: data.classId,
          effectiveDate: data.date,
          ...(revertFrom ? { restoredClassStartDate: revertFrom.start_date } : {}),
        },
        reason: data.reason,
      });
    });
    res.json({
      ok: true,
      student: await db.get('SELECT * FROM students WHERE id = $1', [id]),
    });
  }),
);

const statusSchema = z.object({
  status: z.enum(STUDENT_STATUSES),
  date: dateField,
  reason: z.string().trim().min(3, 'Please provide a reason.').max(300),
});

router.post(
  '/:id/status',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const student = await db.get('SELECT * FROM students WHERE id = $1', [id]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const data = validate(statusSchema, req.body);
    if (data.date > todayPKT()) {
      throw new HttpError(422, 'FUTURE_STATUS_DATE', 'Status date cannot be in the future.');
    }
    if (data.date < student.admission_date) {
      throw new HttpError(422, 'STATUS_BEFORE_ADMISSION', 'Status date is before admission.');
    }
    const ts = nowIso();
    await db.transaction(async (tx) => {
      if (data.status === 'active') {
        const open = await tx.get(
          `SELECT id FROM student_class_history WHERE student_id = $1 AND end_date IS NULL LIMIT 1`,
          [id],
        );
        if (!open && student.class_id) {
          await tx.run(
            `INSERT INTO student_class_history
              (student_id, class_id, start_date, end_date, reason, created_by, created_at)
             VALUES ($1, $2, $3, NULL, $4, $5, $6)`,
            [id, student.class_id, data.date, `Reactivated: ${data.reason}`, req.user.id, ts],
          );
        }
        await tx.run(
          `UPDATE students SET status = 'active', status_date = NULL,
             obligations_stale = 1, updated_at = $1 WHERE id = $2`,
          [ts, id],
        );
        await ensureEnrollmentForDate(tx, id, student.class_id, data.date);
      } else {
        await tx.run(
          `UPDATE student_class_history SET end_date = $1
           WHERE student_id = $2 AND end_date IS NULL AND start_date < $3`,
          [data.date, id, data.date],
        );
        await tx.run(
          `UPDATE students SET status = $1, status_date = $2, obligations_stale = 1, updated_at = $3
           WHERE id = $4`,
          [data.status, data.date, ts, id],
        );
        await closeEnrollmentForDate(tx, id, data.date, data.status);
      }
      await writeAudit(tx, {
        user: req.user,
        action: data.status === 'active' ? 'student.reactivate' : 'student.deactivate',
        entityType: 'student',
        entityId: id,
        oldValues: { status: student.status, statusDate: student.status_date },
        newValues: { status: data.status, statusDate: data.status === 'active' ? null : data.date },
        reason: data.reason,
      });
    });
    res.json({ ok: true });
  }),
);

router.delete(
  '/:id',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const student = await db.get('SELECT * FROM students WHERE id = $1', [id]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const date = todayPKT();
    const ts = nowIso();
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE student_class_history SET end_date = $1
         WHERE student_id = $2 AND end_date IS NULL AND start_date < $3`,
        [date, id, date],
      );
      await tx.run(
        `UPDATE students SET status = 'inactive', status_date = $1, obligations_stale = 1,
           updated_at = $2 WHERE id = $3`,
        [date, ts, id],
      );
      await closeEnrollmentForDate(tx, id, date, 'inactive');
      await writeAudit(tx, {
        user: req.user,
        action: 'student.deactivate',
        entityType: 'student',
        entityId: id,
        oldValues: { status: student.status },
        newValues: { status: 'inactive', statusDate: date },
        reason: req.body?.reason || 'Deactivated — historical records retained',
      });
    });
    res.json({
      ok: true,
      deactivated: true,
      message: 'Student deactivated. Historical financial records were retained.',
    });
  }),
);

router.get(
  '/:id/financials',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const student = await db.get(
      `SELECT s.*, c.name AS class_name, tv.code AS van_code, tv.name AS van_name
       FROM students s
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN transport_vans tv ON tv.id = s.van_id
       WHERE s.id = $1`,
      [id],
    );
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const asOfDate = req.query.date ? String(req.query.date) : todayPKT();
    if (!isValidDateString(asOfDate)) {
      throw new HttpError(422, 'INVALID_DATE', 'Enter a valid date.');
    }
    const financials = await studentFinancials(db, id, { asOfDate });
    const classOnDate = await classAtDate(db, id, asOfDate);
    const activeSession = (await sessionForDate(db, asOfDate)) ?? (await currentSession(db));
    const ledger = await paymentLedgerForStudent(db, id, { page: 1, pageSize: 8 });
    res.json({
      student: {
        id: student.id,
        registrationNo: student.registration_no,
        name: student.name,
        fatherName: student.father_name,
        contact: student.contact,
        admissionDate: student.admission_date,
        classId: student.class_id,
        className: student.class_name,
        feeMethod: student.fee_method,
        monthlyFeePaisa: student.monthly_fee_paisa,
        classDayRatePaisa: student.class_day_rate_paisa,
        transportFeePaisa: student.transport_fee_paisa,
        transportEnabled: Boolean(student.transport_enabled),
        vanId: student.van_id ?? null,
        vanCode: student.van_code ?? null,
        vanName: student.van_name ?? null,
        status: student.status,
        statusDate: student.status_date,
      },
      classOnDate,
      session: serializeSession(activeSession),
      financials,
      recentPayments: ledger.rows,
      today: todayPKT(),
      currentPeriod: currentPeriodPKT(),
    });
  }),
);

router.get(
  '/:id/payments',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const student = await db.get('SELECT id FROM students WHERE id = $1', [id]);
    if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const { page, pageSize } = parsePagination(req.query, { defaultSize: 25 });
    const result = await paymentLedgerForStudent(db, id, {
      from: req.query.from || undefined,
      to: req.query.to || undefined,
      month: req.query.month || undefined,
      year: req.query.year || undefined,
      sessionId: req.query.sessionId === 'none' ? 'none' : req.query.sessionId ? Number(req.query.sessionId) : undefined,
      page,
      pageSize,
    });
    res.json(result);
  }),
);
router.get(
  '/:id/statement',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const statement = await buildStudentStatement(db, Number(req.params.id), {
      from: req.query.from || undefined,
      to: req.query.to || undefined,
    });
    if (!statement) throw new HttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    res.json(statement);
  }),
);

export default router;
