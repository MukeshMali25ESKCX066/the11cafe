import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateCustomerPayment, normalizeMobile} from './customer-ledger.js';

test('mobile normalization accepts international and local input and rejects invalid numbers', () => {
  assert.equal(normalizeMobile('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeMobile('9876543210'), '+919876543210');
  assert.equal(normalizeMobile('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeMobile('123'), '');
});

test('customer payments allocate oldest outstanding bills and allow partial payment', () => {
  assert.deepEqual(allocateCustomerPayment(300, [
    {id: 4, paid_amount: 0, amount_due: 200},
    {id: 5, paid_amount: 0, amount_due: 850}
  ]), [
    {id: 4, paid_amount: 200, amount_due: 0, payment_status: 'PAID'},
    {id: 5, paid_amount: 100, amount_due: 750, payment_status: 'PARTIAL'}
  ]);
});

test('customer payment allocation rejects non-positive, excessive, and invalid balances', () => {
  assert.throws(() => allocateCustomerPayment(0, []), /greater than zero/);
  assert.throws(() => allocateCustomerPayment(101, [{id: 1, paid_amount: 0, amount_due: 100}]), /exceeds/);
  assert.throws(() => allocateCustomerPayment(10, [{id: 1, paid_amount: 0, amount_due: -1}]), /invalid outstanding/);
});