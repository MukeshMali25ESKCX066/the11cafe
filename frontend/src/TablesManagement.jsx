import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import PreparationTimer from './PreparationTimer.jsx';
import {primaryOrderAction, selectedSessionOrder, tableStatus} from './tables-domain.js';
import {createTableQrImage, generateTablePoster, generateTablePosterPdf} from './qrPoster';
import './tables.css';
import './tables-location.css';
import './tables-theme.css';
import './tables-session.css';
import './qr-poster.css';

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const BillInvoice = lazy(() => import('./BillInvoice.jsx'));
const money = value => `₹${Number(value || 0).toLocaleString('en-IN', {maximumFractionDigits: 2})}`;
const paymentPendingStatuses = ['PENDING', 'SUBMITTED', 'VERIFYING', 'CASH_PENDING', 'FAILED', 'LATE_PAYMENT_REVIEW', 'EXPIRED'];
const paymentRequestStatuses = ['REQUESTED', 'PROOF_UPLOADED'];

function floorStatusLabel(table) {
  const status = tableStatus(table);
  if (status === 'Pending') return 'New Order';
  if (status === 'Occupied') return 'Accepted / Preparing';
  return status;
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
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [session, setSession] = useState(null);
  const sessionRequestVersion = useRef(0);
  const sessionLoadedId = useRef(null);
  const sessionAbortRef = useRef(null);
  const tableRequestInFlight = useRef(false);
  const overviewPaymentsRef = useRef(null);
  const [sessionError, setSessionError] = useState('');
  const [sessionLoading, setSessionLoading] = useState(false);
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
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [tableActionMenuId, setTableActionMenuId] = useState(null);
  const [editingTable, setEditingTable] = useState(null);
  const [tableNameEditInline, setTableNameEditInline] = useState(false);
  const [editedTableName, setEditedTableName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [timerEdits, setTimerEdits] = useState({});

  const loadTables = useCallback(async () => {
    if (tableRequestInFlight.current) return null;
    tableRequestInFlight.current = true;
    try {
      const result = await api('/tables');
      setTables(result);
      setSelectedId(current => result.some(table => table.id === current)
        ? current : result[0]?.id ?? null);
      setError('');
      return result;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    } finally {
      tableRequestInFlight.current = false;
      setTableLoading(false);
    }
  }, [api]);

  const selectedTable = tables.find(table => table.id === selectedId) || null;

  const loadSession = useCallback(async sessionId => {
    const requestVersion = ++sessionRequestVersion.current;
    sessionAbortRef.current?.abort();
    const controller = new AbortController();
    sessionAbortRef.current = controller;
    if (!sessionId) {
      setSession(null);
      setSelectedOrderId(null);
      setSessionError('');
      setSessionLoading(false);
      sessionLoadedId.current = null;
      return;
    }
    setSessionError('');
    if (sessionLoadedId.current !== sessionId) {
      setSession(null);
      setSelectedOrderId(null);
      setSessionLoading(true);
    }
    try {
      const result = await api(`/admin/sessions/${sessionId}`, {signal: controller.signal});
      if (requestVersion === sessionRequestVersion.current) {
        setSession(result);
        const availableOrders = result.orders || [];
        const activeOrder = availableOrders.find(order => ['NEW','ACCEPTED','PREPARING','READY'].includes(order.status));
        setSelectedOrderId(current => availableOrders.some(order => order.id === current)
          ? current : activeOrder?.id ?? availableOrders[availableOrders.length - 1]?.id ?? null);
        sessionLoadedId.current = sessionId;
        setSessionError('');
      }
    } catch (requestError) {
      if (requestVersion === sessionRequestVersion.current && requestError.name !== 'AbortError') setSessionError(requestError.message);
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
  const verifiedPayments = session?.payments || [];
  const orderPaymentRequests = session?.order_payment_requests || [];
  const verifiedByMethod = verifiedPayments.reduce((total, payment) => {
    if (payment.payment_type === 'KHATA') return total;
    total[payment.method] = (total[payment.method] || 0) + Number(payment.amount || 0);
    return total;
  }, {});
  const pendingOrderPayments = orderPaymentRequests.filter(request =>
    Number(request.amount)>0&&paymentPendingStatuses.includes(request.status)
  );
  const pendingAmount = pendingOrderPayments.reduce((total, request) => total + Number(request.amount || 0), 0);
  const hasKhataBill = (session?.khata_entries || []).some(entry => entry.entry_type === 'BILL');
  const pendingFinalPayment = session
    && (['AWAITING_METHOD', ...paymentRequestStatuses].includes(session.payment_request_status)
      || session.payment_request_status === 'DUE' && !hasKhataBill)
    && Number(session.grand_total) > 0
    && Number(session.amount_due) > 0;
  const pendingPaymentTotal = pendingAmount + (pendingFinalPayment ? Number(session.amount_due || 0) : 0);
  const outstanding = Number(session?.payment_summary?.outstanding ??
    session?.closure_readiness?.outstandingBalance ?? session?.amount_due ?? session?.grand_total ?? 0);
  const sessionOrders = session?.orders || [];
  const selectedOrder = selectedSessionOrder(sessionOrders, selectedOrderId);
  const selectedOrderPayment = selectedOrder
    ? orderPaymentRequests.find(request => Number(request.order_id) === Number(selectedOrder.id))
    : null;
  const selectedOrderVerifiedPayment = selectedOrder
    ? verifiedPayments.find(payment => Number(payment.order_id) === Number(selectedOrder.id))
    : null;
  const newOrderCount = sessionOrders.filter(order => order.status === 'NEW').length;
  const billOrders = sessionOrders.filter(order => order.status !== 'CANCELLED');
  const statusCounts = session?.status_counters ? {
    served: Number(session.status_counters.served),
    preparing: Number(session.status_counters.preparing),
    pending: Number(session.status_counters.active),
    cancelled: Number(session.status_counters.cancelled)
  } : {
    served: sessionOrders.filter(order => order.status === 'SERVED').length,
    preparing: sessionOrders.filter(order => order.status === 'PREPARING').length,
    pending: sessionOrders.filter(order => !['SERVED', 'CANCELLED'].includes(order.status)).length,
    cancelled: sessionOrders.filter(order => order.status === 'CANCELLED').length
  };
  const savedInvoice = session?.final_bill_snapshot || {};
  const adminInvoice = {
    ...savedInvoice,
    config: savedInvoice.config || savedInvoice.billing_config || session?.billing_config || {},
    invoice_number: savedInvoice.invoice_number || `SESSION-${session?.session_id || ''}`,
    created_at: savedInvoice.created_at || session?.started_at,
    table: {name: session?.table_name},
    session: {id: session?.session_id, started_at: session?.started_at},
    customer: {name: session?.customer_name || 'Walk-in Customer', mobile: session?.customer_mobile},
    items: savedInvoice.items || billOrders.flatMap(order => order.items.map(item => ({
      ...item, order_id: order.id, order_number: order.order_number || order.slip_no
    }))),
    subtotal: savedInvoice.subtotal ?? session?.subtotal,
    discount: savedInvoice.discount ?? session?.discount,
    tax_components: savedInvoice.tax_components || (Number(session?.tax_amount) > 0
      ? [{name: 'Tax / GST', amount: Number(session.tax_amount)}] : []),
    grand_total: savedInvoice.grand_total ?? session?.grand_total,
    amount_due: outstanding,
    payment_summary: {
      payment_method: session?.payment_method,
      payment_status: session?.payment_status || 'PENDING',
      cash_received: verifiedByMethod.CASH || 0,
      upi_verified: verifiedByMethod.UPI || 0,
      khata_credit: session?.payment_summary?.khata_credit || savedInvoice.khata_credit || 0,
      outstanding_balance: outstanding
    }
  };

  function selectTable(table) {
    sessionAbortRef.current?.abort();
    sessionRequestVersion.current += 1;
    setSession(null);
    setSelectedOrderId(null);
    setSessionLoading(Boolean(table.session_id));
    setSessionError('');
    setSelectedId(table.id);
    setMobilePanelOpen(true);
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

  function openTableEdit(table, inline = false) {
    setTableActionMenuId(null);
    setEditingTable(table);
    setTableNameEditInline(inline);
    setEditedTableName(table.table_name);
    setError('');
  }

  async function saveTableName(event) {
    event.preventDefault();
    if(!editingTable||busy)return;
    const name=editedTableName.trim();
    if(!name||name.length>60){setError('Table name must contain 1 to 60 characters.');return;}
    setBusy(true);setError('');setMessage('');
    try{
      await api(`/tables/${editingTable.id}`,{
        method:'PATCH',
        body:JSON.stringify({table_name:name})
      });
      setTables(current=>current.map(table=>table.id===editingTable.id?{...table,table_name:name}:table));
      setEditingTable(null);
      setTableNameEditInline(false);
      setMessage('Table name updated. QR destination and table ID remain unchanged.');
      await refreshSelected();
    }catch(requestError){setError(requestError.message);}
    finally{setBusy(false);}
  }

  async function archiveTable() {
    if(!deleteTarget||busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      await api(`/tables/${deleteTarget.id}`,{method:'DELETE'});
      setDeleteTarget(null);
      setSession(null);
      setMessage(`${deleteTarget.table_name} was archived. Its order and session history is preserved.`);
      await loadTables();
    }catch(requestError){setError(requestError.message);}
    finally{setBusy(false);}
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
    await downloadTableQr(selectedTable);
  }

  async function downloadTableQr(table) {
    try {
      const result = qr?.tableId === table.id
        ? qr
        : await api(`/tables/${table.id}/qr`);
      const generatedQr = result.codeImage ? result : await createTableQrImage(result.url);
      const link = document.createElement('a');
      link.href = generatedQr.image;
      link.download = `${table.table_name.replace(/\s+/g, '-').toLowerCase()}-qr.png`;
      link.click();
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function downloadPosterPdf() {
    const table = tables.find(item => item.id === qr?.tableId);
    if (!table || !qr) return setError('Generate this table QR first.');
    setError('');
    try {
      await generateTablePosterPdf(table, qr);
      setMessage(`${table.table_name} QR poster PDF downloaded.`);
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
    const refreshedTables=await loadTables();
    if(!refreshedTables)return;
    const refreshedTable=refreshedTables.find(table=>table.id===selectedId);
    await loadSession(refreshedTable?.session_id||null);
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
      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function updateOrderStatus(order, nextStatus) {
    const body = {};
    if (nextStatus === 'ACCEPTED') {
      const minutesValue = window.prompt('Preparation time in minutes (0–240):', '15');
      if (minutesValue === null) return;
      const secondsValue = window.prompt('Additional preparation time in seconds (0–59):', '0');
      if (secondsValue === null) return;
      const minutes = Number(minutesValue), seconds = Number(secondsValue);
      if (!Number.isInteger(minutes)||minutes<0||!Number.isInteger(seconds)||seconds<0||seconds>59
        ||minutes*60+seconds<1||minutes*60+seconds>14400) {
        setError('Enter a preparation duration between 1 second and 4 hours.');
        return;
      }
      body.estimated_minutes = minutes;
      body.estimated_seconds = seconds;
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
    const estimateValue = window.prompt('Preparation time in minutes (0–240):', '15');
    if (estimateValue === null) return;
    const secondsValue = window.prompt('Additional preparation time in seconds (0–59):', '0');
    if (secondsValue === null) return;
    const estimatedMinutes = Number(estimateValue), estimatedSeconds = Number(secondsValue);
    if (!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
      ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
      ||estimatedMinutes*60+estimatedSeconds<1||estimatedMinutes*60+estimatedSeconds>14400) {
      setError('Enter a preparation duration between 1 second and 4 hours.');
      return;
    }

    await runAction(async () => {
      const failures = [];
      let accepted = 0;
      for (const order of ordersToAccept) {
        try {
          await api(`/orders/${order.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({status: 'ACCEPTED', estimated_minutes: estimatedMinutes,estimated_seconds:estimatedSeconds})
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
    const expectedAmount=Number(request.amount||0);
    const amountValue=window.prompt(
      request.method==='CASH'?'Cash actually received (₹):':'Amount verified in bank / UPI account (₹):',
      expectedAmount.toFixed(2)
    );
    if(amountValue===null)return;
    const verifiedAmount=Number(amountValue);
    if(!Number.isFinite(verifiedAmount)||Math.round(verifiedAmount*100)!==Math.round(expectedAmount*100)){
      setError(`Enter the exact confirmed amount of ${money(expectedAmount)}. Use the order confirmation popup to add a cash shortfall to KhataBook.`);
      return;
    }
    const estimateValue = window.prompt('Preparation estimate in minutes (0–240):', '15');
    if (estimateValue === null) return;
    const secondsValue=window.prompt('Additional preparation time in seconds (0–59):','0');
    if(secondsValue===null)return;
    const estimatedMinutes = Number(estimateValue),estimatedSeconds=Number(secondsValue);
    if(!Number.isInteger(estimatedMinutes)||estimatedMinutes<0
      ||!Number.isInteger(estimatedSeconds)||estimatedSeconds<0||estimatedSeconds>59
      ||estimatedMinutes*60+estimatedSeconds<1||estimatedMinutes*60+estimatedSeconds>14400){
      setError('Enter a preparation duration between 1 second and 4 hours.');
      return;
    }
    const confirmation = request.method === 'CASH'
      ? 'Confirm that the cash amount was physically received.'
      : 'Confirm that the UPI credit appears in the cafe bank or UPI account. A screenshot or UTR alone is not verification.';
    if (!window.confirm(confirmation)) return;
    await runAction(
      () => api(`/admin/order-payments/${request.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          received_amount:request.method==='CASH'?verifiedAmount:undefined,
          verified_amount:request.method==='UPI'?verifiedAmount:undefined,
          estimated_minutes: estimatedMinutes,estimated_seconds:estimatedSeconds
        })
      }),
      request.method === 'CASH' ? 'Cash received and order accepted.' : 'UPI payment verified and order accepted.'
    );
  }

  async function setOrderPreparationTime(order){
    const edit=timerEdits[order.id]||{
      minutes:String(order.estimated_minutes??0),
      seconds:String(order.estimated_seconds??0)
    };
    const minutes=Number(edit.minutes),seconds=Number(edit.seconds);
    const total=minutes*60+seconds;
    if(!Number.isInteger(minutes)||minutes<0||!Number.isInteger(seconds)||seconds<0||seconds>59
      ||total<1||total>14400){
      setError('Enter a preparation duration between 1 second and 4 hours.');
      return;
    }
    const succeeded=await runAction(
      ()=>api(`/orders/${order.id}/eta`,{
        method:'PATCH',
        body:JSON.stringify({estimated_minutes:minutes,estimated_seconds:seconds})
      }),
      'Preparation timer updated.'
    );
    if(!succeeded)return;
    setTimerEdits(current=>{
      const next={...current};delete next[order.id];return next;
    });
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
    if (!session?.closure_readiness?.eligible || role !== 'ADMIN') return;
    setCloseConfirm(true);
  }

  async function confirmCloseSession() {
    if (busy || !session?.closure_readiness?.eligible) return;
    setCloseConfirm(false);
    await runAction(
      () => api(`/admin/sessions/${session.session_id}/close`, {
        method: 'POST',
        body: JSON.stringify({})
      }),
      'Table session closed.'
    );
  }

  function printBill(format='a4') {
    if (panelView !== 'bill') setPanelView('bill');
    const printClass=format==='thermal'?'bill-print-thermal':'bill-print-a4';
    window.setTimeout(() => {
      document.body.classList.add(printClass);
      try { window.print(); }
      finally { document.body.classList.remove(printClass); }
    }, 100);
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
  const canClose = role === 'ADMIN' && Boolean(session?.closure_readiness?.eligible);
  const zeroAmountEligible = Boolean(session?.closure_readiness?.zeroAmountEligible);
  const orderPaymentStatus = order => {
    const request = orderPaymentRequests.find(item => Number(item.order_id) === Number(order.id));
    if (request) return request.status;
    const payment = verifiedPayments.find(item => Number(item.order_id) === Number(order.id));
    return payment ? 'VERIFIED' : '—';
  };

  function renderOrderActions(order) {
    const allowedByStatus = {
      NEW: ['ACCEPTED', 'CANCELLED'],
      ACCEPTED: ['PREPARING', 'READY', 'CANCELLED'],
      PREPARING: ['READY', 'CANCELLED'],
      READY: ['CANCELLED'],
      SERVED: [],
      CANCELLED: []
    };
    const options = allowedByStatus[order.status] || [];
    const canDeliver=['ACCEPTED','PREPARING','READY'].includes(order.status);
    if (!options.length&&!canDeliver) return null;
    return (
      <>
        {canDeliver&&<button type="button" className="session-deliver-action" disabled={busy}
          onClick={()=>{if(window.confirm(`Confirm that order ${order.order_number||order.slip_no} was delivered?`))updateOrderStatus(order,'SERVED')}}>
          Deliver
        </button>}
        {options.length>0&&<label className="session-order-status-update">
          <span>Update Status</span>
          <select disabled={busy} defaultValue="" onChange={async event=>{
            const nextStatus=event.target.value;event.target.value='';
            if(nextStatus)await updateOrderStatus(order,nextStatus);
          }}>
            <option value="" disabled>Select status</option>
            {options.map(status=><option key={status} value={status}>{formatStatus(status)}</option>)}
          </select>
        </label>}
      </>
    );
  }

  function renderTableActionMenu(table) {
    if (role !== 'ADMIN') return null;
    return (
      <div className="managed-table-menu" onClick={event => event.stopPropagation()}>
        <button type="button" aria-label={`More actions for ${table.table_name}`} aria-expanded={tableActionMenuId === table.id}
          onClick={event => {
            event.stopPropagation();
            setTableActionMenuId(current => current === table.id ? null : table.id);
          }}>⋮</button>
        {tableActionMenuId === table.id && <div className="managed-table-menu-popover">
          <button type="button" onClick={event => {event.stopPropagation(); openTableEdit(table);}}>Change Table Name</button>
          <button type="button" onClick={event => {event.stopPropagation(); showQr(table);}}>Generate Poster</button>
          <button type="button" onClick={event => {event.stopPropagation(); downloadTableQr(table);}}>Generate QR</button>
          <button type="button" className="danger" onClick={event => {
            event.stopPropagation();
            setTableActionMenuId(null);
            setDeleteTarget(table);
          }}>Delete Table</button>
        </div>}
      </div>
    );
  }

  function renderPrimaryOrderAction() {
    if (!selectedOrder) return <button type="button" className="session-overview-primary" disabled>No order selected</button>;
    const action = primaryOrderAction(selectedOrder.status);
    if (!action) return <button type="button" className="session-overview-primary" disabled>
      {selectedOrder.status === 'SERVED' ? 'Order Delivered' : 'No next action available'}
    </button>;
    return <button type="button" className="session-overview-primary" disabled={busy}
      onClick={() => {
        if (action.status === 'SERVED'
          && !window.confirm(`Confirm that order ${selectedOrder.order_number || selectedOrder.slip_no} was delivered?`)) return;
        updateOrderStatus(selectedOrder, action.status);
      }}>{action.label}</button>;
  }

  function renderAcceptedOrdersOverview() {
    const acceptedOrders=sessionOrders.filter(order=>['ACCEPTED','PREPARING','READY'].includes(order.status));
    return <section className="accepted-orders-overview">
      <header className="accepted-orders-header">
        <div><span>▤</span><b>{selectedTable?.table_name || 'Table'} – Accepted Orders</b></div>
        <span className="accepted-orders-count">{acceptedOrders.length} Accepted</span>
      </header>
      <div className="accepted-orders-list">
        {acceptedOrders.map(order=>(
          <article className="accepted-order-card" key={order.id}>
            <div className="accepted-order-card-main">
              <div className="accepted-order-reference">
                <span>Order #{order.order_number || order.slip_no}</span>
                <b><i>✓</i> Accepted</b>
              </div>
              <div className="accepted-order-items">
                {order.items.map((item,index)=>(
                  <div key={`${order.id}-${index}`}>
                    {item.image_url?<img src={item.image_url} alt="" />:<span className="accepted-order-item-fallback">☕</span>}
                    <span><b>{item.item_name}</b><small>{item.quantity} × {money(item.unit_price)}</small></span>
                  </div>
                ))}
              </div>
            </div>
            <div className="accepted-order-actions">
              <PreparationTimer order={order}/>
              <button type="button" disabled={busy} onClick={()=>{
                if(window.confirm(`Confirm that order ${order.order_number || order.slip_no} was delivered?`))
                  updateOrderStatus(order,'SERVED');
              }}>Deliver Order</button>
            </div>
          </article>
        ))}
        {!acceptedOrders.length&&<div className="accepted-orders-empty">
          <span>✓</span><b>No accepted orders</b><small>Accepted orders will appear here with their preparation timer.</small>
        </div>}
      </div>
      <footer>Tap Deliver Order after serving the item to customer.</footer>
    </section>;
  }

  function renderInlineTableNameEditor() {
    if (editingTable?.id === selectedTable?.id && tableNameEditInline) return (
      <form className="session-inline-table-editor" onSubmit={saveTableName}>
        <label>Table Name<input autoFocus required maxLength={60} value={editedTableName}
          onChange={event => setEditedTableName(event.target.value)}/></label>
        <div>
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            setEditingTable(null);
            setTableNameEditInline(false);
          }}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Update'}</button>
        </div>
      </form>
    );
    return <button type="button" className="session-inline-table-name" onClick={() => openTableEdit(selectedTable, true)}>
      <span>{selectedTable?.table_name}</span><small>Edit table name</small>
    </button>;
  }

  function renderOverviewOrderDetails() {
    if (!sessionOrders.length) return <p className="session-empty">No orders belong to this active session.</p>;
    const paymentStatus = selectedOrderPayment?.status
      || (selectedOrderVerifiedPayment ? 'VERIFIED' : 'NOT_REQUIRED');
    const paymentMethod = selectedOrderPayment?.method || selectedOrderVerifiedPayment?.method || 'Not required';
    return <>
      <div className="session-overview-order-selector" aria-label="Select order">
        {sessionOrders.map(order => (
          <button type="button" key={order.id} className={selectedOrder?.id === order.id ? 'active' : ''}
            onClick={() => setSelectedOrderId(order.id)}>
            <span>#{order.order_number || order.slip_no}</span>
            <small>{formatStatus(order.status)}</small>
          </button>
        ))}
      </div>
      {selectedOrder && <div className="session-overview-reference-grid">
        <section className="session-overview-left">
          <div className="session-section-heading"><h3>Table Name</h3></div>
          {renderInlineTableNameEditor()}
          <PreparationTimer order={selectedOrder}/>
          {['ACCEPTED','PREPARING'].includes(selectedOrder.status) && <div className="session-order-time-edit">
            <label>Minutes<input type="number" min="0" max="240" step="1"
              value={timerEdits[selectedOrder.id]?.minutes ?? String(selectedOrder.estimated_minutes ?? 0)}
              onChange={event => setTimerEdits(current => ({...current,[selectedOrder.id]:{
                minutes:event.target.value,
                seconds:current[selectedOrder.id]?.seconds ?? String(selectedOrder.estimated_seconds ?? 0)
              }}))}/></label>
            <label>Seconds<input type="number" min="0" max="59" step="1"
              value={timerEdits[selectedOrder.id]?.seconds ?? String(selectedOrder.estimated_seconds ?? 0)}
              onChange={event => setTimerEdits(current => ({...current,[selectedOrder.id]:{
                minutes:current[selectedOrder.id]?.minutes ?? String(selectedOrder.estimated_minutes ?? 0),
                seconds:event.target.value
              }}))}/></label>
            <button type="button" disabled={busy} onClick={() => setOrderPreparationTime(selectedOrder)}>Set Time</button>
          </div>}
        </section>
        <section className="session-overview-right">
          <div className="session-section-heading"><h3>Order Details</h3><span>#{selectedOrder.order_number || selectedOrder.slip_no}</span></div>
          <div className="session-overview-order-items">
            {selectedOrder.items.map((item,index) => (
              <div key={`${selectedOrder.id}-${index}`}>
                {item.image_url && <img src={item.image_url} alt="" />}
                <span><b>{item.item_name}</b><small>{item.quantity} × {money(item.unit_price)}</small></span>
                <strong>{money(item.line_total)}</strong>
              </div>
            ))}
          </div>
          <div className="session-overview-order-totals">
            <span>Subtotal<b>{money(selectedOrder.total)}</b></span>
            <span>Discount<b>{money(session?.discount || 0)}</b></span>
            <span className="total">Total Amount<b>{money(Number(selectedOrder.total || 0) - Number(session?.discount || 0))}</b></span>
          </div>
          <div className="session-overview-payment-card">
            <div className="session-section-heading"><h3>Payment Verification</h3>
              <span className={`session-status-chip ${String(paymentStatus).toLowerCase()}`}>{formatStatus(paymentStatus)}</span>
            </div>
            <p><span>Method</span><b>{formatStatus(paymentMethod)}</b></p>
            <p><span>UTR / Reference</span><b>{selectedOrderPayment?.customer_reference || selectedOrderVerifiedPayment?.external_reference || '—'}</b></p>
            <p><span>Amount</span><b>{money(selectedOrderPayment?.amount || selectedOrderVerifiedPayment?.amount || 0)}</b></p>
            {selectedOrderPayment?.proof_id && <PaymentProof proofId={selectedOrderPayment.proof_id}/>}
          </div>
        </section>
      </div>}
      <div className="session-overview-primary-action">{renderPrimaryOrderAction()}</div>
    </>;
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
            <div className="session-order-preparation">
              <PreparationTimer order={order}/>
              {['ACCEPTED','PREPARING'].includes(order.status)&&<div className="session-order-time-edit">
                <label>Minutes<input type="number" min="0" max="240" step="1" value={timerEdits[order.id]?.minutes??String(order.estimated_minutes??0)}
                  onChange={event=>setTimerEdits(current=>({...current,[order.id]:{
                    minutes:event.target.value,
                    seconds:current[order.id]?.seconds??String(order.estimated_seconds??0)
                  }}))}/></label>
                <label>Seconds<input type="number" min="0" max="59" step="1" value={timerEdits[order.id]?.seconds??String(order.estimated_seconds??0)}
                  onChange={event=>setTimerEdits(current=>({...current,[order.id]:{
                    minutes:current[order.id]?.minutes??String(order.estimated_minutes??0),
                    seconds:event.target.value
                  }}))}/></label>
                <button type="button" disabled={busy} onClick={()=>setOrderPreparationTime(order)}>Set Time</button>
              </div>}
            </div>
            <div className="session-order-meta">
              <span>Payment: {formatStatus(orderPaymentStatus(order))}</span>
              <span>Order: {formatStatus(order.status)}</span>
            </div>
            <div className="session-order-timeline" aria-label={`Tracking timeline for ${order.order_number || order.slip_no}`}>
              <b>Order Tracking</b>
              <span className={order.created_at?'complete':''}>Placed · {formatDateTime(order.created_at)}</span>
              <span className={order.accepted_at?'complete':''}>Accepted · {formatDateTime(order.accepted_at)}</span>
              <span className={order.accepted_at?'complete':''}>Preparing · {formatDateTime(order.accepted_at)}</span>
              <span className={order.ready_at?'complete':''}>Ready · {formatDateTime(order.ready_at)}</span>
              <span className={order.served_at?'complete':''}>Delivered · {formatDateTime(order.served_at)}</span>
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
          {!request.finalBill&&request.request?.method_history?.length>0&&<div className="session-payment-history">
            <b>Previous methods</b>
            {request.request.method_history.map((entry,index)=><small key={`${entry.previous_reference}-${index}`}>
              {entry.previous_method} · {formatStatus(entry.previous_status)} → {entry.next_method} · {formatDateTime(entry.created_at)}
            </small>)}
          </div>}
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
      <Suspense fallback={<p className="session-empty">Loading bill…</p>}><BillInvoice invoice={adminInvoice}/></Suspense>
      <div className="session-action-row">
        <button type="button" onClick={()=>printBill('a4')}>Print A4 / Save PDF</button>
        <button type="button" onClick={()=>printBill('thermal')}>Print 80mm</button>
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
      {role === 'ADMIN' && <button type="button" className="session-close-button" disabled={!canClose || busy} onClick={closeSession}>
        {busy ? 'Please wait…' : 'Close Session'}
      </button>}
      {role !== 'ADMIN' && <p className="session-payment-note">Session closing and payment verification require an administrator.</p>}
    </>;

    return renderAcceptedOrdersOverview();
  };

  return (
    <div className="tables-page tables-management-page">
      <div className="tables-global-topbar">
        <label className="table-search tables-global-search"><span>⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search table... (e.g. T01)"/></label>
        <Link to="/orders" className="tables-live-orders-pill">Live Orders</Link>
        <div className="tables-admin-avatar" aria-label="Admin account">{role === 'ADMIN' ? 'A' : 'M'}</div>
      </div>
      <div className="tables-page-top">
        <div className="tables-page-heading">
          <div><h1>Tables &amp; QR Management</h1><p>Monitor tables, manage orders and track real-time activity.</p></div>
          <div className="tables-date"><span>▣</span>{new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'}).format(new Date())}</div>
        </div>
        <div className="tables-toolbar">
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
          <div className="floor-plan-header">
            <span className="floor-plan-header-icon" aria-hidden="true">▦</span>
            <div><h2>Floor Plan Preview</h2><small>Indoor and Outdoor tables · Live status</small></div>
            <span className="floor-live-update"><i/>Live Updates <b>↻</b></span>
          </div>
          <div className="combined-floor-plans">
            {['INDOOR', 'OUTDOOR'].map(areaName => {
              const areaTables = tablesByArea(areaName);
              const areaLabel = areaName === 'INDOOR' ? 'Indoor' : 'Outdoor';
              return <section className={`floor-area-section ${areaName.toLowerCase()}`} key={areaName}>
                <div className="floor-area-heading"><h3><span aria-hidden="true">{areaName === 'INDOOR' ? '⌂' : '♧'}</span>{areaLabel} Floor</h3><span>{areaTables.length} {areaTables.length === 1 ? 'table' : 'tables'}</span></div>
                <div className="floor-map">
                  <div className="floor-tables">
                    {tableLoading ? <p className="empty-floor-area">Loading tables…</p> : areaTables.length ? areaTables.map(table => (
                      <div role="button" tabIndex={0} key={table.id} className={`floor-table ${tableStatus(table).toLowerCase()} ${selectedId === table.id ? 'selected' : ''}`}
                        onClick={() => selectTable(table)} onKeyDown={event=>{
                          if(event.key==='Enter'||event.key===' '){event.preventDefault();selectTable(table);}
                        }}>
                        <div className="floor-table-top">
                          <span className="floor-table-icon">▤</span>
                          <b>{table.table_name}</b>
                          {renderTableActionMenu(table)}
                        </div>
                        <small>{floorStatusLabel(table)}</small>
                        <div className="floor-table-metrics">
                          <span><i>▤</i><b>{Number(table.order_count||0)}</b><small>Orders</small></span>
                          <span><i>◷</i><b>{table.session_id ? tableSessionDuration(table) : '0'}</b><small>Session</small></span>
                          <span><i>₹</i><b>{table.session_id ? money(table.grand_total) : '₹0'}</b><small>Bill</small></span>
                        </div>
                      </div>
                    )) : <p className="empty-floor-area">{search || statusFilter !== 'All' ? 'No matching tables in this floor.' : `No ${areaLabel.toLowerCase()} tables yet.`}</p>}
                  </div>
                </div>
              </section>;
            })}
          </div>
          <div className="floor-plan-footer"><button type="button" className="primary" onClick={() => setShowAdd(true)}>＋ Add Table</button></div>
          <div className="floor-legend"><span><i className="available-dot"/>Available</span><span><i className="pending-dot"/>New request</span><span><i className="occupied-dot"/>Accepted / preparing</span><span><i className="billing-dot"/>Billing</span></div>
        </section>

        <aside className={`active-session-panel session-management-panel ${mobilePanelOpen ? 'mobile-panel-open' : ''}`}>
          <button type="button" className="mobile-panel-back" onClick={() => setMobilePanelOpen(false)}>‹ Back to tables</button>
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
                <small>Started {formatDateTime(session.started_at)} · {sessionOrders.length} orders · {money(session.grand_total)}</small>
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

      {editingTable&&!tableNameEditInline&&<div className="modal table-management-modal" role="dialog" aria-modal="true" aria-labelledby="edit-table-title">
        <form className="modal-card table-management-form" onSubmit={saveTableName}>
          <button type="button" className="close" disabled={busy} onClick={()=>{setEditingTable(null);setTableNameEditInline(false);}} aria-label="Close edit table dialog">✕</button>
          <h3 id="edit-table-title">Edit Table Name</h3>
          <p>Internal table ID and permanent QR destination will stay unchanged.</p>
          <label>Table name<input autoFocus required maxLength={60} value={editedTableName} onChange={event=>setEditedTableName(event.target.value)}/></label>
          {error&&<p className="error" role="alert">{error}</p>}
          <div className="table-management-modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={()=>{setEditingTable(null);setTableNameEditInline(false);}}>Cancel</button>
            <button type="submit" className="primary" disabled={busy}>{busy?'Saving…':'Save Name'}</button>
          </div>
        </form>
      </div>}
      {deleteTarget&&<div className="modal table-management-modal" role="dialog" aria-modal="true" aria-labelledby="archive-table-title">
        <section className="modal-card table-management-form">
          <button type="button" className="close" disabled={busy} onClick={()=>setDeleteTarget(null)} aria-label="Close archive table dialog">✕</button>
          <h3 id="archive-table-title">Archive {deleteTarget.table_name}?</h3>
          <p>Only a settled table with no active session, unresolved order, pending payment, or outstanding balance can be archived. Historical sessions, bills, payments and the QR record are preserved.</p>
          {error&&<p className="error" role="alert">{error}</p>}
          <div className="table-management-modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={()=>setDeleteTarget(null)}>Keep Table</button>
            <button type="button" className="table-archive-confirm" disabled={busy} onClick={archiveTable}>{busy?'Archiving…':'Archive Table'}</button>
          </div>
        </section>
      </div>}

      {closeConfirm && session && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="close-session-title">
        <div className="modal-card">
          <button type="button" className="close" onClick={() => setCloseConfirm(false)} aria-label="Cancel session close">✕</button>
          <h3 id="close-session-title">Confirm &amp; Close Session</h3>
          <p>{session.table_name} · Session #{session.session_id}</p>
          <div className="session-close-summary">
            <span>Total orders <b>{sessionOrders.length}</b></span>
            <span>Final bill <b>{money(session.grand_total)}</b></span>
            <span>Paid <b>{money(session.paid_amount)}</b></span>
            <span>Outstanding <b>{money(outstanding)}</b></span>
          </div>
          {zeroAmountEligible && <p className="session-zero-message">₹0 - No Payment Required</p>}
          <div className="qr-modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => setCloseConfirm(false)}>Cancel</button>
            <button type="button" className="primary" disabled={busy} onClick={confirmCloseSession}>
              {busy ? 'Closing…' : 'Confirm &amp; Close Session'}
            </button>
          </div>
        </div>
      </div>}

      {qr && <div className="modal qr-modal" role="dialog" aria-modal="true" aria-label="Table QR code">
        <div className="modal-card">
          <button type="button" className="close" onClick={() => setQr(null)} aria-label="Close QR dialog">✕</button>
          <h3>{selectedTable?.table_name || 'Table'} QR Code</h3>
          <p>Scan to open the menu for this table.</p>
          <img className="qr" src={qr.image} alt={`QR code for ${selectedTable?.table_name || 'table'}`}/>
          <p className="qr-url">{qr.url}</p>
          <p className="qr-url">VISIT OUR WEBSITE · https://the11.cafe/</p>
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
            }}>Download PNG Poster</button>
            <button type="button" className="secondary" onClick={downloadPosterPdf}>Download PDF</button>
            <button type="button" className="secondary" onClick={downloadQr}>Download QR Code</button>
          </div>
        </div>
      </div>}
    </div>
  );
}

export default TablesManagement;
