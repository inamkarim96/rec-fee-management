import {
  addDays,
  HttpError,
  monthEnd,
  monthStart,
  nowIso,
  periodOf,
  todayPKT,
} from '../util.js';
import { duesMemberSql, loadFeeFlags } from './feeSettings.js';

/**
 * ============================================================================
 * Academic sessions
 * ----------------------------------------------------------------------------
 * A session is a named academic year with a start/end date. Exactly one
 * session is current at a time. Student enrollments link a student to a
 * session and class, so historical class membership is never overwritten.
 * ============================================================================
 */

export const SESSION_STATUSES = ['planned', 'active', 'closed'];

export async function sessionRow(db, id) {
  return (await db.get('SELECT * FROM academic_sessions WHERE id = $1', [Number(id)])) ?? null;
}

export async function requireSession(db, id) {
  const row = await sessionRow(db, id);
  if (!row) throw new HttpError(404, 'SESSION_NOT_FOUND', 'Academic session not found.');
  return row;
}

export async function currentSession(db) {
  return (await db.get('SELECT * FROM academic_sessions WHERE is_current = 1 LIMIT 1')) ?? null;
}

export async function sessionForDate(db, date) {
  return (
    (await db.get(
      `SELECT * FROM academic_sessions
       WHERE start_date <= $1 AND end_date >= $2
       ORDER BY is_current DESC, start_date DESC LIMIT 1`,
      [date, date],
    )) ?? null
  );
}

export async function sessionForPeriod(db, period) {
  return (await sessionForDate(db, monthStart(period))) ?? (await currentSession(db));
}

export async function sessionLabel(db, id) {
  return (await sessionRow(db, id))?.name ?? null;
}

export function serializeSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    isCurrent: Boolean(row.is_current),
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    closedBy: row.closed_by,
  };
}

export async function listSessions(db) {
  const feeFlags = await loadFeeFlags(db);
  const duesPredicate = duesMemberSql('stu', feeFlags);
  // Aggregate once per table instead of running correlated payment lookups for
  // every session/student/period row.
  const rows = await db.all(
    `WITH session_bounds AS (
       SELECT id, start_date, end_date,
              substr(start_date, 1, 7) AS start_period,
              substr(end_date, 1, 7) AS end_period
       FROM academic_sessions
     ),
     enrollment_counts AS (
       SELECT session_id,
              COUNT(*) AS enrolled_students,
              COUNT(*) FILTER (WHERE status = 'enrolled') AS active_students
       FROM student_enrollments
       GROUP BY session_id
     ),
     payment_totals AS (
       SELECT p.session_id,
              COALESCE(SUM(p.amount_paisa), 0) AS collected_paisa
       FROM payments p
       JOIN session_bounds b ON b.id = p.session_id
       WHERE p.status = 'posted'
         AND p.payment_date BETWEEN b.start_date AND b.end_date
       GROUP BY p.session_id
     ),
     payment_by_period AS (
       SELECT p.session_id, p.student_id, substr(p.payment_date, 1, 7) AS period,
              SUM(p.amount_paisa) AS paid
       FROM payments p
       WHERE p.status = 'posted'
       GROUP BY p.session_id, p.student_id, substr(p.payment_date, 1, 7)
     ),
     obligation_totals AS (
       SELECT o.session_id, o.student_id, o.period,
              SUM(o.amount_due_paisa) AS expected
       FROM fee_obligations o
       JOIN session_bounds b ON b.id = o.session_id
       JOIN students stu ON stu.id = o.student_id AND ${duesPredicate}
       WHERE o.period BETWEEN b.start_period AND b.end_period
       GROUP BY o.session_id, o.student_id, o.period
     ),
     obligation_rows AS (
       SELECT ot.session_id, ot.student_id, ot.period,
              ot.expected,
              COALESCE(pp.paid, 0) AS paid
       FROM obligation_totals ot
       LEFT JOIN payment_by_period pp
         ON pp.session_id = ot.session_id
        AND pp.student_id = ot.student_id
        AND pp.period = ot.period
     ),
     obligation_summary AS (
       SELECT session_id,
              SUM(expected) AS expected_paisa,
              SUM(CASE WHEN expected > paid THEN expected - paid ELSE 0 END) AS outstanding_paisa
       FROM obligation_rows
       GROUP BY session_id
     ),
     promotion_counts AS (
       SELECT session_id,
              SUM(promoted_out) AS promoted_out,
              SUM(promoted_in) AS promoted_in
       FROM (
         SELECT from_session_id AS session_id, 1 AS promoted_out, 0 AS promoted_in
         FROM promotion_records WHERE status = 'applied'
         UNION ALL
         SELECT to_session_id AS session_id, 0 AS promoted_out, 1 AS promoted_in
         FROM promotion_records WHERE status = 'applied'
       ) moves
       GROUP BY session_id
     )
     SELECT s.*,
            COALESCE(ec.enrolled_students, 0) AS enrolled_students,
            COALESCE(ec.active_students, 0) AS active_students,
            COALESCE(os.expected_paisa, 0) AS expected_paisa,
            COALESCE(pt.collected_paisa, 0) AS collected_paisa,
            COALESCE(os.outstanding_paisa, 0) AS outstanding_paisa,
            COALESCE(pc.promoted_out, 0) AS promoted_out,
            COALESCE(pc.promoted_in, 0) AS promoted_in
     FROM academic_sessions s
     LEFT JOIN enrollment_counts ec ON ec.session_id = s.id
     LEFT JOIN payment_totals pt ON pt.session_id = s.id
     LEFT JOIN obligation_summary os ON os.session_id = s.id
     LEFT JOIN promotion_counts pc ON pc.session_id = s.id
     ORDER BY s.start_date DESC, s.id DESC`,
  );
  return rows.map((row) => ({
    ...serializeSession(row),
    enrolledStudents: row.enrolled_students,
    activeStudents: row.active_students,
    expectedPaisa: row.expected_paisa,
    collectedPaisa: row.collected_paisa,
    outstandingPaisa: row.outstanding_paisa,
    promotedOut: row.promoted_out,
    promotedIn: row.promoted_in,
  }));
}

