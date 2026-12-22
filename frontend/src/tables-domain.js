export function tableStatus(table) {
  if (Number(table.pending_order_payments) > 0 || Number(table.new_orders) > 0) return 'Pending';
  if (table.session_status === 'PAYMENT_REQUESTED' || table.final_bill_requested_at) return 'Billing';
  if (Number(table.accepted_orders) > 0) return 'Occupied';
  return table.session_id ? 'Billing' : 'Available';
}

export function primaryOrderAction(status) {
  const actions = {
    NEW: {label: 'Accept Order', status: 'ACCEPTED'},
    ACCEPTED: {label: 'Mark as Delivered', status: 'SERVED'},
    PREPARING: {label: 'Mark as Delivered', status: 'SERVED'},
    READY: {label: 'Mark as Delivered', status: 'SERVED'}
  };
  return actions[String(status || '').toUpperCase()] || null;
}

export function selectedSessionOrder(orders, selectedOrderId) {
  const available = Array.isArray(orders) ? orders : [];
  return available.find(order => order.id === selectedOrderId)
    || available.find(order => ['NEW','ACCEPTED','PREPARING','READY'].includes(order.status))
    || available[available.length - 1]
    || null;
}
