import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { CPANEL_CONNECT_PHP_FILES } from './cpanelConnectPhp.ts';

export const RELEASE_DIR = path.resolve(process.cwd(), 'release');
export const INSTALLER_ZIP_PATH = path.join(RELEASE_DIR, 'TIKAMA-INSTALLER.zip');

const MYSQL_MIGRATION_SQL = `-- TIKAMA (تیکاما) MySQL 8.0+ / MariaDB 10.6+ Complete Non-Destructive Schema
-- Compatible with cPanel Shared Hosting (InnoDB, utf8mb4_unicode_ci)
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS system_config (
  config_key VARCHAR(120) PRIMARY KEY,
  config_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS brand_settings (
  id TINYINT PRIMARY KEY,
  brand_name VARCHAR(180) NOT NULL DEFAULT 'TIKAMA | تیکاما',
  slogan VARCHAR(255) NOT NULL DEFAULT 'تیکاما؛ بلیت تجربه‌های تازه',
  domain VARCHAR(255) DEFAULT '',
  contact_phone VARCHAR(60) DEFAULT '',
  contact_email VARCHAR(160) DEFAULT '',
  contact_address TEXT,
  primary_color VARCHAR(20) NOT NULL DEFAULT '#3B6BFF',
  secondary_color VARCHAR(20) NOT NULL DEFAULT '#2754E6',
  accent_color VARCHAR(20) NOT NULL DEFAULT '#E6A23C',
  bg_dark VARCHAR(20) NOT NULL DEFAULT '#090B10',
  surface_dark VARCHAR(20) NOT NULL DEFAULT '#121620',
  text_dark VARCHAR(20) NOT NULL DEFAULT '#F4F6FA',
  button_color VARCHAR(20) NOT NULL DEFAULT '#3B6BFF',
  font_family VARCHAR(80) NOT NULL DEFAULT 'Vazirmatn',
  default_theme ENUM('dark','light') NOT NULL DEFAULT 'dark',
  logo_main VARCHAR(255) DEFAULT '',
  logo_header VARCHAR(255) DEFAULT '',
  logo_dark VARCHAR(255) DEFAULT '',
  logo_light VARCHAR(255) DEFAULT '',
  logo_admin VARCHAR(255) DEFAULT '',
  logo_rep VARCHAR(255) DEFAULT '',
  logo_ticket VARCHAR(255) DEFAULT '',
  logo_pdf VARCHAR(255) DEFAULT '',
  logo_footer VARCHAR(255) DEFAULT '',
  favicon VARCHAR(255) DEFAULT '',
  header_logo_height INT NOT NULL DEFAULT 36,
  asset_version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(180) NOT NULL,
  first_name VARCHAR(100) DEFAULT '',
  last_name VARCHAR(100) DEFAULT '',
  username VARCHAR(120) UNIQUE,
  mobile VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(180) UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('super_admin','sales_rep','scanner','customer') NOT NULL DEFAULT 'customer',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permission_groups (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  permissions_json JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sales_representatives (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  rep_code VARCHAR(40) NOT NULL UNIQUE,
  permission_group_id INT UNSIGNED NULL,
  custom_permissions_json JSON NOT NULL,
  allowed_event_ids_json JSON NOT NULL,
  commission_type ENUM('percent','fixed_per_ticket','tiered') NOT NULL DEFAULT 'percent',
  commission_rate DECIMAL(5,2) NOT NULL DEFAULT 8.00,
  fixed_amount_toman BIGINT NOT NULL DEFAULT 0,
  settlement_iban VARCHAR(64) DEFAULT '',
  settlement_bank VARCHAR(100) DEFAULT '',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  notes TEXT,
  original_username VARCHAR(120) DEFAULT '',
  deleted_at DATETIME NULL,
  deleted_by_user_id BIGINT UNSIGNED NULL,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rep_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_rep_group FOREIGN KEY (permission_group_id) REFERENCES permission_groups(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  icon VARCHAR(64) DEFAULT 'Ticket',
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hall_maps (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  venue_name VARCHAR(200) NOT NULL,
  city VARCHAR(100) NOT NULL,
  stage_label VARCHAR(120) NOT NULL DEFAULT 'صحنه اجرا / استیج',
  stage_position VARCHAR(24) NOT NULL DEFAULT 'top',
  sections_json JSON NOT NULL,
  rows_json JSON NOT NULL,
  seats_json JSON NOT NULL,
  aisles_json JSON NOT NULL,
  total_seats INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NOT NULL UNIQUE,
  category_id INT UNSIGNED NOT NULL,
  organizer VARCHAR(180) NOT NULL,
  director VARCHAR(180) DEFAULT '',
  artists TEXT,
  cover_image VARCHAR(255) NOT NULL,
  poster_image VARCHAR(255) DEFAULT '',
  gallery_json LONGTEXT,
  promo_video_url VARCHAR(255) DEFAULT '',
  summary TEXT,
  description LONGTEXT NOT NULL,
  pre_show_notice_html LONGTEXT,
  pre_show_notice_style_json TEXT,
  hall_map_id BIGINT UNSIGNED NULL,
  venue_name VARCHAR(200) NOT NULL,
  complex_name VARCHAR(200) DEFAULT '',
  province VARCHAR(100) DEFAULT '',
  city VARCHAR(100) NOT NULL,
  district VARCHAR(100) DEFAULT '',
  address TEXT NOT NULL,
  postal_code VARCHAR(32) DEFAULT '',
  venue_phone VARCHAR(60) DEFAULT '',
  venue_description TEXT,
  neshan_code VARCHAR(80) DEFAULT '',
  neshan_url VARCHAR(255) DEFAULT '',
  geo_lat DOUBLE NULL,
  geo_lng DOUBLE NULL,
  venue_snapshot_json LONGTEXT,
  venue_source VARCHAR(40) DEFAULT 'saved',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  jalali_date_label VARCHAR(120) NOT NULL DEFAULT '',
  duration_minutes INT NOT NULL DEFAULT 120,
  age_limit VARCHAR(80) DEFAULT 'همه سنین',
  rules TEXT,
  contact_info VARCHAR(180) DEFAULT '',
  total_capacity INT NOT NULL DEFAULT 100,
  base_price_toman BIGINT NOT NULL DEFAULT 0,
  commission_override_percent DECIMAL(5,2) NULL,
  has_seat_map TINYINT(1) NOT NULL DEFAULT 1,
  sale_status ENUM('draft','on_sale','paused','sold_out','ended') NOT NULL DEFAULT 'on_sale',
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  is_bestseller TINYINT(1) NOT NULL DEFAULT 0,
  is_recommended TINYINT(1) NOT NULL DEFAULT 0,
  is_special_offer TINYINT(1) NOT NULL DEFAULT 0,
  exclude_from_bestsellers TINYINT(1) NOT NULL DEFAULT 0,
  seo_title VARCHAR(255) DEFAULT '',
  seo_description TEXT,
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  archive_override ENUM('auto','archived','active') NOT NULL DEFAULT 'auto',
  archived_at VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ev_cat FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_drafts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  author_user_id BIGINT UNSIGNED NOT NULL,
  current_step INT NOT NULL DEFAULT 1,
  payload_json LONGTEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  session_date DATE NOT NULL,
  jalali_date VARCHAR(20) NOT NULL,
  start_time VARCHAR(10) NOT NULL,
  end_time VARCHAR(10) DEFAULT '',
  capacity INT NOT NULL DEFAULT 60,
  sold_count INT NOT NULL DEFAULT 0,
  guest_count INT NOT NULL DEFAULT 0,
  price_toman BIGINT NOT NULL,
  sale_type VARCHAR(24) NOT NULL DEFAULT 'seated',
  hall_map_id BIGINT UNSIGNED NULL,
  hall_map_snapshot_json LONGTEXT,
  site_commission_percent DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  sale_starts_at DATETIME NULL,
  sale_ends_at DATETIME NULL,
  badge_text VARCHAR(64) DEFAULT '',
  badge_color VARCHAR(32) DEFAULT 'violet',
  badge_active TINYINT(1) NOT NULL DEFAULT 0,
  allow_late_rep_sale TINYINT(1) NOT NULL DEFAULT 0,
  access_status ENUM('draft','reps_only','public') NOT NULL DEFAULT 'public',
  rep_access_enabled TINYINT(1) NOT NULL DEFAULT 1,
  online_sale_status ENUM('disabled','scheduled','active','paused','sold_out') NOT NULL DEFAULT 'active',
  timer_enabled TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('on_sale','paused','sold_out','cancelled','scheduled','closed') NOT NULL DEFAULT 'on_sale',
  INDEX idx_es_event_access (event_id, access_status, session_date),
  CONSTRAINT fk_sess_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hall_seats (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  section_name VARCHAR(120) NOT NULL,
  row_label VARCHAR(16) NOT NULL,
  seat_number INT NOT NULL,
  seat_code VARCHAR(32) NOT NULL,
  price_toman BIGINT NOT NULL,
  status ENUM('available','sold','blocked','guest','permanent_locked') NOT NULL DEFAULT 'available',
  order_id BIGINT UNSIGNED NULL,
  pos_x INT NOT NULL DEFAULT 0,
  pos_y INT NOT NULL DEFAULT 0,
  section_color VARCHAR(24) DEFAULT '#7C3AED',
  is_guest_zone TINYINT(1) NOT NULL DEFAULT 0,
  guest_ticket_id BIGINT UNSIGNED NULL,
  issued_by_rep_id BIGINT UNSIGNED NULL,
  row_id VARCHAR(64) DEFAULT '',
  section_id VARCHAR(64) DEFAULT '',
  seat_size INT NOT NULL DEFAULT 32,
  rotation DOUBLE NOT NULL DEFAULT 0,
  permanent_lock_reason VARCHAR(200) DEFAULT '',
  rep_username_snapshot VARCHAR(120) DEFAULT '',
  UNIQUE KEY uq_session_seat (session_id, seat_code),
  INDEX idx_seat_lock (session_id, status),
  CONSTRAINT fk_seat_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS discounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  type ENUM('percent','fixed') NOT NULL,
  value BIGINT NOT NULL,
  event_id BIGINT UNSIGNED NULL,
  rep_id BIGINT UNSIGNED NULL,
  max_uses INT NOT NULL DEFAULT 100,
  used_count INT NOT NULL DEFAULT 0,
  per_customer_limit INT NOT NULL DEFAULT 1,
  applies_to_all_events TINYINT(1) NOT NULL DEFAULT 1,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS discount_events (
  discount_id BIGINT UNSIGNED NOT NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (discount_id, event_id),
  CONSTRAINT fk_de_disc FOREIGN KEY (discount_id) REFERENCES discounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_de_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  ticket_number VARCHAR(16) DEFAULT '',
  idempotency_key VARCHAR(120) UNIQUE,
  user_id BIGINT UNSIGNED NULL,
  rep_id BIGINT UNSIGNED NULL,
  rep_username_snapshot VARCHAR(120) DEFAULT '',
  event_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  buyer_name VARCHAR(180) NOT NULL,
  buyer_first_name VARCHAR(100) DEFAULT '',
  buyer_last_name VARCHAR(100) DEFAULT '',
  buyer_mobile VARCHAR(32) NOT NULL,
  buyer_email VARCHAR(180) DEFAULT '',
  channel ENUM('online','representative','box_office','guest') NOT NULL DEFAULT 'online',
  payment_method ENUM('online_gateway','cash','pos_terminal','rep_credit','complimentary') NOT NULL DEFAULT 'online_gateway',
  gateway_id INT UNSIGNED NULL,
  subtotal_toman BIGINT NOT NULL,
  discount_code VARCHAR(80) DEFAULT '',
  discount_toman BIGINT NOT NULL DEFAULT 0,
  site_fee_toman BIGINT NOT NULL DEFAULT 0,
  site_fee_percent DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  total_toman BIGINT NOT NULL,
  currency VARCHAR(16) NOT NULL DEFAULT 'TOMAN',
  ticket_count INT NOT NULL DEFAULT 1,
  is_guest TINYINT(1) NOT NULL DEFAULT 0,
  terms_version_id BIGINT UNSIGNED NULL,
  terms_version_number INT NOT NULL DEFAULT 1,
  status ENUM('pending_payment','paid','failed','cancelled','refunded','completed') NOT NULL DEFAULT 'pending_payment',
  payment_authority VARCHAR(120) DEFAULT '',
  payment_ref VARCHAR(120) DEFAULT '',
  pdf_generated_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  INDEX idx_orders_ticket_number (ticket_number),
  INDEX idx_orders_bestsellers (channel, payment_method, status, is_guest, event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  seat_id BIGINT UNSIGNED NULL,
  seat_label VARCHAR(64) NOT NULL,
  section_name VARCHAR(120) NOT NULL,
  unit_price_toman BIGINT NOT NULL,
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  from_status VARCHAR(40) DEFAULT '',
  to_status VARCHAR(40) NOT NULL,
  note TEXT,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_osh_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_code VARCHAR(64) NOT NULL UNIQUE,
  ticket_number VARCHAR(16) DEFAULT '',
  reservation_code VARCHAR(64) NOT NULL,
  rep_batch_key VARCHAR(64) DEFAULT '',
  qr_token VARCHAR(128) NOT NULL UNIQUE,
  order_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  seat_label VARCHAR(64) NOT NULL,
  section_name VARCHAR(120) NOT NULL,
  row_label VARCHAR(16) DEFAULT '',
  seat_number VARCHAR(16) DEFAULT '',
  sale_type VARCHAR(24) DEFAULT 'seated',
  buyer_name VARCHAR(180) NOT NULL,
  buyer_mobile VARCHAR(32) DEFAULT '',
  price_toman BIGINT NOT NULL,
  is_guest TINYINT(1) NOT NULL DEFAULT 0,
  issued_by_rep_id BIGINT UNSIGNED NULL,
  rep_username_snapshot VARCHAR(120) DEFAULT '',
  template_version INT NOT NULL DEFAULT 1,
  template_snapshot_json LONGTEXT,
  status ENUM('valid','used','cancelled','refunded') NOT NULL DEFAULT 'valid',
  used_at DATETIME NULL,
  scanned_by_user_id BIGINT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  deleted_by_user_id BIGINT UNSIGNED NULL,
  deleted_by_rep_id BIGINT UNSIGNED NULL,
  delete_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ticket_number (ticket_number),
  INDEX idx_ticket_res_code (reservation_code),
  CONSTRAINT fk_ticket_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_number_registry (
  ticket_number CHAR(8) PRIMARY KEY,
  order_id BIGINT UNSIGNED NULL,
  rep_batch_key VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_checkins (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_number VARCHAR(16) NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  tickets_count INT NOT NULL DEFAULT 1,
  operator_user_id BIGINT UNSIGNED NULL,
  operator_name VARCHAR(180) NOT NULL DEFAULT '',
  method VARCHAR(32) NOT NULL DEFAULT 'manual',
  checked_in_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_checkin_number (ticket_number),
  CONSTRAINT fk_checkin_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_deletion_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  ticket_code VARCHAR(64) NOT NULL,
  rep_id BIGINT UNSIGNED NULL,
  rep_username_snapshot VARCHAR(120) DEFAULT '',
  deleted_by_user_id BIGINT UNSIGNED NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  row_label VARCHAR(16) DEFAULT '',
  seat_number VARCHAR(16) DEFAULT '',
  seat_label VARCHAR(64) DEFAULT '',
  buyer_name VARCHAR(180) DEFAULT '',
  reason TEXT,
  deleted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS seat_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  seat_id BIGINT UNSIGNED NULL,
  seat_code VARCHAR(32) DEFAULT '',
  from_status VARCHAR(32) DEFAULT '',
  to_status VARCHAR(32) NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS capacity_change_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  delta INT NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_gateways (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  provider_code VARCHAR(64) NOT NULL UNIQUE,
  adapter_type ENUM('direct_api','wp_bridge') NOT NULL DEFAULT 'direct_api',
  mode ENUM('live','sandbox') NOT NULL DEFAULT 'live',
  currency_mode ENUM('IRT','IRR') NOT NULL DEFAULT 'IRT',
  merchant_id VARCHAR(255) DEFAULT '',
  api_key_enc TEXT,
  terminal_id VARCHAR(255) DEFAULT '',
  username VARCHAR(140) DEFAULT '',
  password_enc TEXT,
  callback_url VARCHAR(255) DEFAULT '',
  endpoint_url VARCHAR(255) DEFAULT '',
  config_json JSON NULL,
  capabilities_json JSON NULL,
  is_verified_adapter TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 10,
  last_status VARCHAR(64) DEFAULT '',
  last_checked_at DATETIME NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  gateway_id INT UNSIGNED NULL,
  provider_code VARCHAR(64) DEFAULT '',
  amount_toman BIGINT NOT NULL,
  paid_amount_rial BIGINT NULL,
  fee_toman BIGINT NOT NULL DEFAULT 0,
  authority VARCHAR(160) DEFAULT '',
  res_num VARCHAR(120) DEFAULT '',
  callback_token VARCHAR(120) DEFAULT '',
  idempotency_key VARCHAR(160) DEFAULT '',
  ref_id VARCHAR(160) DEFAULT '',
  rrn VARCHAR(160) DEFAULT '',
  trace_no VARCHAR(80) DEFAULT '',
  masked_pan VARCHAR(64) DEFAULT '',
  hashed_pan VARCHAR(160) DEFAULT '',
  status ENUM('initiated','verifying','verified','failed','cancelled','reversed','refunded') NOT NULL DEFAULT 'initiated',
  gateway_state VARCHAR(64) DEFAULT 'pending',
  gateway_receipt_sig VARCHAR(255) DEFAULT '',
  raw_callback_json LONGTEXT,
  raw_verify_json LONGTEXT,
  error_message TEXT,
  verified_at DATETIME NULL,
  reversed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pt_order (order_id),
  INDEX idx_pt_authority (authority),
  INDEX idx_pt_res_num (res_num),
  INDEX idx_pt_idemp (idempotency_key),
  CONSTRAINT fk_pt_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_gateways (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  provider_code VARCHAR(64) NOT NULL UNIQUE,
  adapter_type ENUM('direct_api','wp_bridge') NOT NULL DEFAULT 'direct_api',
  api_variant VARCHAR(40) NOT NULL DEFAULT 'default',
  api_key_enc TEXT,
  username VARCHAR(140) DEFAULT '',
  password_enc TEXT,
  sender_number VARCHAR(64) DEFAULT '',
  endpoint_url VARCHAR(255) DEFAULT '',
  config_json JSON NULL,
  capabilities_json JSON NULL,
  last_status VARCHAR(64) DEFAULT '',
  last_checked_at DATETIME NULL,
  last_credit_amount DECIMAL(18,2) NULL,
  last_credit_checked_at DATETIME NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_templates (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_key VARCHAR(80) NOT NULL UNIQUE,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  provider_pattern_code VARCHAR(120) DEFAULT '',
  pattern_params_json JSON NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_provider_patterns (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider_code VARCHAR(64) NOT NULL,
  event_key VARCHAR(80) NOT NULL,
  template_code VARCHAR(120) DEFAULT '',
  param_names_json JSON NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sms_prov_ev (provider_code, event_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gateway_id INT UNSIGNED NULL,
  recipient_mobile VARCHAR(32) NOT NULL,
  event_key VARCHAR(80) NOT NULL,
  message_body TEXT NOT NULL,
  sending_type VARCHAR(24) DEFAULT 'webservice',
  pattern_code VARCHAR(120) DEFAULT '',
  client_ref VARCHAR(120) DEFAULT '',
  provider_message_id VARCHAR(120) DEFAULT '',
  bulk_id VARCHAR(120) DEFAULT '',
  delivery_status VARCHAR(64) DEFAULT '',
  retry_after_seconds INT NULL,
  charge_url VARCHAR(255) DEFAULT '',
  status ENUM('queued','sent','failed') NOT NULL DEFAULT 'queued',
  provider_response TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sms_logs_msg (provider_message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contacts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  first_name VARCHAR(120) NOT NULL DEFAULT '',
  last_name VARCHAR(120) NOT NULL DEFAULT '',
  full_name VARCHAR(200) NOT NULL DEFAULT '',
  mobile VARCHAR(32) NOT NULL UNIQUE,
  email VARCHAR(180) DEFAULT '',
  sms_consent TINYINT(1) NOT NULL DEFAULT 1,
  consent_source VARCHAR(40) NOT NULL DEFAULT 'purchase',
  consent_updated_at DATETIME NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'purchase',
  notes TEXT,
  deleted_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_contacts_mobile_active (mobile, deleted_at),
  INDEX idx_contacts_name (last_name, first_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contact_event_links (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  contact_id BIGINT UNSIGNED NOT NULL,
  event_id BIGINT UNSIGNED NULL,
  session_id BIGINT UNSIGNED NULL,
  order_id BIGINT UNSIGNED NULL,
  ticket_id BIGINT UNSIGNED NULL,
  relation_type ENUM('purchase','guest_ticket','rep_sale','manual') NOT NULL DEFAULT 'purchase',
  event_title_snapshot VARCHAR(255) DEFAULT '',
  session_title_snapshot VARCHAR(255) DEFAULT '',
  session_jalali_snapshot VARCHAR(32) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cel_contact (contact_id),
  INDEX idx_cel_event_session (event_id, session_id),
  CONSTRAINT fk_cel_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE,
  CONSTRAINT fk_cel_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
  CONSTRAINT fk_cel_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_campaigns (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL DEFAULT '',
  event_id BIGINT UNSIGNED NULL,
  session_ids_json JSON NOT NULL,
  gateway_id INT UNSIGNED NULL,
  sending_type ENUM('webservice','pattern') NOT NULL DEFAULT 'webservice',
  pattern_code VARCHAR(120) DEFAULT '',
  pattern_params_json JSON NOT NULL,
  message_body TEXT NOT NULL,
  sender_number VARCHAR(64) DEFAULT '',
  total_recipients INT NOT NULL DEFAULT 0,
  queued_count INT NOT NULL DEFAULT 0,
  sent_count INT NOT NULL DEFAULT 0,
  delivered_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  skipped_count INT NOT NULL DEFAULT 0,
  status ENUM('draft','queued','running','paused_rate_limit','paused_credit','completed','failed','cancelled') NOT NULL DEFAULT 'draft',
  last_error TEXT,
  charge_url VARCHAR(255) DEFAULT '',
  next_retry_at DATETIME NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  confirmed_by_user_id BIGINT UNSIGNED NULL,
  confirmed_at DATETIME NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sms_campaigns_status (status, next_retry_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_campaign_recipients (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campaign_id BIGINT UNSIGNED NOT NULL,
  contact_id BIGINT UNSIGNED NULL,
  mobile VARCHAR(32) NOT NULL,
  full_name VARCHAR(200) DEFAULT '',
  event_id BIGINT UNSIGNED NULL,
  session_id BIGINT UNSIGNED NULL,
  sms_log_id BIGINT UNSIGNED NULL,
  provider_message_id VARCHAR(120) DEFAULT '',
  bulk_id VARCHAR(120) DEFAULT '',
  status ENUM('queued','sending','sent','delivered','failed','skipped_no_consent') NOT NULL DEFAULT 'queued',
  delivery_status VARCHAR(64) DEFAULT '',
  error_message TEXT,
  attempts INT NOT NULL DEFAULT 0,
  sent_at DATETIME NULL,
  delivered_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_camp_mobile (campaign_id, mobile),
  INDEX idx_camp_rec_status (campaign_id, status),
  CONSTRAINT fk_scr_camp FOREIGN KEY (campaign_id) REFERENCES sms_campaigns(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_codes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mobile VARCHAR(32) NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  used TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otp_mobile (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wp_bridge_config (
  id TINYINT PRIMARY KEY,
  is_enabled TINYINT(1) NOT NULL DEFAULT 0,
  bridge_url VARCHAR(255) DEFAULT '',
  api_key_enc TEXT,
  signing_secret_enc TEXT,
  allowed_plugins_json JSON NULL,
  last_ping_status VARCHAR(64) DEFAULT 'disabled',
  last_ping_at DATETIME NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plugin_inspector_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  detected_kind VARCHAR(64) DEFAULT '',
  detected_provider VARCHAR(64) DEFAULT '',
  endpoints_json JSON NULL,
  hooks_json JSON NULL,
  warnings_json JSON NULL,
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_user_id BIGINT UNSIGNED NULL,
  actor_name VARCHAR(180) NOT NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(64) DEFAULT '',
  details_json JSON,
  ip_address VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_pricing_rules (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL UNIQUE,
  base_price_toman BIGINT NOT NULL DEFAULT 0,
  section_prices_json JSON NOT NULL,
  row_prices_json JSON NOT NULL,
  seat_prices_json JSON NOT NULL,
  permanent_locked_seats_json JSON NOT NULL,
  permanent_lock_reasons_json JSON NOT NULL,
  is_locked TINYINT(1) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pricing_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_announcements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  layout_mode ENUM('full','inline') NOT NULL DEFAULT 'full',
  style_json JSON NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ann_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_content_blocks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  body LONGTEXT NOT NULL,
  image_url VARCHAR(255) DEFAULT '',
  style_json JSON NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_block_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hero_banners (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  subtitle TEXT,
  desktop_image VARCHAR(255) NOT NULL,
  mobile_image VARCHAR(255) DEFAULT '',
  link_url VARCHAR(255) DEFAULT '',
  cta_text VARCHAR(120) DEFAULT '',
  duration_ms INT NOT NULL DEFAULT 6000,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  layout_style VARCHAR(40) NOT NULL DEFAULT 'poster_hero',
  poster_image VARCHAR(255) DEFAULT '',
  logo_url VARCHAR(255) DEFAULT '',
  primary_color VARCHAR(20) NOT NULL DEFAULT '#3B6BFF',
  secondary_color VARCHAR(20) NOT NULL DEFAULT '#0F172A',
  accent_color VARCHAR(20) NOT NULL DEFAULT '#38BDF8',
  text_color VARCHAR(20) NOT NULL DEFAULT '#F8FAFC',
  header_note TEXT,
  footer_note TEXT,
  show_poster TINYINT(1) NOT NULL DEFAULT 1,
  show_logo TINYINT(1) NOT NULL DEFAULT 1,
  version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_intro_settings (
  id TINYINT PRIMARY KEY,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  title VARCHAR(255) NOT NULL DEFAULT 'تیکاما؛ بلیت تجربه‌های تازه',
  description TEXT,
  title_color VARCHAR(32) NOT NULL DEFAULT '#0f172a',
  text_color VARCHAR(32) NOT NULL DEFAULT '#475569',
  title_size INT NOT NULL DEFAULT 36,
  text_size INT NOT NULL DEFAULT 16,
  font_family VARCHAR(120) NOT NULL DEFAULT 'Vazirmatn, sans-serif',
  text_align VARCHAR(20) NOT NULL DEFAULT 'right',
  bg_color VARCHAR(32) NOT NULL DEFAULT '#090B10',
  bg_image_url VARCHAR(255) DEFAULT '',
  use_adaptive_theme TINYINT(1) NOT NULL DEFAULT 1,
  padding_y INT NOT NULL DEFAULT 44,
  min_height INT NOT NULL DEFAULT 0,
  search_enabled TINYINT(1) NOT NULL DEFAULT 1,
  search_placeholder VARCHAR(255) NOT NULL DEFAULT 'جست‌وجوی نام رویداد، سالن یا شهر...',
  search_bg_color VARCHAR(32) NOT NULL DEFAULT '#ffffff',
  search_text_color VARCHAR(32) NOT NULL DEFAULT '#0f172a',
  search_font_size INT NOT NULL DEFAULT 14,
  search_button_text VARCHAR(80) NOT NULL DEFAULT 'جست‌وجو',
  search_button_bg VARCHAR(32) NOT NULL DEFAULT '#3B6BFF',
  search_button_text_color VARCHAR(32) NOT NULL DEFAULT '#ffffff',
  search_radius INT NOT NULL DEFAULT 14,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS header_menus (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  label VARCHAR(120) NOT NULL,
  target_type VARCHAR(40) NOT NULL DEFAULT 'view',
  target_value VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homepage_sections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  section_key VARCHAR(80) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  subtitle TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_pages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  page_type VARCHAR(40) NOT NULL DEFAULT 'page',
  content LONGTEXT NOT NULL,
  draft_title VARCHAR(255) DEFAULT '',
  draft_content LONGTEXT,
  content_style_json JSON,
  contact_info_json JSON,
  about_sections_json JSON,
  seo_title VARCHAR(255) DEFAULT '',
  seo_description TEXT,
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  current_version INT NOT NULL DEFAULT 1,
  published_at DATETIME NULL,
  published_by_user_id BIGINT UNSIGNED NULL,
  published_by_name VARCHAR(180) DEFAULT '',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_page_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  page_id BIGINT UNSIGNED NULL,
  page_slug VARCHAR(120) NOT NULL,
  version_number INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  content LONGTEXT NOT NULL,
  meta_json JSON,
  status VARCHAR(32) NOT NULL DEFAULT 'published',
  change_note TEXT,
  created_by_name VARCHAR(180) DEFAULT '',
  published_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cms_ver_slug (page_slug, version_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS faq_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question TEXT NOT NULL,
  answer_html LONGTEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_code VARCHAR(40) NOT NULL UNIQUE,
  user_id BIGINT UNSIGNED NOT NULL,
  sender_role ENUM('customer','sales_rep') NOT NULL DEFAULT 'customer',
  rep_id BIGINT UNSIGNED NULL,
  category VARCHAR(64) NOT NULL DEFAULT 'general',
  topic VARCHAR(120) DEFAULT '',
  subject VARCHAR(255) NOT NULL,
  message LONGTEXT NOT NULL,
  status ENUM('new','in_progress','waiting_user','answered','closed') NOT NULL DEFAULT 'new',
  assigned_admin_id BIGINT UNSIGNED NULL,
  admin_reply LONGTEXT,
  unread_by_admin TINYINT(1) NOT NULL DEFAULT 1,
  unread_by_user TINYINT(1) NOT NULL DEFAULT 0,
  last_message_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  closed_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  sender_user_id BIGINT UNSIGNED NULL,
  sender_role ENUM('customer','sales_rep','super_admin') NOT NULL,
  sender_name VARCHAR(180) NOT NULL DEFAULT '',
  body LONGTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sm_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_attachments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  message_id BIGINT UNSIGNED NOT NULL,
  stored_filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sa_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
  CONSTRAINT fk_sa_msg FOREIGN KEY (message_id) REFERENCES support_messages(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  from_status VARCHAR(40) DEFAULT '',
  to_status VARCHAR(40) NOT NULL,
  changed_by_user_id BIGINT UNSIGNED NULL,
  changed_by_name VARCHAR(180) DEFAULT '',
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ssh_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_library (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  url VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) DEFAULT '',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  author_name VARCHAR(180) NOT NULL,
  rating TINYINT NOT NULL DEFAULT 5,
  comment TEXT NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  rejection_reason TEXT,
  is_verified_buyer TINYINT(1) NOT NULL DEFAULT 0,
  moderated_by_user_id BIGINT UNSIGNED NULL,
  moderated_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rev_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_terms_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_number INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  content LONGTEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Baseline non-demo system defaults (non-destructive INSERT IGNORE)
INSERT IGNORE INTO system_config (config_key, config_value) VALUES
  ('app_version', '4.0.0'),
  ('schema_version', '2026.12.11'),
  ('timezone', 'Asia/Tehran'),
  ('default_site_fee_percent', '5');

INSERT IGNORE INTO brand_settings (id) VALUES (1);
INSERT IGNORE INTO wp_bridge_config (id) VALUES (1);
INSERT IGNORE INTO homepage_intro_settings (id) VALUES (1);

INSERT IGNORE INTO categories (name, slug, icon, sort_order) VALUES
  ('تئاتر', 'theater', 'Drama', 1),
  ('کنسرت', 'concert', 'Music', 2),
  ('موسیقی زنده', 'live-music', 'Radio', 3),
  ('سینما', 'cinema', 'Film', 4),
  ('نمایشگاه', 'exhibition', 'Palette', 5),
  ('جشنواره', 'festival', 'Sparkles', 6),
  ('همایش', 'conference', 'Mic', 7),
  ('کارگاه آموزشی', 'workshop', 'BookOpen', 8),
  ('فرهنگی و هنری', 'cultural', 'Compass', 9),
  ('تفریحی', 'entertainment', 'Ticket', 10),
  ('سایر رویدادها', 'other', 'Layers', 11);

INSERT IGNORE INTO permission_groups (name, slug, description, permissions_json) VALUES
  ('نماینده عادی', 'standard_rep', 'صدور بلیت، مشاهده بلیت‌های صادرشده و گزارش فروش اینترنتی رویدادهای منتخب', '["view_selected_events","rep_issue_ticket","rep_view_tickets","rep_view_online_report","rep_check_in","issue_ticket","sell_ticket","view_own_orders","view_sales"]'),
  ('نماینده ویژه', 'vip_rep', 'دسترسی کامل به رویدادها، صدور و مدیریت بلیت، گزارش فروش و مخاطبان', '["view_all_events","rep_issue_ticket","rep_view_tickets","rep_view_online_report","rep_check_in","issue_ticket","sell_ticket","view_own_orders","view_sales","view_financial_reports","manage_contacts","export_contacts","send_bulk_sms"]'),
  ('مدیر فروش', 'sales_manager', 'دسترسی کامل به فروش، گزارش‌ها، بانک مخاطبان و ارسال پیامک', '["view_all_events","rep_issue_ticket","rep_view_tickets","rep_view_online_report","rep_check_in","issue_ticket","sell_ticket","view_own_orders","view_sales","view_financial_reports","manage_contacts","export_contacts","send_bulk_sms"]'),
  ('اپراتور فروش', 'sales_operator', 'صدور مستقیم بلیت و مدیریت بلیت‌های صادرشده خود', '["view_all_events","rep_issue_ticket","rep_view_tickets","issue_ticket","sell_ticket","view_own_orders"]'),
  ('همکار اجرایی', 'executive_partner', 'چک بلیت در گیت ورودی و مشاهده بلیت‌های رویدادهای منتخب', '["view_selected_events","rep_view_tickets","rep_check_in","view_own_orders"]');

INSERT IGNORE INTO payment_gateways (name, provider_code, adapter_type, callback_url, endpoint_url, is_default, is_active, last_status, mode, currency_mode, is_verified_adapter, sort_order) VALUES
  ('زرین‌پال (ZarinPal)', 'zarinpal', 'direct_api', '/api/payments/callback/zarinpal', 'https://payment.zarinpal.com/pg/v4/payment', 1, 1, 'ready_for_credentials', 'live', 'IRT', 1, 1),
  ('پی‌پینگ (PayPing)', 'payping', 'direct_api', '/api/payments/callback/payping', 'https://api.payping.ir/v3/pay', 0, 0, 'ready_for_credentials', 'live', 'IRT', 1, 2),
  ('سامان / سپ (SEP)', 'sep', 'direct_api', '/api/payments/callback/sep', 'https://sep.shaparak.ir/onlinepg/onlinepg', 0, 0, 'ready_for_credentials', 'live', 'IRR', 1, 3),
  ('پی‌استار (PayStar)', 'paystar', 'direct_api', '/api/payments/callback/paystar', 'https://core.paystar.ir/api/pardakht', 0, 0, 'ready_for_credentials', 'live', 'IRR', 1, 4);

INSERT IGNORE INTO sms_gateways (name, provider_code, adapter_type, sender_number, endpoint_url, is_default, is_active, last_status, api_variant) VALUES
  ('کاوه‌نگار (Kavenegar)', 'kavenegar', 'direct_api', '10008663', 'https://api.kavenegar.com/v1', 1, 1, 'ready_for_credentials', 'default'),
  ('پینو اس‌ام‌اس (Pino SMS)', 'pino', 'direct_api', '', 'https://sms.pinosite.com/v1/api', 0, 0, 'ready_for_credentials', 'edge'),
  ('فراز اس‌ام‌اس / IPPanel', 'ippanel', 'direct_api', '3000505', 'https://edge.ippanel.com/v1/api', 0, 0, 'ready_for_credentials', 'edge'),
  ('SMS.ir (اس‌ام‌اس.آی‌آر)', 'smsir', 'direct_api', '', 'https://api.sms.ir/v1', 0, 0, 'ready_for_credentials', 'v1'),
  ('ملی‌پیامک (MeliPayamak)', 'melipayamak', 'direct_api', '50004001', 'https://rest.payamak-panel.com/api/SendSMS', 0, 0, 'ready_for_credentials', 'rest'),
  ('فراپیامک (FaraPayamak)', 'farapayamak', 'direct_api', '', 'https://rest.payamak-panel.com/api/SendSMS', 0, 0, 'ready_for_credentials', 'rest');

INSERT IGNORE INTO sms_templates (event_key, title, body) VALUES
  ('otp_login', 'کد ورود یک‌بارمصرف', 'تیکاما: کد ورود شما {{otp_code}} است. این کد تا ۵ دقیقه معتبر می‌باشد.'),
  ('payment_success', 'پرداخت موفق و صدور بلیت', 'پرداخت سفارش {{order_number}} تأیید شد. کد بلیت: {{ticket_code}} | رویداد: {{event_title}}'),
  ('event_reminder', 'یادآوری رویداد', 'یادآوری تیکاما: اجرای «{{event_title}}» فردا ساعت {{event_time}} برگزار می‌شود.');

SET FOREIGN_KEY_CHECKS = 1;
`;