function validateDates(startDate, endDate) {
  if (!startDate || !endDate) {
    throw new HttpError(422, 'SESSION_DATES_REQUIRED', 'Start and end dates are required.');
  }
  if (startDate >= endDate) {
    throw new HttpError(422, 'INVALID_SESSION_DATES', 'Session end date must be after its start date.');
  }
  const [year, month, day] = startDate.split('-').map(Number);
  const anniversary = new Date(Date.UTC(year + 1, month - 1, day));
  // Date.UTC normalizes Feb 29 into March; clamp to the final day of February.
  if (month === 2 && day === 29 && anniversary.getUTCMonth() !== 1) {
    anniversary.setUTCDate(0);
  }
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  const expectedEnd = `${anniversary.getUTCFullYear()}-${String(anniversary.getUTCMonth() + 1).padStart(2, '0')}-${String(anniversary.getUTCDate()).padStart(2, '0')}`;
  if (endDate !== expectedEnd) {
    throw new HttpError(422, 'SESSION_MUST_BE_ONE_YEAR', `A session must cover one year. For this start date, set the end date to ${expectedEnd}.`);
  }
}

async function clearCurrent(db) {
  await db.run('UPDATE academic_sessions SET is_current = 0 WHERE is_current = 1');
}

export async function createSession(db, data, user) {
  const name = String(data.name || '').trim();
  if (!name) throw new HttpError(422, 'NAME_REQUIRED', 'Session name is required.');
  validateDates(data.startDate, data.endDate);
  const duplicate = await db.get(
    'SELECT id FROM academic_sessions WHERE LOWER(name) = LOWER($1)',
    [name],
  );
  if (duplicate) {
    throw new HttpError(409, 'SESSION_EXISTS', 'A session with this name already exists.');
  }
  const ts = nowIso();
  const makeCurrent = Boolean(data.isCurrent) || !(await currentSession(db));
  const id = await db.transaction(async (tx) => {
    if (makeCurrent) await clearCurrent(tx);
    const result = await tx.run(
      `INSERT INTO academic_sessions
        (name, start_date, end_date, status, is_current, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        name,
        data.startDate,
        data.endDate,
        makeCurrent ? 'active' : data.status || 'planned',
        makeCurrent ? 1 : 0,
        data.notes || null,
        ts,
        ts,
      ],
    );
    return Number(result.lastInsertRowid);
  });
  return sessionRow(db, id);
}

export async function updateSession(db, id, data) {
  const old = await requireSession(db, id);
  const name = data.name === undefined ? old.name : String(data.name).trim();
  if (!name) throw new HttpError(422, 'NAME_REQUIRED', 'Session name is required.');
  const startDate = data.startDate ?? old.start_date;
  const endDate = data.endDate ?? old.end_date;
  validateDates(startDate, endDate);
  const duplicate = await db.get(
    'SELECT id FROM academic_sessions WHERE LOWER(name) = LOWER($1) AND id != $2',
    [name, id],
  );
  if (duplicate) {
    throw new HttpError(409, 'SESSION_EXISTS', 'A session with this name already exists.');
  }
  await db.run(
    `UPDATE academic_sessions SET name = $1, start_date = $2, end_date = $3, notes = $4, updated_at = $5
     WHERE id = $6`,
    [name, startDate, endDate, data.notes === undefined ? old.notes : data.notes || null, nowIso(), id],
  );
  return sessionRow(db, id);
}

export async function activateSession(db, id) {
  const old = await requireSession(db, id);
  if (old.status === 'closed') {
    throw new HttpError(422, 'SESSION_CLOSED', 'A closed session cannot be reactivated.');
  }
  const ts = nowIso();
  await db.transaction(async (tx) => {
    await clearCurrent(tx);
    await tx.run(
      `UPDATE academic_sessions SET is_current = 1, status = 'active', updated_at = $1 WHERE id = $2`,
      [ts, id],
    );
  });
  return sessionRow(db, id);
}

export async function closeSession(db, id, user, reason = null) {
  const old = await requireSession(db, id);
  if (old.status === 'closed') {
    throw new HttpError(409, 'SESSION_ALREADY_CLOSED', 'This session is already closed.');
  }
  if (old.is_current) {
    const other = await db.get(
      'SELECT id FROM academic_sessions WHERE id != $1 AND status = $2 LIMIT 1',
      [id, 'active'],
    );
    if (!other) {
      throw new HttpError(
        422,
        'CURRENT_SESSION_REQUIRED',
        'Activate another session before closing the current one.',
      );
    }
  }
  await db.run(
    `UPDATE academic_sessions
     SET status = 'closed', is_current = 0, closed_at = $1, closed_by = $2, updated_at = $3
     WHERE id = $4`,
    [nowIso(), user?.id ?? null, nowIso(), id],
  );
  return sessionRow(db, id);
}

/** Create or refresh the enrollment of a student in a session. */
export async function upsertEnrollment(
  db,
  { studentId, sessionId, classId, status = 'enrolled', date },
) {
  const ts = nowIso();
  await db.run(
    `INSERT INTO student_enrollments
      (student_id, session_id, class_id, status, enrolled_on, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (student_id, session_id) DO UPDATE SET
       class_id = excluded.class_id,
       status = excluded.status,
       enrolled_on = excluded.enrolled_on,
       completed_on = NULL,
       outcome = NULL,
       updated_at = excluded.updated_at`,
    [studentId, sessionId, classId, status, date, ts, ts],
  );
  return db.get(
    'SELECT * FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
    [studentId, sessionId],
  );
}

/**
 * Ensure a student has an enrollment for the session covering the given date.
 * Used when a student is created, transferred or reactivated.
 */
export async function ensureEnrollmentForDate(db, studentId, classId, date) {
  const session = (await sessionForDate(db, date)) ?? (await currentSession(db));
  if (!session || !classId) return null;
  const existing = await db.get(
    'SELECT * FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
    [studentId, session.id],
  );
  if (existing) {
    if (existing.class_id !== classId) {
      await db.run(
        `UPDATE student_enrollments SET class_id = $1, updated_at = $2
         WHERE id = $3 AND status = 'enrolled'`,
        [classId, nowIso(), existing.id],
      );
    }
    return existing;
  }
  return upsertEnrollment(db, {
    studentId,
    sessionId: session.id,
    classId,
    date,
  });
}

export async function closeEnrollmentForDate(db, studentId, date, outcome) {
  await db.run(
    `UPDATE student_enrollments
     SET status = 'completed', completed_on = $1, outcome = $2, updated_at = $3
     WHERE student_id = $4 AND status = 'enrolled'`,
    [date, outcome, nowIso(), studentId],
  );
}

export async function studentEnrollments(db, studentId) {
  const rows = await db.all(
    `SELECT e.*, s.name AS session_name, s.start_date, s.end_date, c.name AS class_name
     FROM student_enrollments e
     JOIN academic_sessions s ON s.id = e.session_id
     JOIN classes c ON c.id = e.class_id
     WHERE e.student_id = $1
     ORDER BY s.start_date ASC, e.id ASC`,
    [studentId],
  );
  return rows.map((row) => ({
    id: row.id,
    sessionId: row.session_id,
    sessionName: row.session_name,
    sessionStartDate: row.start_date,
    sessionEndDate: row.end_date,
    classId: row.class_id,
    className: row.class_name,
    status: row.status,
    enrolledOn: row.enrolled_on,
    completedOn: row.completed_on,
    outcome: row.outcome,
  }));
}

export async function sessionStudents(db, sessionId, { classId } = {}) {
  const where = ['e.session_id = $1'];
  const params = [Number(sessionId)];
  if (classId) {
    params.push(Number(classId));
    where.push(`e.class_id = $${params.length}`);
  }
  const rows = await db.all(
    `SELECT e.*, s.registration_no, s.name, s.father_name, s.contact, s.status AS student_status,
            s.admission_date, c.name AS class_name
     FROM student_enrollments e
     JOIN students s ON s.id = e.student_id
     JOIN classes c ON c.id = e.class_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.sort_order, LOWER(s.name)`,
    params,
  );
  return rows.map((row) => ({
    studentId: row.student_id,
    registrationNo: row.registration_no,
    name: row.name,
    fatherName: row.father_name,
    contact: row.contact,
    studentStatus: row.student_status,
    admissionDate: row.admission_date,
    classId: row.class_id,
    className: row.class_name,
    enrollmentStatus: row.status,
    enrolledOn: row.enrolled_on,
    completedOn: row.completed_on,
    outcome: row.outcome,
  }));
}

/** Count active students who can be added to a session from their current class. */
export async function sessionEnrollmentCandidates(db, sessionId) {
  return db.get(
    `SELECT
       COUNT(*) FILTER (WHERE s.class_id IS NOT NULL) AS eligible,
       COUNT(*) FILTER (WHERE s.class_id IS NULL) AS missing_class
     FROM students s
     WHERE s.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM student_enrollments e
         WHERE e.student_id = s.id AND e.session_id = $1
       )`,
    [Number(sessionId)],
  );
}

/** Enroll active, not-yet-enrolled students in their current student class. */
export async function enrollExistingStudents(db, session) {
  if (session.status === 'closed') {
    throw new HttpError(422, 'SESSION_CLOSED', 'Students cannot be added to a closed session.');
  }
  const result = await db.transaction(async (tx) =>
    tx.all(
      `INSERT INTO student_enrollments
        (student_id, session_id, class_id, status, enrolled_on, created_at, updated_at)
       SELECT s.id, $1, s.class_id, 'enrolled', $2, $3, $3
       FROM students s
       WHERE s.status = 'active' AND s.class_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM student_enrollments e
           WHERE e.student_id = s.id AND e.session_id = $1
         )
       ON CONFLICT (student_id, session_id) DO NOTHING
       RETURNING student_id`,
      [session.id, session.start_date, nowIso()],
    ),
  );
  const candidates = await sessionEnrollmentCandidates(db, session.id);
  return { enrolled: result.length, ...candidates };
}

// Stored obligation amounts are authoritative and already reflect dynamic
// fee switches (tuition/other/transport) for the session period. Only dues
// members (active transport students in transport-only mode) count as expected.
export async function sessionObligationRows(db, sessionId, feeFlags = null) {
  const flags = feeFlags ?? (await loadFeeFlags(db));
  return db.all(
    `SELECT o.*
     FROM fee_obligations o
     JOIN academic_sessions a ON a.id = o.session_id
     JOIN students stu ON stu.id = o.student_id AND ${duesMemberSql('stu', flags)}
     WHERE o.session_id = $1
       AND o.period BETWEEN substr(a.start_date, 1, 7) AND substr(a.end_date, 1, 7)`,
    [Number(sessionId)],
  );
}

export async function sessionSummary(db, sessionId, feeFlags = null) {
  const session = await requireSession(db, sessionId);
  const counts = await db.get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN e.status = 'enrolled' THEN 1 ELSE 0 END) AS enrolled,
            SUM(CASE WHEN e.outcome = 'promoted' THEN 1 ELSE 0 END) AS promoted,
            SUM(CASE WHEN e.outcome = 'repeated' THEN 1 ELSE 0 END) AS repeated,
            SUM(CASE WHEN e.outcome = 'graduated' THEN 1 ELSE 0 END) AS graduated,
            SUM(CASE WHEN e.outcome = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
            SUM(CASE WHEN s.admission_date BETWEEN sess.start_date AND sess.end_date THEN 1 ELSE 0 END) AS admitted
     FROM student_enrollments e
     JOIN students s ON s.id = e.student_id
     JOIN academic_sessions sess ON sess.id = e.session_id
     WHERE e.session_id = $1`,
    [Number(sessionId)],
  );
  const obligations = await sessionObligationRows(db, sessionId, feeFlags);
  const money = obligations.reduce((total, row) => {
    total.expected += row.amount_due_paisa;
    total.tuition += row.tuition_paisa;
    total.transport += row.transport_paisa;
    total.other += row.other_paisa;
    total.discount += row.discount_paisa;
    total.net += row.amount_due_paisa;
    return total;
  }, { expected: 0, tuition: 0, transport: 0, other: 0, discount: 0, net: 0 });
  const paidRows = await db.all(
    `SELECT p.student_id, substr(p.payment_date, 1, 7) AS period,
            COALESCE(SUM(p.amount_paisa), 0) AS paid
     FROM payments p JOIN academic_sessions a ON a.id = p.session_id
     WHERE p.session_id = $1 AND p.status = 'posted'
       AND p.payment_date BETWEEN a.start_date AND a.end_date
     GROUP BY p.student_id, substr(p.payment_date, 1, 7)`,
    [Number(sessionId)],
  );
  const paidByStudentPeriod = new Map();
  let collected = 0;
  for (const row of paidRows) {
    const amount = Number(row.paid) || 0;
    collected += amount;
    paidByStudentPeriod.set(`${row.student_id}:${row.period}`, amount);
  }
  const expectedByStudentPeriod = new Map();
  for (const row of obligations) {
    const key = `${row.student_id}:${row.period}`;
    expectedByStudentPeriod.set(
      key,
      (expectedByStudentPeriod.get(key) ?? 0) + (Number(row.amount_due_paisa) || 0),
    );
  }
  let outstanding = 0;
  for (const [key, expected] of expectedByStudentPeriod) {
    outstanding += Math.max(0, expected - (paidByStudentPeriod.get(key) ?? 0));
  }
  money.collected = collected;
  money.outstanding = outstanding;
  const byClass = (
    await db.all(
      `SELECT c.id, c.name, c.sort_order, COUNT(e.id) AS students
       FROM classes c LEFT JOIN student_enrollments e
         ON e.class_id = c.id AND e.session_id = $1
       GROUP BY c.id ORDER BY c.sort_order, c.name`,
      [Number(sessionId)],
    )
  ).map((row) => ({
    classId: row.id,
    className: row.name,
    sortOrder: row.sort_order,
    students: row.students,
  }));
  return {
    session: serializeSession(session),
    counts: {
      total: counts.total ?? 0,
      enrolled: counts.enrolled ?? 0,
      admitted: counts.admitted ?? 0,
      promoted: counts.promoted ?? 0,
      repeated: counts.repeated ?? 0,
      graduated: counts.graduated ?? 0,
      withdrawn: counts.withdrawn ?? 0,
    },
    money: {
      expectedPaisa: money.expected ?? 0,
      collectedPaisa: money.collected ?? 0,
      outstandingPaisa: money.outstanding ?? 0,
      tuitionPaisa: money.tuition ?? 0,
      transportPaisa: money.transport ?? 0,
      otherPaisa: money.other ?? 0,
      discountPaisa: money.discount ?? 0,
      netExpectedPaisa: money.net ?? 0,
    },
    byClass,
  };
}

/** Session months as YYYY-MM periods clipped to the session date range. */
export function sessionPeriods(session) {
  if (!session) return [];
  const start = periodOf(session.start_date);
  const end = periodOf(session.end_date);
  const out = [];
  let [y, m] = start.split('-').map(Number);
  let guard = 0;
  while (guard < 240) {
    const period = `${y}-${String(m).padStart(2, '0')}`;
    if (period > end) break;
    out.push(period);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return out;
}

export { addDays, monthStart, monthEnd, todayPKT };
