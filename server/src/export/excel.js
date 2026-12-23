import ExcelJS from 'exceljs';
import { formatDateTimePKT } from '../util.js';
import { formatCell, statusLabel } from './document.js';

function resolveValue(row, column) {
  if (typeof column.value === 'function') return column.value(row);
  return row[column.key];
}

function rawValue(row, column) {
  const value = resolveValue(row, column);
  if (column.type === 'money') return Number(value || 0) / 100;
  if (column.type === 'status') return statusLabel(value);
  if (column.type === 'percent') return `${Number(value || 0).toFixed(1)}%`;
  return value ?? '';
}

function safeSheetName(name, used) {
  let base = String(name).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${i}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    i += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

const GRID_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};
const TOTAL_BORDER = {
  ...GRID_BORDER,
  top: { style: 'medium', color: { argb: 'FF0F172A' } },
};


function excelColumnWidth(table, column) {
  const lengths = [column.label.length + 3];
  for (const row of table.rows || []) {
    const value = rawValue(row, column);
    if (value !== null && value !== undefined) lengths.push(String(value).length + 1);
  }
  if (table.totals && column.key in table.totals) {
    const value = table.totals[column.key];
    if (value !== null && value !== undefined) lengths.push(String(value).length + 1);
  }
  return Math.min(42, Math.max(10, Math.round(column.width / 6.6), ...lengths));
}

function excelLetter(index) {
  let result = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + (n - 1) % 26) + result;
  }
  return result;
}

