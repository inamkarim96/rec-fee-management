import { currentSession } from './sessions.js';
import { getSetting } from '../util.js';

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function compactText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s\-_.]+/g, '');
}

function phoneticText(value) {
  return compactText(value)
    .replace(/(.)\1+/g, '$1')
    .replace(/ph/g, 'f')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k');
}

function boundedEditDistance(a, b, maxDist) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = curr;
  }
  return prev[n];
}

function scoreField(rawTarget, rawQuery) {
  const target = normalizeText(rawTarget);
  const query = normalizeText(rawQuery);
  if (!query) return 1;
  if (!target) return 0;

  if (target === query) return 100;
  if (target.startsWith(query)) return 92;

  const targetTokens = target.split(' ').filter(Boolean);
  if (targetTokens.some((tok) => tok.startsWith(query))) return 86;
  if (target.includes(query)) return 78;

  const queryTokens = query.split(' ').filter(Boolean);
  if (
    queryTokens.length > 1 &&
    queryTokens.every((qt) => targetTokens.some((tt) => tt.includes(qt)))
  ) {
    return 72;
  }

  const compactTarget = compactText(target);
  const compactQuery = compactText(query);
  if (compactQuery && compactTarget.includes(compactQuery)) return 65;

  const phonTarget = phoneticText(target);
  const phonQuery = phoneticText(query);
  if (phonQuery && phonTarget.includes(phonQuery)) return 54;

  if (queryTokens.length > 0) {
    let allTokensFuzzy = true;
    for (const qt of queryTokens) {
      if (qt.length < 3) {
        if (!target.includes(qt)) {
          allTokensFuzzy = false;
          break;
        }
        continue;
      }
      const pqt = phoneticText(qt);
      const maxDist = qt.length >= 7 ? 2 : 1;
      const matched = targetTokens.some((tt) => {
        if (tt.includes(qt)) return true;
        const ptt = phoneticText(tt);
        if (ptt.includes(pqt)) return true;
        return boundedEditDistance(ptt, pqt, maxDist) <= maxDist;
      });
      if (!matched) {
        allTokensFuzzy = false;
        break;
      }
    }
    if (allTokensFuzzy) return 42;
  }

  return 0;
}

/**
 * Intelligent student search for Quick contribution Collection and StudentPicker.
 * Filters active students in the selected class/session and ranks matches across
 * name, registration number, and father's name with spacing and spelling tolerance.
 */
export async function searchStudentOptions(
  db,
  {
    search = '',
    fatherName = '',
    classId = null,
    sessionId = null,
    activeSessionOnly = false,
    transportOnly = false,
    limit = 30,
  } = {},
) {
  const effectiveSessionId =
    sessionId || (activeSessionOnly ? ((await currentSession(db))?.id ?? null) : null);
  const cappedLimit = Math.min(60, Math.max(1, Number(limit) || 30));

  const where = ["s.status = 'active'"];
  const params = [];
  const placeholder = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  let sessionJoin = '';
  let displayClassId = 's.class_id';
  let sessionSelect = 'NULL AS session_id, NULL AS session_name';

  if (effectiveSessionId) {
    // Keep active students searchable even before they have an enrollment row
    // for this session. Prefer the session class when one exists, then fall
    // back to the student's saved class for initial/new-session setup.
    sessionJoin = `LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.session_id = ${placeholder(
      Number(effectiveSessionId),
    )} AND e.status = 'enrolled' LEFT JOIN academic_sessions sess ON sess.id = ${placeholder(
      Number(effectiveSessionId),
    )}`;
    displayClassId = 'COALESCE(e.class_id, s.class_id)';
    sessionSelect = 'sess.id AS session_id, sess.name AS session_name';
  } else {
    sessionJoin =
      "LEFT JOIN academic_sessions sess ON sess.is_current = 1";
    sessionSelect = 'sess.id AS session_id, sess.name AS session_name';
  }

  if (classId) {
    where.push(`${displayClassId} = ${placeholder(Number(classId))}`);
  }
  if (transportOnly) {
    // A positive institution default transport contribution applies to every student, so
    // the "transport students only" filter would otherwise hide everyone.
    const defaultTransport = Number(await getSetting(db, 'default_transport_contribution_paisa', '0')) || 0;
    if (defaultTransport <= 0) where.push('s.transport_enabled = 1');
  }

  const candidates = await db.all(
    `SELECT s.id, s.registration_no, s.name, s.father_name, s.status,
            s.transport_enabled, s.transport_contribution_paisa,
            ${displayClassId} AS class_id, c.name AS class_name,
            ${sessionSelect}
     FROM students s
     ${sessionJoin}
     LEFT JOIN classes c ON c.id = ${displayClassId}
     WHERE ${where.join(' AND ')}
     ORDER BY LOWER(s.name)`,
    params,
  );

  const qSearch = String(search || '').trim();
  const qFather = String(fatherName || '').trim();

  if (!qSearch && !qFather) {
    return candidates.slice(0, cappedLimit);
  }

  const scored = [];
  for (const row of candidates) {
    if (qFather && scoreField(row.father_name, qFather) <= 0) {
      continue;
    }
    if (!qSearch) {
      scored.push({ row, score: scoreField(row.father_name, qFather) });
      continue;
    }
    const nameScore = scoreField(row.name, qSearch);
    const regScore = scoreField(row.registration_no, qSearch);
    const fatherScore = scoreField(row.father_name, qSearch);
    const combinedScore = scoreField(`${row.name} ${row.father_name}`, qSearch);

    const best = Math.max(
      regScore > 0 ? regScore + 6 : 0,
      nameScore > 0 ? nameScore + 4 : 0,
      fatherScore,
      combinedScore > 0 ? combinedScore - 4 : 0,
    );
    if (best > 0) {
      scored.push({ row, score: best });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.row.name.localeCompare(b.row.name, undefined, { sensitivity: 'base' }),
  );
  return scored.slice(0, cappedLimit).map((item) => item.row);
}
