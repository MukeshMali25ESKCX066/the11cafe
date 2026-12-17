import React, { useEffect, useState } from 'react';
import './billing.css';

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

export default function BillingSessions({ api }) {
  const [sessions, setSessions] = useState([]);
  const [tables, setTables] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [historyTableId, setHistoryTableId] = useState('');
  const [history, setHistory] = useState([]);
  const [view, setView] = useState('live');
  const [proofUrl, setProofUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    try {
      const [nextSessions, nextTables] = await Promise.all([api('/admin/sessions'), api('/tables')]);
      setSessions(nextSessions);
      setTables(nextTables);
      setSelectedId(current => nextSessions.some(session => session.session_id === current)
        ? current : nextSessions[0]?.session_id ?? null);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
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
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => { loadSelected(selectedId); }, [selectedId]);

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
      await load();
      await loadSelected(selectedId);
      if (result.verified_amount) setMessage(`Payment verified: ${money(result.verified_amount)}.`);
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
  const counts = {
    occupied: sessions.filter(session => session.session_status === 'ACTIVE').length,
    billing: sessions.filter(session => session.session_status === 'PAYMENT_REQUESTED').length,
    available: tables.filter(table => !table.session_id).length
  };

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
                <span className={`billing-session-mark ${session.session_status === 'PAYMENT_REQUESTED' ? 'requested' : ''}`}>▤</span>
                <span className="billing-session-card-copy"><b>{session.table_name}</b><small>{session.order_count} orders · {session.session_status === 'PAYMENT_REQUESTED' ? 'Final bill requested' : 'Ordering open'}</small></span>
                <strong>{money(session.grand_total)}</strong>
              </button>
            )) : <p className="billing-empty">No open table sessions.</p>}
          </section>

          <section className="billing-detail-panel">
            {!selected ? <p className="billing-empty">Select a table session to view its orders and payment.</p> : (
              <>
                <header className="billing-detail-heading">
                  <div><small>TABLE SESSION</small><h2>{selected.table_name}</h2><span>{selected.session_status === 'PAYMENT_REQUESTED' ? 'Final bill requested · ordering locked' : 'Active · accepting orders'}</span></div>
                  <span className={`billing-payment-badge ${selected.payment_request_status?.toLowerCase() || 'unrequested'}`}>{selected.payment_request_status?.replaceAll('_', ' ') || 'No bill request'}</span>
                </header>
                <div className="billing-order-list">
                  {selected.orders.map(order => (
                    <article className="billing-order" key={order.id}>
                      <header><b>#{order.order_number}</b><span>{order.status}</span><strong>{money(order.total)}</strong></header>
                      <ul>{order.items.map((item, index) => <li key={`${order.id}-${index}`}><span>{item.quantity} × {item.item_name}</span><b>{money(item.line_total)}</b></li>)}</ul>
                    </article>
                  ))}
                  {!selected.orders.length && <p className="billing-empty">No orders have been placed yet.</p>}
                </div>
                <div className="billing-total-list">
                  <div><span>Subtotal</span><b>{money(selected.subtotal)}</b></div>
                  <div><span>Tax / GST</span><b>{money(selected.tax_amount)}</b></div>
                  {Number(selected.discount) > 0 && <div><span>Discount</span><b>−{money(selected.discount)}</b></div>}
                  <footer><span>Total</span><strong>{money(selected.grand_total)}</strong></footer>
                  {selected.payment_status === 'PAID' && <div><span>Verified payment</span><b>{money(selected.paid_amount)} · {selected.payment_method}</b></div>}
                </div>
                {selected.proof_id && <div className="billing-proof">
                  <h3>Customer payment proof <small>Supporting evidence only — verify the actual transaction.</small></h3>
                  {proofUrl ? <a href={proofUrl} target="_blank" rel="noreferrer"><img src={proofUrl} alt="Customer uploaded payment proof"/></a> : <p>Loading proof…</p>}
                </div>}
                <div className="billing-actions">
                  {canVerify && <><button type="button" className="secondary danger" disabled={busy} onClick={rejectPayment}>Reject payment</button><button type="button" className="primary" disabled={busy} onClick={verifyPayment}>{busy ? 'Please wait…' : 'Verify payment'}</button></>}
                  {selected.payment_request_status === 'VERIFIED' && selected.payment_status === 'PAID' && <button type="button" className="primary" disabled={busy} onClick={() => runAction('sessions', `${selected.session_id}/close`)}>{busy ? 'Closing…' : 'Close table session'}</button>}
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
              <div><b>Session #{session.session_id}</b><small>{new Date(session.started_at).toLocaleString()} · {session.orders?.length || 0} orders · {session.session_status}</small></div>
              <span>{session.payment_status === 'PAID' ? `Paid · ${session.payment_method}` : 'Unpaid'}</span>
              <strong>{money(session.grand_total)}</strong>
              {session.orders?.length > 0 && <details className="billing-history-orders">
                <summary>View {session.orders.length} orders</summary>
                {session.orders.map(order => <div className="billing-history-order" key={order.id}>
                  <b>#{order.order_number} · {order.status} · {money(order.total)}</b>
                  <small>{order.items.map(item => `${item.quantity} × ${item.item_name}`).join(' · ')}</small>
                </div>)}
              </details>}
            </article>
          )) : <p className="billing-empty">{historyTableId ? 'No history for this table yet.' : 'Select a table to view its session history.'}</p>}
        </section>
      )}
    </main>
  );
}
