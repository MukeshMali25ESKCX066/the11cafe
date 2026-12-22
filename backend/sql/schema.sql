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
 final_bill_requested_at DATETIME NULL,
 ended_at DATETIME NULL,
 closed_by INT NULL,
 closure_source ENUM('AUTO','ADMIN','SUPER_ADMIN') NULL,
 closure_reason VARCHAR(255) NULL,
 close_type ENUM('ADMIN_MANUAL','SUPER_ADMIN_FORCE','ZERO_AMOUNT') NULL,
 final_bill_snapshot JSON NULL,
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
 estimated_seconds TINYINT UNSIGNED NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS customer_order_experiences (
 order_id BIGINT PRIMARY KEY,
 session_id BIGINT NOT NULL,
 client_token CHAR(36) NULL,
 confirmation_started_at DATETIME(3) NULL,
 confirmation_dismissed_at DATETIME(3) NULL,
 feedback_status ENUM('NOT_STARTED','OPENED','COMPLETED','SKIPPED','UNAVAILABLE') NOT NULL DEFAULT 'NOT_STARTED',
 feedback_config JSON NULL,
 feedback_started_at DATETIME(3) NULL,
 feedback_completed_at DATETIME(3) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_order_experience_session(session_id,order_id),
 INDEX idx_order_experience_feedback(session_id,feedback_status),
 CONSTRAINT fk_order_experience_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
 CONSTRAINT fk_order_experience_session FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_payment_requests (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 table_id INT NOT NULL,
 session_id BIGINT NULL,
 checkout_id CHAR(36) NULL,
 client_token CHAR(36) NOT NULL,
 client_request_id CHAR(36) NOT NULL,
 request_hash CHAR(64) NOT NULL,
 method ENUM('CASH','UPI','KHATA') NOT NULL,
 status ENUM('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','VERIFIED','RECEIVED','KHATA_APPROVED','REJECTED','FAILED','CANCELLED','LATE_PAYMENT_REVIEW','EXPIRED','NO_PAYMENT_REQUIRED') NOT NULL DEFAULT 'PENDING',
 reference CHAR(36) NOT NULL UNIQUE,
 customer_reference VARCHAR(255) NULL,
 amount DECIMAL(10,2) NOT NULL,
 items JSON NOT NULL,
 billing_snapshot JSON NULL,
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
 INDEX idx_order_payment_requests_table_client(table_id,client_token,created_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (table_id) REFERENCES cafe_tables(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 FOREIGN KEY (verified_by) REFERENCES users(id),
 FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS order_payment_method_history (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 order_payment_request_id BIGINT NOT NULL,
 session_id BIGINT NULL,
 previous_method ENUM('CASH','UPI','KHATA') NOT NULL,
 next_method ENUM('CASH','UPI','KHATA') NOT NULL,
 previous_status ENUM('PENDING','SUBMITTED','VERIFYING','CASH_PENDING','KHATA_PENDING','VERIFIED','RECEIVED','KHATA_APPROVED','REJECTED','FAILED','CANCELLED','LATE_PAYMENT_REVIEW','EXPIRED') NOT NULL,
 previous_reference CHAR(36) NOT NULL,
 previous_customer_reference VARCHAR(255) NULL,
 previous_submitted_at DATETIME NULL,
 previous_cancelled_at DATETIME NULL,
 change_reason VARCHAR(100) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_order_payment_method_history_request(order_payment_request_id,created_at,id),
 INDEX idx_order_payment_method_history_session(session_id,created_at),
 FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE CASCADE,
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS session_action_audit (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 session_id BIGINT NOT NULL,
 action ENUM('ADMIN_MANUAL_CLOSE','FORCE_CLOSE','EXTEND','INACTIVITY_WARNING','CANCEL_UPI_ATTEMPT','LATE_PAYMENT_REVIEW') NOT NULL,
 actor_type ENUM('ADMIN','SUPER_ADMIN','SYSTEM') NOT NULL,
 actor_id INT NULL,
 reason VARCHAR(255) NULL,
 metadata JSON NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_session_action_audit_session_created(session_id,created_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id),
 FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS cafe_settings (
 setting_key VARCHAR(100) PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
INSERT IGNORE INTO cafe_settings(setting_key,setting_value) VALUES ('google_review_url','');

CREATE TABLE IF NOT EXISTS surveys (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 public_token CHAR(36) NOT NULL UNIQUE,
 title VARCHAR(180) NOT NULL,
 description VARCHAR(1000) NOT NULL DEFAULT '',
 welcome_message VARCHAR(500) NOT NULL DEFAULT '',
 thank_you_message VARCHAR(500) NOT NULL DEFAULT '',
 logo_url VARCHAR(500) NULL,
 starts_on DATETIME NULL,
 ends_on DATETIME NULL,
 status ENUM('DRAFT','PUBLISHED','PAUSED','COMPLETED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
 background_theme VARCHAR(32) NOT NULL DEFAULT 'mint',
 primary_color CHAR(7) NOT NULL DEFAULT '#08764f',
 submit_button_text VARCHAR(60) NOT NULL DEFAULT 'Submit Feedback',
 created_by INT NULL,
 published_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_surveys_cafe_status(cafe_id,status,updated_at),
 CONSTRAINT fk_surveys_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_surveys_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS survey_questions (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 survey_id BIGINT NOT NULL,
 question_order INT UNSIGNED NOT NULL,
 title VARCHAR(300) NOT NULL,
 description VARCHAR(1000) NOT NULL DEFAULT '',
 question_type ENUM('STAR_RATING_5','STAR_RATING_10','EMOJI_RATING','SHORT_TEXT','LONG_TEXT','SINGLE_CHOICE','MULTIPLE_CHOICE','YES_NO','DROPDOWN','NUMBER','RECOMMENDATION') NOT NULL,
 is_required TINYINT(1) NOT NULL DEFAULT 0,
 allow_other TINYINT(1) NOT NULL DEFAULT 0,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_survey_questions_order(survey_id,question_order,id),
 CONSTRAINT fk_survey_questions_survey FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS survey_question_options (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 question_id BIGINT NOT NULL,
 option_order INT UNSIGNED NOT NULL,
 option_text VARCHAR(200) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_survey_question_options_order(question_id,option_order,id),
 CONSTRAINT fk_survey_question_options_question FOREIGN KEY (question_id) REFERENCES survey_questions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS survey_responses (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 survey_id BIGINT NOT NULL,
 cafe_id INT NOT NULL,
 response_token CHAR(36) NOT NULL,
 session_id BIGINT NULL,
 table_id INT NULL,
 order_id BIGINT NULL,
 trigger_type VARCHAR(40) NULL,
 overall_rating DECIMAL(4,2) NULL,
 internal_note VARCHAR(2000) NOT NULL DEFAULT '',
 public_comment VARCHAR(1000) NULL,
 public_comment_approved TINYINT(1) NOT NULL DEFAULT 0,
 public_comment_approved_at DATETIME NULL,
 public_comment_approved_by INT NULL,
 submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_survey_response_token(survey_id,response_token),
 UNIQUE KEY uq_survey_response_order(survey_id,order_id),
 INDEX idx_survey_responses_cafe_date(cafe_id,submitted_at),
 INDEX idx_survey_responses_survey_date(survey_id,submitted_at),
 INDEX idx_survey_responses_public_comment(survey_id,public_comment_approved,submitted_at),
 CONSTRAINT fk_survey_responses_survey FOREIGN KEY (survey_id) REFERENCES surveys(id),
 CONSTRAINT fk_survey_responses_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_survey_responses_comment_approver FOREIGN KEY (public_comment_approved_by) REFERENCES users(id) ON DELETE SET NULL,
 CONSTRAINT fk_survey_responses_session FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE SET NULL,
 CONSTRAINT fk_survey_responses_table FOREIGN KEY (table_id) REFERENCES cafe_tables(id) ON DELETE SET NULL,
 CONSTRAINT fk_survey_responses_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS survey_response_session_submissions (
 survey_id BIGINT NOT NULL,
 session_id BIGINT NOT NULL,
 response_id BIGINT NOT NULL,
 submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (survey_id,session_id),
 UNIQUE KEY uq_survey_session_response(response_id),
 CONSTRAINT fk_survey_session_submission_survey FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE,
 CONSTRAINT fk_survey_session_submission_session FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 CONSTRAINT fk_survey_session_submission_response FOREIGN KEY (response_id) REFERENCES survey_responses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS survey_answers (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 response_id BIGINT NOT NULL,
 question_id BIGINT NULL,
 question_title VARCHAR(300) NOT NULL,
 question_type VARCHAR(40) NOT NULL,
 answer_json JSON NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_survey_answers_response(response_id,id),
 INDEX idx_survey_answers_question(question_id),
 CONSTRAINT fk_survey_answers_response FOREIGN KEY (response_id) REFERENCES survey_responses(id) ON DELETE CASCADE,
 CONSTRAINT fk_survey_answers_question FOREIGN KEY (question_id) REFERENCES survey_questions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS survey_settings (
 cafe_id INT PRIMARY KEY,
 feedback_mode ENUM('GOOGLE_REVIEW','CUSTOM_SURVEY') NOT NULL DEFAULT 'GOOGLE_REVIEW',
 feedback_enabled TINYINT(1) NOT NULL DEFAULT 1,
 selected_survey_id BIGINT NULL,
 google_review_enabled TINYINT(1) NOT NULL DEFAULT 1,
 google_review_url VARCHAR(2048) NOT NULL DEFAULT '',
 invitation_text VARCHAR(500) NOT NULL DEFAULT 'We appreciate you choosing The Elevene 11 Cafe.',
 after_order_acceptance TINYINT(1) NOT NULL DEFAULT 1,
 after_order_delivery TINYINT(1) NOT NULL DEFAULT 0,
 after_final_bill TINYINT(1) NOT NULL DEFAULT 0,
 after_session_closure TINYINT(1) NOT NULL DEFAULT 1,
 through_table_qr TINYINT(1) NOT NULL DEFAULT 0,
 through_direct_link TINYINT(1) NOT NULL DEFAULT 1,
 homepage_feedback_type ENUM('GOOGLE_REVIEW','SURVEY') NOT NULL DEFAULT 'GOOGLE_REVIEW',
 homepage_survey_id BIGINT NULL,
 homepage_published_at DATETIME NULL,
 homepage_published_by INT NULL,
 homepage_survey_limit TINYINT UNSIGNED NOT NULL DEFAULT 6,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX idx_survey_settings_homepage_survey(homepage_survey_id),
 CONSTRAINT fk_survey_settings_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_survey_settings_selected FOREIGN KEY (selected_survey_id) REFERENCES surveys(id) ON DELETE SET NULL,
 CONSTRAINT fk_survey_settings_homepage_survey FOREIGN KEY (homepage_survey_id) REFERENCES surveys(id) ON DELETE SET NULL,
 CONSTRAINT fk_survey_settings_homepage_publisher FOREIGN KEY (homepage_published_by) REFERENCES users(id) ON DELETE SET NULL
);
INSERT IGNORE INTO survey_settings(cafe_id) SELECT id FROM cafes;

CREATE TABLE IF NOT EXISTS homepage_survey_publications (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 survey_id BIGINT NOT NULL,
 display_order INT UNSIGNED NOT NULL DEFAULT 1,
 is_published TINYINT(1) NOT NULL DEFAULT 1,
 is_visible TINYINT(1) NOT NULL DEFAULT 1,
 show_response_count TINYINT(1) NOT NULL DEFAULT 1,
 show_average_rating TINYINT(1) NOT NULL DEFAULT 1,
 show_question_charts TINYINT(1) NOT NULL DEFAULT 1,
 show_satisfaction_percent TINYINT(1) NOT NULL DEFAULT 1,
 show_approved_comments TINYINT(1) NOT NULL DEFAULT 0,
 published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 published_by INT NULL,
 unpublished_at DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_homepage_survey_publication(cafe_id,survey_id),
 INDEX idx_homepage_survey_publications_order(cafe_id,is_published,is_visible,display_order),
 CONSTRAINT fk_homepage_survey_publications_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE,
 CONSTRAINT fk_homepage_survey_publications_survey FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE,
 CONSTRAINT fk_homepage_survey_publications_publisher FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS google_review_clicks (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 session_id BIGINT NULL,
 order_id BIGINT NULL,
 clicked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_google_review_click_order(order_id),
 INDEX idx_google_review_clicks_cafe_date(cafe_id,clicked_at),
 CONSTRAINT fk_google_review_clicks_cafe FOREIGN KEY (cafe_id) REFERENCES cafes(id),
 CONSTRAINT fk_google_review_clicks_session FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE SET NULL,
 CONSTRAINT fk_google_review_clicks_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);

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

CREATE TABLE IF NOT EXISTS billing_config_versions (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 version_number INT UNSIGNED NOT NULL,
 config JSON NOT NULL,
 created_by INT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_billing_config_cafe_version(cafe_id,version_number),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE,
 FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS billing_tax_rules (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 name VARCHAR(100) NOT NULL,
 type ENUM('GST','VAT','OTHER') NOT NULL DEFAULT 'GST',
 rate_bps INT UNSIGNED NOT NULL DEFAULT 0,
 components JSON NOT NULL,
 scope_type ENUM('ALL','CATEGORY','PRODUCT') NOT NULL DEFAULT 'ALL',
 scope_id INT NULL,
 tax_inclusive TINYINT(1) NOT NULL DEFAULT 0,
 effective_from DATE NOT NULL,
 active TINYINT(1) NOT NULL DEFAULT 1,
 used_before TINYINT(1) NOT NULL DEFAULT 0,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_billing_tax_rule_name(cafe_id,name,effective_from),
 INDEX idx_billing_tax_rule_lookup(cafe_id,active,effective_from),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS billing_tax_mappings (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 target_type ENUM('CATEGORY','PRODUCT') NOT NULL,
 target_id INT NOT NULL,
 tax_rule_id BIGINT NULL,
 mapping_mode ENUM('INHERIT','RULE','NO_TAX') NOT NULL DEFAULT 'INHERIT',
 updated_by INT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_billing_tax_mapping(cafe_id,target_type,target_id),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE,
 FOREIGN KEY (tax_rule_id) REFERENCES billing_tax_rules(id) ON DELETE SET NULL,
 FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS billing_discounts (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 name VARCHAR(120) NOT NULL,
 discount_type ENUM('PERCENT','FIXED') NOT NULL,
 scope_type ENUM('ALL','CATEGORY','PRODUCT') NOT NULL DEFAULT 'ALL',
 scope_id INT NULL,
 value_bps_or_paise BIGINT NOT NULL,
 coupon_code VARCHAR(50) NULL,
 min_cart_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
 max_discount_paise BIGINT UNSIGNED NULL,
 start_at DATETIME NULL,
 end_at DATETIME NULL,
 total_usage_limit INT UNSIGNED NULL,
 per_customer_usage_limit INT UNSIGNED NULL,
 usage_count INT UNSIGNED NOT NULL DEFAULT 0,
 active TINYINT(1) NOT NULL DEFAULT 1,
 used_before TINYINT(1) NOT NULL DEFAULT 0,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_billing_discount_coupon(cafe_id,coupon_code),
 INDEX idx_billing_discount_lookup(cafe_id,active,start_at,end_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS billing_order_snapshots (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 session_id BIGINT NOT NULL,
 order_id BIGINT NULL,
 order_payment_request_id BIGINT NULL,
 checkout_id CHAR(36) NULL,
 invoice_number VARCHAR(60) NULL,
 config_version_id BIGINT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'INR',
 subtotal_paise BIGINT UNSIGNED NOT NULL,
 discount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
 taxable_paise BIGINT UNSIGNED NOT NULL,
 tax_components JSON NOT NULL,
 additional_charges_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
 rounding_paise BIGINT NOT NULL DEFAULT 0,
 grand_total_paise BIGINT UNSIGNED NOT NULL,
 snapshot JSON NOT NULL,
 calculation_hash CHAR(64) NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_billing_snapshot_checkout(checkout_id),
 UNIQUE KEY uq_billing_snapshot_invoice(invoice_number),
 INDEX idx_billing_snapshot_session(session_id),
 INDEX idx_billing_snapshot_order(order_id),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE,
 FOREIGN KEY (session_id) REFERENCES customer_sessions(id) ON DELETE CASCADE,
 FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
 FOREIGN KEY (order_payment_request_id) REFERENCES order_payment_requests(id) ON DELETE SET NULL,
 FOREIGN KEY (config_version_id) REFERENCES billing_config_versions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS billing_audit (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 cafe_id INT NOT NULL,
 action VARCHAR(80) NOT NULL,
 entity_type VARCHAR(40) NOT NULL,
 entity_id BIGINT NULL,
 actor_id INT NULL,
 details JSON NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_billing_audit_cafe_created(cafe_id,created_at),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE,
 FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS invoice_sequences (
 cafe_id INT NOT NULL,
 prefix VARCHAR(20) NOT NULL,
 next_number BIGINT UNSIGNED NOT NULL DEFAULT 1,
 fiscal_year VARCHAR(9) NOT NULL,
 PRIMARY KEY(cafe_id,prefix,fiscal_year),
 FOREIGN KEY (cafe_id) REFERENCES cafes(id) ON DELETE CASCADE
);
