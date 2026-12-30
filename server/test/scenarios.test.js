/**
 * REC Fee Management — backend scenario test suite
 * ----------------------------------------------------------------------------
 * These 33 scenarios exercise the real Express application against a freshly
 * seeded PostgreSQL database. No mocks: every assertion goes through HTTP, the
 * financial services and the append-only audit trail.
 *
 * Run with:  npm test        (from the repository root)
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';

const serverRoot = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-fee-pg-test-'));
process.env.NODE_ENV = 'test';

let pgDataDir = null;
let pgBinDir = null;
let app;
let server;
let base;
let util;
let state = {};

function findPgBin() {
  const candidates = [
    'C:\\Program Files\\PostgreSQL\\18\\bin',
    'C:\\Program Files\\PostgreSQL\\17\\bin',
    'C:\\Program Files\\PostgreSQL\\16\\bin',
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'pg_ctl.exe'))) return dir;
  }
  return '';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function makeClient(cookie) {
  return {
    cookie,
    async request(method, apiPath, body, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${base}${apiPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      return { status: response.status, json: parseJson(text), text, headers: response.headers };
    },
    get(apiPath, options) {
      return this.request('GET', apiPath, undefined, options);
    },
    post(apiPath, body, options) {
      return this.request('POST', apiPath, body ?? {}, options);
    },
    put(apiPath, body) {
      return this.request('PUT', apiPath, body ?? {});
    },
    del(apiPath, body) {
      return this.request('DELETE', apiPath, body ?? {});
    },
  };
}

async function loginAs(username, password) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const setCookies = response.headers.getSetCookie();
  const text = await response.text();
  return {
    status: response.status,
    json: parseJson(text),
    setCookie: setCookies[0] ?? '',
    cookie: setCookies[0]?.split(';')[0] ?? '',
  };
}

async function fetchRaw(apiPath, cookie = state.admin?.cookie) {
  const response = await fetch(`${base}${apiPath}`, {
    headers: cookie ? { cookie } : {},
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, buffer };
}

async function postRaw(apiPath, buffer, contentType, cookie = state.admin?.cookie) {
  const response = await fetch(`${base}${apiPath}`, {
    method: 'POST',
    headers: { 'content-type': contentType, ...(cookie ? { cookie } : {}) },
    body: buffer,
  });
  const text = await response.text();
  return { status: response.status, json: parseJson(text), text };
}

function assertError(result, status, code) {
  assert.equal(result.status, status, `expected HTTP ${status}, got ${result.status}: ${result.text}`);
  assert.equal(result.json?.error?.code, code);
}

function sum(rows, key) {
  return rows.reduce((total, row) => total + (row[key] ?? 0), 0);
}

test('dashboard session payment positions return session totals and statuses', async () => {
  const result = await state.admin.get(`/dashboard/sessions/${state.sessionId}/payment-positions`);
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.session.id, state.sessionId);
  assert.ok(result.json.students.length > 0);
  assert.equal(new Set(result.json.students.map((s) => s.studentId)).size, result.json.students.length);
  for (const student of result.json.students) {
    assert.equal(student.outstandingPaisa, Math.max(0, student.expectedPaisa - student.paidPaisa));
    assert.equal(student.overpaidPaisa, Math.max(0, student.paidPaisa - student.expectedPaisa));
    if (student.expectedPaisa > 0) assert.equal(student.ratio, student.paidPaisa / student.expectedPaisa);
    else assert.equal(student.ratio, null);
  }
  assertError(await state.admin.get('/dashboard/sessions/0/payment-positions'), 422, 'INVALID_SESSION');
});

test('academic session breakdown reconciles and fee switches reach bootstrap', async () => {
  const report = await state.admin.get(`/sessions/${state.sessionId}/report`);
  assert.equal(report.status, 200, report.text);
  assert.equal(sum(report.json.months, 'expectedPaisa'), report.json.money.expectedPaisa);
  assert.equal(sum(report.json.classes, 'expectedPaisa'), report.json.money.expectedPaisa);
  assert.equal(sum(report.json.months, 'transportPaisa'), report.json.money.transportPaisa);
  const original = report.json.feeFlags;
  try {
    const changed = await state.admin.put('/settings', { tuition_fee_enabled: false, other_fee_enabled: false });
    assert.equal(changed.status, 200, changed.text);
    const bootstrap = await state.admin.get('/meta/bootstrap');
    assert.equal(bootstrap.json.tuitionFeeEnabled, false);
    assert.equal(bootstrap.json.otherFeeEnabled, false);
    const updated = await state.admin.get(`/sessions/${state.sessionId}/report`);
    assert.equal(updated.json.feeFlags.tuitionFeeEnabled, false);
    assert.equal(updated.json.feeFlags.otherFeeEnabled, false);
    const structures = await state.admin.get('/fees/structures');
    assert.equal(structures.status, 200, structures.text);
    assert.equal(
      structures.json.rows.some((row) => row.category === 'tuition' || row.category === 'other'),
      false,
    );
    assertError(
      await state.admin.post('/fees/structures', {
        scope: 'class',
        classId: state.class1.id,
        category: 'tuition',
        method: 'monthly',
        amount: '1000',
        effectiveFrom: state.period,
      }),
      422,
      'FEE_CATEGORY_DISABLED',
    );
    const classDays = await state.admin.get(`/fees/class-days?month=${state.period}`);
    assert.equal(classDays.status, 200, classDays.text);
    assert.equal(classDays.json.rows.length, 0);
    const csv = await fetchRaw(`/sessions/${state.sessionId}/report/export?format=csv`);
    assert.equal(csv.status, 200);
    const csvText = csv.buffer.toString('utf8');
    assert.equal(csvText.includes('Tuition'), false);
    assert.equal(csvText.includes('Other'), false);
  } finally {
    await state.admin.put('/settings', {
      tuition_fee_enabled: original.tuitionFeeEnabled,
      other_fee_enabled: original.otherFeeEnabled,
    });
  }
});

test('monthly overpayment is included in gross collection in its payment month', async () => {
  const created = await state.admin.post('/students', {
    registrationNo: `OVERPAID-${Date.now()}`,
    name: 'Monthly Payment Student',
    fatherName: 'Test Father',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    transportEnabled: true,
    transportFee: '1200.00',
  });
  assert.equal(created.status, 201, created.text);
  const studentId = created.json.student.id;
  const dashboardUrl = `/dashboard/overview?date=${state.today}&month=${state.period}`;
  const monthlyUrl = `/reports/monthly?month=${state.period}`;
  const dailyUrl = `/reports/daily?date=${state.today}`;
  const before = await Promise.all([dashboardUrl, monthlyUrl, dailyUrl].map((url) => state.admin.get(url)));
  for (const response of before) assert.equal(response.status, 200, response.text);

  const payment = await state.admin.post('/payments', {
    studentId,
    classId: state.class1.id,
    paymentDate: state.today,
    amount: '29000.50',
    idempotencyKey: 'monthly-gross-overpayment',
  });
  assert.equal(payment.status, 201, payment.text);
  const after = await Promise.all([dashboardUrl, monthlyUrl, dailyUrl].map((url) => state.admin.get(url)));
  for (const response of after) assert.equal(response.status, 200, response.text);
  assert.equal(after[0].json.kpis.monthCollectionPaisa - before[0].json.kpis.monthCollectionPaisa, 2900050);
  assert.equal(after[1].json.summary.totalCollectionPaisa - before[1].json.summary.totalCollectionPaisa, 2900050);
  assert.equal(after[2].json.summary.totalCollectionPaisa - before[2].json.summary.totalCollectionPaisa, 2900050);
  const row = after[1].json.rows.find((item) => item.studentId === studentId);
  assert.ok(row);
  assert.equal(row.monthPaidPaisa, 2900050);
  assert.ok(row.monthPaidPaisa > row.monthExpectedPaisa);
  assert.equal(row.monthOverpaidPaisa, row.monthPaidPaisa - row.monthExpectedPaisa);
  assert.equal(row.status, 'OVERPAID');
  const { buildReportDocument } = await import('../src/export/document.js');
  const { renderReportExcel } = await import('../src/export/excel.js');
  const { renderReportPdf } = await import('../src/export/pdf.js');
  const model = buildReportDocument(after[1].json, { orgName: 'Test', generatedBy: 'Test' });
  const details = model.tables.find((table) => table.title === 'Student Payment Details');
  assert.ok(details.columns.some((column) => column.key === 'monthOverpaidPaisa'));
  assert.equal(details.rows.find((item) => item.studentId === studentId).monthOverpaidPaisa, row.monthOverpaidPaisa);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await renderReportExcel(model));
  const detailSheet = workbook.getWorksheet('Student Payment Details');
  const daySheet = workbook.getWorksheet('Day-wise Collection');
  const classSheet = workbook.getWorksheet('Class-Wise Monthly Summary');
  assert.ok(detailSheet && daySheet && classSheet);
  const paidColumn = details.columns.findIndex((column) => column.key === 'monthPaidPaisa') + 1;
  assert.match(detailSheet.getCell(5, paidColumn).value.formula, /SUMIF/);
  assert.match(detailSheet.getCell(5 + details.rows.length, paidColumn).value.formula, /SUM/);
  assert.ok(classSheet.getCell(5, 7).value.formula);
  const summarySheet = workbook.getWorksheet('Summary');
  const summaryRow = summarySheet.getColumn(1).values.findIndex((value) => value === 'Monthly Collection (incl. overpaid)');
  assert.ok(summaryRow > 2);
  assert.equal(summarySheet.getCell(summaryRow, 2).value.formula, `SUM(B${summaryRow - 2}:B${summaryRow - 1})`);
  assert.equal(summarySheet.getCell(summaryRow, 2).value.result, after[1].json.summary.totalCollectionPaisa / 100);
  assert.ok((await renderReportPdf(model)).length > 0);

  // In transport-only mode (tuition & other off), a non-transport student does
  // not change expected/outstanding dues and is excluded from the transport dues list.
  await state.admin.put('/settings', { tuition_fee_enabled: false, other_fee_enabled: false });
  try {
    const beforeDisabled = await Promise.all([dashboardUrl, monthlyUrl].map((url) => state.admin.get(url)));
    const nonTransport = await state.admin.post('/students', {
      registrationNo: `NO-TRANSPORT-${Date.now()}`,
      name: 'Non Transport Student',
      fatherName: 'Test Father',
      admissionDate: state.today,
      classId: state.class1.id,
      feeMethod: 'monthly',
      transportEnabled: false,
    });
    assert.equal(nonTransport.status, 201, nonTransport.text);
    const unchanged = await Promise.all([dashboardUrl, monthlyUrl].map((url) => state.admin.get(url)));
    assert.equal(unchanged[0].json.kpis.totalExpectedPaisa, beforeDisabled[0].json.kpis.totalExpectedPaisa);
    assert.equal(unchanged[0].json.kpis.outstandingPaisa, beforeDisabled[0].json.kpis.outstandingPaisa);
    assert.equal(unchanged[1].json.summary.totalExpectedPaisa, beforeDisabled[1].json.summary.totalExpectedPaisa);
    assert.equal(unchanged[1].json.summary.totalOutstandingPaisa, beforeDisabled[1].json.summary.totalOutstandingPaisa);
    assert.ok(!unchanged[1].json.rows.some((item) => item.studentId === nonTransport.json.student.id));
  } finally {
    await state.admin.put('/settings', { tuition_fee_enabled: true, other_fee_enabled: true });
  }
});

test('an earlier month overpayment does not settle the next month', async () => {
  const previous = util.addMonths(state.period, -1);
  const created = await state.admin.post('/students', {
    registrationNo: `MONTH-BOUNDARY-${Date.now()}`,
    name: 'Month Boundary Student',
    fatherName: 'Test Father',
    admissionDate: util.monthStart(previous),
    classId: state.class1.id,
    feeMethod: 'monthly',
    transportEnabled: true,
    transportFee: '1200.00',
  });
  assert.equal(created.status, 201, created.text);
  const studentId = created.json.student.id;
  const payment = await state.admin.post('/payments', {
    studentId,
    classId: state.class1.id,
    paymentDate: util.monthStart(previous),
    amount: '29000.50',
    idempotencyKey: 'previous-month-overpayment',
  });
  assert.equal(payment.status, 201, payment.text);
  const report = await state.admin.get(`/reports/monthly?month=${state.period}`);
  assert.equal(report.status, 200, report.text);
  const row = report.json.rows.find((item) => item.studentId === studentId);
  assert.ok(row && row.monthExpectedPaisa > 0);
  assert.equal(row.monthPaidPaisa, 0);
  assert.equal(row.monthOverpaidPaisa, 0);
  assert.equal(row.monthOutstandingPaisa, row.monthExpectedPaisa);
  assert.equal(row.outstandingPaisa, row.monthExpectedPaisa);
});

test('monthly expected and outstanding exclude inactive or out-of-cohort students while keeping their collection', async () => {
  await state.admin.put('/settings', { tuition_fee_enabled: false, other_fee_enabled: false });
  let studentId = null;
  try {
    const created = await state.admin.post('/students', {
      registrationNo: `INACTIVE-DUES-${Date.now()}`,
      name: 'Inactive Transport Student',
      fatherName: 'Test Father',
      admissionDate: `${state.period}-01`,
      classId: state.class1.id,
      feeMethod: 'monthly',
      transportEnabled: true,
      transportFee: '800.00',
    });
    assert.equal(created.status, 201, created.text);
    studentId = created.json.student.id;
    const monthlyUrl = `/reports/monthly?month=${state.period}`;
    const dashboardUrl = `/dashboard/overview?date=${state.today}&month=${state.period}`;
    const sessionUrl = `/sessions/${state.sessionId}`;
    const sessionReportUrl = `/sessions/${state.sessionId}/report`;
    const sessionListUrl = '/sessions';

    const seeded = await state.admin.get(monthlyUrl);
    assert.equal(seeded.status, 200, seeded.text);
    const activeRow = seeded.json.rows.find((item) => item.studentId === studentId);
    assert.ok(activeRow);
    assert.equal(activeRow.duesEligible, true);
    assert.equal(activeRow.monthExpectedPaisa, 80000); 1

    const payment = await state.admin.post('/payments', {
      studentId,
      classId: state.class1.id,
      paymentDate: state.today,
      amount: '600.00',
      idempotencyKey: 'inactive-dues-payment',
    });
    assert.equal(payment.status, 201, payment.text);

    const before = await Promise.all(
      [dashboardUrl, monthlyUrl, sessionUrl, sessionListUrl, sessionReportUrl].map((url) =>
        state.admin.get(url),
      ),
    );
    for (const response of before) assert.equal(response.status, 200, response.text);
    const beforeRow = before[1].json.rows.find((item) => item.studentId === studentId);
    assert.equal(beforeRow.monthOutstandingPaisa, 20000);
    assert.equal(beforeRow.outstandingPaisa, 20000);
    const beforeSessionListRow = before[3].json.rows.find((item) => item.id === state.sessionId);

    const deactivated = await state.admin.post(`/students/${studentId}/status`, {
      status: 'inactive',
      date: state.today,
      reason: 'Inactive dues exclusion regression',
    });
    assert.equal(deactivated.status, 200, deactivated.text);

    const after = await Promise.all(
      [dashboardUrl, monthlyUrl, sessionUrl, sessionListUrl, sessionReportUrl].map((url) =>
        state.admin.get(url),
      ),
    );
    for (const response of after) assert.equal(response.status, 200, response.text);
    const report = after[1].json;
    const row = report.rows.find((item) => item.studentId === studentId);
    assert.ok(row);
    assert.equal(row.studentStatus, 'inactive');
    assert.equal(row.duesEligible, false);
    assert.equal(row.monthExpectedPaisa, 0);
    assert.equal(row.monthOutstandingPaisa, 0);
    assert.equal(row.outstandingPaisa, 0);
    assert.equal(row.monthPaidPaisa, 60000);
    assert.equal(row.monthOverpaidPaisa, 0);
    assert.equal(row.monthPaymentBasisPaisa, 60000);
    assert.equal(row.status, 'PAID');

    assert.equal(report.summary.totalExpectedPaisa, before[1].json.summary.totalExpectedPaisa - 80000);
    assert.equal(report.summary.totalCollectionPaisa, before[1].json.summary.totalCollectionPaisa);
    assert.equal(report.summary.totalOutstandingPaisa, before[1].json.summary.totalOutstandingPaisa - 20000);
    assert.equal(report.summary.totalOverpaidPaisa, before[1].json.summary.totalOverpaidPaisa);
    assert.equal(after[0].json.kpis.totalExpectedPaisa, before[0].json.kpis.totalExpectedPaisa - 80000);
    assert.equal(after[0].json.kpis.outstandingPaisa, before[0].json.kpis.outstandingPaisa - 20000);
    assert.equal(after[0].json.kpis.monthCollectionPaisa, before[0].json.kpis.monthCollectionPaisa);

    const classSummary = report.classSummary.find((item) => item.classId === state.class1.id);
    const beforeClass = before[1].json.classSummary.find((item) => item.classId === state.class1.id);
    assert.equal(classSummary.expectedPaisa, beforeClass.expectedPaisa - 80000);
    assert.equal(classSummary.collectionPaisa, beforeClass.collectionPaisa);
    assert.equal(classSummary.outstandingPaisa, beforeClass.outstandingPaisa - 20000);

    // Academic session expected contributions use the same active-transport dues cohort.
    assert.equal(after[2].json.money.expectedPaisa, before[2].json.money.expectedPaisa - 80000);
    assert.equal(after[2].json.money.outstandingPaisa, before[2].json.money.outstandingPaisa - 20000);
    assert.equal(
      sum(after[4].json.months, 'expectedPaisa'),
      sum(before[4].json.months, 'expectedPaisa') - 80000,
    );
    assert.equal(after[4].json.money.expectedPaisa, before[4].json.money.expectedPaisa - 80000);
    assert.equal(sum(after[4].json.classes, 'expectedPaisa'), after[4].json.money.expectedPaisa);
    const afterSessionListRow = after[3].json.rows.find((item) => item.id === state.sessionId);
    assert.equal(afterSessionListRow.expectedPaisa, beforeSessionListRow.expectedPaisa - 80000);
    assert.equal(afterSessionListRow.outstandingPaisa, beforeSessionListRow.outstandingPaisa - 20000);
  } finally {
    if (studentId) {
      await state.admin.post(`/students/${studentId}/status`, {
        status: 'active',
        date: state.today,
        reason: 'Restore regression fixture',
      });
    }
    await state.admin.put('/settings', { tuition_fee_enabled: true, other_fee_enabled: true });
    await state.admin.get(`/reports/monthly?month=${state.period}`);
  }
});

test('dashboard collection and credits reconcile with posted payments', async () => {
  const { getDb } = await import('../src/db.js');
  const db = getDb();
  const year = state.period.slice(0, 4);
  const start = util.monthStart(state.period);
  const end = util.monthEnd(state.period);
  const expected = await db.all(
    'SELECT student_id, SUM(amount_due_paisa) AS total FROM fee_obligations WHERE period = $1 GROUP BY student_id',
    [state.period],
  );
  const paid = await db.all(
    "SELECT student_id, SUM(amount_paisa) AS total FROM payments WHERE status = 'posted' AND payment_date BETWEEN $1 AND $2 GROUP BY student_id",
    [start, end],
  );
  const expectedMap = new Map(expected.map((row) => [row.student_id, row.total]));
  const credits = paid.reduce((total, row) => total + Math.max(0, row.total - (expectedMap.get(row.student_id) ?? 0)), 0);
  if (paid.length) {
    const student = paid[0];
    const detail = await state.admin.get(`/students/${student.student_id}/financials?date=${state.today}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.json.financials.currentMonthOverpaidPaisa,
      Math.max(0, student.total - (expectedMap.get(student.student_id) ?? 0)));
  }
  const yearPaid = await db.get(
    "SELECT COALESCE(SUM(amount_paisa), 0) AS total FROM payments WHERE status = 'posted' AND payment_date BETWEEN $1 AND $2",
    [`${year}-01-01`, `${year}-12-31`],
  );
  const monthlyReport = await state.admin.get(`/reports/monthly?month=${state.period}`);
  assert.equal(monthlyReport.status, 200, monthlyReport.text);
  const classWiseReport = await state.admin.get(`/reports/class-wise?from=${start}&to=${end}`);
  assert.equal(classWiseReport.status, 200, classWiseReport.text);

  for (const session of ['', `&sessionId=${state.sessionId}`]) {
    const result = await state.admin.get(`/dashboard/overview?date=${state.today}&month=${state.period}${session}`);
    assert.equal(result.status, 200, result.text);
    if (!session) {
      assert.equal(result.json.kpis.overpaidPaisa, credits);
      assert.equal(result.json.kpis.yearCollectionPaisa, yearPaid.total);
      assert.equal(result.json.kpis.monthCollectionPaisa, monthlyReport.json.summary.totalCollectionPaisa);
      assert.equal(result.json.kpis.monthCollectionPaisa, classWiseReport.json.totals.collectionPaisa);
      assert.equal(result.json.kpis.monthExpectedPaisa, monthlyReport.json.summary.totalExpectedPaisa);
      assert.equal(result.json.kpis.outstandingPaisa, monthlyReport.json.summary.monthOutstandingPaisa);
      assert.equal(sum(result.json.classCards, 'monthCollectionPaisa'), result.json.kpis.monthCollectionPaisa);
      assert.equal(sum(result.json.classCards, 'monthExpectedPaisa'), result.json.kpis.monthExpectedPaisa);
      assert.equal(sum(result.json.classCards, 'outstandingPaisa'), result.json.kpis.outstandingPaisa);
    }
  }
});

before(async () => {
  if (process.env.TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  } else {
    pgBinDir = findPgBin();
    const pgExe = (name) => (pgBinDir ? path.join(pgBinDir, name) : name);
    const port = await getFreePort();
    pgDataDir = path.join(tmpDir, 'pgdata');
    execFileSync(
      pgExe('initdb'),
      ['-D', pgDataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale'],
      { stdio: 'pipe' },
    );
    execFileSync(
      pgExe('pg_ctl'),
      ['-D', pgDataDir, '-l', path.join(tmpDir, 'pg.log'), '-o', `-p ${port}`, '-w', 'start'],
      { stdio: 'ignore' },
    );
    execFileSync(
      pgExe('createdb'),
      ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', 'rec_fee_test'],
      { stdio: 'pipe' },
    );
    process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/rec_fee_test`;
    process.env.PGSSLMODE = 'disable';
  }

  // Seed a brand-new fixture database in a separate process so the server starts
  // with realistic fixtures for the scenario tests.
  execFileSync(process.execPath, [path.join(serverRoot, 'test', 'seed-demo.js'), '--reset'], {
    cwd: serverRoot,
    env: { ...process.env },
    stdio: 'pipe',
  });

  const appModule = await import('../src/app.js');
  const dbModule = await import('../src/db.js');
  await dbModule.ensureDbReady();
  util = await import('../src/util.js');

  app = appModule.createApp();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;

  const adminLogin = await loginAs('admin', 'admin123');
  assert.equal(adminLogin.status, 200, 'admin seed login should succeed');
  const accountantLogin = await loginAs('accountant', 'accountant123');
  assert.equal(accountantLogin.status, 200, 'accountant seed login should succeed');
  const viewerLogin = await loginAs('viewer', 'viewer123');
  assert.equal(viewerLogin.status, 200, 'viewer seed login should succeed');

  state = {
    admin: makeClient(adminLogin.cookie),
    accountant: makeClient(accountantLogin.cookie),
    viewer: makeClient(viewerLogin.cookie),
  };

  const bootstrap = await state.admin.get('/meta/bootstrap');
  assert.equal(bootstrap.status, 200);
  state.bootstrap = bootstrap.json;
  state.today = bootstrap.json.today;
  state.period = bootstrap.json.currentPeriod;
  state.previousPeriod = util.addMonths(state.period, -1);
  state.class1 = bootstrap.json.classes.find((c) => c.name === 'Class 1');
  state.class2 = bootstrap.json.classes.find((c) => c.name === 'Class 2');
  state.class9 = bootstrap.json.classes.find((c) => c.name === 'Class 9');
  state.sessionId = bootstrap.json.currentSession?.id ?? null;
  assert.ok(state.sessionId, 'seed must expose a current academic session');
  assert.ok(state.class1 && state.class2 && state.class9, 'seed must include classes 1, 2 and 9');
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  try {
    const dbModule = await import('../src/db.js');
    await dbModule.closeDb();
  } catch {
    // ignore
  }
  if (pgDataDir) {
    try {
      const pgCtl = pgBinDir ? path.join(pgBinDir, 'pg_ctl') : 'pg_ctl';
      execFileSync(pgCtl, ['-D', pgDataDir, 'stop', '-m', 'fast'], { stdio: 'pipe' });
    } catch {
      // ignore
    }
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/* -------------------------------------------------------------------------- */
/* 01 — Health check                                                          */
/* -------------------------------------------------------------------------- */
test('01 · Health endpoint reports the service as available', async () => {
  const result = await state.admin.get('/health');
  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.service, 'rec-fee-management');
});

