import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { formatDateTimePKT } from '../util.js';
import { dateLabel, formatCell, money } from './document.js';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const COLORS = {
  ink: '#0F172A',
  muted: '#64748B',
  border: '#E2E8F0',
  grid: '#CBD5E1',
  accent: '#4F46E5',
  soft: '#F8FAFC',
  soft2: '#F1F5F9',
  white: '#FFFFFF',
  emerald: '#047857',
  red: '#B91C1C',
};

function setupFonts(doc) {
  const body = 'C:\\Windows\\Fonts\\arial.ttf';
  const bold = 'C:\\Windows\\Fonts\\arialbd.ttf';
  if (fs.existsSync(body) && fs.existsSync(bold)) {
    doc.registerFont('Body', body);
    doc.registerFont('Bold', bold);
  } else {
    doc.registerFont('Body', 'Helvetica');
    doc.registerFont('Bold', 'Helvetica-Bold');
  }
}

function resolveValue(row, column) {
  if (typeof column.value === 'function') return column.value(row);
  return row[column.key];
}

function normalizeColumns(columns) {
  const total = columns.reduce((a, c) => a + c.width, 0);
  const scale = total > 0 ? CONTENT_WIDTH / total : 1;
  return columns.map((c) => ({ ...c, width: Math.floor(c.width * scale) }));
}

function drawGridRow(doc, columns, y, height, { color = COLORS.grid, lineWidth = 0.4 } = {}) {
  const width = columns.reduce((total, column) => total + column.width, 0);
  doc.save();
  doc.lineWidth(lineWidth).strokeColor(color);
  doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).stroke();
  doc.moveTo(MARGIN, y + height).lineTo(MARGIN + width, y + height).stroke();
  let x = MARGIN;
  doc.moveTo(x, y).lineTo(x, y + height).stroke();
  for (const column of columns) {
    x += column.width;
    doc.moveTo(x, y).lineTo(x, y + height).stroke();
  }
  doc.restore();
}

function drawTableHeader(doc, columns, y) {
  const height = 24;
  drawGridRow(doc, columns, y, height, { color: COLORS.ink, lineWidth: 0.5 });
  doc.font('Bold').fontSize(7.2).fillColor(COLORS.ink);
  let x = MARGIN;
  for (const column of columns) {
    doc.text(column.label, x + 4, y + 7.5, {
      width: column.width - 8,
      align: column.align || 'left',
      lineBreak: false,
      ellipsis: true,
    });
    x += column.width;
  }
  return y + height;
}

