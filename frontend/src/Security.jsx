import React, { useEffect, useState } from 'react';
import './security.css';

const failureReasonLabel={
  INVALID_PASSWORD:'Incorrect password',
  PASSWORD_LOCKED:'Account temporarily locked',
  INVALID_TWO_FACTOR_CODE:'Invalid or reused authenticator code',
  INVALID_RECOVERY_CODE:'Invalid or already-used recovery code',
  TWO_FACTOR_LOCKED:'Second-factor temporarily locked'
};

export default function Security({ api, auth }) {
  const [status, setStatus] = useState(null);
  const [activity, setActivity] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loadingSecurityData, setLoadingSecurityData] = useState(true);
  const [setup, setSetup] = useState(null);
  const [setupCode, setSetupCode] = useState('');
  const [sessionToRevoke, setSessionToRevoke] = useState(null);
  const [sessionCode, setSessionCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [action, setAction] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [savingGoogleReviewUrl, setSavingGoogleReviewUrl] = useState(false);

  async function loadStatus() {
    try {
      setStatus(await api('/auth/2fa/status'));
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function loadSecurityData() {
    setLoadingSecurityData(true);
    try {
      const [nextActivity, nextSessions] = await Promise.all([
        api('/auth/security/activity'),
        api('/auth/security/sessions')
      ]);
      setActivity(nextActivity);
      setSessions(nextSessions);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingSecurityData(false);
    }
  }

  function refreshSession(result) {
    localStorage.setItem('token', result.token);
    localStorage.setItem('user', JSON.stringify(result.user));
    auth.setUser(result.user);
  }

  useEffect(() => {
    loadStatus();
    loadSecurityData();
    api('/settings/google-review')
      .then(result => setGoogleReviewUrl(result.url || ''))
      .catch(requestError => setError(requestError.message));
  }, []);

  async function saveGoogleReviewUrl(event) {
    event.preventDefault();
    setSavingGoogleReviewUrl(true);
    setError('');
    setMessage('');
    try {
      const result = await api('/settings/google-review', {
        method: 'PUT',
        body: JSON.stringify({ url: googleReviewUrl.trim() })
      });
      setGoogleReviewUrl(result.url || '');
      setMessage(result.url
        ? 'Google review link saved. It will open after staff verifies payment.'
        : 'Google review link removed.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingGoogleReviewUrl(false);
    }
  }

  function requestSessionLogout(session) {
    setError('');
    setMessage('');
    if (status?.enabled) {
      setSessionToRevoke(session);
      setSessionCode('');
      return;
    }
    revokeSession(session.session_id);
  }

  async function revokeSession(sessionId, authenticatorCode = '') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api(`/auth/security/sessions/${encodeURIComponent(sessionId)}/revoke`, {
        method: 'POST',
        ...(authenticatorCode ? { body: JSON.stringify({ code: authenticatorCode }) } : {})
      });
      setSessionToRevoke(null);
      if (result.is_current) {
        auth.logout();
        return;
      }
      setMessage('Session signed out.');
      await loadSecurityData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmSessionLogout(event) {
    event.preventDefault();
    if (sessionToRevoke) await revokeSession(sessionToRevoke.session_id, sessionCode);
  }

  async function revokeOtherSessions() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api('/auth/security/sessions/revoke-others', { method: 'POST' });
      setMessage(`${result.revoked} other session${result.revoked === 1 ? '' : 's'} signed out.`);
      await loadSecurityData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function startSetup() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setSetup(await api('/auth/2fa/setup', { method: 'POST' }));
      setSetupCode('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function enableAuthenticator(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: setupCode })
      });
      refreshSession(result);
      setRecoveryCodes(result.recovery_codes);
      setSetup(null);
      setSetupCode('');
      setMessage('Authenticator enabled. Save your recovery codes now.');
      await loadStatus();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function openAction(nextAction) {
    setAction(nextAction);
    setPassword('');
    setCode('');
    setUseRecovery(false);
    setError('');
    setMessage('');
  }

  async function submitSensitiveAction(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const verification = useRecovery ? { recovery_code: code } : { code };
    try {
      if (action === 'disable') {
        const result = await api('/auth/2fa/disable', {
          method: 'POST',
          body: JSON.stringify({ password, ...verification })
        });
        refreshSession(result);
        setMessage('Authenticator disabled.');
      } else {
        const result = await api('/auth/2fa/regenerate', {
          method: 'POST',
          body: JSON.stringify({ password, ...verification })
        });
        refreshSession(result);
        setRecoveryCodes(result.recovery_codes);
        setMessage('Recovery codes replaced. Save the new codes now.');
      }
      setAction('');
      await loadStatus();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyRecoveryCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setMessage('Recovery codes copied.');
    } catch (copyError) {
      setError(`Could not copy recovery codes: ${copyError.message}`);
    }
  }

  const verificationPayload = useRecovery ? 'recovery code' : '6-digit code';

  return (
    <main className="security-page">
      <div className="admin-page-heading">
        <div>
          <h1>Security</h1>
          <p>Protect your staff account with an authenticator app.</p>
        </div>
        <span className={`security-status ${status?.enabled ? 'enabled' : ''}`}>
          <i /> {status?.enabled ? '2FA enabled' : '2FA optional'}
        </span>
      </div>

      {error && <p className="error admin-page-message" role="alert">{error}</p>}
      {message && <p className="notice admin-page-message" role="status">{message}</p>}

      <section className="security-card">
        <div className="security-card-icon" aria-hidden="true">⌑</div>
        <div className="security-card-copy">
          <h2>Authenticator app</h2>
          <p>
            Use Google Authenticator, Microsoft Authenticator, Authy, or another
            time-based authenticator. Login will ask for a fresh code after your password.
          </p>
          {status?.enabled && (
            <small>
              Enabled {status.confirmed_at ? `on ${new Date(status.confirmed_at).toLocaleDateString()}` : ''}
              {' · '}{status.recovery_codes_remaining} recovery codes remaining
            </small>
          )}
        </div>
        <button
          type="button"
          className={`security-toggle ${status?.enabled ? 'active' : ''}`}
          role="switch"
          aria-label="Authenticator app two-factor authentication"
          aria-checked={Boolean(status?.enabled)}
          disabled={busy || !status}
          onClick={() => status?.enabled ? openAction('disable') : startSetup()}
        >
          <span />
        </button>
      </section>

      <section className="security-panel">
        <div className="security-panel-heading">
          <div>
            <h2>Google review link</h2>
            <p>Customers who placed an order will be sent here after staff verifies their payment.</p>
          </div>
        </div>
        <form className="security-review-form" onSubmit={saveGoogleReviewUrl}>
          <label htmlFor="google-review-url">Google review URL</label>
          <input
            id="google-review-url"
            type="url"
            placeholder="https://g.page/r/your-cafe/review"
            value={googleReviewUrl}
            onChange={event => setGoogleReviewUrl(event.target.value)}
            aria-describedby="google-review-help"
          />
          <div className="security-review-actions">
            <button type="submit" className="primary" disabled={savingGoogleReviewUrl}>
              {savingGoogleReviewUrl ? 'Saving…' : 'Save Google review link'}
            </button>
            {googleReviewUrl && (
              <button type="button" className="secondary" disabled={savingGoogleReviewUrl} onClick={() => setGoogleReviewUrl('')}>
                Clear
              </button>
            )}
          </div>
          <small id="google-review-help">Use a Google Maps or Google review link. Saving an empty field removes the current link.</small>
        </form>
      </section>

      <section className="security-panel">
        <div className="security-panel-heading">
          <div>
            <h2>Active sessions</h2>
            <p>Devices currently signed in to your account.</p>
          </div>
          <button type="button" className="secondary" disabled={busy || sessions.length === 0} onClick={revokeOtherSessions}>
            Logout all other devices
          </button>
        </div>
        {loadingSecurityData ? <p className="security-empty">Loading sessions…</p> : sessions.length === 0 ? (
          <p className="security-empty">No active sessions found.</p>
        ) : (
          <div className="security-session-list">
            {sessions.map(session => (
              <article className="security-session" key={session.session_id}>
                <div className="security-session-icon" aria-hidden="true">▣</div>
                <div className="security-session-details">
                  <div className="security-session-title">
                    <strong>{session.device_name || 'Unknown device'}</strong>
                    {session.is_current && <span className="security-current-badge">This device</span>}
                  </div>
                  <p>{session.browser || 'Unknown browser'}{session.ip_address ? ` · ${session.ip_address}` : ''}</p>
                  <small>Last active {new Date(session.last_active_at).toLocaleString()}</small>
                </div>
                <button type="button" className="security-cancel" disabled={busy || !status} onClick={() => requestSessionLogout(session)}>
                  Logout
                </button>
              </article>
            ))}
          </div>
        )}
        {sessionToRevoke && status?.enabled && (
          <form className="security-session-verify" onSubmit={confirmSessionLogout}>
            <div>
              <h3>Verify before logout</h3>
              <p>
                Enter a fresh authenticator code to sign out {sessionToRevoke.is_current ? 'this device' : sessionToRevoke.device_name || 'this device'}.
                {sessionToRevoke.is_current ? ' You will return to the login screen.' : ''}
              </p>
            </div>
            <label>
              6-digit authenticator code
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength="6"
                pattern="[0-9]{6}"
                required
                value={sessionCode}
                onChange={event => setSessionCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
            <div className="security-actions">
              <button type="button" className="security-cancel" disabled={busy} onClick={() => setSessionToRevoke(null)}>Cancel</button>
              <button type="submit" className="primary" disabled={busy || sessionCode.length !== 6}>
                {busy ? 'Verifying…' : 'Verify and logout'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="security-panel">
        <div className="security-panel-heading">
          <div>
            <h2>Login activity</h2>
            <p>Recent successful and unsuccessful sign-in attempts.</p>
          </div>
        </div>
        {loadingSecurityData ? <p className="security-empty">Loading activity…</p> : activity.length === 0 ? (
          <p className="security-empty">No login activity available.</p>
        ) : (
          <div className="security-table-wrap">
            <table className="security-activity-table">
              <thead><tr><th>Device</th><th>Method</th><th>Status</th><th>Failure reason</th><th>IP address</th><th>Date</th></tr></thead>
              <tbody>
                {activity.map(entry => (
                  <tr key={entry.id}>
                    <td><strong>{entry.device_name || 'Unknown device'}</strong><small>{entry.browser || 'Unknown browser'}</small></td>
                    <td>{entry.auth_method === 'TWO_FACTOR' ? 'Authenticator' : 'Password'}</td>
                    <td><span className={`security-activity-status ${entry.status.toLowerCase()}`}>{entry.status.toLowerCase()}</span></td>
                    <td>{failureReasonLabel[entry.failure_reason]||'—'}</td>
                    <td>{entry.ip_address || 'Unavailable'}</td>
                    <td>{new Date(entry.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="security-privacy-note">Location is not inferred; this page shows the IP address reported by your connection.</p>
      </section>

      {setup && (
        <section className="security-card security-setup">
          <div className="security-setup-copy">
            <span className="security-step">SETUP</span>
            <h2>Scan and verify</h2>
            <p>Scan this QR code in your authenticator app, then enter its current 6-digit code.</p>
            <img className="security-qr" src={setup.qr} alt="Authenticator setup QR code" />
            <label className="security-manual-key">
              Can't scan? Enter this key manually
              <code>{setup.manual_entry_key}</code>
            </label>
          </div>
          <form className="security-action-form" onSubmit={enableAuthenticator}>
            <label>
              6-digit authenticator code
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength="6"
                pattern="[0-9]{6}"
                required
                value={setupCode}
                onChange={event => setSetupCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
            <button className="primary" disabled={busy || setupCode.length !== 6}>
              {busy ? 'Verifying…' : 'Verify and enable'}
            </button>
            <button type="button" className="security-cancel" onClick={() => setSetup(null)}>Cancel setup</button>
          </form>
        </section>
      )}

      {status?.enabled && (
        <section className="security-card security-recovery">
          <div>
            <h2>Recovery codes</h2>
            <p>Each code works once if you cannot access your authenticator app.</p>
          </div>
          <button type="button" className="secondary" onClick={() => openAction('regenerate')}>
            Regenerate codes
          </button>
        </section>
      )}

      {recoveryCodes.length > 0 && (
        <section className="security-card recovery-codes-card" aria-live="polite">
          <div>
            <h2>Save your recovery codes</h2>
            <p>These are shown only once. Store them somewhere private and secure.</p>
          </div>
          <div className="recovery-code-list">
            {recoveryCodes.map(recoveryCode => <code key={recoveryCode}>{recoveryCode}</code>)}
          </div>
          <div className="security-actions">
            <button type="button" className="secondary" onClick={copyRecoveryCodes}>Copy codes</button>
            <button type="button" className="primary" onClick={() => setRecoveryCodes([])}>I've saved these</button>
          </div>
        </section>
      )}

      {action && (
        <form className="security-card security-action-form security-sensitive-action" onSubmit={submitSensitiveAction}>
          <div>
            <h2>{action === 'disable' ? 'Disable authenticator' : 'Regenerate recovery codes'}</h2>
            <p>Confirm your password and {verificationPayload} to continue.</p>
          </div>
          <label>
            Current password
            <input autoComplete="current-password" required type="password" value={password} onChange={event => setPassword(event.target.value)} />
          </label>
          <label>
            {useRecovery ? 'Recovery code' : '6-digit authenticator code'}
            <input
              autoComplete={useRecovery ? 'off' : 'one-time-code'}
              inputMode={useRecovery ? 'text' : 'numeric'}
              required
              value={code}
              onChange={event => setCode(useRecovery ? event.target.value.toUpperCase() : event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>
          <button type="button" className="security-cancel" onClick={() => setUseRecovery(value => !value)}>
            {useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
          </button>
          <div className="security-actions">
            <button type="button" className="security-cancel" onClick={() => setAction('')}>Cancel</button>
            <button className="primary" disabled={busy || !password || !code}>
              {busy ? 'Please wait…' : action === 'disable' ? 'Confirm and disable' : 'Regenerate codes'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
