import React, { useEffect, useRef, useState } from 'react';
import BillInvoice from './BillInvoice.jsx';
import './billing.css';

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

export default function BillingSessions({ api, role, initialView = 'live' }) {
  const [sessions, setSessions] = useState([]);
  const [tables, setTables] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [historyTableId, setHistoryTableId] = useState('');
  const [history, setHistory] = useState([]);
  const [view, setView] = useState(initialView);
  const [proofUrl, setProofUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [khataOpen, setKhataOpen] = useState(false);
  const [khataSearch, setKhataSearch] = useState('');
  const [khataCustomers, setKhataCustomers] = useState([]);
  const [khataCustomer, setKhataCustomer] = useState(null);
  const listRequestInFlight = useRef(false);
  const [customerForm, setCustomerForm] = useState({ customer_name: '', mobile: '', address: '', notes: '' });
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  useEffect(() => setView(initialView), [initialView]);

  async function load() {
    if (document.visibilityState !== 'visible') return null;
    if (listRequestInFlight.current) return null;
    listRequestInFlight.current = true;
    try {
      const [nextSessions, nextTables] = await Promise.all([api('/admin/sessions'), api('/tables')]);
      setSessions(nextSessions);
      setTables(nextTables);
      setSelectedId(current => nextSessions.some(session => session.session_id === current)
        ? current : nextSessions[0]?.session_id ?? null);
      setError('');
      return nextSessions;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    } finally {
      listRequestInFlight.current = false;
      setLoading(false);
    }
  }

  async function loadSelected(id) {
    if (!id) {
      setSelected(null);
      return;
    }
    try {
      setSelected(await api(`/admin/sessions/${id}`));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  useEffect(() => {
    loadSelected(selectedId);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') loadSelected(selectedId);
    };
    const timer = setInterval(refreshWhenVisible, 15000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [selectedId]);

  useEffect(() => {
    if (!khataOpen) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api(`/customers?search=${encodeURIComponent(khataSearch)}&filter=ALL`);
        if (active) setKhataCustomers(result.customers);
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [khataOpen, khataSearch, api]);

  useEffect(() => {
    if (!selected?.proof_id) {
      setProofUrl('');
      return undefined;
    }
    let objectUrl;
    const controller = new AbortController();
    async function fetchProof() {
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${apiBaseUrl}/admin/payment-proofs/${selected.proof_id}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal
        });
        if (!response.ok) throw new Error('Could not load payment proof');
        objectUrl = URL.createObjectURL(await response.blob());
        setProofUrl(objectUrl);
      } catch (requestError) {
        if (requestError.name !== 'AbortError') setError(requestError.message);
      }
    }
    fetchProof();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selected?.proof_id]);

  async function refreshHistory(tableId) {
    setHistoryTableId(tableId);
    if (!tableId) {
      setHistory([]);
      return;
    }
    try {
      setHistory(await api(`/admin/tables/${tableId}/history`));
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function runAction(action, id, body) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api(`/admin/${action}/${id}`, {
        method: 'POST',
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      setMessage(action.includes('payments') ? 'Payment request updated.' : 'Table session closed.');
      if (result.verified_amount) setMessage(`Payment verified: ${money(result.verified_amount)}.`);
      const nextSessions=await load();
      if(nextSessions){
        const nextSelectedId=nextSessions.some(session=>session.session_id===selectedId)
          ?selectedId:nextSessions[0]?.session_id??null;
        setSelectedId(nextSelectedId);
        await loadSelected(nextSelectedId);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function closeSession() {
    if (busy || !selected?.closure_readiness?.eligible || role !== 'ADMIN') return;
    const reason = window.prompt('Optional reason for closing this table session:', '');
    if (reason === null) return;
    const confirmation = Number(selected.grand_total) === 0
      ? `Close ${selected.table_name}? No payment is required and all orders are complete.`
      : `Close ${selected.table_name}? The session is fully paid and all orders are complete.`;
    if (!window.confirm(confirmation)) return;
    await runAction('sessions', `${selected.session_id}/close`, { reason });
  }

  function openKhataPicker() {
    setKhataSearch('');
    setKhataCustomer(null);
    setCustomerForm({ customer_name: '', mobile: '', address: '', notes: '' });
    setCreatingCustomer(false);
    setKhataOpen(true);
  }

  async function createKhataCustomer(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/customers', { method: 'POST', body: JSON.stringify(customerForm) });
      setKhataCustomer(result.customer);
      setCreatingCustomer(false);
      setKhataSearch(`${result.customer.customer_name} · ${result.customer.mobile}`);
      setMessage(result.existing ? 'This mobile number already belongs to that customer. Existing account selected.' : 'Customer account created.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function addBillToKhata() {
    if (!selected?.bill_id || !khataCustomer) return;
    const amount = Number(selected.amount_due);
    if (!window.confirm(`Add ${money(amount)} due for ${khataCustomer.customer_name} to Khata? The bill will be marked DUE, not PAID.`)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/bills/${selected.bill_id}/mark-due`, {
        method: 'POST',
        body: JSON.stringify({ customer_id: khataCustomer.id, confirmed: true })
      });
      setKhataOpen(false);
      setMessage(`${money(amount)} added to ${khataCustomer.customer_name}'s Khata. Close the table session when ready.`);
      await load();
      await loadSelected(selectedId);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function verifyPayment() {
    if (window.confirm('Confirm you checked the actual cash receipt or bank/UPI credit. A screenshot alone is not proof of payment.')) {
      runAction('payments', `${selected.payment_request_id}/verify`);
    }
  }

  function rejectPayment() {
    const reason = window.prompt('Optional reason for rejecting this payment:', '');
    if (reason !== null) runAction('payments', `${selected.payment_request_id}/reject`, { reason });
  }

  const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const canVerify = selected && ['REQUESTED', 'PROOF_UPLOADED'].includes(selected.payment_request_status);
  const canAddToKhata = canVerify && ['UNPAID', 'PARTIAL'].includes(selected.payment_status)
    && !Number(selected.customer_id) && Number(selected.amount_due) > 0
    && Number(selected.pending_orders) === 0 && Number(selected.pending_order_payments) === 0;
  const canCloseManually = role === 'ADMIN' && selected?.closure_readiness?.eligible;
  const isCustomerDue = selected && (selected.payment_status === 'DUE'
    || selected.payment_status === 'PARTIAL' && Number(selected.customer_id) > 0);
  const savedInvoice = selected?.final_bill_snapshot || {};
  const selectedInvoice = selected ? {
    ...savedInvoice,
    config: savedInvoice.config || savedInvoice.billing_config || selected.billing_config || {},
    invoice_number: savedInvoice.invoice_number || `SESSION-${selected.session_id}`,
    created_at: savedInvoice.created_at || selected.started_at,
    table: {name: selected.table_name},
    session: {id: selected.session_id, started_at: selected.started_at},
    customer: {name: selected.customer_name || 'Walk-in Customer', mobile: selected.customer_mobile || ''},
    items: savedInvoice.items || (selected.orders || []).filter(order => order.status !== 'CANCELLED')
      .flatMap(order => order.items.map(item => ({
        ...item, order_id: order.id, order_number: order.order_number || order.slip_no
      }))),
    subtotal: savedInvoice.subtotal ?? selected.subtotal,
    discount: savedInvoice.discount ?? selected.discount,
    tax_components: savedInvoice.tax_components || (Number(selected.tax_amount) > 0
      ? [{name: 'Tax / GST', amount: Number(selected.tax_amount)}] : []),
    grand_total: savedInvoice.grand_total ?? selected.grand_total,
    amount_due: selected.amount_due,
    payment_summary: {
      payment_method: selected.payment_method || selected.requested_method,
      payment_status: selected.payment_status,
      cash_received: (selected.payments || []).filter(payment => payment.payment_type !== 'KHATA' && payment.method === 'CASH')
        .reduce((total, payment) => total + Number(payment.amount || 0), 0),
      upi_verified: (selected.payments || []).filter(payment => payment.payment_type !== 'KHATA' && payment.method === 'UPI')
        .reduce((total, payment) => total + Number(payment.amount || 0), 0),
      khata_credit: (selected.khata_entries || []).filter(entry => entry.entry_type === 'BILL')
        .reduce((total, entry) => total + Number(entry.amount || 0), 0),
      outstanding_balance: selected.payment_summary?.outstanding ?? selected.amount_due
    }
  } : null;
  const counts = {
    occupied: sessions.filter(session => ['ACTIVE', 'PAYMENT_REQUESTED'].includes(session.session_status)).length,
    billing: sessions.filter(session => session.final_bill_requested_at || session.session_status === 'PAYMENT_REQUESTED').length,
    available: tables.filter(table => !table.session_id).length
  };
  function historyInvoice(session) {
    const saved=session.final_bill_snapshot||{};
    return {
      ...saved,
      config:saved.config||saved.billing_config||{},
      invoice_number:saved.invoice_number||`SESSION-${session.session_id}`,
      created_at:saved.created_at||session.ended_at||session.started_at,
      table:{name:session.table_name||'—'},
      session:{id:session.session_id,started_at:session.started_at},
      customer:{name:session.customer_name||'Walk-in Customer',mobile:session.customer_mobile||''},
      items:saved.items||(session.orders||[]).filter(order=>order.status!=='CANCELLED')
        .flatMap(order=>order.items.map(item=>({...item,order_id:order.id,order_number:order.order_number}))),
      subtotal:saved.subtotal??session.subtotal,
      discount:saved.discount??session.discount,
      tax_components:saved.tax_components||(Number(session.tax_amount)>0
        ?[{name:'Tax / GST',amount:Number(session.tax_amount)}]:[]),
      grand_total:saved.grand_total??session.grand_total,
      amount_due:session.payment_summary?.outstanding_balance??saved.amount_due??0,
      payment_summary:{
        ...(saved.payment_summary||{}),
        payment_method:session.payment_method,
        payment_status:session.payment_status,
        cash_received:session.payment_summary?.cash_received??saved.payment_summary?.cash_received??0,
        upi_verified:session.payment_summary?.upi_verified??saved.payment_summary?.upi_verified??0,
        khata_credit:session.payment_summary?.khata_credit??saved.payment_summary?.khata_credit??0,
        outstanding_balance:session.payment_summary?.outstanding_balance??saved.amount_due??0
      }
    };
  }
  function printSelectedInvoice(format='a4') {
    const printClass=format==='thermal'?'bill-print-thermal':'bill-print-a4';
    document.body.classList.add(printClass);
    try { window.print(); }
    finally { document.body.classList.remove(printClass); }
  }

  return (
    <main className="billing-page">
      <div className="admin-page-heading">
        <div><h1>Live Table Billing</h1><p>Verify payments before closing a table session.</p></div>
        <button type="button" className="secondary" onClick={load}>↻ Refresh</button>
      </div>
      {error && <p className="error admin-page-message" role="alert">{error}</p>}
      {message && <p className="notice admin-page-message" role="status">{message}</p>}
      <div className="billing-stats">
        <article><small>Occupied</small><strong>{counts.occupied}</strong></article>
        <article><small>Final bill requested</small><strong>{counts.billing}</strong></article>
        <article><small>Available tables</small><strong>{counts.available}</strong></article>
      </div>
      <div className="billing-tabs">
        <button type="button" className={view === 'live' ? 'active' : ''} onClick={() => setView('live')}>Live sessions</button>
        <button type="button" className={view === 'history' ? 'active' : ''} onClick={() => setView('history')}>Table history</button>
      </div>

      {view === 'live' ? (
        <div className="billing-layout">
          <section className="billing-session-list">
            <h2>Open table sessions <span>{sessions.length}</span></h2>
            {loading ? <p className="billing-empty">Loading sessions…</p> : sessions.length ? sessions.map(session => (
              <button type="button" className={`billing-session-card ${selectedId === session.session_id ? 'selected' : ''}`} key={session.session_id} onClick={() => setSelectedId(session.session_id)}>
                <span className={`billing-session-mark ${session.final_bill_requested_at || session.session_status === 'PAYMENT_REQUESTED' ? 'requested' : ''}`}>▤</span>
                <span className="billing-session-card-copy"><b>{session.table_name}</b><small>{session.order_count} orders · {session.final_bill_requested_at || session.session_status === 'PAYMENT_REQUESTED' ? 'Final bill requested' : session.payment_status === 'DUE' || session.payment_status === 'PARTIAL' && Number(session.customer_id) > 0 ? 'Khata due' : session.payment_status === 'PARTIAL' ? 'Partially paid' : 'Ordering open'}</small></span>
                <strong>{money(session.outstanding_balance)}</strong>
              </button>
            )) : <p className="billing-empty">No open table sessions.</p>}
          </section>

          <section className="billing-detail-panel">
            {!selected ? <p className="billing-empty">Select a table session to view its orders and payment.</p> : (
              <>
                <header className="billing-detail-heading">
                  <div><small>TABLE SESSION</small><h2>{selected.table_name}</h2><span>{selected.final_bill_requested_at || selected.session_status === 'PAYMENT_REQUESTED' ? 'Final bill requested · ordering locked' : 'Active · accepting orders'}</span></div>
                  <span className={`billing-payment-badge ${selected.payment_request_status?.toLowerCase() || 'unrequested'}`}>{selected.payment_request_status?.replaceAll('_', ' ') || 'No bill request'}</span>
                </header>
                <div className="billing-readiness">
                  <div><span>Session duration</span><b>{Math.floor(Number(selected.session_duration_minutes || 0) / 60)}h {Number(selected.session_duration_minutes || 0) % 60}m</b></div>
                  <div><span>Total orders</span><b>{selected.orders?.length || 0}</b></div>
                  <div><span>Served orders</span><b>{selected.orders?.filter(order => order.status === 'SERVED').length || 0}</b></div>
                  <div><span>Orders not complete</span><b>{selected.pending_orders || 0}</b></div>
                  <div><span>Pending payment requests</span><b>{Number(selected.pending_order_payments || 0) + Number(selected.pending_payment_requests || 0)}</b></div>
                  <div><span>Outstanding balance</span><b>{money(selected.outstanding_balance ?? selected.amount_due)}</b></div>
                  {selected.closure_readiness?.reasons?.length > 0 && <p>{selected.closure_readiness.reasons.join(' ')}</p>}
                  {!selected.closure_readiness?.reasons?.length && <p className="ready">All orders are complete and the session is settled.</p>}
                </div>
                <div className="billing-order-list">
                  {selected.orders.map(order => (
                    <article className="billing-order" key={order.id}>
                      <header><b>Slip No. {String(order.slip_no).padStart(2, '0')}</b><span>{order.status}</span><strong>{money(order.total)}</strong></header>
                      <ul>{order.items.map((item, index) => <li key={`${order.id}-${index}`}><span>{item.quantity} × {item.item_name}</span><b>{money(item.line_total)}</b></li>)}</ul>
                    </article>
                  ))}
                  {!selected.orders.length && <p className="billing-empty">No orders have been placed yet.</p>}
                </div>
                <BillInvoice invoice={selectedInvoice}/>
                <div className="billing-invoice-actions">
                  <button type="button" onClick={()=>printSelectedInvoice('a4')}>Print A4 / Save PDF</button>
                  <button type="button" onClick={()=>printSelectedInvoice('thermal')}>Print 80mm</button>
                </div>
                {selected.payments?.length > 0 && <section className="billing-payment-history">
                  <h3>Verified payments</h3>
                  {selected.payments.map(payment => <div key={payment.id}>
                    <span>{payment.payment_type === 'ORDER' ? `Order ${payment.order_number || ''}` : payment.payment_type} · {payment.method}{payment.external_reference ? ` · Ref ${payment.external_reference}` : ''}</span>
                    <b>{money(payment.amount)}</b>
                    <small>{payment.verified_at ? new Date(payment.verified_at).toLocaleString('en-IN') : '—'}</small>
                  </div>)}
                </section>}
                {selected.proof_id && <div className="billing-proof">
                  <h3>Customer payment proof <small>Supporting evidence only — verify the actual transaction.</small></h3>
                  {proofUrl ? <a href={proofUrl} target="_blank" rel="noreferrer"><img src={proofUrl} alt="Customer uploaded payment proof"/></a> : <p>Loading proof…</p>}
                </div>}
                <div className="billing-actions">
                  {canVerify && <><button type="button" className="secondary danger" disabled={busy} onClick={rejectPayment}>Reject payment</button><button type="button" className="primary" disabled={busy} onClick={verifyPayment}>{busy ? 'Please wait…' : 'Verify payment'}</button></>}
                  {canAddToKhata && <button type="button" className="billing-khata-button" disabled={busy} onClick={openKhataPicker}>Add unpaid bill to Khata</button>}
                  {canCloseManually && <button type="button" className="primary" disabled={busy} onClick={closeSession}>{busy ? 'Closing…' : 'Close table session'}</button>}
                  <button type="button" className="text-action" onClick={() => { setView('history'); refreshHistory(String(selected.table_id)); }}>View table history</button>
                </div>
                {selected.requested_method === 'UPI' && selected.payment_request_status !== 'VERIFIED' && <p className="billing-manual-note">Verify the credit in the cafe's bank or UPI app. Do not treat an uploaded screenshot as confirmation.</p>}
              </>
            )}
          </section>
        </div>
      ) : (
        <section className="billing-history-panel">
          <div className="billing-history-heading"><div><h2>Saved sessions</h2><p>Only staff can see closed-session history.</p></div>
            <select aria-label="Choose a table" value={historyTableId} onChange={event => refreshHistory(event.target.value)}><option value="">Select a table</option>{tables.map(table => <option key={table.id} value={table.id}>{table.table_name}</option>)}</select>
          </div>
          {history.length ? history.map(session => (
            <article className="billing-history-row" key={session.session_id}>
              <div><b>Session #{session.session_id}</b><small>{new Date(session.started_at).toLocaleString()} · {session.session_duration_minutes || 0} minutes · {session.orders?.length || 0} orders · {session.session_status}</small><small>Closed {session.closure_source || '—'}{session.closed_by_name ? ` by ${session.closed_by_name}` : ''}{session.closure_reason ? ` · ${session.closure_reason}` : ''}</small></div>
              <span>{session.payment_status === 'PAID' ? `Paid · ${session.payment_method}` : 'Unpaid'}</span>
              <strong>{money(session.grand_total)}</strong>
              {session.payments?.length > 0 && <details className="billing-history-orders"><summary>View {session.payments.length} verified payments</summary>{session.payments.map(payment => <div className="billing-history-order" key={payment.id}><b>{payment.payment_type === 'ORDER' ? `Order ${payment.order_number || ''}` : payment.payment_type} · {payment.method} · {money(payment.amount)}</b><small>{payment.verified_at ? new Date(payment.verified_at).toLocaleString('en-IN') : '—'}{payment.external_reference ? ` · Ref ${payment.external_reference}` : ''}</small></div>)}</details>}
              {session.orders?.length > 0 && <details className="billing-history-orders">
                <summary>View {session.orders.length} orders</summary>
                {session.orders.map(order => <div className="billing-history-order" key={order.id}>
                  <b>#{order.order_number} · {order.status} · {money(order.total)}</b>
                  <small>{order.items.map(item => `${item.quantity} × ${item.item_name}`).join(' · ')}</small>
                </div>)}
              </details>}
              <details className="billing-history-orders">
                <summary>View saved invoice</summary>
                <div className="billing-history-invoice"><BillInvoice invoice={historyInvoice(session)}/></div>
              </details>
            </article>
          )) : <p className="billing-empty">{historyTableId ? 'No history for this table yet.' : 'Select a table to view its session history.'}</p>}
        </section>
      )}
      {khataOpen && selected && (
        <div className="billing-khata-overlay">
          <section className="billing-khata-modal" role="dialog" aria-modal="true" aria-labelledby="billing-khata-title">
            <header><div><small>TRANSFER UNPAID BILL</small><h2 id="billing-khata-title">Add to Customer Khata</h2></div><button type="button" aria-label="Close Khata customer selection" onClick={() => setKhataOpen(false)}>×</button></header>
            <div className="billing-khata-summary"><span>{selected.table_name} · Bill #{selected.bill_id}</span><strong>{money(Number(selected.grand_total) - Number(selected.paid_amount || 0))}</strong><small>Bill status changes to DUE; this amount remains outstanding in the customer's ledger.</small></div>
            {error && <p className="error" role="alert">{error}</p>}
            <label className="billing-khata-search">Find existing customer<input autoFocus value={khataSearch} onChange={event => { setKhataSearch(event.target.value); setKhataCustomer(null); }} placeholder="Search by name or mobile number"/></label>
            {!creatingCustomer && !khataCustomer && <div className="billing-khata-customer-list">
              {khataCustomers.length ? khataCustomers.map(customer => <button type="button" key={customer.id} onClick={() => { setKhataCustomer(customer); setKhataSearch(`${customer.customer_name} · ${customer.mobile}`); }}>
                <span><b>{customer.customer_name}</b><small>{customer.mobile}</small></span><strong>{money(customer.outstanding)}</strong>
              </button>) : <p>No matching customer. Create a new account with name and mobile.</p>}
            </div>}
            {khataCustomer && <div className="billing-khata-selected"><span>Selected customer</span><b>{khataCustomer.customer_name}</b><small>{khataCustomer.mobile}</small></div>}
            {!creatingCustomer && !khataCustomer && <button type="button" className="billing-khata-new" onClick={() => { setCreatingCustomer(true); setCustomerForm({ customer_name: '', mobile: '', address: '', notes: '' }); }}>＋ Create new customer</button>}
            {creatingCustomer && <form className="billing-khata-create" onSubmit={createKhataCustomer}>
              <label>Customer name *<input required maxLength={150} value={customerForm.customer_name} onChange={event => setCustomerForm({ ...customerForm, customer_name: event.target.value })}/></label>
              <label>Mobile number *<input required inputMode="tel" maxLength={20} value={customerForm.mobile} onChange={event => setCustomerForm({ ...customerForm, mobile: event.target.value })}/></label>
              <label>Address (optional)<input maxLength={500} value={customerForm.address} onChange={event => setCustomerForm({ ...customerForm, address: event.target.value })}/></label>
              <label>Notes (optional)<textarea rows="2" maxLength={1000} value={customerForm.notes} onChange={event => setCustomerForm({ ...customerForm, notes: event.target.value })}/></label>
              <div><button type="button" className="secondary" onClick={() => setCreatingCustomer(false)}>Back to search</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</button></div>
            </form>}
            <footer><button type="button" className="secondary" onClick={() => setKhataOpen(false)}>Cancel</button><button type="button" className="primary" disabled={!khataCustomer || busy} onClick={addBillToKhata}>{busy ? 'Please wait…' : 'Confirm due transfer'}</button></footer>
          </section>
        </div>
      )}
    </main>
  );
}