function monthlyFormulas(model) {
  if (!['monthly', 'monthly-range'].includes(model.kind)) return null;
  const details = model.tables.find((t) => t.title === 'Student Payment Details');
  const days = model.tables.find((t) => t.title === 'Day-wise Collection');
  if (!details) return null;
  const names = new Set();
  const sheets = new Map(model.tables.map((table) => [table, safeSheetName(table.title, names)]));
  const index = (table, key) => table?.columns.findIndex((c) => c.key === key) ?? -1;
  const cell = (table, key, row) => {
    const i = index(table, key);
    return i < 0 ? null : `${excelLetter(i)}${row}`;
  };
  const range = (table, key) => {
    const i = index(table, key);
    if (i < 0 || !table.rows?.length) return null;
    const letter = excelLetter(i);
    return `'${sheets.get(table).replaceAll("'", "''")}'!$${letter}$5:$${letter}$${4 + table.rows.length}`;
  };
  return {
    cell,
    sheet: (table, address) => `'${sheets.get(table).replaceAll("'", "''")}'!${address}`,
    row(table, key, row) {
      if (table === details) {
        const paid = cell(table, 'monthPaidPaisa', row);
        const expected = cell(table, 'monthPaymentBasisPaisa', row);
        if (key === 'monthPaidPaisa' && days) {
          const amounts = range(days, 'amountPaisa');
          const regs = range(days, 'registrationNo');
          const reg = cell(table, 'registrationNo', row);
          const months = range(days, 'monthLabel');
          const month = cell(table, 'monthLabel', row);
          if (amounts && regs && reg) {
            return months && month
              ? `SUMIFS(${amounts},${regs},${reg},${months},${month})`
              : `SUMIF(${regs},${reg},${amounts})`;
          }
        }
        if (key === 'monthOverpaidPaisa' && paid && expected) return `MAX(0,${paid}-${expected})`;
        if (key === 'status' && paid && expected) {
          return `IF(${paid}>${expected},"Overpaid",IF(${paid}=0,IF(${expected}=0,"No dues","Unpaid"),IF(${paid}=${expected},"Paid","Partial")))`;
        }
      }
      if (table.title.startsWith('Class-Wise') && ['collectionPaisa', 'expectedPaisa'].includes(key)) {
        const values = range(details, key === 'collectionPaisa' ? 'monthPaidPaisa' : 'monthExpectedPaisa');
        const classes = range(details, 'className');
        const klass = cell(table, 'className', row);
        const months = range(details, 'monthLabel');
        const month = cell(table, 'monthLabel', row);
        if (values && classes && klass) {
          return months && month
            ? `SUMIFS(${values},${classes},${klass},${months},${month})`
            : `SUMIF(${classes},${klass},${values})`;
        }
      }
      if (table.title.startsWith('Class-Wise') &&
          ['totalStudents', 'studentsPaid', 'studentsPartial', 'studentsNoPayment', 'transactions'].includes(key)) {
        const klass = cell(table, 'className', row);
        const month = cell(table, 'monthLabel', row);
        const source = key === 'transactions' ? days : details;
        const classes = range(source, 'className');
        const months = range(source, 'monthLabel');
        if (!classes || !klass) return null;
        const criteria = `${classes},${klass}` + (months && month ? `,${months},${month}` : '');
        if (key === 'totalStudents' || key === 'transactions') return `COUNTIFS(${criteria})`;
        const statuses = range(details, 'status');
        if (!statuses) return null;
        const count = (status) => `COUNTIFS(${criteria},${statuses},"${status}")`;
        if (key === 'studentsPaid') return `${count('Paid')}+${count('Overpaid')}`;
        return count(key === 'studentsPartial' ? 'Partial' : 'Unpaid');
      }
      if (table.title === 'Monthly Summary' && ['totalCollectionPaisa', 'totalExpectedPaisa', 'totalOverpaidPaisa'].includes(key)) {
        const sourceKey = {
          totalCollectionPaisa: 'monthPaidPaisa',
          totalExpectedPaisa: 'monthExpectedPaisa',
          totalOverpaidPaisa: 'monthOverpaidPaisa',
        }[key];
        const months = range(details, 'monthLabel');
        const values = range(details, sourceKey);
        const month = cell(table, 'monthLabel', row);
        if (months && values && month) return `SUMIF(${months},${month},${values})`;
      }
      if (table.title === 'Monthly Summary' && key === 'collectionRate') {
        const paid = cell(table, 'totalCollectionPaisa', row);
        const expected = cell(table, 'totalExpectedPaisa', row);
        if (paid && expected) return `IFERROR(${paid}/${expected},0)`;
      }
      return null;
    },
    total(table, key) {
      const i = index(table, key);
      if (i < 0 || !table.rows?.length) return null;
      if (key === 'collectionRate') {
        const paid = cell(table, 'totalCollectionPaisa', 5 + table.rows.length);
        const expected = cell(table, 'totalExpectedPaisa', 5 + table.rows.length);
        return paid && expected ? `IFERROR(${paid}/${expected},0)` : null;
      }
      const letter = excelLetter(i);
      return `SUM(${letter}5:${letter}${4 + table.rows.length})`;
    },
    summary(label) {
      const keys = {
        'Monthly Collection (incl. overpaid)': 'monthPaidPaisa',
        'Total Collection (incl. overpaid)': 'monthPaidPaisa',
        'Overpaid': 'monthOverpaidPaisa',
        'Expected Contributions': 'monthExpectedPaisa',
      };
      if (label === 'Collection excluding overpaid') {
        const paid = range(details, 'monthPaidPaisa');
        const overpaid = range(details, 'monthOverpaidPaisa');
        if (paid && overpaid) {
          return {
            formula: `SUM(${paid})-SUM(${overpaid})`,
            result: (Number(details.totals.monthPaidPaisa || 0) - Number(details.totals.monthOverpaidPaisa || 0)) / 100,
          };
        }
      }
      const statuses = range(details, 'status');
      const regs = range(details, 'registrationNo');
      const amounts = range(days, 'amountPaisa');
      const countFormulas = {
        'Students in Report': regs ? `COUNTA(${regs})` : '0',
        'Students Paid': statuses ? `COUNTIF(${statuses},"Paid")+COUNTIF(${statuses},"Overpaid")` : '0',
        'Partial Payments': statuses ? `COUNTIF(${statuses},"Partial")` : '0',
        'No Payment': statuses ? `COUNTIF(${statuses},"Unpaid")` : '0',
        'Transactions': amounts ? `COUNT(${amounts})` : '0',
      };
      if (countFormulas[label]) {
        const item = model.summary.find((entry) => entry.label === label);
        return { formula: countFormulas[label], result: Number(item?.value || 0), format: '#,##0' };
      }
      if (label === 'Collection Rate') {
        const paid = range(details, 'monthPaidPaisa');
        const expected = range(details, 'monthExpectedPaisa');
        const item = model.summary.find((entry) => entry.label === label);
        if (paid && expected) {
          return {
            formula: `IFERROR(SUM(${paid})/SUM(${expected}),0)`,
            result: (parseFloat(String(item?.value || 0)) || 0) / 100,
            format: '0.00%',
          };
        }
      }
      const key = keys[label];
      const i = index(details, key);
      if (!key || i < 0 || !details.totals || !(key in details.totals)) return null;
      return {
        formula: this.sheet(details, `${excelLetter(i)}${5 + details.rows.length}`),
        result: Number(details.totals[key] || 0) / 100,
      };
    },
  };
}

