const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ORDER_STATUSES = new Set(['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED']);
const PAYMENT_STATUSES = new Set([
  'PENDING', 'SUBMITTED', 'VERIFYING', 'CASH_PENDING', 'VERIFIED', 'RECEIVED', 'REJECTED', 'FAILED', 'UNRECORDED',
  'NO_PAYMENT_REQUIRED'
]);
const PAYMENT_METHODS = new Set(['CASH', 'UPI', 'CARD', 'OTHER']);

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function nextDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function readDateRange(query) {
  const from = query.from === undefined || query.from === '' ? null : String(query.from);
  const to = query.to === undefined || query.to === '' ? null : String(query.to);
  if ((from === null) !== (to === null)) throw new Error('Choose both a start and end date, or clear both for all time');
  if (from && (!isValidDate(from) || !isValidDate(to))) throw new Error('Enter dates in YYYY-MM-DD format');
  if (from && from > to) throw new Error('Start date must be on or before end date');
  return {from, to};
}

function dateFilter(column, range) {
  if (!range.from) return {sql: '', values: []};
  return {
    sql: ` AND ${column}>=CONVERT_TZ(?, '+05:30', @@session.time_zone) AND ${column}<CONVERT_TZ(?, '+05:30', @@session.time_zone)`,
    values: [`${range.from} 00:00:00`, `${nextDate(range.to)} 00:00:00`]
  };
}

function readPage(value) {
  const page = value === undefined ? 1 : Number(value);
  if (!Number.isSafeInteger(page) || page < 1) throw new Error('Page must be a positive whole number');
  return page;
}

function readPageSize(value) {
  const size = value === undefined ? 25 : Number(value);
  if (!Number.isSafeInteger(size) || size < 1 || size > 100) throw new Error('Page size must be from 1 to 100');
  return size;
}

function readFilters(query) {
  const range = readDateRange(query);
  const status = query.status ? String(query.status).toUpperCase() : '';
  const paymentStatus = query.payment_status ? String(query.payment_status).toUpperCase() : '';
  const method = query.method ? String(query.method).toUpperCase() : '';
  if (status && !ORDER_STATUSES.has(status)) throw new Error('Invalid order status filter');
  if (paymentStatus && !PAYMENT_STATUSES.has(paymentStatus)) throw new Error('Invalid payment status filter');
  if (method && !PAYMENT_METHODS.has(method)) throw new Error('Invalid payment method filter');
  return {
    ...range,
    status,
    paymentStatus,
    method,
    search: String(query.search || '').trim().slice(0, 100)
  };
}

