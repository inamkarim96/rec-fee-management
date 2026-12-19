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

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
const SOFT_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const STATUS_FILLS = {
  PAID: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } },
  OVERPAID: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } },
  PARTIAL: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } },
  UNPAID: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } },
  NO_DUES: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } },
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

export async function renderReportExcel(model) {
  const wb = new ExcelJS.Workbook();
  wb.creator = model.orgName;
  wb.created = new Date();
  wb.properties.title = model.title;
  const used = new Set();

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
    sheet.mergeCells(`A2:${lastCol}2`);
    sheet.getCell('A2').value = `${model.orgName} · ${model.title} · ${model.subtitle}`;
    sheet.getCell('A2').font = { size: 9, color: { argb: 'FF64748B' } };

    const headerRow = sheet.getRow(4);
    table.columns.forEach((column, index) => {
      const cell = headerRow.getCell(index + 1);
      cell.value = column.label;
      cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      cell.fill = HEADER_FILL;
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
        cell.value = rawValue(dataRow, column);
        cell.font = { size: 9, color: { argb: 'FF0F172A' } };
        if (column.type === 'money') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'number') {
          cell.numFmt = '#,##0';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'status') {
          const status = dataRow[column.key];
          if (STATUS_FILLS[status]) {
            cell.fill = STATUS_FILLS[status];
            cell.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
          }
        }
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } } };
        if (index % 2 === 1) cell.fill = SOFT_FILL;
      });
      current += 1;
    });

    if (table.totals) {
      const totalRow = sheet.getRow(current);
      table.columns.forEach((column, colIndex) => {
        const cell = totalRow.getCell(colIndex + 1);
        const value = column.key in table.totals ? table.totals[column.key] : '';
        cell.value =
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
        cell.fill = TOTAL_FILL;
        if (column.type === 'money') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right' };
        } else if (column.type === 'number' && value !== '' && Number.isFinite(Number(value))) {
          cell.numFmt = '#,##0';
          cell.alignment = { horizontal: 'right' };
        }
        cell.border = { top: { style: 'thin', color: { argb: 'FF0F172A' } } };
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
  summary.columns = [{ width: 32 }, { width: 38 }, { width: 18 }, { width: 18 }];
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
    summary.getCell(`B${row}`).value = item.value;
    summary.getCell(`B${row}`).font = { size: 9, color: { argb: 'FF0F172A' } };
    row += 1;
  }
  row += 1;
  summary.getCell(`A${row}`).value = 'Summary';
  summary.getCell(`A${row}`).font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
  row += 1;
  for (const item of model.summary) {
    summary.getCell(`A${row}`).value = item.label;
    summary.getCell(`A${row}`).font = { bold: true, size: 9, color: { argb: 'FF64748B' } };
    summary.getCell(`B${row}`).value = item.value;
    summary.getCell(`B${row}`).font = { size: 10, color: { argb: 'FF0F172A' } };
    row += 1;
  }

  // Open the workbook on the first data sheet, not the summary.
  wb.views = [{ activeTab: 0, firstSheet: 0 }];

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
