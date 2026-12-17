import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 2, connectionTimeoutMillis: 10000 });
const q = async (label, sql, params=[]) => {
  const t = Date.now();
  try { const r = await pool.query(sql, params); console.log(label, Date.now()-t+'ms', JSON.stringify(r.rows)); }
  catch (e) { console.log(label, 'ERR', e.message); }
};
await q('no_obs', "SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM fee_obligations o WHERE o.student_id=s.id))::int without_obs FROM students s");
await q('fee_structures', "SELECT id, scope, class_id, student_id, category, method, amount_paisa, is_exempt, effective_from, effective_to FROM fee_structures ORDER BY id");
await q('settings', "SELECT key, value FROM system_settings WHERE key IN ('default_tuition_fee_paisa','default_transport_fee_paisa','proration_policy','auto_generate_obligations','tuition_enabled','transport_enabled','other_charges_enabled','discounts_enabled') ORDER BY key");
await q('student_sample', "SELECT id, registration_no, class_id, status, transport_enabled, fee_method, monthly_fee_paisa, class_day_rate_paisa, transport_fee_paisa, van_id, admission_date, obligations_stale, obligations_through FROM students ORDER BY id LIMIT 8");
await q('obligations_rows', "SELECT o.id, o.student_id, o.period, o.class_id, o.amount_due_paisa, o.tuition_paisa, o.transport_paisa, o.session_id, s.transport_enabled, s.status FROM fee_obligations o JOIN students s ON s.id=o.student_id");
await q('admission_range', "SELECT MIN(admission_date) mn, MAX(admission_date) mx, COUNT(*) FILTER (WHERE admission_date IS NULL)::int null_adm FROM students");
await pool.end();
