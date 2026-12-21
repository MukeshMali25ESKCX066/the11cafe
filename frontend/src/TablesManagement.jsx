import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {createTableQrImage, generateTablePoster} from './qrPoster';
import './tables.css';
import './tables-location.css';
import './tables-theme.css';
import './tables-session.css';
import './qr-poster.css';

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const money = value => `₹${Number(value || 0).toLocaleString('en-IN', {maximumFractionDigits: 2})}`;
const paymentPendingStatuses = ['PENDING', 'SUBMITTED', 'VERIFYING', 'CASH_PENDING'];
const paymentRequestStatuses = ['REQUESTED', 'PROOF_UPLOADED'];

function tableStatus(table) {
  if (table.session_status === 'PAYMENT_REQUESTED' || table.final_bill_requested_at) return 'Billing';
  return table.session_id ? 'Occupied' : 'Available';
}

function formatStatus(status) {
  return String(status || 'PENDING').replaceAll('_', ' ').toLowerCase()
    .replace(/\b\w/g, character => character.toUpperCase());
}

function formatDateTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function formatDuration(minutes) {
  const total = Math.max(0, Number(minutes || 0));
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function tableSessionDuration(table) {
  if (!table.session_started_at) return '—';
  const startedAt = new Date(table.session_started_at).getTime();
  if (!Number.isFinite(startedAt)) return '—';
  return formatDuration(Math.floor((Date.now() - startedAt) / 60000));
}

function PaymentProof({proofId}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!proofId) {
      setUrl('');
      setError('');
      return undefined;
    }

    const controller = new AbortController();
    let objectUrl;
    async function loadProof() {
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${apiBaseUrl}/admin/payment-proofs/${proofId}`, {
          headers: token ? {Authorization: `Bearer ${token}`} : {},
          signal: controller.signal
        });
        if (!response.ok) throw new Error('Could not load payment proof.');
        objectUrl = URL.createObjectURL(await response.blob());
        setUrl(objectUrl);
        setError('');
      } catch (requestError) {
        if (requestError.name !== 'AbortError') setError(requestError.message);
      }
    }

    loadProof();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [proofId]);

  if (!proofId) return null;
  return (
    <details className="session-payment-proof">
      <summary>View payment proof</summary>
      {error && <span role="alert">{error}</span>}
      {url && <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Customer-submitted payment proof"/></a>}
      {!url && !error && <span>Loading proof…</span>}
    </details>
  );
}

function TablesManagement({api, role}) {
  const [tables, setTables] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [session, setSession] = useState(null);
  const sessionRequestVersion = useRef(0);
  const sessionLoadedId = useRef(null);
  const tableRequestInFlight = useRef(false);
  const overviewPaymentsRef = useRef(null);
  const [sessionError, setSessionError] = useState('');
  const [sessionLoading, setSessionLoading] = useState(false);
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeDialogSession, setCloseDialogSession] = useState(null);
  const [closeConfirmed, setCloseConfirmed] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [tableLoading, setTableLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [panelView, setPanelView] = useState('overview');
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [tableName, setTableName] = useState('');
  const [area, setArea] = useState('INDOOR');
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadTables = useCallback(async () => {
    if (tableRequestInFlight.current) return;
    tableRequestInFlight.current = true;
    try {
      const result = await api('/tables');
      setTables(result);
      setSelectedId(current => result.some(table => table.id === current)
        ? current : result[0]?.id ?? null);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      tableRequestInFlight.current = false;
      setTableLoading(false);
    }
  }, [api]);

  const selectedTable = tables.find(table => table.id === selectedId) || null;

  const loadSession = useCallback(async sessionId => {
    const requestVersion = ++sessionRequestVersion.current;
    if (!sessionId) {
      setSession(null);
      setSessionError('');
      setSessionLoading(false);
      sessionLoadedId.current = null;
      return;
    }
    setSessionError('');
    if (sessionLoadedId.current !== sessionId) setSessionLoading(true);
    try {
      const result = await api(`/admin/sessions/${sessionId}`);
      if (requestVersion === sessionRequestVersion.current) {
        setSession(result);
        sessionLoadedId.current = sessionId;
        setSessionError('');
      }
    } catch (requestError) {
      if (requestVersion === sessionRequestVersion.current) setSessionError(requestError.message);
    } finally {
      if (requestVersion === sessionRequestVersion.current) setSessionLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadTables();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') loadTables();
    };
    const timer = window.setInterval(refreshWhenVisible, 15000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [loadTables]);

  useEffect(() => {
    const sessionId = selectedTable?.session_id;
    let active = true;
    const refresh = () => {
      if (active && document.visibilityState === 'visible') loadSession(sessionId);
    };

    refresh();
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      sessionRequestVersion.current += 1;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadSession, selectedTable?.session_id]);

  const filteredTables = useMemo(() => tables.filter(table =>
    table.table_name.toLowerCase().includes(search.trim().toLowerCase())
      && (statusFilter === 'All' || tableStatus(table) === statusFilter)
  ), [tables, search, statusFilter]);
  const tablesByArea = areaName => filteredTables.filter(table =>
    String(table.area || 'INDOOR').toUpperCase() === areaName
  );
  const counts = {
    total: tables.length,
    occupied: tables.filter(table => tableStatus(table) === 'Occupied').length,
    available: tables.filter(table => tableStatus(table) === 'Available').length,
    billing: tables.filter(table => tableStatus(table) === 'Billing').length
  };
  const verifiedPayments = session?.payments || [];
  const orderPaymentRequests = session?.order_payment_requests || [];
  const verifiedByMethod = verifiedPayments.reduce((total, payment) => {
    total[payment.method] = (total[payment.method] || 0) + Number(payment.amount || 0);
    return total;
  }, {});
  const pendingOrderPayments = orderPaymentRequests.filter(request => paymentPendingStatuses.includes(request.status));
  const pendingAmount = pendingOrderPayments.reduce((total, request) => total + Number(request.amount || 0), 0);
  const pendingFinalPayment = session
    && ['AWAITING_METHOD', ...paymentRequestStatuses].includes(session.payment_request_status)
    && Number(session.amount_due) > 0;
  const pendingPaymentTotal = pendingAmount + (pendingFinalPayment ? Number(session.amount_due || 0) : 0);
  const outstanding = Number(session?.closure_readiness?.outstandingBalance ??
    session?.amount_due ?? session?.grand_total ?? 0);
  const sessionOrders = session?.orders || [];
  const sessionPendingPaymentCount = Number(session?.pending_order_payments || 0)
    + Number(session?.pending_payment_requests || 0);
  const newOrderCount = sessionOrders.filter(order => order.status === 'NEW').length;
  const billOrders = sessionOrders.filter(order => order.status !== 'CANCELLED');
  const statusCounts = {
    served: sessionOrders.filter(order => order.status === 'SERVED').length,
    preparing: sessionOrders.filter(order => order.status === 'PREPARING').length,
    pending: sessionOrders.filter(order => !['SERVED', 'CANCELLED'].includes(order.status)).length,
    cancelled: sessionOrders.filter(order => order.status === 'CANCELLED').length
  };

  function selectTable(table) {
    setSelectedId(table.id);
    setPanelView('overview');
    setExpandedOrderId(null);
    loadSession(table.session_id);
    setMessage('');
  }

  async function addTable(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const created = await api('/tables', {
        method: 'POST',
        body: JSON.stringify({table_name: tableName.trim(), area})
      });
      setArea('INDOOR');
      setTableName('');
      setShowAdd(false);
      setMessage('Table added.');
      await loadTables();
      setSelectedId(created.id);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function showQr(table) {
    setError('');
    setMessage('');
    try {
      const result = await api(`/tables/${table.id}/qr`);
      const generatedQr = await createTableQrImage(result.url);
      const qrData = {tableId: table.id, url: result.url, ...generatedQr};
      setQr(qrData);
      await generateTablePoster(table, qrData);
      setMessage(`${table.table_name} QR poster downloaded.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function downloadQr() {
    if (!selectedTable) return setError('Select a table first.');
    try {
      const result = qr?.tableId === selectedTable.id
        ? qr
        : await api(`/tables/${selectedTable.id}/qr`);
      const generatedQr = result.codeImage ? result : await createTableQrImage(result.url);
      const link = document.createElement('a');
      link.href = generatedQr.image;
      link.download = `${selectedTable.table_name.replace(/\s+/g, '-').toLowerCase()}-qr.png`;
      link.click();
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function printQr() {
    if (!selectedTable) return setError('Select a table first.');
    try {
      const result = await api(`/tables/${selectedTable.id}/qr`);
      const qrData = qr?.tableId === selectedTable.id
        ? qr
        : {
          tableId: selectedTable.id,
          url: result.url,
          ...await createTableQrImage(result.url),
        };
      setQr(qrData);
      window.setTimeout(() => window.print(), 250);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function refreshSelected() {
    await loadTables();
    if (selectedTable?.session_id) await loadSession(selectedTable.session_id);
  }

  async function runAction(action, successMessage) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await action();
      setMessage(typeof successMessage === 'function' ? successMessage(result) : successMessage);
      await refreshSelected();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateOrderStatus(order, nextStatus) {
    const body = {};
    if (nextStatus === 'ACCEPTED') {
      const estimate = window.prompt('Estimated preparation time in minutes (1–240):', '15');
      if (estimate === null) return;
      const minutes = Number(estimate);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
        setError('Enter an estimated preparation time from 1 to 240 minutes.');
        return;
      }
      body.estimated_minutes = minutes;
    }
    if (nextStatus === 'CANCELLED') {
      const reason = window.prompt('Reason for rejecting this order:');
      if (reason === null) return;
      if (!reason.trim()) {
        setError('A reason is required to reject an order.');
        return;
      }
      body.reason = reason.trim();
    }
    await runAction(
      () => api(`/orders/${order.id}/status`, {method: 'PATCH', body: JSON.stringify({...body, status: nextStatus})}),
      `Order ${order.order_number || order.slip_no} updated to ${formatStatus(nextStatus)}.`
    );
  }

  async function acceptPendingOrders() {
    const ordersToAccept = sessionOrders.filter(order => order.status === 'NEW');
    if (!ordersToAccept.length || busy) return;
    const estimateValue = window.prompt('Estimated preparation time for these orders in minutes (1–240):', '15');
    if (estimateValue === null) return;
    const estimatedMinutes = Number(estimateValue);
    if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 240) {
      setError('Enter an estimated preparation time from 1 to 240 minutes.');
      return;
    }

    await runAction(async () => {
      const failures = [];
      let accepted = 0;
      for (const order of ordersToAccept) {
        try {
          await api(`/orders/${order.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({status: 'ACCEPTED', estimated_minutes: estimatedMinutes})
          });
          accepted += 1;
        } catch (requestError) {
          failures.push(`#${order.order_number || order.slip_no}: ${requestError.message}`);
        }
      }
      return {accepted, failures};
    }, result => {
      const summary = `${result.accepted} of ${ordersToAccept.length} pending order(s) accepted.`;
      return result.failures.length ? `${summary} ${result.failures.join(' ')}` : summary;
    });
  }

  async function requestFinalBill() {
    if (!session?.session_id) return;
    await runAction(
      () => api(`/sessions/${session.session_id}/request-payment`, {method: 'POST'}),
      result => result.pending
        ? `Final bill requested; ${result.pending_orders} order(s) still need to be served or cancelled.`
        : result.closed ? 'The settled session was closed.' : 'Final bill requested.'
    );
  }

  async function verifyFinalPayment() {
    if (!session?.payment_request_id || role !== 'ADMIN') return;
    const confirmation = session.requested_method === 'CASH'
      ? 'Confirm that the cash amount was physically received.'
      : 'Confirm that the UPI credit appears in the cafe bank or UPI account. A screenshot or UTR alone is not verification.';
    if (!window.confirm(confirmation)) return;
    await runAction(
      () => api(`/admin/payments/${session.payment_request_id}/verify`, {method: 'POST'}),
      `Verified final ${session.requested_method} payment.`
    );
  }

  async function rejectFinalPayment() {
    if (!session?.payment_request_id || role !== 'ADMIN') return;
    const reason = window.prompt('Reason for rejecting this payment request:');
    if (reason === null) return;
    await runAction(
      () => api(`/admin/payments/${session.payment_request_id}/reject`, {
        method: 'POST',
        body: JSON.stringify({reason})
      }),
      'Payment request rejected.'
    );
  }

  async function verifyOrderPayment(request) {
    if (role !== 'ADMIN') return;
    const maxPrepMinutes = Number(session?.max_prep_minutes) || 120;
    const estimateValue = window.prompt(`Preparation estimate for this order in minutes (1–${maxPrepMinutes}):`, '15');
    if (estimateValue === null) return;
    const estimatedMinutes = Number(estimateValue);
    if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > maxPrepMinutes) {
      setError(`Enter an estimated preparation time from 1 to ${maxPrepMinutes} minutes.`);
      return;
    }
    const receivedAmount = request.method === 'CASH'
      ? window.prompt('Cash amount actually received (₹):', String(request.amount ?? ''))
      : undefined;
    if (request.method === 'CASH' && receivedAmount === null) return;
    const confirmation = request.method === 'CASH'
      ? 'Confirm that the cash amount was physically received.'
      : 'Confirm that the UPI credit appears in the cafe bank or UPI account. A screenshot or UTR alone is not verification.';
    if (!window.confirm(confirmation)) return;
    await runAction(
      () => api(`/admin/order-payments/${request.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          prep_minutes: estimatedMinutes,
          received_amount: receivedAmount,
          idempotency_key: crypto.randomUUID()
        })
      }),
      request.method === 'CASH' ? 'Cash received and order accepted.' : 'UPI payment verified and order accepted.'
    );
  }

  async function rejectOrderPayment(request) {
    if (role !== 'ADMIN') return;
    const reason = window.prompt('Reason for rejecting this payment request:');
    if (reason === null) return;
    await runAction(
      () => api(`/admin/order-payments/${request.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({reason})
      }),
      'Payment request rejected.'
    );
  }

  async function closeSession() {
    if (!session?.session_id || role !== 'ADMIN' || busy) return;
    setBusy(true);
    setError('');
    setCloseError('');
    setCloseConfirmed(false);
    try {
      const current = await api(`/admin/sessions/${session.session_id}`);
      setCloseDialogSession(current);
      setCloseDialogOpen(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function extendSession() {
    if (!session?.session_id || role !== 'ADMIN' || busy) return;
    await runAction(
      () => api(`/admin/sessions/${session.session_id}/extend`, {method: 'POST'}),
      'Session activity window extended.'
    );
  }

  async function confirmSessionClose() {
    if (!closeDialogSession?.session_id || !closeConfirmed || busy) return;
    setBusy(true);
    setCloseError('');
    setError('');
    try {
      await api(`/admin/sessions/${closeDialogSession.session_id}/close`, {
        method: 'POST',
        body: JSON.stringify({confirmed: true})
      });
      setCloseDialogOpen(false);
      setCloseDialogSession(null);
      setCloseConfirmed(false);
      setSession(null);
      sessionLoadedId.current = null;
      setMessage(`Session #${closeDialogSession.session_id} closed. The table is available for the next customer.`);
      await loadTables();
    } catch (requestError) {
      setCloseError(requestError.message);
      if (requestError.readiness) {
        setCloseDialogSession(current => current ? {
          ...current,
          closure_readiness: requestError.readiness
        } : current);
      }
      try {
        const latest = await api(`/admin/sessions/${closeDialogSession.session_id}`);
        setCloseDialogSession(latest);
      } catch (refreshError) {
        console.error('Session closure preview refresh failed:', refreshError);
      }
    } finally {
      setBusy(false);
    }
  }

  function printBill() {
    if (panelView !== 'bill') setPanelView('bill');
    window.setTimeout(() => window.print(), 100);
  }

  function focusOverviewPayments() {
    overviewPaymentsRef.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }

  function shareBill() {
    if (!session) return;
    const lines = [
      'The Elevene 11 Cafe',
      `Table: ${session.table_name}`,
      `Session: ${session.session_id}`,
      `Total bill: ${money(session.grand_total)}`,
      `Paid: ${money(session.paid_amount)}`,
      `Outstanding: ${money(outstanding)}`,
      ...billOrders.flatMap(order => order.items.map(item => `${item.quantity} × ${item.item_name} — ${money(item.line_total)}`))
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  }

  const finalPaymentCanBeVerified = role === 'ADMIN'
    && paymentRequestStatuses.includes(session?.payment_request_status)
    && ['CASH', 'UPI'].includes(session?.requested_method);
  const finalPaymentCanBeRejected = role === 'ADMIN'
    && paymentRequestStatuses.includes(session?.payment_request_status);
  const canRequestBill = session?.session_status === 'ACTIVE' && !session?.final_bill_requested_at;
  const zeroAmountEligible = Boolean(session?.closure_readiness?.zeroAmountEligible);
  const orderPaymentStatus = order => {
    const request = orderPaymentRequests.find(item => Number(item.order_id) === Number(order.id));
    if (request) return request.status;
    const payment = verifiedPayments.find(item => Number(item.order_id) === Number(order.id));
    return payment ? 'VERIFIED' : '—';
  };

  function renderOrderActions(order) {
    if (order.status === 'NEW') return <>
      <button type="button" disabled={busy} onClick={() => updateOrderStatus(order, 'ACCEPTED')}>Accept</button>
      {!session?.final_bill_requested_at && <button type="button" disabled={busy} className="session-danger-action" onClick={() => updateOrderStatus(order, 'CANCELLED')}>Reject</button>}
    </>;
    if (order.status === 'ACCEPTED') return <>
      <button type="button" disabled={busy} onClick={() => updateOrderStatus(order, 'PREPARING')}>Mark Preparing</button>
      <button type="button" disabled={busy} onClick={() => updateOrderStatus(order, 'READY')}>Mark Ready</button>
      {!session?.final_bill_requested_at && <button type="button" disabled={busy} className="session-danger-action" onClick={() => updateOrderStatus(order, 'CANCELLED')}>Reject</button>}
    </>;
    if (order.status === 'PREPARING') return <>
      <button type="button" disabled={busy} onClick={() => updateOrderStatus(order, 'READY')}>Mark Ready</button>
      {!session?.final_bill_requested_at && <button type="button" disabled={busy} className="session-danger-action" onClick={() => updateOrderStatus(order, 'CANCELLED')}>Reject</button>}
    </>;
    if (order.status === 'READY') return <>
      <button type="button" disabled={busy} onClick={() => updateOrderStatus(order, 'SERVED')}>Mark Served</button>
      {!session?.final_bill_requested_at && <button type="button" disabled={busy} className="session-danger-action" onClick={() => updateOrderStatus(order, 'CANCELLED')}>Reject</button>}
    </>;
    return null;
  }

  function renderOrders() {
    if (!sessionOrders.length) return <p className="session-empty">No orders belong to this active session.</p>;
    return <div className="session-order-list">
      {sessionOrders.map(order => (
        <details className="session-order-card" key={order.id} open={expandedOrderId === order.id}
          onToggle={event => {
            if (event.currentTarget.open) setExpandedOrderId(order.id);
            else if (expandedOrderId === order.id) setExpandedOrderId(null);
          }}>
          <summary>
            <span className="session-order-id">#{order.order_number || order.slip_no}</span>
            <span className="session-order-summary">{order.items.length} item{order.items.length === 1 ? '' : 's'} · {formatDateTime(order.created_at)}</span>
            <strong>{money(order.total)}</strong>
            <span className={`session-status-chip ${String(order.status).toLowerCase()}`}>{formatStatus(order.status)}</span>
          </summary>
          <div className="session-order-detail">
            {order.notes && <p className="session-order-notes">Note: {order.notes}</p>}
            <ul>{order.items.map((item, index) => (
              <li key={`${order.id}-${index}`}>
                <span>{item.quantity} × {item.item_name}<small>{money(item.unit_price)} each</small></span>
                <b>{money(item.line_total)}</b>
              </li>
            ))}</ul>
            <div className="session-order-meta">
              <span>Payment: {formatStatus(orderPaymentStatus(order))}</span>
              <span>Order: {formatStatus(order.status)}</span>
            </div>
            {order.cancel_reason && <p className="session-order-notes">Reason: {order.cancel_reason}</p>}
            {renderOrderActions(order) && (
              <div className="session-order-actions" onClick={event => event.stopPropagation()}>
                {renderOrderActions(order)}
              </div>
            )}
          </div>
        </details>
      ))}
    </div>;
  }

  function renderPaymentRequests() {
    const items = [];
    if (session?.payment_request_id) items.push({
      key: `final-${session.payment_request_id}`,
      id: session.payment_request_id,
      method: session.requested_method,
      status: session.payment_request_status,
      amount: session.amount_due,
      reference: session.reference,
      customerReference: session.customer_reference,
      proofId: session.proof_id,
      requestedAt: session.requested_at,
      rejectionReason: session.payment_rejection_reason,
      finalBill: true
    });
    orderPaymentRequests.forEach(request => items.push({
      key: `order-${request.id}`,
      id: request.id,
      orderId: request.order_id,
      orderNumber: request.order_number,
      method: request.method,
      status: request.status,
      amount: request.amount,
      reference: request.reference,
      customerReference: request.customer_reference,
      proofId: request.proof_id,
      requestedAt: request.requested_at,
      submittedAt: request.submitted_at,
      rejectionReason: request.rejection_reason,
      finalBill: false,
      request
    }));
    return items;
  }

  const paymentRequests = renderPaymentRequests();
  const visiblePaymentRequests = paymentRequests.filter(request => !['VERIFIED', 'RECEIVED'].includes(request.status));

  function renderPaymentTransactions() {
    return <>
      {visiblePaymentRequests.map(request => {
        const canVerifyOrder = role === 'ADMIN' && !request.finalBill
          && session?.session_status === 'ACTIVE' && !session?.final_bill_requested_at
          && ['SUBMITTED', 'CASH_PENDING'].includes(request.status);
        const canRejectOrder = role === 'ADMIN' && !request.finalBill
          && session?.session_status === 'ACTIVE' && !session?.final_bill_requested_at
          && ['SUBMITTED', 'CASH_PENDING'].includes(request.status);
        const canVerifyFinal = request.finalBill && finalPaymentCanBeVerified;
        const canRejectFinal = request.finalBill && finalPaymentCanBeRejected;
        return <article className="session-payment-card" key={request.key}>
          <div className="session-payment-top">
            <b>{request.finalBill ? 'Final bill payment' : `Order ${request.orderNumber || request.orderId || 'payment'}`}</b>
            <span className={`session-status-chip ${String(request.status || 'pending').toLowerCase()}`}>{formatStatus(request.status)}</span>
          </div>
          <div className="session-payment-details">
            <span>{request.method || 'Method not selected'} · {money(request.amount)}</span>
            <span>{request.submittedAt ? 'Submitted' : 'Requested'}: {formatDateTime(request.submittedAt || request.requestedAt)}</span>
            {request.customerReference && <span>UTR / customer ref: {request.customerReference}</span>}
            {request.reference && <span>Payment request reference: {request.reference}</span>}
            {request.rejectionReason && <span>Reason: {request.rejectionReason}</span>}
          </div>
          {request.proofId
            ? <PaymentProof proofId={request.proofId}/>
            : <p className="session-payment-proof-note">No payment proof submitted.</p>}
          {(canVerifyOrder || canRejectOrder) && <div className="session-payment-actions">
            {canRejectOrder && <button type="button" disabled={busy} onClick={() => rejectOrderPayment(request.request)}>Reject payment</button>}
            {canVerifyOrder && <button type="button" disabled={busy} onClick={() => verifyOrderPayment(request.request)}>
              {request.method === 'CASH' ? 'Mark Cash Received & Accept' : 'Verify UPI & Accept'}
            </button>}
          </div>}
          {(canVerifyFinal || canRejectFinal) && <div className="session-payment-actions">
            {canRejectFinal && <button type="button" disabled={busy} onClick={rejectFinalPayment}>Reject payment</button>}
            {canVerifyFinal && <button type="button" disabled={busy} onClick={verifyFinalPayment}>
              {request.method === 'CASH' ? 'Mark Cash Received' : 'Verify UPI Payment'}
            </button>}
          </div>}
          {!request.finalBill && !['SUBMITTED', 'CASH_PENDING'].includes(request.status)
            && paymentPendingStatuses.includes(request.status)
            && <p className="session-payment-note">Waiting for the customer to submit payment details.</p>}
          {request.finalBill && request.status === 'AWAITING_METHOD'
            && <p className="session-payment-note">Waiting for the customer to choose a payment method.</p>}
        </article>;
      })}
      {verifiedPayments.length > 0 && <section className="session-verified-list">
        <h4>Verified transactions</h4>
        {verifiedPayments.map(payment => (
          <div key={payment.id}>
            <span>Payment #{payment.id} · {payment.payment_type === 'ORDER' ? `Order ${payment.order_number || payment.order_id}` : 'Session payment'} · {payment.method}</span>
            <b>{money(payment.amount)}</b>
            <small>{payment.external_reference ? `UTR ${payment.external_reference} · ` : ''}{formatDateTime(payment.verified_at)}</small>
          </div>
        ))}
      </section>}
      {!visiblePaymentRequests.length && !verifiedPayments.length
        && <p className="session-empty">No payment requests or verified transactions for this session.</p>}
      <p className="session-payment-note">UPI returns, UTRs, and screenshots are not proof of receipt. Verify the actual bank or UPI credit before approving.</p>
    </>;
  }

  const sessionContent = () => {
    if (sessionLoading) return <p className="session-empty">Loading this session…</p>;
    if (!session) return <p className="session-empty">This table has no active session. Previous sessions remain available in Session History.</p>;
    if (panelView === 'orders') return <>
      <div className="session-section-heading"><h3>Session Orders</h3><span>{sessionOrders.length} total</span></div>
      {renderOrders()}
    </>;
    if (panelView === 'bill') return <div className="session-bill-sheet">
      <div className="session-section-heading"><h3>Complete Bill</h3><span>Bill #{session.bill_id}</span></div>
      <div className="session-bill-meta"><span>{session.table_name} · Session #{session.session_id}</span><span>{formatDateTime(session.started_at)}</span></div>
      {session.customer_name && <p className="session-customer">Customer: {session.customer_name}{session.customer_mobile ? ` · ${session.customer_mobile}` : ''}</p>}
      <div className="session-bill-items">
        {billOrders.flatMap(order => order.items.map((item, index) => (
          <div key={`${order.id}-${index}`}>
            <span>{item.quantity} × {item.item_name}<small>{money(item.unit_price)} each</small></span>
            <b>{money(item.line_total)}</b>
          </div>
        )))}
        {!billOrders.length && <p className="session-empty">No billable order items.</p>}
      </div>
      <div className="session-bill-totals">
        <div><span>Subtotal</span><b>{money(session.subtotal)}</b></div>
        <div><span>Tax</span><b>{money(session.tax_amount)}</b></div>
        <div><span>Discount</span><b>−{money(session.discount)}</b></div>
        <div className="grand-total"><span>Total bill</span><b>{money(session.grand_total)}</b></div>
        <div><span>Paid</span><b>{money(session.paid_amount)}</b></div>
        <div className="outstanding"><span>Outstanding</span><b>{money(outstanding)}</b></div>
      </div>
      <div className="session-action-row">
        <button type="button" onClick={printBill}>Print / Save PDF</button>
        <button type="button" onClick={shareBill}>Share e-bill</button>
      </div>
    </div>;
    if (panelView === 'payments') return <>
      <div className="session-section-heading"><h3>Payment Details</h3><span>{verifiedPayments.length} verified</span></div>
      <div className="session-payment-breakdown">
        <div><span>Verified cash</span><b>{money(verifiedByMethod.CASH)}</b></div>
        <div><span>Verified UPI</span><b>{money(verifiedByMethod.UPI)}</b></div>
        <div><span>Pending requests</span><b>{money(pendingPaymentTotal)}</b></div>
        <div><span>Outstanding</span><b>{money(outstanding)}</b></div>
      </div>
      {renderPaymentTransactions()}
    </>;
    if (panelView === 'actions') return <>
      <div className="session-section-heading"><h3>Session Actions</h3><span>{session.session_status === 'PAYMENT_REQUESTED' || session.final_bill_requested_at ? 'Billing' : 'Active'}</span></div>
      <div className="session-actions-grid">
        <button type="button" onClick={() => setPanelView('orders')}>View All Orders</button>
        <button type="button" onClick={() => setPanelView('payments')}>Manage Payments</button>
        <button type="button" onClick={() => setPanelView('bill')}>View Complete Bill</button>
        <button type="button" disabled={!selectedTable || busy} onClick={() => selectedTable && showQr(selectedTable)}>Generate QR Poster</button>
        <button type="button" onClick={printBill}>Print / Save PDF</button>
        {canRequestBill && <button type="button" disabled={busy} onClick={requestFinalBill}>Request Final Bill</button>}
      </div>
      {session.closure_readiness?.reasons?.length > 0 && (
        <div className="session-closure-reasons"><b>Cannot close yet</b><ul>{session.closure_readiness.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
      )}
      {role === 'ADMIN' && <button type="button" className="session-close-button" disabled={busy} onClick={closeSession}>
        {busy ? 'Please wait…' : 'CLOSE SESSION MANUALLY'}
      </button>}
      {role !== 'ADMIN' && <p className="session-payment-note">Session closing and payment verification require an administrator.</p>}
    </>;

    return <>
      <div className="session-section-heading"><h3>Session Overview</h3><span>{session.session_status === 'PAYMENT_REQUESTED' || session.final_bill_requested_at ? 'Billing' : formatStatus(session.session_status)}</span></div>
      <div className="session-overview-meta">
        <span>Session #{session.session_id}</span>
        <span>Started {formatDateTime(session.started_at)}</span>
        <b>Live duration · {formatDuration(session.session_duration_minutes)}</b>
        {session.customer_name && <span>Customer · {session.customer_name}{session.customer_mobile ? ` · ${session.customer_mobile}` : ''}</span>}
      </div>
      <div className="session-overview-metrics">
        <article><span>Total orders</span><b>{sessionOrders.length}</b></article>
        <article><span>Served</span><b>{statusCounts.served}</b></article>
        <article><span>Preparing</span><b>{statusCounts.preparing}</b></article>
        <article><span>Pending orders</span><b>{statusCounts.pending}</b></article>
        <article><span>Cancelled</span><b>{statusCounts.cancelled}</b></article>
        <article><span>Total bill</span><b>{money(session.grand_total)}</b></article>
        <article><span>Paid amount</span><b>{money(session.paid_amount)}</b></article>
        <article><span>Pending payment</span><b>{money(pendingPaymentTotal)}</b></article>
        <article><span>Outstanding</span><b>{money(outstanding)}</b></article>
      </div>
      {role === 'ADMIN' && <button type="button" className="session-close-button session-overview-close-button"
        disabled={busy || sessionLoading} onClick={closeSession}>
        {busy ? 'Please wait…' : 'CLOSE SESSION MANUALLY'}
      </button>}
      <div className="session-payment-breakdown compact">
        <div><span>Cash received</span><b>{money(verifiedByMethod.CASH)}</b></div>
        <div><span>UPI verified</span><b>{money(verifiedByMethod.UPI)}</b></div>
      </div>
      <div className="session-overview-list">
        <div className="session-section-heading"><h3>Recent Orders</h3><button type="button" onClick={() => setPanelView('orders')}>View All Orders ›</button></div>
        {sessionOrders.slice(-3).reverse().map(order => (
          <article className="session-overview-order-card" key={order.id}>
            <div className="session-overview-order-heading">
              <span><b>#{order.order_number || order.slip_no}</b><small>{formatDateTime(order.created_at)}</small></span>
              <span><strong>{money(order.total)}</strong><i className={`session-status-chip ${String(order.status).toLowerCase()}`}>{formatStatus(order.status)}</i></span>
            </div>
            <ul>{order.items.map((item, index) => (
              <li key={`${order.id}-${index}`}><span>{item.quantity} × {item.item_name}</span><b>{money(item.line_total)}</b></li>
            ))}</ul>
            <div className="session-overview-order-actions">
              {renderOrderActions(order)}
              <button type="button" onClick={() => {setExpandedOrderId(order.id); setPanelView('orders');}}>View Full Order</button>
            </div>
          </article>
        ))}
        {!sessionOrders.length && <p className="session-empty">No orders belong to this active session.</p>}
      </div>
      <section className="session-overview-payment-section" ref={overviewPaymentsRef}>
        <div className="session-section-heading"><h3>Payment Details</h3><button type="button" onClick={() => setPanelView('payments')}>Payment History ›</button></div>
        {zeroAmountEligible && <div className="zero-amount-notice" role="status">
          <strong>₹0 – No Payment Required</strong>
          <span>Session can be closed without payment verification.</span>
        </div>}
        <div className="session-payment-breakdown compact">
          <div><span>Cash received</span><b>{money(verifiedByMethod.CASH)}</b></div>
          <div><span>UPI verified</span><b>{money(verifiedByMethod.UPI)}</b></div>
          <div><span>Pending payments</span><b>{money(pendingPaymentTotal)}</b></div>
          <div><span>Outstanding</span><b>{money(outstanding)}</b></div>
        </div>
        {renderPaymentTransactions()}
      </section>
      <section className="session-overview-quick-actions">
        <div className="session-section-heading"><h3>Quick Actions</h3></div>
        <div className="session-overview-action-grid">
          <button type="button" disabled={!newOrderCount || busy} onClick={acceptPendingOrders}>Accept Pending Orders ({newOrderCount})</button>
          <button type="button" onClick={() => setPanelView('orders')}>Manage Orders</button>
          <button type="button" disabled={busy} onClick={focusOverviewPayments}>Verify Pending Payments</button>
          <button type="button" onClick={() => setPanelView('bill')}>View Complete Bill</button>
          <button type="button" disabled={busy} onClick={printBill}>Print Bill</button>
          <button type="button" disabled={busy} onClick={printBill}>Download Bill PDF</button>
          <button type="button" disabled={!selectedTable || busy} onClick={() => selectedTable && showQr(selectedTable)}>Generate QR Poster</button>
          {canRequestBill && <button type="button" disabled={busy} onClick={requestFinalBill}>Request Final Bill</button>}
        </div>
        {session.closure_readiness?.reasons?.length > 0 && (
          <div className="session-closure-reasons"><b>Session closure requirements</b><ul>{session.closure_readiness.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>
        )}
        {role !== 'ADMIN' && <p className="session-payment-note">Session closing and payment verification require an administrator.</p>}
      </section>
    </>;
  };

  return (
    <div className="tables-page tables-management-page">
      <div className="tables-page-heading">
        <div><h1>Tables &amp; QR Management</h1><p>Manage tables, sessions and QR codes efficiently.</p></div>
        <div className="tables-date"><span>▣</span>{new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'}).format(new Date())}</div>
      </div>

      <div className="table-summary">
        <article className="table-stat total"><span>▤</span><div><strong>{counts.total}</strong><small>Total Tables</small></div></article>
        <article className="table-stat occupied"><span>▤</span><div><strong>{counts.occupied}</strong><small>Occupied</small></div></article>
        <article className="table-stat available"><span>▤</span><div><strong>{counts.available}</strong><small>Available</small></div></article>
        <article className="table-stat billing"><span>▣</span><div><strong>{counts.billing}</strong><small>Billing</small></div></article>
        <div className="tables-brand-banner"><div><b>The Elevene 11 Cafe</b><span>Eat Good · Feel Good</span></div><img src="/logo.png" alt="The Elevene 11 Cafe logo"/></div>
      </div>

      <div className="tables-toolbar">
        <label className="table-search"><span>⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search table... (e.g. T01)"/></label>
        <div className="table-status-filters" role="group" aria-label="Filter tables by status">
          {['All', 'Available', 'Occupied', 'Billing'].map(filter => (
            <button type="button" key={filter} className={statusFilter === filter ? 'active' : ''}
              aria-pressed={statusFilter === filter} onClick={() => setStatusFilter(filter)}>{filter}</button>
          ))}
        </div>
        <button type="button" className="primary add-table-button" onClick={() => setShowAdd(value => !value)}>＋ Add Table</button>
        <button type="button" className="toolbar-button" onClick={downloadQr}>⇩ Download QR</button>
        <button type="button" className="toolbar-button" onClick={printQr}>▣ Print QR</button>
      </div>

      {showAdd && <form className="table-create-form" onSubmit={addTable}>
        <label>New table name<input autoFocus maxLength={60} placeholder="e.g. Table 07" value={tableName} onChange={event => setTableName(event.target.value)} required/></label>
        <label>Location<select value={area} onChange={event => setArea(event.target.value)}><option value="INDOOR">Indoor</option><option value="OUTDOOR">Outdoor</option></select></label>
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save Table'}</button>
        <button type="button" onClick={() => {setShowAdd(false); setTableName(''); setArea('INDOOR');}}>Cancel</button>
      </form>}

      {error && <p className="error tables-message" role="alert">{error}</p>}
      {message && <p className="notice tables-message" role="status">{message}</p>}

      <div className="tables-layout combined-layout">
        <section className="floor-plan-panel">
          <div className="tables-panel-heading">
            <div><h2>Floor Plan Preview</h2><small>Indoor and Outdoor tables · {filteredTables.length} shown</small></div>
          </div>
          <div className="combined-floor-plans">
            {['INDOOR', 'OUTDOOR'].map(areaName => {
              const areaTables = tablesByArea(areaName);
              const areaLabel = areaName === 'INDOOR' ? 'Indoor' : 'Outdoor';
              return <section className={`floor-area-section ${areaName.toLowerCase()}`} key={areaName}>
                <div className="floor-area-heading"><h3>{areaLabel} Floor</h3><span>{areaTables.length} {areaTables.length === 1 ? 'table' : 'tables'}</span></div>
                <div className="floor-map">
                  <div className="floor-counter"><span>THE ELEVEN 11 CAFE · {areaLabel.toUpperCase()}</span><i>☕　☕　☕</i></div>
                  <div className="floor-tables">
                    {tableLoading ? <p className="empty-floor-area">Loading tables…</p> : areaTables.length ? areaTables.map(table => (
                      <button type="button" key={table.id} className={`floor-table ${tableStatus(table).toLowerCase()} ${selectedId === table.id ? 'selected' : ''}`} onClick={() => selectTable(table)}>
                        <span>▤</span><b>{table.table_name}</b><small>{tableStatus(table)}</small>
                      </button>
                    )) : <p className="empty-floor-area">{search || statusFilter !== 'All' ? 'No matching tables in this floor.' : `No ${areaLabel.toLowerCase()} tables yet.`}</p>}
                  </div>
                  <div className="floor-entry">↧　ENTRY</div>
                </div>
              </section>;
            })}
          </div>
          <div className="floor-legend"><span><i className="available-dot"/>Available</span><span><i className="occupied-dot"/>Occupied</span><span><i className="billing-dot"/>Billing</span></div>
        </section>

        <section className="all-tables-panel">
          <div className="tables-panel-heading"><div><h2>All Tables ({filteredTables.length})</h2><small>{search ? `Search results for “${search}”` : 'Select a table to view its active session.'}</small></div><button type="button" className="text-action" onClick={() => setSearch('')}>View All ›</button></div>
          {tableLoading ? <p className="empty-tables">Loading tables…</p> : filteredTables.length ? (
            <div className="managed-table-grid">
              {filteredTables.map(table => {
                const status = tableStatus(table);
                return <article className={`managed-table-card ${status.toLowerCase()} ${selectedId === table.id ? 'selected' : ''}`} key={table.id}
                  onClick={() => selectTable(table)}>
                  <div className="managed-table-top">
                    <div className={`table-thumb ${status.toLowerCase()}`}><span>▤</span><small>TABLE QR</small></div>
                    <div className="managed-table-info">
                      <div className="managed-table-name"><b>{table.table_name}</b><span className={`table-status ${status.toLowerCase()}`}><i/> {status}</span></div>
                      <small>{String(table.area || 'INDOOR').toUpperCase() === 'OUTDOOR' ? 'Outdoor' : 'Indoor'} · {table.session_id ? status === 'Billing' ? 'Final bill requested' : 'Session active' : 'Ready for customers'}</small>
                    </div>
                  </div>
                  <div className="managed-table-live-meta">
                    <span>{table.session_id ? `Duration · ${tableSessionDuration(table)}` : 'No active session'}</span>
                    <b>{table.session_id ? money(table.grand_total) : '—'}</b>
                    {table.session_id && <small>Last activity · {formatDateTime(table.last_activity_at)}</small>}
                    {Number(table.pending_payment_count) > 0
                      && <small className="managed-table-pending-count">{table.pending_payment_count} pending payment{Number(table.pending_payment_count) === 1 ? '' : 's'}</small>}
                  </div>
                  <div className="managed-table-actions">
                    <button type="button" className="primary">◉ View Details</button>
                    <button type="button" className="qr-action" aria-label={`Generate or view ${table.table_name} QR poster`} onClick={event => {event.stopPropagation(); showQr(table);}}>▦</button>
                  </div>
                </article>;
              })}
            </div>
          ) : <p className="empty-tables">{search ? 'No matching tables.' : 'No tables created yet. Add a table to generate its QR code.'}</p>}
        </section>

        <aside className="active-session-panel session-management-panel">
          {selectedTable ? <>
            <div className="active-session-heading">
              <b>{selectedTable.table_name}</b>
              <span className={`session-status-chip ${tableStatus(selectedTable).toLowerCase()}`}>{session
                ? session.session_status === 'PAYMENT_REQUESTED' || session.final_bill_requested_at ? 'Billing' : formatStatus(session.session_status)
                : tableStatus(selectedTable)}</span>
            </div>
            {session ? <>
              <div className="session-header-details">
                <span>Session #{session.session_id} · {formatDuration(session.session_duration_minutes)}</span>
                <small>Started {formatDateTime(session.started_at)} · Last activity {formatDateTime(session.last_activity_at)}</small>
                <small>{sessionOrders.length} orders · {sessionPendingPaymentCount} pending payments · {money(session.grand_total)}</small>
                {session.inactivity_warning && <p className="session-inactivity-warning" role="status">
                  No activity for {formatDuration(session.inactive_minutes)}. This is a warning only; sessions are never closed automatically.
                </p>}
                {role === 'ADMIN' && <button type="button" className="session-extend-button"
                  disabled={busy || sessionLoading} onClick={extendSession}>
                  {busy ? 'Please wait…' : 'Extend Session'}
                </button>}
              </div>
              <nav className="session-panel-tabs" aria-label="Session management sections">
                {[
                  ['overview', 'Overview'],
                  ['orders', 'Orders'],
                  ['bill', 'Bill'],
                  ['payments', 'Payments'],
                  ['actions', 'Actions']
                ].map(([value, label]) => (
                  <button type="button" key={value} className={panelView === value ? 'active' : ''} onClick={() => setPanelView(value)}>{label}</button>
                ))}
              </nav>
              <div className="session-panel-content">{sessionContent()}</div>
            </> : selectedTable.session_id ? (
              <div className="session-available-state">
                <h2>{sessionLoading ? 'Loading session…' : 'Session details unavailable'}</h2>
                <p>{sessionLoading ? 'Loading orders, bill and payment details.' : 'This table has an active session, but its details could not be loaded.'}</p>
                {!sessionLoading && sessionError && <p role="alert">{sessionError}</p>}
                {!sessionLoading && <button type="button" className="primary" onClick={() => loadSession(selectedTable.session_id)}>Retry</button>}
              </div>
            ) : <>
              <div className="session-available-state">
                <div className="session-table-illustration"><span>▤</span></div>
                <h2>{selectedTable.table_name}</h2>
                <span className="table-status"><i/> Available</span>
                <p>No previous customer's active orders. The next customer starts a new session by scanning this table's permanent QR.</p>
                <button type="button" className="primary session-qr-button" disabled={sessionLoading || busy} onClick={() => showQr(selectedTable)}>Generate / View QR Poster</button>
              </div>
            </>}
          </> : <div className="empty-session"><span>▤</span><h2>No table selected</h2><p>Add a table or choose one from the floor plan.</p></div>}
        </aside>
      </div>

      <div className="tables-bottom-row">
        <section className="table-quick-panel">
          <h2>⚡ Quick Actions</h2>
          <div className="table-quick-actions">
            <button type="button" onClick={() => setShowAdd(true)}><b>⊕</b><span>Add Table</span></button>
            <Link to="/menu"><b>⚒</b><span>Manage Menu</span></Link>
            <Link to="/orders"><b>▤</b><span>View Orders</span></Link>
            <button type="button" onClick={() => selectedTable ? showQr(selectedTable) : setError('Create or select a table first.')}><b>▦</b><span>Generate QR</span></button>
          </div>
        </section>
        <section className="table-qr-promo">
          <div><b>Scan. Order. Enjoy!</b><span>The Elevene 11 Cafe</span><small>Each table has a unique QR code for ordering.</small></div>
          <img src="/logo.png" alt="Cafe logo"/>
        </section>
      </div>

      {closeDialogOpen && closeDialogSession && <div className="session-close-overlay" role="presentation"
        onMouseDown={event => {if (event.target === event.currentTarget && !busy) setCloseDialogOpen(false);}}>
        <section className="session-close-dialog" role="dialog" aria-modal="true" aria-labelledby="session-close-title">
          <header>
            <div><small>ADMIN ACTION</small><h2 id="session-close-title">Close Table Session</h2></div>
            <button type="button" aria-label="Cancel session closure" disabled={busy} onClick={() => setCloseDialogOpen(false)}>×</button>
          </header>
          <p>Review the latest totals before closing. Closing this session preserves its orders, payments and ledger history.</p>
          <dl>
            <div><dt>Table</dt><dd>{closeDialogSession.table_name}</dd></div>
            <div><dt>Session ID</dt><dd>#{closeDialogSession.session_id}</dd></div>
            <div><dt>Total orders</dt><dd>{Number(closeDialogSession.total_orders || closeDialogSession.orders?.length || 0)}</dd></div>
            <div><dt>Final bill</dt><dd>{money(closeDialogSession.grand_total)}</dd></div>
            <div><dt>Cash received</dt><dd>{money(closeDialogSession.cash_received)}</dd></div>
            <div><dt>Verified UPI</dt><dd>{money(closeDialogSession.upi_verified)}</dd></div>
            <div className="session-close-outstanding"><dt>Outstanding</dt><dd>{money(closeDialogSession.closure_readiness?.outstandingBalance ?? closeDialogSession.amount_due)}</dd></div>
          </dl>
          {closeDialogSession.closure_readiness?.reasons?.length > 0 && <div className="session-closure-reasons" role="alert">
            <b>Closure blocked until these are resolved</b>
            <ul>{closeDialogSession.closure_readiness.reasons.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
          </div>}
          {closeError && <p className="error" role="alert">{closeError}</p>}
          <label className="session-close-confirm">
            <input type="checkbox" checked={closeConfirmed} onChange={event => setCloseConfirmed(event.target.checked)}/>
            <span>I confirm that this is the correct table session and want to close it.</span>
          </label>
          <footer>
            <button type="button" disabled={busy} onClick={() => setCloseDialogOpen(false)}>Cancel</button>
            <button type="button" className="primary" disabled={!closeConfirmed || !closeDialogSession.closure_readiness?.eligible || busy}
              onClick={confirmSessionClose}>{busy ? 'Closing…' : 'Confirm & Close Session'}</button>
          </footer>
        </section>
      </div>}

      {qr && <div className="modal qr-modal" role="dialog" aria-modal="true" aria-label="Table QR code">
        <div className="modal-card">
          <button type="button" className="close" onClick={() => setQr(null)} aria-label="Close QR dialog">✕</button>
          <h3>{selectedTable?.table_name || 'Table'} QR Code</h3>
          <p>Scan to open the menu for this table.</p>
          <img className="qr" src={qr.image} alt={`QR code for ${selectedTable?.table_name || 'table'}`}/>
          <p className="qr-url">{qr.url}</p>
          <div className="qr-modal-actions">
            <button type="button" className="primary" onClick={async () => {
              const table = tables.find(item => item.id === qr.tableId);
              if (!table) return setError('Table not found.');
              try {
                await generateTablePoster(table, qr);
                setMessage(`${table.table_name} QR poster downloaded.`);
              } catch (requestError) {
                setError(requestError.message);
              }
            }}>Download Poster</button>
            <button type="button" className="secondary" onClick={downloadQr}>Download QR Code</button>
          </div>
        </div>
      </div>}
    </div>
  );
}

export default TablesManagement;
