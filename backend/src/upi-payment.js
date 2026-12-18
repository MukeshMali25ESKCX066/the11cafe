export function validUpiVpa(value) {
  return /^[A-Za-z0-9._-]{2,128}@[A-Za-z0-9.-]{2,64}$/.test(String(value || '').trim());
}

export function validUpiReference(value) {
  const reference = String(value || '').trim();
  return reference.length > 0 && reference.length <= 255 && !/[\u0000-\u001f\u007f]/.test(reference);
}

export function createUpiLink(reference, amount, tableName, config) {
  const upiId = String(config?.upi_id || '').trim();
  if (!validUpiVpa(upiId)) {
    throw new Error('UPI payments are not configured. Ask the cafe manager to configure the merchant UPI ID.');
  }
  const payeeName = String(config.payee_name || '').trim();
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName.slice(0, 70),
    cu: 'INR',
    tn: `${tableName} Bill`.slice(0, 80),
    tr: reference
  });
  if (config.dynamic_amount) params.set('am', Number(amount).toFixed(2));
  return `upi://pay?${params.toString()}`;
}
