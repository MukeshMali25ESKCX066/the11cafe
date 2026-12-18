import React, { useEffect, useState } from 'react';
import './payment-settings.css';

const defaults = {
  upi_id: '',
  payee_name: 'The Elevene 11 Cafe',
  upi_enabled: false,
  qr_enabled: true,
  app_enabled: true,
  cash_enabled: true,
  dynamic_amount: true
};

const options = [
  ['upi_enabled', 'Enable UPI payments', 'Customers can choose UPI at final checkout.'],
  ['qr_enabled', 'Show UPI QR code', 'Customers can scan the bill-specific QR code.'],
  ['app_enabled', 'Open a UPI app', 'Offer an upi://pay link for supported phones.'],
  ['dynamic_amount', 'Prefill the bill amount', 'Include the exact bill total in the QR and app link.'],
  ['cash_enabled', 'Accept cash payments', 'Keep cash available as a customer payment option.']
];

export default function PaymentSettings({ api }) {
  const [settings, setSettings] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    api('/admin/payments/upi-config')
      .then(value => {
        if (active) setSettings({ ...defaults, ...value });
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [api]);

  function updateField(event) {
    const { name, value, checked, type } = event.target;
    setSettings(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  async function saveSettings(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await api('/admin/payments/upi-config', {
        method: 'PUT',
        body: JSON.stringify(settings)
      });
      setSettings({ ...defaults, ...saved });
      setMessage('Payment settings saved for this cafe.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="payment-settings-page">
      <div className="admin-page-heading">
        <div>
          <h1>Payment Settings</h1>
          <p>Configure this cafe's UPI account and customer payment options.</p>
        </div>
      </div>

      {error && <p className="error admin-page-message" role="alert">{error}</p>}
      {message && <p className="notice admin-page-message" role="status">{message}</p>}

      <form className="payment-settings-card" onSubmit={saveSettings}>
        <header>
          <span aria-hidden="true">₹</span>
          <div>
            <h2>UPI payment configuration</h2>
            <p>Payments go directly to the cafe owner's UPI account; there is no payment gateway.</p>
          </div>
        </header>

        {loading ? <p className="payment-settings-loading">Loading payment settings…</p> : (
          <>
            <div className="payment-settings-fields">
              <label>
                Cafe UPI ID
                <input
                  autoComplete="off"
                  name="upi_id"
                  placeholder="cafe@okaxis"
                  value={settings.upi_id}
                  onChange={updateField}
                  maxLength={191}
                  spellCheck="false"
                />
              </label>
              <label>
                Payee name
                <input
                  name="payee_name"
                  placeholder="The Elevene 11 Cafe"
                  value={settings.payee_name}
                  onChange={updateField}
                  maxLength={70}
                  required
                />
              </label>
            </div>

            <div className="payment-settings-options">
              {options.map(([key, title, description]) => (
                <label className="payment-setting-option" key={key}>
                  <input
                    type="checkbox"
                    name={key}
                    checked={Boolean(settings[key])}
                    onChange={updateField}
                  />
                  <span><b>{title}</b><small>{description}</small></span>
                </label>
              ))}
            </div>

            <p className="payment-settings-security">
              QR scans, app launches, screenshots and submitted transaction references do not mark a bill paid.
              Staff must verify the actual bank or UPI credit before confirming payment.
            </p>
            <button type="submit" className="primary payment-settings-save" disabled={saving}>
              {saving ? 'Saving…' : 'Save payment settings'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
