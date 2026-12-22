import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {pool} from './db.js';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sql/schema.sql');
const sql = fs.readFileSync(file, 'utf8')
  .replace(/^\s*CREATE DATABASE.*$/gim, '')
  .replace(/^\s*USE\s+.*$/gim, '');
const statements = sql.split(';').map(s => s.trim()).filter(Boolean);

try {
  for (const statement of statements) {
    const index = statement.match(/^CREATE\s+INDEX\s+(\w+)\s+ON\s+(\w+)\s*\(([^)]+)\)$/i);
    if (index) {
      const expectedColumns = index[3].split(',').map(column => column.trim().replace(/`/g, '').toLowerCase());
      const [[existingIndex]] = await pool.query(
        'SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_used FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
        [index[2], index[1]]
      );
      if (existingIndex.columns_used) {
        const existingColumns = existingIndex.columns_used.split(',').map(column => column.toLowerCase());
        if (existingColumns.join(',') !== expectedColumns.join(',')) {
          throw new Error(`Index ${index[1]} already exists with unexpected columns`);
        }
        continue;
      }
    }
    await pool.query(statement);
  }
  await pool.query("INSERT IGNORE INTO cafes(id,cafe_name) VALUES(1,'The Elevene 11 Cafe')");
  const ensureColumn = async (table, name, definition) => {
    const [[column]] = await pool.query(
      'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
      [table, name]
    );
    if (!Number(column.count)) await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${name}\` ${definition}`);
  };
  const ensureForeignKey = async (table, name, definition) => {
    const [[constraint]] = await pool.query(
      'SELECT COUNT(*) AS count FROM information_schema.referential_constraints WHERE constraint_schema=DATABASE() AND table_name=? AND constraint_name=?',
      [table, name]
    );
    if (!Number(constraint.count)) await pool.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`${name}\` ${definition}`);
  };
  const ensureIndex = async (table, name, definition) => {
    const [[index]] = await pool.query(
      'SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
      [table, name]
    );
    if (!Number(index.count)) await pool.query(`ALTER TABLE \`${table}\` ADD ${definition}`);
  };
  await ensureColumn('survey_settings', 'after_order_acceptance', 'TINYINT(1) NOT NULL DEFAULT 1');
  await ensureColumn('survey_settings', 'homepage_feedback_type', "ENUM('GOOGLE_REVIEW','SURVEY') NOT NULL DEFAULT 'GOOGLE_REVIEW'");
  await ensureColumn('survey_settings', 'homepage_survey_id', 'BIGINT NULL');
  await ensureColumn('survey_settings', 'homepage_published_at', 'DATETIME NULL');
  await ensureColumn('survey_settings', 'homepage_published_by', 'INT NULL');
  await ensureIndex('survey_settings', 'idx_survey_settings_homepage_survey', 'INDEX idx_survey_settings_homepage_survey(homepage_survey_id)');
  await ensureForeignKey(
    'survey_settings',
    'fk_survey_settings_homepage_survey',
    'FOREIGN KEY (homepage_survey_id) REFERENCES surveys(id) ON DELETE SET NULL'
  );
  await ensureForeignKey(
    'survey_settings',
    'fk_survey_settings_homepage_publisher',
    'FOREIGN KEY (homepage_published_by) REFERENCES users(id) ON DELETE SET NULL'
  );
  await ensureColumn('customer_order_experiences', 'feedback_config', 'JSON NULL');
  await ensureColumn('survey_responses', 'trigger_type', 'VARCHAR(40) NULL');
  await ensureColumn('google_review_clicks', 'order_id', 'BIGINT NULL');
  await ensureIndex('google_review_clicks', 'uq_google_review_click_order', 'UNIQUE KEY uq_google_review_click_order(order_id)');
  await ensureForeignKey(
    'google_review_clicks',
    'fk_google_review_clicks_order',
    'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL'
  );
  const [[sessionResponseIndex]] = await pool.query(
    'SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
    ['survey_responses', 'uq_survey_response_session']
  );
  if (Number(sessionResponseIndex.count)) {
    await pool.query('ALTER TABLE survey_responses DROP INDEX uq_survey_response_session');
  }
  await ensureIndex('survey_responses', 'uq_survey_response_order', 'UNIQUE KEY uq_survey_response_order(survey_id,order_id)');
  await pool.query(
    `INSERT IGNORE INTO survey_response_session_submissions(survey_id,session_id,response_id)
     SELECT survey_id,session_id,MIN(id) FROM survey_responses
     WHERE session_id IS NOT NULL AND (trigger_type IS NULL OR trigger_type<>'AFTER_ORDER_ACCEPTANCE')
     GROUP BY survey_id,session_id`
  );
  await ensureColumn('user_login_activity', 'failure_reason', 'VARCHAR(64) NULL');
  await pool.query(
    "ALTER TABLE staff_notifications MODIFY COLUMN notification_type ENUM('NEW_ORDER','BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED','ORDER_PAYMENT_REQUESTED','SESSION_END_REQUESTED','LOGIN_SECURITY_ALERT') NOT NULL"
  );
  await ensureColumn('staff_notifications', 'order_payment_request_id', 'BIGINT NULL');
  await ensureForeignKey(
    'staff_notifications',
    'fk_staff_notifications_order_payment_request',
    'FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE SET NULL'
  );
  await ensureColumn('staff_notifications', 'reminder_count', 'TINYINT UNSIGNED NOT NULL DEFAULT 0');
  await ensureColumn('staff_notifications', 'next_reminder_at', 'DATETIME NULL');
  await ensureIndex('staff_notifications', 'idx_staff_notifications_reminders', 'INDEX idx_staff_notifications_reminders(resolved_at,next_reminder_at,reminder_count)');
  await ensureColumn('payment_requests', 'customer_reference', 'VARCHAR(255) NULL');
  await ensureColumn('customer_sessions', 'final_bill_requested_at', 'DATETIME NULL');
  await ensureColumn('customer_sessions', 'closure_source', "ENUM('AUTO','ADMIN','SUPER_ADMIN') NULL");
  await ensureColumn('customer_sessions', 'closure_reason', 'VARCHAR(255) NULL');
  await ensureColumn('customer_sessions', 'close_type', "ENUM('ADMIN_MANUAL','SUPER_ADMIN_FORCE','ZERO_AMOUNT') NULL");
  await ensureColumn('customer_sessions', 'final_bill_snapshot', 'JSON NULL');
  await pool.query(
    "UPDATE customer_sessions SET final_bill_requested_at=started_at WHERE status='PAYMENT_REQUESTED' AND final_bill_requested_at IS NULL"
  );
  await ensureColumn('order_payment_requests', 'order_number', 'VARCHAR(40) NULL');
  await ensureColumn('order_payment_requests', 'checkout_id', 'CHAR(36) NULL');
  await ensureColumn('order_payment_requests', 'cancelled_at', 'DATETIME NULL');
  await ensureColumn('order_payment_requests', 'late_payment_at', 'DATETIME NULL');
  await ensureColumn('order_payment_requests', 'billing_snapshot', 'JSON NULL');
  await ensureColumn('order_payment_requests', 'table_id', 'INT NULL');
  await pool.query(
    `UPDATE order_payment_requests opr
     JOIN customer_sessions s ON s.id=opr.session_id
     SET opr.table_id=s.table_id WHERE opr.table_id IS NULL`
  );
  await pool.query('ALTER TABLE order_payment_requests MODIFY COLUMN table_id INT NOT NULL');
  await pool.query('ALTER TABLE order_payment_requests MODIFY COLUMN session_id BIGINT NULL');
  await ensureForeignKey(
    'order_payment_requests',
    'fk_order_payment_requests_table',
    'FOREIGN KEY (table_id) REFERENCES cafe_tables(id)'
  );
  await ensureIndex(
    'order_payment_requests',
    'idx_order_payment_requests_table_client',
    'INDEX idx_order_payment_requests_table_client(table_id,client_token,created_at)'
  );
  await ensureIndex('order_payment_requests', 'uq_order_payment_requests_checkout_active', 'UNIQUE KEY uq_order_payment_requests_checkout_active(checkout_id)');
  await ensureIndex('order_payment_requests', 'uq_order_payment_requests_order_number', 'UNIQUE KEY uq_order_payment_requests_order_number(order_number)');
  await ensureIndex('order_payment_requests', 'idx_order_payment_requests_cafe_status', 'INDEX idx_order_payment_requests_cafe_status(cafe_id,status,created_at)');
  await ensureIndex('order_payment_requests', 'idx_order_payment_requests_cafe_requested', 'INDEX idx_order_payment_requests_cafe_requested(cafe_id,requested_at,status)');
  await pool.query(
    "ALTER TABLE order_payment_requests MODIFY COLUMN method ENUM('CASH','UPI','KHATA') NOT NULL"
  );
  await pool.query(
    "ALTER TABLE order_payment_requests MODIFY COLUMN status ENUM('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','VERIFIED','RECEIVED','KHATA_APPROVED','REJECTED','FAILED','CANCELLED','LATE_PAYMENT_REVIEW','EXPIRED','NO_PAYMENT_REQUIRED') NOT NULL DEFAULT 'PENDING'"
  );
  await pool.query('ALTER TABLE order_payment_method_history MODIFY COLUMN session_id BIGINT NULL');
  await pool.query(
    "ALTER TABLE order_payment_method_history MODIFY COLUMN previous_method ENUM('CASH','UPI','KHATA') NOT NULL, MODIFY COLUMN next_method ENUM('CASH','UPI','KHATA') NOT NULL, MODIFY COLUMN previous_status ENUM('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','VERIFIED','RECEIVED','KHATA_APPROVED','REJECTED','FAILED','CANCELLED','LATE_PAYMENT_REVIEW','EXPIRED') NOT NULL"
  );
  await pool.query(
    "UPDATE order_payment_requests SET status='NO_PAYMENT_REQUIRED' WHERE amount<=0 AND order_id IS NOT NULL AND status IN ('PENDING','SUBMITTED','VERIFYING','CASH_PENDING')"
  );
  await pool.query(
    "UPDATE order_payment_requests SET status='CASH_PENDING' WHERE method='CASH' AND status='SUBMITTED'"
  );
  await pool.query(
    'UPDATE staff_notifications SET next_reminder_at=DATE_ADD(NOW(),INTERVAL 30 SECOND) WHERE resolved_at IS NULL AND next_reminder_at IS NULL AND reminder_count<3'
  );
  await ensureColumn('cafe_tables', 'area', "ENUM('INDOOR','OUTDOOR') NOT NULL DEFAULT 'INDOOR'");
  await ensureColumn('cafe_tables', 'cafe_id', 'INT NOT NULL DEFAULT 1');
  await ensureIndex('cafe_tables', 'idx_cafe_tables_cafe', 'INDEX idx_cafe_tables_cafe(cafe_id)');
  await ensureForeignKey('cafe_tables', 'fk_cafe_tables_cafe', 'FOREIGN KEY (cafe_id) REFERENCES cafes(id)');
  const userColumns = [
    ['cafe_id', 'INT NOT NULL DEFAULT 1'],
    ['two_factor_enabled', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ['two_factor_secret_encrypted', 'TEXT NULL'],
    ['two_factor_confirmed_at', 'DATETIME NULL'],
    ['two_factor_method', 'VARCHAR(32) NULL'],
    ['two_factor_last_used_step', 'BIGINT NULL'],
    ['token_version', 'INT NOT NULL DEFAULT 0']
  ];
  for (const [name, definition] of userColumns) {
    await ensureColumn('users', name, definition);
  }
  await ensureForeignKey('users', 'fk_users_cafe', 'FOREIGN KEY (cafe_id) REFERENCES cafes(id)');
  await ensureColumn('bills', 'cafe_id', 'INT NOT NULL DEFAULT 1');
  await ensureColumn('bills', 'customer_id', 'BIGINT NULL');
  await ensureColumn('bills', 'amount_due', 'DECIMAL(10,2) NOT NULL DEFAULT 0');
  await pool.query("ALTER TABLE bills MODIFY COLUMN payment_status ENUM('UNPAID','DUE','PARTIAL','PAID','NOT_REQUIRED') NOT NULL DEFAULT 'UNPAID'");
  await pool.query(
    'UPDATE bills SET amount_due=GREATEST(grand_total-paid_amount,0) WHERE amount_due=0 AND payment_status IN (\'UNPAID\',\'DUE\',\'PARTIAL\')'
  );
  await ensureForeignKey('bills', 'fk_bills_cafe', 'FOREIGN KEY (cafe_id) REFERENCES cafes(id)');
  await ensureForeignKey('bills', 'fk_bills_customer', 'FOREIGN KEY (customer_id) REFERENCES customers(id)');
  await ensureColumn('payments', 'cafe_id', 'INT NOT NULL DEFAULT 1');
  await ensureColumn('payments', 'customer_id', 'BIGINT NULL');
  await ensureColumn('payments', 'payment_type', "ENUM('SESSION','KHATA','ORDER') NOT NULL DEFAULT 'SESSION'");
  await ensureColumn('payments', 'idempotency_key', 'CHAR(36) NULL');
  await ensureColumn('payments', 'external_reference', 'VARCHAR(255) NULL');
  await ensureColumn('payments', 'order_payment_request_id', 'BIGINT NULL');
  await ensureColumn('payments', 'order_id', 'BIGINT NULL');
  await pool.query("ALTER TABLE payments MODIFY COLUMN payment_type ENUM('SESSION','KHATA','ORDER') NOT NULL DEFAULT 'SESSION'");
  await pool.query("ALTER TABLE payments MODIFY COLUMN payment_request_id BIGINT NULL");
  await pool.query("ALTER TABLE payments MODIFY COLUMN session_id BIGINT NULL");
  await pool.query("ALTER TABLE payments MODIFY COLUMN method ENUM('CASH','UPI','CARD','OTHER') NOT NULL");
  await ensureForeignKey('payments', 'fk_payments_cafe', 'FOREIGN KEY (cafe_id) REFERENCES cafes(id)');
  await ensureForeignKey('payments', 'fk_payments_customer', 'FOREIGN KEY (customer_id) REFERENCES customers(id)');
  await ensureForeignKey('payments', 'fk_payments_order_payment_request', 'FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id)');
  await ensureForeignKey('payments', 'fk_payments_order', 'FOREIGN KEY (order_id) REFERENCES orders(id)');
  await ensureIndex('bills', 'idx_bills_cafe_customer_status', 'INDEX idx_bills_cafe_customer_status(cafe_id,customer_id,payment_status)');
  await ensureIndex('bills', 'idx_bills_payment_status_paid_at', 'INDEX idx_bills_payment_status_paid_at(payment_status,paid_at)');
  await ensureIndex('payments', 'uq_payments_cafe_idempotency', 'UNIQUE KEY uq_payments_cafe_idempotency(cafe_id,idempotency_key)');
  await ensureIndex('payments', 'uq_payments_order_payment_request', 'UNIQUE KEY uq_payments_order_payment_request(order_payment_request_id)');
  await ensureIndex('payments', 'idx_payments_cafe_verified', 'INDEX idx_payments_cafe_verified(cafe_id,verified_at,method)');
  await pool.query("ALTER TABLE payment_proofs MODIFY COLUMN payment_request_id BIGINT NULL");
  await ensureColumn('payment_proofs', 'order_payment_request_id', 'BIGINT NULL');
  await ensureIndex('payment_proofs', 'idx_payment_proofs_order_request', 'INDEX idx_payment_proofs_order_request(order_payment_request_id,uploaded_at)');
  await ensureForeignKey('payment_proofs', 'fk_payment_proofs_order_request', 'FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE CASCADE');
  await pool.query("ALTER TABLE payment_requests MODIFY COLUMN status ENUM('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED','VERIFIED','REJECTED','DUE') NOT NULL DEFAULT 'AWAITING_METHOD'");
  const [[requestIdColumn]] = await pool.query(
    'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
    ['orders', 'client_request_id']
  );
  if (!Number(requestIdColumn.count)) {
    await pool.query('ALTER TABLE orders ADD COLUMN client_request_id CHAR(36) NULL');
  }
  const [[requestIdIndex]] = await pool.query(
    'SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
    ['orders', 'uq_orders_client_request_id']
  );
  if (!Number(requestIdIndex.count)) {
    await pool.query('ALTER TABLE orders ADD UNIQUE KEY uq_orders_client_request_id(client_request_id)');
  }
  const orderColumns = [
    ['slip_no', 'INT UNSIGNED NULL'],
    ['estimated_minutes', 'SMALLINT UNSIGNED NULL'],
    ['estimated_seconds', 'TINYINT UNSIGNED NOT NULL DEFAULT 0'],
    ['accepted_at', 'DATETIME NULL'],
    ['estimated_ready_at', 'DATETIME NULL'],
    ['timer_paused_at', 'DATETIME NULL'],
    ['total_paused_seconds', 'INT UNSIGNED NOT NULL DEFAULT 0'],
    ['ready_at', 'DATETIME NULL'],
    ['served_at', 'DATETIME NULL'],
    ['cancel_reason', 'VARCHAR(255) NULL']
  ];
  for (const [name, definition] of orderColumns) {
    const [[column]] = await pool.query(
      'SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
      ['orders', name]
    );
    if (!Number(column.count)) {
      await pool.query(`ALTER TABLE orders ADD COLUMN \`${name}\` ${definition}`);
    }
    await ensureIndex('orders', 'idx_orders_created_id', 'INDEX idx_orders_created_id(created_at,id)');
    await ensureIndex('orders', 'idx_orders_status_created', 'INDEX idx_orders_status_created(status,created_at)');
    await ensureColumn('order_items', 'category_name_snapshot', 'VARCHAR(100) NULL');
    await ensureIndex('order_items', 'idx_order_items_order_menu', 'INDEX idx_order_items_order_menu(order_id,menu_item_id)');
  }
  const [orders] = await pool.query('SELECT id,session_id,slip_no FROM orders ORDER BY session_id,created_at,id');
  let currentSessionId = null;
  let nextSlipNumber = 1;
  let usedSlipNumbers = new Set();
  for (const order of orders) {
    if (order.session_id !== currentSessionId) {
      currentSessionId = order.session_id;
      nextSlipNumber = 1;
      usedSlipNumbers = new Set();
    }
    if (order.slip_no === null) {
      while (usedSlipNumbers.has(nextSlipNumber)) nextSlipNumber += 1;
      await pool.query('UPDATE orders SET slip_no=? WHERE id=?', [nextSlipNumber, order.id]);
      usedSlipNumbers.add(nextSlipNumber);
      nextSlipNumber += 1;
    } else {
      const slipNumber = Number(order.slip_no);
      usedSlipNumbers.add(slipNumber);
      nextSlipNumber = Math.max(nextSlipNumber, slipNumber + 1);
    }
  }
  const [[slipColumn]] = await pool.query(
    'SELECT IS_NULLABLE FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
    ['orders', 'slip_no']
  );
  if (slipColumn.IS_NULLABLE === 'YES') {
    await pool.query('ALTER TABLE orders MODIFY COLUMN slip_no INT UNSIGNED NOT NULL');
  }
  const [[slipIndex]] = await pool.query(
    'SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_used FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
    ['orders', 'uq_orders_session_slip_no']
  );
  if (slipIndex.columns_used && slipIndex.columns_used !== 'session_id,slip_no') {
    throw new Error('uq_orders_session_slip_no already exists with unexpected columns');
  }
  if (!slipIndex.columns_used) {
    await pool.query('ALTER TABLE orders ADD UNIQUE KEY uq_orders_session_slip_no(session_id,slip_no)');
  }
  await pool.query(
    `INSERT INTO payment_requests(session_id,status,reference,requested_at)
     SELECT s.id,'AWAITING_METHOD',UUID(),NOW()
     FROM customer_sessions s LEFT JOIN payment_requests p ON p.session_id=s.id
     WHERE s.status='PAYMENT_REQUESTED' AND p.id IS NULL`
  );
  console.log(`Migration complete: ${statements.length} statements ran.`);
} finally {
  await pool.end();
}
