import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_NOTIFICATION_REMINDERS,
  NOTIFICATION_REMINDER_INTERVAL_SECONDS,
  isZeroBalanceSession,
  nextNotificationReminder,
  validateSessionSettlement,
} from "./notification-domain.js";

test("notification reminders recur every 30 seconds and stop after three repeats", () => {
  assert.equal(NOTIFICATION_REMINDER_INTERVAL_SECONDS, 30);
  assert.equal(MAX_NOTIFICATION_REMINDERS, 3);
  assert.deepEqual(nextNotificationReminder(0), { reminderCount: 1, nextReminderInSeconds: 30 });
  assert.deepEqual(nextNotificationReminder(1), { reminderCount: 2, nextReminderInSeconds: 30 });
  assert.deepEqual(nextNotificationReminder(2), { reminderCount: 3, nextReminderInSeconds: null });
  assert.equal(nextNotificationReminder(3), null);
});

test("partial settlement records paid amount and remaining Khata due", () => {
  assert.deepEqual(
    validateSessionSettlement({
      grandTotal: 850,
      paidAmount: 300,
      customerId: 7,
      method: "CASH",
    }),
    { total: 850, paid: 300, amountDue: 550 },
  );
});

test("full settlement does not require a customer account", () => {
  assert.deepEqual(
    validateSessionSettlement({
      grandTotal: 850,
      paidAmount: 850,
      customerId: null,
      method: "UPI",
    }),
    { total: 850, paid: 850, amountDue: 0 },
  );
});

test("unpaid due requires a customer and invalid overpayment is rejected", () => {
  assert.throws(
    () => validateSessionSettlement({ grandTotal: 850, paidAmount: 0, customerId: null, method: null }),
    /Choose a customer account/,
  );
  assert.throws(
    () => validateSessionSettlement({ grandTotal: 850, paidAmount: 900, customerId: 7, method: "CASH" }),
    /between zero and the bill total/,
  );
  assert.throws(
    () => validateSessionSettlement({ grandTotal: 850, paidAmount: 100, customerId: 7, method: "OTHER" }),
    /Choose and verify Cash or UPI/,
  );
});

test("zero-value sessions can close without a payment record", () => {
  assert.equal(isZeroBalanceSession({ grandTotal: 0, paidAmount: 0, amountDue: 0 }), true);
  assert.equal(isZeroBalanceSession({ grandTotal: 20, paidAmount: 20, amountDue: 0 }), false);
  assert.equal(isZeroBalanceSession({ grandTotal: 0, paidAmount: 0, amountDue: 1 }), false);
});