/* -------------------------------------------------------------------------- */
/* 02 — Valid login                                                           */
/* -------------------------------------------------------------------------- */
test('02 · Valid credentials create an httpOnly session cookie', async () => {
  const login = await loginAs('admin', 'admin123');
  assert.equal(login.status, 200);
  assert.ok(login.json.user.id > 0);
  assert.equal(login.json.user.role, 'admin');
  assert.match(login.setCookie, /rec_session=/);
  assert.match(login.setCookie, /HttpOnly/i);
  assert.match(login.setCookie, /SameSite=Lax/i);

  const me = await makeClient(login.cookie).get('/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.user.username, 'admin');
  assert.ok(me.json.permissions.length >= 16);
});

/* -------------------------------------------------------------------------- */
/* 03 — Invalid login                                                         */
/* -------------------------------------------------------------------------- */
test('03 · Invalid credentials are rejected and audited', async () => {
  const login = await loginAs('admin', 'definitely-wrong-password');
  assert.equal(login.status, 401);
  assert.equal(login.json.error.code, 'INVALID_CREDENTIALS');
  assert.equal(login.cookie, '');

  const audit = await state.admin.get('/audit?action=auth.login_failed&entityId=admin&pageSize=20');
  assert.equal(audit.status, 200);
  assert.ok(audit.json.total >= 1);
  assert.ok(audit.json.rows.every((row) => row.action === 'auth.login_failed'));
});

/* -------------------------------------------------------------------------- */
/* 04 — Anonymous access                                                      */
/* -------------------------------------------------------------------------- */
test('04 · Protected endpoints reject anonymous requests', async () => {
  const anonymous = makeClient('');
  assertError(await anonymous.get('/students'), 401, 'UNAUTHENTICATED');
  assertError(await anonymous.get('/dashboard/overview'), 401, 'UNAUTHENTICATED');
  assertError(await anonymous.post('/payments', {}), 401, 'UNAUTHENTICATED');
  assertError(await anonymous.get('/audit'), 401, 'UNAUTHENTICATED');
});

/* -------------------------------------------------------------------------- */
/* 05 — Viewer RBAC                                                           */
/* -------------------------------------------------------------------------- */
test('05 · Report viewer is read-only', async () => {
  assert.equal((await state.viewer.get('/students?pageSize=5')).status, 200);
  assert.equal((await state.viewer.get('/reports/daily')).status, 200);
  assert.equal((await state.viewer.get('/receipts?pageSize=5')).status, 200);

  assertError(await state.viewer.post('/payments', {}), 403, 'FORBIDDEN');
  assertError(await state.viewer.get('/audit'), 403, 'FORBIDDEN');
  assertError(await state.viewer.get('/users'), 403, 'FORBIDDEN');
  assertError(await state.viewer.put('/settings', { org_name: 'Nope' }), 403, 'FORBIDDEN');

  // Viewer can view reports but cannot export them.
  const exportAttempt = await state.viewer.get(`/reports/daily?date=${state.today}&format=pdf`);
  assertError(exportAttempt, 403, 'FORBIDDEN');
});

/* -------------------------------------------------------------------------- */
/* 06 — Accountant RBAC                                                       */
/* -------------------------------------------------------------------------- */
test('06 · Accountant collects fees but cannot reverse, correct or administer', async () => {
  const seeded = await state.admin.get('/students?pageSize=1');
  assert.equal(seeded.status, 200);
  const student = seeded.json.rows[0];

  const create = await state.accountant.post('/payments', {
    studentId: student.id,
    classId: student.classId,
    paymentDate: state.today,
    amount: '1.00',
    method: 'other',
    reference: 'RBAC-CHECK',
    idempotencyKey: `rbac-accountant-${Date.now()}`,
    confirmDuplicate: true,
  });
  assert.equal(create.status, 201, create.text);
  assert.equal(create.json.payment.status, 'posted');

  const posted = await state.admin.get('/payments?status=posted&pageSize=1');
  const paymentId = posted.json.rows[0].id;

  assertError(
    await state.accountant.post(`/payments/${paymentId}/reverse`, { reason: 'RBAC reversal attempt' }),
    403,
    'FORBIDDEN',
  );
  assertError(
    await state.accountant.post(`/payments/${paymentId}/correct`, { reason: 'RBAC correction attempt' }),
    403,
    'FORBIDDEN',
  );
  assertError(await state.accountant.get('/audit'), 403, 'FORBIDDEN');
  assertError(await state.accountant.get('/users'), 403, 'FORBIDDEN');
  assertError(await state.accountant.put('/settings', { org_name: 'Nope' }), 403, 'FORBIDDEN');
});

/* -------------------------------------------------------------------------- */
/* 07 — Bootstrap metadata                                                    */
/* -------------------------------------------------------------------------- */
test('07 · Bootstrap exposes classes, methods, permissions and business date', async () => {
  const result = await state.admin.get('/meta/bootstrap');
  assert.equal(result.status, 200);
  const data = result.json;
  assert.equal(data.classes.length, 10);
  assert.ok(data.classes.every((c) => c.id && c.name));
  assert.deepEqual(
    data.paymentMethods.map((m) => m.value),
    ['cash', 'bank', 'online', 'other'],
  );
  assert.ok(data.permissions.length >= 16);
  assert.match(data.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(data.currentPeriod, /^\d{4}-\d{2}$/);
  assert.equal(data.currency, 'PKR');

  const publicMeta = await makeClient('').get('/meta/public');
  assert.equal(publicMeta.status, 200);
  assert.equal(publicMeta.json.orgName, 'REC Islamabad (JK)');
});

/* -------------------------------------------------------------------------- */
/* 08 — Money precision                                                       */
/* -------------------------------------------------------------------------- */
test('08 · Rupee strings convert to integer paisa without float rounding', () => {
  assert.equal(util.parseMoneyToPaisa('1,250.50'), 125050);
  assert.equal(util.parseMoneyToPaisa('0.01'), 1);
  assert.equal(util.parseMoneyToPaisa('999999.99'), 99999999);
  assert.equal(util.parseMoneyToPaisa(1250.5), 125050);
  assert.equal(util.parseMoneyToPaisa(' 42 '), 4200);
  assert.throws(() => util.parseMoneyToPaisa('10.123'), /two decimal places/);
  assert.throws(() => util.parseMoneyToPaisa('-5'), /valid amount/);
  assert.throws(() => util.parseMoneyToPaisa('abc'), /valid amount/);
});

/* -------------------------------------------------------------------------- */
/* 09 — Student creation validations                                          */
/* -------------------------------------------------------------------------- */
test('09 · Student creation validates duplicates and future admission dates', async () => {
  const registrationNo = `TEST-${Date.now()}`;
  const payload = {
    registrationNo,
    name: 'Scenario Test Student',
    fatherName: 'Scenario Test Father',
    contact: '0300-0000000',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    notes: 'Created by automated scenario suite',
  };

  const created = await state.admin.post('/students', payload);
  assert.equal(created.status, 201, created.text);
  assert.ok(created.json.student.id > 0);
  assert.equal(created.json.student.registration_no, registrationNo);
  state.monthlyStudent = {
    id: created.json.student.id,
    registrationNo,
    name: payload.name,
    classId: state.class1.id,
  };

  assertError(await state.admin.post('/students', payload), 409, 'REGISTRATION_EXISTS');

  assertError(
    await state.admin.post('/students', {
      ...payload,
      registrationNo: `${registrationNo}-FUTURE`,
      admissionDate: util.addDays(state.today, 1),
    }),
    422,
    'FUTURE_ADMISSION',
  );

  const audit = await state.admin.get(
    `/audit?action=student.create&entityId=${state.monthlyStudent.id}`,
  );
  assert.equal(audit.status, 200);
  assert.equal(audit.json.total, 1);
  assert.equal(audit.json.rows[0].newValues.registrationNo, registrationNo);
});

/* -------------------------------------------------------------------------- */
/* 10 — Student listing                                                       */
/* -------------------------------------------------------------------------- */
test('10 · Student listing supports search, class filter and pagination', async () => {
  const page = await state.admin.get('/students?page=1&pageSize=5');
  assert.equal(page.status, 200);
  assert.equal(page.json.pageSize, 5);
  assert.equal(page.json.rows.length, 5);
  assert.ok(page.json.total >= 80);
  assert.equal(page.json.totalPages, Math.ceil(page.json.total / 5));

  const search = await state.admin.get(
    `/students?search=${encodeURIComponent(state.monthlyStudent.registrationNo)}`,
  );
  assert.equal(search.status, 200);
  assert.equal(search.json.total, 1);
  assert.equal(search.json.rows[0].id, state.monthlyStudent.id);

  const filtered = await state.admin.get(`/students?classId=${state.class1.id}&pageSize=100`);
  assert.equal(filtered.status, 200);
  assert.ok(filtered.json.rows.length > 0);
  assert.ok(filtered.json.rows.every((row) => row.classId === state.class1.id));
});

/* -------------------------------------------------------------------------- */
/* 11 — Student financials                                                    */
/* -------------------------------------------------------------------------- */
test('11 · Student detail exposes obligations, class history and ledger', async () => {
  const result = await state.admin.get(`/students/${state.monthlyStudent.id}`);
  assert.equal(result.status, 200);
  assert.equal(result.json.student.id, state.monthlyStudent.id);
  assert.equal(result.json.student.registrationNo, state.monthlyStudent.registrationNo);
  assert.equal(result.json.financials.status, 'UNPAID');
  assert.equal(result.json.financials.paidPaisa, 0);
  assert.ok(result.json.financials.expectedPaisa > 0);
  assert.equal(result.json.financials.outstandingPaisa, result.json.financials.expectedPaisa);
  assert.equal(result.json.obligations.length, 1);
  assert.equal(result.json.classHistory.length, 1);
  assert.equal(result.json.classHistory[0].classId, state.class1.id);
  assert.equal(result.json.payments.length, 0);
});

/* -------------------------------------------------------------------------- */
/* 12 — Monthly fee calculation                                               */
/* -------------------------------------------------------------------------- */
test('12 · Monthly fee obligations derive from the class fee structure', async () => {
  const structures = await state.admin.get(`/fees/structures?classId=${state.class1.id}&scope=class`);
  assert.equal(structures.status, 200);
  const applicable = structures.json.rows.find(
    (row) =>
      row.effectiveFrom <= state.period &&
      (row.effectiveTo === null || row.effectiveTo >= state.period),
  );
  assert.ok(applicable, 'Class 1 must have a fee structure for the current period');
  assert.equal(applicable.method, 'monthly');

  const detail = await state.admin.get(`/students/${state.monthlyStudent.id}`);
  const obligation = detail.json.obligations[0];
  assert.equal(obligation.period, state.period);
  assert.equal(obligation.method, 'monthly');
  assert.equal(obligation.amountPaisa, applicable.amountPaisa);
  assert.equal(detail.json.financials.expectedPaisa, applicable.amountPaisa);
});

/* -------------------------------------------------------------------------- */
/* 13 — Class-day fee calculation                                             */
/* -------------------------------------------------------------------------- */
test('13 · Class-day fees equal the rate multiplied by scheduled class days', async () => {
  const days = await state.admin.get(
    `/fees/class-days?month=${state.previousPeriod}&classId=${state.class9.id}`,
  );
  assert.equal(days.status, 200);
  assert.ok(days.json.rows.length > 0, 'Class 9 must have scheduled days in the previous month');

  const created = await state.admin.post('/students', {
    registrationNo: `TEST-CD-${Date.now()}`,
    name: 'Class Day Scenario Student',
    fatherName: 'Class Day Father',
    admissionDate: `${state.previousPeriod}-01`,
    classId: state.class9.id,
    feeMethod: 'class_day',
  });
  assert.equal(created.status, 201, created.text);
  state.classDayStudent = { id: created.json.student.id };

  const detail = await state.admin.get(`/students/${state.classDayStudent.id}`);
  const previous = detail.json.obligations.find((o) => o.period === state.previousPeriod);
  assert.ok(previous, 'previous-period obligation must exist');
  assert.equal(previous.method, 'class_day');

  const structures = await state.admin.get(`/fees/structures?classId=${state.class9.id}&scope=class`);
  const applicable = structures.json.rows.find(
    (row) =>
      row.effectiveFrom <= state.previousPeriod &&
      (row.effectiveTo === null || row.effectiveTo >= state.previousPeriod),
  );
  assert.ok(applicable);
  assert.equal(previous.amountPaisa, applicable.amountPaisa * days.json.rows.length);
  assert.equal(previous.detail.tuition.classDays, days.json.rows.length);
});

/* -------------------------------------------------------------------------- */
/* 14 — Payment recording                                                     */
/* -------------------------------------------------------------------------- */
test('14 · Recording a payment atomically creates a receipt and audit entry', async () => {
  const paymentDate = state.today;
  const idempotencyKey = `scenario-payment-1-${Date.now()}`;
  const result = await state.admin.post('/payments', {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate,
    amount: '1,000.00',
    method: 'cash',
    reference: 'SCENARIO-1',
    remarks: 'Scenario suite partial payment',
    idempotencyKey,
  });
  assert.equal(result.status, 201, result.text);
  assert.equal(result.json.duplicate, false);
  assert.equal(result.json.payment.amountPaisa, 100000);
  assert.equal(result.json.payment.status, 'posted');
  assert.equal(result.json.payment.receiptStatus, 'active');
  assert.equal(result.json.receipt.status, 'active');
  assert.equal(result.json.receipt.snapshot.amountPaisa, 100000);
  assert.equal(result.json.receipt.snapshot.studentName, state.monthlyStudent.name);

  state.firstPayment = result.json.payment;
  state.firstReceipt = result.json.receipt;
  state.firstIdempotencyKey = idempotencyKey;

  const detail = await state.admin.get(`/students/${state.monthlyStudent.id}`);
  assert.equal(detail.json.financials.paidPaisa, 100000);
  assert.equal(
    detail.json.financials.outstandingPaisa,
    detail.json.financials.expectedPaisa - 100000,
  );
  assert.equal(detail.json.financials.status, 'PARTIAL');

  const audit = await state.admin.get(`/audit?action=payment.create&entityId=${state.firstPayment.id}`);
  assert.equal(audit.status, 200);
  assert.ok(audit.json.total >= 1);
  assert.equal(audit.json.rows[0].newValues.amountPaisa, 100000);
});

/* -------------------------------------------------------------------------- */
/* 15 — Idempotency                                                           */
/* -------------------------------------------------------------------------- */
test('15 · Repeating an idempotency key never double-charges', async () => {
  const before = await state.admin.get(
    `/payments?studentId=${state.monthlyStudent.id}&pageSize=100`,
  );
  const countBefore = before.json.total;

  const repeat = await state.admin.post('/payments', {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '1,000.00',
    method: 'cash',
    idempotencyKey: state.firstIdempotencyKey,
  });
  assert.equal(repeat.status, 200, repeat.text);
  assert.equal(repeat.json.duplicate, true);
  assert.equal(repeat.json.payment.id, state.firstPayment.id);

  const after = await state.admin.get(
    `/payments?studentId=${state.monthlyStudent.id}&pageSize=100`,
  );
  assert.equal(after.json.total, countBefore);
});

/* -------------------------------------------------------------------------- */
/* 16 — Duplicate detection                                                   */
/* -------------------------------------------------------------------------- */
test('16 · Similar payments are blocked until explicitly confirmed', async () => {
  const payload = {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '1,000.00',
    method: 'cash',
    idempotencyKey: `scenario-payment-2-${Date.now()}`,
  };

  const blocked = await state.admin.post('/payments', payload);
  assertError(blocked, 409, 'POSSIBLE_DUPLICATE');
  assert.equal(blocked.json.error.details.existingPaymentId, state.firstPayment.id);

  const confirmed = await state.admin.post('/payments', { ...payload, confirmDuplicate: true });
  assert.equal(confirmed.status, 201, confirmed.text);
  assert.equal(confirmed.json.duplicate, false);
  state.secondPayment = confirmed.json.payment;
  state.secondReceipt = confirmed.json.receipt;
});

/* -------------------------------------------------------------------------- */
/* 17 — Payment validation guards                                             */
/* -------------------------------------------------------------------------- */
test('17 · Payments reject bad amounts, future dates and class mismatches', async () => {
  const basePayload = {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '100.00',
    method: 'cash',
    idempotencyKey: `scenario-invalid-${Date.now()}`,
  };

  assertError(
    await state.admin.post('/payments', { ...basePayload, amount: '0' }),
    422,
    'INVALID_AMOUNT',
  );
  assertError(
    await state.admin.post('/payments', { ...basePayload, amount: '10.123' }),
    400,
    'INVALID_AMOUNT',
  );
  assertError(
    await state.admin.post('/payments', {
      ...basePayload,
      paymentDate: util.addDays(state.today, 1),
    }),
    422,
    'FUTURE_PAYMENT_DATE',
  );
  assertError(
    await state.admin.post('/payments', {
      ...basePayload,
      classId: state.class2.id,
    }),
    422,
    'CLASS_MISMATCH',
  );
});

/* -------------------------------------------------------------------------- */
/* 18 — Reversal                                                              */
/* -------------------------------------------------------------------------- */
test('18 · Reversal voids the receipt, restores the balance and preserves history', async () => {
  const reversed = await state.admin.post(`/payments/${state.firstPayment.id}/reverse`, {
    reason: 'Scenario suite reversal — duplicate entry check',
  });
  assert.equal(reversed.status, 200, reversed.text);
  assert.equal(reversed.json.payment.status, 'reversed');
  assert.equal(reversed.json.payment.receiptStatus, 'void');

  const detail = await state.admin.get(`/students/${state.monthlyStudent.id}`);
  assert.equal(detail.json.financials.paidPaisa, 100000);
  assert.equal(detail.json.financials.status, 'PARTIAL');

  assertError(
    await state.admin.post(`/payments/${state.firstPayment.id}/reverse`, {
      reason: 'Reversing an already reversed payment',
    }),
    409,
    'PAYMENT_NOT_REVERSIBLE',
  );

  const receipt = await state.admin.get(`/receipts/${state.firstReceipt.id}`);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.json.status, 'void');
  assert.equal(receipt.json.snapshot.status, 'void');
  assert.match(receipt.json.snapshot.voidReason, /duplicate entry/i);

  const audit = await state.admin.get(`/audit?action=payment.reverse&entityId=${state.firstPayment.id}`);
  assert.equal(audit.json.total, 1);
  assert.match(audit.json.rows[0].reason, /duplicate/i);
});

/* -------------------------------------------------------------------------- */
/* 19 — Correction                                                            */
/* -------------------------------------------------------------------------- */
test('19 · Correction creates a traceable replacement payment and receipt', async () => {
  const corrected = await state.admin.post(`/payments/${state.secondPayment.id}/correct`, {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '1,500.00',
    method: 'bank',
    reference: 'SCENARIO-CORRECTED',
    remarks: 'Corrected amount after bank slip review',
    idempotencyKey: `scenario-correction-${Date.now()}`,
    reason: 'Amount was entered short — corrected against bank slip',
    confirmDuplicate: true,
  });
  assert.equal(corrected.status, 201, corrected.text);
  assert.equal(corrected.json.original.id, state.secondPayment.id);
  assert.equal(corrected.json.original.status, 'corrected');
  assert.equal(corrected.json.original.receiptStatus, 'void');
  assert.equal(corrected.json.replacement.status, 'posted');
  assert.equal(corrected.json.replacement.amountPaisa, 150000);
  assert.equal(corrected.json.replacement.replacesPaymentId, state.secondPayment.id);
  assert.equal(corrected.json.receipt.status, 'active');
  assert.equal(corrected.json.receipt.snapshot.replacesReceiptNo, state.secondReceipt.receiptNo);

  state.replacementPayment = corrected.json.replacement;
  state.replacementReceipt = corrected.json.receipt;

  const detail = await state.admin.get(`/students/${state.monthlyStudent.id}`);
  assert.equal(detail.json.financials.paidPaisa, 150000);
  assert.equal(detail.json.financials.status, 'PARTIAL');

  assertError(
    await state.admin.post(`/payments/${state.secondPayment.id}/correct`, {
      studentId: state.monthlyStudent.id,
      classId: state.monthlyStudent.classId,
      paymentDate: state.today,
      amount: '2000.00',
      method: 'cash',
      reason: 'Trying to correct a corrected payment',
      confirmDuplicate: true,
    }),
    409,
    'PAYMENT_NOT_CORRECTABLE',
  );

  const audit = await state.admin.get(
    `/audit?action=payment.correct&entityId=${state.secondPayment.id}`,
  );
  assert.ok(audit.json.total >= 1);
  const row = audit.json.rows.find((entry) => entry.newValues?.replacementPaymentId);
  assert.ok(row, 'correction audit must reference the replacement payment');
  assert.equal(row.newValues.replacementPaymentId, state.replacementPayment.id);
  assert.match(row.reason, /bank slip/i);
});

/* -------------------------------------------------------------------------- */
/* 20 — Receipts                                                              */
/* -------------------------------------------------------------------------- */
test('20 · Receipts remain retrievable after being voided and render as PDF', async () => {
  const list = await state.admin.get('/receipts?pageSize=5');
  assert.equal(list.status, 200);
  assert.ok(list.json.total >= 462);
  assert.equal(list.json.rows.length, 5);

  const active = await state.admin.get(`/receipts/${state.replacementReceipt.id}`);
  assert.equal(active.status, 200);
  assert.equal(active.json.status, 'active');
  assert.equal(active.json.snapshot.amountPaisa, 150000);

  const voided = await state.admin.get(`/receipts/${state.secondReceipt.id}`);
  assert.equal(voided.status, 200);
  assert.equal(voided.json.status, 'void');
  assert.equal(voided.json.snapshot.status, 'void');

  const pdf = await fetchRaw(`/receipts/${state.replacementReceipt.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.buffer.length > 1000);

  const voidedPdf = await fetchRaw(`/receipts/${state.secondReceipt.id}/pdf`);
  assert.equal(voidedPdf.status, 200);
  assert.equal(voidedPdf.buffer.subarray(0, 4).toString(), '%PDF');
});

/* -------------------------------------------------------------------------- */
/* 21 — Daily report                                                          */
/* -------------------------------------------------------------------------- */
test('21 · Daily report reconciles with posted payments and exports in all formats', async () => {
  const payments = await state.admin.get(
    `/payments?date=${state.today}&status=posted&pageSize=100`,
  );
  assert.equal(payments.status, 200);

  const report = await state.admin.get(`/reports/daily?date=${state.today}`);
  assert.equal(report.status, 200);
  assert.equal(report.json.kind, 'daily');
  assert.equal(report.json.summary.totalTransactions, payments.json.total);
  assert.equal(report.json.summary.totalCollectionPaisa, payments.json.sumPaisa);
  assert.equal(sum(report.json.classBreakdown, 'totalPaisa'), report.json.grandTotalPaisa);
  assert.equal(sum(report.json.methodBreakdown, 'totalPaisa'), report.json.grandTotalPaisa);
  assert.equal(sum(report.json.rows, 'amountPaisa'), report.json.grandTotalPaisa);
  assert.ok(report.json.summary.excludedTransactions >= 1, 'voided payments must be excluded');

  const pdf = await fetchRaw(`/reports/daily?date=${state.today}&format=pdf`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.buffer.length > 1000);

  const excel = await fetchRaw(`/reports/daily?date=${state.today}&format=excel`);
  assert.equal(excel.status, 200);
  assert.match(excel.headers.get('content-type'), /spreadsheetml/);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');
  assert.ok(excel.buffer.length > 1000);

  const csv = await fetchRaw(`/reports/daily?date=${state.today}&format=csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(csv.buffer.toString('utf8').includes('Daily Contribution Collection Report'));
});

/* -------------------------------------------------------------------------- */
/* 22 — Monthly report                                                        */
/* -------------------------------------------------------------------------- */
test('22 · Monthly report reconciles totals and student counts', async () => {
  const report = await state.admin.get(`/reports/monthly?month=${state.period}`);
  assert.equal(report.status, 200);
  assert.equal(report.json.kind, 'monthly');
  assert.equal(report.json.month, state.period);

  const summary = report.json.summary;
  assert.equal(sum(summary ? report.json.rows : [], 'monthPaidPaisa'), summary.totalCollectionPaisa);
  assert.equal(sum(report.json.rows, 'monthExpectedPaisa'), summary.totalExpectedPaisa);
  assert.equal(sum(report.json.rows, 'outstandingPaisa'), summary.totalOutstandingPaisa);
  assert.equal(
    sum(report.json.classSummary, 'totalStudents'),
    summary.totalStudents,
    'class student totals must not double-count',
  );
  assert.equal(sum(report.json.classSummary, 'collectionPaisa'), summary.totalCollectionPaisa);
  assert.equal(sum(report.json.classSummary, 'expectedPaisa'), summary.totalExpectedPaisa);
  assert.equal(sum(report.json.classSummary, 'outstandingPaisa'), summary.totalOutstandingPaisa);

  const pdf = await fetchRaw(`/reports/monthly?month=${state.period}&format=pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');

  const excel = await fetchRaw(`/reports/monthly?month=${state.period}&format=excel`);
  assert.equal(excel.status, 200);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');

  const csv = await fetchRaw(`/reports/monthly?month=${state.period}&format=csv`);
  assert.equal(csv.status, 200);
  assert.ok(csv.buffer.toString('utf8').includes('Monthly Contribution Collection Report'));
});

test('22b - Monthly report exports multiple months collectively in PDF and Excel', async () => {
  const fromMonth = state.previousPeriod;
  const toMonth = state.period;
  const first = await state.admin.get(`/reports/monthly?month=${fromMonth}`);
  const second = await state.admin.get(`/reports/monthly?month=${toMonth}`);
  assert.equal(first.status, 200, first.text);
  assert.equal(second.status, 200, second.text);

  const combined = await state.admin.get(
    `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}`,
  );
  assert.equal(combined.status, 200, combined.text);
  assert.equal(combined.json.kind, 'monthly-range');
  assert.deepEqual(combined.json.months, [fromMonth, toMonth]);
  assert.equal(combined.json.summary.totalMonths, 2);
  assert.equal(
    combined.json.summary.totalCollectionPaisa,
    first.json.summary.totalCollectionPaisa + second.json.summary.totalCollectionPaisa,
  );
  assert.equal(
    combined.json.summary.totalExpectedPaisa,
    first.json.summary.totalExpectedPaisa + second.json.summary.totalExpectedPaisa,
  );
  assert.equal(
    combined.json.summary.totalTransactions,
    first.json.summary.totalTransactions + second.json.summary.totalTransactions,
  );

  const pdf = await fetchRaw(
    `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}&format=pdf`,
  );
  assert.equal(pdf.status, 200, pdf.buffer.toString('utf8', 0, 300));
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.match(
    pdf.headers.get('content-disposition') || '',
    new RegExp(`monthly-collection-${fromMonth}-to-${toMonth}\\.pdf`),
  );

  const paidPdf = await fetchRaw(
    `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}&format=pdf&studentScope=paid`,
  );
  assert.equal(paidPdf.status, 200);
  assert.equal(paidPdf.buffer.subarray(0, 4).toString(), '%PDF');

  const excel = await fetchRaw(
    `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}&format=excel`,
  );
  assert.equal(excel.status, 200, excel.buffer.toString('utf8', 0, 300));
  assert.match(excel.headers.get('content-type'), /spreadsheetml/);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.buffer);
  const sheetNames = workbook.worksheets.map((sheet) => sheet.name);
  assert.ok(sheetNames.includes('Monthly Summary'));
  assert.ok(sheetNames.includes('Student Payment Details'));
  const summarySheet = workbook.getWorksheet('Monthly Summary');
  assert.equal(summarySheet.getCell('A5').value, first.json.monthLabel);
  assert.equal(summarySheet.getCell('A6').value, second.json.monthLabel);
  assert.equal(summarySheet.getCell('A7').value, 'Total');

  const paidExcel = await fetchRaw(
    `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}&format=excel&studentScope=paid`,
  );
  assert.equal(paidExcel.status, 200);
  assert.equal(paidExcel.buffer.subarray(0, 2).toString(), 'PK');

  assertError(
    await state.admin.get(`/reports/monthly?fromMonth=${toMonth}&toMonth=${fromMonth}`),
    422,
    'INVALID_RANGE',
  );
  assertError(
    await state.admin.get(`/reports/monthly?fromMonth=${fromMonth}`),
    422,
    'INVALID_MONTH_RANGE',
  );
  assertError(
    await state.admin.get('/reports/monthly?fromMonth=2020-01&toMonth=2031-01'),
    422,
    'RANGE_TOO_LARGE',
  );
  assertError(
    await state.viewer.get(
      `/reports/monthly?fromMonth=${fromMonth}&toMonth=${toMonth}&format=pdf`,
    ),
    403,
    'FORBIDDEN',
  );
});

/* -------------------------------------------------------------------------- */
/* 23 — Class-wise report                                                     */
/* -------------------------------------------------------------------------- */
test('23 · Class-wise report uses de-duplicated grand totals', async () => {
  const from = `${state.period}-01`;
  const report = await state.admin.get(`/reports/class-wise?from=${from}&to=${state.today}`);
  assert.equal(report.status, 200);
  assert.equal(report.json.kind, 'class-wise');

  const totals = report.json.totals;
  assert.equal(sum(report.json.classes, 'collectionPaisa'), totals.collectionPaisa);
  assert.equal(sum(report.json.classes, 'expectedPaisa'), totals.expectedPaisa);
  assert.equal(sum(report.json.classes, 'transactions'), totals.transactions);
  assert.equal(sum(report.json.classes, 'totalStudents'), totals.totalStudents);
  assert.ok(totals.studentsPaid <= sum(report.json.classes, 'studentsPaid'));
  assert.equal(report.json.grandTotalPaisa, totals.collectionPaisa);

  const pdf = await fetchRaw(`/reports/class-wise?from=${from}&to=${state.today}&format=pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');

  const excel = await fetchRaw(`/reports/class-wise?from=${from}&to=${state.today}&format=excel`);
  assert.equal(excel.status, 200);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');

  const csv = await fetchRaw(`/reports/class-wise?from=${from}&to=${state.today}&format=csv`);
  assert.equal(csv.status, 200);
  assert.ok(csv.buffer.toString('utf8').includes('Class-Wise Financial Report'));
});