function orderWhere(filters, cafeId) {
  const conditions = ['t.cafe_id=?'];
  const values = [cafeId];
  const range = dateFilter('o.created_at', filters);
  if (range.sql) conditions.push(range.sql.slice(5));
  values.push(...range.values);
  if (filters.status) {
    conditions.push('o.status=?');
    values.push(filters.status);
  }
  if (filters.method) {
    conditions.push(`COALESCE(
      (SELECT p.method FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER' ORDER BY p.verified_at DESC,p.id DESC LIMIT 1),
      (SELECT r.method FROM order_payment_requests r WHERE r.order_id=o.id LIMIT 1)
    )=?`);
    values.push(filters.method);
  }
  if (filters.paymentStatus) {
    conditions.push(`COALESCE(
      (SELECT r.status FROM order_payment_requests r WHERE r.order_id=o.id LIMIT 1),
      IF(EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER'),'VERIFIED','UNRECORDED')
    )=?`);
    values.push(filters.paymentStatus);
  }
  if (filters.search) {
    const pattern = `%${filters.search}%`;
    conditions.push(`(
      o.order_number LIKE ? OR CAST(o.id AS CHAR) LIKE ? OR t.table_name LIKE ? OR s.session_code LIKE ?
      OR COALESCE(c.customer_name,'') LIKE ? OR COALESCE(c.mobile,'') LIKE ?
      OR EXISTS(SELECT 1 FROM order_items search_item WHERE search_item.order_id=o.id AND search_item.item_name LIKE ?)
    )`);
    values.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  return {sql: conditions.join(' AND '), values};
}

const ORDER_FIELDS_SQL = `
  o.id,o.order_number,o.slip_no,o.status,o.notes,o.cancel_reason,
  DATE_FORMAT(CONVERT_TZ(o.created_at,@@session.time_zone,'+05:30'),'%Y-%m-%dT%H:%i:%s+05:30') created_at_ist,
  s.id session_id,s.session_code,s.status session_status,s.started_at session_started_at,s.ended_at session_ended_at,
  t.table_name,
  c.customer_name,c.mobile customer_mobile,
  COALESCE((SELECT SUM(oi.line_total) FROM order_items oi WHERE oi.order_id=o.id),0) subtotal,
  COALESCE((SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id=o.id),0) item_count,
  COALESCE((SELECT p.method FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER' ORDER BY p.verified_at DESC,p.id DESC LIMIT 1),
    (SELECT r.method FROM order_payment_requests r WHERE r.order_id=o.id LIMIT 1)) payment_method,
  COALESCE((SELECT r.status FROM order_payment_requests r WHERE r.order_id=o.id LIMIT 1),
    IF(EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER'),'VERIFIED','UNRECORDED')) payment_status,
  (SELECT p.amount FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER' ORDER BY p.verified_at DESC,p.id DESC LIMIT 1) payment_amount,
  COALESCE(
    (SELECT NULLIF(r.customer_reference,'') FROM order_payment_requests r WHERE r.order_id=o.id LIMIT 1),
    (SELECT NULLIF(p.external_reference,'') FROM payments p WHERE p.order_id=o.id AND p.payment_type='ORDER' ORDER BY p.verified_at DESC,p.id DESC LIMIT 1)
  ) utr,
  (SELECT u.name FROM order_status_history h LEFT JOIN users u ON u.id=h.changed_by
    WHERE h.order_id=o.id AND h.new_status='ACCEPTED' AND h.changed_by IS NOT NULL ORDER BY h.created_at,h.id LIMIT 1) accepted_by,
  (SELECT u.name FROM order_status_history h LEFT JOIN users u ON u.id=h.changed_by
    WHERE h.order_id=o.id AND h.new_status='SERVED' AND h.changed_by IS NOT NULL ORDER BY h.created_at,h.id LIMIT 1) served_by,
  b.subtotal session_subtotal,b.tax_amount session_tax_amount,b.discount session_discount,
  b.grand_total session_grand_total,b.payment_status session_payment_status,b.paid_amount session_paid_amount,b.amount_due session_amount_due
`;

function orderFromRow(row) {
  return {
    ...row,
    created_at: row.created_at_ist,
    id: Number(row.id),
    session_id: Number(row.session_id),
    slip_no: Number(row.slip_no),
    item_count: Number(row.item_count || 0),
    subtotal: Number(row.subtotal || 0),
    payment_amount: row.payment_amount === null ? null : Number(row.payment_amount),
    session_subtotal: Number(row.session_subtotal || 0),
    session_tax_amount: Number(row.session_tax_amount || 0),
    session_discount: Number(row.session_discount || 0),
    session_grand_total: Number(row.session_grand_total || 0),
    session_paid_amount: Number(row.session_paid_amount || 0),
    session_amount_due: Number(row.session_amount_due || 0),
    items: []
  };
}

async function attachItems(pool, orders) {
  if (!orders.length) return;
  const ids = orders.map(order => order.id);
  const [items] = await pool.query(
    `SELECT oi.order_id,oi.menu_item_id,oi.item_name,oi.category_name_snapshot,oi.unit_price,oi.quantity,oi.line_total,
      COALESCE(oi.category_name_snapshot,mc.name,'Uncategorized') category_name
     FROM order_items oi
     LEFT JOIN menu_items mi ON mi.id=oi.menu_item_id
     LEFT JOIN menu_categories mc ON mc.id=mi.category_id
     WHERE oi.order_id IN (${ids.map(() => '?').join(',')})
     ORDER BY oi.order_id,oi.id`,
    ids
  );
  const byId = new Map(orders.map(order => [order.id, order]));
  for (const item of items) {
    byId.get(Number(item.order_id))?.items.push({
      menu_item_id: item.menu_item_id === null ? null : Number(item.menu_item_id),
      item_name: item.item_name,
      category_name: item.category_name,
      unit_price: Number(item.unit_price),
      quantity: Number(item.quantity),
      line_total: Number(item.line_total)
    });
  }
}

function toNumber(value) {
  return Number(value || 0);
}

function mergeDailyRows(orderRows, paymentRows, requestRows) {
  const days = new Map();
  const getDay = day => {
    if (!days.has(day)) days.set(day, {
      date: day,
      orders: 0,
      gross_sales: 0,
      cash: 0,
      upi: 0,
      other_collected: 0,
      collected_revenue: 0,
      pending_payments: 0,
      pending_amount: 0,
      rejected_payments: 0,
      verified_payments: 0,
      cancelled: 0,
      items_sold: 0,
      unique_customers: 0,
      average_order_value: 0
    });
    return days.get(day);
  };
  for (const row of orderRows) {
    const day = getDay(row.date);
    Object.assign(day, {
      orders: toNumber(row.orders),
      gross_sales: toNumber(row.gross_sales),
      cancelled: toNumber(row.cancelled),
      items_sold: toNumber(row.items_sold),
      unique_customers: toNumber(row.unique_customers),
      average_order_value: toNumber(row.average_order_value)
    });
  }
  for (const row of paymentRows) {
    const day = getDay(row.date);
    day.cash = toNumber(row.cash);
    day.upi = toNumber(row.upi);
    day.other_collected = toNumber(row.other_collected);
    day.verified_payments = toNumber(row.verified_payments);
    day.collected_revenue = day.cash + day.upi;
  }
  for (const row of requestRows) {
    const day = getDay(row.date);
    day.pending_payments = toNumber(row.pending_payments);
    day.pending_amount = toNumber(row.pending_amount);
    day.rejected_payments = toNumber(row.rejected_payments);
  }
  return [...days.values()].sort((left, right) => left.date.localeCompare(right.date));
}

async function getDailyAnalytics(pool, cafeId, range) {
  const orderRange = dateFilter('o.created_at', range);
  const paymentRange = dateFilter('p.verified_at', range);
  const requestRange = dateFilter('r.requested_at', range);
  const [orderRows] = await pool.query(
    `SELECT DATE_FORMAT(CONVERT_TZ(o.created_at,@@session.time_zone,'+05:30'),'%Y-%m-%d') date,
      COUNT(*) orders,
      COALESCE(SUM(IF(o.status='CANCELLED',0,items.subtotal)),0) gross_sales,
      SUM(o.status='CANCELLED') cancelled,
      COALESCE(SUM(IF(o.status='CANCELLED',0,items.quantity)),0) items_sold,
      COUNT(DISTINCT b.customer_id) unique_customers,
      COALESCE(AVG(IF(o.status='CANCELLED',NULL,items.subtotal)),0) average_order_value
     FROM orders o
     JOIN customer_sessions s ON s.id=o.session_id
     JOIN cafe_tables t ON t.id=s.table_id
     LEFT JOIN bills b ON b.session_id=s.id
     LEFT JOIN (
       SELECT order_id,SUM(quantity) quantity,SUM(line_total) subtotal
       FROM order_items GROUP BY order_id
     ) items ON items.order_id=o.id
     WHERE t.cafe_id=?${orderRange.sql}
     GROUP BY DATE_FORMAT(CONVERT_TZ(o.created_at,@@session.time_zone,'+05:30'),'%Y-%m-%d')`,
    [cafeId, ...orderRange.values]
  );
  const [paymentRows] = await pool.query(
    `SELECT DATE_FORMAT(CONVERT_TZ(p.verified_at,@@session.time_zone,'+05:30'),'%Y-%m-%d') date,
      COALESCE(SUM(IF(p.method='CASH',p.amount,0)),0) cash,
      COALESCE(SUM(IF(p.method='UPI',p.amount,0)),0) upi,
      COALESCE(SUM(IF(p.method NOT IN ('CASH','UPI'),p.amount,0)),0) other_collected,
      COUNT(IF(p.method IN ('CASH','UPI') AND p.amount>0,1,NULL)) verified_payments
     FROM payments p
     WHERE p.cafe_id=? AND p.payment_type IN ('ORDER','SESSION') AND p.verified_at IS NOT NULL AND p.amount>0${paymentRange.sql}
     GROUP BY DATE_FORMAT(CONVERT_TZ(p.verified_at,@@session.time_zone,'+05:30'),'%Y-%m-%d')`,
    [cafeId, ...paymentRange.values]
  );
  const [requestRows] = await pool.query(
    `SELECT DATE_FORMAT(CONVERT_TZ(r.requested_at,@@session.time_zone,'+05:30'),'%Y-%m-%d') date,
      SUM(r.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING')) pending_payments,
      COALESCE(SUM(IF(r.status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING'),r.amount,0)),0) pending_amount,
      SUM(r.status='REJECTED') rejected_payments
     FROM order_payment_requests r
     WHERE r.cafe_id=?${requestRange.sql}
     GROUP BY DATE_FORMAT(CONVERT_TZ(r.requested_at,@@session.time_zone,'+05:30'),'%Y-%m-%d')`,
    [cafeId, ...requestRange.values]
  );
  return mergeDailyRows(orderRows, paymentRows, requestRows);
}

async function getProductAnalytics(pool, cafeId, range) {
  const orderRange = dateFilter('o.created_at', range);
  const [products] = await pool.query(
    `SELECT oi.item_name name,SUM(oi.quantity) quantity,SUM(oi.line_total) revenue
     FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
     JOIN order_items oi ON oi.order_id=o.id
     WHERE t.cafe_id=? AND o.status<>'CANCELLED'${orderRange.sql}
     GROUP BY oi.item_name ORDER BY quantity DESC,revenue DESC LIMIT 10`,
    [cafeId, ...orderRange.values]
  );
  const [categories] = await pool.query(
    `SELECT COALESCE(oi.category_name_snapshot,mc.name,'Uncategorized') name,
      SUM(oi.quantity) quantity,SUM(oi.line_total) revenue
     FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
     JOIN order_items oi ON oi.order_id=o.id
     LEFT JOIN menu_items mi ON mi.id=oi.menu_item_id
     LEFT JOIN menu_categories mc ON mc.id=mi.category_id
     WHERE t.cafe_id=? AND o.status<>'CANCELLED'${orderRange.sql}
     GROUP BY COALESCE(oi.category_name_snapshot,mc.name,'Uncategorized')
     ORDER BY revenue DESC LIMIT 10`,
    [cafeId, ...orderRange.values]
  );
  const [leastSold] = await pool.query(
    `SELECT oi.item_name name,SUM(oi.quantity) quantity,SUM(oi.line_total) revenue
     FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
     JOIN order_items oi ON oi.order_id=o.id
     WHERE t.cafe_id=? AND o.status<>'CANCELLED'${orderRange.sql}
     GROUP BY oi.item_name ORDER BY quantity ASC,revenue ASC LIMIT 10`,
    [cafeId, ...orderRange.values]
  );
  return {products, categories, least_sold: leastSold};
}

function sumRows(rows) {
  return rows.reduce((total, row) => {
    for (const key of Object.keys(total)) total[key] += toNumber(row[key]);
    return total;
  }, {
    orders: 0, gross_sales: 0, cash: 0, upi: 0, other_collected: 0, collected_revenue: 0,
    pending_payments: 0, pending_amount: 0, rejected_payments: 0, cancelled: 0,
    verified_payments: 0, items_sold: 0, unique_customers: 0
  });
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvTimestamp(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/.test(value)) {
    return `${value.slice(0, 10)} ${value.slice(11, 19)} IST`;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23'
  }).format(date);
}

