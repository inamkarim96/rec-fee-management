import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth.js';
import { getDb } from '../db.js';
import {
  asyncHandler,
  HttpError,
  isValidDateString,
  parseMoneyToPaisa,
  parsePagination,
  validate,
} from '../util.js';
import {
  createPayment,
  correctPayment,
  getPayment,
  getReceipt,
  listPayments,
  reversePayment,
} from '../services/payments.js';

const router = express.Router();

const dateField = z
  .string()
  .refine((v) => isValidDateString(v), 'Enter a valid date (YYYY-MM-DD).');

const paymentSchema = z.object({
  studentId: z.coerce.number().int().positive('Student is required.'),
  classId: z.coerce.number().int().positive('Class is required.'),
  paymentDate: dateField,
  amount: z.union([z.string(), z.number()]),
  method: z.enum(['cash', 'bank', 'online', 'other']).optional().default('cash'),
  reference: z.string().trim().max(120).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(120),
  confirmDuplicate: z.boolean().optional(),
});

function paymentInputFrom(data) {
  const amountPaisa = parseMoneyToPaisa(data.amount);
  if (amountPaisa <= 0) {
    throw new HttpError(422, 'INVALID_AMOUNT', 'Payment amount must be greater than zero.');
  }
  return {
    studentId: data.studentId,
    classId: data.classId,
    paymentDate: data.paymentDate,
    amountPaisa,
    method: data.method,
    reference: data.reference || null,
    remarks: data.remarks || null,
    idempotencyKey: data.idempotencyKey,
    confirmDuplicate: Boolean(data.confirmDuplicate),
  };
}

router.post(
  '/',
  requirePermission('payments.create'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(paymentSchema, req.body);
    const result = await createPayment(db, paymentInputFrom(data), req.user);
    res.status(result.duplicate ? 200 : 201).json(result);
  }),
);

router.get(
  '/',
  requirePermission('payments.create'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize } = parsePagination(req.query, { defaultSize: 20 });
    const result = await listPayments(db, {
      page,
      pageSize,
      from: req.query.from || undefined,
      to: req.query.to || undefined,
      date: req.query.date || undefined,
      studentId: req.query.studentId ? Number(req.query.studentId) : undefined,
      classId: req.query.classId ? Number(req.query.classId) : undefined,
      method: req.query.method || undefined,
      status: req.query.status || undefined,
      search: req.query.search || undefined,
    });
    res.json(result);
  }),
);

router.get(
  '/:id',
  requirePermission('payments.create'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(await getPayment(db, Number(req.params.id)));
  }),
);

const reverseSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a detailed reason.').max(500),
});

router.post(
  '/:id/reverse',
  requirePermission('payments.reverse'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(reverseSchema, req.body);
    const payment = await reversePayment(db, Number(req.params.id), data.reason, req.user);
    res.json({ ok: true, payment });
  }),
);

const correctSchema = paymentSchema.extend({
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  reason: z.string().trim().min(5, 'Please provide a detailed reason.').max(500),
});

router.post(
  '/:id/correct',
  requirePermission('payments.correct'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const data = validate(correctSchema, req.body);
    const input = paymentInputFrom({
      ...data,
      idempotencyKey: data.idempotencyKey || crypto.randomUUID(),
    });
    const result = await correctPayment(db, Number(req.params.id), input, data.reason, req.user);
    res.status(201).json(result);
  }),
);

router.get(
  '/:id/receipt',
  requirePermission('receipts.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    res.json(await getReceipt(db, Number(req.params.id)));
  }),
);

export default router;
