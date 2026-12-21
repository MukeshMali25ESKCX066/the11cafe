import assert from 'node:assert/strict';
import test from 'node:test';
import { getSessionClosureReadiness } from './session-lifecycle.js';

const settledSession = {
  sessionStatus: 'ACTIVE',
  pendingOrders: 0,
  pendingOrderPayments: 0,
  pendingPaymentRequests: 0,
  grandTotal: 125,
  paidAmount: 125,
  amountDue: 0
};

test('a settled session is eligible only for a separate manual close', () => {
  const ready = getSessionClosureReadiness(settledSession);
  assert.equal(ready.eligible, true);
  assert.equal('autoCloseEligible' in ready, false);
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
  assert.equal(readiness.reasons.length, 3);
  assert.deepEqual(readiness.blockers.map(blocker => blocker.code), [
    'orders_pending', 'payments_pending', 'outstanding_balance'
  ]);
});

test('closure blockers identify unverified UPI and unreceived cash separately', () => {
  const readiness = getSessionClosureReadiness({
    ...settledSession,
    pendingOrderPayments: 2,
    pendingUpiPayments: 1,
    pendingCashPayments: 1
  });

  assert.deepEqual(readiness.blockers.map(blocker => blocker.code), [
    'upi_unverified', 'cash_unreceived'
  ]);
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
