import React, {useEffect, useMemo, useState} from 'react';
import './order-analytics.css';

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const money = value => `₹${Number(value || 0).toLocaleString('en-IN', {maximumFractionDigits: 2})}`;
const number = value => Number(value || 0).toLocaleString('en-IN');
const dayKey = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
const dateFromKey = value => new Date(`${value}T00:00:00.000Z`);
const addDays = (value, amount) => {
  const date = dateFromKey(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return dayKey(date);
};
const todayInIndia = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};
const monthKey = value => value.slice(0, 7);
const firstOfMonth = value => `${monthKey(value)}-01`;
const lastOfMonth = value => {
  const date = dateFromKey(firstOfMonth(value));
  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(0);
  return dayKey(date);
};
const monthMove = (value, amount) => {
  const date = dateFromKey(`${value.slice(0, 7)}-01`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return dayKey(date).slice(0, 7);
};
const dateLabel = value => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
}).format(dateFromKey(value));
const dateTimeLabel = value => value ? new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
}).format(new Date(value)) : '—';

const presets = [
  ['TODAY', 'Today'], ['LAST_7', '7 Days'], ['LAST_15', '15 Days'],
  ['LAST_30', '30 Days'], ['THIS_MONTH', 'This Month'], ['CUSTOM', 'Custom']
];

function rangeForPreset(preset, today) {
  if (preset === 'TODAY') return {from: today, to: today};
  if (preset === 'LAST_7') return {from: addDays(today, -6), to: today};
  if (preset === 'LAST_15') return {from: addDays(today, -14), to: today};
  if (preset === 'LAST_30') return {from: addDays(today, -29), to: today};
  if (preset === 'THIS_MONTH') return {from: firstOfMonth(today), to: today};
  return null;
}

function queryString(range, extra = {}) {
  const params = new URLSearchParams();
  if (range.from && range.to) {
    params.set('from', range.from);
    params.set('to', range.to);
  }
  Object.entries(extra).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) params.set(key, String(value));
  });
  return params.toString();
}

