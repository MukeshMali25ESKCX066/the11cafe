import assert from 'node:assert/strict';
import test from 'node:test';
import {primaryOrderAction, selectedSessionOrder, tableStatus} from './tables-domain.js';

test('table status keeps pending, occupied, billing and available states separate', () => {
  assert.equal(tableStatus({pending_order_payments: 1}), 'Pending');
  assert.equal(tableStatus({accepted_orders: 1}), 'Occupied');
  assert.equal(tableStatus({session_status: 'PAYMENT_REQUESTED'}), 'Billing');
  assert.equal(tableStatus({session_id: 12}), 'Billing');
  assert.equal(tableStatus({}), 'Available');
});

test('delivery action is enabled for accepted, preparing and ready orders', () => {
  assert.equal(primaryOrderAction('NEW')?.status, 'ACCEPTED');
  assert.equal(primaryOrderAction('ACCEPTED')?.status, 'SERVED');
  assert.equal(primaryOrderAction('PREPARING')?.status, 'SERVED');
  assert.equal(primaryOrderAction('READY')?.status, 'SERVED');
  assert.equal(primaryOrderAction('SERVED'), null);
  assert.equal(primaryOrderAction('CANCELLED'), null);
});

test('selected session order never falls back to another table session', () => {
  const tableOneOrders = [{id: 10, status: 'READY'}];
  const tableTwoOrders = [{id: 20, status: 'PREPARING'}];
  assert.equal(selectedSessionOrder(tableOneOrders, 10)?.id, 10);
  assert.equal(selectedSessionOrder(tableTwoOrders, 10)?.id, 20);
  assert.equal(selectedSessionOrder([], 10), null);
});
