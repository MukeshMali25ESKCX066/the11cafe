import test from 'node:test';
import assert from 'node:assert/strict';
import {orderHistoryTestUtils as utils} from './order-history.js';

test('date range validates calendar dates and requires both endpoints', () => {
  assert.deepEqual(utils.readDateRange({from: '2024-02-29', to: '2024-03-01'}), {
    from: '2024-02-29',
    to: '2024-03-01'
  });
  assert.throws(() => utils.readDateRange({from: '2025-02-29', to: '2025-03-01'}), /YYYY-MM-DD/);
  assert.throws(() => utils.readDateRange({from: '2025-04-02', to: '2025-04-01'}), /on or before/);
  assert.throws(() => utils.readDateRange({from: '2025-04-01'}), /both a start and end date/);
});

test('date filters convert Indian calendar boundaries to the database session timezone', () => {
  const result = utils.dateFilter('o.created_at', {from: '2026-01-01', to: '2026-01-01'});
  assert.match(result.sql, /CONVERT_TZ\(\?, '\+05:30', @@session\.time_zone\)/);
  assert.deepEqual(result.values, ['2026-01-01 00:00:00', '2026-01-02 00:00:00']);
  assert.deepEqual(utils.dateFilter('o.created_at', {from: null, to: null}), {sql: '', values: []});
});

test('history filters validate pagination and status values', () => {
  assert.deepEqual(utils.readFilters({
    from: '2026-01-01',
    to: '2026-01-07',
    status: 'served',
    payment_status: 'received',
    method: 'cash',
    search: ' Table 1 '
  }), {
    from: '2026-01-01',
    to: '2026-01-07',
    status: 'SERVED',
    paymentStatus: 'RECEIVED',
    method: 'CASH',
    search: 'Table 1'
  });
  assert.equal(utils.readPage('3'), 3);
  assert.equal(utils.readPageSize(undefined), 25);
  assert.equal(utils.readFilters({payment_status: 'no_payment_required'}).paymentStatus, 'NO_PAYMENT_REQUIRED');
  assert.throws(() => utils.readPage('0'), /positive whole number/);
  assert.throws(() => utils.readPageSize('101'), /from 1 to 100/);
  assert.throws(() => utils.readFilters({status: 'UNKNOWN'}), /Invalid order status/);
});

test('daily aggregation keeps collection on payment dates and excludes pending/rejected amounts from revenue', () => {
  const rows = utils.mergeDailyRows(
    [{date: '2026-01-01', orders: 2, gross_sales: 350, cancelled: 1, items_sold: 2, unique_customers: 1, average_order_value: 350}],
    [{date: '2026-01-02', cash: 100, upi: 200, other_collected: 75}],
    [{date: '2026-01-02', pending_payments: 1, pending_amount: 80, rejected_payments: 1}]
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].collected_revenue, 0);
  assert.equal(rows[1].collected_revenue, 300);
  assert.equal(rows[1].other_collected, 75);
  assert.equal(rows[1].pending_amount, 80);
  assert.equal(rows[1].rejected_payments, 1);
});

test('CSV cells quote content and neutralize spreadsheet formulas', () => {
  assert.equal(utils.csvCell('cafe, "special"'), '"cafe, ""special"""');
  assert.equal(utils.csvCell('=HYPERLINK("https://example.test")'), `"'=HYPERLINK(""https://example.test"")"`);
});