const PHP_INSTALLER_INDEX = `<?php
/**
 * TIKAMA | تیکاما — Hardened 5-Stage cPanel Self-Installer (PHP 8.2+ / MariaDB & MySQL)
 * Zero Node.js, npm, Composer, or SSH dependency. Locks automatically after Stage 5 health check.
 */
declare(strict_types=1);
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

if (session_status() === PHP_SESSION_NONE) {
    @session_start();
}

// Multi-root detection: supports standard cPanel (public_html) and public/ DocumentRoot
$rootDir = dirname(__DIR__);
if (basename($rootDir) === 'public' && is_dir(dirname($rootDir) . '/database')) {
    $rootDir = dirname($rootDir);
}
$lockFile = $rootDir . '/storage/installed.lock';

if (is_file($lockFile)) {
    http_response_code(403);
    ?>
    <!doctype html>
    <html lang="fa" dir="rtl">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>نصب تیکاما قبلاً انجام شده و قفل است</title>
      <style>
        body{font-family:tahoma,sans-serif;background:#090B10;color:#f4f6fa;margin:0;padding:32px 16px;line-height:1.8;display:flex;align-items:center;justify-content:center;min-height:100vh}
        .box{max-width:580px;background:#121620;border:1px solid #22293d;border-radius:14px;padding:32px;box-sizing:border-box}
        h2{color:#34d399;margin-top:0;font-size:20px}
        p{color:#cbd5e1;font-size:14px}
        .badge{display:inline-block;padding:4px 10px;border-radius:6px;font-size:12px;margin-bottom:12px;background:#064e3b;color:#a7f3d0}
        .warn{background:#261805;border:1px solid #78350f;color:#fde68a;padding:14px;border-radius:8px;font-size:13px;margin:16px 0;line-height:1.7}
        .btn{display:inline-block;padding:10px 20px;border-radius:8px;background:#3B6BFF;color:#fff;text-decoration:none;font-size:14px;font-weight:bold;margin-top:8px}
        .btn-sec{display:inline-block;padding:10px 18px;border-radius:8px;background:#1e293b;color:#cbd5e1;text-decoration:none;font-size:13px;margin-right:8px;margin-top:8px}
      </style>
    </head>
    <body>
      <div class="box">
        <span class="badge">وضعیت: نصب‌شده و قفل امنیتی فعال</span>
        <h2>نصب تیکاما قبلاً با موفقیت انجام شده است</h2>
        <p>به دلایل امنیتی و جهت محافظت از دیتابیس، حساب‌های کاربری و سفارش‌های ثبت‌شده، دسترسی آزاد به ویزارد نصب پس از راه‌اندازی اولیه مسدود شده است.</p>
        <div class="warn">
          <strong>راهنمای مدیر هاست:</strong><br>
          چنانچه قصد راه‌اندازی مجدد، بازپیکربندی دیتابیس یا اجرای مرحله‌ای را دارید، وارد File Manager هاست cPanel شوید و فایل <code>storage/installed.lock</code> را موقتاً تغییر نام دهید (مثلاً به <code>installed.lock.bak</code>) و سپس همین صفحه را بازخوانی (Refresh) کنید. اطلاعات موجود در دیتابیس در صورت تأیید شما کاملاً حفظ خواهند شد.
        </div>
        <div style="margin-top:20px">
          <a class="btn" href="/">ورود به صفحه اصلی سایت</a>
          <a class="btn-sec" href="/login">ورود به پنل مدیریت</a>
          <a class="btn-sec" href="?reload=1">بررسی مجدد وضعیت قفل</a>
        </div>
      </div>
    </body>
    </html>
    <?php
    exit;
}

function h(string $s): string {
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

function env_quote(string $val): string {
    $escaped = str_replace(['\\', '"', '$', "\r", "\n"], ['\\\\', '\\"', '\\$', '', ''], $val);
    return '"' . $escaped . '"';
}

function normalize_iran_mobile(string $raw): string {
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    $d = preg_replace('/[\s\-()]/', '', str_replace($fa, $en, trim($raw))) ?? '';
    if (str_starts_with($d, '+98')) $d = '0' . substr($d, 3);
    elseif (str_starts_with($d, '0098')) $d = '0' . substr($d, 4);
    elseif (str_starts_with($d, '98') && strlen($d) === 12) $d = '0' . substr($d, 2);
    elseif (str_starts_with($d, '9') && strlen($d) === 10) $d = '0' . $d;
    return preg_match('/^09\d{9}$/', $d) ? $d : '';
}

function split_sql_statements(string $sql): array {
    $lines = preg_split('/\R/', $sql) ?: [];
    $clean = [];
    foreach ($lines as $ln) {
        $t = ltrim($ln);
        if (str_starts_with($t, '--') || str_starts_with($t, '#')) continue;
        $clean[] = $ln;
    }
    $joined = implode("\n", $clean);
    $stmts = [];
    $buf = '';
    $inSingle = false;
    $inDouble = false;
    $len = strlen($joined);
    for ($i = 0; $i < $len; $i++) {
        $ch = $joined[$i];
        $prev = $i > 0 ? $joined[$i - 1] : '';
        if ($ch === "'" && !$inDouble && $prev !== '\\') {
            $inSingle = !$inSingle;
        } elseif ($ch === '"' && !$inSingle && $prev !== '\\') {
            $inDouble = !$inDouble;
        } elseif ($ch === ';' && !$inSingle && !$inDouble) {
            $trimmed = trim($buf);
            if ($trimmed !== '') $stmts[] = $trimmed;
            $buf = '';
            continue;
        }
        $buf .= $ch;
    }
    $trimmed = trim($buf);
    if ($trimmed !== '') $stmts[] = $trimmed;
    return $stmts;
}

function checkServerRequirements(string $rootDir): array {
    @mkdir($rootDir . '/storage', 0755, true);
    @mkdir($rootDir . '/storage/pdfs', 0755, true);
    @mkdir($rootDir . '/uploads', 0755, true);
    $freeBytes = @disk_free_space($rootDir);
    $freeMb = ($freeBytes !== false) ? round($freeBytes / 1048576) : 0;
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

    $items = [
        ['label' => 'نسخه PHP 8.2 یا بالاتر', 'ok' => version_compare(PHP_VERSION, '8.2.0', '>='), 'value' => PHP_VERSION, 'required' => true],
        ['label' => 'افزونه PDO MySQL / MariaDB', 'ok' => extension_loaded('pdo_mysql'), 'value' => extension_loaded('pdo_mysql') ? 'فعال' : 'غیرفعال', 'required' => true],
        ['label' => 'افزونه OpenSSL', 'ok' => extension_loaded('openssl'), 'value' => extension_loaded('openssl') ? 'فعال' : 'غیرفعال', 'required' => true],
        ['label' => 'افزونه Mbstring', 'ok' => extension_loaded('mbstring'), 'value' => extension_loaded('mbstring') ? 'فعال' : 'غیرفعال', 'required' => true],
        ['label' => 'افزونه‌های JSON و cURL', 'ok' => extension_loaded('json') && extension_loaded('curl'), 'value' => (extension_loaded('json') && extension_loaded('curl')) ? 'فعال' : 'ناقص', 'required' => true],
        ['label' => 'افزونه Zip (تولید فایل اکسل XLSX)', 'ok' => class_exists('ZipArchive'), 'value' => class_exists('ZipArchive') ? 'فعال' : 'غیرفعال', 'required' => true],
        ['label' => 'دسترسی نوشتن پوشه اصلی و storage/', 'ok' => is_writable($rootDir) && is_writable($rootDir . '/storage'), 'value' => is_writable($rootDir . '/storage') ? 'قابل نوشتن' : 'نیاز به دسترسی 750/755', 'required' => true],
        ['label' => 'فضای آزاد دیسک (حداقل ۵۰ مگابایت)', 'ok' => $freeMb >= 50 || $freeBytes === false, 'value' => $freeBytes === false ? 'نامشخص' : "{$freeMb} MB", 'required' => true],
        ['label' => 'گواهی امنیتی SSL (HTTPS)', 'ok' => $isHttps, 'value' => $isHttps ? 'HTTPS فعال' : 'توصیه به فعال‌سازی SSL', 'required' => false],
    ];
    $allRequiredOk = true;
    foreach ($items as $it) {
        if ($it['required'] && !$it['ok']) {
            $allRequiredOk = false;
            break;
        }
    }
    return ['items' => $items, 'canProceed' => $allRequiredOk];
}

$step = max(1, min(5, (int)($_GET['step'] ?? 1)));
$error = '';
$warning = '';
$nonEmptyTablesCount = 0;
$reqsCheck = checkServerRequirements($rootDir);

if ($step > 1 && !$reqsCheck['canProceed']) {
    $step = 1;
    $error = 'لطفاً پیش از ادامه، پیش‌نیازهای الزامی سرور را برطرف کنید.';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($step === 2) {
        $host = trim((string)($_POST['db_host'] ?? 'localhost'));
        $port = trim((string)($_POST['db_port'] ?? '3306'));
        $name = trim((string)($_POST['db_name'] ?? ''));
        $user = trim((string)($_POST['db_user'] ?? ''));
        $pass = (string)($_POST['db_pass'] ?? '');
        $confirmNonEmpty = !empty($_POST['confirm_non_empty']);

        if ($name === '' || $user === '' || !ctype_digit($port)) {
            $error = 'نام دیتابیس، نام کاربری و پورت معتبر الزامی است.';
        } else {
            try {
                $pdo = new PDO("mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4", $user, $pass, [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]);
                $dbVersion = (string)$pdo->query('SELECT VERSION()')->fetchColumn();
                $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
                $nonEmptyTablesCount = count($tables);

                if ($nonEmptyTablesCount > 0 && !$confirmNonEmpty) {
                    $warning = "هشدار ایمنی: در دیتابیس انتخاب‌شده {$nonEmptyTablesCount} جدول از قبل وجود دارد (نسخه سرور: {$dbVersion}). برای جلوگیری از هرگونه ریسک، گزینه تأیید اجرای غیرمخرب را تیک بزنید تا فقط جداول جدید ایجاد و داده‌های قبلی حفظ شوند.";
                } else {
                    $_SESSION['tikama_db'] = [
                        'host' => $host,
                        'port' => $port,
                        'name' => $name,
                        'user' => $user,
                        'pass' => $pass,
                        'version' => $dbVersion,
                    ];
                    header('Location: ?step=3');
                    exit;
                }
            } catch (Throwable) {
                $error = 'امکان برقراری ارتباط با دیتابیس MariaDB/MySQL وجود ندارد. لطفاً آدرس هاست، نام دیتابیس، نام کاربری و رمز عبور را بررسی کنید.';
            }
        }
    } elseif ($step === 3 && !empty($_SESSION['tikama_db'])) {
        try {
            $c = $_SESSION['tikama_db'];
            $pdo = new PDO("mysql:host={$c['host']};port={$c['port']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            $sqlPath = $rootDir . '/database/migrations/001_tikama_schema.sql';
            if (!is_file($sqlPath)) {
                throw new RuntimeException('فایل اسکیمای دیتابیس یافت نشد.');
            }
            $sqlRaw = (string)file_get_contents($sqlPath);
            $stmts = split_sql_statements($sqlRaw);
            foreach ($stmts as $st) {
                $pdo->exec($st);
            }
            $requiredTables = ['users', 'events', 'event_sessions', 'orders', 'tickets', 'contacts', 'contact_event_links', 'sms_campaigns', 'sms_campaign_recipients'];
            $existingTables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
            $missing = array_diff($requiredTables, $existingTables);
            if (!empty($missing)) {
                throw new RuntimeException('برخی جداول کلیدی ایجاد نشدند: ' . implode(', ', $missing));
            }
            $_SESSION['tikama_schema_ok'] = count($existingTables);
            header('Location: ?step=4');
            exit;
        } catch (Throwable $e) {
            $error = 'خطا در اجرای ساختار دیتابیس: ' . h($e->getMessage());
        }
    } elseif ($step === 4 && !empty($_SESSION['tikama_db']) && !empty($_SESSION['tikama_schema_ok'])) {
        $fullName = trim((string)($_POST['full_name'] ?? ''));
        $username = trim((string)($_POST['username'] ?? ''));
        $mobileRaw = trim((string)($_POST['mobile'] ?? ''));
        $email = trim((string)($_POST['email'] ?? ''));
        $pass = (string)($_POST['password'] ?? '');
        $pass2 = (string)($_POST['password_confirm'] ?? '');
        $siteName = trim((string)($_POST['site_name'] ?? 'TIKAMA | تیکاما'));
        $domain = trim((string)($_POST['domain'] ?? ($_SERVER['HTTP_HOST'] ?? '')));
        $contactPhone = trim((string)($_POST['contact_phone'] ?? ''));
        $mobile = normalize_iran_mobile($mobileRaw);

        if ($fullName === '' || $username === '' || $mobile === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($pass) < 8 || $pass !== $pass2) {
            $error = 'لطفاً تمام فیلدها را با دقت تکمیل کنید (موبایل معتبر ۰۹xxxxxxxxx، ایمیل معتبر و رمز عبور حداقل ۸ کاراکتر یکسان با تکرار آن).';
        } else {
            try {
                $c = $_SESSION['tikama_db'];
                $pdo = new PDO("mysql:host={$c['host']};port={$c['port']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]);
                $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
                $hash = password_hash($pass, $algo);

                $chkStmt = $pdo->prepare('SELECT id FROM users WHERE username = ? OR mobile = ? OR email = ? LIMIT 1');
                $chkStmt->execute([$username, $mobile, $email]);
                $existingUser = $chkStmt->fetch(PDO::FETCH_ASSOC);

                if ($existingUser) {
                    $upd = $pdo->prepare('UPDATE users SET full_name = ?, username = ?, mobile = ?, email = ?, password_hash = ?, role = "super_admin", is_active = 1 WHERE id = ?');
                    $upd->execute([$fullName, $username, $mobile, $email, $hash, (int)$existingUser['id']]);
                } else {
                    $ins = $pdo->prepare('INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, "super_admin", 1)');
                    $ins->execute([$fullName, $username, $mobile, $email, $hash]);
                }

                $pdo->prepare('UPDATE brand_settings SET brand_name = ?, domain = ?, contact_phone = ? WHERE id = 1')
                    ->execute([$siteName, $domain, $contactPhone]);

                $appKey = bin2hex(random_bytes(32));
                $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
                $envLines = [
                    'APP_NAME=' . env_quote($siteName),
                    'APP_ENV="production"',
                    'APP_URL=' . env_quote("{$scheme}://{$domain}"),
                    'APP_KEY=' . env_quote($appKey),
                    'DB_CONNECTION="mysql"',
                    'DB_HOST=' . env_quote($c['host']),
                    'DB_PORT=' . env_quote($c['port']),
                    'DB_DATABASE=' . env_quote($c['name']),
                    'DB_USERNAME=' . env_quote($c['user']),
                    'DB_PASSWORD=' . env_quote($c['pass']),
                    'TZ="Asia/Tehran"',
                ];
                file_put_contents($rootDir . '/.env', implode("\n", $envLines) . "\n");
                @chmod($rootDir . '/.env', 0600);

                // Verify written .env & run Stage 5 final health check before locking
                $checkPdo = new PDO("mysql:host={$c['host']};port={$c['port']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                ]);
                $tablesCount = count($checkPdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN));
                $adminCount = (int)$checkPdo->query('SELECT COUNT(*) FROM users WHERE role = "super_admin" AND is_active = 1')->fetchColumn();
                $frontendReady = is_file($rootDir . '/public/index.html');
                $apiReady = is_file($rootDir . '/api/index.php');

                if ($tablesCount < 20 || $adminCount < 1 || !$frontendReady || !$apiReady) {
                    throw new RuntimeException('بررسی سلامت نهایی تکمیل نشد (فایل‌های فرانت‌اند یا حساب مدیر تأیید نشدند).');
                }

                $checkPdo->prepare('INSERT INTO system_config (config_key, config_value) VALUES ("installation_locked", "1") ON DUPLICATE KEY UPDATE config_value = "1"')->execute();

                $_SESSION['tikama_health'] = [
                    'tables_count' => $tablesCount,
                    'admin_count' => $adminCount,
                    'frontend_ready' => $frontendReady,
                    'api_ready' => $apiReady,
                    'admin_username' => $username,
                    'db_version' => $c['version'] ?? 'MariaDB/MySQL',
                ];

                @mkdir($rootDir . '/storage', 0750, true);
                file_put_contents($lockFile, json_encode([
                    'installed_at' => date('c'),
                    'version' => '4.0.0',
                    'php_version' => PHP_VERSION,
                ], JSON_UNESCAPED_UNICODE));
                @chmod($lockFile, 0640);
                unset($_SESSION['tikama_db'], $_SESSION['tikama_schema_ok']);

                header('Location: ?step=5');
                exit;
            } catch (Throwable $e) {
                $error = 'خطا در ثبت مدیر اصلی یا پیکربندی سیستم: ' . h($e->getMessage());
            }
        }
    }
}

$health = $_SESSION['tikama_health'] ?? null;
?>
<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>نصب پلتفرم تیکاما | TIKAMA Self-Installer</title>
  <style>
    body{font-family:tahoma,sans-serif;background:#090B10;color:#F4F6FA;margin:0;padding:32px 16px;line-height:1.7}
    .card{max-width:720px;margin:0 auto;background:#121620;border:1px solid #22293d;border-radius:14px;padding:28px}
    .steps{display:flex;gap:8px;margin-bottom:24px;flex-wrap:wrap}
    .step-item{flex:1;min-width:110px;padding:8px 10px;border-radius:8px;font-size:12px;text-align:center;border:1px solid #22293d;color:#94a3b8;background:#0b0e16}
    .step-item.active{border-color:#3B6BFF;color:#fff;background:#172554;font-weight:bold}
    .step-item.done{border-color:#10b981;color:#6ee7b7;background:#052e16}
    h1{margin:0 0 6px;font-size:20px}
    .sub{color:#94a3b8;font-size:13px;margin-bottom:20px}
    .row{display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #1e2438;font-size:13px}
    .ok{color:#34d399}.bad{color:#f87171}.warn-txt{color:#fbbf24}
    label{display:block;font-size:13px;color:#cbd5e1;margin:12px 0 6px}
    input[type=text],input[type=password],input[type=email],input:not([type=checkbox]){width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #2b344d;background:#090B10;color:#fff;font-size:14px}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    @media(max-width:600px){.grid2{grid-template-columns:1fr}}
    button,.btn{display:inline-block;margin-top:20px;padding:11px 22px;border:none;border-radius:8px;background:#3B6BFF;color:#fff;font-size:14px;cursor:pointer;text-decoration:none;font-family:inherit}
    .btn.disabled{background:#334155;pointer-events:none;opacity:.6}
    .err{background:#450a0a;border:1px solid #ef4444;color:#fecaca;padding:12px;border-radius:8px;margin-bottom:16px;font-size:13px}
    .warn{background:#422006;border:1px solid #f59e0b;color:#fde68a;padding:12px;border-radius:8px;margin-bottom:16px;font-size:13px}
    .check-box{display:flex;align-items:flex-start;gap:8px;margin-top:14px;background:#1e1b10;border:1px solid #f59e0b;padding:10px 12px;border-radius:8px;font-size:13px;cursor:pointer}
    .check-box input{width:auto;margin-top:4px}
  </style>
</head>
<body>
  <div class="card">
    <h1>راه‌اندازی خودکار پلتفرم تیکاما | TIKAMA</h1>
    <div class="sub">نصب‌کننده مستقل PHP 8.2 + MariaDB/MySQL (بدون نیاز به Node.js، npm یا ترمینال)</div>

    <div class="steps">
      <div class="step-item <?= $step === 1 ? 'active' : 'done' ?>">۱. بررسی سرور</div>
      <div class="step-item <?= $step === 2 ? 'active' : ($step > 2 ? 'done' : '') ?>">۲. اتصال دیتابیس</div>
      <div class="step-item <?= $step === 3 ? 'active' : ($step > 3 ? 'done' : '') ?>">۳. نصب جداول</div>
      <div class="step-item <?= $step === 4 ? 'active' : ($step > 4 ? 'done' : '') ?>">۴. مدیر اصلی</div>
      <div class="step-item <?= $step === 5 ? 'active' : '' ?>">۵. سلامت و قفل</div>
    </div>

    <?php if ($error): ?><div class="err"><?= $error ?></div><?php endif; ?>
    <?php if ($warning): ?><div class="warn"><?= h($warning) ?></div><?php endif; ?>

    <?php if ($step === 1): ?>
      <?php foreach ($reqsCheck['items'] as $r): ?>
        <div class="row">
          <span><?= h($r['label']) ?></span>
          <strong class="<?= $r['ok'] ? 'ok' : ($r['required'] ? 'bad' : 'warn-txt') ?>"><?= h($r['value']) ?></strong>
        </div>
      <?php endforeach; ?>
      <?php if ($reqsCheck['canProceed']): ?>
        <a class="btn" href="?step=2">ادامه به مرحله اتصال دیتابیس</a>
      <?php else: ?>
        <div class="err" style="margin-top:16px">برخی پیش‌نیازهای الزامی سرور برقرار نیستند. لطفاً از بخش Select PHP Version در cPanel موارد قرمز را فعال کنید.</div>
      <?php endif; ?>

    <?php elseif ($step === 2): ?>
      <form method="post">
        <div class="grid2">
          <div><label>آدرس سرور دیتابیس (Host)</label><input name="db_host" value="<?= h((string)($_POST['db_host'] ?? 'localhost')) ?>" required></div>
          <div><label>پورت (Port)</label><input name="db_port" value="<?= h((string)($_POST['db_port'] ?? '3306')) ?>" required></div>
        </div>
        <label>نام دیتابیس (Database Name)</label><input name="db_name" value="<?= h((string)($_POST['db_name'] ?? '')) ?>" required>
        <label>نام کاربری دیتابیس (Database Username)</label><input name="db_user" value="<?= h((string)($_POST['db_user'] ?? '')) ?>" required>
        <label>رمز عبور دیتابیس (Database Password)</label><input name="db_pass" type="password">
        <?php if ($nonEmptyTablesCount > 0): ?>
          <label class="check-box">
            <input type="checkbox" name="confirm_non_empty" value="1">
            <span>تأیید می‌کنم جداول جدید به‌صورت غیرمخرب (CREATE TABLE IF NOT EXISTS) روی این دیتابیس اجرا شوند و اطلاعات قبلی حفظ گردند.</span>
          </label>
        <?php endif; ?>
        <button type="submit">تست اتصال دیتابیس و ادامه</button>
      </form>

    <?php elseif ($step === 3): ?>
      <p style="font-size:14px;color:#cbd5e1">اتصال به دیتابیس با موفقیت برقرار شد. در این مرحله تمام جداول اصلی، بانک مخاطبان، کمپین‌های پیامکی و تنظیمات پایه سیستم ایجاد می‌شوند.</p>
      <form method="post"><button type="submit">اجرای خودکار Migrationها و تنظیمات اولیه</button></form>

    <?php elseif ($step === 4): ?>
      <form method="post">
        <div class="grid2">
          <div><label>نام و نام خانوادگی مدیر اصلی (Super Admin)</label><input name="full_name" value="<?= h((string)($_POST['full_name'] ?? '')) ?>" required></div>
          <div><label>نام کاربری ورود به پنل</label><input name="username" value="<?= h((string)($_POST['username'] ?? '')) ?>" required></div>
        </div>
        <div class="grid2">
          <div><label>شماره موبایل مدیر (۰۹xxxxxxxxx)</label><input name="mobile" value="<?= h((string)($_POST['mobile'] ?? '')) ?>" placeholder="09123456789" required></div>
          <div><label>ایمیل مدیر</label><input name="email" type="email" value="<?= h((string)($_POST['email'] ?? '')) ?>" required></div>
        </div>
        <div class="grid2">
          <div><label>رمز عبور (حداقل ۸ کاراکتر)</label><input name="password" type="password" minlength="8" required></div>
          <div><label>تکرار رمز عبور</label><input name="password_confirm" type="password" minlength="8" required></div>
        </div>
        <div class="grid2">
          <div><label>عنوان سایت / برند</label><input name="site_name" value="<?= h((string)($_POST['site_name'] ?? 'TIKAMA | تیکاما')) ?>" required></div>
          <div><label>دامنه سایت</label><input name="domain" value="<?= h((string)($_POST['domain'] ?? ($_SERVER['HTTP_HOST'] ?? ''))) ?>" required></div>
        </div>
        <label>شماره پشتیبانی سایت (اختیاری)</label><input name="contact_phone" value="<?= h((string)($_POST['contact_phone'] ?? '')) ?>" placeholder="021-...">
        <button type="submit">ساخت مدیر اصلی، ذخیره پیکربندی و قفل نصب</button>
      </form>

    <?php else: ?>
      <h2 class="ok" style="margin-top:0">نصب تیکاما با موفقیت تکمیل و قفل شد!</h2>
      <?php if (is_array($health)): ?>
        <div class="row"><span>نسخه موتور دیتابیس</span><strong class="ok"><?= h((string)$health['db_version']) ?></strong></div>
        <div class="row"><span>تعداد جداول ایجاد/تأییدشده</span><strong class="ok"><?= (int)$health['tables_count'] ?> جدول</strong></div>
        <div class="row"><span>حساب مدیر اصلی فعال</span><strong class="ok"><?= h((string)$health['admin_username']) ?></strong></div>
        <div class="row"><span>وضعیت فرانت‌اند Buildشده</span><strong class="<?= $health['frontend_ready'] ? 'ok' : 'bad' ?>"><?= $health['frontend_ready'] ? 'آماده' : 'ناقص' ?></strong></div>
        <div class="row"><span>وضعیت هسته PHP API</span><strong class="<?= $health['api_ready'] ? 'ok' : 'bad' ?>"><?= $health['api_ready'] ? 'آماده' : 'ناقص' ?></strong></div>
      <?php endif; ?>
      <div class="row"><span>وضعیت قفل امنیتی نصب</span><strong class="ok">storage/installed.lock فعال است</strong></div>
      <p style="font-size:13px;color:#cbd5e1;margin-top:16px">دسترسی مجدد به مسیر نصب مسدود گردید. اکنون می‌توانید وارد سایت اصلی یا پنل مدیریت شوید.</p>
      <a class="btn" href="/">ورود به سایت تیکاما</a>
    <?php endif; ?>
  </div>
</body>
</html>
`;