/* -------------------------------------------------------------------------- */
/* 24 — Audit trail                                                           */
/* -------------------------------------------------------------------------- */
test('24 · Audit trail is complete, append-only and filterable', async () => {
  const all = await state.admin.get('/audit?pageSize=100');
  assert.equal(all.status, 200);
  assert.ok(all.json.total > 400);
  const actions = new Set(all.json.rows.map((row) => row.action));
  for (const expected of ['auth.login', 'student.create', 'payment.create', 'payment.reverse', 'payment.correct']) {
    assert.ok(actions.has(expected), `audit must include ${expected}`);
  }

  const filtered = await state.admin.get('/audit?action=payment.reverse&pageSize=50');
  assert.equal(filtered.status, 200);
  assert.ok(filtered.json.total >= 1);
  assert.ok(filtered.json.rows.every((row) => row.action === 'payment.reverse'));

  const facets = await state.admin.get('/audit/facets');
  assert.equal(facets.status, 200);
  assert.ok(facets.json.actions.some((entry) => entry.action === 'payment.correct'));
  assert.ok(facets.json.entityTypes.some((entry) => entry.entity_type === 'payment'));
  assert.ok(facets.json.users.some((entry) => entry.user_name === 'System Administrator'));

  const detail = await state.admin.get(`/audit/${filtered.json.rows[0].id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.json.oldValues);
  assert.ok(detail.json.newValues);
  assert.match(detail.json.reason, /duplicate/i);
});

/* -------------------------------------------------------------------------- */
/* 25 — Settings, users, roles and search                                     */
/* -------------------------------------------------------------------------- */
test('25 · Admin settings, user lifecycle, role safeguards and global search', async () => {
  // --- Settings -----------------------------------------------------------
  const settings = await state.admin.get('/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.json.settings.org_name, 'REC Islamabad (JK)');

  const updated = await state.admin.put('/settings', {
    org_name: 'REC Islamabad (JK) — Scenario',
    receipt_prefix: 'TST',
    transaction_prefix: 'TXT',
    report_footer: 'Scenario suite footer',
  });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.settings.org_name, 'REC Islamabad (JK) — Scenario');
  assert.equal(updated.json.settings.receipt_prefix, 'TST');
  assert.equal(updated.json.settings.transaction_prefix, 'TXT');

  const bootstrap = await state.admin.get('/meta/bootstrap');
  assert.equal(bootstrap.json.orgName, 'REC Islamabad (JK) — Scenario');

  // Prefixes apply to future documents only.
  const newPayment = await state.admin.post('/payments', {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '100.00',
    method: 'cash',
    idempotencyKey: `scenario-prefix-${Date.now()}`,
    confirmDuplicate: true,
  });
  assert.equal(newPayment.status, 201, newPayment.text);
  assert.match(newPayment.json.payment.transactionNo, /^TXT-/);
  assert.match(newPayment.json.receipt.receiptNo, /^TST-/);
  state.prefixPayment = newPayment.json.payment;

  // --- Users and roles ----------------------------------------------------
  const roles = await state.admin.get('/roles');
  assert.equal(roles.status, 200);
  const accountantRole = roles.json.roles.find((role) => role.name === 'accountant');
  const adminRole = roles.json.roles.find((role) => role.name === 'admin');
  assert.ok(accountantRole && adminRole);
  assert.equal(adminRole.immutable, true);
  assert.ok(adminRole.permissions.length >= 16);

  const username = `qa_${Date.now()}`;
  const created = await state.admin.post('/users', {
    username,
    fullName: 'QA Scenario User',
    password: 'Secret123!@#',
    roleId: accountantRole.id,
  });
  assert.equal(created.status, 201, created.text);
  const newUserId = created.json.id;
  assert.equal(created.json.role, 'accountant');

  const firstLogin = await loginAs(username, 'Secret123!@#');
  assert.equal(firstLogin.status, 200);
  assert.equal((await makeClient(firstLogin.cookie).get('/auth/me')).status, 200);

  const reset = await state.admin.post(`/users/${newUserId}/reset-password`, {
    newPassword: 'NewSecret123!',
  });
  assert.equal(reset.status, 200);
  assert.equal((await makeClient(firstLogin.cookie).get('/auth/me')).status, 401);

  assert.equal((await loginAs(username, 'Secret123!@#')).status, 401);
  const secondLogin = await loginAs(username, 'NewSecret123!');
  assert.equal(secondLogin.status, 200);

  const deactivated = await state.admin.del(`/users/${newUserId}`);
  assert.equal(deactivated.status, 200);
  assert.equal((await loginAs(username, 'NewSecret123!')).status, 401);

  // Role and self-lockout safeguards.
  assertError(
    await state.admin.put(`/roles/${adminRole.id}/permissions`, {
      permissions: ['dashboard.view'],
    }),
    422,
    'ADMIN_ROLE_IMMUTABLE',
  );
  const me = await state.admin.get('/auth/me');
  assertError(
    await state.admin.put(`/users/${me.json.user.id}`, { roleId: accountantRole.id }),
    422,
    'SELF_LOCKOUT',
  );
  assertError(await state.admin.del(`/users/${me.json.user.id}`), 422, 'SELF_LOCKOUT');

  // --- Global search ------------------------------------------------------
  const byName = await state.admin.get(
    `/search?q=${encodeURIComponent(state.monthlyStudent.registrationNo)}`,
  );
  assert.equal(byName.status, 200);
  assert.ok(byName.json.students.some((student) => student.id === state.monthlyStudent.id));

  const byTransaction = await state.admin.get(
    `/search?q=${encodeURIComponent(state.prefixPayment.transactionNo)}`,
  );
  assert.equal(byTransaction.status, 200);
  assert.ok(byTransaction.json.payments.some((payment) => payment.id === state.prefixPayment.id));

  assertError(await state.admin.get('/search?q=a'), 422, 'QUERY_TOO_SHORT');
});

/* -------------------------------------------------------------------------- */
/* 26 — Academic sessions                                                     */
/* -------------------------------------------------------------------------- */
test('26 · Academic sessions can be created, activated, closed and reported', async () => {
  const list = await state.admin.get('/sessions');
  assert.equal(list.status, 200);
  assert.ok(list.json.rows.length >= 1);
  assert.ok(list.json.rows.some((row) => row.id === state.sessionId));

  const created = await state.admin.post('/sessions', {
    name: 'Session 2027 QA',
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    notes: 'Created by scenario suite',
  });
  assert.equal(created.status, 201, created.text);
  state.targetSessionId = created.json.session.id;
  assert.equal(created.json.session.status, 'planned');

  const throwaway = await state.admin.post('/sessions', {
    name: 'Session 2028 QA',
    startDate: '2028-01-01',
    endDate: '2028-12-31',
  });
  assert.equal(throwaway.status, 201, throwaway.text);
  const closed = await state.admin.post(`/sessions/${throwaway.json.session.id}/close`, {
    reason: 'Scenario cleanup',
  });
  assert.equal(closed.status, 200, closed.text);
  assert.equal(closed.json.session.status, 'closed');

  const activated = await state.admin.post(`/sessions/${state.targetSessionId}/activate`);
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.json.session.isCurrent, true);
  const restored = await state.admin.post(`/sessions/${state.sessionId}/activate`);
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.json.session.isCurrent, true);

  const report = await state.admin.get(`/sessions/${state.sessionId}/report`);
  assert.equal(report.status, 200);
  assert.equal(report.json.session.id, state.sessionId);
  assert.ok(Array.isArray(report.json.months));
  assert.ok(report.json.months.length >= 1);
  assert.ok(report.json.counts.enrolled >= 70);
  assert.equal(typeof report.json.counts.admitted, 'number');
  assert.ok(report.json.counts.admitted >= 0);
  assert.ok(report.json.counts.admitted <= report.json.counts.total);
  assert.ok(report.json.money.expectedPaisa > 0);

  const csv = await fetchRaw(`/sessions/${state.sessionId}/report/export`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(csv.buffer.toString('utf8').includes('Session Report'));
});

/* -------------------------------------------------------------------------- */
/* 27 — Monthly fee generation                                                */
/* -------------------------------------------------------------------------- */
test('27 · Monthly fee generation records a run and preserves component totals', async () => {
  const run = await state.admin.post('/fees/generate', {
    period: state.period,
    notes: 'Scenario generation run',
  });
  assert.equal(run.status, 201, run.text);
  assert.ok(run.json.runId > 0);
  assert.ok(run.json.students > 0);
  assert.ok(run.json.obligations >= run.json.students);
  assert.equal(
    run.json.totalPaisa,
    run.json.tuitionPaisa + run.json.transportPaisa + run.json.otherPaisa - run.json.discountPaisa,
  );

  const runs = await state.admin.get('/fees/generation-runs');
  assert.equal(runs.status, 200);
  assert.ok(runs.json.rows.some((row) => row.period === state.period && row.sessionId === state.sessionId));
});

/* -------------------------------------------------------------------------- */
/* 28 — Effective fee resolution                                              */
/* -------------------------------------------------------------------------- */
test('28 · Effective fee resolution returns balanced components', async () => {
  const effective = await state.admin.get(
    `/fees/effective?studentId=${state.monthlyStudent.id}&month=${state.period}`,
  );
  assert.equal(effective.status, 200, effective.text);
  const c = effective.json.components;
  assert.ok(c.amountPaisa >= 0);
  assert.equal(
    c.amountPaisa,
    c.tuitionPaisa + c.transportPaisa + c.otherPaisa - c.discountPaisa,
  );
  assert.equal(effective.json.period, state.period);
});

/* -------------------------------------------------------------------------- */
/* 29 — Bulk student import                                                   */
/* -------------------------------------------------------------------------- */
test('29 · CSV student import validates rows and rejects duplicates', async () => {
  const stamp = Date.now();
  const regA = `IMP-${stamp}-A`;
  const regB = `IMP-${stamp}-B`;
  const csv = [
    'Registration No,Student Name,Father Name,Class,Admission Date,Contact,Monthly Fee,Transport Fee,Transport Enabled',
    `${regA},Import Student A,Import Father A,Class 1,${state.today},0300-1111111,3000,,no`,
    `${regB},Import Student B,Import Father B,Class 2,${state.today},0300-2222222,3200,1500,yes`,
  ].join('\r\n');

  const imported = await postRaw('/students/import', Buffer.from(csv, 'utf8'), 'text/csv');
  assert.equal(imported.status, 201, imported.text);
  assert.equal(imported.json.createdCount, 2);
  assert.equal(imported.json.errorCount, 0);

  const duplicates = await postRaw('/students/import', Buffer.from(csv, 'utf8'), 'text/csv');
  assert.equal(duplicates.status, 422, duplicates.text);
  assert.equal(duplicates.json.createdCount, 0);
  assert.equal(duplicates.json.errorCount, 2);

  const found = await state.admin.get(`/students?search=${encodeURIComponent(regA)}`);
  assert.equal(found.json.total, 1);
  const importedStudent = found.json.rows[0];
  assert.equal(importedStudent.monthlyFeePaisa, 300000);

  const audit = await state.admin.get(`/audit?action=student.import&entityId=${importedStudent.id}`);
  assert.equal(audit.status, 200);
  assert.equal(audit.json.total, 1);
});

/* -------------------------------------------------------------------------- */
/* 30 — Promotion preview, apply, history and revert                          */
/* -------------------------------------------------------------------------- */
test('30 · Promotion previews, applies, records history and reverts safely', async () => {
  const preview = await state.admin.get(
    `/promotions/preview?fromSessionId=${state.sessionId}&toSessionId=${state.targetSessionId}`,
  );
  assert.equal(preview.status, 200, preview.text);
  assert.ok(preview.json.rows.length >= 2);
  const candidates = preview.json.rows
    .filter((row) => row.decision === 'promote' && !row.alreadyEnrolled && !row.alreadyPromoted)
    .slice(0, 2);
  assert.equal(candidates.length, 2);

  const applied = await state.admin.post('/promotions/apply', {
    fromSessionId: state.sessionId,
    toSessionId: state.targetSessionId,
    notes: 'Scenario promotion batch',
    rows: candidates.map((row) => ({ studentId: row.studentId, decision: 'promote' })),
  });
  assert.equal(applied.status, 201, applied.text);
  assert.equal(applied.json.records.length, 2);
  const batchId = applied.json.batch.id;
  assert.equal(applied.json.batch.status, 'applied');

  const enrolled = await state.admin.get(`/sessions/${state.targetSessionId}/students`);
  assert.equal(enrolled.status, 200);
  assert.ok(
    candidates.every((c) => enrolled.json.rows.some((row) => row.studentId === c.studentId)),
  );

  const history = await state.admin.get(`/promotions/history?sessionId=${state.targetSessionId}`);
  assert.equal(history.status, 200);
  assert.ok(history.json.rows.filter((row) => row.batchId === batchId).length === 2);

  const duplicate = await state.admin.post('/promotions/apply', {
    fromSessionId: state.sessionId,
    toSessionId: state.targetSessionId,
    rows: [{ studentId: candidates[0].studentId, decision: 'promote' }],
  });
  assert.equal(duplicate.status, 422, duplicate.text);
  assert.equal(duplicate.json.error.code, 'ENROLLMENT_CLOSED');

  const reverted = await state.admin.post(`/promotions/batches/${batchId}/revert`, {
    reason: 'Scenario revert',
  });
  assert.equal(reverted.status, 200, reverted.text);
  assert.equal(reverted.json.batch.status, 'reverted');

  for (const candidate of candidates) {
    const detail = await state.admin.get(`/students/${candidate.studentId}`);
    assert.equal(detail.status, 200);
    const currentEnrollment = detail.json.enrollments.find(
      (row) => row.sessionId === state.sessionId && row.status === 'enrolled',
    );
    assert.ok(currentEnrollment, 'student must be re-enrolled in the source session');
    assert.equal(currentEnrollment.classId, candidate.fromClassId);
    assert.ok(
      !detail.json.enrollments.some(
        (row) => row.sessionId === state.targetSessionId && row.status === 'enrolled',
      ),
    );
    const openHistory = detail.json.classHistory.find((row) => !row.endDate);
    assert.ok(openHistory, 'student must have one open class-history row');
    assert.equal(openHistory.classId, candidate.fromClassId);
    assert.ok(
      !detail.json.classHistory.some(
        (row) => row.classId !== candidate.fromClassId && row.startDate === row.endDate,
      ),
      'reverted promotion must not leave a zero-length class-history row',
    );
  }

  const audit = await state.admin.get('/audit?action=promotion.revert&pageSize=50');
  assert.equal(audit.status, 200);
  assert.ok(audit.json.total >= 2);
});

/* -------------------------------------------------------------------------- */
/* 31 — Smart student search & autocomplete filtering                         */
/* -------------------------------------------------------------------------- */
test('31 · Smart student autocomplete filters by class, session, partial name, reg no and spelling', async () => {
  const class3 = state.bootstrap.classes.find((c) => c.name === 'Class 3');
  assert.ok(class3, 'Class 3 must exist');

  const monthStartDate = `${state.period}-01`;
  const createdIds = [];
  for (const spec of [
    { registrationNo: 'REG-QFC-301', name: 'Ali Ahmed', fatherName: 'Ahmed Khan', classId: class3.id },
    { registrationNo: 'REG-QFC-302', name: 'Muhammad Ali', fatherName: 'Muhammad Khan', classId: class3.id },
    { registrationNo: 'REG-QFC-101', name: 'Ali Hassan', fatherName: 'Hassan Ali', classId: state.class1.id },
  ]) {
    const res = await state.admin.post('/students', {
      ...spec,
      admissionDate: monthStartDate,
    });
    assert.equal(res.status, 201, res.text);
    createdIds.push({ id: res.json.student.id, ...spec });
  }

  // Class 3 + partial name "ali" only returns Class 3 students (excludes Class 1 Ali Hassan)
  const class3Ali = await state.accountant.get(
    `/students/autocomplete?classId=${class3.id}&activeSessionOnly=1&search=ali`,
  );
  assert.equal(class3Ali.status, 200);
  assert.ok(class3Ali.json.rows.every((r) => r.class_id === class3.id));
  assert.ok(class3Ali.json.rows.some((r) => r.registration_no === 'REG-QFC-301'));
  assert.ok(class3Ali.json.rows.some((r) => r.registration_no === 'REG-QFC-302'));
  assert.ok(!class3Ali.json.rows.some((r) => r.registration_no === 'REG-QFC-101'));

  // Class 1 search finds Class 1 student only
  const class1Ali = await state.accountant.get(
    `/students/options?classId=${state.class1.id}&activeSessionOnly=1&search=hassan`,
  );
  assert.equal(class1Ali.status, 200);
  assert.ok(class1Ali.json.rows.some((r) => r.registration_no === 'REG-QFC-101'));
  assert.ok(!class1Ali.json.rows.some((r) => r.registration_no === 'REG-QFC-301'));

  // Registration number (case-insensitive)
  const byReg = await state.accountant.get(
    `/students/autocomplete?classId=${class3.id}&search=reg-qfc-302`,
  );
  assert.equal(byReg.status, 200);
  assert.equal(byReg.json.rows[0].registration_no, 'REG-QFC-302');

  // Optional fatherName filter narrows down multiple Ali matches
  const byFather = await state.accountant.get(
    `/students/autocomplete?classId=${class3.id}&search=ali&fatherName=ahmed%20khan`,
  );
  assert.equal(byFather.status, 200);
  assert.equal(byFather.json.rows.length, 1);
  assert.equal(byFather.json.rows[0].registration_no, 'REG-QFC-301');

  // Spacing and spelling variation ("muhamadali" -> "Muhammad Ali")
  const fuzzy = await state.accountant.get(
    `/students/autocomplete?classId=${class3.id}&search=muhamad%20ali`,
  );
  assert.equal(fuzzy.status, 200);
  assert.ok(fuzzy.json.rows.some((r) => r.registration_no === 'REG-QFC-302'));

  state.qfcStudent = createdIds[0];
  state.qfcClass3 = class3;
});

/* -------------------------------------------------------------------------- */
/* 32 — Quick Fee Collection end-to-end payments, reports & integrity         */
/* -------------------------------------------------------------------------- */
test('32 · Quick Fee Collection updates student, receipt, collector and all reports', async () => {
  const studentId = state.qfcStudent.id;
  const classId = state.qfcClass3.id;

  // Auto-filled student financials include academic session and current month fields
  const finBefore = await state.accountant.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(finBefore.status, 200, finBefore.text);
  assert.equal(finBefore.json.student.name, 'Ali Ahmed');
  assert.equal(finBefore.json.session.id, state.sessionId);
  assert.ok(finBefore.json.financials.currentMonthExpectedPaisa > 0);
  assert.equal(finBefore.json.financials.paidPaisa, 0);
  assert.equal(finBefore.json.financials.status, 'UNPAID');

  // Find a Monday and Thursday within the current month <= today (or fallback to recent dates)
  const [y, m] = state.period.split('-').map(Number);
  const maxDay = Number(state.today.slice(8, 10));
  let mondayDate = null;
  let thursdayDate = null;
  for (let d = 1; d <= maxDay; d += 1) {
    const iso = `${state.period}-${String(d).padStart(2, '0')}`;
    const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
    if (dow === 1 && !mondayDate) mondayDate = iso;
    if (dow === 4 && !thursdayDate) thursdayDate = iso;
  }
  const firstDate = mondayDate || state.today;
  const secondDate = thursdayDate || state.today;

  const dailyBefore = await state.admin.get(`/reports/daily?date=${firstDate}`);
  const monthlyBefore = await state.admin.get(`/reports/monthly?month=${state.period}&classId=${classId}`);
  const classWiseBefore = await state.admin.get(
    `/reports/class-wise?from=${state.period}-01&to=${state.today}&classId=${classId}`,
  );
  assert.equal(dailyBefore.status, 200);
  assert.equal(monthlyBefore.status, 200);
  assert.equal(classWiseBefore.status, 200);

  // Submit partial payment #1 (method omitted -> defaults to cash; idempotency protected)
  const key1 = 'qfc-idemp-part-1';
  const pay1 = await state.accountant.post('/payments', {
    studentId,
    classId,
    paymentDate: firstDate,
    amount: '500.00',
    remarks: 'Monday partial installment',
    idempotencyKey: key1,
  });
  assert.equal(pay1.status, 201, pay1.text);
  assert.equal(pay1.json.payment.amountPaisa, 50000);
  assert.equal(pay1.json.payment.method, 'cash');
  assert.equal(pay1.json.payment.sessionId, state.sessionId);
  assert.equal(pay1.json.payment.enteredByName, 'Ayesha Khan');
  assert.ok(pay1.json.payment.createdAt);
  assert.ok(pay1.json.receipt.receiptNo);

  // Repeat same idempotencyKey -> no duplicate payment created
  const pay1Retry = await state.accountant.post('/payments', {
    studentId,
    classId,
    paymentDate: firstDate,
    amount: '500.00',
    idempotencyKey: key1,
  });
  assert.equal(pay1Retry.status, 200);
  assert.equal(pay1Retry.json.duplicate, true);
  assert.equal(pay1Retry.json.payment.id, pay1.json.payment.id);

  // Submit partial payment #2 on Thursday (or same day with confirmation)
  const pay2 = await state.accountant.post('/payments', {
    studentId,
    classId,
    paymentDate: secondDate,
    amount: '300.00',
    method: 'bank',
    reference: 'SLIP-7788',
    remarks: 'Thursday partial installment',
    idempotencyKey: 'qfc-idemp-part-2',
    confirmDuplicate: true,
  });
  assert.equal(pay2.status, 201, pay2.text);
  assert.notEqual(pay2.json.payment.id, pay1.json.payment.id);
  assert.notEqual(pay2.json.receipt.receiptNo, pay1.json.receipt.receiptNo);

  // Verify student financials and payment history preserve both transactions + collector info
  const finAfter = await state.accountant.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(finAfter.status, 200);
  assert.equal(finAfter.json.financials.paidPaisa, 80000);
  assert.equal(finAfter.json.financials.currentMonthPaidPaisa, 80000);
  assert.equal(
    finAfter.json.financials.outstandingPaisa,
    finAfter.json.financials.expectedPaisa - 80000,
  );

  const ledger = await state.accountant.get(`/students/${studentId}/payments`);
  assert.equal(ledger.status, 200);
  assert.equal(ledger.json.total, 2);
  assert.equal(ledger.json.sumPaisa, 80000);
  assert.ok(ledger.json.rows.every((r) => r.enteredByName === 'Ayesha Khan'));

  // Verify daily, monthly, and class-wise reports updated accurately
  const dailyAfter = await state.admin.get(`/reports/daily?date=${firstDate}`);
  const expectedFirstDayDelta = firstDate === secondDate ? 80000 : 50000;
  assert.equal(
    dailyAfter.json.summary.totalCollectionPaisa,
    dailyBefore.json.summary.totalCollectionPaisa + expectedFirstDayDelta,
  );

  const monthlyAfter = await state.admin.get(`/reports/monthly?month=${state.period}&classId=${classId}`);
  assert.equal(
    monthlyAfter.json.summary.totalCollectionPaisa,
    monthlyBefore.json.summary.totalCollectionPaisa + 80000,
  );
  const studentMonthlyRow = monthlyAfter.json.rows.find((r) => r.studentId === studentId);
  assert.ok(studentMonthlyRow);
  assert.equal(studentMonthlyRow.monthPaidPaisa, 80000);
  assert.equal(studentMonthlyRow.paymentCount, 2);

  const classWiseAfter = await state.admin.get(
    `/reports/class-wise?from=${state.period}-01&to=${state.today}&classId=${classId}`,
  );
  assert.equal(
    classWiseAfter.json.totals.collectionPaisa,
    classWiseBefore.json.totals.collectionPaisa + 80000,
  );
});

/* -------------------------------------------------------------------------- */
/* 33 — Quick Pay Transport: search filter, override priority & quick toggle  */
/* -------------------------------------------------------------------------- */
test('33 · Quick Pay Transport supports transport-only search, custom rates and component balances', async () => {
  const class3Id = state.qfcClass3.id;
  const studentId = state.qfcStudent.id;

  // Class-level transport rule (Rs 1200)
  const classRule = await state.admin.post('/fees/structures', {
    scope: 'class',
    classId: class3Id,
    category: 'transport',
    method: 'monthly',
    amount: '1200.00',
    effectiveFrom: state.period,
    note: 'Class 3 transport fee',
  });
  assert.equal(classRule.status, 201, classRule.text);

  // Initially student has transport disabled -> transportOnly=1 excludes them
  const beforeSearch = await state.accountant.get(
    `/students/autocomplete?classId=${class3Id}&transportOnly=1&search=Ali`,
  );
  assert.equal(beforeSearch.status, 200);
  assert.ok(!beforeSearch.json.rows.some((r) => r.id === studentId));

  // Enable transport with a custom rate (Rs 1500) -> must override class rule (Rs 1200)
  const enabled = await state.admin.put(`/students/${studentId}`, {
    transportEnabled: true,
    transportFee: '1500.00',
  });
  assert.equal(enabled.status, 200, enabled.text);

  const afterSearch = await state.accountant.get(
    `/students/autocomplete?classId=${class3Id}&transportOnly=1&search=Ali`,
  );
  assert.equal(afterSearch.status, 200);
  const found = afterSearch.json.rows.find((r) => r.id === studentId);
  assert.ok(found, 'transport-enabled student must appear under transportOnly=1');
  assert.equal(found.transport_enabled, 1);

  const fin = await state.accountant.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(fin.status, 200, fin.text);
  assert.equal(fin.json.financials.transportConfig.enabled, true);
  assert.equal(fin.json.financials.transportConfig.source, 'student_default');
  assert.equal(fin.json.financials.transportConfig.effectiveRatePaisa, 150000);
  assert.equal(fin.json.financials.transportConfig.defaultRatePaisa, 120000);
  assert.equal(fin.json.financials.currentMonthTransportPaisa, 150000);
  assert.equal(fin.json.financials.transportRemainingPaisa, 150000);

  // Clear custom fee (blank) -> falls back to class transport rule (Rs 1200)
  const resetCustom = await state.admin.put(`/students/${studentId}`, {
    transportEnabled: true,
    transportFee: null,
  });
  assert.equal(resetCustom.status, 200, resetCustom.text);
  assert.equal(resetCustom.json.financials.transportConfig.source, 'class');
  assert.equal(resetCustom.json.financials.transportConfig.effectiveRatePaisa, 120000);
  assert.equal(resetCustom.json.financials.currentMonthTransportPaisa, 120000);
});

/* -------------------------------------------------------------------------- */
/* 34 - Transport fee is strictly opt-in; partial payments count              */
/* -------------------------------------------------------------------------- */
test('34 · Transport fee is strictly opt-in (non-transport excluded) and partial payments count', async () => {
  // Setting an institution default transport fee does NOT charge students who
  // have not opted into transport (strict opt-in).
  const settings = await state.admin.put('/settings', { default_transport_fee_paisa: 50000 });
  assert.equal(settings.status, 200, settings.text);
  assert.equal(settings.json.settings.default_transport_fee_paisa, 50000);

  const created = await state.admin.post('/students', {
    registrationNo: `NOTRANSP-${Date.now()}`,
    name: 'No Transport Partial Kid',
    fatherName: 'Partial Father',
    admissionDate: `${state.period}-01`,
    classId: state.class1.id,
    feeMethod: 'monthly',
    monthlyFee: '2500.00',
    transportEnabled: false,
  });
  assert.equal(created.status, 201, created.text);
  const studentId = created.json.student.id;
  const classId = state.class1.id;

  const before = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(before.status, 200, before.text);
  assert.equal(before.json.financials.transportConfig.enabled, false);
  assert.equal(before.json.financials.transportConfig.appliesToAll, false);
  assert.equal(before.json.financials.transportConfig.source, 'not_applicable');
  assert.equal(before.json.financials.currentMonthTransportPaisa, 0);
  const paidBefore = before.json.financials.paidPaisa;

  const overviewBefore = await state.admin.get(
    `/dashboard/overview?date=${state.today}&month=${state.period}`,
  );
  assert.equal(overviewBefore.status, 200, overviewBefore.text);
  const monthBefore = overviewBefore.json.kpis.monthCollectionPaisa;

  // A partial payment (less than the monthly total) is accepted and counted.
  const payment = await state.admin.post('/payments', {
    studentId,
    classId,
    paymentDate: state.today,
    amount: '1000.00',
    method: 'cash',
    idempotencyKey: `partial-${Date.now()}`,
  });
  assert.equal(payment.status, 201, payment.text);
  assert.equal(payment.json.payment.amountPaisa, 100000);

  const after = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(after.status, 200, after.text);
  assert.equal(after.json.financials.paidPaisa, paidBefore + 100000);
  assert.equal(after.json.financials.currentMonthStatus, 'PARTIAL');

  const overviewAfter = await state.admin.get(
    `/dashboard/overview?date=${state.today}&month=${state.period}`,
  );
  assert.equal(overviewAfter.status, 200, overviewAfter.text);
  assert.equal(overviewAfter.json.kpis.monthCollectionPaisa, monthBefore + 100000);
});

/* -------------------------------------------------------------------------- */
/* 35 - Class-wise report shows remaining fee + payment rows                  */
/* -------------------------------------------------------------------------- */
test('35 · Class-wise report exposes lifetime remaining and individual payment rows', async () => {
  const studentId = state.monthlyStudent.id;
  const classId = state.monthlyStudent.classId;
  const from = `${state.period}-01`;

  const report = await state.admin.get(
    `/reports/class-wise?from=${from}&to=${state.today}&classId=${classId}`,
  );
  assert.equal(report.status, 200, report.text);
  const klass = report.json.classes.find((c) => c.classId === classId);
  assert.ok(klass, 'the class must appear in the report');

  const row = klass.detail.find((d) => d.studentId === studentId);
  assert.ok(row, 'the student must appear in the class detail');
  assert.ok(row.lifetimeExpectedPaisa >= row.expectedPaisa);
  assert.equal(row.outstandingPaisa, Math.max(0, row.lifetimeExpectedPaisa - row.lifetimePaidPaisa));
  assert.ok(Array.isArray(row.payments) && row.payments.length >= 1, 'payment rows must be included');
  const payment = row.payments[0];
  assert.ok(payment.paymentDate);
  assert.ok(payment.transactionNo, 'each payment row has a transaction number');
  assert.ok(payment.amountPaisa > 0, 'each payment row has an amount');
  assert.ok(payment.methodLabel, 'each payment row has a method label');

  // Day-wise and month-wise groupings carry the student's name.
  assert.ok(Array.isArray(report.json.paymentGroups.byDay), 'day-wise groups must be included');
  assert.ok(Array.isArray(report.json.paymentGroups.byMonth), 'month-wise groups must be included');
  assert.ok(report.json.paymentGroups.byDay.length >= 1);
  assert.ok(report.json.paymentGroups.byMonth.length >= 1);
  const dayGroup = report.json.paymentGroups.byDay.find((g) => g.key === state.today) ??
    report.json.paymentGroups.byDay[0];
  assert.ok(dayGroup.rows.some((r) => r.studentName && r.registrationNo));
  assert.ok(dayGroup.amountPaisa > 0);
  assert.ok(dayGroup.rows.every((r) => r.className));
  const monthGroup = report.json.paymentGroups.byMonth.find(
    (g) => g.key === payment.paymentDate.slice(0, 7),
  );
  assert.ok(monthGroup, 'the payment month must have a month-wise group');
  assert.ok(monthGroup.rows.some((r) => r.studentName));

  // Class lifetime totals must equal the sum of the detail rows.
  assert.equal(
    klass.lifetimePaidPaisa,
    klass.detail.reduce((acc, d) => acc + d.lifetimePaidPaisa, 0),
  );
  assert.equal(
    klass.outstandingPaisa,
    klass.detail.reduce((acc, d) => acc + d.outstandingPaisa, 0),
  );

  // The exported workbook and CSV keep the payment rows.
  const csv = await fetchRaw(
    `/reports/class-wise?from=${from}&to=${state.today}&classId=${classId}&format=csv`,
  );
  assert.equal(csv.status, 200);
  const csvText = csv.buffer.toString('utf8');
  assert.ok(csvText.includes('Payment Detail (rows)'));
  assert.ok(csvText.includes('Day-wise Collection'), 'CSV must include the day-wise sheet');
  assert.ok(csvText.includes('Month-wise Collection'), 'CSV must include the month-wise sheet');
  assert.ok(csvText.includes(row.studentName), 'CSV must list the student name');

  const excel = await fetchRaw(
    `/reports/class-wise?from=${from}&to=${state.today}&classId=${classId}&format=excel`,
  );
  assert.equal(excel.status, 200);
  assert.equal(excel.buffer.subarray(0, 2).toString(), 'PK');

  // The workbook must open on the student table (Summary is the last sheet).
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(excel.buffer);
  const sheetNames = wb.worksheets.map((s) => s.name);
  assert.match(sheetNames[0], /Student Detail/, 'first sheet must list the students');
  assert.equal(sheetNames[sheetNames.length - 1], 'Summary', 'Summary must be the last sheet');
  const firstSheetText = [];
  wb.worksheets[0].eachRow((r) => firstSheetText.push(JSON.stringify(r.values)));
  assert.ok(
    firstSheetText.join('\n').includes(row.studentName),
    'the first Excel sheet must show the student name',
  );
});

/* -------------------------------------------------------------------------- */
/* 36 - Missing obligations self-heal for imported/up-to-date students         */
/* -------------------------------------------------------------------------- */
test('36 · Students flagged up to date with no obligations are rebuilt on read', async () => {
  const created = await state.admin.post('/students', {
    registrationNo: `TEST-HEAL-${Date.now()}`,
    name: 'Self Heal Student',
    fatherName: 'Self Heal Father',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
  });
  assert.equal(created.status, 201, created.text);
  const studentId = created.json.student.id;

  const before = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(before.status, 200, before.text);
  assert.ok(before.json.financials.expectedPaisa > 0, 'student must be billed');

  // Simulate the imported state: flagged current, but no obligation rows at all.
  const dbModule = await import('../src/db.js');
  const db = dbModule.getDb();
  await db.run('DELETE FROM fee_obligations WHERE student_id = $1', [studentId]);
  await db.run(
    'UPDATE students SET obligations_stale = 0, obligations_through = $1 WHERE id = $2',
    [state.period, studentId],
  );
  const empty = await db.get(
    'SELECT COUNT(*)::int AS c FROM fee_obligations WHERE student_id = $1',
    [studentId],
  );
  assert.equal(empty.c, 0);

  const after = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
  assert.equal(after.status, 200, after.text);
  assert.ok(after.json.financials.expectedPaisa > 0, 'missing obligations must be rebuilt');
  assert.ok(after.json.financials.outstandingPaisa > 0);
  const rows = await db.all(
    'SELECT period, amount_due_paisa FROM fee_obligations WHERE student_id = $1',
    [studentId],
  );
  assert.ok(rows.length >= 1);
  assert.ok(rows.some((row) => row.period === state.period));
});

/* -------------------------------------------------------------------------- */
/* 37 - Admin-only payment methods (EasyPaisa, Bank Transfer & toggle gating) */
/* -------------------------------------------------------------------------- */
test('37 · Admin-only payment methods control EasyPaisa & Bank Transfer visibility', async () => {
  // Staff / accountant cannot update system settings.
  const forbidden = await state.accountant.put('/settings', {
    default_payment_method: 'bank',
  });
  assert.equal(forbidden.status, 403);

  // Admin disables EasyPaisa -> hidden from active bootstrap methods & blocked on payment creation.
  const disableEasy = await state.admin.put('/settings', {
    payment_methods: [
      { value: 'cash', label: 'Cash', active: true },
      { value: 'bank', label: 'Bank Transfer', active: true },
      { value: 'easypaisa', label: 'EasyPaisa', active: false },
      { value: 'online', label: 'Online', active: true },
      { value: 'other', label: 'Other', active: true },
    ],
    default_payment_method: 'cash',
  });
  assert.equal(disableEasy.status, 200, disableEasy.text);

  const bootHidden = await state.accountant.get('/meta/bootstrap');
  assert.equal(bootHidden.status, 200);
  assert.ok(!bootHidden.json.paymentMethods.some((m) => m.value === 'easypaisa'));

  const blockedPay = await state.accountant.post('/payments', {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '250.00',
    method: 'easypaisa',
    idempotencyKey: `ep-disabled-${Date.now()}`,
  });
  assertError(blockedPay, 422, 'INVALID_METHOD');

  // Admin enables EasyPaisa and sets it active -> visible and accepted on payment entry.
  const enableEasy = await state.admin.put('/settings', {
    payment_methods: [
      { value: 'cash', label: 'Cash', active: true },
      { value: 'bank', label: 'Bank Transfer', active: true },
      { value: 'easypaisa', label: 'EasyPaisa', active: true },
      { value: 'online', label: 'Online', active: true },
      { value: 'other', label: 'Other', active: true },
    ],
  });
  assert.equal(enableEasy.status, 200, enableEasy.text);

  const bootVisible = await state.accountant.get('/meta/bootstrap');
  assert.ok(bootVisible.json.paymentMethods.some((m) => m.value === 'easypaisa'));

  const epPay = await state.accountant.post('/payments', {
    studentId: state.monthlyStudent.id,
    classId: state.monthlyStudent.classId,
    paymentDate: state.today,
    amount: '300.00',
    method: 'easypaisa',
    idempotencyKey: `ep-enabled-${Date.now()}`,
  });
  assert.equal(epPay.status, 201, epPay.text);
  assert.equal(epPay.json.payment.method, 'easypaisa');
  assert.equal(epPay.json.payment.methodLabel, 'EasyPaisa');
  assert.equal(epPay.json.receipt.snapshot.methodLabel, 'EasyPaisa');

  const daily = await state.admin.get(`/reports/daily?date=${state.today}&method=easypaisa`);
  assert.equal(daily.status, 200, daily.text);
  assert.ok(daily.json.rows.some((r) => r.method === 'easypaisa' && r.methodLabel === 'EasyPaisa'));
});

/* -------------------------------------------------------------------------- */
/* 38 - Opt-in transport, 6+ vans, Dashboard vanCards, PDF/Excel omission      */
/* -------------------------------------------------------------------------- */
test('38 · Multi-van transport billing, opt-in exclusion, Dashboard vanCards & export omission', async () => {
  // Accountant cannot create/modify vans.
  const staffCreateVan = await state.accountant.post('/vans', {
    code: 'VAN-99',
    name: 'Unauthorized Van',
  });
  assert.equal(staffCreateVan.status, 403);

  const listVans = await state.admin.get('/vans');
  assert.equal(listVans.status, 200, listVans.text);
  assert.ok(listVans.json.rows.length >= 6, 'at least 6 starter vans should exist');

  const van1 = listVans.json.rows[0];
  const van2 = listVans.json.rows[1];

  const updVan1 = await state.admin.put(`/vans/${van1.id}`, {
    name: 'Route North Van 1',
    driverName: 'Tariq Driver',
    monthlyFee: '1800.00',
  });
  assert.equal(updVan1.status, 200, updVan1.text);
  const updVan2 = await state.admin.put(`/vans/${van2.id}`, {
    name: 'Route South Van 2',
    monthlyFee: '2200.00',
  });
  assert.equal(updVan2.status, 200, updVan2.text);

  // Create two transport students on Van 1 and Van 2, and one non-transport student.
  const s1 = await state.admin.post('/students', {
    registrationNo: `VAN1-${Date.now()}`,
    name: 'Transport Kid One',
    fatherName: 'Father One',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    monthlyFee: '2000.00',
    transportEnabled: true,
    vanId: van1.id,
  });
  assert.equal(s1.status, 201, s1.text);
  assert.equal(s1.json.financials.transportConfig.source, 'van');
  assert.equal(s1.json.financials.currentMonthTransportPaisa, 180000);

  const s2 = await state.admin.post('/students', {
    registrationNo: `VAN2-${Date.now()}`,
    name: 'Transport Kid Two',
    fatherName: 'Father Two',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    monthlyFee: '2000.00',
    transportEnabled: true,
    vanId: van2.id,
  });
  assert.equal(s2.status, 201, s2.text);
  assert.equal(s2.json.financials.currentMonthTransportPaisa, 220000);

  const s3 = await state.admin.post('/students', {
    registrationNo: `NOVAN-${Date.now()}`,
    name: 'Non Transport Kid',
    fatherName: 'Father Three',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    monthlyFee: '2000.00',
    transportEnabled: false,
  });
  assert.equal(s3.status, 201, s3.text);
  assert.equal(s3.json.financials.currentMonthTransportPaisa, 0);

  // Pay full monthly balance for Transport Kid One (tuition + Rs 1800 Van 1 transport).
  const s1Due = (s1.json.financials.currentMonthExpectedPaisa / 100).toFixed(2);
  const pay1 = await state.admin.post('/payments', {
    studentId: s1.json.student.id,
    classId: state.class1.id,
    paymentDate: state.today,
    amount: s1Due,
    method: 'cash',
    idempotencyKey: `van1-pay-${Date.now()}`,
  });
  assert.equal(pay1.status, 201, pay1.text);

  // Pay full tuition (Rs 2000) for Non Transport Kid -> must NOT add to transport or vans.
  const pay3 = await state.admin.post('/payments', {
    studentId: s3.json.student.id,
    classId: state.class1.id,
    paymentDate: state.today,
    amount: '2000.00',
    method: 'cash',
    idempotencyKey: `novan-pay-${Date.now()}`,
  });
  assert.equal(pay3.status, 201, pay3.text);

  const overview = await state.admin.get(`/dashboard/overview?date=${state.today}&month=${state.period}`);
  assert.equal(overview.status, 200, overview.text);
  assert.ok(Array.isArray(overview.json.vanCards));
  const card1 = overview.json.vanCards.find((v) => v.vanId === van1.id);
  const card2 = overview.json.vanCards.find((v) => v.vanId === van2.id);
  assert.ok(card1 && card2);
  assert.ok(card1.studentCount >= 1);
  assert.ok(card1.monthExpectedPaisa >= 180000);
  assert.ok(card1.monthCollectedPaisa >= 180000);
  assert.ok(card2.monthExpectedPaisa >= 220000);

  // Dashboard transport-students list shows every active opted-in student with transport dues.
  assert.ok(Array.isArray(overview.json.transportStudents), 'transportStudents must be a list');
  const ts1 = overview.json.transportStudents.find((row) => row.studentId === s1.json.student.id);
  const ts2 = overview.json.transportStudents.find((row) => row.studentId === s2.json.student.id);
  assert.ok(ts1 && ts2, 'opted-in transport students must be listed');
  assert.equal(ts1.vanId, van1.id);
  assert.equal(ts1.vanName, 'Route North Van 1');
  assert.equal(ts2.vanId, van2.id);
  assert.ok(ts1.monthExpectedPaisa >= 180000);
  assert.ok(ts1.monthCollectedPaisa >= 180000);
  assert.equal(ts1.monthOutstandingPaisa, Math.max(0, ts1.monthExpectedPaisa - ts1.monthCollectedPaisa));
  assert.ok(ts2.monthExpectedPaisa >= 220000);
  assert.ok(ts2.monthOutstandingPaisa >= 220000);
  assert.ok(
    !overview.json.transportStudents.some((row) => row.studentId === s3.json.student.id),
    'students who do not use transport must not be listed',
  );

  // PDF & Excel exports must NOT contain van breakdown sections or van codes.
  const monthlyReport = await state.admin.get(`/reports/monthly?month=${state.period}`);
  assert.equal(monthlyReport.status, 200);
  assert.equal(monthlyReport.json.vanCards, undefined);

  const excel = await fetchRaw(`/reports/monthly?month=${state.period}&format=excel`);
  assert.equal(excel.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(excel.buffer);
  const wbText = wb.worksheets
    .map((ws) => {
      const lines = [];
      ws.eachRow((r) => lines.push(JSON.stringify(r.values)));
      return `${ws.name}:${lines.join(' ')}`;
    })
    .join('\n');
  assert.ok(!wbText.includes('Route North Van 1'), 'Excel export must exclude van breakdowns');
  assert.ok(!wbText.includes('Route South Van 2'), 'Excel export must exclude van breakdowns');

  // Student-directory download includes Transport/Van columns for all filtered students.
  const directory = await state.admin.get(`/reports/students?classId=${state.class1.id}`);
  assert.equal(directory.status, 200, directory.text);
  const directoryRows = directory.json.classes.flatMap((klass) => klass.rows);
  assert.equal(directory.json.totalStudents, directoryRows.length);
  assert.equal(
    directory.json.transportStudents,
    directoryRows.filter((row) => row.transportEnabled).length,
  );
  const dirS1 = directoryRows.find((row) => row.registrationNo === s1.json.student.registration_no);
  const dirS2 = directoryRows.find((row) => row.registrationNo === s2.json.student.registration_no);
  const dirS3 = directoryRows.find((row) => row.registrationNo === s3.json.student.registration_no);
  assert.ok(dirS1 && dirS2 && dirS3, 'student directory must include created students');
  assert.equal(dirS1.transportEnabled, true);
  assert.equal(dirS1.vanId, van1.id);
  assert.equal(dirS1.vanCode, van1.code);
  assert.equal(dirS1.vanName, 'Route North Van 1');
  assert.equal(dirS2.transportEnabled, true);
  assert.equal(dirS2.vanName, 'Route South Van 2');
  assert.equal(dirS3.transportEnabled, false);
  assert.equal(dirS3.vanId, null);
  assert.equal(dirS3.vanCode, null);
  assert.equal(dirS3.vanName, null);

  const transportOnly = await state.admin.get(
    `/reports/students?classId=${state.class1.id}&transportOnly=1`,
  );
  assert.equal(transportOnly.status, 200, transportOnly.text);
  const transportOnlyRows = transportOnly.json.classes.flatMap((klass) => klass.rows);
  assert.ok(transportOnlyRows.length >= 2);
  assert.ok(transportOnlyRows.every((row) => row.transportEnabled === true));
  assert.equal(transportOnly.json.totalStudents, transportOnlyRows.length);
  assert.equal(transportOnly.json.transportStudents, transportOnlyRows.length);
  assert.ok(transportOnlyRows.some((row) => row.registrationNo === s1.json.student.registration_no));
  assert.ok(!transportOnlyRows.some((row) => row.registrationNo === s3.json.student.registration_no));

  const directoryExcel = await fetchRaw(`/reports/students?classId=${state.class1.id}&format=excel`);
  assert.equal(directoryExcel.status, 200);
  const dirWb = new ExcelJS.Workbook();
  await dirWb.xlsx.load(directoryExcel.buffer);
  let checkedDirS1 = false;
  let checkedDirS3 = false;
  for (const ws of dirWb.worksheets) {
    if (ws.name === 'Summary') {
      let summaryTransportValue = null;
      ws.eachRow((row) => {
        row.eachCell((cell, colNumber) => {
          if (cell.text === 'Transport Students') {
            summaryTransportValue = row.getCell(colNumber + 1).text;
          }
        });
      });
      assert.equal(summaryTransportValue, String(directory.json.transportStudents));
      continue;
    }
    const header = ws.getRow(4).values;
    const transportCol = header.indexOf('Transport');
    const vanCol = header.indexOf('Van');
    if (!transportCol || !vanCol) continue;
    ws.eachRow((row, rowNumber) => {
      if (rowNumber <= 4) return;
      const reg = row.getCell(1).text;
      if (reg === s1.json.student.registration_no) {
        checkedDirS1 = true;
        assert.equal(row.getCell(transportCol).text, 'Yes');
        assert.equal(row.getCell(vanCol).text, `${van1.code} · Route North Van 1`);
      }
      if (reg === s3.json.student.registration_no) {
        checkedDirS3 = true;
        assert.equal(row.getCell(transportCol).text, 'No');
        assert.equal(row.getCell(vanCol).text, '—');
      }
    });
  }
  assert.ok(checkedDirS1, 'Excel student directory must show transport/van details');
  assert.ok(checkedDirS3, 'Excel student directory must include non-transport students');
});

/* -------------------------------------------------------------------------- */
/* 39 - Google Auth, ADMIN_GMAIL, 4-Gmail limit & Super Admin approval        */
/* -------------------------------------------------------------------------- */
test('39 · Google Auth enforces ADMIN_GMAIL, 4-Gmail cap & Super Admin approval for 5th+ Gmail', async () => {
  const authMod = await import('../src/auth.js');
  const prevAdminGmail = process.env.ADMIN_GMAIL;
  const prevMaxGoogle = process.env.MAX_GOOGLE_USERS;
  process.env.ADMIN_GMAIL = 'superadmin@school.test';
  process.env.MAX_GOOGLE_USERS = '4';
  authMod.setGoogleTokenVerifier(async (token) => {
    const email = String(token || '').trim().toLowerCase();
    if (!email.includes('@')) return null;
    return {
      sub: `sub-${email}`,
      email,
      email_verified: true,
      name: email.split('@')[0],
    };
  });

  try {
    // 1. Unlisted Gmail receives 403.
    const unlisted = await state.admin.post('/auth/google', {
      credential: 'unlisted@gmail.com',
    });
    assertError(unlisted, 403, 'GOOGLE_EMAIL_NOT_ALLOWED');

    // 2. ADMIN_GMAIL receives full Admin + Super Admin rights.
    const superLogin = await fetch(`${base}/auth/google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: 'superadmin@school.test' }),
    });
    assert.equal(superLogin.status, 200);
    const superData = await superLogin.json();
    assert.equal(superData.user.role, 'admin');
    assert.equal(superData.user.isSuperAdmin, true);
    const superClient = makeClient(superLogin.headers.getSetCookie()[0].split(';')[0]);

    const rolesRes = await superClient.get('/roles');
    assert.equal(rolesRes.status, 200);
    const accountantRole = rolesRes.json.roles.find((r) => r.name === 'accountant');
    assert.ok(accountantRole);

    // 3. Super Admin adds 3 staff Gmails (4 Gmails total including ADMIN_GMAIL -> allowed).
    for (let i = 1; i <= 3; i += 1) {
      const created = await superClient.post('/users', {
        username: `gstaff${i}`,
        fullName: `Google Staff ${i}`,
        email: `staff${i}@gmail.com`,
        roleId: accountantRole.id,
      });
      assert.equal(created.status, 201, created.text);
    }

    // 4. Adding a 5th Gmail WITHOUT Super Admin approval is blocked (422).
    const fifthBlocked = await superClient.post('/users', {
      username: 'gstaff4',
      fullName: 'Google Staff 4',
      email: 'staff4@gmail.com',
      roleId: accountantRole.id,
    });
    assertError(fifthBlocked, 422, 'SUPER_ADMIN_APPROVAL_REQUIRED');

    // Non-super-admin (local admin when ADMIN_GMAIL is set) cannot bypass even with flag.
    const localBypass = await state.admin.post('/users', {
      username: 'gstaff4',
      fullName: 'Google Staff 4',
      email: 'staff4@gmail.com',
      roleId: accountantRole.id,
      superAdminApproved: true,
    });
    assertError(localBypass, 422, 'MAX_GOOGLE_USERS_REACHED');

    // 5. Adding the 5th Gmail WITH Super Admin approval succeeds (201).
    const fifthApproved = await superClient.post('/users', {
      username: 'gstaff4',
      fullName: 'Google Staff 4',
      email: 'staff4@gmail.com',
      roleId: accountantRole.id,
      superAdminApproved: true,
    });
    assert.equal(fifthApproved.status, 201, fifthApproved.text);
    assert.equal(fifthApproved.json.superAdminApproved, true);

    // 6. Staff Gmail signs in and gets day-by-day collection rights, blocked from Settings until granted.
    const staffLogin = await fetch(`${base}/auth/google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: 'staff1@gmail.com' }),
    });
    assert.equal(staffLogin.status, 200);
    const staffClient = makeClient(staffLogin.headers.getSetCookie()[0].split(';')[0]);

    const deniedSettings = await staffClient.put('/settings', { org_name: 'Blocked Edit' });
    assert.equal(deniedSettings.status, 403);

    const allowedCollection = await staffClient.post('/payments', {
      studentId: state.monthlyStudent.id,
      classId: state.monthlyStudent.classId,
      paymentDate: state.today,
      amount: '150.00',
      method: 'cash',
      idempotencyKey: `gstaff-pay-${Date.now()}`,
    });
    assert.equal(allowedCollection.status, 201, allowedCollection.text);

    // Grant settings.manage to accountant -> staff can edit settings -> then restore.
    const origPerms = [...accountantRole.permissions];
    const grantRes = await superClient.put(`/roles/${accountantRole.id}/permissions`, {
      permissions: [...origPerms, 'settings.manage'],
    });
    assert.equal(grantRes.status, 200);
    const grantedSettings = await staffClient.put('/settings', {
      contact_line: '+92 51 9999999',
    });
    assert.equal(grantedSettings.status, 200, grantedSettings.text);
    await superClient.put(`/roles/${accountantRole.id}/permissions`, {
      permissions: origPerms,
    });

    // Deactivate staff4 -> Google login returns 403 ACCOUNT_DISABLED.
    const deact = await superClient.del(`/users/${fifthApproved.json.id}`);
    assert.equal(deact.status, 200);
    const disabledLogin = await superClient.post('/auth/google', {
      credential: 'staff4@gmail.com',
    });
    assertError(disabledLogin, 403, 'ACCOUNT_DISABLED');
  } finally {
    authMod.setGoogleTokenVerifier(null);
    if (prevAdminGmail === undefined) delete process.env.ADMIN_GMAIL;
    else process.env.ADMIN_GMAIL = prevAdminGmail;
    if (prevMaxGoogle === undefined) delete process.env.MAX_GOOGLE_USERS;
    else process.env.MAX_GOOGLE_USERS = prevMaxGoogle;
  }
});

/* -------------------------------------------------------------------------- */
/* 38 - Automatic registration numbers follow the previous registration       */
/* -------------------------------------------------------------------------- */
test('38 - Registration numbers are assigned sequentially in STU### format', async () => {
  const preview = await state.admin.get('/students/next-registration-number');
  assert.equal(preview.status, 200, preview.text);
  const previewNo = preview.json.registrationNo;
  assert.match(previewNo, /^STU\d{3,}$/);

  const basePayload = {
    name: 'Auto Number Student',
    fatherName: 'Auto Father',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
  };
  const created = await state.admin.post('/students', basePayload);
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.student.registration_no, previewNo);

  const nextPreview = await state.admin.get('/students/next-registration-number');
  assert.equal(nextPreview.status, 200, nextPreview.text);
  assert.match(nextPreview.json.registrationNo, /^STU\d{3,}$/);
  const prevSeq = Number(previewNo.replace(/^STU/i, ''));
  const nextSeq = Number(nextPreview.json.registrationNo.replace(/^STU/i, ''));
  assert.equal(nextSeq, prevSeq + 1);

  const concurrent = await Promise.all([
    state.admin.post('/students', basePayload),
    state.admin.post('/students', basePayload),
    state.admin.post('/students', basePayload),
  ]);
  for (const result of concurrent) {
    assert.equal(result.status, 201, result.text);
    assert.match(result.json.student.registration_no, /^STU\d{3,}$/);
  }
  const numbers = concurrent.map((result) => result.json.student.registration_no);
  assert.equal(new Set(numbers).size, 3, 'concurrent registrations must be unique');
});

/* -------------------------------------------------------------------------- */
/* 39 - Repeated failed logins are blocked and can be unlocked by an admin    */
/* -------------------------------------------------------------------------- */
test('39 - Repeated failed logins are temporarily blocked and admin can unlock', async () => {
  const rolesRes = await state.admin.get('/roles');
  const accountantRole = rolesRes.json.roles.find((role) => role.name === 'accountant');
  assert.ok(accountantRole);
  const username = `locktest${Date.now()}`;
  const password = 'LockTestPass123!';
  const created = await state.admin.post('/users', {
    username,
    fullName: 'Lockout Test User',
    password,
    roleId: accountantRole.id,
  });
  assert.equal(created.status, 201, created.text);

  const testIp = '198.51.100.77';
  const attempt = (pw) => fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': testIp },
    body: JSON.stringify({ username, password: pw }),
  });

  for (let i = 0; i < 4; i += 1) {
    const failed = await attempt('WrongPassword!123');
    assert.equal(failed.status, 401, `attempt ${i + 1} should be 401`);
  }
  const fifth = await attempt('WrongPassword!123');
  assert.equal(fifth.status, 429);
  const fifthBody = await fifth.json();
  assert.equal(fifthBody.error.code, 'ACCOUNT_TEMPORARILY_BLOCKED');
  assert.ok(fifthBody.error.retryAfterSeconds > 0);
  assert.ok(fifth.headers.get('retry-after'));

  const blockedCorrect = await attempt(password);
  assert.equal(blockedCorrect.status, 429);
  assert.equal((await blockedCorrect.json()).error.code, 'ACCOUNT_TEMPORARILY_BLOCKED');

  const lockedRes = await state.admin.get('/users/login-lockouts?status=locked');
  assert.equal(lockedRes.status, 200, lockedRes.text);
  const matching = lockedRes.json.rows.filter((row) => row.keyValue === username.toLowerCase());
  assert.ok(matching.length >= 1, 'the targeted username should be locked');
  for (const row of matching) {
    const unlocked = await state.admin.post(`/users/login-lockouts/${row.id}/unlock`);
    assert.equal(unlocked.status, 200, unlocked.text);
  }

  const success = await attempt(password);
  assert.equal(success.status, 200);
  const successBody = await success.json();
  assert.equal(successBody.user.username, username);
});

/* -------------------------------------------------------------------------- */
/* 40 - Backdated payments before the admission date are allowed              */
/* -------------------------------------------------------------------------- */
test('40 - Payment dated before the student admission date is accepted', async () => {
  const registrationNo = `BACKDATED-${Date.now()}`;
  const created = await state.admin.post('/students', {
    registrationNo,
    name: 'Backdated Payment Kid',
    fatherName: 'Backdated Father',
    admissionDate: state.today,
    classId: state.class1.id,
    feeMethod: 'monthly',
    monthlyFee: '2500.00',
    transportEnabled: false,
  });
  assert.equal(created.status, 201, created.text);
  const studentId = created.json.student.id;

  const paymentDate = util.addDays(state.today, -3);
  assert.ok(paymentDate < state.today);

  // A backdated payment (before admission, where no class history exists yet) is
  // accepted under the class the collector selected.
  const paid = await state.admin.post('/payments', {
    studentId,
    classId: state.class1.id,
    paymentDate,
    amount: '500.00',
    method: 'cash',
    remarks: 'Backdated payment recorded before admission',
    idempotencyKey: `scenario-backdated-${Date.now()}`,
  });
  assert.equal(paid.status, 201, paid.text);
  assert.equal(paid.json.payment.paymentDate, paymentDate);
  assert.ok(paid.json.receipt.receiptNo);

  const detail = await state.admin.get(`/students/${studentId}`);
  assert.equal(detail.status, 200, detail.text);
  assert.equal(detail.json.financials.paidPaisa, 50000);

  // Future payment dates remain rejected.
  assertError(
    await state.admin.post('/payments', {
      studentId,
      classId: state.class1.id,
      paymentDate: util.addDays(state.today, 1),
      amount: '500.00',
      method: 'cash',
      idempotencyKey: `scenario-future-${Date.now()}`,
    }),
    422,
    'FUTURE_PAYMENT_DATE',
  );
});

/* -------------------------------------------------------------------------- */
/* 41 - Super Admin can promote Administrators and delegate user management    */
/* -------------------------------------------------------------------------- */
test('41 · Super Admin can promote a member to Administrator and grant users.manage', async () => {
  const prevAdminGmail = process.env.ADMIN_GMAIL;
  delete process.env.ADMIN_GMAIL;
  const createdIds = [];
  let accountantRole = null;
  try {
    const rolesRes = await state.admin.get('/roles');
    assert.equal(rolesRes.status, 200, rolesRes.text);
    accountantRole = rolesRes.json.roles.find((role) => role.name === 'accountant');
    const adminRole = rolesRes.json.roles.find((role) => role.name === 'admin');
    assert.ok(accountantRole && adminRole);
    const originalPermissions = [...accountantRole.permissions];

    const stamp = Date.now();
    const delegateName = `delegate_${stamp}`;
    const targetName = `promote_${stamp}`;
    const password = 'DelegatePass123!';

    const delegate = await state.admin.post('/users', {
      username: delegateName,
      fullName: 'Delegated Manager',
      password,
      roleId: accountantRole.id,
    });
    assert.equal(delegate.status, 201, delegate.text);
    createdIds.push(delegate.json.id);

    const target = await state.admin.post('/users', {
      username: targetName,
      fullName: 'Future Administrator',
      password,
      roleId: accountantRole.id,
    });
    assert.equal(target.status, 201, target.text);
    createdIds.push(target.json.id);

    const delegateLogin = await loginAs(delegateName, password);
    assert.equal(delegateLogin.status, 200);
    const delegateClient = makeClient(delegateLogin.cookie);

    // Without users.manage, a staff member cannot list users or roles.
    assertError(await delegateClient.get('/users'), 403, 'FORBIDDEN');
    assertError(await delegateClient.get('/roles'), 403, 'FORBIDDEN');

    // Super Admin grants users.manage to the role.
    const grant = await state.admin.put(`/roles/${accountantRole.id}/permissions`, {
      permissions: [...originalPermissions, 'users.manage'],
    });
    assert.equal(grant.status, 200, grant.text);
    assert.ok(grant.json.permissions.includes('users.manage'));

    const delegateUsers = await delegateClient.get('/users');
    assert.equal(delegateUsers.status, 200, delegateUsers.text);
    const delegateRoles = await delegateClient.get('/roles');
    assert.equal(delegateRoles.status, 200, delegateRoles.text);

    // Delegated managers can edit ordinary role permissions...
    const delegateEdit = await delegateClient.put(`/roles/${accountantRole.id}/permissions`, {
      permissions: [...originalPermissions, 'users.manage', 'payments.correct'],
    });
    assert.equal(delegateEdit.status, 200, delegateEdit.text);

    // ...but cannot grant/revoke users.manage or assign the Administrator role.
    assertError(
      await delegateClient.put(`/roles/${accountantRole.id}/permissions`, {
        permissions: originalPermissions,
      }),
      403,
      'SUPER_ADMIN_REQUIRED',
    );
    assertError(
      await delegateClient.put(`/users/${target.json.id}`, { roleId: adminRole.id }),
      403,
      'SUPER_ADMIN_REQUIRED',
    );

    // Super Admin restores the role and delegate loses user-management access.
    const restore = await state.admin.put(`/roles/${accountantRole.id}/permissions`, {
      permissions: originalPermissions,
    });
    assert.equal(restore.status, 200, restore.text);
    assertError(await delegateClient.get('/users'), 403, 'FORBIDDEN');

    // With ADMIN_GMAIL configured, a local Administrator who is not the
    // configured Super Admin still cannot assign Administrator or grant users.manage.
    process.env.ADMIN_GMAIL = 'superadmin@school.test';
    assertError(
      await state.admin.put(`/users/${target.json.id}`, { roleId: adminRole.id }),
      403,
      'SUPER_ADMIN_REQUIRED',
    );
    assertError(
      await state.admin.put(`/roles/${accountantRole.id}/permissions`, {
        permissions: [...originalPermissions, 'users.manage'],
      }),
      403,
      'SUPER_ADMIN_REQUIRED',
    );
    delete process.env.ADMIN_GMAIL;

    // Super Admin promotes a member to Administrator -> full write access.
    const promote = await state.admin.put(`/users/${target.json.id}`, { roleId: adminRole.id });
    assert.equal(promote.status, 200, promote.text);
    assert.equal(promote.json.role, 'admin');

    const targetLogin = await loginAs(targetName, password);
    assert.equal(targetLogin.status, 200);
    const targetClient = makeClient(targetLogin.cookie);
    const me = await targetClient.get('/auth/me');
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.user.role, 'admin');
    assert.ok(me.json.user.permissions.includes('users.manage'));
    assert.ok(me.json.user.permissions.includes('payments.reverse'));
    assert.ok(me.json.user.permissions.includes('settings.manage'));
    assert.equal((await targetClient.get('/users')).status, 200);
    assert.equal((await targetClient.get('/roles')).status, 200);

    // Clean up: demote and deactivate the temporary accounts.
    const demote = await state.admin.put(`/users/${target.json.id}`, {
      roleId: accountantRole.id,
      active: false,
    });
    assert.equal(demote.status, 200, demote.text);
  } finally {
    if (prevAdminGmail === undefined) delete process.env.ADMIN_GMAIL;
    else process.env.ADMIN_GMAIL = prevAdminGmail;
    if (accountantRole) {
      const rolesRes = await state.admin.get('/roles');
      const accountant = rolesRes.json?.roles?.find((role) => role.name === 'accountant');
      if (accountant) {
        await state.admin.put(`/users/${createdIds[1] ?? 0}`, { roleId: accountant.id, active: false }).catch(() => { });
      }
    }
    for (const id of createdIds) {
      await state.admin.del(`/users/${id}`).catch(() => { });
    }
  }
});

/* -------------------------------------------------------------------------- */
/* 42 - Super Admin can revert an accidental same-day class change             */
/* -------------------------------------------------------------------------- */
test('42 - Super Admin can revert an accidental same-day class change only to the previous class', async () => {
  const prevAdminGmail = process.env.ADMIN_GMAIL;
  delete process.env.ADMIN_GMAIL;
  try {
    const admissionDate = util.addDays(state.today, -10);
    const created = await state.admin.post('/students', {
      name: 'Revert Test Student',
      fatherName: 'Revert Father',
      admissionDate,
      classId: state.class1.id,
      feeMethod: 'monthly',
      monthlyFee: '2000.00',
      transportEnabled: false,
    });
    assert.equal(created.status, 201, created.text);
    const studentId = created.json.student.id;

    // A normal class change effective today succeeds when the current class
    // started on an earlier date.
    const changed = await state.admin.put(`/students/${studentId}`, {
      classId: state.class2.id,
      classEffectiveDate: state.today,
      reason: 'Accidental class change',
    });
    assert.equal(changed.status, 200, changed.text);

    let detail = await state.admin.get(`/students/${studentId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.json.student.classId, state.class2.id);
    assert.equal(detail.json.classHistory.length, 2);
    let openEntry = detail.json.classHistory.find((entry) => !entry.endDate);
    const previousEntry = detail.json.classHistory.find((entry) => entry.endDate === state.today);
    assert.ok(openEntry && previousEntry);
    assert.equal(openEntry.classId, state.class2.id);
    assert.equal(openEntry.startDate, state.today);
    assert.equal(previousEntry.classId, state.class1.id);
    assert.equal(previousEntry.endDate, state.today);

    // Staff with students.manage but without Super Admin rights cannot revert,
    // either through the student edit or the transfer endpoint.
    assertError(
      await state.accountant.put(`/students/${studentId}`, {
        classId: state.class1.id,
        classEffectiveDate: state.today,
      }),
      422,
      'INVALID_TRANSFER_DATE',
    );
    assertError(
      await state.accountant.post(`/students/${studentId}/transfer`, {
        classId: state.class1.id,
        date: state.today,
        reason: 'Attempted staff revert',
      }),
      422,
      'INVALID_TRANSFER_DATE',
    );

    // An Administrator who is not the configured Super Admin cannot revert.
    process.env.ADMIN_GMAIL = 'superadmin@school.test';
    assertError(
      await state.admin.put(`/students/${studentId}`, {
        classId: state.class1.id,
        classEffectiveDate: state.today,
        reason: 'Attempted non-super-admin revert',
      }),
      422,
      'INVALID_TRANSFER_DATE',
    );
    delete process.env.ADMIN_GMAIL;

    // Even the Super Admin cannot move to a class other than the immediately
    // previous class on the same day.
    assertError(
      await state.admin.put(`/students/${studentId}`, {
        classId: state.class9.id,
        classEffectiveDate: state.today,
        reason: 'Not the previous class',
      }),
      422,
      'INVALID_TRANSFER_DATE',
    );

    // Super Admin reverts the same-day change back to the previous class.
    const reverted = await state.admin.put(`/students/${studentId}`, {
      classId: state.class1.id,
      classEffectiveDate: state.today,
      reason: 'Undo accidental class change',
    });
    assert.equal(reverted.status, 200, reverted.text);

    detail = await state.admin.get(`/students/${studentId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.json.student.classId, state.class1.id);
    assert.equal(detail.json.classHistory.length, 1);
    assert.equal(detail.json.classHistory[0].classId, state.class1.id);
    assert.equal(detail.json.classHistory[0].startDate, admissionDate);
    assert.equal(detail.json.classHistory[0].endDate, null);
    const enrollment = detail.json.enrollments.find((entry) => entry.status === 'enrolled');
    assert.ok(enrollment, 'revert should keep an enrolled session row');
    assert.equal(enrollment.classId, state.class1.id);

    const audit = await state.admin.get(
      `/audit?action=student.class_revert&entityId=${studentId}`,
    );
    assert.equal(audit.status, 200, audit.text);
    assert.equal(audit.json.rows.length, 1);
    assert.equal(audit.json.rows[0].oldValues.classId, state.class2.id);
    assert.equal(audit.json.rows[0].newValues.classId, state.class1.id);
    assert.equal(audit.json.rows[0].reason, 'Undo accidental class change');

    // The transfer endpoint follows the same revert rules.
    const changedAgain = await state.admin.post(`/students/${studentId}/transfer`, {
      classId: state.class2.id,
      date: state.today,
      reason: 'Second accidental class change',
    });
    assert.equal(changedAgain.status, 200, changedAgain.text);
    const revertedViaTransfer = await state.admin.post(`/students/${studentId}/transfer`, {
      classId: state.class1.id,
      date: state.today,
      reason: 'Undo via transfer endpoint',
    });
    assert.equal(revertedViaTransfer.status, 200, revertedViaTransfer.text);

    detail = await state.admin.get(`/students/${studentId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.json.student.classId, state.class1.id);
    assert.equal(detail.json.classHistory.length, 1);
    assert.equal(detail.json.classHistory[0].classId, state.class1.id);
    assert.equal(detail.json.classHistory[0].startDate, admissionDate);
    assert.equal(detail.json.classHistory[0].endDate, null);
  } finally {
    if (prevAdminGmail === undefined) delete process.env.ADMIN_GMAIL;
    else process.env.ADMIN_GMAIL = prevAdminGmail;
  }
});

