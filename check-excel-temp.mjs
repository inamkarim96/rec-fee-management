import ExcelJS from 'exceljs';
import { getDb } from './server/src/db.js';
import { buildClassWiseReport, buildMonthlyReport, buildDailyReport } from './server/src/services/reports.js';
import { buildReportDocument } from './server/src/export/document.js';
import { renderReportExcel } from './server/src/export/excel.js';
import { currentPeriodPKT, monthEnd, monthStart, nowIso, todayPKT } from './server/src/util.js';

const db = getDb();
const period = currentPeriodPKT();
const base = { orgName: 'REC Islamabad (JK)', generatedBy: 'Check', generatedAt: nowIso() };

for (const [name, report] of [
  ['class-wise', await buildClassWiseReport(db, { from: monthStart(period), to: monthEnd(period), includeDetail: true })],
  ['monthly', await buildMonthlyReport(db, { month: period })],
  ['daily', await buildDailyReport(db, { date: todayPKT() })],
]) {
  const model = buildReportDocument(report, base);
  const buffer = await renderReportExcel(model);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = wb.worksheets.map((w) => w.title);
  const first = wb.worksheets[0];
  const firstData = [];
  first.eachRow((r) => {
    const values = r.values.slice(1).filter((v) => v !== null && v !== undefined && v !== '');
    if (values.length) firstData.push(values.join(' | '));
  });
  console.log(`\n=== ${name} ===`);
  console.log('sheets:', sheets);
  console.log('activeTab:', wb.views?.[0]?.activeTab);
  console.log('first sheet:', first.title);
  console.log('first sheet rows 1-7:');
  firstData.slice(0, 7).forEach((l) => console.log('  ', l.slice(0, 140)));
  const summary = wb.getWorksheet('Summary');
  console.log('summary A5:', summary?.getCell('A5').value);
}
process.exit(0);