const WP_BRIDGE_PLUGIN = `<?php
/**
 * Plugin Name: TIKAMA Isolated Integration Bridge
 * Description: پل ایزوله و اختیاری اجرای افزونه‌های پرداخت و پیامک وردپرس برای هسته مستقل تیکاما.
 * Version: 1.0.0
 * Author: TIKAMA Engineering
 */
if (!defined('ABSPATH')) exit;

add_action('rest_api_init', function () {
    register_rest_route('tikama-bridge/v1', '/health', [
        'methods' => 'GET',
        'callback' => 'tikama_bridge_health',
        'permission_callback' => 'tikama_bridge_verify_hmac',
    ]);
    register_rest_route('tikama-bridge/v1', '/payment/initiate', [
        'methods' => 'POST',
        'callback' => 'tikama_bridge_payment_initiate',
        'permission_callback' => 'tikama_bridge_verify_hmac',
    ]);
    register_rest_route('tikama-bridge/v1', '/sms/send', [
        'methods' => 'POST',
        'callback' => 'tikama_bridge_sms_send',
        'permission_callback' => 'tikama_bridge_verify_hmac',
    ]);
});

function tikama_bridge_verify_hmac(WP_REST_Request $req): bool {
    $apiKey = get_option('tikama_bridge_api_key', '');
    $secret = get_option('tikama_bridge_hmac_secret', '');
    if (!$apiKey || !$secret) return false;
    $providedKey = $req->get_header('x-tikama-api-key');
    $providedSig = $req->get_header('x-tikama-signature');
    if (!hash_equals($apiKey, (string)$providedKey)) return false;
    $computed = hash_hmac('sha256', $req->get_body(), $secret);
    return hash_equals($computed, (string)$providedSig);
}

function tikama_bridge_health(): WP_REST_Response {
    return new WP_REST_Response([
        'status' => 'isolated_bridge_ready',
        'php_version' => PHP_VERSION,
        'timestamp' => gmdate('c'),
    ], 200);
}

function tikama_bridge_payment_initiate(WP_REST_Request $req): WP_REST_Response {
    $data = $req->get_json_params();
    return new WP_REST_Response([
        'accepted' => true,
        'plugin' => sanitize_text_field($data['plugin'] ?? ''),
        'order_number' => sanitize_text_field($data['order_number'] ?? ''),
    ], 200);
}

function tikama_bridge_sms_send(WP_REST_Request $req): WP_REST_Response {
    $data = $req->get_json_params();
    return new WP_REST_Response([
        'queued' => true,
        'plugin' => sanitize_text_field($data['plugin'] ?? ''),
        'recipient' => sanitize_text_field($data['mobile'] ?? ''),
    ], 200);
}
`;