function drawTable(doc, table, startY) {
  let y = startY;
  const columns = normalizeColumns(table.columns);
  const rows = table.rows || [];
  const bottomLimit = PAGE_HEIGHT - 66;

  doc.font('Bold').fontSize(10).fillColor(COLORS.ink);
  doc.text(table.title, MARGIN, y, { width: CONTENT_WIDTH });
  y += 18;
  y = drawTableHeader(doc, columns, y);

  if (!rows.length) {
    doc.font('Body').fontSize(9).fillColor(COLORS.muted);
    doc.text('No records found for the selected filters.', MARGIN + 6, y + 8);
    return y + 30;
  }

  rows.forEach((row) => {
    const texts = columns.map((c) => formatCell(resolveValue(row, c), c.type));
    doc.font('Body').fontSize(7.6);
    const heights = texts.map((text, i) =>
      doc.heightOfString(text, { width: columns[i].width - 8, lineGap: 1 }),
    );
    const rowHeight = Math.max(18, Math.max(...heights) + 8);

    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = 48;
      doc.font('Bold').fontSize(8).fillColor(COLORS.muted);
      doc.text(`${table.title} (continued)`, MARGIN, y);
      y += 14;
      y = drawTableHeader(doc, columns, y);
    }

    doc.font('Body').fontSize(7.6).fillColor(COLORS.ink);
    let x = MARGIN;
    texts.forEach((text, i) => {
      doc.text(text, x + 4, y + 4, {
        width: columns[i].width - 8,
        align: columns[i].align || 'left',
        lineGap: 1,
      });
      x += columns[i].width;
    });
    drawGridRow(doc, columns, y, rowHeight);
    y += rowHeight;
  });

  if (table.totals) {
    const texts = columns.map((c) => {
      const value = c.key in table.totals ? table.totals[c.key] : '';
      return value === '' ? '' : formatCell(value, c.type);
    });
    doc.font('Bold').fontSize(8);
    const heights = texts.map((text, i) =>
      doc.heightOfString(text || ' ', { width: columns[i].width - 8 }),
    );
    const rowHeight = Math.max(20, Math.max(...heights) + 8);
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = 48;
      y = drawTableHeader(doc, columns, y);
    }
    const tableWidth = columns.reduce((total, column) => total + column.width, 0);
    doc.save();
    doc.rect(MARGIN, y, tableWidth, 0.7).fill(COLORS.ink);
    doc.restore();
    drawGridRow(doc, columns, y, rowHeight, { color: COLORS.ink, lineWidth: 0.45 });
    doc.font('Bold').fontSize(8).fillColor(COLORS.ink);
    let x = MARGIN;
    texts.forEach((text, i) => {
      doc.text(text, x + 4, y + 5, {
        width: columns[i].width - 8,
        align: columns[i].align || 'left',
        lineGap: 1,
      });
      x += columns[i].width;
    });
    y += rowHeight;
  }
  return y + 14;
}

function drawHeader(doc, model) {
  doc.font('Bold').fontSize(15).fillColor(COLORS.ink);
  doc.text(model.orgName, MARGIN, MARGIN, { width: CONTENT_WIDTH - 150 });
  doc.font('Body').fontSize(7.5).fillColor(COLORS.muted);
  doc.text(`Downloaded ${formatDateTimePKT(model.generatedAt)}`, MARGIN, MARGIN + 2, {
    width: CONTENT_WIDTH,
    align: 'right',
  });
  doc.font('Bold').fontSize(19).fillColor(COLORS.ink);
  doc.text(model.title, MARGIN, MARGIN + 32, { width: CONTENT_WIDTH });
  doc.font('Body').fontSize(9).fillColor(COLORS.muted);
  doc.text(model.subtitle, MARGIN, MARGIN + 58, { width: CONTENT_WIDTH });
  doc.save();
  doc.moveTo(MARGIN, MARGIN + 76).lineTo(MARGIN + CONTENT_WIDTH, MARGIN + 76)
    .lineWidth(1).strokeColor(COLORS.ink).stroke();
  doc.restore();
  let y = MARGIN + 86;

  // Metadata in two columns.
  const meta = model.meta.filter((m) => m.label !== 'Organization');
  doc.font('Body').fontSize(7.4);
  for (let i = 0; i < meta.length; i += 2) {
    const pair = meta.slice(i, i + 2);
    pair.forEach((m, idx) => {
      const x = MARGIN + idx * (CONTENT_WIDTH / 2);
      doc.fillColor(COLORS.muted).text(`${m.label}:`, x, y, {
        width: 80,
        continued: false,
      });
      doc.fillColor(COLORS.ink).text(String(m.value), x + 82, y, {
        width: CONTENT_WIDTH / 2 - 88,
        ellipsis: true,
      });
    });
    y += 12;
  }
  y += 4;

  // Summary cards, 3 per row.
  if (model.summary.length) {
    const perRow = 3;
    const gap = 6;
    const cardWidth = (CONTENT_WIDTH - gap * (perRow - 1)) / perRow;
    const cardHeight = 46;
    model.summary.forEach((item, index) => {
      if (index > 0 && index % perRow === 0) y += cardHeight + gap;
      const x = MARGIN + (index % perRow) * (cardWidth + gap);
      doc.save();
      doc.roundedRect(x, y, cardWidth, cardHeight, 5)
        .lineWidth(0.6).strokeColor(COLORS.border).stroke();
      doc.restore();
      doc.font('Body').fontSize(6.8).fillColor(COLORS.muted);
      doc.text(item.label.toUpperCase(), x + 8, y + 8, { width: cardWidth - 16 });
      doc.font('Bold').fontSize(10).fillColor(COLORS.ink);
      doc.text(String(item.value), x + 8, y + 20, {
        width: cardWidth - 16,
        ellipsis: true,
      });
    });
    y += cardHeight + 16;
  }
  return y;
}

