export const NOTIFICATION_REMINDER_INTERVAL_SECONDS = 30;
export const MAX_NOTIFICATION_REMINDERS = 3;

export function nextNotificationReminder(reminderCount) {
  const count = Number(reminderCount);
  if (!Number.isInteger(count) || count < 0 || count >= MAX_NOTIFICATION_REMINDERS) {
    return null;
  }
  const nextCount = count + 1;
  return {
    reminderCount: nextCount,
    nextReminderInSeconds: nextCount < MAX_NOTIFICATION_REMINDERS
      ? NOTIFICATION_REMINDER_INTERVAL_SECONDS
      : null,
  };
}

export function validateSessionSettlement({ grandTotal, paidAmount, customerId, method }) {
  const total = Math.round(Number(grandTotal) * 100) / 100;
  const paid = Math.round(Number(paidAmount) * 100) / 100;
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("The bill has no payable amount.");
  }
  if (!Number.isFinite(paid) || paid < 0 || paid > total) {
    throw new Error("The received amount must be between zero and the bill total.");
  }
  if (paid > 0 && !["CASH", "UPI"].includes(method)) {
    throw new Error("Choose and verify Cash or UPI before recording a received amount.");
  }
  const amountDue = Math.round((total - paid) * 100) / 100;
  if (amountDue > 0 && (!Number.isSafeInteger(Number(customerId)) || Number(customerId) < 1)) {
    throw new Error("Choose a customer account for the remaining due.");
  }
  return { total, paid, amountDue };
}

export function isZeroBalanceSession({ grandTotal, paidAmount, amountDue }) {
  const total = Number(grandTotal);
  const paid = Number(paidAmount);
  const due = Number(amountDue);
  return Number.isFinite(total)
    && Number.isFinite(paid)
    && Number.isFinite(due)
    && total === 0
    && paid === 0
    && due === 0;
}
