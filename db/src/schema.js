const nowIso = () => new Date().toISOString();

/**
 * Versioned, idempotent PostgreSQL schema migrations (compatible with Neon and local Postgres).
 * All money is stored as integer/bigint paisa (1 PKR = 100 paisa) — never floating point.
 */
const migrations = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS roles (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        description TEXT,
        permissions TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT NOT NULL,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role_id INTEGER NOT NULL REFERENCES roles(id),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
        ON users (LOWER(username));

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        user_agent TEXT
      );

      CREATE TABLE IF NOT EXISTS classes (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT,
        description TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        next_class_id INTEGER REFERENCES classes(id),
        is_final INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_name_lower
        ON classes (LOWER(name));

      CREATE TABLE IF NOT EXISTS academic_sessions (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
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
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_name_lower
        ON academic_sessions (LOWER(name));
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_current
        ON academic_sessions(is_current) WHERE is_current = 1;
      CREATE INDEX IF NOT EXISTS idx_sessions_dates
        ON academic_sessions(start_date, end_date);

      CREATE TABLE IF NOT EXISTS students (
        id SERIAL PRIMARY KEY,
        registration_no TEXT NOT NULL,
        name TEXT NOT NULL,
        father_name TEXT NOT NULL,
        contact TEXT,
        admission_date TEXT NOT NULL,
        class_id INTEGER REFERENCES classes(id),
        fee_method TEXT NOT NULL DEFAULT 'monthly',
        monthly_fee_paisa INTEGER,
        class_day_rate_paisa INTEGER,
        transport_fee_paisa INTEGER,
        transport_enabled INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        status_date TEXT,
        notes TEXT,
        obligations_stale INTEGER NOT NULL DEFAULT 1,
        obligations_through TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_students_reg_lower
        ON students (LOWER(registration_no));
      CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id, status);
      CREATE INDEX IF NOT EXISTS idx_students_name ON students(name);
      CREATE INDEX IF NOT EXISTS idx_students_father ON students(father_name);
      CREATE INDEX IF NOT EXISTS idx_students_name_lower ON students(LOWER(name));
      CREATE INDEX IF NOT EXISTS idx_students_father_lower ON students(LOWER(father_name));

      CREATE TABLE IF NOT EXISTS student_class_history (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        start_date TEXT NOT NULL,
        end_date TEXT,
        reason TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_history_student ON student_class_history(student_id, start_date);
      CREATE INDEX IF NOT EXISTS idx_history_class ON student_class_history(class_id, start_date);

      CREATE TABLE IF NOT EXISTS fee_structures (
        id SERIAL PRIMARY KEY,
        scope TEXT NOT NULL,
        class_id INTEGER REFERENCES classes(id),
        student_id INTEGER REFERENCES students(id),
        category TEXT NOT NULL DEFAULT 'tuition',
        method TEXT NOT NULL,
        amount_paisa INTEGER NOT NULL,
        discount_paisa INTEGER NOT NULL DEFAULT 0,
        is_exempt INTEGER NOT NULL DEFAULT 0,
        effective_from TEXT NOT NULL,
        effective_to TEXT,
        note TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fee_structures_class ON fee_structures(class_id, effective_from);
      CREATE INDEX IF NOT EXISTS idx_fee_structures_student ON fee_structures(student_id, effective_from);
      CREATE INDEX IF NOT EXISTS idx_fee_structures_category
        ON fee_structures(category, scope, class_id, student_id, effective_from);

      CREATE TABLE IF NOT EXISTS scheduled_class_dates (
        id SERIAL PRIMARY KEY,
        class_id INTEGER NOT NULL REFERENCES classes(id),
        date TEXT NOT NULL,
        label TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        UNIQUE (class_id, date)
      );
      CREATE INDEX IF NOT EXISTS idx_scheduled_class ON scheduled_class_dates(class_id, date);

      CREATE TABLE IF NOT EXISTS fee_obligations (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        session_id INTEGER REFERENCES academic_sessions(id),
        period TEXT NOT NULL,
        method TEXT NOT NULL,
        amount_due_paisa INTEGER NOT NULL,
        tuition_paisa INTEGER NOT NULL DEFAULT 0,
        transport_paisa INTEGER NOT NULL DEFAULT 0,
        other_paisa INTEGER NOT NULL DEFAULT 0,
        discount_paisa INTEGER NOT NULL DEFAULT 0,
        proration TEXT,
        detail TEXT,
        generated_at TEXT NOT NULL,
        UNIQUE (student_id, period)
      );
      CREATE INDEX IF NOT EXISTS idx_obligations_student ON fee_obligations(student_id, period);
      CREATE INDEX IF NOT EXISTS idx_obligations_period ON fee_obligations(period, class_id);
      CREATE INDEX IF NOT EXISTS idx_obligations_session ON fee_obligations(session_id, period);

      CREATE TABLE IF NOT EXISTS payments (
        id SERIAL PRIMARY KEY,
        transaction_no TEXT NOT NULL UNIQUE,
        student_id INTEGER NOT NULL REFERENCES students(id),
        class_id INTEGER NOT NULL REFERENCES classes(id),
        session_id INTEGER REFERENCES academic_sessions(id),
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
      CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id, payment_date);
      CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date, status);
      CREATE INDEX IF NOT EXISTS idx_payments_class_date ON payments(class_id, payment_date);
      CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
      CREATE INDEX IF NOT EXISTS idx_payments_method ON payments(method);
      CREATE INDEX IF NOT EXISTS idx_payments_session ON payments(session_id, payment_date);
      CREATE INDEX IF NOT EXISTS idx_payments_entered_by ON payments(entered_by, payment_date);
      CREATE INDEX IF NOT EXISTS idx_payments_class_status_date ON payments(class_id, status, payment_date);

      CREATE TABLE IF NOT EXISTS payment_reversals (
        id SERIAL PRIMARY KEY,
        payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id),
        reason TEXT NOT NULL,
        reversed_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_corrections (
        id SERIAL PRIMARY KEY,
        original_payment_id INTEGER NOT NULL REFERENCES payments(id),
        replacement_payment_id INTEGER NOT NULL REFERENCES payments(id),
        reason TEXT NOT NULL,
        corrected_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS receipts (
        id SERIAL PRIMARY KEY,
        receipt_no TEXT NOT NULL UNIQUE,
        payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id),
        snapshot TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_receipts_no ON receipts(receipt_no);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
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
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by INTEGER
      );

      CREATE TABLE IF NOT EXISTS counters (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS student_enrollments (
        id SERIAL PRIMARY KEY,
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
      CREATE INDEX IF NOT EXISTS idx_enrollments_session ON student_enrollments(session_id, class_id, status);
      CREATE INDEX IF NOT EXISTS idx_enrollments_student ON student_enrollments(student_id);

      CREATE TABLE IF NOT EXISTS promotion_batches (
        id SERIAL PRIMARY KEY,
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
      CREATE INDEX IF NOT EXISTS idx_promotion_batches ON promotion_batches(from_session_id, to_session_id);

      CREATE TABLE IF NOT EXISTS promotion_records (
        id SERIAL PRIMARY KEY,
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
      CREATE UNIQUE INDEX IF NOT EXISTS idx_promotion_unique
        ON promotion_records(student_id, to_session_id) WHERE status = 'applied';
      CREATE INDEX IF NOT EXISTS idx_promotion_student ON promotion_records(student_id, from_session_id);

      CREATE TABLE IF NOT EXISTS fee_generation_runs (
        id SERIAL PRIMARY KEY,
        period TEXT NOT NULL,
        session_id INTEGER REFERENCES academic_sessions(id),
        students_count INTEGER NOT NULL DEFAULT 0,
        obligations_count INTEGER NOT NULL DEFAULT 0,
        total_paisa INTEGER NOT NULL DEFAULT 0,
        generated_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        notes TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_generation_period ON fee_generation_runs(period);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE IF NOT EXISTS transport_vans (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        driver_name TEXT,
        driver_phone TEXT,
        monthly_fee_paisa INTEGER NOT NULL DEFAULT 0,
        capacity INTEGER,
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_transport_vans_code_lower
        ON transport_vans (LOWER(code));
      CREATE INDEX IF NOT EXISTS idx_transport_vans_active
        ON transport_vans (active, sort_order);

      ALTER TABLE students ADD COLUMN IF NOT EXISTS van_id INTEGER REFERENCES transport_vans(id);
      CREATE INDEX IF NOT EXISTS idx_students_van ON students(van_id);

      INSERT INTO transport_vans (code, name, monthly_fee_paisa, active, sort_order, created_at, updated_at)
      SELECT v.code, v.name, 0, 1, v.sort_order, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      FROM (
        VALUES
          ('VAN-01', 'Van 1', 1),
          ('VAN-02', 'Van 2', 2),
          ('VAN-03', 'Van 3', 3),
          ('VAN-04', 'Van 4', 4),
          ('VAN-05', 'Van 5', 5),
          ('VAN-06', 'Van 6', 6)
      ) AS v(code, name, sort_order)
      WHERE NOT EXISTS (SELECT 1 FROM transport_vans);
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'local';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS super_admin_approved INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
        ON users (LOWER(email)) WHERE email IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
        ON users (google_sub) WHERE google_sub IS NOT NULL;
    `,
  },
  {
    version: 4,
    sql: `
      INSERT INTO roles (name, label, description, permissions, created_at)
      SELECT v.name, v.label, v.description, v.permissions,
             to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      FROM (
        VALUES
          (
            'team_lead',
            'Team Lead',
            'Full operational access to students, contributions, payments, sessions, reports and audit history.',
            '["dashboard.view","students.view","students.manage","classes.view","classes.manage","payments.create","payments.correct","payments.reverse","sessions.view","sessions.manage","promotions.manage","fees.view","fees.manage","fees.generate","reports.view","reports.export","receipts.view","audit.view"]'
          ),
          (
            'deputy_team_lead',
            'Deputy Team Lead',
            'Operational access to students, contributions, payments, sessions and reports without reversal or audit access.',
            '["dashboard.view","students.view","students.manage","classes.view","classes.manage","payments.create","payments.correct","sessions.view","sessions.manage","promotions.manage","fees.view","fees.manage","fees.generate","reports.view","reports.export","receipts.view"]'
          ),
          (
            'finance',
            'Finance',
            'Contribution collection, correction, contribution structures, receipts and financial reports.',
            '["dashboard.view","students.view","students.manage","classes.view","payments.create","payments.correct","sessions.view","fees.view","fees.manage","fees.generate","reports.view","reports.export","receipts.view"]'
          ),
          (
            'other',
            'Other',
            'Read-only access to students, contributions, sessions, receipts and reports.',
            '["dashboard.view","students.view","classes.view","fees.view","sessions.view","reports.view","receipts.view"]'
          )
      ) AS v(name, label, description, permissions)
      ON CONFLICT (name) DO NOTHING;
    `,
  },
  {
    version: 5,
    sql: `
      CREATE TABLE IF NOT EXISTS student_registration_counter (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        last_number BIGINT NOT NULL DEFAULT 0
      );
      INSERT INTO student_registration_counter (id, last_number)
      SELECT 1,
        COALESCE(MAX(registration_no::BIGINT) FILTER (WHERE registration_no ~ '^[0-9]{1,18}$'), 0)
      FROM students
      ON CONFLICT (id) DO UPDATE
        SET last_number = GREATEST(
          student_registration_counter.last_number,
          EXCLUDED.last_number
        );
    `,
  },
  {
    version: 6,
    sql: `
      CREATE TABLE IF NOT EXISTS login_lockouts (
        id SERIAL PRIMARY KEY,
        key_type TEXT NOT NULL CHECK (key_type IN ('username', 'email', 'ip')),
        key_value TEXT NOT NULL,
        failed_count INTEGER NOT NULL DEFAULT 0,
        first_failed_at TEXT,
        last_failed_at TEXT,
        locked_until TEXT,
        locked_at TEXT,
        lock_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE (key_type, key_value)
      );
      CREATE INDEX IF NOT EXISTS idx_login_lockouts_locked_until
        ON login_lockouts(locked_until);
      UPDATE student_registration_counter
      SET last_number = GREATEST(
        last_number,
        COALESCE((
          SELECT MAX(split_part(registration_no, '-', 3)::BIGINT)
          FROM students
          WHERE registration_no ~* '^REC-[0-9]{4}-[0-9]{1,18}$'
        ), 0)
      )
      WHERE id = 1;
    `,
  },
  {
    version: 7,
    sql: `
      CREATE TABLE IF NOT EXISTS student_transport_history (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        effective_period TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        van_id INTEGER REFERENCES transport_vans(id),
        fee_paisa INTEGER,
        reason TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        UNIQUE (student_id, effective_period)
      );
    `,
  },
  {
    version: 8,
    sql: `
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
          BEGIN
            EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_trgm';
          EXCEPTION WHEN OTHERS THEN
            NULL;
          END;
        END IF;
      END;
      $$;
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_students_name_trgm ON students USING gin (name gin_trgm_ops)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_students_reg_trgm ON students USING gin (registration_no gin_trgm_ops)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_students_father_trgm ON students USING gin (father_name gin_trgm_ops)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_classes_name_trgm ON classes USING gin (name gin_trgm_ops)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_payments_txn_trgm ON payments USING gin (transaction_no gin_trgm_ops)';
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_receipts_no_trgm ON receipts USING gin (receipt_no gin_trgm_ops)';
        END IF;
      END;
      $$;
    `,
  },
  {
    version: 9,
    sql: `
      CREATE INDEX IF NOT EXISTS idx_obligations_transport_positive
        ON fee_obligations(student_id) WHERE transport_paisa > 0;
      CREATE INDEX IF NOT EXISTS idx_payments_student_posted
        ON payments(student_id) WHERE status = 'posted';
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_students_contact_trgm ON students USING gin (contact gin_trgm_ops)';
        END IF;
      END;
      $$;
    `,
  },
  {
    version: 10,
    sql: `
      CREATE TABLE IF NOT EXISTS default_transport_rates (
        id SERIAL PRIMARY KEY,
        effective_from TEXT NOT NULL UNIQUE,
        amount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (amount_paisa >= 0),
        note TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_default_transport_rates_effective
        ON default_transport_rates(effective_from DESC);

      INSERT INTO default_transport_rates
        (effective_from, amount_paisa, note, created_at, updated_at)
      SELECT
        COALESCE(
          NULLIF(MAX(CASE WHEN key = 'default_transport_effective_from' THEN value END), ''),
          to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Karachi', 'YYYY-MM')
        ),
        MAX(
          CASE
            WHEN key = 'default_transport_fee_paisa' AND value ~ '^[0-9]+$'
              THEN value::integer
            ELSE 0
          END
        ),
        'Migrated from institution defaults',
        to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      FROM system_settings
      WHERE key IN ('default_transport_fee_paisa', 'default_transport_effective_from')
      HAVING MAX(
        CASE
          WHEN key = 'default_transport_fee_paisa' AND value ~ '^[1-9][0-9]*$'
            THEN value::integer
          ELSE 0
        END
      ) > 0
      ON CONFLICT (effective_from) DO NOTHING;
    `,
  },
  {
    version: 11,
    sql: `
      ALTER TABLE default_transport_rates
        ADD COLUMN IF NOT EXISTS applies_mode TEXT NOT NULL DEFAULT 'from';
    `,
  },
  {
    version: 12,
    sql: `
      ALTER TABLE default_transport_rates
        DROP CONSTRAINT IF EXISTS default_transport_rates_effective_from_key;
      DROP INDEX IF EXISTS default_transport_rates_effective_from_key;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_default_transport_rates_month_mode
        ON default_transport_rates(effective_from, applies_mode);
    `,
  },
];

export async function migrate(db) {
  await db.transaction(async (tx) => {
    // Advisory lock prevents concurrent serverless cold starts from colliding on migrations.
    await tx.exec('SELECT pg_advisory_xact_lock(948271)');
    await tx.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const rows = await tx.all('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.version));
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      await tx.exec(migration.sql);
      await tx.run(
        'INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING',
        [migration.version, nowIso()],
      );
    }
  });
}