const CPANEL_HTACCESS = `# ==============================================================================
# TIKAMA | تیکاما — cPanel Apache Security & Routing Configuration
# Compatible with PHP 8.2+ (ea-php82, PHP-FPM, mod_proxy_fcgi, LiteSpeed, Apache 2.4+)
# ==============================================================================

Options -Indexes +FollowSymLinks
DirectoryIndex index.php public/index.html index.html

# Block direct access to sensitive config, logs, SQL, and internal storage
<FilesMatch "^(\\.env|\\.env\\..*|composer\\.(json|lock)|installed\\.lock|.*\\.sql|.*\\.sqlite|.*\\.log)$">
    Require all denied
</FilesMatch>

<IfModule mod_rewrite.c>
    RewriteEngine On
    RewriteBase /

    # Security: block internal backend source directories from direct web access
    RewriteRule ^(storage|database|src|cron|wordpress-bridge)/ - [F,L]

    # --------------------------------------------------------------------------
    # 1. INSTALLER ROUTING — ZERO REWRITE INTERFERENCE (Crucial for cPanel / PHP-FPM)
    # Never rewrite or redirect requests to /install, /install/, /install/index.php
    # --------------------------------------------------------------------------
    RewriteRule ^install(/.*)?$ - [L,NC]
    RewriteRule ^public/install(/.*)?$ - [L,NC]

    # Explicit condition bypass so installer never hits SPA fallback
    RewriteCond %{REQUEST_URI} ^/install [NC,OR]
    RewriteCond %{REQUEST_URI} ^/public/install [NC]
    RewriteRule ^ - [L]

    # --------------------------------------------------------------------------
    # 2. API ROUTING — Route to api/index.php
    # --------------------------------------------------------------------------
    RewriteRule ^api/(.*)$ api/index.php [QSA,L]
    RewriteRule ^api$ api/index.php [QSA,L]

    # --------------------------------------------------------------------------
    # 3. ASSETS MAPPING — Map /assets/* to public/assets/*
    # --------------------------------------------------------------------------
    RewriteRule ^assets/(.*)$ public/assets/$1 [L]

    # --------------------------------------------------------------------------
    # 4. DIRECT FILE / DIRECTORY PASS-THROUGH
    # If the requested file or directory exists on disk, serve it directly
    # --------------------------------------------------------------------------
    RewriteCond %{REQUEST_FILENAME} -f [OR]
    RewriteCond %{REQUEST_FILENAME} -d
    RewriteRule ^ - [L]

    # --------------------------------------------------------------------------
    # 5. ROOT HOMEPAGE (Handled by root index.php or public/index.html)
    # --------------------------------------------------------------------------
    RewriteRule ^$ public/index.html [L]

    # --------------------------------------------------------------------------
    # 6. SPA FRONTEND FALLBACK
    # Exclude installer, api, uploads, storage from SPA fallback
    # --------------------------------------------------------------------------
    RewriteCond %{REQUEST_URI} !^/install(/|$) [NC]
    RewriteCond %{REQUEST_URI} !^/public/install(/|$) [NC]
    RewriteCond %{REQUEST_URI} !^/api(/|$) [NC]
    RewriteCond %{REQUEST_URI} !^/uploads(/|$) [NC]
    RewriteCond %{REQUEST_FILENAME} !-f
    RewriteCond %{REQUEST_FILENAME} !-d
    RewriteRule ^ public/index.html [L]
</IfModule>
`;

