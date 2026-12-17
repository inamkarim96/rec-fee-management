import { writeAudit } from '../audit.js';
import { addDays, HttpError, nowIso } from '../util.js';
import { requireSession, serializeSession, sessionRow } from './sessions.js';
import { isGraduationClass, sortSchoolClasses } from '../classOrder.js';

/**
 * ============================================================================
 * Student promotion
 * ----------------------------------------------------------------------------
 * Promotions are two-phase: a preview (no writes) and an explicit apply.
 * Applying a promotion closes the old enrollment, opens the new one, appends a
 * class-history row and records the decision in promotion_records. Nothing is
 * ever deleted from financial tables, and every applied batch can be reverted
 * while preserving both sides of the change in the audit trail.
 * ============================================================================
 */

export const PROMOTION_DECISIONS = ['promote', 'repeat', 'graduate', 'withdraw'];

export async function nextClassFor(db, classId) {
  const klass = await db.get('SELECT * FROM classes WHERE id = $1', [Number(classId)]);
  if (!klass) return null;
  if (isGraduationClass(klass)) return null;
  if (klass.next_class_id) {
    const next = await db.get('SELECT * FROM classes WHERE id = $1', [klass.next_class_id]);
    if (next) return next;
  }
  const ordered = sortSchoolClasses(await db.all('SELECT * FROM classes'));
  const index = ordered.findIndex((item) => Number(item.id) === Number(klass.id));
  return index >= 0 ? ordered[index + 1] ?? null : null;
}

async function alreadyPromoted(db, studentId, toSessionId) {
  return db.get(
    `SELECT pr.*, b.status AS batch_status FROM promotion_records pr
     JOIN promotion_batches b ON b.id = pr.batch_id
     WHERE pr.student_id = $1 AND pr.to_session_id = $2 AND pr.status = 'applied'`,
    [studentId, Number(toSessionId)],
  );
}

export async function promotionPreview(db, { fromSessionId, toSessionId }) {
  const from = await requireSession(db, fromSessionId);
  const to = await requireSession(db, toSessionId);
  if (from.id === to.id) {
    throw new HttpError(422, 'SAME_SESSION', 'Choose two different academic sessions.');
  }
  if (from.start_date >= to.start_date) {
    throw new HttpError(
      422,
      'INVALID_SESSION_ORDER',
      'The target session must start after the source session.',
    );
  }
  const rows = await db.all(
    `SELECT e.id AS enrollment_id, e.student_id, e.class_id, e.status AS enrollment_status,
            s.registration_no, s.name, s.father_name, s.status AS student_status,
            c.name AS class_name, c.sort_order, c.is_final, c.next_class_id
     FROM student_enrollments e
     JOIN students s ON s.id = e.student_id
     JOIN classes c ON c.id = e.class_id
     WHERE e.session_id = $1 AND e.status = 'enrolled'
       AND s.status = 'active'
     ORDER BY c.sort_order, LOWER(s.name)`,
    [from.id],
  );

  const preview = [];
  for (const row of rows) {
    const existing = await alreadyPromoted(db, row.student_id, to.id);
    const next = row.next_class_id
      ? await db.get('SELECT * FROM classes WHERE id = $1', [row.next_class_id])
      : await nextClassFor(db, row.class_id);
    const final = isGraduationClass({ name: row.class_name, is_final: row.is_final }) || !next;
    const enrolledInTarget = await db.get(
      'SELECT id FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
      [row.student_id, to.id],
    );
    preview.push({
      studentId: row.student_id,
      registrationNo: row.registration_no,
      studentName: row.name,
      fatherName: row.father_name,
      studentStatus: row.student_status,
      fromClassId: row.class_id,
      fromClassName: row.class_name,
      fromClassSort: row.sort_order,
      toClassId: final ? null : next.id,
      toClassName: final ? null : next.name,
      decision: final ? 'graduate' : 'promote',
      isFinal: final,
      alreadyPromoted: Boolean(existing),
      alreadyEnrolled: Boolean(enrolledInTarget),
      warning: existing
        ? 'Already promoted into the target session.'
        : enrolledInTarget
          ? 'Student already has an enrollment in the target session.'
          : final
            ? 'Final class — eligible for graduation.'
            : null,
    });
  }

  return {
    fromSession: serializeSession(from),
    toSession: serializeSession(to),
    rows: preview,
    summary: {
      total: preview.length,
      promote: preview.filter((r) => r.decision === 'promote').length,
      graduate: preview.filter((r) => r.decision === 'graduate').length,
      alreadyPromoted: preview.filter((r) => r.alreadyPromoted).length,
      alreadyEnrolled: preview.filter((r) => r.alreadyEnrolled).length,
    },
  };
}

