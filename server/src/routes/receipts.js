import express from 'express';
import { requirePermission } from '../auth.js';
import { writeAudit } from '../audit.js';
import { getDb } from '../db.js';
import { asyncHandler, parsePagination } from '../util.js';
import { getReceipt, listReceipts } from '../services/payments.js';
import { buildReceiptDocument } from '../export/document.js';
import { renderReceiptPdf } from '../export/pdf.js';

const router = express.Router();

router.get(
  '/',
  requirePermission('receipts.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query, { defaultSize: 20 });
    const result = await listReceipts(db, {
      page,
      pageSize,
      search: req.query.search || undefined,
      from: req.query.from || undefined,
      to: req.query.to || undefined,
      studentId: req.query.studentId ? Number(req.query.studentId) : undefined,
      classId: req.query.classId ? Number(req.query.classId) : undefined,
      status: req.query.status || undefined,
    });
    res.json(result);
  }),
);

router.get(
  '/:id',
  requirePermission('receipts.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(await getReceipt(db, req.params.id));
  }),
);

router.get(
  '/:id/pdf',
  requirePermission('receipts.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const receipt = await getReceipt(db, req.params.id);
    const model = buildReceiptDocument(receipt);
    const buffer = await renderReceiptPdf(model);
    await writeAudit(db, {
      user: req.user,
      action: 'receipt.print',
      entityType: 'receipt',
      entityId: receipt.id,
      newValues: { receiptNo: receipt.receiptNo, paymentId: receipt.paymentId },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${receipt.receiptNo.replace(/[^A-Za-z0-9_-]/g, '-')}.pdf"`,
    );
    res.send(buffer);
  }),
);

export default router;