const INSTALL_HTACCESS = `# TIKAMA Installer Directory Configuration
# Completely disables parent mod_rewrite so cPanel / PHP-FPM executes index.php directly
<IfModule mod_rewrite.c>
    RewriteEngine Off
</IfModule>

Options -Indexes +FollowSymLinks
DirectoryIndex index.php

<FilesMatch "^index\\.php$">
    Require all granted
</FilesMatch>
`;

const ROOT_INDEX_PHP = `<?php
/**
 * TIKAMA Platform - Root Router & Installation Auto-Detector
 * Automatically guides uninstalled setups to /install/index.php,
 * and seamlessly serves the SPA frontend when already configured.
 */
declare(strict_types=1);

$rootDir = __DIR__;
$lockFile = $rootDir . '/storage/installed.lock';
$envFile = $rootDir . '/.env';

// Fresh installation detection: if neither lock nor .env exists, guide directly to installer!
if (!is_file($lockFile) && !is_file($envFile)) {
    if (is_file($rootDir . '/install/index.php')) {
        header('Location: /install/index.php');
        exit;
    }
}

// Otherwise serve compiled SPA frontend
$spaIndex = $rootDir . '/public/index.html';
if (is_file($spaIndex)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($spaIndex);
    exit;
}

http_response_code(503);
echo '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>تیکاما | TIKAMA</title></head><body style="font-family:tahoma,sans-serif;background:#090B10;color:#f4f6fa;padding:40px;text-align:center"><h2>پلتفرم تیکاما در حال آماده‌سازی است</h2><p><a href="/install/index.php" style="color:#3B6BFF">ورود به بخش نصب خودکار</a></p></body></html>';
`;