function downloadReportCsv(filename, headers, rows) {
  const cell = value => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const contents = `\uFEFF${[headers, ...rows].map(row => row.map(cell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([contents], {type: 'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function groupByMonth(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const key = monthKey(row.date);
    const current = grouped.get(key) || {
      date: key, label: new Intl.DateTimeFormat('en-IN', {month: 'short', year: '2-digit', timeZone: 'UTC'}).format(dateFromKey(`${key}-01`)),
      orders: 0, gross_sales: 0, cash: 0, upi: 0, other_collected: 0, collected_revenue: 0,
      pending_payments: 0, pending_amount: 0, rejected_payments: 0, cancelled: 0, items_sold: 0, unique_customers: 0
    };
    for (const field of ['orders', 'gross_sales', 'cash', 'upi', 'other_collected', 'collected_revenue', 'pending_payments', 'pending_amount', 'rejected_payments', 'cancelled', 'items_sold']) {
      current[field] += Number(row[field] || 0);
    }
    grouped.set(key, current);
  }
  return [...grouped.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function fillDailyRows(rows, range) {
  const active = new Map(rows.map(row => [row.date, row]));
  const from = range.from || rows[0]?.date;
  const to = range.to || rows[rows.length - 1]?.date;
  if (!from || !to) return [];
  const result = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    result.push(active.get(date) || {
      date, orders: 0, gross_sales: 0, cash: 0, upi: 0, other_collected: 0, collected_revenue: 0,
      pending_payments: 0, pending_amount: 0, rejected_payments: 0, cancelled: 0,
      items_sold: 0, unique_customers: 0, average_order_value: 0
    });
  }
  return result;
}

function completeMonthRows(rows, range) {
  const active = new Map(groupByMonth(rows).map(row => [row.date, row]));
  const from = range.from || rows[0]?.date;
  const to = range.to || rows[rows.length - 1]?.date;
  if (!from || !to) return [];
  const first = firstOfMonth(from);
  const last = firstOfMonth(to);
  const result = [];
  for (let date = first; date <= last; date = monthMove(date, 1)) {
    const key = date.slice(0, 7);
    result.push(active.get(key) || {
      date: key,
      label: new Intl.DateTimeFormat('en-IN', {month: 'short', year: '2-digit', timeZone: 'UTC'}).format(dateFromKey(date)),
      orders: 0, gross_sales: 0, cash: 0, upi: 0, other_collected: 0, collected_revenue: 0,
      pending_payments: 0, pending_amount: 0, rejected_payments: 0, cancelled: 0, items_sold: 0, unique_customers: 0
    });
  }
  return result;
}

function completeWeekRows(rows, range) {
  const active = new Map();
  for (const row of rows) {
    const date = dateFromKey(row.date);
    const weekday = date.getUTCDay();
    date.setUTCDate(date.getUTCDate() + (weekday === 0 ? -6 : 1 - weekday));
    const key = dayKey(date);
    const current = active.get(key) || {orders: 0, collected_revenue: 0, cash: 0, upi: 0};
    current.orders += Number(row.orders || 0);
    current.collected_revenue += Number(row.collected_revenue || 0);
    current.cash += Number(row.cash || 0);
    current.upi += Number(row.upi || 0);
    active.set(key, current);
  }
  const from = range.from || rows[0]?.date;
  const to = range.to || rows[rows.length - 1]?.date;
  if (!from || !to) return [];
  const monday = value => {
    const date = dateFromKey(value);
    const weekday = date.getUTCDay();
    date.setUTCDate(date.getUTCDate() + (weekday === 0 ? -6 : 1 - weekday));
    return dayKey(date);
  };
  const result = [];
  const last = monday(to);
  for (let date = monday(from); date <= last; date = addDays(date, 7)) {
    const current = active.get(date) || {orders: 0, collected_revenue: 0, cash: 0, upi: 0};
    result.push({
      from: date, to: addDays(date, 6), orders: current.orders,
      collected_revenue: current.collected_revenue, cash: current.cash, upi: current.upi
    });
  }
  return result;
}

function ChartPanel({title, subtitle, rows, valueKey, kind, color, onSelect, loading}) {
  const data = rows.slice(-(kind === 'line' ? 30 : 12));
  const width = 620;
  const height = 220;
  const left = 40;
  const right = 12;
  const top = 14;
  const bottom = 36;
  const max = Math.max(1, ...data.map(row => Number(row[valueKey] || 0)));
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const points = data.map((row, index) => {
    const x = data.length < 2 ? width / 2 : left + index * chartWidth / (data.length - 1);
    const y = top + chartHeight - (Number(row[valueKey] || 0) / max) * chartHeight;
    return {...row, x, y};
  });
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const barWidth = data.length ? Math.max(6, Math.min(34, chartWidth / data.length * 0.56)) : 18;
  return <section className="analytics-panel analytics-chart-panel">
    <div className="analytics-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><span className="analytics-chart-period">{data.length ? `${data.length} periods` : 'No activity'}</span></div>
    {loading ? <div className="analytics-empty-chart">Loading chart data…</div> :
      !data.length ? <div className="analytics-empty-chart">No records in this date range.</div> :
      <div className="analytics-chart-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        {[0, 1, 2, 3].map(index => {
          const y = top + chartHeight * index / 3;
          return <line key={index} x1={left} x2={width - right} y1={y} y2={y} className="analytics-chart-grid"/>;
        })}
        {kind === 'line' && <path d={path} className="analytics-line" style={{stroke: color}}/>}
        {points.map((point, index) => {
          const label = point.label || (point.date.length === 7
            ? new Intl.DateTimeFormat('en-IN', {month: 'short', timeZone: 'UTC'}).format(dateFromKey(`${point.date}-01`))
            : point.date.slice(8));
          if (kind === 'line') return <g key={point.date} className="analytics-clickable-chart-point" onClick={() => onSelect?.(point)} role="button" tabIndex="0" aria-label={`${label}: ${money(point[valueKey])}`}>
            <circle cx={point.x} cy={point.y} r="5" style={{stroke: color}}/><title>{label}: {money(point[valueKey])}</title>
            {index % Math.max(1, Math.ceil(data.length / 7)) === 0 && <text x={point.x} y={height - 10} textAnchor="middle">{label}</text>}
          </g>;
          const barHeight = Math.max(2, chartHeight - (point.y - top));
          return <g key={point.date} className="analytics-clickable-chart-point" onClick={() => onSelect?.(point)} role="button" tabIndex="0" aria-label={`${label}: ${number(point[valueKey])}`}>
            <rect x={point.x - barWidth / 2} y={point.y} width={barWidth} height={barHeight} rx="5" style={{fill: color}}/><title>{label}: {number(point[valueKey])}</title>
            {index % Math.max(1, Math.ceil(data.length / 7)) === 0 && <text x={point.x} y={height - 10} textAnchor="middle">{label}</text>}
          </g>;
        })}
      </svg></div>}
  </section>;
}

function DonutPanel({title, subtitle, rows, colors, loading}) {
  const total = rows.reduce((sum, row) => sum + Number(row.value || 0), 0);
  let stop = 0;
  const gradient = rows.map((row, index) => {
    const start = stop;
    stop += total ? Number(row.value || 0) / total * 100 : 0;
    return `${colors[index % colors.length]} ${start}% ${stop}%`;
  }).join(', ');
  return <section className="analytics-panel analytics-donut-panel">
    <div className="analytics-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div></div>
    {loading ? <div className="analytics-empty-chart">Loading payment data…</div> :
      !total ? <div className="analytics-empty-chart">No collected payments in this date range.</div> :
        <div className="analytics-donut-layout">
          <div className="analytics-donut" style={{background: `conic-gradient(${gradient})`}}><div><small>Total</small><b>{money(total)}</b></div></div>
          <div className="analytics-legend">{rows.map((row, index) => <div key={row.label}><i style={{background: colors[index % colors.length]}}/><span>{row.label}</span><b>{money(row.value)}</b></div>)}</div>
        </div>}
  </section>;
}

export default function OrderAnalytics({api, initialView = 'analytics'}) {
  const today = todayInIndia();
  const initialRange = rangeForPreset('LAST_30', today);
  const [view, setView] = useState(initialView);
  const [range, setRange] = useState({preset: 'LAST_30', ...initialRange});
  const [analytics, setAnalytics] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(today.slice(0, 7));
  const [ordersData, setOrdersData] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [visibleDays, setVisibleDays] = useState(31);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [ordersError, setOrdersError] = useState('');
  const [exportError, setExportError] = useState('');
  const [analyticsRetry, setAnalyticsRetry] = useState(0);
  const [ordersRetry, setOrdersRetry] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => setView(initialView), [initialView]);

  const rangeReady = range.preset === 'CUSTOM'
    ? Boolean(range.from && range.to)
    : (Boolean(range.from && range.to) || (!range.from && !range.to));
  const rangeQuery = useMemo(() => queryString(range), [range.from, range.to]);

  useEffect(() => {
    let active = true;
    if (!rangeReady) {
      setAnalytics(null);
      setAnalyticsError('');
      setLoadingAnalytics(false);
      return () => { active = false; };
    }
    setLoadingAnalytics(true);
    setAnalytics(null);
    setAnalyticsError('');
    api(`/admin/order-history/analytics${rangeQuery ? `?${rangeQuery}` : ''}`)
      .then(data => { if (active) setAnalytics(data); })
      .catch(requestError => { if (active) setAnalyticsError(requestError.message || 'Could not load order analytics.'); })
      .finally(() => { if (active) setLoadingAnalytics(false); });
    return () => { active = false; };
  }, [api, rangeReady, rangeQuery, analyticsRetry]);

  useEffect(() => {
    let active = true;
    if (view !== 'orders' || !rangeReady) {
      setOrdersData(null);
      setOrdersError('');
      setLoadingOrders(false);
      return () => { active = false; };
    }
    setLoadingOrders(true);
    setOrdersData(null);
    setOrdersError('');
    const query = queryString(range, {
      page,
      page_size: 25,
      search,
      status: statusFilter,
      payment_status: paymentFilter,
      method: methodFilter
    });
    api(`/admin/order-history?${query}`)
      .then(data => { if (active) setOrdersData(data); })
      .catch(requestError => { if (active) setOrdersError(requestError.message || 'Could not load order history.'); })
      .finally(() => { if (active) setLoadingOrders(false); });
    return () => { active = false; };
  }, [api, view, rangeReady, rangeQuery, page, search, statusFilter, paymentFilter, methodFilter, ordersRetry]);

  const dailyRows = useMemo(
    () => analytics?.daily?.length ? fillDailyRows(analytics.daily, range) : [],
    [analytics, range.from, range.to]
  );
  const totalDays = range.from && range.to
    ? Math.floor((dateFromKey(range.to) - dateFromKey(range.from)) / 86400000) + 1
    : Infinity;
  const monthlyRows = useMemo(() => completeMonthRows(dailyRows, range), [dailyRows, range.from, range.to]);
  const trendRows = totalDays <= 45 ? dailyRows : monthlyRows;
  const revenueRows = trendRows.map(row => ({...row, label: row.label || (row.date.length === 7 ? row.date.slice(0, 7) : row.date.slice(5))}));
  const orderRows = trendRows.map(row => ({...row, label: row.label || (row.date.length === 7 ? row.date.slice(0, 7) : row.date.slice(5))}));
  const summary = analytics?.summary || {};
  const averageOrderValue = summary.orders - summary.cancelled > 0
    ? Number(summary.gross_sales || 0) / (Number(summary.orders) - Number(summary.cancelled)) : 0;
  const latestMonth = monthlyRows[monthlyRows.length - 1];
  const previousMonth = monthlyRows[monthlyRows.length - 2];
  const monthlyGrowth = previousMonth?.collected_revenue
    ? ((Number(latestMonth.collected_revenue) - Number(previousMonth.collected_revenue)) / Number(previousMonth.collected_revenue)) * 100
    : null;
  const weekGroups = useMemo(() => completeWeekRows(dailyRows, range), [dailyRows, range.from, range.to]);
  const thisWeek = weekGroups[weekGroups.length - 1];
  const previousWeek = weekGroups[weekGroups.length - 2];
  const weekGrowth = previousWeek?.collected_revenue
    ? ((Number(thisWeek.collected_revenue) - Number(previousWeek.collected_revenue)) / Number(previousWeek.collected_revenue)) * 100
    : null;

  const calendarRows = analytics?.daily || [];
  const calendarMap = new Map(calendarRows.map(row => [row.date, row]));
  const firstDay = dateFromKey(`${calendarMonth}-01`).getUTCDay();
  const mondayOffset = firstDay === 0 ? 6 : firstDay - 1;
  const daysInMonth = Number(lastOfMonth(`${calendarMonth}-01`).slice(-2));
  const calendarCells = [
    ...Array.from({length: mondayOffset}, () => null),
    ...Array.from({length: daysInMonth}, (_, index) => {
      const date = `${calendarMonth}-${String(index + 1).padStart(2, '0')}`;
      return {
        date,
        inRange: Boolean(range.from && range.to && date >= range.from && date <= range.to),
        ...calendarMap.get(date)
      };
    })
  ];
  const maxCalendarRevenue = Math.max(0, ...calendarRows.map(row => Number(row.collected_revenue || 0)));
  const visibleDailyRows = dailyRows.slice(Math.max(0, dailyRows.length - visibleDays)).reverse();
  const money = value => `₹${Number(value || 0).toLocaleString('en-IN', {minimumFractionDigits: 0, maximumFractionDigits: 2})}`;

  function choosePreset(preset) {
    if (preset === 'CUSTOM') {
      setRange(current => ({...current, preset}));
      setPage(1);
      return;
    }
    const nextRange = rangeForPreset(preset, today);
    if (!nextRange) return;
    setRange({preset, ...nextRange});
    setCalendarMonth(nextRange.to.slice(0, 7));
    setPage(1);
  }

  function setCustomDate(key, value) {
    const updated = {...range, preset: 'CUSTOM', [key]: value};
    if (updated.from && updated.to && updated.from > updated.to) {
      if (key === 'from') updated.to = updated.from;
      else updated.from = updated.to;
    }
    if (updated.to) setCalendarMonth(updated.to.slice(0, 7));
    setRange(updated);
    setPage(1);
  }

  function selectCalendarMonth(value) {
    const from = `${value}-01`;
    const to = lastOfMonth(from);
    setCalendarMonth(value);
    setRange({preset: 'CUSTOM', from, to});
    setPage(1);
  }

  function selectOrderDate(point) {
    const value = point.date;
    const from = value.length === 7 ? `${value}-01` : value;
    const to = value.length === 7 ? lastOfMonth(from) : value;
    setRange({preset: 'CUSTOM', from, to});
    setCalendarMonth(value.slice(0, 7));
    setPage(1);
    setView('orders');
  }

  function selectCalendarDate(date) {
    setRange({preset: 'CUSTOM', from: date, to: date});
    setCalendarMonth(date.slice(0, 7));
    setPage(1);
    setView('orders');
  }

  async function exportCsv() {
    setExporting(true);
    setExportError('');
    try {
      const token = localStorage.getItem('token');
      const query = queryString(range, {
        search, status: statusFilter, payment_status: paymentFilter, method: methodFilter
      });
      const response = await fetch(`${apiBaseUrl}/admin/order-history/export.csv${query ? `?${query}` : ''}`, {
        headers: token ? {Authorization: `Bearer ${token}`} : {}
      });
      if (!response.ok) {
        let body = {};
        try { body = await response.json(); } catch { /* The server returned a non-JSON error. */ }
        throw new Error(body.error || 'Could not export order history');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'the-elevene-11-order-history.csv';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setExportError(requestError.message);
    } finally {
      setExporting(false);
    }
  }

  function exportDailyReport() {
    downloadReportCsv('the-elevene-11-daily-report.csv',
      ['Date (Asia/Kolkata)', 'Orders', 'Collected Revenue', 'Cash', 'UPI', 'Pending Payments', 'Pending Amount', 'Cancelled', 'Average Order Value'],
      dailyRows.map(row => [
        row.date, row.orders, row.collected_revenue, row.cash, row.upi, row.pending_payments, row.pending_amount,
        row.cancelled, row.orders > row.cancelled ? Number(row.gross_sales) / (Number(row.orders) - Number(row.cancelled)) : 0
      ]));
  }

  function exportWeeklyReport() {
    downloadReportCsv('the-elevene-11-weekly-report.csv',
      ['Week Starting (Asia/Kolkata)', 'Orders', 'Collected Revenue', 'Cash', 'UPI', 'Average Order Value'],
      weekGroups.map(week => [week.from, week.orders, week.collected_revenue, week.cash, week.upi, week.orders ? week.collected_revenue / week.orders : 0]));
  }

  function exportMonthlyReport() {
    downloadReportCsv('the-elevene-11-monthly-report.csv',
      ['Month (Asia/Kolkata)', 'Orders', 'Collected Revenue', 'Cash', 'UPI', 'Cancelled', 'Items Sold'],
      monthlyRows.map(row => [row.date, row.orders, row.collected_revenue, row.cash, row.upi, row.cancelled, row.items_sold]));
  }

  const heading = view === 'orders' ? 'Order History' : view === 'reports' ? 'Daily Reports' : 'Business Analytics';
  const monthTitle = new Intl.DateTimeFormat('en-IN', {month: 'long', year: 'numeric', timeZone: 'UTC'})
    .format(dateFromKey(`${calendarMonth}-01`));

  return <div className="order-analytics-page">
    <div className="analytics-page-heading">
      <div><span className="analytics-eyebrow">THE ELEVEN 11 CAFE · BUSINESS INSIGHTS</span><h1>{heading}</h1>
        <p>Historical orders and verified collections, grouped consistently in Asia/Kolkata time.</p></div>
      <div className="analytics-heading-actions"><span className="analytics-timezone">IST · Asia/Kolkata</span><button type="button" className="analytics-print" onClick={() => window.print()}>▣ Print report</button></div>
    </div>

    <div className="analytics-view-tabs" role="tablist" aria-label="Analytics sections">
      {[['analytics', 'Analytics'], ['orders', 'Order History'], ['reports', 'Daily Reports']].map(([key, label]) =>
        <button type="button" role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} key={key} onClick={() => setView(key)}>{label}</button>)}
    </div>

    <section className="analytics-filter-panel">
      <div className="analytics-filter-heading"><div><h2>Date range</h2><p>All summaries, charts, reports and orders follow this range.</p></div>
        <button type="button" className="analytics-export" disabled={exporting || !rangeReady} onClick={exportCsv}>{exporting ? 'Preparing CSV…' : '⇩ Export Orders CSV'}</button>
      </div>
      <div className="analytics-preset-list">{presets.map(([key, label]) =>
        <button type="button" key={key} className={range.preset === key ? 'active' : ''} onClick={() => choosePreset(key)}>{label}</button>)}</div>
      {range.preset === 'CUSTOM' && <div className="analytics-custom-range">
        <label>Start date<input type="date" value={range.from} onChange={event => setCustomDate('from', event.target.value)}/></label>
        <span>to</span>
        <label>End date<input type="date" value={range.to} min={range.from || undefined} onChange={event => setCustomDate('to', event.target.value)}/></label>
        <small>Choose the same start and end date for a single-day report.</small>
      </div>}
      {!rangeReady && <p className="analytics-inline-error" role="alert">Select both a start and end date.</p>}
    </section>

    {analyticsError && <div className="error analytics-error" role="alert">
      <span>{analyticsError}</span>
      <button type="button" disabled={loadingAnalytics} onClick={() => setAnalyticsRetry(value => value + 1)}>Retry analytics</button>
    </div>}
    {ordersError && view === 'orders' && <div className="error analytics-error" role="alert">
      <span>{ordersError}</span>
      <button type="button" disabled={loadingOrders} onClick={() => setOrdersRetry(value => value + 1)}>Retry orders</button>
    </div>}
    {exportError && <div className="error analytics-error" role="alert">{exportError}</div>}
    {loadingAnalytics && <p className="analytics-loading" role="status">Updating report…</p>}

    {view !== 'orders' && <>
      <section className="analytics-kpis">
        <article><span className="analytics-kpi-icon">▤</span><div><small>Total Orders</small><strong>{analytics ? number(summary.orders) : '—'}</strong><em>{number(summary.cancelled)} cancelled</em></div></article>
        <article><span className="analytics-kpi-icon collected">₹</span><div><small>Collected Revenue</small><strong>{analytics ? money(summary.collected_revenue) : '—'}</strong><em>Verified collections only</em></div></article>
        <article><span className="analytics-kpi-icon cash">◉</span><div><small>Cash Collection</small><strong>{analytics ? money(summary.cash) : '—'}</strong><em>Cash received</em></div></article>
        <article><span className="analytics-kpi-icon upi">⌁</span><div><small>UPI Collection</small><strong>{analytics ? money(summary.upi) : '—'}</strong><em>UPI verified</em></div></article>
        <article><span className="analytics-kpi-icon pending">◷</span><div><small>Pending Payments</small><strong>{analytics ? number(summary.pending_payments) : '—'}</strong><em>{money(summary.pending_amount)} outstanding requests</em></div></article>
        <article><span className="analytics-kpi-icon average">↗</span><div><small>Average Order Value</small><strong>{analytics ? money(averageOrderValue) : '—'}</strong><em>Excludes cancelled orders</em></div></article>
      </section>

      <div className="analytics-comparisons">
        <article><span>Weekly comparison</span><b>{thisWeek ? money(thisWeek.collected_revenue) : '—'}</b><small>{weekGrowth === null ? 'Previous week unavailable in this range' : `${weekGrowth >= 0 ? '+' : ''}${weekGrowth.toFixed(1)}% vs previous week`}</small></article>
        <article><span>Monthly comparison</span><b>{latestMonth ? money(latestMonth.collected_revenue) : '—'}</b><small>{monthlyGrowth === null ? 'Previous month unavailable in this range' : `${monthlyGrowth >= 0 ? '+' : ''}${monthlyGrowth.toFixed(1)}% vs previous month`}</small></article>
        <article><span>Gross sales</span><b>{analytics ? money(summary.gross_sales) : '—'}</b><small>Non-cancelled order item totals</small></article>
        <article><span>Verified payments</span><b>{analytics ? number(summary.verified_payments) : '—'}</b><small>Authorized cash, UPI and other collections</small></article>
        <article><span>Items sold</span><b>{analytics ? number(summary.items_sold) : '—'}</b><small>{number(summary.unique_customers)} unique customers on record</small></article>
        <article><span>Payments rejected</span><b>{analytics ? number(summary.rejected_payments) : '—'}</b><small>Not included in collected revenue</small></article>
      </div>
    </>}

    {view === 'orders' && <section className="analytics-kpis analytics-order-kpis">
      <article><span className="analytics-kpi-icon">▤</span><div><small>Orders</small><strong>{analytics ? number(summary.orders) : '—'}</strong></div></article>
      <article><span className="analytics-kpi-icon collected">₹</span><div><small>Collected</small><strong>{analytics ? money(summary.collected_revenue) : '—'}</strong></div></article>
      <article><span className="analytics-kpi-icon cash">◉</span><div><small>Cash</small><strong>{analytics ? money(summary.cash) : '—'}</strong></div></article>
      <article><span className="analytics-kpi-icon upi">⌁</span><div><small>UPI</small><strong>{analytics ? money(summary.upi) : '—'}</strong></div></article>
      <article><span className="analytics-kpi-icon pending">◷</span><div><small>Pending payments</small><strong>{analytics ? number(summary.pending_payments) : '—'}</strong></div></article>
      <article><span className="analytics-kpi-icon average">×</span><div><small>Cancelled</small><strong>{analytics ? number(summary.cancelled) : '—'}</strong></div></article>
    </section>}

    {view === 'analytics' && <>
      <div className="analytics-chart-grid">
        <ChartPanel title="Revenue Trend" subtitle="Verified cash and UPI collections by payment date" rows={revenueRows} valueKey="collected_revenue" kind="line" color="#078357" onSelect={selectOrderDate} loading={loadingAnalytics}/>
        <ChartPanel title="Orders Trend" subtitle="Orders by placed date" rows={orderRows} valueKey="orders" kind="bar" color="#27a77a" onSelect={selectOrderDate} loading={loadingAnalytics}/>
        <ChartPanel title="Monthly Revenue" subtitle="Verified cash and UPI collections" rows={monthlyRows} valueKey="collected_revenue" kind="bar" color="#0b7650" onSelect={selectOrderDate} loading={loadingAnalytics}/>
        <DonutPanel title="Cash vs UPI" subtitle="Verified collection methods" rows={[
          {label: 'Cash received', value: summary.cash}, {label: 'UPI verified', value: summary.upi}
        ]} colors={['#078357', '#5dbd91']} loading={loadingAnalytics}/>
        <DonutPanel title="Category-wise Sales" subtitle="Historical item snapshots grouped by category" rows={(analytics?.categories || []).slice(0, 6).map(item => ({label: item.name, value: item.revenue}))} colors={['#078357', '#36a878', '#81c89e', '#e3b851', '#527b8d', '#a8cfb4']} loading={loadingAnalytics}/>
      </div>
      <div className="analytics-product-grid">
        <ProductList title="Best-selling products" rows={analytics?.products || []} money={money} loading={loadingAnalytics}/>
        <ProductList title="Least-selling products" rows={analytics?.least_sold || []} money={money} loading={loadingAnalytics}/>
      </div>
      <CalendarPanel month={calendarMonth} monthTitle={monthTitle} cells={calendarCells} maxRevenue={maxCalendarRevenue} onMove={amount => selectCalendarMonth(monthMove(calendarMonth, amount))} onMoveTo={selectCalendarMonth} onSelect={selectCalendarDate} money={money} loading={loadingAnalytics}/>
      <section className="analytics-panel analytics-weekly-panel"><div className="analytics-panel-heading"><div><h2>Weekly Analytics</h2><p>Week starts Monday · collection excludes unverified and rejected requests.</p></div></div>
        <div className="analytics-table-scroll"><table><thead><tr><th>Week starting</th><th>Orders</th><th>Collected</th><th>Cash</th><th>UPI</th><th>Average order value</th></tr></thead><tbody>
          {weekGroups.slice(-12).reverse().map(week => <tr key={week.from}><td>{dateLabel(week.from)}</td><td>{number(week.orders)}</td><td>{money(week.collected_revenue)}</td><td>{money(week.cash)}</td><td>{money(week.upi)}</td><td>{money(week.orders ? week.collected_revenue / week.orders : 0)}</td></tr>)}
          {!weekGroups.length && <tr><td colSpan="6" className="analytics-empty-cell">{loadingAnalytics ? 'Loading weekly data…' : 'No weekly activity in this range.'}</td></tr>}
        </tbody></table></div>
      </section>
      <section className="analytics-panel analytics-monthly-overview">
        <div className="analytics-panel-heading"><div><h2>Monthly Overview</h2><p>Monthly order volume and verified cash/UPI collections within the selected range.</p></div></div>
        <div className="analytics-table-scroll"><table><thead><tr><th>Month</th><th>Orders</th><th>Collected</th><th>Cash</th><th>UPI</th><th>Items sold</th></tr></thead><tbody>
          {monthlyRows.slice().reverse().map(row => <tr key={row.date}><td>{row.label}</td><td>{number(row.orders)}</td><td className="analytics-money">{money(row.collected_revenue)}</td><td>{money(row.cash)}</td><td>{money(row.upi)}</td><td>{number(row.items_sold)}</td></tr>)}
          {!monthlyRows.length && <tr><td colSpan="6" className="analytics-empty-cell">{loadingAnalytics ? 'Loading monthly data…' : 'No monthly activity in this range.'}</td></tr>}
        </tbody></table></div>
      </section>
    </>}

    {view === 'reports' && <>
      <CalendarPanel month={calendarMonth} monthTitle={monthTitle} cells={calendarCells} maxRevenue={maxCalendarRevenue} onMove={amount => selectCalendarMonth(monthMove(calendarMonth, amount))} onMoveTo={selectCalendarMonth} onSelect={selectCalendarDate} money={money} loading={loadingAnalytics}/>
      <section className="analytics-panel analytics-daily-report">
        <div className="analytics-panel-heading"><div><h2>Daily Business Report</h2><p>Orders grouped by placed date; collections grouped by verified payment date. Select a row to inspect that date’s orders.</p></div><button type="button" className="analytics-export" onClick={exportDailyReport}>⇩ Export Daily Report</button></div>
        <div className="analytics-table-scroll"><table><thead><tr><th>Date</th><th>Orders</th><th>Collected revenue</th><th>Cash</th><th>UPI</th><th>Pending</th><th>Cancelled</th><th>Avg order value</th></tr></thead><tbody>
          {visibleDailyRows.map(row => <tr key={row.date} className="analytics-row-link" tabIndex="0" onClick={() => selectCalendarDate(row.date)} onKeyDown={event => {if (event.key === 'Enter' || event.key === ' ') {event.preventDefault();selectCalendarDate(row.date);}}}><td>{dateLabel(row.date)}</td><td>{number(row.orders)}</td><td className="analytics-money">{money(row.collected_revenue)}</td><td>{money(row.cash)}</td><td>{money(row.upi)}</td><td>{number(row.pending_payments)}</td><td>{number(row.cancelled)}</td><td>{money(row.orders > row.cancelled ? row.gross_sales / (row.orders - row.cancelled) : 0)}</td></tr>)}
          {!visibleDailyRows.length && <tr><td colSpan="8" className="analytics-empty-cell">{loadingAnalytics ? 'Loading daily data…' : 'No activity for the selected period.'}</td></tr>}
        </tbody></table></div>
        {dailyRows.length > visibleDays && <button type="button" className="analytics-load-older" onClick={() => setVisibleDays(value => value + 31)}>Load older daily rows</button>}
      </section>
      <div className="analytics-export-actions"><button type="button" onClick={exportWeeklyReport}>Export Weekly Report</button><button type="button" onClick={exportMonthlyReport}>Export Monthly Report</button><button type="button" onClick={exportCsv} disabled={exporting}>Export Orders / Custom Range CSV</button><button type="button" onClick={() => window.print()}>Print Daily Report</button></div>
    </>}

    {view === 'orders' && <section className="analytics-panel analytics-orders-panel">
      <div className="analytics-panel-heading"><div><h2>Order History</h2><p>{ordersData ? `${number(ordersData.total)} saved orders` : 'Orders remain available after their table session closes.'}</p></div>
        <button type="button" className="analytics-export" disabled={exporting} onClick={exportCsv}>{exporting ? 'Preparing CSV…' : '⇩ Export filtered CSV'}</button></div>
      <div className="analytics-order-filters">
        <label className="analytics-search">⌕ <input value={search} onChange={event => {setSearch(event.target.value);setPage(1);}} placeholder="Search order, table, session, customer or item"/></label>
        <select aria-label="Filter by order status" value={statusFilter} onChange={event => {setStatusFilter(event.target.value);setPage(1);}}><option value="">All order statuses</option>{['NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED'].map(status => <option key={status} value={status}>{status}</option>)}</select>
        <select aria-label="Filter by payment status" value={paymentFilter} onChange={event => {setPaymentFilter(event.target.value);setPage(1);}}><option value="">All payment statuses</option>{['PENDING','SUBMITTED','VERIFYING','CASH_PENDING','VERIFIED','RECEIVED','REJECTED','FAILED','UNRECORDED','NO_PAYMENT_REQUIRED'].map(status => <option key={status} value={status}>{status}</option>)}</select>
        <select aria-label="Filter by payment method" value={methodFilter} onChange={event => {setMethodFilter(event.target.value);setPage(1);}}><option value="">All payment methods</option>{['CASH','UPI','CARD','OTHER'].map(method => <option key={method} value={method}>{method}</option>)}</select>
      </div>
      <div className="analytics-table-scroll"><table><thead><tr><th>Date &amp; time</th><th>Order</th><th>Table / session</th><th>Items</th><th>Payment</th><th>Amount</th><th>Status</th><th>Details</th></tr></thead><tbody>
        {loadingOrders ? <tr><td colSpan="8" className="analytics-empty-cell">Loading order history…</td></tr> :
          ordersData?.orders.length ? ordersData.orders.map(order => <tr key={order.id}>
            <td>{dateTimeLabel(order.created_at)}</td><td><b>{order.order_number}</b><small>#{order.id}</small></td>
            <td>{order.table_name}<small>Session #{order.session_id}</small><small>{order.customer_name || 'Customer not recorded'}{order.customer_mobile ? ` · ${order.customer_mobile}` : ''}</small></td>
            <td>{order.items.reduce((total, item) => total + item.quantity, 0)} items<small>{order.items.slice(0, 2).map(item => `${item.quantity} × ${item.item_name}`).join(' · ')}{order.items.length > 2 ? ' …' : ''}</small></td>
            <td><span className={`analytics-status ${String(order.payment_status).toLowerCase()}`}>{order.payment_status}</span><small>{order.payment_method || '—'}</small><small>{order.utr || 'No UTR recorded'}</small></td>
            <td className="analytics-money">{money(order.payment_amount ?? order.subtotal)}</td>
            <td><span className={`analytics-status ${order.status.toLowerCase()}`}>{order.status}</span></td>
            <td><button type="button" className="analytics-detail-button" onClick={() => setSelectedOrder(order)}>View details</button></td>
          </tr>) : <tr><td colSpan="8" className="analytics-empty-cell">{rangeReady ? 'No historical orders match these filters.' : 'Select both custom dates to load records.'}</td></tr>}
      </tbody></table></div>
      {ordersData?.total_pages > 1 && <div className="analytics-pagination"><span>Page {ordersData.page} of {ordersData.total_pages} · {number(ordersData.total)} orders</span><div><button type="button" disabled={page <= 1 || loadingOrders} onClick={() => setPage(value => value - 1)}>Previous</button><button type="button" disabled={page >= ordersData.total_pages || loadingOrders} onClick={() => setPage(value => value + 1)}>Next</button></div></div>}
      <p className="analytics-history-note">Pending and rejected payment requests remain separate from kitchen orders; only cafe-verified UPI and received cash payments count as collected revenue.</p>
    </section>}

    {view === 'orders' && analytics && <ProductList title="Best-selling products in this date range" rows={analytics.products || []} money={money}/>}

    {selectedOrder && <div className="analytics-modal-backdrop" role="presentation" onMouseDown={event => {if (event.target === event.currentTarget) setSelectedOrder(null);}}>
      <section className="analytics-order-modal" role="dialog" aria-modal="true" aria-labelledby="analytics-order-modal-title">
        <button type="button" className="analytics-modal-close" onClick={() => setSelectedOrder(null)} aria-label="Close order details">×</button>
        <span className="analytics-eyebrow">ORDER DETAIL</span><h2 id="analytics-order-modal-title">{selectedOrder.order_number}</h2>
        <div className="analytics-order-meta"><span>{dateTimeLabel(selectedOrder.created_at)}</span><span>{selectedOrder.table_name} · Session #{selectedOrder.session_id}</span><span>Session {selectedOrder.session_status}</span></div>
        {selectedOrder.customer_name && <p className="analytics-customer">Customer: <b>{selectedOrder.customer_name}</b>{selectedOrder.customer_mobile && ` · ${selectedOrder.customer_mobile}`}</p>}
        <div className="analytics-detail-items"><div className="analytics-detail-item analytics-detail-heading"><span>Item</span><span>Qty</span><span>Price</span><span>Total</span></div>
          {selectedOrder.items.map((item, index) => <div className="analytics-detail-item" key={`${selectedOrder.id}-${index}`}><span>{item.item_name}<small>{item.category_name}</small></span><span>{number(item.quantity)}</span><span>{money(item.unit_price)}</span><b>{money(item.line_total)}</b></div>)}
        </div>
        <div className="analytics-order-total"><span>Item subtotal</span><b>{money(selectedOrder.subtotal)}</b><span>Payment amount</span><b>{selectedOrder.payment_amount === null ? '—' : money(selectedOrder.payment_amount)}</b></div>
        <div className="analytics-payment-detail"><span>Payment</span><b>{selectedOrder.payment_method || '—'} · {selectedOrder.payment_status}</b>{selectedOrder.utr && <><span>UTR / reference</span><b>{selectedOrder.utr}</b></>}</div>
        <div className="analytics-payment-detail"><span>Session subtotal / tax</span><b>{money(selectedOrder.session_subtotal)} / {money(selectedOrder.session_tax_amount)}</b><span>Session discount / total</span><b>{money(selectedOrder.session_discount)} / {money(selectedOrder.session_grand_total)}</b><span>Session paid / due</span><b>{money(selectedOrder.session_paid_amount)} / {money(selectedOrder.session_amount_due)}</b></div>
        <div className="analytics-order-meta"><span>Accepted by: {selectedOrder.accepted_by || 'Not recorded'}</span><span>Served by: {selectedOrder.served_by || 'Not recorded'}</span><span>Order status: {selectedOrder.status}</span></div>
        <p className="analytics-session-total-note">Tax, discount and final totals are stored at session level and shown separately from this order’s historical item-price snapshot.</p>
      </section>
    </div>}
  </div>;
}

function ProductList({title, rows, money, loading}) {
  const max = Math.max(1, ...rows.map(item => Number(item.quantity || 0)));
  return <section className="analytics-panel analytics-product-panel"><div className="analytics-panel-heading"><div><h2>{title}</h2><p>Historical item quantities and saved line prices</p></div></div>
    {loading ? <div className="analytics-empty-chart">Loading product data…</div> :
      rows.length ? <div className="analytics-product-list">{rows.slice(0, 8).map((item, index) => <div className="analytics-product-row" key={`${item.name}-${index}`}>
      <span className="analytics-product-rank">{index + 1}</span><div className="analytics-product-copy"><b>{item.name}</b><span><i style={{width: `${Math.max(4, Number(item.quantity) / max * 100)}%`}}/></span></div><strong>{number(item.quantity)} sold</strong><small>{money(item.revenue)}</small>
    </div>)}</div> : <div className="analytics-empty-chart">No product sales in this date range.</div>}
  </section>;
}

function CalendarPanel({month, monthTitle, cells, maxRevenue, onMove, onMoveTo, onSelect, money, loading}) {
  return <section className="analytics-panel analytics-calendar-panel">
    <div className="analytics-panel-heading"><div><h2>Calendar Analytics</h2><p>Daily activity color represents collected revenue. Select a date to view its orders.</p></div>
      <div className="analytics-calendar-controls"><button type="button" onClick={() => onMove(-1)} aria-label="Previous month">‹</button><strong>{monthTitle}</strong><button type="button" onClick={() => onMove(1)} aria-label="Next month">›</button><input type="month" aria-label="Choose calendar month" value={month} onChange={event => event.target.value && onMoveTo(event.target.value)}/></div>
    </div>
    {loading ? <div className="analytics-empty-chart">Loading calendar data…</div> : <div className="analytics-calendar-grid">
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => <b className="analytics-calendar-weekday" key={day}>{day}</b>)}
      {cells.map((cell, index) => cell ? <button type="button" className={`analytics-calendar-day ${cell.inRange ? '' : 'outside-range'}`} key={cell.date} disabled={!cell.inRange} onClick={() => onSelect(cell.date)}
        style={{'--day-strength': cell.collected_revenue && maxRevenue ? Math.max(.08, Number(cell.collected_revenue) / maxRevenue) : 0}}
        aria-label={`${cell.date}: ${number(cell.orders)} orders, ${money(cell.collected_revenue || 0)} collected`}>
        <b>{Number(cell.date.slice(-2))}</b><span>{cell.orders ? `${number(cell.orders)} orders` : '—'}</span><strong>{cell.collected_revenue ? money(cell.collected_revenue) : '—'}</strong>
      </button> : <span className="analytics-calendar-blank" key={`blank-${index}`}/>)}
    </div>}
  </section>;
}
