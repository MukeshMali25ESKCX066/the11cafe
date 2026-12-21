CREATE TABLE IF NOT EXISTS cafes (
 id INT AUTO_INCREMENT PRIMARY KEY,
 cafe_name VARCHAR(150) NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
INSERT IGNORE INTO cafes(id,cafe_name) VALUES(1,'The Elevene 11 Cafe');

CREATE TABLE IF NOT EXISTS users (
 id INT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL DEFAULT 1,
 name VARCHAR(120) NOT NULL,
 email VARCHAR(190) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 role ENUM('ADMIN','MANAGER') NOT NULL,
 active TINYINT(1) NOT NULL DEFAULT 1,
 two_factor_enabled TINYINT(1) NOT NULL DEFAULT 0,
 two_factor_secret_encrypted TEXT NULL,
 two_factor_confirmed_at DATETIME NULL,
 two_factor_method VARCHAR(32) NULL,
 two_factor_last_used_step BIGINT NULL,
 token_version INT NOT NULL DEFAULT 0,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_users_cafe(cafe_id),
 CONSTRAINT fk_users_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id)
);

CREATE TABLE IF NOT EXISTS user_recovery_codes (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 code_hash CHAR(64) NOT NULL,
 used_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_user_recovery_code(user_id,code_hash),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_security_events (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 event_type VARCHAR(64) NOT NULL,
 ip_address VARCHAR(45) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_user_security_events_user_created(user_id,created_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_login_limits (
 limit_scope ENUM('PASSWORD','TWO_FACTOR') NOT NULL,
 identity_hash CHAR(64) NOT NULL,
 failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 lock_level TINYINT UNSIGNED NOT NULL DEFAULT 0,
 locked_until DATETIME NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(limit_scope,identity_hash),
 INDEX idx_auth_login_limits_locked_until(locked_until)
);

CREATE TABLE IF NOT EXISTS auth_ip_rate_limits (
 ip_hash CHAR(64) PRIMARY KEY,
 request_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
 window_started_at DATETIME NOT NULL,
 window_ends_at DATETIME NOT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_auth_ip_rate_limits_window_end(window_ends_at)
);

CREATE TABLE IF NOT EXISTS auth_attempt_audit (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NULL,
 account_hash CHAR(64) NULL,
 auth_method ENUM('PASSWORD','TWO_FACTOR','RECOVERY') NOT NULL,
 outcome ENUM('FAILED','LOCKED','SUCCESS','PENDING') NOT NULL,
 failure_reason VARCHAR(64) NULL,
 ip_address VARCHAR(45) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_auth_attempt_audit_user_created(user_id,created_at),
 INDEX idx_auth_attempt_audit_ip_created(ip_address,created_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS user_sessions (
 id CHAR(36) PRIMARY KEY,
 user_id INT NOT NULL,
 token_version INT NOT NULL,
 auth_level ENUM('password','authenticator') NOT NULL,
 device_name VARCHAR(80) NOT NULL,
 browser VARCHAR(80) NOT NULL,
 ip_address VARCHAR(45) NULL,
 last_active_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at DATETIME NOT NULL,
 revoked_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_user_sessions_active(user_id,revoked_at,expires_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_login_activity (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 auth_method ENUM('PASSWORD','TWO_FACTOR') NOT NULL,
 status ENUM('SUCCESS','FAILED','PENDING','EXPIRED') NOT NULL,
 failure_reason VARCHAR(64) NULL,
 device_name VARCHAR(80) NOT NULL,
 browser VARCHAR(80) NOT NULL,
 ip_address VARCHAR(45) NULL,
 session_id CHAR(36) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_user_login_activity_user_created(user_id,created_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS cafe_tables (
 id INT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL DEFAULT 1,
 table_name VARCHAR(60) NOT NULL UNIQUE,
 area ENUM('INDOOR','OUTDOOR') NOT NULL DEFAULT 'INDOOR',
 qr_token CHAR(48) NOT NULL UNIQUE,
 active TINYINT(1) NOT NULL DEFAULT 1,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_cafe_tables_cafe(cafe_id),
 CONSTRAINT fk_cafe_tables_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id)
);

CREATE TABLE IF NOT EXISTS menu_categories (
 id INT AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(100) NOT NULL,
 active TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS menu_items (
 id INT AUTO_INCREMENT PRIMARY KEY,
 category_id INT NULL,
 name VARCHAR(150) NOT NULL,
 description VARCHAR(500),
 price DECIMAL(10,2) NOT NULL,
 image_url VARCHAR(500),
 available TINYINT(1) NOT NULL DEFAULT 1,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (category_id) REFERENCES menu_categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS menu_import_batches (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 created_by INT NOT NULL,
 source_name VARCHAR(255) NULL,
 created_categories_json LONGTEXT NULL,
 status ENUM('IMPORTED','ROLLED_BACK') NOT NULL DEFAULT 'IMPORTED',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 rolled_back_at DATETIME NULL,
 FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS menu_import_entries (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 batch_id BIGINT NOT NULL,
 menu_item_id INT NULL,
 operation ENUM('INSERTED','UPDATED') NOT NULL,
 before_json LONGTEXT NULL,
 after_json LONGTEXT NOT NULL,
 image_path VARCHAR(500) NOT NULL,
 INDEX idx_menu_import_entries_batch(batch_id,id),
 FOREIGN KEY (batch_id) REFERENCES menu_import_batches(id) ON DELETE CASCADE,
 FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS customer_sessions (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 table_id INT NOT NULL,
 session_code CHAR(36) NOT NULL UNIQUE,
 status ENUM('ACTIVE','PAYMENT_REQUESTED','CLOSED') NOT NULL DEFAULT 'ACTIVE',
 started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 last_activity_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_extended_at DATETIME NULL,
 last_extended_by INT NULL,
 final_bill_requested_at DATETIME NULL,
 ended_at DATETIME NULL,
 closed_at DATETIME NULL,
 closed_by INT NULL,
 closure_source ENUM('AUTO','ADMIN','SUPER_ADMIN') NULL,
 close_type VARCHAR(32) NULL,
 closure_reason VARCHAR(255) NULL,
 final_bill_snapshot JSON NULL,
 FOREIGN KEY (table_id) REFERENCES cafe_tables(id),
 FOREIGN KEY (closed_by) REFERENCES users(id),
 FOREIGN KEY (last_extended_by) REFERENCES users(id)
);
CREATE INDEX idx_session_table_status ON customer_sessions(table_id,status);
CREATE INDEX idx_session_activity ON customer_sessions(status,last_activity_at);

CREATE TABLE IF NOT EXISTS session_closure_audit (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL UNIQUE,
 table_id INT NOT NULL,
 cafe_id INT NOT NULL,
 admin_id INT NOT NULL,
 close_type VARCHAR(32) NOT NULL,
 final_bill_snapshot JSON NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id),
 FOREIGN KEY (table_id) REFERENCES cafe_tables(id),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (admin_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS session_ordering_clients (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL,
 client_token CHAR(36) NOT NULL,
 first_ordered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_session_client(session_id,client_token),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customers (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 customer_name VARCHAR(150) NOT NULL,
 mobile VARCHAR(20) NOT NULL,
 address VARCHAR(500) NULL,
 notes VARCHAR(1000) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_customers_cafe_mobile(cafe_id,mobile),
 CONSTRAINT fk_customers_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id)
);

CREATE TABLE IF NOT EXISTS orders (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL,
 order_number VARCHAR(40) NOT NULL UNIQUE,
 slip_no INT UNSIGNED NOT NULL,
 client_request_id CHAR(36) NULL,
 status ENUM('NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED') NOT NULL DEFAULT 'NEW',
 estimated_minutes SMALLINT UNSIGNED NULL,
 original_estimated_minutes SMALLINT UNSIGNED NULL,
 accepted_at DATETIME NULL,
 estimated_ready_at DATETIME NULL,
 timer_paused_at DATETIME NULL,
 total_paused_seconds INT UNSIGNED NOT NULL DEFAULT 0,
 ready_at DATETIME NULL,
 served_at DATETIME NULL,
 cancel_reason VARCHAR(255) NULL,
 notes VARCHAR(500),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_orders_created_id(created_at,id),
 INDEX idx_orders_status_created(status,created_at),
 UNIQUE KEY uq_orders_session_slip_no(session_id,slip_no),
 UNIQUE KEY uq_orders_client_request_id(client_request_id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id)
);

CREATE TABLE IF NOT EXISTS order_status_history (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT NOT NULL,
 action VARCHAR(32) NOT NULL,
 old_status ENUM('NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED') NULL,
 new_status ENUM('NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED') NOT NULL,
 changed_by INT NULL,
 actor_type ENUM('CUSTOMER','STAFF','SYSTEM') NOT NULL,
 reason VARCHAR(255) NULL,
 old_estimated_minutes SMALLINT UNSIGNED NULL,
 new_estimated_minutes SMALLINT UNSIGNED NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_order_status_history_order_created(order_id,created_at),
 FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
 FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS order_items (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT NOT NULL,
 menu_item_id INT NULL,
 item_name VARCHAR(150) NOT NULL,
 unit_price DECIMAL(10,2) NOT NULL,
 quantity INT NOT NULL,
 line_total DECIMAL(10,2) NOT NULL,
 category_name_snapshot VARCHAR(100) NULL,
 INDEX idx_order_items_order_menu(order_id,menu_item_id),
 FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
 FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS order_payment_requests (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 session_id BIGINT NOT NULL,
 client_token CHAR(36) NOT NULL,
 client_request_id CHAR(36) NOT NULL,
 request_hash CHAR(64) NOT NULL,
 method ENUM('CASH','UPI') NOT NULL,
 status ENUM('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','VERIFIED','RECEIVED','REJECTED','FAILED','CANCELLED','CREDITED','NOT_REQUIRED') NOT NULL DEFAULT 'PENDING',
 reference CHAR(36) NOT NULL UNIQUE,
 customer_reference VARCHAR(255) NULL,
 amount DECIMAL(10,2) NOT NULL,
 items JSON NOT NULL,
 order_number VARCHAR(40) NULL,
 order_id BIGINT NULL UNIQUE,
 requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 submitted_at DATETIME NULL,
 verified_by INT NULL,
 verified_at DATETIME NULL,
 rejection_reason VARCHAR(255) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_order_payment_request_client_request(client_request_id),
 UNIQUE KEY uq_order_payment_requests_order_number(order_number),
 INDEX idx_order_payment_requests_cafe_status(cafe_id,status,created_at),
 INDEX idx_order_payment_requests_cafe_requested(cafe_id,requested_at,status),
 INDEX idx_order_payment_requests_session_client(session_id,client_token,created_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 FOREIGN KEY (verified_by) REFERENCES users(id),
 FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS bills (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL DEFAULT 1,
 session_id BIGINT NOT NULL UNIQUE,
 customer_id BIGINT NULL,
 subtotal DECIMAL(10,2) NOT NULL DEFAULT 0,
 tax_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
 discount DECIMAL(10,2) NOT NULL DEFAULT 0,
 grand_total DECIMAL(10,2) NOT NULL DEFAULT 0,
 payment_status ENUM('UNPAID','DUE','PARTIAL','PAID','NOT_REQUIRED') NOT NULL DEFAULT 'UNPAID',
 payment_method ENUM('CASH','UPI','CARD','OTHER') NULL,
 paid_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
 amount_due DECIMAL(10,2) NOT NULL DEFAULT 0,
 paid_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_bills_cafe_customer_status(cafe_id,customer_id,payment_status),
 INDEX idx_bills_payment_status_paid_at(payment_status,paid_at),
 CONSTRAINT fk_bills_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_bills_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id)
);

CREATE TABLE IF NOT EXISTS payment_requests (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL UNIQUE,
 method ENUM('CASH','UPI') NULL,
 status ENUM('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED','VERIFIED','REJECTED','DUE') NOT NULL DEFAULT 'AWAITING_METHOD',
 reference CHAR(36) NOT NULL UNIQUE,
 customer_reference VARCHAR(255) NULL,
 requested_at DATETIME NULL,
 verified_by INT NULL,
 verified_at DATETIME NULL,
 rejection_reason VARCHAR(255) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_payment_requests_status(status,created_at),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS staff_notifications (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 event_key VARCHAR(191) NOT NULL,
 notification_type ENUM('NEW_ORDER','BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED','ORDER_PAYMENT_REQUESTED','SESSION_END_REQUESTED','LOGIN_SECURITY_ALERT') NOT NULL,
 order_id BIGINT NULL,
 session_id BIGINT NULL,
 payment_request_id BIGINT NULL,
 order_payment_request_id BIGINT NULL,
 payload JSON NOT NULL,
 read_at DATETIME NULL,
 resolved_at DATETIME NULL,
 reminder_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
 next_reminder_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_staff_notifications_event(cafe_id,event_key),
 INDEX idx_staff_notifications_reminders(resolved_at,next_reminder_at,reminder_count),
 INDEX idx_staff_notifications_cafe_pending(cafe_id,resolved_at,created_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE SET NULL,
 FOREIGN KEY (payment_request_id) REFERENCES payment_requests(id) ON DELETE SET NULL,
 FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL DEFAULT 1,
 payment_request_id BIGINT NULL UNIQUE,
 session_id BIGINT NULL,
 customer_id BIGINT NULL,
 payment_type ENUM('SESSION','KHATA','ORDER') NOT NULL DEFAULT 'SESSION',
 idempotency_key CHAR(36) NULL,
 external_reference VARCHAR(255) NULL,
 method ENUM('CASH','UPI','CARD','OTHER') NOT NULL,
 amount DECIMAL(10,2) NOT NULL,
 reference CHAR(36) NOT NULL,
 order_payment_request_id BIGINT NULL UNIQUE,
 order_id BIGINT NULL,
 verified_by INT NOT NULL,
 verified_at DATETIME NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_payments_cafe_verified(cafe_id,verified_at,method),
 UNIQUE KEY uq_payments_cafe_idempotency(cafe_id,idempotency_key),
 CONSTRAINT fk_payments_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_payments_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
 FOREIGN KEY (payment_request_id) REFERENCES payment_requests(id),
 FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id),
 FOREIGN KEY (order_id) REFERENCES orders(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id),
 FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS customer_ledger (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 customer_id BIGINT NOT NULL,
 entry_type ENUM('BILL','PAYMENT','ADJUSTMENT') NOT NULL,
 bill_id BIGINT NULL,
 order_id BIGINT NULL,
 payment_id BIGINT NULL,
 amount DECIMAL(10,2) NOT NULL,
 description VARCHAR(500) NOT NULL,
 idempotency_key CHAR(36) NULL,
 created_by INT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_customer_ledger_cafe_bill(cafe_id,bill_id,entry_type),
 UNIQUE KEY uq_customer_ledger_cafe_idempotency(cafe_id,idempotency_key),
 INDEX idx_customer_ledger_customer_created(cafe_id,customer_id,created_at,id),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (customer_id) REFERENCES customers(id),
 FOREIGN KEY (bill_id) REFERENCES bills(id),
 FOREIGN KEY (order_id) REFERENCES orders(id),
 FOREIGN KEY (payment_id) REFERENCES payments(id),
 FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payment_proofs (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 payment_request_id BIGINT NULL,
 order_payment_request_id BIGINT NULL,
 stored_name VARCHAR(80) NOT NULL UNIQUE,
 original_name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(80) NOT NULL,
 file_size INT NOT NULL,
 uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_payment_proofs_request(payment_request_id,uploaded_at),
 INDEX idx_payment_proofs_order_request(order_payment_request_id,uploaded_at),
 FOREIGN KEY (payment_request_id) REFERENCES payment_requests(id) ON DELETE CASCADE,
 FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cafe_settings (
 setting_key VARCHAR(100) PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
INSERT IGNORE INTO cafe_settings(setting_key,setting_value) VALUES ('google_review_url','');

CREATE TABLE IF NOT EXISTS cafe_payment_settings (
 cafe_id INT PRIMARY KEY,
 upi_id VARCHAR(191) NOT NULL DEFAULT '',
 payee_name VARCHAR(70) NOT NULL DEFAULT 'The Elevene 11 Cafe',
 upi_enabled TINYINT(1) NOT NULL DEFAULT 0,
 qr_enabled TINYINT(1) NOT NULL DEFAULT 1,
 app_enabled TINYINT(1) NOT NULL DEFAULT 1,
 cash_enabled TINYINT(1) NOT NULL DEFAULT 1,
 dynamic_amount TINYINT(1) NOT NULL DEFAULT 1,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE
);