/* -------------------------------------------------------------------------- */
/* 43 - Disabling transport waives unpaid historical transport, keeps paid    */
/* -------------------------------------------------------------------------- */
test('43 · Disabling transport waives only unpaid transport and preserves paid portions', async () => {
  const { getDb } = await import('../src/db.js');
  const db = getDb();
  const twoMonthsBack = util.addMonths(state.period, -2);
  const previousPeriod = util.addMonths(state.period, -1);
  const admissionDate = util.monthStart(twoMonthsBack);
  const historicalPeriods = [twoMonthsBack, previousPeriod];
  const stamp = Date.now();
  const createStudent = async (label, extra = {}) => {
    const created = await state.admin.post('/students', {
      registrationNo: `WAIVE-${label}-${stamp}`,
      name: `Waiver ${label} Student`,
      fatherName: 'Waiver Father',
      admissionDate,
      classId: state.class1.id,
      feeMethod: 'monthly',
      transportEnabled: true,
      transportFee: '800.00',
      ...extra,
    });
    assert.equal(created.status, 201, created.text);
    return created;
  };
  const makeLegacyDisabled = async (studentId) => {
    await db.run('UPDATE students SET transport_enabled = 0 WHERE id = $1', [studentId]);
    await db.run(
      `INSERT INTO student_transport_history
         (student_id, effective_period, enabled, van_id, fee_paisa, reason, created_by, created_at)
       VALUES ($1, '0000-01', 1, NULL, 80000, 'Previous transport configuration', NULL, $2)
       ON CONFLICT (student_id, effective_period) DO NOTHING`,
      [studentId, util.nowIso()],
    );
    await db.run(
      `INSERT INTO student_transport_history
         (student_id, effective_period, enabled, van_id, fee_paisa, reason, created_by, created_at)
       VALUES ($1, $2, 0, NULL, 80000, 'Legacy transport disable', NULL, $3)
       ON CONFLICT (student_id, effective_period) DO UPDATE SET
         enabled = excluded.enabled, fee_paisa = excluded.fee_paisa`,
      [studentId, state.period, util.nowIso()],
    );
  };

  try {
    await state.admin.put('/settings', { tuition_fee_enabled: false, other_fee_enabled: false });

    // (a) STU227 reproduction: non-transport student with no payments.
    const noPay = await createStudent('NOPAY');
    const noPayId = noPay.json.student.id;
    let fin = await state.admin.get(`/students/${noPayId}/financials?date=${state.today}`);
    assert.equal(fin.status, 200, fin.text);
    assert.equal(fin.json.financials.expectedPaisa, 240000);
    assert.equal(fin.json.financials.outstandingPaisa, 240000);
    assert.equal(fin.json.financials.transportRemainingPaisa, 240000);

    const disabled = await state.admin.put(`/students/${noPayId}`, {
      transportEnabled: false,
      reason: 'Student no longer uses transport',
    });
    assert.equal(disabled.status, 200, disabled.text);
    assert.equal(disabled.json.financials.expectedPaisa, 0);
    assert.equal(disabled.json.financials.outstandingPaisa, 0);
    assert.equal(disabled.json.financials.paidPaisa, 0);
    assert.equal(disabled.json.financials.transportRemainingPaisa, 0);
    assert.equal(disabled.json.financials.status, 'NO_DUES');
    assert.equal(disabled.json.financials.transportConfig.enabled, false);

    const noPayRows = await db.all(
      `SELECT period, amount_due_paisa, transport_paisa, detail
       FROM fee_obligations WHERE student_id = $1 ORDER BY period`,
      [noPayId],
    );
    for (const period of historicalPeriods) {
      const row = noPayRows.find((item) => item.period === period);
      assert.ok(row, `historical obligation ${period} must be retained`);
      assert.equal(row.amount_due_paisa, 0);
      assert.equal(row.transport_paisa, 0);
      const detail = JSON.parse(row.detail);
      assert.equal(detail.transport.grossPaisa, 0);
      assert.equal(detail.transport.waivedUnpaidPaisa, 80000);
    }

    const list = await state.admin.get(
      `/students?search=${encodeURIComponent(noPay.json.student.registration_no)}&pageSize=10`,
    );
    assert.equal(list.status, 200, list.text);
    const listRow = list.json.rows.find((row) => row.id === noPayId);
    assert.ok(listRow);
    assert.equal(listRow.expectedPaisa, 0);
    assert.equal(listRow.outstandingPaisa, 0);
    assert.equal(listRow.feeStatus, 'NO_DUES');

    const statement = await state.admin.get(`/students/${noPayId}`);
    assert.equal(statement.status, 200, statement.text);
    assert.equal(statement.json.financials.outstandingPaisa, 0);
    assert.ok(
      statement.json.obligations.every(
        (o) => o.amountPaisa === 0 && (o.transportPaisa ?? 0) === 0,
      ),
    );

    // Re-enabling transport starts fresh for the current month only.
    const reenabled = await state.admin.put(`/students/${noPayId}`, {
      transportEnabled: true,
      transportFee: '800.00',
    });
    assert.equal(reenabled.status, 200, reenabled.text);
    assert.equal(reenabled.json.financials.expectedPaisa, 80000);
    assert.equal(reenabled.json.financials.outstandingPaisa, 80000);
    assert.equal(reenabled.json.financials.currentMonthTransportPaisa, 80000);
    const afterReenableRows = await db.all(
      'SELECT period, amount_due_paisa, transport_paisa FROM fee_obligations WHERE student_id = $1 ORDER BY period',
      [noPayId],
    );
    for (const period of historicalPeriods) {
      const row = afterReenableRows.find((item) => item.period === period);
      assert.ok(row);
      assert.equal(row.amount_due_paisa, 0);
      assert.equal(row.transport_paisa, 0);
    }
    const currentRow = afterReenableRows.find((item) => item.period === state.period);
    assert.ok(currentRow);
    assert.equal(currentRow.amount_due_paisa, 80000);
    assert.equal(currentRow.transport_paisa, 80000);

    // (b) Partially paid transport is preserved to avoid false overpayment/advance.
    const partial = await createStudent('PARTIAL');
    const partialId = partial.json.student.id;
    const payPartial = await state.admin.post('/payments', {
      studentId: partialId,
      classId: state.class1.id,
      paymentDate: state.today,
      amount: '200.00',
      method: 'cash',
      idempotencyKey: `waive-partial-${stamp}`,
    });
    assert.equal(payPartial.status, 201, payPartial.text);
    const partialDisabled = await state.admin.put(`/students/${partialId}`, {
      transportEnabled: false,
      reason: 'Student no longer uses transport',
    });
    assert.equal(partialDisabled.status, 200, partialDisabled.text);
    assert.equal(partialDisabled.json.financials.expectedPaisa, 20000);
    assert.equal(partialDisabled.json.financials.paidPaisa, 20000);
    assert.equal(partialDisabled.json.financials.outstandingPaisa, 0);
    assert.equal(partialDisabled.json.financials.overpaidPaisa, 0);
    assert.equal(partialDisabled.json.financials.advancePaisa, 0);
    assert.equal(partialDisabled.json.financials.transportRemainingPaisa, 0);
    assert.equal(partialDisabled.json.financials.status, 'PAID');
    const partialRows = await db.all(
      `SELECT period, amount_due_paisa, transport_paisa, detail
       FROM fee_obligations WHERE student_id = $1 ORDER BY period`,
      [partialId],
    );
    const firstPartial = partialRows.find((item) => item.period === historicalPeriods[0]);
    assert.ok(firstPartial);
    assert.equal(firstPartial.amount_due_paisa, 20000);
    assert.equal(firstPartial.transport_paisa, 20000);
    const firstPartialDetail = JSON.parse(firstPartial.detail);
    assert.equal(firstPartialDetail.transport.grossPaisa, 20000);
    assert.equal(firstPartialDetail.transport.waivedUnpaidPaisa, 60000);
    const secondPartial = partialRows.find((item) => item.period === historicalPeriods[1]);
    assert.ok(secondPartial);
    assert.equal(secondPartial.amount_due_paisa, 0);
    assert.equal(secondPartial.transport_paisa, 0);

    // (c) Legacy disabled rows are reconciled on read without any PUT.
    const legacySingle = await createStudent('LEGACY1');
    const legacySingleId = legacySingle.json.student.id;
    await makeLegacyDisabled(legacySingleId);
    fin = await state.admin.get(`/students/${legacySingleId}/financials?date=${state.today}`);
    assert.equal(fin.status, 200, fin.text);
    assert.equal(fin.json.financials.expectedPaisa, 0);
    assert.equal(fin.json.financials.outstandingPaisa, 0);
    assert.equal(fin.json.financials.transportRemainingPaisa, 0);

    const legacyBulk = await createStudent('LEGACY2');
    const legacyBulkId = legacyBulk.json.student.id;
    await makeLegacyDisabled(legacyBulkId);
    const bulkList = await state.admin.get(
      `/students?search=${encodeURIComponent(legacyBulk.json.student.registration_no)}&pageSize=10`,
    );
    assert.equal(bulkList.status, 200, bulkList.text);
    const bulkRow = bulkList.json.rows.find((row) => row.id === legacyBulkId);
    assert.ok(bulkRow);
    assert.equal(bulkRow.expectedPaisa, 0);
    assert.equal(bulkRow.outstandingPaisa, 0);
    assert.equal(bulkRow.feeStatus, 'NO_DUES');
    const legacyBulkRows = await db.all(
      'SELECT amount_due_paisa, transport_paisa FROM fee_obligations WHERE student_id = $1',
      [legacyBulkId],
    );
    assert.ok(legacyBulkRows.length > 0);
    assert.ok(
      legacyBulkRows.every((row) => row.amount_due_paisa === 0 && row.transport_paisa === 0),
    );

    // (d) Tuition remains payable and only transport is waived.
    await state.admin.put('/settings', { tuition_fee_enabled: true, other_fee_enabled: true });
    const mixed = await createStudent('MIXED');
    const mixedId = mixed.json.student.id;
    const mixedInitial = await state.admin.get(`/students/${mixedId}/financials?date=${state.today}`);
    assert.equal(mixedInitial.status, 200, mixedInitial.text);
    assert.equal(mixedInitial.json.financials.expectedPaisa, 990000);
    const payMixed = await state.admin.post('/payments', {
      studentId: mixedId,
      classId: state.class1.id,
      paymentDate: state.today,
      amount: '3000.00',
      method: 'cash',
      idempotencyKey: `waive-mixed-${stamp}`,
    });
    assert.equal(payMixed.status, 201, payMixed.text);
    const mixedDisabled = await state.admin.put(`/students/${mixedId}`, {
      transportEnabled: false,
      reason: 'Student no longer uses transport',
    });
    assert.equal(mixedDisabled.status, 200, mixedDisabled.text);
    assert.equal(mixedDisabled.json.financials.expectedPaisa, 800000);
    assert.equal(mixedDisabled.json.financials.paidPaisa, 300000);
    assert.equal(mixedDisabled.json.financials.outstandingPaisa, 500000);
    assert.equal(mixedDisabled.json.financials.overpaidPaisa, 0);
    assert.equal(mixedDisabled.json.financials.advancePaisa, 0);
    assert.equal(mixedDisabled.json.financials.transportPaisa, 50000);
    assert.equal(mixedDisabled.json.financials.transportRemainingPaisa, 0);
    assert.equal(mixedDisabled.json.financials.status, 'PARTIAL');
    const mixedRows = await db.all(
      `SELECT period, amount_due_paisa, tuition_paisa, transport_paisa, detail
       FROM fee_obligations WHERE student_id = $1 ORDER BY period`,
      [mixedId],
    );
    const firstMixed = mixedRows.find((item) => item.period === historicalPeriods[0]);
    const secondMixed = mixedRows.find((item) => item.period === historicalPeriods[1]);
    assert.ok(firstMixed && secondMixed);
    assert.equal(firstMixed.tuition_paisa, 250000);
    assert.equal(firstMixed.transport_paisa, 50000);
    assert.equal(firstMixed.amount_due_paisa, 300000);
    const firstMixedDetail = JSON.parse(firstMixed.detail);
    assert.equal(firstMixedDetail.transport.grossPaisa, 50000);
    assert.equal(firstMixedDetail.transport.waivedUnpaidPaisa, 30000);
    assert.equal(secondMixed.tuition_paisa, 250000);
    assert.equal(secondMixed.transport_paisa, 0);
    assert.equal(secondMixed.amount_due_paisa, 250000);

    const mixedReenabled = await state.admin.put(`/students/${mixedId}`, {
      transportEnabled: true,
      transportFee: '800.00',
    });
    assert.equal(mixedReenabled.status, 200, mixedReenabled.text);
    assert.equal(mixedReenabled.json.financials.expectedPaisa, 880000);
    assert.equal(mixedReenabled.json.financials.outstandingPaisa, 580000);
    assert.equal(mixedReenabled.json.financials.currentMonthTransportPaisa, 80000);
    const mixedAfterRows = await db.all(
      'SELECT period, transport_paisa, amount_due_paisa FROM fee_obligations WHERE student_id = $1 ORDER BY period',
      [mixedId],
    );
    assert.equal(
      mixedAfterRows.find((item) => item.period === historicalPeriods[0]).transport_paisa,
      50000,
    );
    assert.equal(
      mixedAfterRows.find((item) => item.period === historicalPeriods[1]).transport_paisa,
      0,
    );
    assert.equal(
      mixedAfterRows.find((item) => item.period === state.period).transport_paisa,
      80000,
    );
  } finally {
    await state.admin.put('/settings', { tuition_fee_enabled: true, other_fee_enabled: true });
  }
});

