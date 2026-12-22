const nonNegativeNumber = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(number, 0) : 0;
};

export function getSessionClosureReadiness({
  sessionStatus,
  finalBillRequestedAt,
  pendingOrders = 0,
  pendingOrderPayments = 0,
  pendingPaymentRequests = 0,
  cancelledOrdersMissingReasons = 0,
  grandTotal = 0,
  paidAmount = 0,
  amountDue = 0,
  khataCredit = 0
}) {
  const total = nonNegativeNumber(grandTotal);
  const paid = nonNegativeNumber(paidAmount);
  const credit = Math.min(nonNegativeNumber(khataCredit), Math.max(total - paid, 0));
  const due = Math.max(nonNegativeNumber(amountDue) - credit, total - paid - credit, 0);
  const pendingOrderCount = nonNegativeNumber(pendingOrders);
  const pendingOrderPaymentCount = nonNegativeNumber(pendingOrderPayments);
  const pendingPaymentRequestCount = nonNegativeNumber(pendingPaymentRequests);
  const cancelledOrderReasonCount = nonNegativeNumber(cancelledOrdersMissingReasons);
  const zeroAmount = total === 0 && paid === 0 && due === 0;
  const reasons = [];

  if (sessionStatus === 'CLOSED') reasons.push('This session is already closed.');
  if (pendingOrderCount) reasons.push(`${pendingOrderCount} order${pendingOrderCount === 1 ? '' : 's'} ${pendingOrderCount === 1 ? 'is' : 'are'} not served yet.`);
  if (pendingOrderPaymentCount) reasons.push(`${pendingOrderPaymentCount} order payment request(s) are pending.`);
  if (pendingPaymentRequestCount) reasons.push(`${pendingPaymentRequestCount} final bill payment request(s) need action.`);
  if (cancelledOrderReasonCount) reasons.push(`${cancelledOrderReasonCount} cancelled order${cancelledOrderReasonCount === 1 ? ' has' : 's have'} no recorded reason.`);
  if (due > 0) reasons.push(`Outstanding balance is ₹${due.toFixed(2)}.`);

  const eligible = reasons.length === 0;
  return {
    eligible,
    autoCloseEligible: eligible,
    zeroAmountEligible: eligible && zeroAmount,
    pendingOrders: pendingOrderCount,
    pendingOrderPayments: pendingOrderPaymentCount,
    pendingPaymentRequests: pendingPaymentRequestCount,
    khataCredit: credit,
    outstandingBalance: due,
    reasons
  };
}