export async function renderReportExcel(model) {
  const wb = new ExcelJS.Workbook();
  wb.creator = model.orgName;
  wb.created = new Date();
  wb.properties.title = model.title;
  const used = new Set();
  const formulas = monthlyFormulas(model);

  // Data sheets first so the workbook opens on the student names, summary last.
  for (const table of model.tables) {
    const sheet = wb.addWorksheet(safeSheetName(table.title, used), {
      views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = table.columns.map((c) => ({
      key: c.key,
      width: excelColumnWidth(table, c),
      style: {
        alignment: { vertical: 'middle', horizontal: c.align === 'right' ? 'right' : 'left' },
      },
    }));
    const lastCol = sheet.getColumn(table.columns.length).letter;
    sheet.mergeCells(`A1:${lastCol}1`);
    sheet.getCell('A1').value = table.title;
    sheet.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
    sheet.getRow(1).height = 22;
    for (let colIndex = 1; colIndex <= table.columns.length; colIndex += 1) {
      sheet.getRow(1).getCell(colIndex).border = GRID_BORDER;
    }
    sheet.mergeCells(`A2:${lastCol}2`);
    for (let colIndex = 1; colIndex <= table.columns.length; colIndex += 1) {
      sheet.getRow(2).getCell(colIndex).border = GRID_BORDER;
    }
    sheet.getCell('A2').value = `${model.orgName} · ${model.title} · ${model.subtitle}`;
    sheet.getCell('A2').font = { size: 9, color: { argb: 'FF64748B' } };

    const headerRow = sheet.getRow(4);
    table.columns.forEach((column, index) => {
      const cell = headerRow.getCell(index + 1);
      cell.value = column.label;
      cell.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
      cell.border = GRID_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: column.align === 'right' ? 'right' : 'left',
        wrapText: true,
      };
    });
    headerRow.height = 28;

    let current = 5;
    (table.rows || []).forEach((dataRow, index) => {
      const excelRow = sheet.getRow(current);
      table.columns.forEach((column, colIndex) => {
        const cell = excelRow.getCell(colIndex + 1);
        const formula = formulas?.row(table, column.key, current);
        const value = rawValue(dataRow, column);
        cell.value = formula
          ? { formula, result: column.type === 'percent' ? Number(dataRow[column.key] || 0) / 100 : value }
          : value;
        cell.font = { size: 9, color: { argb: 'FF0F172A' } };
        if (column.type === 'money') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'number') {
          cell.numFmt = '#,##0';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'percent' && formula) {
          cell.numFmt = '0.00%';
        } else if (column.type === 'status') {
          const status = dataRow[column.key];
          if (status) {
            cell.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
          }
        }
        cell.border = GRID_BORDER;
      });
      current += 1;
    });

    if (table.totals) {
      const totalRow = sheet.getRow(current);
      table.columns.forEach((column, colIndex) => {
        const cell = totalRow.getCell(colIndex + 1);
        const value = column.key in table.totals ? table.totals[column.key] : '';
        const formula = formulas && column.key in table.totals && value !== '' &&
          ['money', 'number', 'percent'].includes(column.type)
          ? formulas.total(table, column.key) : null;
        cell.value = formula
          ? { formula, result: ['money', 'percent'].includes(column.type) ? Number(value || 0) / 100 : Number(value || 0) }
          :
          value === ''
            ? ''
            : column.type === 'money'
              ? Number(value || 0) / 100
              : column.type === 'number' && Number.isFinite(Number(value))
                ? Number(value)
                : column.type === 'status'
                  ? statusLabel(value)
                  : column.type === 'percent'
                    ? `${Number(value || 0).toFixed(1)}%`
                    : value;
        cell.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
        if (column.type === 'money') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'number' && value !== '' && Number.isFinite(Number(value))) {
          cell.numFmt = '#,##0';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'percent' && formula) {
          cell.numFmt = '0.00%';
        }
        cell.border = TOTAL_BORDER;
      });
      current += 1;
    }

    if (table.rows?.length) {
      sheet.autoFilter = {
        from: { row: 4, column: 1 },
        to: { row: 4 + table.rows.length, column: table.columns.length },
      };
    }
  }

  const summary = wb.addWorksheet(safeSheetName('Summary', used), {
    views: [{ showGridLines: false }],
  });
  summary.columns = [{ width: 40 }, { width: 38 }, { width: 18 }, { width: 18 }];
  summary.mergeCells('A1:D1');
  summary.getCell('A1').value = model.orgName;
  summary.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF0F172A' } };
  summary.mergeCells('A2:D2');
  summary.getCell('A2').value = model.title;
  summary.getCell('A2').font = { bold: true, size: 12, color: { argb: 'FF334155' } };
  summary.mergeCells('A3:D3');
  summary.getCell('A3').value = model.subtitle;
  summary.getCell('A3').font = { size: 10, color: { argb: 'FF64748B' } };
  summary.mergeCells('A4:D4');
  summary.getCell('A4').value = `Downloaded by ${model.generatedBy} on ${formatDateTimePKT(model.generatedAt)}`;
  summary.getCell('A4').font = { size: 9, color: { argb: 'FF64748B' } };
  summary.mergeCells('A5:D5');
  summary.getCell('A5').value = model.tables.length
    ? `Student names are on the "${model.tables[0].title}" sheet (first tab).`
    : 'No detail tables are included in this report.';
  summary.getCell('A5').font = { italic: true, size: 9, color: { argb: 'FF4F46E5' } };

  let row = 6;
  summary.getCell(`A${row}`).value = 'Report Details';
  summary.getCell(`A${row}`).font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
  row += 1;
  for (const item of model.meta) {
    summary.getCell(`A${row}`).value = item.label;
    summary.getCell(`A${row}`).font = { bold: true, size: 9, color: { argb: 'FF64748B' } };
    summary.getCell(`A${row}`).border = GRID_BORDER;
    summary.getCell(`B${row}`).value = item.value;
    summary.getCell(`B${row}`).font = { size: 9, color: { argb: 'FF0F172A' } };
    summary.getCell(`B${row}`).border = GRID_BORDER;
    row += 1;
  }
  row += 1;
  summary.getCell(`A${row}`).value = 'Summary';
  summary.getCell(`A${row}`).font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
  row += 1;
  for (const item of model.summary) {
    summary.getCell(`A${row}`).value = item.label;
    summary.getCell(`A${row}`).font = { bold: true, size: 9, color: { argb: 'FF64748B' } };
    summary.getCell(`A${row}`).border = GRID_BORDER;
    const formula = formulas?.summary(item.label);
    if (formula && ['Monthly Collection (incl. overpaid)', 'Total Collection (incl. overpaid)'].includes(item.label)) {
      formula.formula = `SUM(B${row - 2}:B${row - 1})`;
    }
    summary.getCell(`B${row}`).value = formula || item.value;
    if (formula) summary.getCell(`B${row}`).numFmt = formula.format || '"Rs " #,##0.00';
    summary.getCell(`B${row}`).font = { size: 10, color: { argb: 'FF0F172A' } };
    summary.getCell(`B${row}`).border = GRID_BORDER;
    row += 1;
  }

  // Open the workbook on the first data sheet, not the summary.
  wb.views = [{ activeTab: 0, firstSheet: 0 }];
  if (formulas) wb.calcProperties.fullCalcOnLoad = true;

  return wb.xlsx.writeBuffer();
}