async function closeOpenHistory(db, studentId, date) {
  await db.run(
    `UPDATE student_class_history SET end_date = $1
     WHERE student_id = $2 AND end_date IS NULL AND start_date < $3`,
    [date, studentId, date],
  );
}

async function reopenHistory(db, studentId, classId, date) {
  const row = await db.get(
    `SELECT id FROM student_class_history
     WHERE student_id = $1 AND class_id = $2 AND end_date = $3
     ORDER BY start_date DESC, id DESC LIMIT 1`,
    [studentId, classId, date],
  );
  if (row) {
    await db.run('UPDATE student_class_history SET end_date = NULL WHERE id = $1', [row.id]);
    return;
  }
  await db.run(
    `INSERT INTO student_class_history
      (student_id, class_id, start_date, end_date, reason, created_by, created_at)
     VALUES ($1, $2, $3, NULL, 'Reopened after promotion revert', NULL, $4)`,
    [studentId, classId, date, nowIso()],
  );
}

export async function applyPromotions(db, input, user) {
  const from = await requireSession(db, input.fromSessionId);
  const to = await requireSession(db, input.toSessionId);
  if (from.id === to.id) {
    throw new HttpError(422, 'SAME_SESSION', 'Choose two different academic sessions.');
  }
  if (to.status === 'closed') {
    throw new HttpError(422, 'TARGET_SESSION_CLOSED', 'The target session is closed.');
  }
  const rows = Array.isArray(input.rows) ? input.rows : [];
  if (rows.length === 0) {
    throw new HttpError(422, 'NO_STUDENTS', 'Select at least one student to promote.');
  }
  const seen = new Set();
  for (const row of rows) {
    if (!row.studentId) throw new HttpError(422, 'STUDENT_REQUIRED', 'Student is required.');
    if (seen.has(Number(row.studentId))) {
      throw new HttpError(422, 'DUPLICATE_STUDENT', 'A student appears more than once.');
    }
    seen.add(Number(row.studentId));
    if (row.decision && !PROMOTION_DECISIONS.includes(row.decision)) {
      throw new HttpError(422, 'INVALID_DECISION', 'Invalid promotion decision.');
    }
  }

  const ts = nowIso();
  const result = await db.transaction(async (tx) => {
    const batchResult = await tx.run(
      `INSERT INTO promotion_batches
        (from_session_id, to_session_id, status, notes, created_by, created_at, applied_by, applied_at)
       VALUES ($1, $2, 'applied', $3, $4, $5, $6, $7)
       RETURNING id`,
      [from.id, to.id, input.notes || null, user.id, ts, user.id, ts],
    );
    const batchId = Number(batchResult.lastInsertRowid);
    const created = [];

    for (const inputRow of rows) {
      const studentId = Number(inputRow.studentId);
      const student = await tx.get('SELECT * FROM students WHERE id = $1', [studentId]);
      if (!student) throw new HttpError(404, 'STUDENT_NOT_FOUND', `Student ${studentId} not found.`);
      const enrollment = await tx.get(
        'SELECT * FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
        [studentId, from.id],
      );
      if (!enrollment) {
        throw new HttpError(
          422,
          'NOT_ENROLLED',
          `${student.name} is not enrolled in ${from.name}.`,
        );
      }
      if (enrollment.status !== 'enrolled') {
        throw new HttpError(
          422,
          'ENROLLMENT_CLOSED',
          `${student.name}'s enrollment in ${from.name} is already closed.`,
        );
      }
      const existing = await alreadyPromoted(tx, studentId, to.id);
      if (existing) {
        throw new HttpError(
          409,
          'ALREADY_PROMOTED',
          `${student.name} was already promoted into ${to.name}.`,
          { studentId, batchId: existing.batch_id },
        );
      }

      const decision = inputRow.decision || 'promote';
      const fromClass = await tx.get('SELECT * FROM classes WHERE id = $1', [enrollment.class_id]);
      let toClass = null;
      if (decision === 'promote' || decision === 'repeat') {
        if (decision === 'repeat') {
          toClass = fromClass;
        } else {
          if (isGraduationClass(fromClass)) {
            throw new HttpError(
              422,
              'FINAL_CLASS_GRADUATE',
              `${student.name} is in the final class and must be graduated, not promoted.`,
            );
          }
          toClass = inputRow.toClassId
            ? await tx.get('SELECT * FROM classes WHERE id = $1', [Number(inputRow.toClassId)])
            : await nextClassFor(tx, enrollment.class_id);
          if (!toClass) {
            throw new HttpError(
              422,
              'NO_NEXT_CLASS',
              `No next class is configured for ${fromClass?.name ?? 'this class'}.`,
            );
          }
        }
        if (!toClass.active) {
          throw new HttpError(422, 'CLASS_INACTIVE', `${toClass.name} is inactive.`);
        }
      }

      const record = await tx.run(
        `INSERT INTO promotion_records
          (batch_id, student_id, from_session_id, to_session_id, from_class_id, to_class_id,
           decision, status, reason, created_at, applied_at, applied_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'applied', $8, $9, $10, $11)
         RETURNING id`,
        [
          batchId,
          studentId,
          from.id,
          to.id,
          enrollment.class_id,
          toClass?.id ?? null,
          decision,
          inputRow.reason || input.notes || null,
          ts,
          ts,
          user.id,
        ],
      );
      const recordId = Number(record.lastInsertRowid);

      const outcome =
        decision === 'promote'
          ? 'promoted'
          : decision === 'repeat'
            ? 'repeated'
            : decision === 'graduate'
              ? 'graduated'
              : 'withdrawn';
      const completedOn = decision === 'graduate' || decision === 'withdraw'
        ? from.end_date
        : addDays(to.start_date, -1);

      await tx.run(
        `UPDATE student_enrollments
         SET status = 'completed', completed_on = $1, outcome = $2, updated_at = $3
         WHERE id = $4`,
        [completedOn, outcome, ts, enrollment.id],
      );

      if (decision === 'promote' || decision === 'repeat') {
        await tx.run(
          `INSERT INTO student_enrollments
            (student_id, session_id, class_id, status, enrolled_on, created_at, updated_at)
           VALUES ($1, $2, $3, 'enrolled', $4, $5, $6)`,
          [studentId, to.id, toClass.id, to.start_date, ts, ts],
        );

        await closeOpenHistory(tx, studentId, addDays(to.start_date, -1));
        await tx.run(
          `INSERT INTO student_class_history
            (student_id, class_id, start_date, end_date, reason, created_by, created_at)
           VALUES ($1, $2, $3, NULL, $4, $5, $6)`,
          [
            studentId,
            toClass.id,
            to.start_date,
            decision === 'repeat'
              ? `Repeated ${toClass.name} in ${to.name}`
              : `Promoted to ${toClass.name} for ${to.name}`,
            user.id,
            ts,
          ],
        );
        await tx.run(
          `UPDATE students
           SET class_id = $1, status = 'active', status_date = NULL, obligations_stale = 1, updated_at = $2
           WHERE id = $3`,
          [toClass.id, ts, studentId],
        );
      } else {
        await closeOpenHistory(tx, studentId, completedOn);
        await tx.run(
          `UPDATE students SET status = $1, status_date = $2, obligations_stale = 1, updated_at = $3
           WHERE id = $4`,
          [decision === 'graduate' ? 'graduated' : 'withdrawn', completedOn, ts, studentId],
        );
      }

      await writeAudit(tx, {
        user,
        action:
          decision === 'graduate'
            ? 'student.graduate'
            : decision === 'withdraw'
              ? 'student.withdraw'
              : decision === 'repeat'
                ? 'student.repeat'
                : 'student.promote',
        entityType: 'student',
        entityId: studentId,
        oldValues: {
          sessionId: from.id,
          sessionName: from.name,
          classId: enrollment.class_id,
          className: fromClass?.name ?? null,
          status: student.status,
        },
        newValues: {
          sessionId: to.id,
          sessionName: to.name,
          classId: toClass?.id ?? null,
          className: toClass?.name ?? null,
          decision,
          batchId,
          recordId,
        },
        reason: inputRow.reason || input.notes || null,
      });

      created.push({
        recordId,
        studentId,
        studentName: student.name,
        decision,
        fromClassId: enrollment.class_id,
        fromClassName: fromClass?.name ?? null,
        toClassId: toClass?.id ?? null,
        toClassName: toClass?.name ?? null,
      });
    }

    return { batchId, created };
  });

  return {
    batch: await getBatch(db, result.batchId),
    records: result.created,
    summary: {
      total: result.created.length,
      promoted: result.created.filter((r) => r.decision === 'promote').length,
      repeated: result.created.filter((r) => r.decision === 'repeat').length,
      graduated: result.created.filter((r) => r.decision === 'graduate').length,
      withdrawn: result.created.filter((r) => r.decision === 'withdraw').length,
    },
  };
}