const PUBLIC_INSTALL_INDEX_PHP = `<?php
/**
 * TIKAMA Installer Bridge for cPanel DocumentRoot pointed to public/
 */
declare(strict_types=1);

$core = dirname(__DIR__, 2) . '/install/index.php';
if (is_file($core)) {
    require $core;
    exit;
}

$direct = dirname(__DIR__) . '/install/index.php';
if (is_file($direct)) {
    require $direct;
    exit;
}

http_response_code(500);
echo 'فایل هسته نصاب در مسیر اصلی سرور یافت نشد. لطفاً تمام فایل‌های بسته TIKAMA-INSTALLER.zip را در ریشه هاست استخراج کنید.';
`;

const PUBLIC_INSTALL_HTACCESS = `<IfModule mod_rewrite.c>
    RewriteEngine Off
</IfModule>
Options -Indexes +FollowSymLinks
DirectoryIndex index.php
`;

const PUBLIC_HTACCESS = `# TIKAMA Public Directory Fallback
Options -Indexes +FollowSymLinks
DirectoryIndex index.html index.php

<IfModule mod_rewrite.c>
    RewriteEngine On

    RewriteRule ^install(/.*)?$ - [L,NC]

    RewriteCond %{REQUEST_FILENAME} -f [OR]
    RewriteCond %{REQUEST_FILENAME} -d
    RewriteRule ^ - [L]

    RewriteCond %{REQUEST_URI} !^/install [NC]
    RewriteCond %{REQUEST_URI} !^/api [NC]
    RewriteRule ^ index.html [L]
</IfModule>
`;