function csvEscape(value) {
  if (value == null) return '';
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function renderReportCsv(model) {
  const lines = [];
  const push = (...cells) => lines.push(cells.map(csvEscape).join(','));
  push('Organization', model.orgName);
  push('Report', model.title);
  push('Scope', model.subtitle);
  push('Downloaded By', model.generatedBy);
  push('Downloaded At', formatDateTimePKT(model.generatedAt));
  lines.push('');
  for (const item of model.meta) {
    if (item.label === 'Organization') continue;
    push(item.label, item.value);
  }
  lines.push('');
  push('Summary');
  for (const item of model.summary) push(item.label, item.value);

  for (const table of model.tables) {
    lines.push('');
    lines.push(csvEscape(table.title));
    push(...table.columns.map((c) => c.label));
    for (const row of table.rows || []) {
      push(
        ...table.columns.map((column) => {
          const value = resolveValue(row, column);
          if (column.type === 'money') return (Number(value || 0) / 100).toFixed(2);
          if (column.type === 'status') return statusLabel(value);
          return value ?? '';
        }),
      );
    }
    if (table.totals) {
      push(
        ...table.columns.map((column) => {
          if (!(column.key in table.totals)) return '';
          const value = table.totals[column.key];
          if (column.type === 'money') return (Number(value || 0) / 100).toFixed(2);
          if (column.type === 'status') return statusLabel(value);
          return value ?? '';
        }),
      );
    }
  }
  return '\uFEFF' + lines.join('\r\n');
}
