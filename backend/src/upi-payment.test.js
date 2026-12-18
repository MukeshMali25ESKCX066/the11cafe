import assert from 'node:assert/strict';
import test from 'node:test';
import { createUpiLink, validUpiReference } from './upi-payment.js';

const config = {
  upi_id: 'cafe-owner@okaxis',
  payee_name: 'The Elevene 11 Cafe',
  dynamic_amount: true
};

test('UPI link includes the cafe, bill amount and table reference', () => {
  const url = new URL(createUpiLink('bill-ref-123', 850, 'Table T-04', config));
  assert.equal(url.protocol, 'upi:');
  assert.equal(url.searchParams.get('pa'), config.upi_id);
  assert.equal(url.searchParams.get('pn'), config.payee_name);
  assert.equal(url.searchParams.get('am'), '850.00');
  assert.equal(url.searchParams.get('cu'), 'INR');
  assert.equal(url.searchParams.get('tn'), 'Table T-04 Bill');
  assert.equal(url.searchParams.get('tr'), 'bill-ref-123');
});

test('UPI link omits the amount when dynamic amount is disabled', () => {
  const url = new URL(createUpiLink('bill-ref-123', 850, 'Table T-04', {
    ...config,
    dynamic_amount: false
  }));
  assert.equal(url.searchParams.has('am'), false);
});

test('UPI link rejects an invalid merchant VPA', () => {
  assert.throws(
    () => createUpiLink('bill-ref-123', 850, 'Table T-04', { ...config, upi_id: 'not-a-vpa' }),
    /configure the merchant UPI ID/
  );
});

test('UPI transaction references must be non-empty, bounded and single-line', () => {
  assert.equal(validUpiReference('  123456789012  '), true);
  assert.equal(validUpiReference(''), false);
  assert.equal(validUpiReference('x'.repeat(256)), false);
  assert.equal(validUpiReference('12345\n67890'), false);
});
