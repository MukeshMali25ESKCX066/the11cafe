export function normalizeMobile(value) {
  let mobile = String(value || '').trim().replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(mobile)) return '';
  const digits = mobile.replace(/^\+/, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return '';
  return `+${digits}`;
}

export function allocateCustomerPayment(amount, bills) {
  const paymentAmount = Number(amount);
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new Error('Payment amount must be greater than zero');
  }
  let remaining = Math.round(paymentAmount * 100);
  const allocations = [];
  for (const bill of bills) {
    if (remaining <= 0) break;
    const outstanding = Math.round(Number(bill.amount_due) * 100);
    if (!Number.isSafeInteger(outstanding) || outstanding < 0) {
      throw new Error('A bill has an invalid outstanding amount');
    }
    if (!outstanding) continue;
    const applied = Math.min(remaining, outstanding);
    const paidAmount = Math.round((Number(bill.paid_amount) * 100 || 0) + applied);
    const amountDue = outstanding - applied;
    allocations.push({
      id: bill.id,
      paid_amount: paidAmount / 100,
      amount_due: amountDue / 100,
      payment_status: amountDue === 0 ? 'PAID' : 'PARTIAL'
    });
    remaining -= applied;
  }
  if (remaining) throw new Error('Payment exceeds the current bill balances');
  return allocations;
}