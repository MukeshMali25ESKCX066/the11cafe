import assert from 'node:assert/strict';
import test from 'node:test';
import { getSessionClosureReadiness } from './session-lifecycle.js';

const settledSession = {
  sessionStatus: 'ACTIVE',
  finalBillRequestedAt: '2026-01-01T10:00:00Z',
  pendingOrders: 0,
  pendingOrderPayments: 0,
  pendingPaymentRequests: 0,
  grandTotal: 125,
  paidAmount: 125,
  amountDue: 0
};

test('a settled session is eligible for manual closure and delivery-triggered auto-close', () => {
  const ready = getSessionClosureReadiness(settledSession);
  assert.equal(ready.eligible, true);
  assert.equal(ready.autoCloseEligible, true);

  const withoutFinalBillRequest = getSessionClosureReadiness({ ...settledSession, finalBillRequestedAt: null });
  assert.equal(withoutFinalBillRequest.eligible, true);
  assert.equal(withoutFinalBillRequest.autoCloseEligible, true);
});

test('pending orders, payments, or outstanding balance block session closure', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    pendingOrders: 1,
    pendingOrderPayments: 2,
    pendingPaymentRequests: 1,
    amountDue: 20
  });

  assert.equal(readiness.eligible, false);
  assert.equal(readiness.autoCloseEligible, false);
  assert.equal(readiness.reasons.length, 4);
});

test('a cancelled order without a recorded reason blocks session closure', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    cancelledOrdersMissingReasons: 1
  });

  assert.equal(readiness.eligible, false);
  assert.match(readiness.reasons[0], /cancelled order has no recorded reason/);
});

test('unpaid amount is calculated from total and verified payments', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    paidAmount: 100,
    amountDue: 0
  });

  assert.equal(readiness.eligible, false);
  assert.equal(readiness.outstandingBalance, 25);
});

test('approved Khata credit reconciles the bill without counting as cash or UPI', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    paidAmount: 75,
    amountDue: 50,
    khataCredit: 50
  });

  assert.equal(readiness.eligible, true);
  assert.equal(readiness.outstandingBalance, 0);
  assert.equal(readiness.khataCredit, 50);
});

test('Khata credit cannot exceed the remaining bill amount', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    paidAmount: 100,
    amountDue: 25,
    khataCredit: 80
  });

  assert.equal(readiness.eligible, true);
  assert.equal(readiness.khataCredit, 25);
  assert.equal(readiness.outstandingBalance, 0);
});

test('zero-amount sessions need no payment or final-bill request but remain blocked by pending work', () => {
  const zeroAmount = getSessionClosureReadiness({
    sessionStatus: 'ACTIVE',
    pendingOrders: 0,
    pendingOrderPayments: 0,
    pendingPaymentRequests: 0,
    grandTotal: 0,
    paidAmount: 0,
    amountDue: 0
  });
  assert.equal(zeroAmount.eligible, true);
  assert.equal(zeroAmount.autoCloseEligible, true);
  assert.equal(zeroAmount.zeroAmountEligible, true);

  const withPendingOrder = getSessionClosureReadiness({
    sessionStatus: 'ACTIVE',
    pendingOrders: 1,
    grandTotal: 0,
    paidAmount: 0,
    amountDue: 0
  });
  assert.equal(withPendingOrder.eligible, false);
  assert.equal(withPendingOrder.zeroAmountEligible, false);
});

test('a closed session cannot be closed again', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    sessionStatus: 'CLOSED'
  });

  assert.equal(readiness.eligible, false);
  assert.deepEqual(readiness.reasons, ['This session is already closed.']);
});