test('dashboard expected and outstanding exclude inactive students with all fee categories enabled', async () => {
  await state.admin.put('/settings', { tuition_fee_enabled: true, other_fee_enabled: true });
  let studentId = null;
  try {
    const created = await state.admin.post('/students', {
      registrationNo: `DASH-INACTIVE-${Date.now()}`,
      name: 'Dashboard Inactive Cohort Student',
      fatherName: 'Dashboard Father',
      admissionDate: `${state.period}-01`,
      classId: state.class1.id,
      feeMethod: 'monthly',
      transportEnabled: true,
      transportFee: '800.00',
    });
    assert.equal(created.status, 201, created.text);
    studentId = created.json.student.id;

    const payment = await state.admin.post('/payments', {
      studentId,
      classId: state.class1.id,
      paymentDate: state.today,
      amount: '600.00',
      idempotencyKey: `dash-inactive-${Date.now()}`,
    });
    assert.equal(payment.status, 201, payment.text);

    const dashboardUrl = `/dashboard/overview?date=${state.today}&month=${state.period}`;
    const monthlyUrl = `/reports/monthly?month=${state.period}`;
    const [dashboardBefore, monthlyBefore] = await Promise.all([
      state.admin.get(dashboardUrl),
      state.admin.get(monthlyUrl),
    ]);
    assert.equal(dashboardBefore.status, 200, dashboardBefore.text);
    assert.equal(monthlyBefore.status, 200, monthlyBefore.text);

    const deactivated = await state.admin.post(`/students/${studentId}/status`, {
      status: 'inactive',
      date: state.today,
      reason: 'Dashboard cohort regression',
    });
    assert.equal(deactivated.status, 200, deactivated.text);

    const [dashboardAfter, monthlyAfter] = await Promise.all([
      state.admin.get(dashboardUrl),
      state.admin.get(monthlyUrl),
    ]);
    assert.equal(dashboardAfter.status, 200, dashboardAfter.text);
    assert.equal(monthlyAfter.status, 200, monthlyAfter.text);

    const { getDb } = await import('../src/db.js');
    const db = getDb();
    const activeExpected = await db.get(
      `SELECT COALESCE(SUM(o.amount_due_paisa), 0) AS total
       FROM fee_obligations o JOIN students s ON s.id = o.student_id
       WHERE o.period = $1 AND s.status = 'active'`,
      [state.period],
    );
    assert.equal(dashboardAfter.json.kpis.monthExpectedPaisa, Number(activeExpected.total));
    assert.ok(dashboardAfter.json.kpis.monthExpectedPaisa < dashboardBefore.json.kpis.monthExpectedPaisa);
    assert.ok(dashboardAfter.json.kpis.outstandingPaisa < dashboardBefore.json.kpis.outstandingPaisa);
    assert.equal(
      dashboardAfter.json.kpis.monthCollectionPaisa,
      dashboardBefore.json.kpis.monthCollectionPaisa,
    );
    const inactiveRow = monthlyAfter.json.rows.find((item) => item.studentId === studentId);
    assert.ok(inactiveRow);
    assert.equal(inactiveRow.duesEligible, false);
    assert.equal(dashboardAfter.json.kpis.monthExpectedPaisa, monthlyAfter.json.summary.totalExpectedPaisa);
    assert.equal(dashboardAfter.json.kpis.outstandingPaisa, monthlyAfter.json.summary.monthOutstandingPaisa);
  } finally {
    if (studentId) {
      await state.admin.post(`/students/${studentId}/status`, {
        status: 'active',
        date: state.today,
        reason: 'Restore dashboard cohort fixture',
      });
    }
  }
});