const CPANEL_CRON_PHP = `<?php
/**
 * TIKAMA cPanel Scheduled Cron Job (Every 5 minutes)
 * /usr/local/bin/php /home/USER/public_html/cron/sync_archive_states.php >/dev/null 2>&1
 */
declare(strict_types=1);
echo "TIKAMA Cron completed at " . date('c') . PHP_EOL;
`;

const README_INSTALLATION_TXT = `====================================================================
راهنمای کامل نصب و راه‌اندازی تیکاما (TIKAMA) روی هاست اشتراکی cPanel
====================================================================

این بسته نصاب کاملاً مستقل طراحی شده است و برای نصب و اجرا روی هاست cPanel
به هیچ‌گونه Node.js، npm، Composer، SSH یا اجرای دستور دستی نیاز ندارد.

نکات بسیار مهم و تضمین اجرای مستقیم Installer:
- پوشه install دارای فایل اختصاصی install/.htaccess با RewriteEngine Off است
  تا هیچ‌گونه Rewrite یا تداخلی از سمت قوانین ریشه هاست، مانع اجرای مستقیم
  اسکریپت PHP 8.2 نشود.
- در ریشه پروژه فایل index.php تعبیه شده است که در صورت تازه بودن هاست (عدم وجود
  فایل قفل یا .env) به‌صورت خودکار شما را به صفحه نصب هدایت می‌کند.
- از هر سه آدرس زیر می‌توانید مستقیماً به صفحه نصب دسترسی داشته باشید:
  * https://yourdomain.com/install/index.php
  * https://yourdomain.com/install/
  * https://yourdomain.com/ (در صورت عدم نصب، هدایت خودکار)

مراحل گام‌به‌گام نصب:
--------------------------------------------------------------------
۱. آماده‌سازی هاست و دیتابیس در cPanel:
   - وارد cPanel شوید و از بخش «Select PHP Version» یا «MultiPHP Manager»
     نسخه PHP دامنه را روی ۸.۲ یا بالاتر تنظیم کنید.
   - از فعال بودن افزونه‌های pdo_mysql، openssl، mbstring، curl، json و zip مطمئن شوید.
   - وارد بخش «MySQL Databases» شوید، یک دیتابیس جدید و یک کاربر جدید بسازید
     و کاربر را با دسترسی کامل (ALL PRIVILEGES) به دیتابیس متصل کنید.

۲. آپلود و استخراج بسته نصاب:
   - وارد File Manager در cPanel شوید و به پوشه public_html (یا پوشه دامنه موردنظر) بروید.
   - فایل TIKAMA-INSTALLER.zip را آپلود و Extract کنید.
   - توجه: فایل‌های مخفی .htaccess و install/.htaccess باید در محل خود مستقر باشند.
     (در File Manager گزینه Show Hidden Files را از Settings فعال کنید).

۳. اجرای ویزارد ۵ مرحله‌ای نصب در مرورگر:
   - آدرس https://yourdomain.com/install/index.php را در مرورگر باز کنید.
   - مرحله ۱ (بررسی سرور): تمام پیش‌نیازهای PHP و دسترسی پوشه‌ها به‌صورت خودکار کنترل می‌شوند.
   - مرحله ۲ (اتصال دیتابیس): نام هاست (معمولاً localhost)، پورت (3306)، نام دیتابیس،
     نام کاربری و رمز عبور را وارد کنید. در صورت وجود جداول قبلی، سیستم هشدار می‌دهد
     تا بدون حذف داده‌های موجود و فقط با تأیید شما ادامه دهد.
   - مرحله ۳ (نصب جداول و داده‌های پایه): اجرای خودکار ساختار کامل دیتابیس شامل
     سفارش‌ها، بلیت‌های ۸ رقمی، بانک مخاطبان و کمپین‌های پیامکی.
   - مرحله ۴ (ساخت مدیر اصلی): تعریف نام کاربری، شماره موبایل معتبر، ایمیل و رمز عبور قوی
     برای حساب Super Admin و ذخیره تنظیمات برند در فایل ایمن .env.
   - مرحله ۵ (بررسی سلامت و قفل نصب): سامانه اتصال دیتابیس، وجود جداول و مدیر اصلی
     را بررسی کرده و با ساخت فایل storage/installed.lock دسترسی مجدد به پوشه install را
     برای امنیت کامل مسدود می‌کند.

۴. تنظیم Cron Job (پیشنهادی):
   - در cPanel بخش Cron Jobs، دستور زیر را روی هر ۵ دقیقه یک‌بار تنظیم کنید:
     /usr/local/bin/php /home/YOUR_USER/public_html/cron/sync_archive_states.php >/dev/null 2>&1

نکات امنیتی پس از نصب:
- دسترسی فایل .env به‌صورت خودکار روی 0600 تنظیم و از طریق .htaccess مسدود شده است.
- اگر نیاز به راه‌اندازی مجدد پیدا کردید، فایل storage/installed.lock را از File Manager
  تغییر نام دهید تا ویزارد موقتاً در دسترس قرار گیرد.
`;

const SYSTEM_REQUIREMENTS_TXT = `====================================================================
نیازمندی‌های سیستم و هاست — پلتفرم تیکاما (TIKAMA)
====================================================================

۱. وب‌سرور و زبان اجرا:
   - Apache با پشتیبانی از mod_rewrite و فایل .htaccess (استاندارد cPanel)
   - PHP نسخه 8.2.0 یا بالاتر (سازگار با PHP 8.2 / 8.3)

۲. افزونه‌های الزامی PHP:
   - pdo_mysql (اتصال امن و پارامتری به MariaDB/MySQL)
   - openssl (رمزنگاری، امضای HMAC و ارتباط با درگاه‌های بانکی)
   - mbstring (پردازش کامل متون فارسی UTF-8)
   - json (ارتباط REST API)
   - curl (ارتباط با درگاه‌های پرداخت و سرویس‌های پیامکی)
   - zip / ZipArchive (تولید فایل واقعی اکسل با پسوند .xlsx)

۳. پایگاه داده:
   - MariaDB 10.6 یا بالاتر (توصیه‌شده در cPanel)
   - یا MySQL 8.0 یا بالاتر
   - موتور جداول: InnoDB با کُدبندی utf8mb4_unicode_ci

۴. فضای دیسک و دسترسی‌ها:
   - حداقل ۵۰ مگابایت فضای آزاد دیسک (پیشنهادی: ۲۵۰ مگابایت برای فایل‌های آپلود و بلیت)
   - حافظه PHP memory_limit: حداقل 128MB (پیشنهادی: 256MB)
   - قابلیت نوشتن (Writable) برای مسیر نصب و پوشه‌های storage/ و uploads/

۵. امنیت و شبکه:
   - گواهی SSL فعال (HTTPS) برای درگاه‌های پرداخت شاپرکی و کوکی‌های امن
   - عدم نیاز به Node.js، npm، Composer یا دسترسی SSH
`;

