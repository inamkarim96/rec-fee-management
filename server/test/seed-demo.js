import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db.js';
import {
  classAtDate,
  ensureAllObligations,
  markAllObligationsStale,
} from '../src/services/contributions.js';
import { correctPayment, createPayment, reversePayment } from '../src/services/payments.js';
import {
  addMonths,
  currentPeriodPKT,
  monthStart,
  nowIso,
  periodsBetween,
  todayPKT,
} from '../src/util.js';

/**
 * Test-only fixture seeder for server/test/scenarios.test.js (PostgreSQL).
 * Initializes configuration via db/src/seed.js --reset, then populates deterministic
 * demo students, enrollments, contribution overrides, class days and payments.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const dbRoot = path.resolve(serverRoot, '..', 'db');
const reset = process.argv.includes('--reset');

execFileSync(
  process.execPath,
  [path.join(dbRoot, 'src', 'seed.js'), ...(reset ? ['--reset'] : [])],
  {
    cwd: dbRoot,
    env: process.env,
    stdio: 'pipe',
  },
);

const db = await openDatabase();

let randomState = 20261208;
function rand() {
  randomState = (randomState * 1664525 + 1013904223) >>> 0;
  return randomState / 2 ** 32;
}
function randInt(min, max) {
  return Math.floor(rand() * (max - min + 1)) + min;
}
function daysInMonth(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const today = todayPKT();
const currentPeriod = currentPeriodPKT();
const ts = nowIso();

const adminRow = await db.get("SELECT id, full_name, username FROM users WHERE username = 'admin'");
const admin = {
  id: adminRow.id,
  fullName: adminRow.full_name,
  username: adminRow.username,
};
const classes = await db.all('SELECT * FROM classes ORDER BY sort_order, id');
const classByName = Object.fromEntries(classes.map((c) => [c.name, c]));
const session = await db.get('SELECT * FROM academic_sessions WHERE is_current = 1');

const monthlycontributions = [2500, 2800, 3100, 3400, 3700, 4000, 4300, 4600, 0, 0];

// Base class contribution structures.
const structureStart = addMonths(currentPeriod, -6);
for (let index = 0; index < classes.length; index += 1) {
  const klass = classes[index];
  const classDay = index >= 8;
  const amount = classDay ? (index === 8 ? 500 : 550) * 100 : monthlycontributions[index] * 100;
  await db.run(
    `INSERT INTO contribution_structures
      (scope, class_id, student_id, category, method, amount_paisa, discount_paisa, is_exempt,
       effective_from, effective_to, note, created_by, created_at, updated_at)
     VALUES ('class', $1, NULL, 'tuition', $2, $3, 0, 0, $4, NULL, $5, $6, $7, $8)`,
    [
      klass.id,
      classDay ? 'class_day' : 'monthly',
      amount,
      structureStart,
      classDay ? 'Per-class-day contribution' : 'Class tuition contribution',
      admin.id,
      ts,
      ts,
    ],
  );
}

// Scheduled class days for class-day classes.
for (const klass of [classByName['Class 9'], classByName['Class 10']]) {
  if (!klass) continue;
  for (let offset = -9; offset <= 0; offset += 1) {
    const period = addMonths(currentPeriod, offset);
    const total = daysInMonth(period);
    for (let day = 1; day <= total; day += 1) {
      const date = `${period}-${String(day).padStart(2, '0')}`;
      if (date > today) continue;
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (weekday === 1 || weekday === 4) {
        await db.run(
          `INSERT INTO scheduled_class_dates (class_id, date, label, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (class_id, date) DO NOTHING`,
          [
            klass.id,
            date,
            weekday === 1 ? 'Monday class' : 'Thursday class',
            admin.id,
            ts,
          ],
        );
      }
    }
  }
}

// Future contribution revision for Class 1 from next month.
await db.run(
  `INSERT INTO contribution_structures
    (scope, class_id, student_id, category, method, amount_paisa, discount_paisa, is_exempt,
     effective_from, effective_to, note, created_by, created_at, updated_at)
   VALUES ('class', $1, NULL, 'tuition', 'monthly', $2, 0, 0, $3, NULL, 'Annual contribution revision', $4, $5, $6)`,
  [classByName['Class 1'].id, 2750 * 100, addMonths(currentPeriod, 1), admin.id, ts, ts],
);

// Demo students, enrollments, payments.
const givenNames = [
  'Ahmed', 'Fatima', 'Muhammad', 'Ayesha', 'Hassan', 'Zainab', 'Ali', 'Maryam',
  'Usman', 'Hira', 'Bilal', 'Sana', 'Hamza', 'Areeba', 'Talha', 'Noor',
  'Saad', 'Iqra', 'Umar', 'Mahnoor', 'Faizan', 'Rabia', 'Shahzaib', 'Laiba',
  'Danish', 'Amna', 'Haris', 'Eman', 'Zubair', 'Sadia', 'Kashif', 'Mehwish',
  'Rizwan', 'Nimra', 'Adnan', 'Komal', 'Junaid', 'Aqsa', 'Waleed', 'Anum',
];
const surnames = [
  'Khan', 'Ahmed', 'Ali', 'Malik', 'Sheikh', 'Raza', 'Hussain', 'Iqbal',
  'Butt', 'Chaudhry', 'Qureshi', 'Farooq', 'Akhtar', 'Siddiqui', 'Abbasi',
  'Dar', 'Mirza', 'Baig', 'Nawaz', 'Shah',
];
const fatherNames = [
  'Abdul Rahman', 'Muhammad Aslam', 'Tariq Mehmood', 'Nadeem Akhtar', 'Shahid Hussain',
  'Imran Khan', 'Zahid Iqbal', 'Rashid Ali', 'Khalid Mahmood', 'Javed Anwar',
  'Sajid Hussain', 'Naveed Ahmed', 'Arif Raza', 'Faisal Shah', 'Waqar Younis',
  'Yasir Ali', 'Sohail Abbas', 'Mansoor Khan', 'Adil Farooq', 'Naeem Butt',
];

const students = [];
let seq = 1;
for (let classIndex = 0; classIndex < classes.length; classIndex += 1) {
  const klass = classes[classIndex];
  for (let n = 0; n < 8; n += 1) {
    const given = givenNames[(classIndex * 8 + n) % givenNames.length];
    const surname = surnames[(classIndex * 5 + n * 3) % surnames.length];
    const father = fatherNames[(classIndex * 3 + n * 7) % fatherNames.length];
    const admissionYear = classIndex >= 8 ? 2023 + (n % 2) : 2024 + (n % 2);
    const admissionMonth = String(randInt(1, 12)).padStart(2, '0');
    const admissionDay = String(randInt(1, 27)).padStart(2, '0');
    let admissionDate = `${admissionYear}-${admissionMonth}-${admissionDay}`;
    if (admissionDate > today) admissionDate = `${admissionYear}-01-15`;
    const reg = `REC-${admissionYear}-${String(seq).padStart(4, '0')}`;
    const usesTransport = n % 5 === 0;
    const transportcontribution = usesTransport ? 1500 * 100 : null;
    const result = await db.run(
      `INSERT INTO students
        (registration_no, name, father_name, contact, admission_date, class_id, contribution_method,
         monthly_contribution_paisa, class_day_rate_paisa, transport_contribution_paisa, transport_enabled,
         status, status_date, notes, obligations_stale, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'active', NULL, $12, 1, $13, $14)
       RETURNING id`,
      [
        reg,
        `${given} ${surname}`,
        father,
        `03${randInt(10, 49)}-${randInt(1000000, 9999999)}`,
        admissionDate,
        klass.id,
        classIndex >= 8 ? 'class_day' : 'monthly',
        null,
        null,
        transportcontribution,
        usesTransport ? 1 : 0,
        n === 0 ? 'Sibling discount inquiry' : null,
        ts,
        ts,
      ],
    );
    const id = Number(result.lastInsertRowid);
    await db.run(
      `INSERT INTO student_class_history
        (student_id, class_id, start_date, end_date, reason, created_by, created_at)
       VALUES ($1, $2, $3, NULL, 'Initial admission', $4, $5)`,
      [id, klass.id, admissionDate, admin.id, ts],
    );
    students.push({
      id,
      registration_no: reg,
      name: `${given} ${surname}`,
      father_name: father,
      admission_date: admissionDate,
      class_id: klass.id,
      classIndex,
    });
    seq += 1;
  }
}

async function transferStudent(student, newClassId, date, reason) {
  const open = await db.get(
    `SELECT * FROM student_class_history WHERE student_id = $1 AND end_date IS NULL
     ORDER BY start_date DESC LIMIT 1`,
    [student.id],
  );
  if (open) {
    await db.run('UPDATE student_class_history SET end_date = $1 WHERE id = $2', [date, open.id]);
  }
  await db.run(
    `INSERT INTO student_class_history
      (student_id, class_id, start_date, end_date, reason, created_by, created_at)
     VALUES ($1, $2, $3, NULL, $4, $5, $6)`,
    [student.id, newClassId, date, reason, admin.id, ts],
  );
  await db.run('UPDATE students SET class_id = $1, obligations_stale = 1 WHERE id = $2', [
    newClassId,
    student.id,
  ]);
  student.class_id = newClassId;
}

const transferDate1 = monthStart(addMonths(currentPeriod, -3));
await transferStudent(
  students[5],
  classByName['Class 2'].id,
  `${transferDate1.slice(0, 8)}10`,
  'Promoted / transferred to Class 2',
);
const transferDate2 = monthStart(addMonths(currentPeriod, -2));
await transferStudent(
  students[45],
  classByName['Class 7'].id,
  `${transferDate2.slice(0, 8)}05`,
  'Transferred to Class 7 on parent request',
);

const leaveDate = monthStart(addMonths(currentPeriod, -2));
for (const index of [28, 52]) {
  const student = students[index];
  await db.run(
    `UPDATE student_class_history SET end_date = $1
     WHERE student_id = $2 AND end_date IS NULL AND start_date < $3`,
    [leaveDate, student.id, leaveDate],
  );
  await db.run(
    `UPDATE students SET status = 'inactive', status_date = $1, obligations_stale = 1 WHERE id = $2`,
    [leaveDate, student.id],
  );
  student.status = 'inactive';
}

for (const [index, ratio] of [
  [11, 0.75],
  [37, 0.6],
]) {
  const student = students[index];
  const base = monthlycontributions[student.classIndex] * 100;
  if (base <= 0) continue;
  await db.run(
    `INSERT INTO contribution_structures
      (scope, class_id, student_id, category, method, amount_paisa, discount_paisa, is_exempt,
       effective_from, effective_to, note, created_by, created_at, updated_at)
     VALUES ('student', NULL, $1, 'tuition', 'monthly', $2, 0, 0, $3, NULL, $4, $5, $6, $7)`,
    [
      student.id,
      Math.round(base * ratio),
      addMonths(currentPeriod, -4),
      ratio === 0.6 ? 'Merit scholarship — 40% concession' : 'Sibling concession — 25%',
      admin.id,
      ts,
      ts,
    ],
  );
}

for (const student of students) {
  const inactive = student.status === 'inactive';
  await db.run(
    `INSERT INTO student_enrollments
      (student_id, session_id, class_id, status, enrolled_on, completed_on, outcome, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      student.id,
      session.id,
      student.class_id,
      inactive ? 'completed' : 'enrolled',
      student.admission_date < session.start_date ? session.start_date : student.admission_date,
      inactive ? leaveDate : null,
      inactive ? 'withdrawn' : null,
      ts,
      ts,
    ],
  );
}

await ensureAllObligations(db);

const methodCycle = ['cash', 'bank', 'online', 'cash', 'bank'];
let paymentCount = 0;
const months = periodsBetween(addMonths(currentPeriod, -5), currentPeriod);

for (const period of months) {
  const isCurrent = period === currentPeriod;
  const totalDays = daysInMonth(period);
  const maxDay = isCurrent ? Number(today.slice(8, 10)) : totalDays;
  for (const student of students) {
    if (student.status === 'inactive' && period >= leaveDate.slice(0, 7)) continue;
    const obligation = await db.get(
      'SELECT * FROM contribution_obligations WHERE student_id = $1 AND period = $2',
      [student.id, period],
    );
    if (!obligation) continue;
    if (isCurrent && rand() < 0.45) continue;
    if (!isCurrent && rand() < 0.12) continue;
    const expected = obligation.amount_due_paisa;
    if (expected <= 0) continue;
    const scenario = rand();
    let installments;
    if (scenario < 0.18 && maxDay > 8) {
      const half = Math.max(100, Math.round((expected * 0.5) / 100) * 100);
      installments = [half, Math.max(100, expected - half)];
    } else if (scenario < 0.33) {
      installments = [
        Math.max(100, Math.round((expected * (0.35 + rand() * 0.35)) / 100) * 100),
      ];
    } else {
      installments = [expected];
    }
    const dates = [];
    if (installments.length === 1) {
      const day = randInt(1, Math.max(1, maxDay));
      dates.push(`${period}-${String(day).padStart(2, '0')}`);
    } else {
      const first = randInt(1, Math.min(12, maxDay));
      const second = randInt(Math.min(13, maxDay), Math.max(13, maxDay));
      dates.push(`${period}-${String(first).padStart(2, '0')}`);
      if (second <= maxDay) dates.push(`${period}-${String(second).padStart(2, '0')}`);
    }
    for (let i = 0; i < installments.length && i < dates.length; i += 1) {
      const date = dates[i];
      const klass = await classAtDate(db, student.id, date);
      if (!klass) continue;
      const amount = installments[i];
      if (amount <= 0) continue;
      try {
        await createPayment(
          db,
          {
            studentId: student.id,
            classId: klass.id,
            paymentDate: date,
            amountPaisa: amount,
            method: methodCycle[(paymentCount + student.id) % methodCycle.length],
            reference:
              methodCycle[(paymentCount + student.id) % methodCycle.length] === 'bank'
                ? `TRX-${randInt(100000, 999999)}`
                : null,
            remarks: null,
            idempotencyKey: `seed-${student.id}-${period}-${i}`,
            confirmDuplicate: true,
          },
          admin,
        );
        paymentCount += 1;
      } catch (err) {
        console.warn('Seed payment skipped:', err.message);
      }
    }
  }
}

const postedPayments = await db.all(
  "SELECT * FROM payments WHERE status = 'posted' ORDER BY id DESC LIMIT 12",
);
if (postedPayments.length > 2) {
  const toReverse = postedPayments[0];
  await reversePayment(
    db,
    toReverse.id,
    'Duplicate entry identified during daily reconciliation — reversed.',
    admin,
  );
  const toCorrect = postedPayments[2];
  await correctPayment(
    db,
    toCorrect.id,
    {
      studentId: toCorrect.student_id,
      classId: toCorrect.class_id,
      paymentDate: toCorrect.payment_date,
      amountPaisa: toCorrect.amount_paisa + 50000,
      method: toCorrect.method,
      reference: toCorrect.reference ? `${toCorrect.reference}-CORR` : 'CORRECTION',
      remarks: 'Corrected against bank deposit slip.',
      idempotencyKey: `seed-correction-${toCorrect.id}`,
      confirmDuplicate: true,
    },
    'Amount entered short; corrected against the bank deposit slip.',
    admin,
  );
}

await markAllObligationsStale(db);
await ensureAllObligations(db);
await db.close();