/* -------------------------------------------------------------------------- */
/* 44 - Default transport fee comes from admin settings and updates dues      */
/* -------------------------------------------------------------------------- */
test('44 - Default transport fee comes from admin settings and updates expected dues', async () => {
  const { getDb } = await import('../src/db.js');
  const db = getDb();
  const settingsBefore = await state.admin.get('/settings');
  assert.equal(settingsBefore.status, 200, settingsBefore.text);
  const original = {
    default_transport_fee_paisa: settingsBefore.json.settings.default_transport_fee_paisa,
    tuition_fee_enabled: settingsBefore.json.settings.tuition_fee_enabled,
    other_fee_enabled: settingsBefore.json.settings.other_fee_enabled,
  };

  try {
    const first = await state.admin.put('/settings', {
      tuition_fee_enabled: false,
      other_fee_enabled: false,
      default_transport_fee_paisa: 60000,
    });
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.settings.default_transport_fee_paisa, 60000);

    const created = await state.admin.post('/students', {
      registrationNo: `DEFAULT-FEE-${Date.now()}`,
      name: 'Admin Default Fee Student',
      fatherName: 'Settings Father',
      admissionDate: `${state.period}-01`,
      classId: state.class2.id,
      feeMethod: 'monthly',
      transportEnabled: true,
    });
    assert.equal(created.status, 201, created.text);
    const studentId = created.json.student.id;

    let fin = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
    assert.equal(fin.status, 200, fin.text);
    assert.equal(fin.json.financials.transportConfig.source, 'institution_default');
    assert.equal(fin.json.financials.transportConfig.defaultRatePaisa, 60000);
    assert.equal(fin.json.financials.transportConfig.effectiveRatePaisa, 60000);
    assert.equal(fin.json.financials.currentMonthTransportPaisa, 60000);
    assert.equal(fin.json.financials.expectedPaisa, 60000);

    const monthlyBefore = await state.admin.get(`/reports/monthly?month=${state.period}`);
    const sessionBefore = await state.admin.get(`/sessions/${state.sessionId}`);
    const sessionReportBefore = await state.admin.get(`/sessions/${state.sessionId}/report`);
    for (const response of [monthlyBefore, sessionBefore, sessionReportBefore]) {
      assert.equal(response.status, 200, response.text);
    }

    // Updating the dashboard setting must flow through obligations and reports,
    // never a hardcoded default rate.
    const second = await state.admin.put('/settings', { default_transport_fee_paisa: 75000 });
    assert.equal(second.status, 200, second.text);
    assert.equal(second.json.settings.default_transport_fee_paisa, 75000);

    fin = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
    assert.equal(fin.status, 200, fin.text);
    assert.equal(fin.json.financials.transportConfig.source, 'institution_default');
    assert.equal(fin.json.financials.transportConfig.defaultRatePaisa, 75000);
    assert.equal(fin.json.financials.transportConfig.effectiveRatePaisa, 75000);
    assert.equal(fin.json.financials.currentMonthTransportPaisa, 75000);
    assert.equal(fin.json.financials.expectedPaisa, 75000);

    const monthlyAfter = await state.admin.get(`/reports/monthly?month=${state.period}`);
    assert.equal(monthlyAfter.status, 200, monthlyAfter.text);
    const monthlyRow = monthlyAfter.json.rows.find((row) => row.studentId === studentId);
    assert.ok(monthlyRow);
    assert.equal(monthlyRow.monthExpectedPaisa, 75000);
    assert.equal(
      monthlyAfter.json.summary.totalExpectedPaisa,
      monthlyBefore.json.summary.totalExpectedPaisa + 15000,
    );

    const sessionAfter = await state.admin.get(`/sessions/${state.sessionId}`);
    const sessionReportAfter = await state.admin.get(`/sessions/${state.sessionId}/report`);
    assert.equal(sessionAfter.status, 200, sessionAfter.text);
    assert.equal(sessionReportAfter.status, 200, sessionReportAfter.text);
    assert.equal(sessionAfter.json.money.expectedPaisa, sessionBefore.json.money.expectedPaisa + 15000);
    assert.equal(sessionReportAfter.json.money.expectedPaisa, sessionReportBefore.json.money.expectedPaisa + 15000);
    assert.equal(sum(sessionReportAfter.json.months, 'expectedPaisa'), sessionReportAfter.json.money.expectedPaisa);

    const obligation = await db.get(
      'SELECT amount_due_paisa, transport_paisa, detail FROM fee_obligations WHERE student_id = $1 AND period = $2',
      [studentId, state.period],
    );
    assert.ok(obligation);
    assert.equal(obligation.amount_due_paisa, 75000);
    assert.equal(obligation.transport_paisa, 75000);
    const detail = JSON.parse(obligation.detail);
    assert.equal(detail.transport.source, 'institution_default');
    assert.equal(detail.transport.ratePaisa, 75000);
  } finally {
    const restored = await state.admin.put('/settings', original);
    assert.equal(restored.status, 200, restored.text);
  }
});

