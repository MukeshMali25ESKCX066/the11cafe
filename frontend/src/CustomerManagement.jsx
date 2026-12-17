import React, { useEffect, useRef, useState } from 'react';
import './customer-management.css';

const emptyCustomer = { customer_name: '', mobile: '', address: '', notes: '' };
const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = value => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function CustomerManagement({ api }) {
  const [customers, setCustomers] = useState([]);
  const [summary, setSummary] = useState({});
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [entries, setEntries] = useState([]);
  const [bills, setBills] = useState([]);
  const [view, setView] = useState('customers');
  const [customerForm, setCustomerForm] = useState(emptyCustomer);
  const [customerDialog, setCustomerDialog] = useState('');
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [paymentForm, setPaymentForm] = useState({ amount: '', method: 'CASH', reference: '', confirmed: false });
  const [dueReport, setDueReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const paymentRequestKey = useRef(null);

  async function loadCustomers(nextFilter = filter, nextSearch = search) {
    try {
      const result = await api(`/customers?filter=${encodeURIComponent(nextFilter)}&search=${encodeURIComponent(nextSearch)}`);
      setCustomers(result.customers);
      setSummary(result.summary);
      setSelectedId(current => result.customers.some(row => row.id === current) ? current : result.customers[0]?.id ?? null);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadCustomer(id) {
    if (!id) {
      setCustomer(null);
      setEntries([]);
      setBills([]);
      return;
    }
    try {
      const [details, ledger, customerBills] = await Promise.all([
        api(`/customers/${id}`),
        api(`/customers/${id}/ledger`),
        api(`/customers/${id}/bills`)
      ]);
      setCustomer(details.customer);
      setEntries(ledger.entries);
      setBills(customerBills);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => loadCustomers(filter, search), 180);
    return () => clearTimeout(timer);
  }, [filter, search]);
  useEffect(() => { loadCustomer(selectedId); }, [selectedId]);

  const filteredCustomers = customers;

  async function saveCustomer(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let result;
      if (customer?.id && customerDialog === 'edit') {
        result = await api(`/customers/${customer.id}`, { method: 'PATCH', body: JSON.stringify(customerForm) });
        setMessage('Customer details updated.');
      } else {
        result = await api('/customers', { method: 'POST', body: JSON.stringify(customerForm) });
        setMessage(result.existing ? 'This mobile already has an account; the existing customer is open.' : 'Customer account created.');
      }
      setCustomerDialog(false);
      setSearch('');
      setFilter('ALL');
      await loadCustomers('ALL', '');
      setSelectedId(result.customer.id);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitPayment(event) {
    event.preventDefault();
    if (!customer) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api(`/customers/${customer.id}/receive-payment`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(paymentForm.amount),
          method: paymentForm.method,
          reference: paymentForm.reference.trim(),
          confirmed: paymentForm.confirmed,
          idempotency_key: paymentRequestKey.current
        })
      });
      setPaymentDialog(false);
      paymentRequestKey.current = null;
      setPaymentForm({ amount: '', method: 'CASH', reference: '', confirmed: false });
      setMessage(`Payment recorded. Remaining Khata balance: ${money(result.balance)}.`);
      await Promise.all([loadCustomers(), loadCustomer(customer.id)]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function showDueReport() {
    setView('due');
    setError('');
    try {
      setDueReport(await api('/customers/reports/due'));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function newCustomer() {
    setCustomerForm(emptyCustomer);
    setCustomerDialog('create');
  }

  function editCustomer() {
    setCustomerForm({
      customer_name: customer.customer_name,
      mobile: customer.mobile,
      address: customer.address || '',
      notes: customer.notes || ''
    });
    setCustomerDialog('edit');
  }

  function openPayment() {
    paymentRequestKey.current = crypto.randomUUID();
    setPaymentForm({ amount: Number(customer?.outstanding || 0).toFixed(2), method: 'CASH', reference: '', confirmed: false });
    setPaymentDialog(true);
  }

  const filters = [
    ['ALL', 'All customers', summary.total_customers],
    ['DUE', 'Due customers', summary.customers_with_due],
    ['ZERO', 'Zero balance', null],
    ['RECENT', 'Recently added', null],
    ['HIGHEST', 'Highest outstanding', null]
  ];

  return (
    <main className="customer-management-page">
      <header className="customer-management-heading">
        <div><small>CUSTOMER ACCOUNTS · KHATA LEDGER</small><h1>Customer Management</h1><p>Customer details, outstanding balances, bill history and received payments.</p></div>
        <button type="button" className="primary" onClick={newCustomer}>＋ Add customer</button>
      </header>
      <section className="khata-summary">
        <article><span>♙</span><div><small>Total customers</small><b>{summary.total_customers ?? '—'}</b></div></article>
        <article><span>◷</span><div><small>Customers with due</small><b>{summary.customers_with_due ?? '—'}</b></div></article>
        <article><span>₹</span><div><small>Total outstanding</small><b>{money(summary.total_outstanding)}</b></div></article>
        <article><span>✓</span><div><small>Payments received</small><b>{money(summary.payments_received)}</b></div></article>
      </section>
      {error && <p className="error khata-message" role="alert">{error}</p>}
      {message && <p className="notice khata-message" role="status">{message}</p>}
      <nav className="khata-tabs" aria-label="Customer khata views">
        <button type="button" className={view === 'customers' ? 'active' : ''} onClick={() => setView('customers')}>Customers</button>
        <button type="button" className={view === 'due' ? 'active' : ''} onClick={showDueReport}>Due report</button>
        <button type="button" className={view === 'transactions' ? 'active' : ''} onClick={() => setView('transactions')}>Transaction history</button>
      </nav>

      {view === 'due' ? (
        <section className="khata-report-panel">
          <header><div><h2>Due report</h2><p>{dueReport ? `${dueReport.summary.customers_with_due} customers · ${money(dueReport.summary.total_outstanding)} outstanding` : 'Loading outstanding customer accounts…'}</p></div><button type="button" onClick={showDueReport}>↻ Refresh</button></header>
          {dueReport?.customers.length ? <div className="khata-table-wrap"><table className="khata-table"><thead><tr><th>Customer</th><th>Mobile</th><th>Last bill</th><th className="numeric">Outstanding</th><th/></tr></thead><tbody>
            {dueReport.customers.map(row => <tr key={row.id}><td><b>{row.customer_name}</b></td><td>{row.mobile}</td><td>{dateTime(row.latest_bill_at)}</td><td className="numeric khata-amount-due">{money(row.outstanding)}</td><td><button type="button" onClick={() => { setSelectedId(row.id); setView('customers'); }}>Open ledger</button></td></tr>)}
          </tbody></table></div> : <p className="khata-empty">{dueReport ? 'No outstanding customer balances.' : 'Loading due report…'}</p>}
        </section>
      ) : view === 'transactions' ? (
        <section className="khata-report-panel">
          <header><div><h2>Transaction history</h2><p>Select a customer to review their complete immutable ledger.</p></div><button type="button" onClick={() => setView('customers')}>View customers</button></header>
          {customer && <LedgerTable entries={entries}/>}
          {!customer && <p className="khata-empty">Choose a customer from the Customers tab first.</p>}
        </section>
      ) : (
        <div className="khata-layout">
          <section className="khata-customer-list">
            <header><h2>All customers <span>{filteredCustomers.length}</span></h2>
              <label className="khata-search"><span>⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name or mobile"/></label>
              <div className="khata-filter-row">{filters.map(([key, label, count]) => <button type="button" key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}{count !== null && <b>{count ?? 0}</b>}</button>)}</div>
            </header>
            {loading ? <p className="khata-empty">Loading customer accounts…</p> : filteredCustomers.length ? <div className="khata-customer-rows">{filteredCustomers.map(row => (
              <button type="button" className={`khata-customer-row ${selectedId === row.id ? 'selected' : ''}`} key={row.id} onClick={() => setSelectedId(row.id)}>
                <span className="khata-avatar">{row.customer_name.slice(0, 1).toUpperCase()}</span><span className="khata-customer-copy"><b>{row.customer_name}</b><small>{row.mobile}</small></span><strong className={Number(row.outstanding) > 0 ? 'khata-amount-due' : ''}>{money(row.outstanding)}</strong>
              </button>
            ))}</div> : <p className="khata-empty">{search ? 'No customers match your search.' : 'No customers yet. Add a customer or assign a requested bill to Khata.'}</p>}
          </section>
          <section className="khata-customer-detail">
            {!customer ? <p className="khata-empty">Select a customer to view their account and ledger.</p> : <>
              <header className="khata-customer-profile">
                <span className="khata-avatar large">{customer.customer_name.slice(0, 1).toUpperCase()}</span>
                <div><h2>{customer.customer_name}</h2><p>{customer.mobile} · Customer ID CUST-{String(customer.id).padStart(6, '0')}</p></div>
                <button type="button" className="khata-edit-button" onClick={editCustomer}>Edit details</button>
              </header>
              <div className="khata-balance-card"><small>Current outstanding balance</small><strong>{money(customer.outstanding)}</strong><span>{Number(customer.outstanding) > 0 ? 'Due' : 'No outstanding balance'}</span></div>
              <div className="khata-customer-stats"><article><small>Total bills added</small><b>{money(customer.total_bills)}</b></article><article><small>Payments received</small><b>{money(customer.payments_received)}</b></article><article><small>Due bills</small><b>{bills.filter(bill => ['DUE', 'PARTIAL'].includes(bill.payment_status)).length}</b></article></div>
              <div className="khata-detail-actions"><button type="button" className="primary" disabled={Number(customer.outstanding) <= 0} onClick={openPayment}>＋ Receive payment</button><button type="button" onClick={() => loadCustomer(customer.id)}>↻ Refresh ledger</button></div>
              <section className="khata-bills"><header><h3>Linked bills</h3><span>{bills.length}</span></header>
                {bills.length ? bills.map(bill => <article key={bill.id}><div><b>Bill #{bill.id} · {bill.table_name}</b><small>Session #{bill.session_id} · {dateTime(bill.created_at)} · {bill.slips.map(slip => `Slip ${String(slip.slip_no).padStart(2, '0')}`).join(', ') || 'No slips'}</small></div><span className={`khata-status ${bill.payment_status.toLowerCase()}`}>{bill.payment_status}</span><strong>{money(bill.amount_due)} due</strong></article>) : <p className="khata-empty">No bills are linked to this customer yet.</p>}
              </section>
              <section className="khata-ledger"><header><h3>Transaction history</h3><span>{entries.length} entries</span></header><LedgerTable entries={entries}/></section>
            </>}
          </section>
        </div>
      )}

      {customerDialog && <div className="khata-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setCustomerDialog(false); }}>
        <form className="khata-modal" role="dialog" aria-modal="true" aria-labelledby="khata-customer-title" onSubmit={saveCustomer}>
          <header><div><small>CUSTOMER ACCOUNT</small><h2 id="khata-customer-title">{customerDialog === 'edit' ? 'Edit customer' : 'Add customer'}</h2></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setCustomerDialog(false)}>×</button></header>
          <label>Customer name *<input autoFocus required maxLength={150} value={customerForm.customer_name} onChange={event => setCustomerForm({ ...customerForm, customer_name: event.target.value })}/></label>
          <label>Mobile number *<input required inputMode="tel" maxLength={20} value={customerForm.mobile} onChange={event => setCustomerForm({ ...customerForm, mobile: event.target.value })}/></label>
          <label>Address (optional)<input maxLength={500} value={customerForm.address} onChange={event => setCustomerForm({ ...customerForm, address: event.target.value })}/></label>
          <label>Notes (optional)<textarea rows="3" maxLength={1000} value={customerForm.notes} onChange={event => setCustomerForm({ ...customerForm, notes: event.target.value })}/></label>
          <footer><button type="button" className="secondary" disabled={busy} onClick={() => setCustomerDialog(false)}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</button></footer>
        </form>
      </div>}

      {paymentDialog && customer && <div className="khata-modal-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setPaymentDialog(false); }}>
        <form className="khata-modal" role="dialog" aria-modal="true" aria-labelledby="khata-payment-title" onSubmit={submitPayment}>
          <header><div><small>{customer.customer_name} · {customer.mobile}</small><h2 id="khata-payment-title">Receive payment</h2></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setPaymentDialog(false)}>×</button></header>
          <div className="khata-payment-balance"><span>Outstanding balance</span><strong>{money(customer.outstanding)}</strong></div>
          <label>Payment amount *<input required type="number" min="0.01" max={Number(customer.outstanding)} step="0.01" value={paymentForm.amount} onChange={event => setPaymentForm({ ...paymentForm, amount: event.target.value })}/></label>
          <label>Payment mode *<select value={paymentForm.method} onChange={event => setPaymentForm({ ...paymentForm, method: event.target.value })}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CARD">Card</option><option value="OTHER">Other</option></select></label>
          <label>Payment reference (optional)<input maxLength={255} value={paymentForm.reference} onChange={event => setPaymentForm({ ...paymentForm, reference: event.target.value })} placeholder="UPI transaction ID or receipt number"/></label>
          <div className="khata-payment-balance remaining"><span>Estimated remaining balance</span><strong>{money(Math.max(0, Number(customer.outstanding) - Number(paymentForm.amount || 0)))}</strong></div>
          <label className="khata-confirm-payment"><input type="checkbox" required checked={paymentForm.confirmed} onChange={event => setPaymentForm({ ...paymentForm, confirmed: event.target.checked })}/><span>I confirm cash was received or the payment is verified in the bank/merchant account. A screenshot alone is not verification.</span></label>
          <footer><button type="button" className="secondary" disabled={busy} onClick={() => setPaymentDialog(false)}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Recording…' : 'Confirm payment'}</button></footer>
        </form>
      </div>}
    </main>
  );
}

function LedgerTable({ entries }) {
  if (!entries.length) return <p className="khata-empty">No ledger transactions yet.</p>;
  return <div className="khata-table-wrap"><table className="khata-table"><thead><tr><th>Date</th><th>Details</th><th>Reference</th><th className="numeric">Debit</th><th className="numeric">Credit</th></tr></thead><tbody>
    {entries.map(entry => <tr key={entry.id}>
      <td>{dateTime(entry.created_at)}</td>
      <td><b>{entry.entry_type === 'BILL' ? 'Bill due' : entry.entry_type === 'PAYMENT' ? 'Payment received' : 'Adjustment'}</b><small>{entry.description}</small></td>
      <td>{entry.bill_id ? `Bill #${entry.bill_id} · ${entry.table_name || ''}` : entry.payment_method ? `${entry.payment_method}${entry.external_reference ? ` · ${entry.external_reference}` : ''}` : '—'}</td>
      <td className="numeric">{Number(entry.amount) > 0 ? money(entry.amount) : '—'}</td>
      <td className="numeric">{Number(entry.amount) < 0 ? money(-Number(entry.amount)) : '—'}</td>
    </tr>)}
  </tbody></table></div>;
}