export async function getBatch(db, batchId) {
  const row = await db.get(
    `SELECT b.*, fs.name AS from_session_name, ts.name AS to_session_name,
            u.full_name AS created_by_name, au.full_name AS applied_by_name,
            ru.full_name AS reverted_by_name
     FROM promotion_batches b
     JOIN academic_sessions fs ON fs.id = b.from_session_id
     JOIN academic_sessions ts ON ts.id = b.to_session_id
     LEFT JOIN users u ON u.id = b.created_by
     LEFT JOIN users au ON au.id = b.applied_by
     LEFT JOIN users ru ON ru.id = b.reverted_by
     WHERE b.id = $1`,
    [Number(batchId)],
  );
  if (!row) throw new HttpError(404, 'BATCH_NOT_FOUND', 'Promotion batch not found.');
  return {
    id: row.id,
    fromSessionId: row.from_session_id,
    fromSessionName: row.from_session_name,
    toSessionId: row.to_session_id,
    toSessionName: row.to_session_name,
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at,
    appliedAt: row.applied_at,
    appliedByName: row.applied_by_name,
    createdByName: row.created_by_name,
    revertedAt: row.reverted_at,
    revertedByName: row.reverted_by_name,
  };
}

export async function listBatches(db) {
  const rows = await db.all(
    `SELECT b.id FROM promotion_batches b ORDER BY b.created_at DESC, b.id DESC LIMIT 100`,
  );
  const out = [];
  for (const row of rows) {
    out.push(await getBatch(db, row.id));
  }
  return out;
}

