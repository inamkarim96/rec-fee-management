import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionPaymentPosition } from '../src/services/reports.js';

test('session payment positions distinguish overpayment, paid, partial and unpaid', () => {
  assert.equal(sessionPaymentPosition(10000, 12000).status, 'OVERPAID');
  assert.equal(sessionPaymentPosition(10000, 12000).overpaidPaisa, 2000);
  assert.equal(sessionPaymentPosition(10000, 10000).status, 'PAID');
  assert.equal(sessionPaymentPosition(10000, 4000).status, 'PARTIAL');
  assert.equal(sessionPaymentPosition(10000, 4000).ratio, 0.4);
  assert.equal(sessionPaymentPosition(10000, 4000).outstandingPaisa, 6000);
  assert.equal(sessionPaymentPosition(10000, 0).status, 'UNPAID');
});

test('zero dues have no ratio and a payment is shown as credit', () => {
  assert.equal(sessionPaymentPosition(0, 0).status, 'NO_DUES');
  const credit = sessionPaymentPosition(0, 500);
  assert.equal(credit.status, 'OVERPAID');
  assert.equal(credit.ratio, null);
  assert.equal(credit.overpaidPaisa, 500);
});
