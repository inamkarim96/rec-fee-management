import {
  addDays,
  HttpError,
  monthEnd,
  monthStart,
  nowIso,
  periodOf,
  todayPKT,
} from '../util.js';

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

export function sessionRow(db, id) {
  return db.prepare('SELECT * FROM academic_sessions WHERE id = ?').get(Number(id)) ?? null;
}

export function requireSession(db, id) {
  const row = sessionRow(db, id);
  if (!row) throw new HttpError(404, 'SESSION_NOT_FOUND', 'Academic session not found.');
  return row;
}

export function currentSession(db) {
  return db.prepare('SELECT * FROM academic_sessions WHERE is_current = 1 LIMIT 1').get() ?? null;
}

export function sessionForDate(db, date) {
  return (
    db
      .prepare(
        `SELECT * FROM academic_sessions
         WHERE start_date <= ? AND end_date >= ?
         ORDER BY is_current DESC, start_date DESC LIMIT 1`,
      )
      .get(date, date) ?? null
  );
}

export function sessionForPeriod(db, period) {
  return sessionForDate(db, monthStart(period)) ?? currentSession(db);
}

export function sessionLabel(db, id) {
  return sessionRow(db, id)?.name ?? null;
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

export function listSessions(db) {
  const rows = db
    .prepare(
      `SELECT s.*,
         (SELECT COUNT(*) FROM student_enrollments e WHERE e.session_id = s.id) AS enrolled_students,
         (SELECT COUNT(*) FROM student_enrollments e WHERE e.session_id = s.id AND e.status = 'enrolled') AS active_students,
         (SELECT COALESCE(SUM(o.amount_due_paisa), 0) FROM fee_obligations o WHERE o.session_id = s.id) AS expected_paisa,
         (SELECT COALESCE(SUM(p.amount_paisa), 0) FROM payments p WHERE p.session_id = s.id AND p.status = 'posted') AS collected_paisa,
         (SELECT COUNT(*) FROM promotion_records pr WHERE pr.from_session_id = s.id AND pr.status = 'applied') AS promoted_out,
         (SELECT COUNT(*) FROM promotion_records pr WHERE pr.to_session_id = s.id AND pr.status = 'applied') AS promoted_in
       FROM academic_sessions s
       ORDER BY s.start_date DESC, s.id DESC`,
    )
    .all();
  return rows.map((row) => ({
    ...serializeSession(row),
    enrolledStudents: row.enrolled_students,
    activeStudents: row.active_students,
    expectedPaisa: row.expected_paisa,
    collectedPaisa: row.collected_paisa,
    outstandingPaisa: Math.max(0, row.expected_paisa - row.collected_paisa),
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

function clearCurrent(db) {
  db.prepare('UPDATE academic_sessions SET is_current = 0 WHERE is_current = 1').run();
}

export function createSession(db, data, user) {
  const name = String(data.name || '').trim();
  if (!name) throw new HttpError(422, 'NAME_REQUIRED', 'Session name is required.');
  validateDates(data.startDate, data.endDate);
  const duplicate = db
    .prepare('SELECT id FROM academic_sessions WHERE name = ? COLLATE NOCASE')
    .get(name);
  if (duplicate) {
    throw new HttpError(409, 'SESSION_EXISTS', 'A session with this name already exists.');
  }
  const ts = nowIso();
  const makeCurrent = Boolean(data.isCurrent) || !currentSession(db);
  const tx = db.transaction(() => {
    if (makeCurrent) clearCurrent(db);
    const result = db
      .prepare(
        `INSERT INTO academic_sessions
          (name, start_date, end_date, status, is_current, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        name,
        data.startDate,
        data.endDate,
        makeCurrent ? 'active' : data.status || 'planned',
        makeCurrent ? 1 : 0,
        data.notes || null,
        ts,
        ts,
      );
    return Number(result.lastInsertRowid);
  });
  const id = tx();
  return sessionRow(db, id);
}

export function updateSession(db, id, data) {
  const old = requireSession(db, id);
  const name = data.name === undefined ? old.name : String(data.name).trim();
  if (!name) throw new HttpError(422, 'NAME_REQUIRED', 'Session name is required.');
  const startDate = data.startDate ?? old.start_date;
  const endDate = data.endDate ?? old.end_date;
  validateDates(startDate, endDate);
  const duplicate = db
    .prepare('SELECT id FROM academic_sessions WHERE name = ? COLLATE NOCASE AND id != ?')
    .get(name, id);
  if (duplicate) {
    throw new HttpError(409, 'SESSION_EXISTS', 'A session with this name already exists.');
  }
  db.prepare(
    `UPDATE academic_sessions SET name = ?, start_date = ?, end_date = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
  ).run(name, startDate, endDate, data.notes === undefined ? old.notes : data.notes || null, nowIso(), id);
  return sessionRow(db, id);
}

export function activateSession(db, id) {
  const old = requireSession(db, id);
  if (old.status === 'closed') {
    throw new HttpError(422, 'SESSION_CLOSED', 'A closed session cannot be reactivated.');
  }
  const ts = nowIso();
  const tx = db.transaction(() => {
    clearCurrent(db);
    db.prepare(
      `UPDATE academic_sessions SET is_current = 1, status = 'active', updated_at = ? WHERE id = ?`,
    ).run(ts, id);
  });
  tx();
  return sessionRow(db, id);
}

export function closeSession(db, id, user, reason = null) {
  const old = requireSession(db, id);
  if (old.status === 'closed') {
    throw new HttpError(409, 'SESSION_ALREADY_CLOSED', 'This session is already closed.');
  }
  if (old.is_current) {
    const other = db
      .prepare('SELECT id FROM academic_sessions WHERE id != ? AND status = ? LIMIT 1')
      .get(id, 'active');
    if (!other) {
      throw new HttpError(
        422,
        'CURRENT_SESSION_REQUIRED',
        'Activate another session before closing the current one.',
      );
    }
  }
  db.prepare(
    `UPDATE academic_sessions
     SET status = 'closed', is_current = 0, closed_at = ?, closed_by = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nowIso(), user?.id ?? null, nowIso(), id);
  return sessionRow(db, id);
}

/** Create or refresh the enrollment of a student in a session. */
export function upsertEnrollment(db, { studentId, sessionId, classId, status = 'enrolled', date }) {
  const ts = nowIso();
  db.prepare(
    `INSERT INTO student_enrollments
      (student_id, session_id, class_id, status, enrolled_on, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id, session_id) DO UPDATE SET
       class_id = excluded.class_id,
       status = excluded.status,
       enrolled_on = excluded.enrolled_on,
       completed_on = NULL,
       outcome = NULL,
       updated_at = excluded.updated_at`,
  ).run(studentId, sessionId, classId, status, date, ts, ts);
  return db
    .prepare('SELECT * FROM student_enrollments WHERE student_id = ? AND session_id = ?')
    .get(studentId, sessionId);
}

/**
 * Ensure a student has an enrollment for the session covering the given date.
 * Used when a student is created, transferred or reactivated.
 */
export function ensureEnrollmentForDate(db, studentId, classId, date) {
  const session = sessionForDate(db, date) ?? currentSession(db);
  if (!session || !classId) return null;
  const existing = db
    .prepare('SELECT * FROM student_enrollments WHERE student_id = ? AND session_id = ?')
    .get(studentId, session.id);
  if (existing) {
    if (existing.class_id !== classId) {
      db.prepare(
        `UPDATE student_enrollments SET class_id = ?, updated_at = ?
         WHERE id = ? AND status = 'enrolled'`,
      ).run(classId, nowIso(), existing.id);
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

export function closeEnrollmentForDate(db, studentId, date, outcome) {
  db.prepare(
    `UPDATE student_enrollments
     SET status = 'completed', completed_on = ?, outcome = ?, updated_at = ?
     WHERE student_id = ? AND status = 'enrolled'`,
  ).run(date, outcome, nowIso(), studentId);
}

export function studentEnrollments(db, studentId) {
  return db
    .prepare(
      `SELECT e.*, s.name AS session_name, s.start_date, s.end_date, c.name AS class_name
       FROM student_enrollments e
       JOIN academic_sessions s ON s.id = e.session_id
       JOIN classes c ON c.id = e.class_id
       WHERE e.student_id = ?
       ORDER BY s.start_date ASC, e.id ASC`,
    )
    .all(studentId)
    .map((row) => ({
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

export function sessionStudents(db, sessionId, { classId } = {}) {
  const where = ['e.session_id = ?'];
  const params = [Number(sessionId)];
  if (classId) {
    where.push('e.class_id = ?');
    params.push(Number(classId));
  }
  return db
    .prepare(
      `SELECT e.*, s.registration_no, s.name, s.father_name, s.contact, s.status AS student_status,
              s.admission_date, c.name AS class_name
       FROM student_enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN classes c ON c.id = e.class_id
       WHERE ${where.join(' AND ')}
       ORDER BY c.sort_order, s.name COLLATE NOCASE`,
    )
    .all(...params)
    .map((row) => ({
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

export function sessionSummary(db, sessionId) {
  const session = requireSession(db, sessionId);
  const counts = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'enrolled' THEN 1 ELSE 0 END) AS enrolled,
              SUM(CASE WHEN outcome = 'promoted' THEN 1 ELSE 0 END) AS promoted,
              SUM(CASE WHEN outcome = 'repeated' THEN 1 ELSE 0 END) AS repeated,
              SUM(CASE WHEN outcome = 'graduated' THEN 1 ELSE 0 END) AS graduated,
              SUM(CASE WHEN outcome = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn
       FROM student_enrollments WHERE session_id = ?`,
    )
    .get(Number(sessionId));
  const money = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(amount_due_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS expected,
         COALESCE((SELECT SUM(amount_paisa) FROM payments WHERE session_id = ? AND status = 'posted'), 0) AS collected,
         COALESCE((SELECT SUM(tuition_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS tuition,
         COALESCE((SELECT SUM(transport_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS transport,
         COALESCE((SELECT SUM(other_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS other,
         COALESCE((SELECT SUM(discount_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS discount,
         COALESCE((SELECT SUM(tuition_paisa + transport_paisa + other_paisa - discount_paisa) FROM fee_obligations WHERE session_id = ?), 0) AS net
      `,
    )
    .get(
      Number(sessionId),
      Number(sessionId),
      Number(sessionId),
      Number(sessionId),
      Number(sessionId),
      Number(sessionId),
      Number(sessionId),
    );
  const byClass = db
    .prepare(
      `SELECT c.id, c.name, c.sort_order, COUNT(e.id) AS students
       FROM classes c LEFT JOIN student_enrollments e
         ON e.class_id = c.id AND e.session_id = ?
       GROUP BY c.id ORDER BY c.sort_order, c.name`,
    )
    .all(Number(sessionId))
    .map((row) => ({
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
      promoted: counts.promoted ?? 0,
      repeated: counts.repeated ?? 0,
      graduated: counts.graduated ?? 0,
      withdrawn: counts.withdrawn ?? 0,
    },
    money: {
      expectedPaisa: money.expected ?? 0,
      collectedPaisa: money.collected ?? 0,
      outstandingPaisa: Math.max(0, (money.expected ?? 0) - (money.collected ?? 0)),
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
