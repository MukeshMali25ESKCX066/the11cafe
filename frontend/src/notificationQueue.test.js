import assert from "node:assert/strict";
import test from "node:test";
import { mergeNotifications, sortPendingNotifications } from "./notificationQueue.js";

const notification = (id, type, created_at = "2026-01-01T10:00:00Z", extra = {}) => ({
  id,
  notification_type: type,
  created_at,
  resolved_at: null,
  ...extra,
});

test("payment and session notifications are queued before older orders", () => {
  const queue = sortPendingNotifications([
    notification(1, "NEW_ORDER", "2026-01-01T10:00:00Z"),
    notification(2, "CASH_PAYMENT_REQUESTED", "2026-01-01T10:02:00Z"),
    notification(3, "SESSION_END_REQUESTED", "2026-01-01T10:03:00Z"),
    notification(4, "UPI_PAYMENT_REQUESTED", "2026-01-01T10:01:00Z"),
    notification(5, "BILL_REQUESTED", "2026-01-01T10:00:00Z"),
  ]);

  assert.deepEqual(queue.map((row) => row.id), [3, 5, 4, 2, 1]);
});

test("resolved alerts do not appear in the pending queue", () => {
  const queue = sortPendingNotifications([
    notification(1, "NEW_ORDER", undefined, { resolved_at: "2026-01-01T10:01:00Z" }),
    notification(2, "CASH_PAYMENT_REQUESTED"),
  ]);

  assert.deepEqual(queue.map((row) => row.id), [2]);
});

test("duplicate socket events merge by notification ID without duplicating alerts", () => {
  const current = [notification(1, "NEW_ORDER", undefined, { read_at: "2026-01-01T10:01:00Z" })];
  const merged = mergeNotifications(current, [
    notification(1, "NEW_ORDER", undefined, { payload: { order_id: 1 } }),
    notification(2, "CASH_PAYMENT_REQUESTED"),
  ]);

  assert.equal(merged.length, 2);
  assert.ok(merged.find((row) => row.id === 1).read_at);
});