/* -------------------------------------------------------------------------- */
/* 45 - Transport default impact preview, effective month & bulk apply        */
/* -------------------------------------------------------------------------- */
test('45 - Transport default impact preview, effective month and bulk apply', async () => {
  const before = await state.admin.get('/settings');
  assert.equal(before.status, 200, before.text);
  const original = {
    default_transport_fee_paisa: before.json.settings.default_transport_fee_paisa,
    default_transport_effective_from: before.json.settings.default_transport_effective_from || '',
    tuition_fee_enabled: before.json.settings.tuition_fee_enabled,
    other_fee_enabled: before.json.settings.other_fee_enabled,
  };

  let customStudentId = null;
  let defaultStudentId = null;
  try {
    const saved = await state.admin.put('/settings', {
      tuition_fee_enabled: false,
      other_fee_enabled: false,
      default_transport_fee_paisa: 70000,
      default_transport_effective_from: state.period,
    });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.json.settings.default_transport_effective_from, state.period);

    const defCreated = await state.admin.post('/students', {
      registrationNo: `DEF-IMP-${Date.now()}`,
      name: 'Impact Default Student',
      fatherName: 'Impact Father',
      admissionDate: `${state.period}-01`,
      classId: state.class2.id,
      feeMethod: 'monthly',
      transportEnabled: true,
    });
    assert.equal(defCreated.status, 201, defCreated.text);
    defaultStudentId = defCreated.json.student.id;

    const custCreated = await state.admin.post('/students', {
      registrationNo: `CUS-IMP-${Date.now()}`,
      name: 'Impact Custom Student',
      fatherName: 'Impact Father',
      admissionDate: `${state.period}-01`,
      classId: state.class2.id,
      feeMethod: 'monthly',
      transportEnabled: true,
      transportFee: '950.00',
    });
    assert.equal(custCreated.status, 201, custCreated.text);
    customStudentId = custCreated.json.student.id;

    const impactBefore = await state.admin.get(
      `/settings/transport-default-impact?month=${state.period}`,
    );
    assert.equal(impactBefore.status, 200, impactBefore.text);
    assert.equal(impactBefore.json.effectiveForMonth, true);
    assert.ok(impactBefore.json.affectedCount >= 1);
    assert.ok(impactBefore.json.overriddenCounts.studentCustom >= 1);

    const applied = await state.admin.post('/settings/transport-default/apply', {
      confirm: true,
      effectiveFrom: state.period,
    });
    assert.equal(applied.status, 200, applied.text);
    assert.ok(applied.json.updatedStudents >= 1);
    assert.equal(applied.json.impact.overriddenCounts.studentCustom, 0);

    const customFin = await state.admin.get(`/students/${customStudentId}/financials?date=${state.today}`);
    assert.equal(customFin.status, 200, customFin.text);
    assert.equal(customFin.json.financials.transportConfig.source, 'institution_default');
    assert.equal(customFin.json.financials.currentMonthTransportPaisa, 70000);

    const zeroed = await state.admin.put('/settings', { default_transport_fee_paisa: 0 });
    assert.equal(zeroed.status, 200, zeroed.text);
    assert.equal(zeroed.json.settings.default_transport_effective_from, '');
  } finally {
    if (defaultStudentId) {
      await state.admin.post(`/students/${defaultStudentId}/status`, {
        status: 'inactive',
        date: state.today,
        reason: 'cleanup',
      });
    }
    if (customStudentId) {
      await state.admin.post(`/students/${customStudentId}/status`, {
        status: 'inactive',
        date: state.today,
        reason: 'cleanup',
      });
    }
    const restored = await state.admin.put('/settings', original);
    assert.equal(restored.status, 200, restored.text);
  }
});