function sendError(res, error) {
  return res.status(400).json({error: error.message});
}

export function registerOrderHistoryRoutes(app, pool, staff) {
  app.get('/api/admin/order-history', ...staff, async (req, res) => {
    let filters, page, pageSize;
    try {
      filters = readFilters(req.query);
      page = readPage(req.query.page);
      pageSize = readPageSize(req.query.page_size);
    } catch (error) {
      return sendError(res, error);
    }
    const cafeId = Number(req.user.cafe_id);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({error: 'Cafe access is not configured for this account'});
    const where = orderWhere(filters, cafeId);
    try {
      const [[count]] = await pool.query(
        `SELECT COUNT(*) total FROM orders o
         JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
         LEFT JOIN bills b ON b.session_id=s.id LEFT JOIN customers c ON c.id=b.customer_id
         WHERE ${where.sql}`,
        where.values
      );
      const total = Number(count.total);
      const [rows] = await pool.query(
        `SELECT ${ORDER_FIELDS_SQL}
         FROM orders o
         JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
         LEFT JOIN bills b ON b.session_id=s.id LEFT JOIN customers c ON c.id=b.customer_id
         WHERE ${where.sql}
         ORDER BY o.created_at DESC,o.id DESC LIMIT ? OFFSET ?`,
        [...where.values, pageSize, (page - 1) * pageSize]
      );
      const orders = rows.map(orderFromRow);
      await attachItems(pool, orders);
      res.json({orders, page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize)});
    } catch (error) {
      console.error('Order history lookup failed:', error);
      res.status(500).json({error: 'Could not load order history'});
    }
  });

  app.get('/api/admin/order-history/analytics', ...staff, async (req, res) => {
    let range;
    try {
      range = readDateRange(req.query);
    } catch (error) {
      return sendError(res, error);
    }
    const cafeId = Number(req.user.cafe_id);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({error: 'Cafe access is not configured for this account'});
    try {
      const [daily, products] = await Promise.all([
        getDailyAnalytics(pool, cafeId, range),
        getProductAnalytics(pool, cafeId, range)
      ]);
      const orderRange = dateFilter('o.created_at', range);
      const [[customers]] = await pool.query(
        `SELECT COUNT(DISTINCT b.customer_id) unique_customers
         FROM orders o JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
         LEFT JOIN bills b ON b.session_id=s.id
         WHERE t.cafe_id=? AND b.customer_id IS NOT NULL${orderRange.sql}`,
        [cafeId, ...orderRange.values]
      );
      const summary = sumRows(daily);
      summary.unique_customers = Number(customers.unique_customers || 0);
      res.json({range, summary, daily, ...products});
    } catch (error) {
      console.error('Order analytics lookup failed:', error);
      res.status(500).json({error: 'Could not load order analytics'});
    }
  });

  app.get('/api/admin/order-history/export.csv', ...staff, async (req, res) => {
    let filters;
    try {
      filters = readFilters(req.query);
    } catch (error) {
      return sendError(res, error);
    }
    const cafeId = Number(req.user.cafe_id);
    if (!Number.isSafeInteger(cafeId) || cafeId < 1) return res.status(403).json({error: 'Cafe access is not configured for this account'});
    const where = orderWhere(filters, cafeId);
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (error) {
      console.error('Order history CSV export connection failed:', error);
      return res.status(500).json({error: 'Could not export order history'});
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      connection.release();
    };
    try {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="the-elevene-11-order-history.csv"');
      res.write('\uFEFF');
      res.write([
        'Order ID', 'Order Number', 'Date (Asia/Kolkata)', 'Table', 'Session ID', 'Session Code',
        'Customer', 'Mobile', 'Items', 'Item', 'Quantity', 'Unit Price', 'Line Total',
        'Order Subtotal', 'Payment Method', 'Payment Status', 'Payment Amount', 'UTR',
        'Order Status', 'Accepted By', 'Served By'
      ].map(csvCell).join(',') + '\r\n');
      const stream = connection.query(
        `SELECT ${ORDER_FIELDS_SQL},oi.item_name,oi.quantity,oi.unit_price,oi.line_total
         FROM orders o
         JOIN customer_sessions s ON s.id=o.session_id JOIN cafe_tables t ON t.id=s.table_id
         LEFT JOIN bills b ON b.session_id=s.id LEFT JOIN customers c ON c.id=b.customer_id
         LEFT JOIN order_items oi ON oi.order_id=o.id
         WHERE ${where.sql}
         ORDER BY o.created_at DESC,o.id DESC,oi.id`,
        where.values
      ).stream({highWaterMark: 32});
      res.on('close', () => {
        if (!res.writableEnded) stream.destroy();
        release();
      });
      stream.on('data', row => {
        const values = [
          row.id, row.order_number, csvTimestamp(row.created_at_ist), row.table_name, row.session_id, row.session_code,
          row.customer_name, row.customer_mobile, row.item_count, row.item_name, row.quantity, row.unit_price,
          row.line_total, row.subtotal, row.payment_method, row.payment_status, row.payment_amount, row.utr,
          row.status, row.accepted_by, row.served_by
        ];
        if (!res.write(values.map(csvCell).join(',') + '\r\n')) stream.pause();
      });
      res.on('drain', () => stream.resume());
      stream.on('end', () => { release(); res.end(); });
      stream.on('error', error => {
        release();
        console.error('Order history CSV export failed:', error);
        if (!res.headersSent) res.status(500).json({error: 'Could not export order history'});
        else res.destroy(error);
      });
    } catch (error) {
      release();
      console.error('Order history CSV export failed:', error);
      if (!res.headersSent) res.status(500).json({error: 'Could not export order history'});
      else res.destroy(error);
    }
  });
}

export const orderHistoryTestUtils = {
  isValidDate,
  nextDate,
  readDateRange,
  dateFilter,
  readFilters,
  readPage,
  readPageSize,
  mergeDailyRows,
  sumRows,
  csvCell
};
