const nowIso = () => new Date().toISOString();

/**
 * Versioned, idempotent schema migrations.
 * All money is stored as integer paisa (1 PKR = 100 paisa) — never floating point.
 */
const migrations = [
  {
    version: 1,
    sql: `
      CREATE TABLE roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        description TEXT,
        permissions TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role_id INTEGER NOT NULL REFERENCES roles(id),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        user_agent TEXT
      );

      CREATE TABLE classes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        code TEXT,
        description TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        registration_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        father_name TEXT NOT NULL,
        contact TEXT,
        admission_date TEXT NOT NULL,
        class_id INTEGER REFERENCES classes(id),
        fee_method TEXT NOT NULL DEFAULT 'monthly',
        monthly_fee_paisa INTEGER,
        class_day_rate_paisa INTEGER,
        status TEXT NOT NULL DEFAULT 'active',
        status_date TEXT,
        notes TEXT,
        obligations_stale INTEGER NOT NULL DEFAULT 1,
        obligations_through TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE student_class_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        start_date TEXT NOT NULL,
        end_date TEXT,
        reason TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE fee_structures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        class_id INTEGER REFERENCES classes(id),
        student_id INTEGER REFERENCES students(id),
        method TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL,
        effective_from TEXT NOT NULL,
        effective_to TEXT,
        note TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE scheduled_class_dates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL REFERENCES classes(id),
        date TEXT NOT NULL,
        label TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        UNIQUE (class_id, date)
      );

      CREATE TABLE fee_obligations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        period TEXT NOT NULL,
        method TEXT NOT NULL,
        amount_due_paisa INTEGER NOT NULL,
        detail TEXT,
        generated_at TEXT NOT NULL,
        UNIQUE (student_id, period)
      );

      CREATE TABLE payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_no TEXT NOT NULL UNIQUE,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        payment_date TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        method TEXT NOT NULL,
        reference TEXT,
        remarks TEXT,
        status TEXT NOT NULL DEFAULT 'posted',
        idempotency_key TEXT UNIQUE,
        entered_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        reversed_at TEXT,
        replaces_payment_id INTEGER REFERENCES payments(id)
      );

      CREATE TABLE payment_reversals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id),
        reason TEXT NOT NULL,
        reversed_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE payment_corrections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_payment_id INTEGER NOT NULL REFERENCES payments(id),
        replacement_payment_id INTEGER NOT NULL REFERENCES payments(id),
        reason TEXT NOT NULL,
        corrected_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt_no TEXT NOT NULL UNIQUE,
        payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id),
        snapshot TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL
      );

      CREATE TABLE audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        user_name TEXT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        old_values TEXT,
        new_values TEXT,
        reason TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by INTEGER
      );

      CREATE TABLE counters (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL
      );

      CREATE INDEX idx_students_class ON students(class_id, status);
      CREATE INDEX idx_students_name ON students(name);
      CREATE INDEX idx_students_father ON students(father_name);
      CREATE INDEX idx_history_student ON student_class_history(student_id, start_date);
      CREATE INDEX idx_history_class ON student_class_history(class_id, start_date);
      CREATE INDEX idx_obligations_student ON fee_obligations(student_id, period);
      CREATE INDEX idx_obligations_period ON fee_obligations(period, class_id);
      CREATE INDEX idx_payments_student ON payments(student_id, payment_date);
      CREATE INDEX idx_payments_date ON payments(payment_date, status);
      CREATE INDEX idx_payments_class_date ON payments(class_id, payment_date);
      CREATE INDEX idx_payments_created ON payments(created_at);
      CREATE INDEX idx_payments_method ON payments(method);
      CREATE INDEX idx_fee_structures_class ON fee_structures(class_id, effective_from);
      CREATE INDEX idx_fee_structures_student ON fee_structures(student_id, effective_from);
      CREATE INDEX idx_scheduled_class ON scheduled_class_dates(class_id, date);
      CREATE INDEX idx_audit_created ON audit_logs(created_at);
      CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);
      CREATE INDEX idx_receipts_no ON receipts(receipt_no);
    `,
  },
  {
    version: 2,
    sql: `
      /* ======================================================================
       * Academic sessions, student enrollments, promotions and fee components
       * ====================================================================== */

      CREATE TABLE academic_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'planned',
        is_current INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT,
        closed_by INTEGER REFERENCES users(id)
      );
      CREATE UNIQUE INDEX idx_sessions_current ON academic_sessions(is_current) WHERE is_current = 1;
      CREATE INDEX idx_sessions_dates ON academic_sessions(start_date, end_date);

      ALTER TABLE classes ADD COLUMN next_class_id INTEGER REFERENCES classes(id);
      ALTER TABLE classes ADD COLUMN is_final INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE students ADD COLUMN transport_fee_paisa INTEGER;
      ALTER TABLE students ADD COLUMN transport_enabled INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE fee_structures ADD COLUMN category TEXT NOT NULL DEFAULT 'tuition';
      ALTER TABLE fee_structures ADD COLUMN discount_paisa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE fee_structures ADD COLUMN is_exempt INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX idx_fee_structures_category
        ON fee_structures(category, scope, class_id, student_id, effective_from);

      ALTER TABLE fee_obligations ADD COLUMN session_id INTEGER REFERENCES academic_sessions(id);
      ALTER TABLE fee_obligations ADD COLUMN tuition_paisa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE fee_obligations ADD COLUMN transport_paisa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE fee_obligations ADD COLUMN other_paisa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE fee_obligations ADD COLUMN discount_paisa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE fee_obligations ADD COLUMN proration TEXT;
      CREATE INDEX idx_obligations_session ON fee_obligations(session_id, period);

      ALTER TABLE payments ADD COLUMN session_id INTEGER REFERENCES academic_sessions(id);
      CREATE INDEX idx_payments_session ON payments(session_id, payment_date);

      CREATE TABLE student_enrollments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL REFERENCES students(id),
        session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        status TEXT NOT NULL DEFAULT 'enrolled',
        enrolled_on TEXT NOT NULL,
        completed_on TEXT,
        outcome TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (student_id, session_id)
      );
      CREATE INDEX idx_enrollments_session ON student_enrollments(session_id, class_id, status);
      CREATE INDEX idx_enrollments_student ON student_enrollments(student_id);

      CREATE TABLE promotion_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
        to_session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
        status TEXT NOT NULL DEFAULT 'applied',
        notes TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        applied_by INTEGER REFERENCES users(id),
        applied_at TEXT,
        reverted_by INTEGER REFERENCES users(id),
        reverted_at TEXT
      );
      CREATE INDEX idx_promotion_batches ON promotion_batches(from_session_id, to_session_id);

      CREATE TABLE promotion_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL REFERENCES promotion_batches(id),
        student_id INTEGER NOT NULL REFERENCES students(id),
        from_session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
        to_session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
        from_class_id INTEGER REFERENCES classes(id),
        to_class_id INTEGER REFERENCES classes(id),
        decision TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'applied',
        reason TEXT,
        created_at TEXT NOT NULL,
        applied_at TEXT,
        applied_by INTEGER REFERENCES users(id),
        reverted_at TEXT,
        UNIQUE (batch_id, student_id)
      );
      CREATE UNIQUE INDEX idx_promotion_unique
        ON promotion_records(student_id, to_session_id) WHERE status = 'applied';
      CREATE INDEX idx_promotion_student ON promotion_records(student_id, from_session_id);

      CREATE TABLE fee_generation_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period TEXT NOT NULL,
        session_id INTEGER REFERENCES academic_sessions(id),
        students_count INTEGER NOT NULL DEFAULT 0,
        obligations_count INTEGER NOT NULL DEFAULT 0,
        total_paisa INTEGER NOT NULL DEFAULT 0,
        generated_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        notes TEXT
      );
      CREATE INDEX idx_generation_period ON fee_generation_runs(period);

      /* ------------------------------------------------------------------
       * Backfill for databases that already contain data.
       * Fresh databases run this against empty tables, so it is a no-op.
       * ------------------------------------------------------------------ */

      INSERT INTO academic_sessions
        (name, start_date, end_date, status, is_current, notes, created_at, updated_at)
      SELECT
        'Session ' || strftime('%Y', 'now'),
        strftime('%Y', 'now') || '-01-01',
        (CAST(strftime('%Y', 'now') AS INTEGER) + 1) || '-12-31',
        'active', 1, 'Created automatically during upgrade', datetime('now'), datetime('now')
      WHERE NOT EXISTS (SELECT 1 FROM academic_sessions);

      UPDATE classes SET is_final = 0;
      UPDATE classes SET next_class_id = (
        SELECT c2.id FROM classes c2
        WHERE (c2.sort_order > classes.sort_order)
           OR (c2.sort_order = classes.sort_order AND c2.id > classes.id)
        ORDER BY c2.sort_order ASC, c2.id ASC
        LIMIT 1
      );
      UPDATE classes SET is_final = 1 WHERE next_class_id IS NULL;

      INSERT OR IGNORE INTO student_enrollments
        (student_id, session_id, class_id, status, enrolled_on, created_at, updated_at)
      SELECT
        s.id,
        (SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1),
        s.class_id,
        CASE WHEN s.status = 'active' THEN 'enrolled' ELSE 'completed' END,
        s.admission_date,
        datetime('now'),
        datetime('now')
      FROM students s
      WHERE s.class_id IS NOT NULL
        AND (SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1) IS NOT NULL;

      UPDATE fee_obligations SET
        session_id = COALESCE(
          (SELECT s.id FROM academic_sessions s
           WHERE s.start_date <= fee_obligations.period || '-01'
             AND s.end_date >= fee_obligations.period || '-01'
           ORDER BY s.start_date DESC LIMIT 1),
          (SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1)
        ),
        tuition_paisa = CASE WHEN tuition_paisa = 0 THEN amount_due_paisa ELSE tuition_paisa END
      WHERE session_id IS NULL OR tuition_paisa = 0;

      UPDATE payments SET
        session_id = COALESCE(
          (SELECT s.id FROM academic_sessions s
           WHERE s.start_date <= payments.payment_date
             AND s.end_date >= payments.payment_date
           ORDER BY s.start_date DESC LIMIT 1),
          (SELECT id FROM academic_sessions WHERE is_current = 1 LIMIT 1)
        )
      WHERE session_id IS NULL;

      UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'sessions.view')
      WHERE name IN ('accountant', 'viewer', 'admin')
        AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'sessions.view');
      UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'sessions.manage')
      WHERE name = 'admin'
        AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'sessions.manage');
      UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'promotions.manage')
      WHERE name = 'admin'
        AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'promotions.manage');
      UPDATE roles SET permissions = json_insert(permissions, '$[#]', 'fees.generate')
      WHERE name IN ('accountant', 'admin')
        AND NOT EXISTS (SELECT 1 FROM json_each(roles.permissions) WHERE value = 'fees.generate');
    `,
  },
  {
    version: 3,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_students_name_nocase
        ON students(name COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_students_father_nocase
        ON students(father_name COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_students_reg_nocase
        ON students(registration_no COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS idx_payments_entered_by
        ON payments(entered_by, payment_date);
      CREATE INDEX IF NOT EXISTS idx_payments_class_status_date
        ON payments(class_id, status, payment_date);
    `,
  },
];

export function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version),
  );
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    const run = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        nowIso(),
      );
    });
    run();
  }
}
