CREATE TABLE IF NOT EXISTS users (
 id INT AUTO_INCREMENT PRIMARY KEY,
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
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
 table_name VARCHAR(60) NOT NULL UNIQUE,
 qr_token CHAR(48) NOT NULL UNIQUE,
 active TINYINT(1) NOT NULL DEFAULT 1,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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

CREATE TABLE IF NOT EXISTS customer_sessions (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 table_id INT NOT NULL,
 session_code CHAR(36) NOT NULL UNIQUE,
 status ENUM('ACTIVE','PAYMENT_REQUESTED','CLOSED') NOT NULL DEFAULT 'ACTIVE',
 started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 ended_at DATETIME NULL,
 closed_by INT NULL,
 FOREIGN KEY (table_id) REFERENCES cafe_tables(id),
 FOREIGN KEY (closed_by) REFERENCES users(id)
);
CREATE INDEX idx_session_table_status ON customer_sessions(table_id,status);

CREATE TABLE IF NOT EXISTS session_ordering_clients (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL,
 client_token CHAR(36) NOT NULL,
 first_ordered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_session_client(session_id,client_token),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL,
 order_number VARCHAR(40) NOT NULL UNIQUE,
 client_request_id CHAR(36) NULL,
 status ENUM('NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED') NOT NULL DEFAULT 'NEW',
 notes VARCHAR(500),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_orders_client_request_id(client_request_id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id)
);

CREATE TABLE IF NOT EXISTS order_items (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 order_id BIGINT NOT NULL,
 menu_item_id INT NULL,
 item_name VARCHAR(150) NOT NULL,
 unit_price DECIMAL(10,2) NOT NULL,
 quantity INT NOT NULL,
 line_total DECIMAL(10,2) NOT NULL,
 FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
 FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bills (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL UNIQUE,
 subtotal DECIMAL(10,2) NOT NULL DEFAULT 0,
 tax_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
 discount DECIMAL(10,2) NOT NULL DEFAULT 0,
 grand_total DECIMAL(10,2) NOT NULL DEFAULT 0,
 payment_status ENUM('UNPAID','PAID') NOT NULL DEFAULT 'UNPAID',
 payment_method ENUM('CASH','UPI','CARD','OTHER') NULL,
 paid_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
 paid_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id)
);

CREATE TABLE IF NOT EXISTS payment_requests (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 session_id BIGINT NOT NULL UNIQUE,
 method ENUM('CASH','UPI') NULL,
 status ENUM('AWAITING_METHOD','REQUESTED','PROOF_UPLOADED','VERIFIED','REJECTED') NOT NULL DEFAULT 'AWAITING_METHOD',
 reference CHAR(36) NOT NULL UNIQUE,
 requested_at DATETIME NULL,
 verified_by INT NULL,
 verified_at DATETIME NULL,
 rejection_reason VARCHAR(255) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_payment_requests_status(status,created_at),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payments (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 payment_request_id BIGINT NOT NULL UNIQUE,
 session_id BIGINT NOT NULL,
 method ENUM('CASH','UPI') NOT NULL,
 amount DECIMAL(10,2) NOT NULL,
 reference CHAR(36) NOT NULL,
 verified_by INT NOT NULL,
 verified_at DATETIME NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (payment_request_id) REFERENCES payment_requests(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id),
 FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payment_proofs (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 payment_request_id BIGINT NOT NULL,
 stored_name VARCHAR(80) NOT NULL UNIQUE,
 original_name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(80) NOT NULL,
 file_size INT NOT NULL,
 uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_payment_proofs_request(payment_request_id,uploaded_at),
 FOREIGN KEY (payment_request_id) REFERENCES payment_requests(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cafe_settings (
 setting_key VARCHAR(100) PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
INSERT IGNORE INTO cafe_settings(setting_key,setting_value) VALUES ('google_review_url','');
