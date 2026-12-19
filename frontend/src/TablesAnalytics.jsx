import {useEffect, useMemo, useState} from 'react';
import './tables-analytics.css';

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', {maximumFractionDigits: 2})}`;
const dateFromKey = value => new Date(`${value}T00:00:00.000Z`);
const keyFromDate = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
const addDays = (value, amount) => {
  const date = dateFromKey(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return keyFromDate(date);
};

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function rangeForPreset(preset, today) {
  if (preset === 'TODAY') return {from: today, to: today};
  if (preset === 'THIS_MONTH') return {from: `${today.slice(0, 7)}-01`, to: today};
  const days = Number(preset);
  return {from: addDays(today, -(days - 1)), to: today};
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short'
  }).format(dateFromKey(value));
}

function fillDailyRows(rows, range) {
  const active = new Map(rows.map(row => [row.date, row]));
  const start = dateFromKey(range.from);
  const end = dateFromKey(range.to);
  const numberOfDays = Math.floor((end - start) / 86400000) + 1;
  if (numberOfDays < 1 || numberOfDays > 31) return rows;
  return Array.from({length: numberOfDays}, (_, index) => {
    const date = addDays(range.from, index);
    return active.get(date) || {
      date,
      orders: 0,
      collected_revenue: 0,
      cash: 0,
      upi: 0
    };
  });
}

function groupByMonth(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    const current = grouped.get(month) || {month, revenue: 0, orders: 0};
    current.revenue += Number(row.collected_revenue || 0);
    current.orders += Number(row.orders || 0);
    grouped.set(month, current);
  }
  return [...grouped.values()].sort((left, right) => left.month.localeCompare(right.month));
}