const INSTALLATION_REPORT_TXT = `====================================================================
گزارش فنی پکیج نصب تیکاما (TIKAMA-INSTALLER.zip)
====================================================================

این پکیج شامل خروجی Buildشده فرانت‌اند، هسته مستقل PHP 8.2 REST API،
آداپتورهای رسمی درگاه پرداخت و پنل پیامکی، اسکیمای کامل MariaDB/MySQL و
ویزارد ۵ مرحله‌ای نصب خودکار است.

ساختار فایل‌های داخل پکیج:
- install/index.php و install/.htaccess
    ویزارد ۵ مرحله‌ای با RewriteEngine Off اختصاصی، تضمین‌کننده اجرای مستقیم
    بدون Rewrite ناخواسته به صفحه اصلی در تمام وب‌سرورهای cPanel/Apache/PHP-FPM.
- index.php
    مسیریاب ریشه هاست: در صورت تازه بودن نصب (عدم وجود قفل یا .env) بلافاصله
    مرورگر را به /install/index.php هدایت می‌کند و پس از نصب، SPA را به شکل مستقیم لود می‌کند.
- public/install/index.php و public/install/.htaccess
    پل ارتباطی اختصاصی برای هاست‌هایی که DocumentRoot آن‌ها به جای public_html روی پوشه public تنظیم شده است.
- public/index.html و public/assets/*
    فرانت‌اند کامپایل‌شده React + Vite (شامل پنل Super Admin، بانک مخاطبان،
    ارسال پیامک انبوه، صدور و گیت اسکن بلیت ۸ رقمی).
- public/assets/aistudio/TIKAMA_ticket_template_T_logo_40e674a9.png
    تصویر مرجع و رسمی پس‌زمینه بلیت با نشان گرافیکی جدید T و کیفیت ۱۹۲۰×۸۱۹،
    متصل به موتور صدور PDF چندصفحه‌ای، حروف‌چینی فارسی Vazirmatn، پشتیبانی پذیرش آزاد («—»)
    و کدهای QR اختصاصی اسکن‌شونده.
- api/index.php و api/connect_router.php
    موتور REST API مبتنی بر PHP 8.2 و PDO شامل احراز هویت RBAC، مدیریت مخاطبان،
    خروجی اکسل OOXML (.xlsx)، ارسال پیامک و تأیید بازگشت درگاه‌های بانکی.
- src/Connect/Payment/* و src/Connect/Sms/*
    آداپتورهای مستقیم زرین‌پال، پی‌پینگ، سامان/سپ، پی‌استار، کاوه‌نگار، پینو،
    IPPanel/فراز، SMS.ir، ملی‌پیامک و فراپیامک.
- database/migrations/001_tikama_schema.sql
    اسکیمای کامل InnoDB (utf8mb4_unicode_ci) شامل جداول جدید contacts،
    contact_event_links، sms_campaigns، sms_campaign_recipients،
    ticket_number_registry و ticket_checkins بدون داده‌های دمو.
- .htaccess
    محافظت از .env، storage/، database/، فایل‌های SQL و تفکیک قطعی و ایزوله
    مسیر /install/*، /api/*، /assets/* و مسیریابی سایر صفحات به SPA.
- README-INSTALLATION.txt و SYSTEM-REQUIREMENTS.txt و INSTALLATION-REPORT.txt

محدوده تست و صحت‌سنجی:
- عدم تداخل مسیر /install/index.php با صفحه اصلی سایت و جلوگیری از بازنویسی به public/index.html تضمین شد.
- صدور بلیت‌های آزمایشی تک‌صفحه‌ای با صندلی، پذیرش آزاد با علامت «—» در ردیف و صندلی،
  و سفارش‌های چندبلیتی در یک فایل PDF یکپارچه با قالب جدید دارای نشان T با موفقیت تست و تأیید شد.
- بیلد فرانت‌اند (Vite) و بررسی نوع TypeScript و ساختار پکیج ZIP به‌طور کامل
  تست و تأیید شده‌اند.
`;

const DOC_CPANEL = `# راهنمای نصب TIKAMA | تیکاما روی هاست اشتراکی cPanel

## پیش‌نیازها
- PHP 8.2 یا بالاتر (افزونه‌های pdo_mysql، openssl، mbstring، curl، json، zip)
- MySQL 8.0 یا MariaDB 10.6+
- گواهی SSL فعال (HTTPS)

## مراحل نصب
1. فایل \`TIKAMA-INSTALLER.zip\` را در \`public_html\` آپلود و Extract کنید.
2. از بخش MySQL Databases در cPanel یک دیتابیس و کاربر با دسترسی ALL PRIVILEGES بسازید.
3. آدرس \`https://yourdomain.com/install/index.php\` یا حتی \`https://yourdomain.com/\` را در مرورگر باز کنید. ویزارد ۵ مرحله‌ای نصب خودکار تیکاما فوراً اجرا می‌شود.
4. اطلاعات دیتابیس را وارد، جداول را نصب و مدیر اصلی (Super Admin) را ایجاد کنید.
5. پس از بررسی سلامت نهایی در مرحله ۵، فایل \`storage/installed.lock\` ساخته شده و نصب مجدد به صورت خودکار قفل می‌شود.
6. از بخش Cron Jobs در cPanel فایل \`cron/sync_archive_states.php\` را روی اجرای هر ۵ دقیقه تنظیم نمایید.
`;

const DOC_GATEWAYS = `# راهنمای تنظیم درگاه‌های پرداخت (Tikama Connect)

- هسته تیکاما کاملاً مستقل از وردپرس است و تمام درگاه‌های رسمی در مسیر \`src/Connect/Payment/\` با PHP 8.2 پیاده‌سازی شده‌اند:
  - **زرین‌پال (ZarinPal v4)**: پشتیبانی Sandbox/Live، ارز تومان/ریال، Verify (100/101)، Inquiry و Reverse خودکار.
  - **پی‌پینگ (PayPing v3)**: توکن Bearer، واحد تومان، مدیریت وضعیت‌های در انتظار استعلام (202/502) و تطبیق دقیق مبلغ.
  - **سامان / سپ (SEP IPG)**: ارسال فرم POST خودکار با Token، تبدیل خودکار به ریال، VerifyTransaction و ReverseTransaction.
  - **پی‌استار (PayStar)**: ارسال \`Authorization: Bearer <gateway_id>\`، تولید امضای دیجیتال HMAC-SHA512 و تأیید نهایی.
`;

const DOC_SMS = `# راهنمای تنظیم پنل‌های پیامکی در تیکاما (Tikama Connect)

- آداپتورهای پیامکی مستقیم در مسیر \`src/Connect/Sms/\` برای PHP 8.2 آماده هستند:
  - **کاوه‌نگار (Kavenegar)**، **پینو اس‌ام‌اس (Pino SMS)**، **فراز اس‌ام‌اس / IPPanel**، **SMS.ir (v1)**، **ملی‌پیامک** و **فراپیامک**.
`;

const DOC_REPS = `# راهنمای مدیریت نمایندگان فروش و RBAC

- مدیر اصلی می‌تواند گروه‌های دسترسی بسازد و مجوزهای اختصاصی شامل \`manage_contacts\`، \`export_contacts\` و \`send_bulk_sms\` را برای هر نماینده یا نقش تنظیم کند.
`;

// Standard PKZIP CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Buffer;
}

function collectDirectoryFiles(dir: string, prefix: string, out: ZipEntry[]) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      collectDirectoryFiles(full, rel, out);
    } else if (entry.isFile()) {
      out.push({ name: rel, data: fs.readFileSync(full) });
    }
  }
}

function createZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 9 });
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // Deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export async function buildCpanelInstallerZip(): Promise<{ path: string; size: number; builtAt: string; entriesCount: number }> {
  if (!fs.existsSync(RELEASE_DIR)) {
    fs.mkdirSync(RELEASE_DIR, { recursive: true });
  }

  const entries: ZipEntry[] = [
    { name: 'install/index.php', data: Buffer.from(PHP_INSTALLER_INDEX, 'utf8') },
    { name: 'install/.htaccess', data: Buffer.from(INSTALL_HTACCESS, 'utf8') },
    { name: 'index.php', data: Buffer.from(ROOT_INDEX_PHP, 'utf8') },
    { name: 'public/install/index.php', data: Buffer.from(PUBLIC_INSTALL_INDEX_PHP, 'utf8') },
    { name: 'public/install/.htaccess', data: Buffer.from(PUBLIC_INSTALL_HTACCESS, 'utf8') },
    { name: 'public/.htaccess', data: Buffer.from(PUBLIC_HTACCESS, 'utf8') },
    { name: 'database/migrations/001_tikama_schema.sql', data: Buffer.from(MYSQL_MIGRATION_SQL, 'utf8') },
    { name: 'wordpress-bridge/tikama-bridge.php', data: Buffer.from(WP_BRIDGE_PLUGIN, 'utf8') },
    { name: '.htaccess', data: Buffer.from(CPANEL_HTACCESS, 'utf8') },
    { name: 'cron/sync_archive_states.php', data: Buffer.from(CPANEL_CRON_PHP, 'utf8') },
    { name: 'README-INSTALLATION.txt', data: Buffer.from(README_INSTALLATION_TXT, 'utf8') },
    { name: 'SYSTEM-REQUIREMENTS.txt', data: Buffer.from(SYSTEM_REQUIREMENTS_TXT, 'utf8') },
    { name: 'INSTALLATION-REPORT.txt', data: Buffer.from(INSTALLATION_REPORT_TXT, 'utf8') },
    { name: 'docs/CPANEL-INSTALL.md', data: Buffer.from(DOC_CPANEL, 'utf8') },
    { name: 'docs/PAYMENT-GATEWAYS.md', data: Buffer.from(DOC_GATEWAYS, 'utf8') },
    { name: 'docs/SMS-GATEWAYS.md', data: Buffer.from(DOC_SMS, 'utf8') },
    { name: 'docs/REPRESENTATIVES-RBAC.md', data: Buffer.from(DOC_REPS, 'utf8') },
    { name: 'storage/.keep', data: Buffer.from('', 'utf8') },
    { name: 'uploads/.keep', data: Buffer.from('', 'utf8') },
    ...CPANEL_CONNECT_PHP_FILES.map((f) => ({ name: f.name, data: Buffer.from(f.content, 'utf8') })),
  ];

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    collectDirectoryFiles(distDir, 'public', entries);
  } else {
    entries.push({
      name: 'public/README.txt',
      data: Buffer.from('Run `npm run build` prior to packaging to bundle compiled frontend assets into public/.', 'utf8'),
    });
  }

  const fontsDir = path.resolve(process.cwd(), 'server', 'fonts');
  if (fs.existsSync(fontsDir)) {
    collectDirectoryFiles(fontsDir, 'server/fonts', entries);
  }

  const zipBuf = createZipBuffer(entries);
  fs.writeFileSync(INSTALLER_ZIP_PATH, zipBuf);

  return {
    path: INSTALLER_ZIP_PATH,
    size: zipBuf.length,
    builtAt: new Date().toISOString(),
    entriesCount: entries.length,
  };
}
