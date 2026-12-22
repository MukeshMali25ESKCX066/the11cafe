import React from 'react';
import './bill-invoice.css';

const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export function billAmount(value, unit = 'RUPEES') {
  const amount = number(value);
  return unit === 'PAISE' ? amount / 100 : amount;
}

const formatMoney = (value, currency = 'INR') => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
}).format(number(value));

const dateTime = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
};

export default function BillInvoice({ invoice = {}, unit = 'RUPEES', className = '' }) {
  const config = invoice.config || invoice.billing_config || {};
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const taxes = Array.isArray(invoice.tax_components) ? invoice.tax_components : [];
  const payment = invoice.payment_summary || {};
  const currency = invoice.currency || config.currency || 'INR';
  const amount = value => billAmount(value, unit);
  const customer = invoice.customer || {};
  const table = invoice.table || {};
  const session = invoice.session || {};
  const status = payment.payment_status || invoice.payment_status || 'PENDING';
  const paymentMethod = payment.payment_method || invoice.payment_method || '—';

  return <article className={`bill-invoice ${className}`} aria-label="Tax invoice">
    <header className="bill-invoice-brand">
      {config.logo_url
        ? <img className="bill-invoice-logo" src={config.logo_url} alt={`${config.cafe_name || 'Cafe'} logo`} />
        : <span className="bill-invoice-mark" aria-hidden="true">11</span>}
      <div className="bill-invoice-brand-copy">
        <h2>{config.cafe_name || 'The Elevene 11 Cafe'}</h2>
        {(config.billing_address || config.gstin || config.phone || config.mobile) && <p>
          {[config.billing_address, config.gstin && `GSTIN: ${config.gstin}`, (config.phone || config.mobile) && `Phone: ${config.phone || config.mobile}`]
            .filter(Boolean).map((line, index) => <span key={index}>{line}</span>)}
        </p>}
      </div>
      <div className="bill-invoice-title"><b>TAX INVOICE</b><span>{status.replaceAll('_', ' ')}</span></div>
    </header>

    <div className="bill-invoice-meta">
      <div><small>Invoice</small><b>{invoice.invoice_number || '—'}</b></div>
      <div><small>Date &amp; time</small><b>{dateTime(invoice.created_at || invoice.issued_at || session.started_at)}</b></div>
      <div><small>Table</small><b>{table.name || table.table_name || invoice.table_name || '—'}</b></div>
      <div><small>Session</small><b>{session.id || invoice.session_id || '—'}</b></div>
      <div><small>Customer</small><b>{customer.name || invoice.customer_name || 'Walk-in Customer'}</b></div>
      {(customer.mobile || invoice.customer_mobile) && <div><small>Mobile</small><b>{customer.mobile || invoice.customer_mobile}</b></div>}
      {invoice.order_number && <div><small>Order</small><b>{invoice.order_number}</b></div>}
    </div>

    <div className="bill-invoice-table-wrap">
      <table className="bill-invoice-table">
        <thead><tr><th>Item</th><th className="bill-invoice-number">Qty</th><th className="bill-invoice-number">Rate</th><th className="bill-invoice-number">Amount</th></tr></thead>
        <tbody>{items.map((item, index) => {
          const quantity = number(item.quantity);
          const lineTotal = item.line_total != null
            ? amount(item.line_total)
            : amount(item.subtotal_paise ?? item.amount_paise ?? item.total_paise ?? item.total);
          const unitPrice = item.unit_price != null
            ? amount(item.unit_price)
            : item.unit_price_paise != null ? amount(item.unit_price_paise) : quantity ? lineTotal / quantity : 0;
          return <tr key={`${item.order_id || item.order_number || ''}-${item.id || index}`}>
            <td>{item.item_name || item.name || 'Item'}{item.order_number && <small className="bill-invoice-item-order">Order {item.order_number}</small>}</td>
            <td className="bill-invoice-number">{quantity}</td>
            <td className="bill-invoice-number">{formatMoney(unitPrice, currency)}</td>
            <td className="bill-invoice-number">{formatMoney(lineTotal, currency)}</td>
          </tr>;
        })}</tbody>
      </table>
      {!items.length && <p className="bill-invoice-empty">No item details are available for this bill.</p>}
    </div>

    <section className="bill-invoice-totals" aria-label="Bill totals">
      <div><span>Subtotal</span><b>{formatMoney(amount(invoice.subtotal ?? invoice.subtotal_paise), currency)}</b></div>
      {number(invoice.discount ?? invoice.discount_paise) !== 0 && <div><span>Discount</span><b>−{formatMoney(amount(invoice.discount ?? invoice.discount_paise), currency)}</b></div>}
      {(invoice.taxable_amount != null || invoice.taxable_paise != null) && <div><span>Taxable amount</span><b>{formatMoney(amount(invoice.taxable_amount ?? invoice.taxable_paise), currency)}</b></div>}
      {taxes.map((tax, index) => <div key={`${tax.name || tax.label || 'tax'}-${index}`}>
        <span>{tax.name || tax.label || 'Tax'}</span>
        <b>{formatMoney(amount(tax.amount ?? tax.amount_paise), currency)}</b>
      </div>)}
      {invoice.additional_charges != null || invoice.additional_charges_paise != null
        ? <div><span>Other charges</span><b>{formatMoney(amount(invoice.additional_charges ?? invoice.additional_charges_paise), currency)}</b></div> : null}
      {number(invoice.rounding ?? invoice.rounding_paise) !== 0 && <div><span>Rounding</span><b>{formatMoney(amount(invoice.rounding ?? invoice.rounding_paise), currency)}</b></div>}
      <div className="bill-invoice-grand"><span>Grand total</span><b>{formatMoney(amount(invoice.grand_total ?? invoice.grand_total_paise), currency)}</b></div>
    </section>

    <section className="bill-invoice-payment" aria-label="Payment summary">
      <h3>Payment summary</h3>
      <div><span>Method</span><b>{String(paymentMethod).replaceAll('_', ' ')}</b></div>
      <div><span>Status</span><b>{status.replaceAll('_', ' ')}</b></div>
      <div><span>Cash received</span><b>{formatMoney(amount(payment.cash_received ?? payment.cash_received_paise ?? invoice.paid_amount), currency)}</b></div>
      <div><span>UPI verified</span><b>{formatMoney(amount(payment.upi_verified ?? payment.upi_verified_paise), currency)}</b></div>
      <div><span>Khata credit</span><b>{formatMoney(amount(payment.khata_credit ?? payment.khata_credit_paise), currency)}</b></div>
      <div><span>Outstanding</span><b>{formatMoney(amount(payment.outstanding_balance ?? payment.outstanding ?? payment.outstanding_paise ?? invoice.amount_due), currency)}</b></div>
    </section>
    {config.invoice_notes && <p className="bill-invoice-notes">{config.invoice_notes}</p>}
    <footer className="bill-invoice-footer">{config.bill_footer || 'Thank you for visiting!'}</footer>
  </article>;
}