export async function promotionHistory(db, { studentId, sessionId, limit = 200 } = {}) {
  const where = [];
  const params = [];
  const ph = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (studentId) where.push(`pr.student_id = ${ph(Number(studentId))}`);
  if (sessionId) {
    const a = ph(Number(sessionId));
    const b = ph(Number(sessionId));
    where.push(`(pr.from_session_id = ${a} OR pr.to_session_id = ${b})`);
  }
  const limitParam = `$${params.length + 1}`;
  return (
    await db.all(
      `SELECT pr.*, s.registration_no, s.name AS student_name,
              fs.name AS from_session_name, ts.name AS to_session_name,
              fc.name AS from_class_name, tc.name AS to_class_name,
              u.full_name AS applied_by_name, b.status AS batch_status
       FROM promotion_records pr
       JOIN students s ON s.id = pr.student_id
       JOIN academic_sessions fs ON fs.id = pr.from_session_id
       JOIN academic_sessions ts ON ts.id = pr.to_session_id
       LEFT JOIN classes fc ON fc.id = pr.from_class_id
       LEFT JOIN classes tc ON tc.id = pr.to_class_id
       LEFT JOIN users u ON u.id = pr.applied_by
       JOIN promotion_batches b ON b.id = pr.batch_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY pr.applied_at DESC, pr.id DESC
       LIMIT ${limitParam}`,
      [...params, Math.min(500, Math.max(1, Number(limit) || 200))],
    )
  ).map((row) => ({
    id: row.id,
    batchId: row.batch_id,
    batchStatus: row.batch_status,
    studentId: row.student_id,
    studentName: row.student_name,
    registrationNo: row.registration_no,
    fromSessionId: row.from_session_id,
    fromSessionName: row.from_session_name,
    toSessionId: row.to_session_id,
    toSessionName: row.to_session_name,
    fromClassId: row.from_class_id,
    fromClassName: row.from_class_name,
    toClassId: row.to_class_id,
    toClassName: row.to_class_name,
    decision: row.decision,
    status: row.status,
    reason: row.reason,
    appliedAt: row.applied_at,
    appliedByName: row.applied_by_name,
    revertedAt: row.reverted_at,
  }));
}

