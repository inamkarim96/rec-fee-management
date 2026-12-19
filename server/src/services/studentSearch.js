import { currentSession } from './sessions.js';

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

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

const trigramSupportCache = new WeakMap();

async function databaseHasTrigram(db) {
  let pending = trigramSupportCache.get(db);
  if (!pending) {
    pending = db
      .get("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS ok")
      .then((row) => Boolean(row?.ok))
      .catch(() => false);
    trigramSupportCache.set(db, pending);
  }
  return pending;
}

/**
 * Fast student search for Quick Contribution Collection and StudentPicker.
 * Narrow candidates in PostgreSQL first (using trigram indexes when available),
 * then apply spelling/phonetic ranking in JavaScript to a small result set.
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
    includeInactive = false,
    limit = 30,
  } = {},
) {
  const effectiveSessionId =
    sessionId || (activeSessionOnly ? ((await currentSession(db))?.id ?? null) : null);
  const cappedLimit = Math.min(60, Math.max(1, Number(limit) || 30));

  const where = [includeInactive ? '1 = 1' : "s.status = 'active'"];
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
    sessionJoin = 'LEFT JOIN academic_sessions sess ON sess.is_current = 1';
    sessionSelect = 'sess.id AS session_id, sess.name AS session_name';
  }

  if (classId) {
    where.push(`${displayClassId} = ${placeholder(Number(classId))}`);
  }
  if (transportOnly) {
    where.push('s.transport_enabled = 1');
  }

  const qSearch = String(search || '').trim();
  const qFather = String(fatherName || '').trim();
  const hasQuery = Boolean(qSearch || qFather);
  const useTrigram =
    (qSearch.length >= 3 || qFather.length >= 3) && (await databaseHasTrigram(db));
  const candidateLimit = hasQuery
    ? Math.min(500, Math.max(160, cappedLimit * 8))
    : cappedLimit;

  const buildQuery = (applyTextFilter) => {
    const queryParams = [...params];
    const filters = [...where];

    if (applyTextFilter && qSearch) {
      const likeParam = `$${queryParams.push(`%${escapeLike(qSearch)}%`)}`;
      const ors = [
        `s.name ILIKE ${likeParam}`,
        `s.registration_no ILIKE ${likeParam}`,
        `s.father_name ILIKE ${likeParam}`,
      ];
      const tokens = qSearch.split(/\s+/).filter((token) => token.length >= 2);
      for (const token of tokens) {
        if (token.toLowerCase() === qSearch.toLowerCase()) continue;
        const tokenParam = `$${queryParams.push(`%${escapeLike(token)}%`)}`;
        ors.push(
          `s.name ILIKE ${tokenParam}`,
          `s.registration_no ILIKE ${tokenParam}`,
          `s.father_name ILIKE ${tokenParam}`,
        );
      }
      if (useTrigram && qSearch.length >= 3) {
        const rawParam = `$${queryParams.push(qSearch)}`;
        ors.push(
          `s.name % ${rawParam}`,
          `s.registration_no % ${rawParam}`,
          `s.father_name % ${rawParam}`,
        );
      }
      filters.push(`(${ors.join(' OR ')})`);
    }

    if (applyTextFilter && qFather) {
      const fatherLike = `$${queryParams.push(`%${escapeLike(qFather)}%`)}`;
      const ors = [`s.father_name ILIKE ${fatherLike}`];
      if (useTrigram && qFather.length >= 3) {
        const rawParam = `$${queryParams.push(qFather)}`;
        ors.push(`s.father_name % ${rawParam}`);
      }
      filters.push(`(${ors.join(' OR ')})`);
    }

    return { queryParams, filters };
  };

  const fetchCandidates = async (applyTextFilter) => {
    const { queryParams, filters } = buildQuery(applyTextFilter);
    return db.all(
      `SELECT s.id, s.registration_no, s.name, s.father_name, s.status,
              s.transport_enabled, s.transport_fee_paisa, s.van_id,
              tv.code AS van_code, tv.name AS van_name,
              ${displayClassId} AS class_id, c.name AS class_name,
              ${sessionSelect}
       FROM students s
       ${sessionJoin}
       LEFT JOIN classes c ON c.id = ${displayClassId}
       LEFT JOIN transport_vans tv ON tv.id = s.van_id
       WHERE ${filters.join(' AND ')}
       ORDER BY LOWER(s.name)
       LIMIT ${candidateLimit}`,
      queryParams,
    );
  };

  if (!hasQuery) {
    return fetchCandidates(false);
  }

  let candidates = await fetchCandidates(true);
  // If the indexed prefilter finds nothing, fall back to the fuzzy scorer over
  // the scoped candidate pool. This keeps typo tolerance reliable even when
  // pg_trgm is unavailable.
  if (!candidates.length) {
    candidates = await fetchCandidates(false);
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
