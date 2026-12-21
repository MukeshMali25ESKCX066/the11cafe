const nonNegativeCents = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(Math.round(number * 100), 0) : 0;
};

export function getSessionClosureReadiness({
  sessionStatus,
  pendingOrders = 0,
  pendingOrderPayments = 0,
  pendingPaymentRequests = 0,
  pendingUpiPayments = 0,
  pendingCashPayments = 0,
  grandTotal = 0,
  paidAmount = 0,
  amountDue = 0
}) {
  const totalCents = nonNegativeCents(grandTotal);
  const paidCents = nonNegativeCents(paidAmount);
  const dueCents = Math.max(nonNegativeCents(amountDue), totalCents - paidCents, 0);
  const due = dueCents / 100;
  const pendingOrderCount = Math.max(Number(pendingOrders) || 0, 0);
  const pendingOrderPaymentCount = Math.max(Number(pendingOrderPayments) || 0, 0);
  const pendingPaymentRequestCount = Math.max(Number(pendingPaymentRequests) || 0, 0);
  const pendingUpiPaymentCount = Math.max(Number(pendingUpiPayments) || 0, 0);
  const pendingCashPaymentCount = Math.max(Number(pendingCashPayments) || 0, 0);
  const zeroAmount = totalCents === 0 && paidCents === 0 && dueCents === 0;
  const blockers = [];

  if (sessionStatus === 'CLOSED') {
    blockers.push({code: 'already_closed', count: 1, message: 'This session is already closed.'});
  }
  if (pendingOrderCount) {
    blockers.push({
      code: 'orders_pending',
      count: pendingOrderCount,
      message: `${pendingOrderCount} order(s) are not served or cancelled.`
    });
  }
  if (pendingUpiPaymentCount) {
    blockers.push({
      code: 'upi_unverified',
      count: pendingUpiPaymentCount,
      message: `${pendingUpiPaymentCount} UPI payment(s) are not verified.`
    });
  }
  if (pendingCashPaymentCount) {
    blockers.push({
      code: 'cash_unreceived',
      count: pendingCashPaymentCount,
      message: `${pendingCashPaymentCount} cash payment(s) have not been received.`
    });
  }
  const classifiedPendingPayments = pendingUpiPaymentCount + pendingCashPaymentCount;
  const unclassifiedPendingPayments = Math.max(0,
    pendingOrderPaymentCount + pendingPaymentRequestCount - classifiedPendingPayments);
  if (unclassifiedPendingPayments) {
    blockers.push({
      code: 'payments_pending',
      count: unclassifiedPendingPayments,
      message: `${unclassifiedPendingPayments} payment request(s) need action.`
    });
  }
  if (due > 0) {
    blockers.push({
      code: 'outstanding_balance',
      amount: due,
      message: `Outstanding balance is ₹${due.toFixed(2)}.`
    });
  }

  const eligible = blockers.length === 0;
  return {
    eligible,
    zeroAmountEligible: eligible && zeroAmount,
    pendingOrders: pendingOrderCount,
    pendingOrderPayments: pendingOrderPaymentCount,
    pendingPaymentRequests: pendingPaymentRequestCount,
    outstandingBalance: due,
    blockers,
    reasons: blockers.map(blocker => blocker.message)
  };
}