export async function revertBatch(db, batchId, user, reason) {
  const batch = await db.get('SELECT * FROM promotion_batches WHERE id = $1', [Number(batchId)]);
  if (!batch) throw new HttpError(404, 'BATCH_NOT_FOUND', 'Promotion batch not found.');
  if (batch.status !== 'applied') {
    throw new HttpError(409, 'BATCH_NOT_REVERTIBLE', 'Only applied batches can be reverted.');
  }
  const records = await db.all(
    "SELECT * FROM promotion_records WHERE batch_id = $1 AND status = 'applied'",
    [Number(batchId)],
  );
  if (records.length === 0) {
    throw new HttpError(409, 'NOTHING_TO_REVERT', 'This batch has no applied records.');
  }
  const toSession = await sessionRow(db, batch.to_session_id);
  const fromSession = await sessionRow(db, batch.from_session_id);
  const ts = nowIso();

  await db.transaction(async (tx) => {
    for (const record of records) {
      const payment = await tx.get(
        `SELECT id FROM payments
         WHERE student_id = $1 AND status = 'posted' AND payment_date >= $2
         LIMIT 1`,
        [record.student_id, toSession.start_date],
      );
      if (payment) {
        throw new HttpError(
          409,
          'PAYMENTS_IN_NEW_SESSION',
          'Payments already exist in the target session. Revert them first.',
          { studentId: record.student_id, paymentId: payment.id },
        );
      }
      const student = await tx.get('SELECT * FROM students WHERE id = $1', [record.student_id]);
      const newEnrollment = await tx.get(
        'SELECT * FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
        [record.student_id, batch.to_session_id],
      );
      if (newEnrollment) {
        await tx.run('DELETE FROM student_enrollments WHERE id = $1', [newEnrollment.id]);
      }
      const oldEnrollment = await tx.get(
        'SELECT * FROM student_enrollments WHERE student_id = $1 AND session_id = $2',
        [record.student_id, batch.from_session_id],
      );
      if (oldEnrollment) {
        await tx.run(
          `UPDATE student_enrollments
           SET status = 'enrolled', completed_on = NULL, outcome = NULL, updated_at = $1
           WHERE id = $2`,
          [ts, oldEnrollment.id],
        );
      }
      // Remove the class-history row created by the promotion. The promotion
      // itself is preserved in promotion_records with status "reverted", so
      // deleting the phantom membership keeps class history truthful.
      await tx.run(
        `DELETE FROM student_class_history
         WHERE student_id = $1 AND end_date IS NULL AND start_date = $2 AND class_id = $3`,
        [record.student_id, toSession.start_date, record.to_class_id],
      );
      if (record.from_class_id) {
        await reopenHistory(
          tx,
          record.student_id,
          record.from_class_id,
          addDays(toSession.start_date, -1),
        );
        await tx.run(
          `UPDATE students SET class_id = $1, status = 'active', status_date = NULL,
             obligations_stale = 1, updated_at = $2 WHERE id = $3`,
          [record.from_class_id, ts, record.student_id],
        );
      } else {
        await tx.run(
          `UPDATE students SET status = 'active', status_date = NULL, obligations_stale = 1,
             updated_at = $1 WHERE id = $2`,
          [ts, record.student_id],
        );
      }
      await tx.run(
        `UPDATE promotion_records SET status = 'reverted', reverted_at = $1 WHERE id = $2`,
        [ts, record.id],
      );
      await writeAudit(tx, {
        user,
        action: 'promotion.revert',
        entityType: 'student',
        entityId: record.student_id,
        oldValues: {
          batchId: batch.id,
          toSessionId: batch.to_session_id,
          toClassId: record.to_class_id,
          decision: record.decision,
          status: student?.status,
        },
        newValues: {
          fromSessionId: batch.from_session_id,
          fromClassId: record.from_class_id,
          status: 'active',
        },
        reason: reason || 'Promotion batch reverted by administrator',
      });
    }
    await tx.run(
      `UPDATE promotion_batches SET status = 'reverted', reverted_by = $1, reverted_at = $2 WHERE id = $3`,
      [user.id, ts, Number(batchId)],
    );
  });
  return getBatch(db, batchId);
}