/* -------------------------------------------------------------------------- */
/* 46 - Effective-dated institution default transport rates                   */
/* -------------------------------------------------------------------------- */
test('46 - Default transport fee can be scheduled by month and deleted', async () => {
  const { getDb } = await import('../src/db.js');
  const { feeComponentsFor } = await import('../src/services/contributions.js');
  const db = getDb();
  const before = await state.admin.get('/settings');
  assert.equal(before.status, 200, before.text);
  const original = {
    default_transport_fee_paisa: before.json.settings.default_transport_fee_paisa,
    default_transport_effective_from: before.json.settings.default_transport_effective_from || '',
    tuition_fee_enabled: before.json.settings.tuition_fee_enabled,
    other_fee_enabled: before.json.settings.other_fee_enabled,
  };
  const nextPeriod = util.addMonths(state.period, 1);
  const monthAfterNext = util.addMonths(state.period, 2);
  let studentId = null;

  try {
    const savedCurrent = await state.admin.put('/settings', {
      tuition_fee_enabled: false,
      other_fee_enabled: false,
      default_transport_fee_paisa: 70000,
      default_transport_effective_from: state.period,
    });
    assert.equal(savedCurrent.status, 200, savedCurrent.text);
    assert.equal(savedCurrent.json.settings.default_transport_current_fee_paisa, 70000);

    const savedNext = await state.admin.put('/settings', {
      default_transport_fee_paisa: 85000,
      default_transport_effective_from: nextPeriod,
    });
    assert.equal(savedNext.status, 200, savedNext.text);
    assert.equal(savedNext.json.settings.default_transport_fee_paisa, 85000);
    assert.equal(savedNext.json.settings.default_transport_effective_from, nextPeriod);
    assert.equal(savedNext.json.settings.default_transport_current_fee_paisa, 70000);
    assert.ok(
      savedNext.json.settings.default_transport_rates.some(
        (rate) => rate.effectiveFrom === state.period && rate.amountPaisa === 70000,
      ),
    );
    assert.ok(
      savedNext.json.settings.default_transport_rates.some(
        (rate) => rate.effectiveFrom === nextPeriod && rate.amountPaisa === 85000,
      ),
    );

    const impactCurrent = await state.admin.get(
      `/settings/transport-default-impact?month=${state.period}`,
    );
    assert.equal(impactCurrent.status, 200, impactCurrent.text);
    assert.equal(impactCurrent.json.defaultRatePaisa, 70000);

    const impactNext = await state.admin.get(
      `/settings/transport-default-impact?month=${nextPeriod}`,
    );
    assert.equal(impactNext.status, 200, impactNext.text);
    assert.equal(impactNext.json.defaultRatePaisa, 85000);

    const created = await state.admin.post('/students', {
      registrationNo: `SCHED-IMP-${Date.now()}`,
      name: 'Scheduled Default Student',
      fatherName: 'Schedule Father',
      admissionDate: `${state.period}-01`,
      classId: state.class2.id,
      feeMethod: 'monthly',
      transportEnabled: true,
    });
    assert.equal(created.status, 201, created.text);
    studentId = created.json.student.id;

    const fin = await state.admin.get(`/students/${studentId}/financials?date=${state.today}`);
    assert.equal(fin.status, 200, fin.text);
    assert.equal(fin.json.financials.currentMonthTransportPaisa, 70000);

    const studentRow = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
    const currentComponents = await feeComponentsFor(
      db,
      { ...studentRow, transport_enabled: 1, transport_fee_paisa: null },
      state.class2.id,
      state.period,
    );
    assert.equal(currentComponents.transportPaisa, 70000);
    const nextComponents = await feeComponentsFor(
      db,
      { ...studentRow, transport_enabled: 1, transport_fee_paisa: null },
      state.class2.id,
      nextPeriod,
    );
    assert.equal(nextComponents.transportPaisa, 85000);

    const stopped = await state.admin.put('/settings', {
      default_transport_fee_paisa: 0,
      default_transport_effective_from: monthAfterNext,
    });
    assert.equal(stopped.status, 200, stopped.text);
    const impactAfter = await state.admin.get(
      `/settings/transport-default-impact?month=${monthAfterNext}`,
    );
    assert.equal(impactAfter.status, 200, impactAfter.text);
    assert.equal(impactAfter.json.defaultRatePaisa, 0);
    assert.equal(impactAfter.json.effectiveForMonth, false);

    const impactNextStill = await state.admin.get(
      `/settings/transport-default-impact?month=${nextPeriod}`,
    );
    assert.equal(impactNextStill.status, 200, impactNextStill.text);
    assert.equal(impactNextStill.json.defaultRatePaisa, 85000);

    const deletedStop = await state.admin.del(
      `/settings/transport-default-rates/${monthAfterNext}`,
    );
    assert.equal(deletedStop.status, 200, deletedStop.text);
    assert.ok(
      !deletedStop.json.settings.default_transport_rates.some(
        (rate) => rate.effectiveFrom === monthAfterNext,
      ),
    );

    const deletedNext = await state.admin.del(`/settings/transport-default-rates/${nextPeriod}`);
    assert.equal(deletedNext.status, 200, deletedNext.text);
    const impactFallback = await state.admin.get(
      `/settings/transport-default-impact?month=${nextPeriod}`,
    );
    assert.equal(impactFallback.status, 200, impactFallback.text);
    assert.equal(impactFallback.json.defaultRatePaisa, 70000);

    const missing = await state.admin.del(`/settings/transport-default-rates/${nextPeriod}`);
    assert.equal(missing.status, 404, missing.text);
  } finally {
    if (studentId) {
      await state.admin.post(`/students/${studentId}/status`, {
        status: 'inactive',
        date: state.today,
        reason: 'cleanup',
      });
    }
    for (const month of [nextPeriod, monthAfterNext]) {
      await state.admin.del(`/settings/transport-default-rates/${month}`);
    }
    const restored = await state.admin.put('/settings', original);
    assert.equal(restored.status, 200, restored.text);
  }
});

/* -------------------------------------------------------------------------- */
/* 47 - Month-only transport default override                                 */
/* -------------------------------------------------------------------------- */
test('47 - Month-specific transport price overrides exact month without deleting continuing default', async () => {
  const { getDb } = await import('../src/db.js');
  const { feeComponentsFor } = await import('../src/services/contributions.js');
  const db = getDb();
  const before = await state.admin.get('/settings');
  assert.equal(before.status, 200, before.text);
  const original = {
    default_transport_fee_paisa: before.json.settings.default_transport_fee_paisa,
    default_transport_effective_from: before.json.settings.default_transport_effective_from || '',
    default_transport_applies_mode: before.json.settings.default_transport_applies_mode || 'from',
    tuition_fee_enabled: before.json.settings.tuition_fee_enabled,
    other_fee_enabled: before.json.settings.other_fee_enabled,
  };
  const nextPeriod = util.addMonths(state.period, 1);
  const monthAfterNext = util.addMonths(state.period, 2);
  let studentId = null;

  try {
    const base = await state.admin.put('/settings', {
      tuition_fee_enabled: false,
      other_fee_enabled: false,
      default_transport_fee_paisa: 60000,
      default_transport_effective_from: state.period,
      default_transport_applies_mode: 'from',
    });
    assert.equal(base.status, 200, base.text);
    assert.equal(base.json.settings.default_transport_current_fee_paisa, 60000);

    // A month-specific price for the same month as the continuing default must
    // coexist with it, override that exact month, and preserve the default.
    const sameMonth = await state.admin.put(
      `/settings/transport-default-month-rates/${state.period}`,
      { amountPaisa: 90000 },
    );
    assert.equal(sameMonth.status, 200, sameMonth.text);
    const sameMonthRates = sameMonth.json.settings.default_transport_rates.filter(
      (rate) => rate.effectiveFrom === state.period,
    );
    assert.ok(
      sameMonthRates.some(
        (rate) => rate.appliesMode === 'from' && rate.amountPaisa === 60000,
      ),
    );
    assert.ok(
      sameMonthRates.some(
        (rate) => rate.appliesMode === 'only' && rate.amountPaisa === 90000,
      ),
    );
    assert.equal(sameMonth.json.settings.default_transport_fee_paisa, 60000);
    assert.equal(sameMonth.json.settings.default_transport_effective_from, state.period);
    assert.equal(sameMonth.json.settings.default_transport_current_fee_paisa, 90000);
    assert.equal(sameMonth.json.settings.default_transport_current_applies_mode, 'only');
    // The legacy whole-default settings must not absorb the month-only price.
    const legacyWholeDefault = await db.all(
      `SELECT key, value FROM system_settings
       WHERE key IN ('default_transport_fee_paisa', 'default_transport_effective_from')`,
    );
    const legacyMap = new Map(legacyWholeDefault.map((row) => [row.key, row.value]));
    assert.equal(legacyMap.get('default_transport_fee_paisa'), '60000');
    assert.equal(legacyMap.get('default_transport_effective_from'), state.period);

    const impactSameMonth = await state.admin.get(
      `/settings/transport-default-impact?month=${state.period}`,
    );
    assert.equal(impactSameMonth.status, 200, impactSameMonth.text);
    assert.equal(impactSameMonth.json.defaultRatePaisa, 90000);
    assert.equal(impactSameMonth.json.appliesMode, 'only');

    // Deleting the month-specific price must leave the continuing default intact.
    const removedSameMonth = await state.admin.del(
      `/settings/transport-default-rates/${state.period}?mode=only`,
    );
    assert.equal(removedSameMonth.status, 200, removedSameMonth.text);
    assert.ok(
      removedSameMonth.json.settings.default_transport_rates.some(
        (rate) =>
          rate.effectiveFrom === state.period &&
          rate.appliesMode === 'from' &&
          rate.amountPaisa === 60000,
      ),
    );
    assert.ok(
      !removedSameMonth.json.settings.default_transport_rates.some(
        (rate) => rate.effectiveFrom === state.period && rate.appliesMode === 'only',
      ),
    );
    assert.equal(removedSameMonth.json.settings.default_transport_current_fee_paisa, 60000);
    assert.equal(removedSameMonth.json.settings.default_transport_current_applies_mode, 'from');

    const only = await state.admin.put(
      `/settings/transport-default-month-rates/${nextPeriod}`,
      { amountPaisa: 95000 },
    );
    assert.equal(only.status, 200, only.text);
    const onlyRate = only.json.settings.default_transport_rates.find(
      (rate) => rate.effectiveFrom === nextPeriod && rate.appliesMode === 'only',
    );
    assert.ok(onlyRate);
    assert.equal(onlyRate.appliesMode, 'only');
    assert.equal(onlyRate.amountPaisa, 95000);
    assert.ok(
      only.json.settings.default_transport_rates.some(
        (rate) =>
          rate.effectiveFrom === state.period &&
          rate.appliesMode === 'from' &&
          rate.amountPaisa === 60000,
      ),
    );
    assert.equal(only.json.settings.default_transport_current_fee_paisa, 60000);
    // Updating a specific month must not change the whole institution default.
    assert.equal(only.json.settings.default_transport_fee_paisa, 60000);
    assert.equal(only.json.settings.default_transport_effective_from, state.period);

    const impactOnly = await state.admin.get(
      `/settings/transport-default-impact?month=${nextPeriod}`,
    );
    assert.equal(impactOnly.status, 200, impactOnly.text);
    assert.equal(impactOnly.json.defaultRatePaisa, 95000);
    assert.equal(impactOnly.json.appliesMode, 'only');

    const impactAfter = await state.admin.get(
      `/settings/transport-default-impact?month=${monthAfterNext}`,
    );
    assert.equal(impactAfter.status, 200, impactAfter.text);
    assert.equal(impactAfter.json.defaultRatePaisa, 60000);
    assert.equal(impactAfter.json.appliesMode, 'from');

    const created = await state.admin.post('/students', {
      registrationNo: `MONTH-ONLY-${Date.now()}`,
      name: 'Month Only Default Student',
      fatherName: 'Month Only Father',
      admissionDate: `${state.period}-01`,
      classId: state.class2.id,
      feeMethod: 'monthly',
      transportEnabled: true,
    });
    assert.equal(created.status, 201, created.text);
    studentId = created.json.student.id;
    const studentRow = await db.get('SELECT * FROM students WHERE id = $1', [studentId]);
    const componentsFor = (period) =>
      feeComponentsFor(
        db,
        { ...studentRow, transport_enabled: 1, transport_fee_paisa: null },
        state.class2.id,
        period,
      );

    assert.equal((await componentsFor(state.period)).transportPaisa, 60000);
    assert.equal((await componentsFor(nextPeriod)).transportPaisa, 95000);
    assert.equal((await componentsFor(monthAfterNext)).transportPaisa, 60000);

    // Updating the continuing default from nextPeriod must coexist with the
    // existing nextPeriod month-specific price; the exact month still wins.
    const updatedContinuing = await state.admin.put('/settings', {
      default_transport_fee_paisa: 100000,
      default_transport_effective_from: nextPeriod,
      default_transport_applies_mode: 'from',
    });
    assert.equal(updatedContinuing.status, 200, updatedContinuing.text);
    const nextRates = updatedContinuing.json.settings.default_transport_rates.filter(
      (rate) => rate.effectiveFrom === nextPeriod,
    );
    assert.ok(
      nextRates.some((rate) => rate.appliesMode === 'from' && rate.amountPaisa === 100000),
    );
    assert.ok(
      nextRates.some((rate) => rate.appliesMode === 'only' && rate.amountPaisa === 95000),
    );
    assert.equal(updatedContinuing.json.settings.default_transport_fee_paisa, 100000);
    assert.equal(updatedContinuing.json.settings.default_transport_effective_from, nextPeriod);

    const impactNextOverridden = await state.admin.get(
      `/settings/transport-default-impact?month=${nextPeriod}`,
    );
    assert.equal(impactNextOverridden.status, 200, impactNextOverridden.text);
    assert.equal(impactNextOverridden.json.defaultRatePaisa, 95000);
    assert.equal(impactNextOverridden.json.appliesMode, 'only');

    const impactAfterUpdated = await state.admin.get(
      `/settings/transport-default-impact?month=${monthAfterNext}`,
    );
    assert.equal(impactAfterUpdated.status, 200, impactAfterUpdated.text);
    assert.equal(impactAfterUpdated.json.defaultRatePaisa, 100000);
    assert.equal(impactAfterUpdated.json.appliesMode, 'from');
    assert.equal((await componentsFor(nextPeriod)).transportPaisa, 95000);
    assert.equal((await componentsFor(monthAfterNext)).transportPaisa, 100000);

    // Deleting the continuing rate for a month must keep that month's override.
    const deletedContinuing = await state.admin.del(
      `/settings/transport-default-rates/${nextPeriod}?mode=from`,
    );
    assert.equal(deletedContinuing.status, 200, deletedContinuing.text);
    assert.ok(
      deletedContinuing.json.settings.default_transport_rates.some(
        (rate) =>
          rate.effectiveFrom === nextPeriod &&
          rate.appliesMode === 'only' &&
          rate.amountPaisa === 95000,
      ),
    );
    const impactAfterDelete = await state.admin.get(
      `/settings/transport-default-impact?month=${monthAfterNext}`,
    );
    assert.equal(impactAfterDelete.status, 200, impactAfterDelete.text);
    assert.equal(impactAfterDelete.json.defaultRatePaisa, 60000);
    assert.equal(impactAfterDelete.json.appliesMode, 'from');
  } finally {
    if (studentId) {
      await state.admin.post(`/students/${studentId}/status`, {
        status: 'inactive',
        date: state.today,
        reason: 'cleanup',
      });
    }
    for (const month of [state.period, nextPeriod, monthAfterNext]) {
      await state.admin.del(`/settings/transport-default-rates/${month}?mode=only`);
      await state.admin.del(`/settings/transport-default-rates/${month}?mode=from`);
    }
    const restored = await state.admin.put('/settings', original);
    assert.equal(restored.status, 200, restored.text);
  }
});