export function renderReportPdf(model) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: MARGIN,
        bufferPages: true,
        info: {
          Title: model.title || 'Report',
          Author: model.orgName || '',
          Creator: 'REC Contribution Management',
        },
      });
      setupFonts(doc);
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawHeader(doc, model);
      for (const table of model.tables) {
        if (y > PAGE_HEIGHT - 140) {
          doc.addPage();
          y = 48;
        }
        y = drawTable(doc, table, y);
      }

      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i += 1) {
        doc.switchToPage(range.start + i);
        const oldBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.save();
        doc.moveTo(MARGIN, PAGE_HEIGHT - 46).lineTo(MARGIN + CONTENT_WIDTH, PAGE_HEIGHT - 46)
          .lineWidth(0.5).strokeColor(COLORS.border).stroke();
        doc.font('Body').fontSize(7).fillColor(COLORS.muted);
        doc.text(
          `${model.orgName} · Downloaded by ${model.generatedBy} · ${formatDateTimePKT(model.generatedAt)}`,
          MARGIN,
          PAGE_HEIGHT - 38,
          { width: CONTENT_WIDTH - 80, lineBreak: false, ellipsis: true },
        );
        doc.text(`Page ${i + 1} of ${range.count}`, MARGIN, PAGE_HEIGHT - 38, {
          width: CONTENT_WIDTH,
          align: 'right',
          lineBreak: false,
        });
        doc.restore();
        doc.page.margins.bottom = oldBottom;
      }
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export function renderReceiptPdf(receipt) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        info: {
          Title: `Receipt ${receipt.receiptNo}`,
          Author: receipt.orgName,
          Creator: 'REC Contribution Management',
        },
      });
      setupFonts(doc);
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = 46;
      const right = PAGE_WIDTH - 46;
      const width = right - left;

      doc.save();
      doc.roundedRect(left, 40, width, 500, 10).lineWidth(1).strokeColor(COLORS.border).stroke();
      doc.restore();

      doc.font('Bold').fontSize(18).fillColor(COLORS.ink);
      doc.text(receipt.orgName, left + 26, 64, { width: width - 200 });
      doc.font('Body').fontSize(8.5).fillColor(COLORS.muted);
      doc.text('FEE PAYMENT RECEIPT', left + 26, 90, { characterSpacing: 1.5 });

      doc.save();
      doc.roundedRect(right - 170, 62, 144, 48, 6).fillAndStroke(COLORS.soft, COLORS.border);
      doc.restore();
      doc.font('Body').fontSize(7).fillColor(COLORS.muted);
      doc.text('RECEIPT NO.', right - 158, 70, { width: 120 });
      doc.font('Bold').fontSize(11).fillColor(COLORS.ink);
      doc.text(receipt.receiptNo, right - 158, 83, { width: 120 });

      doc.save();
      doc.moveTo(left + 26, 124).lineTo(right - 26, 124).lineWidth(1).strokeColor(COLORS.ink).stroke();
      doc.restore();

      const fields = [
        ['Student Name', receipt.studentName],
        ['Registration No.', receipt.registrationNo],
        ["Father's Name", receipt.fatherName],
        ['Class', receipt.className],
        ['Payment Date', dateLabel(receipt.paymentDate)],
        ['Payment Method', receipt.methodLabel],
        ['Transaction No.', receipt.transactionNo],
        ['Accountant', receipt.accountantName],
      ];
      let y = 142;
      fields.forEach((field, index) => {
        const col = index % 2;
        const x = left + 26 + col * (width / 2);
        if (col === 0 && index > 0) y += 34;
        doc.font('Body').fontSize(7).fillColor(COLORS.muted);
        doc.text(field[0].toUpperCase(), x, y, { width: width / 2 - 40 });
        doc.font('Bold').fontSize(9.5).fillColor(COLORS.ink);
        doc.text(String(field[1] ?? '—'), x, y + 11, {
          width: width / 2 - 40,
          ellipsis: true,
        });
      });

      y += 48;
      doc.save();
      doc.roundedRect(left + 26, y, width - 52, 66, 8).fillAndStroke('#EEF2FF', '#C7D2FE');
      doc.restore();
      doc.font('Body').fontSize(7.5).fillColor('#4338CA');
      doc.text('AMOUNT RECEIVED', left + 42, y + 13, { characterSpacing: 1 });
      doc.font('Bold').fontSize(22).fillColor('#312E81');
      doc.text(money(receipt.amountPaisa), left + 42, y + 28, { width: width - 100 });

      y += 84;
      const rows = [
        ['Previous Balance', money(receipt.previousBalancePaisa)],
        ['Amount Received', money(receipt.amountPaisa)],
        ['Remaining Balance', money(receipt.remainingBalancePaisa)],
      ];
      doc.font('Body').fontSize(8.5);
      rows.forEach((row, index) => {
        if (index === rows.length - 1) {
          doc.save();
          doc.moveTo(left + 26, y - 3).lineTo(right - 26, y - 3).lineWidth(0.7)
            .strokeColor(COLORS.border).stroke();
          doc.restore();
        }
        doc.fillColor(index === rows.length - 1 ? COLORS.ink : COLORS.muted)
          .font(index === rows.length - 1 ? 'Bold' : 'Body')
          .text(row[0], left + 26, y, { width: width / 2 });
        doc.fillColor(COLORS.ink)
          .font(index === rows.length - 1 ? 'Bold' : 'Body')
          .text(row[1], left + 26, y, { width: width - 52, align: 'right' });
        y += 20;
      });

      if (receipt.reference || receipt.remarks) {
        y += 4;
        doc.font('Body').fontSize(8).fillColor(COLORS.muted);
        if (receipt.reference) doc.text(`Reference: ${receipt.reference}`, left + 26, y, { width: width - 52 });
        y += 12;
        if (receipt.remarks) doc.text(`Remarks: ${receipt.remarks}`, left + 26, y, { width: width - 52 });
        y += 12;
      }

      doc.font('Body').fontSize(7.5).fillColor(COLORS.muted);
      doc.text(
        'This is a computer-generated receipt and is valid without a manual signature. Please retain it for your records.',
        left + 26,
        Math.min(y + 16, 470),
        { width: width - 52 },
      );
      doc.moveTo(left + 26, 500).lineTo(right - 26, 500).lineWidth(0.5)
        .strokeColor(COLORS.border).stroke();
      doc.font('Body').fontSize(7).fillColor(COLORS.muted);
      doc.text(
        `Generated ${formatDateTimePKT(receipt.generatedAt)} · ${receipt.orgName}`,
        left + 26,
        510,
        { width: width - 52 },
      );

      if (receipt.status === 'void') {
        doc.save();
        doc.rotate(-24, { origin: [PAGE_WIDTH / 2, 300] });
        doc.font('Bold').fontSize(72).fillColor('#DC2626').opacity(0.18);
        doc.text('VOID', 0, 250, { width: PAGE_WIDTH, align: 'center' });
        doc.restore();
        doc.font('Bold').fontSize(9).fillColor(COLORS.red);
        doc.text(
          `VOIDED${receipt.voidReason ? `: ${receipt.voidReason}` : ''}`,
          left + 26,
          552,
          { width: width - 52 },
        );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
