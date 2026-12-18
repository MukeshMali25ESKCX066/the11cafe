const notificationPriority = {
  SESSION_END_REQUESTED: 0,
  UPI_PAYMENT_REQUESTED: 1,
  CASH_PAYMENT_REQUESTED: 1,
  BILL_REQUESTED: 1,
  NEW_ORDER: 2,
};

export function sortPendingNotifications(notifications) {
  return notifications
    .filter((notification) => !notification.resolved_at)
    .sort((left, right) => {
      const priorityDifference =
        (notificationPriority[left.notification_type] ?? 2)
        - (notificationPriority[right.notification_type] ?? 2);
      if (priorityDifference) return priorityDifference;
      return new Date(left.created_at) - new Date(right.created_at)
        || Number(left.id) - Number(right.id);
    });
}

export function mergeNotifications(current, incoming) {
  const merged = new Map(current.map((notification) => [Number(notification.id), notification]));
  for (const notification of incoming) {
    const id = Number(notification.id);
    const previous = merged.get(id);
    merged.set(id, previous ? { ...previous, ...notification } : notification);
  }
  return [...merged.values()].sort(
    (left, right) => new Date(right.created_at) - new Date(left.created_at),
  );
}