function TablesAnalytics({api}) {
  const today = todayInIndia();
  const [preset, setPreset] = useState('7');
  const [range, setRange] = useState(() => rangeForPreset('7', today));
  const [customRange, setCustomRange] = useState(() => rangeForPreset('7', today));
  const [analytics, setAnalytics] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({from: range.from, to: range.to});
    setLoading(true);
    setAnalytics(null);
    setError('');

    api(`/admin/order-history/analytics?${query}`)
      .then(result => {
        if (active) setAnalytics(result);
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Could not load analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [api, range.from, range.to, requestVersion]);

  const dailyRows = useMemo(
    () => analytics ? fillDailyRows(analytics.daily || [], range) : [],
    [analytics, range]
  );
  const chartRows = useMemo(() => {
    if (dailyRows.length <= 60) return dailyRows;
    const step = Math.ceil((dailyRows.length - 1) / 59);
    return dailyRows.filter((_, index) => index % step === 0 || index === dailyRows.length - 1);
  }, [dailyRows]);
  const monthlyRows = useMemo(() => groupByMonth(dailyRows), [dailyRows]);
  const summary = analytics?.summary || {};
  const cash = Number(summary.cash || 0);
  const upi = Number(summary.upi || 0);
  const paymentTotal = cash + upi;
  const cashPercent = paymentTotal ? cash / paymentTotal * 100 : 0;
  const bestSellers = (analytics?.products || []).slice(0, 5);
  const maxQuantity = Math.max(1, ...bestSellers.map(item => Number(item.quantity || 0)));
  const maxMonthlyRevenue = Math.max(1, ...monthlyRows.map(item => item.revenue));
  const chartWidth = Math.max(620, chartRows.length * 22);
  const chartHeight = 210;
  const maxDailyRevenue = Math.max(1, ...chartRows.map(item => Number(item.collected_revenue || 0)));
  const chartPoints = chartRows.map((row, index) => ({
    ...row,
    x: chartRows.length < 2 ? chartWidth / 2 : 32 + index * (chartWidth - 64) / (chartRows.length - 1),
    y: 18 + (chartHeight - 52) * (1 - Number(row.collected_revenue || 0) / maxDailyRevenue)
  }));
  const line = chartPoints.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const labelStep = Math.max(1, Math.ceil(chartPoints.length / 7));

  function choosePreset(value) {
    setPreset(value);
    if (value === 'CUSTOM') return;
    const nextRange = rangeForPreset(value, todayInIndia());
    setRange(nextRange);
    setCustomRange(nextRange);
  }

  function applyCustomRange(event) {
    event.preventDefault();
    if (!customRange.from || !customRange.to) {
      setError('Select both a start date and an end date.');
      return;
    }
    if (customRange.from > customRange.to) {
      setError('The start date must be on or before the end date.');
      return;
    }
    setPreset('CUSTOM');
    setRange(customRange);
  }

  return (
    <section className="tables-analytics" aria-labelledby="tables-analytics-title">
      <div className="tables-analytics-heading">
        <div>
          <p className="tables-analytics-eyebrow">BUSINESS PERFORMANCE</p>
          <h2 id="tables-analytics-title">Quick Analytics</h2>
          <p>Verified collections and sales from your cafe records.</p>
        </div>
        <span className="tables-analytics-range">{dateLabel(range.from)} – {dateLabel(range.to)}</span>
      </div>

      <div className="tables-analytics-filters" aria-label="Analytics date range">
        {[
          ['TODAY', 'Today'],
          ['7', '7 Days'],
          ['15', '15 Days'],
          ['30', '30 Days'],
          ['THIS_MONTH', 'This Month'],
          ['CUSTOM', 'Custom']
        ].map(([value, label]) => (
          <button
            type="button"
            className={preset === value ? 'active' : ''}
            key={value}
            onClick={() => choosePreset(value)}
            aria-pressed={preset === value}
          >
            {label}
          </button>
        ))}
      </div>

      {preset === 'CUSTOM' && (
        <form className="tables-analytics-custom-range" onSubmit={applyCustomRange}>
          <label>
            Start date
            <input
              type="date"
              value={customRange.from}
              max={customRange.to || undefined}
              onChange={event => setCustomRange(current => ({...current, from: event.target.value}))}
              required
            />
          </label>
          <label>
            End date
            <input
              type="date"
              value={customRange.to}
              min={customRange.from || undefined}
              onChange={event => setCustomRange(current => ({...current, to: event.target.value}))}
              required
            />
          </label>
          <button type="submit" className="primary">Apply range</button>
        </form>
      )}

      {error && (
        <div className="tables-analytics-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setRequestVersion(value => value + 1)}>Retry</button>
        </div>
      )}

      <div className="tables-analytics-stats">
        <article><span>Orders</span><strong>{loading || !analytics ? '—' : Number(summary.orders || 0).toLocaleString('en-IN')}</strong></article>
        <article><span>Collected Revenue</span><strong>{loading || !analytics ? '—' : money(summary.collected_revenue)}</strong></article>
        <article><span>Cash Collection</span><strong>{loading || !analytics ? '—' : money(cash)}</strong></article>
        <article><span>UPI Collection</span><strong>{loading || !analytics ? '—' : money(upi)}</strong></article>
      </div>

      <div className="tables-analytics-grid">
        <section className="tables-analytics-panel tables-revenue-panel">
          <div className="tables-analytics-panel-heading">
            <div><h3>Revenue Trend</h3><p>Verified collections by day</p></div>
            <span>{dailyRows.length} days</span>
          </div>
          {loading ? <p className="tables-analytics-empty">Loading revenue data…</p> : error ?
            <p className="tables-analytics-empty">Revenue data is unavailable.</p> :
            dailyRows.length ? (
              <div className="tables-revenue-chart">
                <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label="Verified revenue trend">
                  {[0, 1, 2, 3].map(index => {
                    const y = 18 + index * (chartHeight - 52) / 3;
                    return <line key={index} x1="24" x2={chartWidth - 24} y1={y} y2={y} className="tables-chart-grid"/>;
                  })}
                  <path d={line} className="tables-revenue-line"/>
                  {chartPoints.map((point, index) => (
                    <g key={point.date}>
                      <circle cx={point.x} cy={point.y} r="4" className="tables-revenue-point">
                        <title>{dateLabel(point.date)}: {money(point.collected_revenue)}</title>
                      </circle>
                      {(index % labelStep === 0 || index === chartPoints.length - 1) && (
                        <text x={point.x} y={chartHeight - 8} textAnchor="middle">{dateLabel(point.date)}</text>
                      )}
                    </g>
                  ))}
                </svg>
              </div>
            ) : <p className="tables-analytics-empty">No records in this date range.</p>}
        </section>

        <section className="tables-analytics-panel tables-payment-panel">
          <div className="tables-analytics-panel-heading">
            <div><h3>Cash vs UPI</h3><p>Verified collections only</p></div>
          </div>
          {loading ? <p className="tables-analytics-empty">Loading payment data…</p> : error ?
            <p className="tables-analytics-empty">Payment data is unavailable.</p> : (
            <div className="tables-payment-content">
              <div
                className="tables-payment-donut"
                style={{background: paymentTotal
                  ? `conic-gradient(var(--primary) 0 ${cashPercent}%, var(--accent) ${cashPercent}% 100%)`
                  : undefined}}
                role="img"
                aria-label={`Cash ${money(cash)}, UPI ${money(upi)}`}
              >
                <div><small>Total</small><strong>{money(paymentTotal)}</strong></div>
              </div>
              <div className="tables-payment-legend">
                <p><i className="cash-key"/><span>Cash</span><strong>{money(cash)}</strong></p>
                <p><i className="upi-key"/><span>UPI</span><strong>{money(upi)}</strong></p>
              </div>
            </div>
          )}
        </section>

        <section className="tables-analytics-panel tables-products-panel">
          <div className="tables-analytics-panel-heading">
            <div><h3>Best-Selling Items</h3><p>Historical order-item quantities</p></div>
          </div>
          {loading ? <p className="tables-analytics-empty">Loading item data…</p> : error ?
            <p className="tables-analytics-empty">Item data is unavailable.</p> : bestSellers.length ? (
            <div className="tables-product-list">
              {bestSellers.map(item => (
                <div className="tables-product-row" key={item.name}>
                  <span title={item.name}>{item.name}</span>
                  <i><b style={{width: `${Math.max(3, Number(item.quantity) / maxQuantity * 100)}%`}}/></i>
                  <strong>{Number(item.quantity).toLocaleString('en-IN')}</strong>
                </div>
              ))}
            </div>
          ) : <p className="tables-analytics-empty">No sold items in this date range.</p>}
        </section>

        <section className="tables-analytics-panel tables-monthly-panel">
          <div className="tables-analytics-panel-heading">
            <div><h3>Monthly Overview</h3><p>Collected revenue and order volume</p></div>
          </div>
          {loading ? <p className="tables-analytics-empty">Loading monthly data…</p> : error ?
            <p className="tables-analytics-empty">Monthly data is unavailable.</p> : monthlyRows.length ? (
            <div className="tables-monthly-bars">
              {monthlyRows.map(item => {
                const monthDate = dateFromKey(`${item.month}-01`);
                const label = new Intl.DateTimeFormat('en-IN', {month: 'short', year: '2-digit', timeZone: 'UTC'}).format(monthDate);
                return (
                  <div className="tables-monthly-bar" key={item.month} title={`${label}: ${money(item.revenue)}, ${item.orders} orders`}>
                    <div><i style={{height: `${Math.max(3, item.revenue / maxMonthlyRevenue * 100)}%`}}/></div>
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          ) : <p className="tables-analytics-empty">No monthly records in this date range.</p>}
        </section>
      </div>
      {error && <p className="tables-analytics-footnote">Analytics could not be refreshed; displayed values are unavailable.</p>}
    </section>
  );
}

export default TablesAnalytics;
