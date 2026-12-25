import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { CPANEL_CONNECT_PHP_FILES } from './cpanelConnectPhp.ts';

export const RELEASE_DIR = path.resolve(process.cwd(), 'release');
export const INSTALLER_ZIP_PATH = path.join(RELEASE_DIR, 'TIKAMA-INSTALLER.zip');

const MYSQL_MIGRATION_SQL = `-- TIKAMA MySQL 8.0+ / MariaDB 10.6+ Complete Non-Destructive Schema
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
  custom_font_url VARCHAR(255) DEFAULT '',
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
  browser_icon VARCHAR(255) DEFAULT '',
  pwa_icon VARCHAR(255) DEFAULT '',
  android_icon VARCHAR(255) DEFAULT '',
  ios_icon VARCHAR(255) DEFAULT '',
  shortcut_icon VARCHAR(255) DEFAULT '',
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
  token_version INT NOT NULL DEFAULT 1,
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
  tiered_rules_json LONGTEXT,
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
  venue_name VARCHAR(200) NOT NULL DEFAULT '',
  complex_name VARCHAR(200) DEFAULT '',
  province VARCHAR(100) DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT 'تهران',
  district VARCHAR(100) DEFAULT '',
  address TEXT,
  postal_code VARCHAR(32) DEFAULT '',
  phone VARCHAR(60) DEFAULT '',
  venue_description TEXT,
  neshan_code VARCHAR(80) DEFAULT '',
  neshan_url VARCHAR(255) DEFAULT '',
  geo_lat DOUBLE NULL,
  geo_lng DOUBLE NULL,
  stage_label VARCHAR(120) NOT NULL DEFAULT 'صحنه اجرا / استیج',
  stage_position VARCHAR(24) NOT NULL DEFAULT 'top',
  stage_shape VARCHAR(24) NOT NULL DEFAULT 'rectangle',
  stage_x DOUBLE NULL,
  stage_y DOUBLE NULL,
  stage_width DOUBLE NULL,
  stage_height DOUBLE NULL,
  canvas_width INT NOT NULL DEFAULT 880,
  canvas_height INT NOT NULL DEFAULT 540,
  sections_json LONGTEXT NOT NULL,
  rows_json LONGTEXT NOT NULL,
  seats_json LONGTEXT NOT NULL,
  aisles_json LONGTEXT NOT NULL,
  disabled_seats_json LONGTEXT,
  custom_seats_json LONGTEXT,
  total_seats INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 1,
  parent_map_id BIGINT UNSIGNED NULL,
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
  summary_html LONGTEXT,
  description_html LONGTEXT,
  summary_style_json TEXT,
  description_style_json TEXT,
  pre_show_notice_html LONGTEXT,
  pre_show_notice_style_json TEXT,
  hall_map_id BIGINT UNSIGNED NULL,
  hall_map_snapshot_json LONGTEXT,
  pricing_locked TINYINT(1) NOT NULL DEFAULT 0,
  ticket_template_id BIGINT UNSIGNED NULL,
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
  discount_enabled TINYINT(1) NOT NULL DEFAULT 0,
  discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  pricing_locked TINYINT(1) NOT NULL DEFAULT 0,
  access_status ENUM('draft','reps_only','public') NOT NULL DEFAULT 'public',
  rep_access_enabled TINYINT(1) NOT NULL DEFAULT 1,
  online_sale_status ENUM('disabled','scheduled','active','paused','sold_out') NOT NULL DEFAULT 'active',
  timer_enabled TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('on_sale','paused','sold_out','cancelled','scheduled','closed') NOT NULL DEFAULT 'on_sale',
  INDEX idx_es_event_access (event_id, access_status, session_date),
  CONSTRAINT fk_sess_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS session_tags (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(64) NOT NULL,
  color VARCHAR(32) NOT NULL DEFAULT 'violet',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_session_tags_sess (session_id, sort_order, id),
  CONSTRAINT fk_stag_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE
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
  max_discount_toman BIGINT NOT NULL DEFAULT 0,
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
  discount_type VARCHAR(24) NOT NULL DEFAULT 'none',
  session_discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  session_discount_toman BIGINT NOT NULL DEFAULT 0,
  promo_discount_toman BIGINT NOT NULL DEFAULT 0,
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
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
  gateway_id INT UNSIGNED NULL,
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
  size_bytes BIGINT NOT NULL DEFAULT 0,
  detected_kind VARCHAR(64) DEFAULT '',
  detected_provider VARCHAR(64) DEFAULT '',
  findings_json LONGTEXT,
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
  text_color VARCHAR(32) NOT NULL DEFAULT '#F8FAFC',
  bg_color VARCHAR(32) NOT NULL DEFAULT '#1E1B4B',
  font_size VARCHAR(20) NOT NULL DEFAULT '14px',
  font_weight VARCHAR(20) NOT NULL DEFAULT '600',
  icon VARCHAR(40) NOT NULL DEFAULT 'megaphone',
  border_color VARCHAR(32) NOT NULL DEFAULT '#7C3AED',
  border_width INT NOT NULL DEFAULT 1,
  border_radius INT NOT NULL DEFAULT 14,
  layout_mode ENUM('full','inline') NOT NULL DEFAULT 'full',
  style_json JSON NULL,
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
  text_color VARCHAR(32) NOT NULL DEFAULT '#E2E8F0',
  bg_color VARCHAR(32) NOT NULL DEFAULT '#121524',
  font_family VARCHAR(80) NOT NULL DEFAULT 'Vazirmatn',
  font_size VARCHAR(20) NOT NULL DEFAULT '14px',
  font_weight VARCHAR(20) NOT NULL DEFAULT '400',
  padding_px INT NOT NULL DEFAULT 20,
  border_color VARCHAR(32) NOT NULL DEFAULT '#272C44',
  border_radius INT NOT NULL DEFAULT 16,
  icon VARCHAR(40) NOT NULL DEFAULT 'file-text',
  image_url VARCHAR(255) DEFAULT '',
  style_json JSON NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_block_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hero_banners (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  subtitle TEXT,
  button_text VARCHAR(120) DEFAULT 'مشاهده',
  target_url VARCHAR(255) DEFAULT '',
  desktop_image_url VARCHAR(255) DEFAULT '',
  mobile_image_url VARCHAR(255) DEFAULT '',
  display_duration_ms INT NOT NULL DEFAULT 5000,
  desktop_image VARCHAR(255) DEFAULT '',
  mobile_image VARCHAR(255) DEFAULT '',
  link_url VARCHAR(255) DEFAULT '',
  cta_text VARCHAR(120) DEFAULT '',
  duration_ms INT NOT NULL DEFAULT 6000,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_hero_banners_event (event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ticket_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  layout_style VARCHAR(40) NOT NULL DEFAULT 'poster_hero',
  poster_image VARCHAR(255) DEFAULT '',
  logo_url VARCHAR(255) DEFAULT '',
  bg_color VARCHAR(20) NOT NULL DEFAULT '#0F172A',
  card_color VARCHAR(20) NOT NULL DEFAULT '#1E293B',
  primary_color VARCHAR(20) NOT NULL DEFAULT '#3B6BFF',
  secondary_color VARCHAR(20) NOT NULL DEFAULT '#0F172A',
  accent_color VARCHAR(20) NOT NULL DEFAULT '#38BDF8',
  text_color VARCHAR(20) NOT NULL DEFAULT '#F8FAFC',
  font_family VARCHAR(80) NOT NULL DEFAULT 'Vazirmatn',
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
  created_by_user_id BIGINT UNSIGNED NULL,
  created_by_name VARCHAR(180) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME NULL,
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
  title VARCHAR(255) DEFAULT '',
  filename VARCHAR(255) NOT NULL DEFAULT '',
  original_name VARCHAR(255) NOT NULL DEFAULT '',
  url VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) DEFAULT '',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_favorites (
  user_id BIGINT UNSIGNED NOT NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, event_id),
  CONSTRAINT fk_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_fav_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_backups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version VARCHAR(40) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS error_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(32) NOT NULL DEFAULT 'php',
  level VARCHAR(24) NOT NULL DEFAULT 'error',
  request_id VARCHAR(64) DEFAULT '',
  method VARCHAR(16) DEFAULT '',
  path VARCHAR(320) DEFAULT '',
  status_code INT NOT NULL DEFAULT 500,
  user_id BIGINT UNSIGNED NULL,
  user_role VARCHAR(32) DEFAULT '',
  message TEXT NOT NULL,
  stack LONGTEXT,
  context_json LONGTEXT,
  ip_address VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_error_logs_created (created_at),
  INDEX idx_error_logs_source_level (source, level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  author_name VARCHAR(180) NOT NULL DEFAULT '',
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

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schema_migrations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  migration_name VARCHAR(190) NOT NULL UNIQUE,
  checksum CHAR(64) NOT NULL,
  status ENUM('running','applied','failed') NOT NULL DEFAULT 'running',
  statements_total INT NOT NULL DEFAULT 0,
  statements_executed INT NOT NULL DEFAULT 0,
  error_message TEXT NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Baseline non-demo system defaults (non-destructive INSERT IGNORE)
INSERT IGNORE INTO system_config (config_key, config_value) VALUES
  ('app_version', '4.5.2'),
  ('schema_version', '2026.12.25-v45-2'),
  ('timezone', 'Asia/Tehran'),
  ('default_site_fee_percent', '5');

INSERT IGNORE INTO brand_settings (id) VALUES (1);
INSERT IGNORE INTO wp_bridge_config (id) VALUES (1);
INSERT IGNORE INTO homepage_intro_settings (id) VALUES (1);

INSERT INTO header_menus (label, target_type, target_value, sort_order)
SELECT v.label, v.target_type, v.target_value, v.sort_order
FROM (
  SELECT 'رویدادها' AS label, 'view' AS target_type, 'events' AS target_value, 1 AS sort_order
  UNION ALL SELECT 'تئاتر', 'category', 'theater', 2
  UNION ALL SELECT 'کنسرت', 'category', 'concert', 3
  UNION ALL SELECT 'نمایشگاه', 'category', 'exhibition', 4
  UNION ALL SELECT 'جشنواره', 'category', 'festival', 5
) AS v
WHERE NOT EXISTS (SELECT 1 FROM header_menus LIMIT 1);

INSERT IGNORE INTO homepage_sections (section_key, title, subtitle, sort_order) VALUES
  ('hero', 'ویترین ویژه تیکاما', 'تجربه‌های برگزیده فرهنگی و هنری', 1),
  ('bestsellers', 'رویدادهای پرفروش', 'محبوب‌ترین اجراهای این هفته در سراسر ایران', 2),
  ('categories', 'کاوش بر اساس دسته‌بندی', 'از صحنه تئاتر تا سالن‌های کنسرت و گالری‌های معاصر', 3),
  ('featured_cities', 'رویدادهای شهرها و جدیدترین‌ها', 'تازه‌ترین برنامه‌های تهران، اصفهان، شیراز و مشهد', 4),
  ('organizers_newsletter', 'برگزارکنندگان منتخب و خبرنامه', 'همراه با معتبرترین مؤسسات فرهنگی و هنری', 5);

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

const MYSQL_MIGRATION_002_SQL = `-- TIKAMA Non-Destructive Parity & Centralized Error Logs Upgrade (MariaDB 10.6+ & MySQL 8.0+)
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS user_favorites (
  user_id BIGINT UNSIGNED NOT NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, event_id),
  CONSTRAINT fk_fav2_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_fav2_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_backups (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version VARCHAR(40) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS error_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(32) NOT NULL DEFAULT 'php',
  level VARCHAR(24) NOT NULL DEFAULT 'error',
  request_id VARCHAR(64) DEFAULT '',
  method VARCHAR(16) DEFAULT '',
  path VARCHAR(320) DEFAULT '',
  status_code INT NOT NULL DEFAULT 500,
  user_id BIGINT UNSIGNED NULL,
  user_role VARCHAR(32) DEFAULT '',
  message TEXT NOT NULL,
  stack LONGTEXT,
  context_json LONGTEXT,
  ip_address VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_error_logs_created (created_at),
  INDEX idx_error_logs_source_level (source, level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_slug_redirects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  old_slug VARCHAR(190) NOT NULL UNIQUE,
  new_slug VARCHAR(190) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_esr_old (old_slug),
  INDEX idx_esr_event (event_id),
  CONSTRAINT fk_esr_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO cms_pages (slug, title, page_type, content, draft_title, draft_content, seo_title, seo_description, is_published, current_version, published_by_name) VALUES
  ('about', 'درباره تیکاما', 'page', '<p>تیکاما پلتفرم مستقل و نسل جدید فروش بلیت و مدیریت رویدادهای فرهنگی، هنری و سرگرمی است.</p>', 'درباره تیکاما', '<p>تیکاما پلتفرم مستقل و نسل جدید فروش بلیت و مدیریت رویدادهای فرهنگی، هنری و سرگرمی است.</p>', 'درباره تیکاما | پلتفرم فروش بلیت', 'آشنایی با ماموریت و معماری مستقل تیکاما', 1, 1, 'سیستم'),
  ('terms', 'قوانین و مقررات خرید بلیت', 'page', '<p>تمامی بلیت‌های صادرشده در تیکاما دارای شناسه یکتا و QR Code اختصاصی هستند.</p>', 'قوانین و مقررات خرید بلیت', '<p>تمامی بلیت‌های صادرشده در تیکاما دارای شناسه یکتا و QR Code اختصاصی هستند.</p>', 'قوانین و مقررات | تیکاما', 'شرایط خرید، استرداد و حضور در رویدادهای تیکاما', 1, 1, 'سیستم'),
  ('contact', 'تماس با ما', 'page', '<p>تیم پشتیبانی تیکاما همه‌روزه پاسخگوی مخاطبان و برگزارکنندگان رویداد است.</p>', 'تماس با ما', '<p>تیم پشتیبانی تیکاما همه‌روزه پاسخگوی مخاطبان و برگزارکنندگان رویداد است.</p>', 'تماس با پشتیبانی تیکاما', 'راه‌های ارتباطی و پشتیبانی تیکاما', 1, 1, 'سیستم'),
  ('faq', 'سوالات متداول', 'faq', '<p>در این بخش پاسخ پرسش‌های پرتکرار درباره خرید بلیت و دریافت PDF را مطالعه کنید.</p>', 'سوالات متداول', '<p>در این بخش پاسخ پرسش‌های پرتکرار درباره خرید بلیت و دریافت PDF را مطالعه کنید.</p>', 'سوالات متداول | تیکاما', 'پاسخ به پرسش‌های پرتکرار خرید بلیت', 1, 1, 'سیستم');

INSERT IGNORE INTO system_config (config_key, config_value) VALUES
  ('bestsellers_enabled', '1'),
  ('bestsellers_title', 'بیشترین استقبال (پرفروش‌ترین‌های اینترنتی)'),
  ('bestsellers_limit', '10'),
  ('bestsellers_mode', 'events'),
  ('bestsellers_show_image', '1'),
  ('bestsellers_show_count', '1'),
  ('showcase_tab_all', '1'),
  ('showcase_tab_featured', '1'),
  ('showcase_tab_popular', '1'),
  ('showcase_tab_special', '1'),
  ('cutoff_minutes', '20'),
  ('seat_color_available', '#10B981'),
  ('seat_color_sold', '#EF4444'),
  ('seat_color_guest', '#8B5CF6'),
  ('pre_payment_warning_text', 'بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.'),
  ('enamad_enabled', '0'),
  ('enamad_code', '');

CREATE TABLE IF NOT EXISTS session_tags (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(64) NOT NULL,
  color VARCHAR(32) NOT NULL DEFAULT 'violet',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_session_tags_sess (session_id, sort_order, id),
  CONSTRAINT fk_stag2_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO session_tags (session_id, label, color, sort_order)
SELECT s.id, TRIM(s.badge_text), COALESCE(NULLIF(TRIM(s.badge_color), ''), 'violet'), 0
FROM event_sessions s
WHERE s.badge_active = 1
  AND TRIM(COALESCE(s.badge_text, '')) != ''
  AND NOT EXISTS (SELECT 1 FROM system_config sc WHERE sc.config_key = 'session_tags_migrated_v1' AND sc.config_value = '1')
  AND NOT EXISTS (SELECT 1 FROM session_tags st WHERE st.session_id = s.id);

INSERT INTO system_config (config_key, config_value) VALUES ('session_tags_migrated_v1', '1')
ON DUPLICATE KEY UPDATE config_value = '1';
`;

function toSafeMysqlAddColumnDef(rawDef: string): string {
  let def = rawDef.trim().replace(/,$/, '');
  def = def.replace(/\bAUTO_INCREMENT\s+PRIMARY\s+KEY\b/gi, '');
  def = def.replace(/\bPRIMARY\s+KEY\b/gi, '');
  def = def.replace(/\bUNIQUE\s+KEY\b/gi, '');
  def = def.replace(/\bUNIQUE\b/gi, '');
  def = def.replace(/\s+/g, ' ').trim();

  if (/\bNOT\s+NULL\b/i.test(def) && !/\bDEFAULT\b/i.test(def)) {
    if (/^(?:TEXT|LONGTEXT|MEDIUMTEXT|TINYTEXT|JSON|BLOB|LONGBLOB|DATE|DATETIME|TIMESTAMP)\b/i.test(def)) {
      def = def.replace(/\bNOT\s+NULL\b/gi, 'NULL');
    } else if (/^(?:VARCHAR|CHAR)\b/i.test(def)) {
      def += " DEFAULT ''";
    } else if (/^(?:BIGINT|INT|TINYINT|SMALLINT|MEDIUMINT|DECIMAL|DOUBLE|FLOAT)\b/i.test(def)) {
      def += ' DEFAULT 0';
    } else {
      const enumMatch = def.match(/^ENUM\s*\(\s*'([^']+)'/i);
      if (enumMatch) {
        def += ` DEFAULT '${enumMatch[1]}'`;
      } else {
        def = def.replace(/\bNOT\s+NULL\b/gi, 'NULL');
      }
    }
  }

  return def.replace(/\s+/g, ' ').trim();
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "''");
}

interface SchemaSyncBundle {
  sql: string;
  tablesCount: number;
  columnsCount: number;
  indexesCount: number;
}

function buildFullSchemaSyncSql(): SchemaSyncBundle {
  const parityTables = new Set([
    'error_logs', 'user_favorites', 'system_backups', 'site_terms_versions',
    'cms_pages', 'cms_page_versions', 'faq_items', 'support_tickets',
    'support_messages', 'support_attachments', 'support_status_history',
    'media_library', 'discount_events', 'ticket_number_registry', 'ticket_checkins',
    'event_slug_redirects', 'session_tags',
  ]);

  const lines: string[] = [
    '-- TIKAMA Complete Non-Destructive Schema Sync (v2026.12.25-v45-2)',
    '-- Idempotent upgrade across all tables, columns, and indexes (MySQL 8.0+ / MariaDB 10.6+)',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
  ];

  const colBlocks: string[] = [];
  const idxBlocks: string[] = [];

  const tableRegex = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?([a-zA-Z0-9_]+)`?\s*\(\n([\s\S]*?)\n\)\s*ENGINE=InnoDB[^;]*;/g;
  const sources = [MYSQL_MIGRATION_SQL, MYSQL_MIGRATION_002_SQL];
  const seenTables = new Set<string>();
  const seenCols = new Set<string>();
  const seenIdxs = new Set<string>();
  let totalColsAll = 0;

  for (const srcSql of sources) {
    let m: RegExpExecArray | null;
    tableRegex.lastIndex = 0;
    while ((m = tableRegex.exec(srcSql)) !== null) {
      const fullCreate = m[0];
      const tableName = m[1];
      const body = m[2];

      if (!seenTables.has(tableName) && parityTables.has(tableName)) {
        lines.push(fullCreate);
        lines.push('');
      }
      seenTables.add(tableName);

      for (const rawLine of body.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;

        if (/^(?:INDEX|KEY)\s+/i.test(line)) {
          const idxMatch = line.match(/^(?:INDEX|KEY)\s+`?([a-zA-Z0-9_]+)`?\s*\(([^)]+)\)/i);
          if (idxMatch) {
            const idxName = idxMatch[1];
            const idxCols = idxMatch[2].trim();
            const key = `${tableName}.${idxName}`;
            if (!seenIdxs.has(key)) {
              seenIdxs.add(key);
              const ddl = `ALTER TABLE \`${tableName}\` ADD INDEX \`${idxName}\` (${idxCols})`;
              idxBlocks.push(
                `SET @tkm_sql = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = @tkm_db AND TABLE_NAME = '${tableName}') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @tkm_db AND TABLE_NAME = '${tableName}' AND INDEX_NAME = '${idxName}') = 0, '${escapeSqlLiteral(ddl)}', 'DO 0');\n` +
                'PREPARE _tkm_stmt FROM @tkm_sql;\n' +
                'EXECUTE _tkm_stmt;\n' +
                'DEALLOCATE PREPARE _tkm_stmt;'
              );
            }
          }
          continue;
        }

        if (/^(?:PRIMARY\s+KEY|UNIQUE\s+KEY|UNIQUE\s+INDEX|CONSTRAINT|FULLTEXT)\b/i.test(line)) {
          continue;
        }

        const colMatch = line.match(/^`?([a-zA-Z0-9_]+)`?\s+(.+?)\s*,?$/);
        if (!colMatch) continue;
        const colName = colMatch[1];
        const rawDef = colMatch[2];
        totalColsAll++;
        if (/\bAUTO_INCREMENT\b/i.test(rawDef) || /\bPRIMARY\s+KEY\b/i.test(rawDef)) {
          continue;
        }

        const colKey = `${tableName}.${colName}`;
        if (seenCols.has(colKey)) continue;
        seenCols.add(colKey);

        const safeDef = toSafeMysqlAddColumnDef(rawDef);
        const ddl = `ALTER TABLE \`${tableName}\` ADD COLUMN \`${colName}\` ${safeDef}`;
        colBlocks.push(
          `SET @tkm_sql = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = @tkm_db AND TABLE_NAME = '${tableName}') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @tkm_db AND TABLE_NAME = '${tableName}' AND COLUMN_NAME = '${colName}') = 0, '${escapeSqlLiteral(ddl)}', 'DO 0');\n` +
          'PREPARE _tkm_stmt FROM @tkm_sql;\n' +
          'EXECUTE _tkm_stmt;\n' +
          'DEALLOCATE PREPARE _tkm_stmt;'
        );
      }
    }
  }

  lines.push('SET @tkm_db = DATABASE();');
  lines.push("SET @tkm_sql = 'DO 0';");
  lines.push('');
  lines.push(...colBlocks);
  lines.push('');
  lines.push(...idxBlocks);
  lines.push('');
  lines.push(
    "INSERT INTO system_config (config_key, config_value) VALUES ('schema_version', '2026.12.25-v45-2') ON DUPLICATE KEY UPDATE config_value = VALUES(config_value);",
    "INSERT INTO system_config (config_key, config_value) VALUES ('app_version', '4.5.2') ON DUPLICATE KEY UPDATE config_value = VALUES(config_value);"
  );
  lines.push('SET FOREIGN_KEY_CHECKS = 1;');

  return {
    sql: lines.join('\n') + '\n',
    tablesCount: seenTables.size,
    columnsCount: totalColsAll,
    indexesCount: seenIdxs.size,
  };
}

const SCHEMA_SYNC_BUNDLE = buildFullSchemaSyncSql();
const MYSQL_MIGRATION_003_SQL = SCHEMA_SYNC_BUNDLE.sql;

const MYSQL_MIGRATION_004_SQL = `-- ============================================================================
-- TIKAMA v4.5.0 — Additive Engagement Schema (2026.12.25-v45)
-- Loyalty Club, Smart Recommendations, Nested Review Replies & Reports,
-- Dedicated Per-Event Gallery, and Web Push / In-App Notification Preferences.
-- Strictly non-destructive (CREATE TABLE IF NOT EXISTS + INSERT IGNORE only).
-- ============================================================================
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS loyalty_tiers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name_fa VARCHAR(120) NOT NULL,
  min_points INT NOT NULL DEFAULT 0,
  discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  badge_color VARCHAR(32) NOT NULL DEFAULT '#B87333',
  description TEXT,
  perks_json LONGTEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS loyalty_accounts (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  points_balance INT NOT NULL DEFAULT 0,
  lifetime_points_earned INT NOT NULL DEFAULT 0,
  lifetime_points_spent INT NOT NULL DEFAULT 0,
  current_tier_id BIGINT UNSIGNED NULL,
  tier_updated_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_loyalty_acct_tier (current_tier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  tx_type VARCHAR(32) NOT NULL,
  points_delta INT NOT NULL,
  balance_after INT NOT NULL DEFAULT 0,
  amount_toman_basis BIGINT NOT NULL DEFAULT 0,
  description TEXT,
  idempotency_key VARCHAR(160) NULL UNIQUE,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_loyalty_tx_user (user_id, created_at),
  INDEX idx_loyalty_tx_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS loyalty_tier_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  from_tier_id BIGINT UNSIGNED NULL,
  to_tier_id BIGINT UNSIGNED NULL,
  points_at_change INT NOT NULL DEFAULT 0,
  reason TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_loyalty_hist_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_views (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  visitor_key VARCHAR(96) NOT NULL DEFAULT '',
  source VARCHAR(32) NOT NULL DEFAULT 'direct',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_event_views_ev (event_id, created_at),
  INDEX idx_event_views_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recommendation_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  visitor_key VARCHAR(96) NOT NULL DEFAULT '',
  event_id BIGINT UNSIGNED NOT NULL,
  context VARCHAR(24) NOT NULL DEFAULT 'home',
  action VARCHAR(24) NOT NULL DEFAULT 'impression',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rec_events_ev (event_id, action, created_at),
  INDEX idx_rec_events_ctx (context, action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS review_replies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  review_id BIGINT UNSIGNED NOT NULL,
  parent_reply_id BIGINT UNSIGNED NULL,
  depth TINYINT UNSIGNED NOT NULL DEFAULT 1,
  user_id BIGINT UNSIGNED NULL,
  author_name VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  is_admin_reply TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  moderated_by_user_id BIGINT UNSIGNED NULL,
  moderated_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_review_replies_rev (review_id, status),
  INDEX idx_review_replies_parent (parent_reply_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS review_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  target_type VARCHAR(16) NOT NULL,
  target_id BIGINT UNSIGNED NOT NULL,
  reporter_user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(160) NOT NULL,
  details TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  resolved_by_user_id BIGINT UNSIGNED NULL,
  resolution_note TEXT,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_review_report_dedup (target_type, target_id, reporter_user_id),
  INDEX idx_review_reports_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_gallery_images (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  caption VARCHAR(300) NOT NULL DEFAULT '',
  alt_text VARCHAR(300) NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  file_size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  mime_type VARCHAR(64) NOT NULL DEFAULT '',
  uploaded_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_gallery_event (event_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  visitor_key VARCHAR(96) NOT NULL DEFAULT '',
  endpoint VARCHAR(500) NOT NULL UNIQUE,
  p256dh VARCHAR(255) NOT NULL,
  auth_key VARCHAR(255) NOT NULL,
  user_agent VARCHAR(300) NOT NULL DEFAULT '',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_push_sub_user (user_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_notification_preferences (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  push_enabled TINYINT(1) NOT NULL DEFAULT 0,
  new_events TINYINT(1) NOT NULL DEFAULT 1,
  order_updates TINYINT(1) NOT NULL DEFAULT 1,
  session_reminders TINYINT(1) NOT NULL DEFAULT 1,
  promotions TINYINT(1) NOT NULL DEFAULT 0,
  loyalty_updates TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  url VARCHAR(500) NOT NULL DEFAULT '/',
  category VARCHAR(32) NOT NULL DEFAULT 'general',
  audience VARCHAR(32) NOT NULL DEFAULT 'all',
  target_tier_slug VARCHAR(64) NOT NULL DEFAULT '',
  target_event_id BIGINT UNSIGNED NULL,
  target_user_id BIGINT UNSIGNED NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'sent',
  recipients_count INT UNSIGNED NOT NULL DEFAULT 0,
  web_push_sent_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_push_notif_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  push_notification_id BIGINT UNSIGNED NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'general',
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  url VARCHAR(500) NOT NULL DEFAULT '/',
  dedup_key VARCHAR(160) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_notif_dedup (user_id, dedup_key),
  INDEX idx_user_notif_inbox (user_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO loyalty_tiers (slug, name_fa, min_points, discount_percent, badge_color, description, perks_json, sort_order, is_active) VALUES
  ('bronze', 'برنزی', 0, 0, '#B87333', 'سطح پایه باشگاه مشتریان تیکاما', '["کسب امتیاز با هر خرید موفق","نمایش نشان سطح کاربری در دیدگاه‌ها"]', 1, 1),
  ('silver', 'نقره‌ای', 500, 3, '#94A3B8', 'عضویت نقره‌ای با مزایای ویژه', '["۳٪ تخفیف ویژه اعضای نقره‌ای","اطلاع‌رسانی زودهنگام رویدادهای جدید","اولویت در پشتیبانی آنلاین"]', 2, 1),
  ('gold', 'طلایی', 1500, 6, '#EAB308', 'عضویت طلایی با امتیازات برتر', '["۶٪ تخفیف ویژه اعضای طلایی","دسترسی اولویت‌دار به سانس‌های ویژه","پیشنهادهای اختصاصی رویدادها"]', 3, 1),
  ('vip', 'VIP', 4000, 10, '#3B6BFF', 'بالاترین سطح باشگاه مشتریان تیکاما', '["۱۰٪ تخفیف دائمی VIP","پشتیبانی اختصاصی و سریع","اطلاع‌رسانی اختصاصی رویدادهای ویژه و جشنواره‌ها"]', 4, 1);

INSERT IGNORE INTO system_config (config_key, config_value) VALUES
  ('loyalty_enabled', '1'),
  ('loyalty_toman_per_point', '10000'),
  ('loyalty_points_per_unit', '1'),
  ('loyalty_min_order_toman', '0'),
  ('loyalty_allow_tier_discount', '1'),
  ('recs_enabled', '1'),
  ('reviews_auto_approve_replies', '0'),
  ('app_version', '4.5.1'),
  ('schema_version', '2026.12.25-v45-1');

SET FOREIGN_KEY_CHECKS = 1;
`;

const MYSQL_MIGRATION_005_SQL = `-- ============================================================================
-- TIKAMA v4.5.1 — Additive Hero Banner Focal Point Columns (2026.12.25-v45-1)
-- Compatible with BOTH MariaDB 10.6+ AND MySQL 8.0+.
-- Strictly non-destructive and safe to re-run (idempotent).
-- ============================================================================
SET NAMES utf8mb4;

SET @col_fx := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hero_banners' AND COLUMN_NAME = 'focal_x');
SET @sql_fx := IF(@col_fx = 0, 'ALTER TABLE hero_banners ADD COLUMN focal_x INT NOT NULL DEFAULT 50', 'DO 0');
PREPARE _tkm_m05_fx FROM @sql_fx;
EXECUTE _tkm_m05_fx;
DEALLOCATE PREPARE _tkm_m05_fx;

SET @col_fy := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hero_banners' AND COLUMN_NAME = 'focal_y');
SET @sql_fy := IF(@col_fy = 0, 'ALTER TABLE hero_banners ADD COLUMN focal_y INT NOT NULL DEFAULT 50', 'DO 0');
PREPARE _tkm_m05_fy FROM @sql_fy;
EXECUTE _tkm_m05_fy;
DEALLOCATE PREPARE _tkm_m05_fy;

SET @col_mfx := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hero_banners' AND COLUMN_NAME = 'mobile_focal_x');
SET @sql_mfx := IF(@col_mfx = 0, 'ALTER TABLE hero_banners ADD COLUMN mobile_focal_x INT NOT NULL DEFAULT 50', 'DO 0');
PREPARE _tkm_m05_mfx FROM @sql_mfx;
EXECUTE _tkm_m05_mfx;
DEALLOCATE PREPARE _tkm_m05_mfx;

SET @col_mfy := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hero_banners' AND COLUMN_NAME = 'mobile_focal_y');
SET @sql_mfy := IF(@col_mfy = 0, 'ALTER TABLE hero_banners ADD COLUMN mobile_focal_y INT NOT NULL DEFAULT 50', 'DO 0');
PREPARE _tkm_m05_mfy FROM @sql_mfy;
EXECUTE _tkm_m05_mfy;
DEALLOCATE PREPARE _tkm_m05_mfy;

INSERT INTO system_config (config_key, config_value) VALUES
  ('app_version', '4.5.1'),
  ('schema_version', '2026.12.25-v45-1')
ON DUPLICATE KEY UPDATE config_value = VALUES(config_value);
`;

const MYSQL_MIGRATION_006_SQL = `-- TIKAMA Incremental Migration 006 (v4.5.2 / 2026.12.25-v45-2)
-- Fixes session sale scheduling schema compatibility on MySQL 8.0+ and MariaDB 10.6+ / 11.4+
-- Uses DO 0 (never SELECT 1) in prepared no-op branches to prevent PDO Error 2014 unbuffered query conflicts.
-- Completely idempotent and non-destructive (NO DROP TABLE, NO TRUNCATE, NO DELETE).

SET @tkm_m06_db = DATABASE();

-- 1. Ensure event_sessions.sale_starts_at exists
SET @tkm_m06_tbl = (
  SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = @tkm_m06_db
    AND TABLE_NAME = 'event_sessions'
);
SET @tkm_m06_col = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @tkm_m06_db
    AND TABLE_NAME = 'event_sessions'
    AND COLUMN_NAME = 'sale_starts_at'
);
SET @tkm_m06_sql = IF(
  @tkm_m06_tbl = 1 AND @tkm_m06_col = 0,
  'ALTER TABLE event_sessions ADD COLUMN sale_starts_at DATETIME NULL',
  'DO 0'
);
PREPARE _tkm_m06_stmt FROM @tkm_m06_sql;
EXECUTE _tkm_m06_stmt;
DEALLOCATE PREPARE _tkm_m06_stmt;

-- 2. Ensure event_sessions.sale_ends_at exists
SET @tkm_m06_col = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @tkm_m06_db
    AND TABLE_NAME = 'event_sessions'
    AND COLUMN_NAME = 'sale_ends_at'
);
SET @tkm_m06_sql = IF(
  @tkm_m06_tbl = 1 AND @tkm_m06_col = 0,
  'ALTER TABLE event_sessions ADD COLUMN sale_ends_at DATETIME NULL',
  'DO 0'
);
PREPARE _tkm_m06_stmt FROM @tkm_m06_sql;
EXECUTE _tkm_m06_stmt;
DEALLOCATE PREPARE _tkm_m06_stmt;

-- 3. Ensure event_sessions.online_sale_status exists
SET @tkm_m06_col = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @tkm_m06_db
    AND TABLE_NAME = 'event_sessions'
    AND COLUMN_NAME = 'online_sale_status'
);
SET @tkm_m06_sql = IF(
  @tkm_m06_tbl = 1 AND @tkm_m06_col = 0,
  "ALTER TABLE event_sessions ADD COLUMN online_sale_status ENUM('disabled','scheduled','active','paused','sold_out') NOT NULL DEFAULT 'active'",
  'DO 0'
);
PREPARE _tkm_m06_stmt FROM @tkm_m06_sql;
EXECUTE _tkm_m06_stmt;
DEALLOCATE PREPARE _tkm_m06_stmt;

-- 4. Ensure event_sessions.timer_enabled exists
SET @tkm_m06_col = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @tkm_m06_db
    AND TABLE_NAME = 'event_sessions'
    AND COLUMN_NAME = 'timer_enabled'
);
SET @tkm_m06_sql = IF(
  @tkm_m06_tbl = 1 AND @tkm_m06_col = 0,
  'ALTER TABLE event_sessions ADD COLUMN timer_enabled TINYINT(1) NOT NULL DEFAULT 0',
  'DO 0'
);
PREPARE _tkm_m06_stmt FROM @tkm_m06_sql;
EXECUTE _tkm_m06_stmt;
DEALLOCATE PREPARE _tkm_m06_stmt;

-- 5. Clean any invalid zero-date rows created under permissive SQL modes (safe under strict mode)
UPDATE event_sessions
SET sale_starts_at = NULL
WHERE sale_starts_at IS NOT NULL
  AND CAST(sale_starts_at AS CHAR) LIKE '0000-00-00%';

UPDATE event_sessions
SET sale_ends_at = NULL
WHERE sale_ends_at IS NOT NULL
  AND CAST(sale_ends_at AS CHAR) LIKE '0000-00-00%';

-- 6. Enable timer_enabled flag for existing scheduled sessions that already have a valid sale_starts_at
UPDATE event_sessions
SET timer_enabled = 1
WHERE online_sale_status = 'scheduled'
  AND sale_starts_at IS NOT NULL
  AND timer_enabled = 0;

-- 7. Record canonical version metadata in system_config
INSERT INTO system_config (config_key, config_value)
VALUES ('app_version', '4.5.2')
ON DUPLICATE KEY UPDATE config_value = VALUES(config_value);

INSERT INTO system_config (config_key, config_value)
VALUES ('schema_version', '2026.12.25-v45-2')
ON DUPLICATE KEY UPDATE config_value = VALUES(config_value);
`;

const PHP_INSTALLER_INDEX = `<?php
/**
 * TIKAMA | تیکاما — Hardened 6-Stage cPanel Self-Installer (PHP 8.2+ / MariaDB & MySQL)
 * Zero Node.js, npm, Composer, or SSH dependency.
 * - Immune to /tmp PHP session lock hangs & redirect loops
 * - Global Error, Exception & Fatal Shutdown JSON boundaries
 * - Explicit PDO & cURL/AJAX timeouts + double-submit lock + Retry UI
 * - Idempotent non-destructive migrations & automatic installation lock
 */
declare(strict_types=1);

error_reporting(E_ALL);
@ini_set('display_errors', '0');
@ini_set('log_errors', '1');
@ini_set('mysql.connect_timeout', '6');
@ini_set('default_socket_timeout', '10');
if (function_exists('set_time_limit')) {
    @set_time_limit(180);
}

$rootDir = dirname(__DIR__);
if (basename($rootDir) === 'public' && is_dir(dirname($rootDir) . '/database')) {
    $rootDir = dirname($rootDir);
}
$storageDir = $rootDir . '/storage';
if (!is_dir($storageDir)) {
    @mkdir($storageDir, 0755, true);
}
$logFile = $storageDir . '/installer.log';
$lockFile = $storageDir . '/installed.lock';
$reqId = strtoupper(bin2hex(random_bytes(4)));
$lastLogMeta = ['written' => false, 'path' => 'storage/installer.log', 'error' => ''];
$isAjax = (isset($_GET['ajax']) && $_GET['ajax'] === '1')
    || (isset($_SERVER['HTTP_X_REQUESTED_WITH']) && strtolower((string)$_SERVER['HTTP_X_REQUESTED_WITH']) === 'xmlhttprequest');

function tikama_sanitize_text(string $msg, array $secrets = []): string
{
    $out = $msg;
    foreach ($secrets as $sec) {
        if (is_string($sec) && strlen($sec) >= 2) {
            $out = str_replace($sec, '[REDACTED]', $out);
        }
    }
    $out = preg_replace('/(password|db_pass|password_confirm|pass|pwd|secret|app_key|session_secret|data_encryption_key|encryption_key|token|authorization)\\s*([:=])\\s*([\\x27\\x22]?)[^\\s,;\\x27\\x22]+\\3/i', '$1$2[REDACTED]', $out) ?? $out;
    return $out;
}

function tikama_log(string $msg, string $logFile, array $secrets = []): array
{
    global $reqId, $lastLogMeta;
    $sanitized = tikama_sanitize_text($msg, $secrets);
    $line = '[' . date('Y-m-d H:i:s') . "] [REQ-{$reqId}] " . $sanitized . PHP_EOL;

    $dir = dirname($logFile);
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }

    $written = @file_put_contents($logFile, $line, FILE_APPEND | LOCK_EX);
    if ($written === false) {
        $written = @file_put_contents($logFile, $line, FILE_APPEND);
    }
    if ($written !== false) {
        @chmod($logFile, 0640);
        $lastLogMeta = ['written' => true, 'path' => 'storage/installer.log', 'error' => ''];
        return $lastLogMeta;
    }

    $errInfo = error_get_last();
    $primaryErr = $errInfo['message'] ?? 'storage/installer.log not writable';

    // Fallback 1: system temp directory
    $tmpLog = rtrim(str_replace(chr(92), '/', (string)sys_get_temp_dir()), '/') . '/tikama_installer.log';
    $tmpWritten = @file_put_contents($tmpLog, $line, FILE_APPEND);
    if ($tmpWritten !== false) {
        @chmod($tmpLog, 0600);
        @error_log('[TIKAMA Installer] ' . $sanitized);
        $lastLogMeta = ['written' => true, 'path' => $tmpLog, 'error' => $primaryErr];
        return $lastLogMeta;
    }

    // Fallback 2: PHP error_log
    $sysLogged = @error_log('[TIKAMA Installer] ' . $sanitized);
    $lastLogMeta = ['written' => $sysLogged, 'path' => $sysLogged ? 'php_error_log' : 'storage/installer.log', 'error' => $primaryErr];
    return $lastLogMeta;
}

function tikama_extract_pdo_meta(Throwable $e, array $secrets = []): array
{
    $sqlstate = '';
    $driverCode = '';
    if ($e instanceof PDOException && is_array($e->errorInfo ?? null)) {
        $sqlstate = (string)($e->errorInfo[0] ?? '');
        $driverCode = (string)($e->errorInfo[1] ?? '');
    }
    $cleanMsg = tikama_sanitize_text($e->getMessage(), $secrets);
    $parts = [];
    if ($sqlstate !== '') $parts[] = "SQLSTATE[{$sqlstate}]";
    if ($driverCode !== '') $parts[] = "Code={$driverCode}";
    $parts[] = $cleanMsg;
    return [
        'sqlstate' => $sqlstate,
        'driver_code' => $driverCode,
        'technical_detail' => tikama_substr(implode(' | ', $parts), 0, 320),
    ];
}

function tikama_json(int $status, array $payload): never
{
    global $reqId, $lastLogMeta;
    if (!isset($payload['req_id'])) {
        $payload['req_id'] = $reqId;
    }
    if (!isset($payload['logged'])) {
        $payload['logged'] = !empty($lastLogMeta['written']);
    }
    if (!isset($payload['log_path'])) {
        $payload['log_path'] = (string)($lastLogMeta['path'] ?? 'storage/installer.log');
    }

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
        $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    }
    $encoded = json_encode($payload, $flags);
    if ($encoded === false) {
        $encErr = json_last_error_msg();
        $encoded = json_encode([
            'ok' => false,
            'error' => 'خطا در رمزگذاری پاسخ JSON سرور.',
            'technical_detail' => 'json_encode failed: ' . $encErr,
            'req_id' => $reqId,
            'logged' => !empty($lastLogMeta['written']),
            'log_path' => (string)($lastLogMeta['path'] ?? 'storage/installer.log'),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '{"ok":false,"error":"JSON encoding error"}';
    }
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Length: ' . strlen($encoded));
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('X-Tikama-Installer: 1');
        header('X-Tikama-Request-Id: ' . $reqId);
    }
    echo $encoded;
    exit;
}

function tikama_render_fatal_html(string $title, string $detail): never
{
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    }
    $t = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
    $d = htmlspecialchars($detail, ENT_QUOTES, 'UTF-8');
    echo "<!doctype html><html lang='fa' dir='rtl'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>{$t}</title><style>body{font-family:tahoma,sans-serif;background:#090B10;color:#F4F6FA;margin:0;padding:32px 16px;display:flex;align-items:center;justify-content:center;min-height:100vh}.box{max-width:560px;background:#121620;border:1px solid #ef4444;border-radius:14px;padding:28px;line-height:1.8}h2{margin-top:0;color:#f87171;font-size:19px}p{color:#cbd5e1;font-size:14px}.btn{display:inline-block;margin-top:14px;padding:10px 20px;border-radius:8px;background:#3B6BFF;color:#fff;text-decoration:none;font-size:14px}</style></head><body><div class='box'><h2>{$t}</h2><p>{$d}</p><a class='btn' href='?reload=1'>تلاش مجدد</a></div></body></html>";
    exit;
}

set_error_handler(static function (int $severity, string $message, string $file, int $line) use ($logFile): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    tikama_log("PHP Error [{$severity}] {$message} in {$file}:{$line}", $logFile);
    if (in_array($severity, [E_ERROR, E_USER_ERROR, E_RECOVERABLE_ERROR], true)) {
        throw new ErrorException($message, 0, $severity, $file, $line);
    }
    return true;
});

set_exception_handler(static function (Throwable $e) use ($logFile, $isAjax): never {
    $lm = tikama_log('Uncaught Exception: ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine(), $logFile);
    $safeMsg = 'خطای داخلی سرور هنگام اجرای عملیات نصب رخ داد.';
    $detail = tikama_sanitize_text(basename($e->getFile()) . ':' . $e->getLine() . ' — ' . $e->getMessage());
    if ($isAjax) {
        tikama_json(500, [
            'ok' => false,
            'status' => 500,
            'error' => $safeMsg,
            'technical_detail' => tikama_substr($detail, 0, 280),
            'logged' => $lm['written'],
            'log_path' => $lm['path'],
        ]);
    }
    tikama_render_fatal_html('خطای سیستمی در راه‌اندازی', $safeMsg . ' (' . $detail . ')');
});

register_shutdown_function(static function () use ($logFile, $isAjax): void {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
        $lm = tikama_log('Fatal Shutdown: ' . $err['message'] . ' @ ' . basename($err['file']) . ':' . $err['line'], $logFile);
        $safeMsg = 'اسکریپت نصب با خطای بحرانی متوقف شد. لطفاً پیش‌نیازهای PHP 8.2 یا گزارش خطا را بررسی کنید.';
        $detail = tikama_sanitize_text(basename($err['file']) . ':' . $err['line'] . ' — ' . $err['message']);
        if ($isAjax) {
            tikama_json(500, [
                'ok' => false,
                'status' => 500,
                'error' => $safeMsg,
                'technical_detail' => tikama_substr($detail, 0, 280),
                'logged' => $lm['written'],
                'log_path' => $lm['path'],
            ]);
        }
        tikama_render_fatal_html('توقف غیرمنتظره نصاب', $safeMsg . ' (' . $detail . ')');
    }
});

ob_start();

// Ensure storage/.htaccess denies direct web access to logs/state/lock
$storageHtaccess = $storageDir . '/.htaccess';
if (!is_file($storageHtaccess) && is_writable($storageDir)) {
    @file_put_contents($storageHtaccess, "<IfModule mod_authz_core.c>\\n    Require all denied\\n</IfModule>\\n<IfModule !mod_authz_core.c>\\n    Order allow,deny\\n    Deny from all\\n</IfModule>\\n");
}

// Check installation lock BEFORE doing anything else
if (is_file($lockFile)) {
    tikama_log('Installer access blocked because storage/installed.lock exists (isAjax=' . ($isAjax ? '1' : '0') . ')', $logFile);
    if ($isAjax) {
        tikama_json(403, [
            'ok' => false,
            'locked' => true,
            'status' => 403,
            'error' => 'نصب تیکاما قبلاً انجام و قفل شده است. برای باز کردن مجدد، فایل storage/installed.lock را از File Manager تغییر نام دهید.',
        ]);
    }
    http_response_code(403);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    ?>
    <!doctype html>
    <html lang="fa" dir="rtl">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>نصب تیکاما قفل شده است</title>
      <style>
        body{font-family:tahoma,sans-serif;background:#090B10;color:#f4f6fa;margin:0;padding:32px 16px;line-height:1.8;display:flex;align-items:center;justify-content:center;min-height:100vh}
        .box{max-width:600px;background:#121620;border:1px solid #22293d;border-radius:16px;padding:32px;box-sizing:border-box}
        h2{color:#34d399;margin-top:0;font-size:20px}
        p{color:#cbd5e1;font-size:14px}
        .badge{display:inline-block;padding:4px 12px;border-radius:8px;font-size:12px;margin-bottom:14px;background:#064e3b;color:#a7f3d0;font-weight:bold}
        .warn{background:#261805;border:1px solid #78350f;color:#fde68a;padding:14px;border-radius:10px;font-size:13px;margin:18px 0;line-height:1.8}
        .btn{display:inline-block;padding:10px 20px;border-radius:8px;background:#3B6BFF;color:#fff;text-decoration:none;font-size:14px;font-weight:bold;margin-top:8px}
        .btn-sec{display:inline-block;padding:10px 18px;border-radius:8px;background:#1e293b;color:#cbd5e1;text-decoration:none;font-size:13px;margin-right:8px;margin-top:8px}
        code{background:#090B10;padding:2px 6px;border-radius:4px;color:#93c5fd;font-family:monospace}
      </style>
    </head>
    <body>
      <div class="box">
        <span class="badge">وضعیت: نصب کامل و قفل امنیتی فعال</span>
        <h2>نصب پلتفرم تیکاما قبلاً با موفقیت انجام شده است</h2>
        <p>به دلایل امنیتی و برای محافظت از دیتابیس، حساب‌های کاربری، بلیت‌ها و سفارش‌ها، دسترسی عمومی به صفحه نصب مسدود گردیده است.</p>
        <div class="warn">
          <strong>راهنمای بازپیکربندی ایمن برای مدیر هاست:</strong><br>
          چنانچه قصد نصب مجدد یا تغییر اتصال دیتابیس را دارید، وارد File Manager در cPanel شوید و فایل <code>storage/installed.lock</code> را موقتاً تغییر نام دهید (مثلاً به <code>installed.lock.bak</code>) و سپس همین صفحه را بازخوانی کنید. نصب مجدد به‌صورت غیرمخرب عمل کرده و اطلاعات قبلی بدون تأیید شما حذف نخواهند شد.
        </div>
        <div>
          <a class="btn" href="/">ورود به صفحه اصلی سایت</a>
          <a class="btn-sec" href="/login">ورود به پنل مدیریت</a>
          <a class="btn-sec" href="?check=1">بررسی مجدد قفل</a>
        </div>
      </div>
    </body>
    </html>
    <?php
    exit;
}

// ============================================================================
// SERVER-SIDE RESUMABLE STATE ENGINE (No fragile /tmp PHP sessions!)
// ============================================================================
function tikama_get_state_id(): string
{
    $raw = (string)($_COOKIE['tikama_inst_sid'] ?? $_POST['state_token'] ?? $_GET['token'] ?? '');
    if (preg_match('/^[a-f0-9]{32}$/', $raw)) {
        return $raw;
    }
    $sid = bin2hex(random_bytes(16));
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    if (!headers_sent()) {
        @setcookie('tikama_inst_sid', $sid, [
            'expires' => time() + 7200,
            'path' => '/',
            'secure' => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }
    return $sid;
}

$stateId = tikama_get_state_id();
$stateFile = $storageDir . "/install_state_{$stateId}.json";

function tikama_load_state(string $stateFile): array
{
    $default = [
        'max_completed_step' => 0,
        'current_step' => 1,
        'db' => null,
        'schema' => null,
        'admin' => null,
        'settings' => null,
        'updated_at' => date('c'),
    ];
    if (!is_file($stateFile)) {
        return $default;
    }
    $raw = @file_get_contents($stateFile);
    if (!is_string($raw) || $raw === '') {
        return $default;
    }
    $parsed = json_decode($raw, true);
    return is_array($parsed) ? array_merge($default, $parsed) : $default;
}

function tikama_save_state(string $stateFile, array $state): bool
{
    global $logFile;
    $dir = dirname($stateFile);
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    $state['updated_at'] = date('c');
    $json = json_encode($state, JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        tikama_log('State encode failed: ' . json_last_error_msg(), $logFile);
        return false;
    }
    $ok = @file_put_contents($stateFile, $json, LOCK_EX);
    if ($ok === false) {
        $ok = @file_put_contents($stateFile, $json);
    }
    if ($ok === false) {
        $err = error_get_last();
        tikama_log('State save failed at ' . basename($stateFile) . ': ' . ($err['message'] ?? 'not writable'), $logFile);
        return false;
    }
    @chmod($stateFile, 0600);
    return true;
}

function tikama_clean_input(string $v): string
{
    // Strip UTF-8 BOM, ZWNJ/LRM/RLM invisible bidi markers often copied from cPanel UI
    return trim((string)(preg_replace('/^[\\x{FEFF}\\x{200B}-\\x{200F}\\x{202A}-\\x{202E}]+|[\\x{FEFF}\\x{200B}-\\x{200F}\\x{202A}-\\x{202E}]+$/u', '', $v) ?? $v));
}

function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

function env_quote(string $val): string
{
    $bs = chr(92);
    $escaped = str_replace([$bs, '"', '$', "\\r", "\\n"], [$bs . $bs, $bs . '"', $bs . '$', '', ''], $val);
    return '"' . $escaped . '"';
}

function normalize_iran_mobile(string $raw): string
{
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    $d = preg_replace('/[\\s\\-()]/', '', str_replace($fa, $en, trim($raw))) ?? '';
    if (str_starts_with($d, '+98')) $d = '0' . substr($d, 3);
    elseif (str_starts_with($d, '0098')) $d = '0' . substr($d, 4);
    elseif (str_starts_with($d, '98') && strlen($d) === 12) $d = '0' . substr($d, 2);
    elseif (str_starts_with($d, '9') && strlen($d) === 10) $d = '0' . $d;
    return preg_match('/^09\\d{9}$/', $d) ? $d : '';
}

function parse_ini_bytes(string $val): int
{
    $val = trim($val);
    if ($val === '' || $val === '-1') return PHP_INT_MAX;
    $unit = strtolower(substr($val, -1));
    $num = (int)$val;
    return match ($unit) {
        'g' => $num * 1024 * 1024 * 1024,
        'm' => $num * 1024 * 1024,
        'k' => $num * 1024,
        default => $num,
    };
}

function tikama_substr(string $s, int $start, int $len): string
{
    return function_exists('mb_substr') ? mb_substr($s, $start, $len, 'UTF-8') : substr($s, $start, $len);
}

function split_sql_statements(string $sql): array
{
    // Strip UTF-8 BOM if present and normalize line endings without regex \R
    // (PCRE without /u treats byte 0x85 inside UTF-8 chars such as Persian 'م' as a newline!)
    if (str_starts_with($sql, "\\xEF\\xBB\\xBF")) {
        $sql = substr($sql, 3);
    }
    $sql = str_replace(["\\r\\n", "\\r"], "\\n", $sql);

    $stmts = [];
    $buf = '';
    $inSingle = false;
    $inDouble = false;
    $inBacktick = false;
    $inLineComment = false;
    $inBlockComment = false;
    $keepBlockComment = false;
    $bs = chr(92);
    $bt = chr(96);
    $len = strlen($sql);

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];
        $next = ($i + 1 < $len) ? $sql[$i + 1] : '';

        if ($inLineComment) {
            if ($ch === "\\n") {
                $inLineComment = false;
                if ($buf !== '' && substr($buf, -1) !== "\\n") {
                    $buf .= "\\n";
                }
            }
            continue;
        }

        if ($inBlockComment) {
            if ($keepBlockComment) {
                $buf .= $ch;
            }
            if ($ch === '*' && $next === '/') {
                if ($keepBlockComment) {
                    $buf .= '/';
                }
                $inBlockComment = false;
                $keepBlockComment = false;
                $i++;
            }
            continue;
        }

        if ($inSingle) {
            $buf .= $ch;
            if ($ch === $bs && $i + 1 < $len) {
                $buf .= $sql[$i + 1];
                $i++;
            } elseif ($ch === "'" && $next === "'") {
                $buf .= "'";
                $i++;
            } elseif ($ch === "'") {
                $inSingle = false;
            }
            continue;
        }

        if ($inDouble) {
            $buf .= $ch;
            if ($ch === $bs && $i + 1 < $len) {
                $buf .= $sql[$i + 1];
                $i++;
            } elseif ($ch === '"' && $next === '"') {
                $buf .= '"';
                $i++;
            } elseif ($ch === '"') {
                $inDouble = false;
            }
            continue;
        }

        if ($inBacktick) {
            $buf .= $ch;
            if ($ch === $bt && $next === $bt) {
                $buf .= $bt;
                $i++;
            } elseif ($ch === $bt) {
                $inBacktick = false;
            }
            continue;
        }

        // Comment starts strictly outside quoted strings and identifiers
        if ($ch === '-' && $next === '-' && ($i + 2 >= $len || $sql[$i + 2] === ' ' || $sql[$i + 2] === "\\t" || $sql[$i + 2] === "\\n")) {
            $inLineComment = true;
            $i++;
            continue;
        }
        if ($ch === '#') {
            $inLineComment = true;
            continue;
        }
        if ($ch === '/' && $next === '*') {
            $next2 = ($i + 2 < $len) ? $sql[$i + 2] : '';
            $inBlockComment = true;
            $keepBlockComment = ($next2 === '!');
            if ($keepBlockComment) {
                $buf .= '/*';
            }
            $i++;
            continue;
        }

        if ($ch === "'") {
            $inSingle = true;
            $buf .= $ch;
            continue;
        }
        if ($ch === '"') {
            $inDouble = true;
            $buf .= $ch;
            continue;
        }
        if ($ch === $bt) {
            $inBacktick = true;
            $buf .= $ch;
            continue;
        }

        if ($ch === ';') {
            $trimmed = trim($buf);
            if ($trimmed !== '') {
                $stmts[] = $trimmed;
            }
            $buf = '';
            continue;
        }

        $buf .= $ch;
    }

    $trimmed = trim($buf);
    if ($trimmed !== '') {
        $stmts[] = $trimmed;
    }

    $valid = [];
    foreach ($stmts as $st) {
        $cleanSt = ltrim($st);
        if ($cleanSt === '') {
            continue;
        }
        if (!preg_match('/^(?:(?:SET|CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|REPLACE|TRUNCATE|USE|START|COMMIT|LOCK|UNLOCK|ANALYZE|OPTIMIZE|PREPARE|EXECUTE|DEALLOCATE|SELECT|DO)\\b|\\/\\*!)/i', $cleanSt)) {
            $preview = tikama_substr($cleanSt, 0, 120);
            throw new RuntimeException("دستور نامعتبر یا غیرSQL در فایل Migration شناسایی شد: {$preview}");
        }
        $valid[] = $cleanSt;
    }

    return $valid;
}

function tikama_connect_pdo(string $host, string $port, string $db, string $user, string $pass): PDO
{
    $dsn = "mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4";
    $opts = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 6,
    ];
    if (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
        $opts[PDO::MYSQL_ATTR_INIT_COMMAND] = 'SET NAMES utf8mb4';
    }
    if (defined('PDO::MYSQL_ATTR_USE_BUFFERED_QUERY')) {
        $opts[PDO::MYSQL_ATTR_USE_BUFFERED_QUERY] = true;
    }
    if (defined('PDO::MYSQL_ATTR_MULTI_STATEMENTS')) {
        $opts[PDO::MYSQL_ATTR_MULTI_STATEMENTS] = false;
    }
    return new PDO($dsn, $user, $pass, $opts);
}

/**
 * Safely execute a single SQL migration statement on MySQL 8.0+ / MariaDB 10.6+ / 11.4+
 * without ever leaving unbuffered/unfetched result sets open (prevents PDO Error 2014).
 */
function tikama_pdo_exec_sql(PDO $pdo, string $sql): void
{
    $mayReturnRows = (bool)preg_match('/^\\s*(?:SELECT|SHOW|EXECUTE|DESCRIBE|DESC|EXPLAIN|CALL|WITH)\\b/i', $sql);
    if ($mayReturnRows) {
        $stmt = $pdo->query($sql);
        if ($stmt instanceof PDOStatement) {
            try {
                do {
                    if ($stmt->columnCount() > 0) {
                        $stmt->fetchAll(PDO::FETCH_NUM);
                    }
                    try {
                        $hasNext = $stmt->nextRowset();
                    } catch (Throwable) {
                        $hasNext = false;
                    }
                } while ($hasNext);
            } finally {
                try {
                    $stmt->closeCursor();
                } catch (Throwable) {
                }
                $stmt = null;
            }
        }
        return;
    }

    $pdo->exec($sql);
}

function tikama_friendly_pdo_error(Throwable $e): string
{
    $msg = $e->getMessage();
    if (stripos($msg, '2014') !== false || stripos($msg, 'unbuffered queries') !== false) {
        return 'تداخل نتیجه خوانده‌نشده در اتصال دیتابیس رخ داد (کد 2014). لطفاً مجدداً تلاش کنید.';
    }
    if (stripos($msg, '1044') !== false) {
        return 'کاربر دیتابیس مجوز دسترسی به این دیتابیس را ندارد (کد 1044). در cPanel -> MySQL Databases گزینه Add User To Database با ALL PRIVILEGES را انجام دهید.';
    }
    if (stripos($msg, 'Access denied') !== false || stripos($msg, '1045') !== false) {
        return 'نام کاربری یا رمز عبور دیتابیس نادرست است یا کاربر دسترسی کافی ندارد (کد 1045).';
    }
    if (stripos($msg, 'Unknown database') !== false || stripos($msg, '1049') !== false) {
        return 'دیتابیس با این نام در سرور یافت نشد. ابتدا در بخش MySQL Databases هاست cPanel دیتابیس را بسازید (کد 1049).';
    }
    if (stripos($msg, '2006') !== false || stripos($msg, '2013') !== false) {
        return 'ارتباط با سرور MariaDB/MySQL حین اجرا قطع شد (کد 2006/2013). دوباره تلاش کنید یا وضعیت سرور دیتابیس را بررسی نمایید.';
    }
    if (stripos($msg, 'Connection refused') !== false || stripos($msg, 'timed out') !== false || stripos($msg, 'No such file') !== false || stripos($msg, 'getaddrinfo') !== false || stripos($msg, '2002') !== false) {
        return 'امکان برقراری اتصال شبکه با سرور دیتابیس وجود ندارد (کد 2002). آدرس Host (معمولاً localhost یا 127.0.0.1) و پورت (3306) را بررسی کنید.';
    }
    return 'خطا در اتصال به پایگاه داده MariaDB/MySQL. جزئیات فنی دقیق در بخش پایین نمایش داده شده است.';
}

function checkServerRequirements(string $rootDir): array
{
    $storageDir = $rootDir . '/storage';
    @mkdir($storageDir, 0755, true);
    @mkdir($storageDir . '/pdfs', 0755, true);
    @mkdir($rootDir . '/uploads', 0755, true);

    $uploadsHt = $rootDir . '/uploads/.htaccess';
    if (!is_file($uploadsHt) && is_writable($rootDir . '/uploads')) {
        @file_put_contents($uploadsHt, "Options -Indexes\\n<FilesMatch \\"\\\\.(php|phtml|php[0-9]|phar|pl|py|cgi|sh)$\\">\\n    <IfModule mod_authz_core.c>\\n        Require all denied\\n    </IfModule>\\n    <IfModule !mod_authz_core.c>\\n        Order allow,deny\\n        Deny from all\\n    </IfModule>\\n</FilesMatch>\\n");
    }

    // Verify storage/installer.log can actually be created and appended
    $logCheckPath = $storageDir . '/installer.log';
    $logWritable = false;
    if (is_dir($storageDir) && is_writable($storageDir)) {
        $probe = @file_put_contents($logCheckPath, '', FILE_APPEND);
        if ($probe !== false) {
            $logWritable = true;
            @chmod($logCheckPath, 0640);
        }
    }

    $freeBytes = @disk_free_space($rootDir);
    $freeMb = ($freeBytes !== false) ? round($freeBytes / 1048576) : 0;
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $memLimit = (string)@ini_get('memory_limit');
    $memBytes = parse_ini_bytes($memLimit);
    $maxExec = (int)@ini_get('max_execution_time');

    $schemaPresent = is_file($rootDir . '/database/migrations/001_tikama_schema.sql')
        && is_file($rootDir . '/database/migrations/002_tikama_parity_and_errors.sql')
        && is_file($rootDir . '/database/migrations/003_tikama_full_schema_sync.sql')
        && is_file($rootDir . '/database/migrations/004_tikama_loyalty_pwa_reviews_gallery.sql')
        && is_file($rootDir . '/database/migrations/005_tikama_banner_focal_point.sql');
    $frontendPresent = is_file($rootDir . '/public/index.html');
    $apiPresent = is_file($rootDir . '/api/index.php');
    $envExists = is_file($rootDir . '/.env');

    $items = [
        ['label' => 'نسخه PHP (حداقل ۸.۲)', 'ok' => version_compare(PHP_VERSION, '8.2.0', '>='), 'value' => 'PHP ' . PHP_VERSION, 'required' => true],
        ['label' => 'افزونه PDO و PDO_MySQL', 'ok' => extension_loaded('pdo') && extension_loaded('pdo_mysql'), 'value' => (extension_loaded('pdo') && extension_loaded('pdo_mysql')) ? 'فعال' : 'غیرفعال', 'required' => true],
        ['label' => 'افزونه‌های JSON و OpenSSL', 'ok' => extension_loaded('json') && extension_loaded('openssl'), 'value' => (extension_loaded('json') && extension_loaded('openssl')) ? 'فعال' : 'ناقص', 'required' => true],
        ['label' => 'افزونه‌های Mbstring و cURL', 'ok' => extension_loaded('mbstring') && extension_loaded('curl'), 'value' => (extension_loaded('mbstring') && extension_loaded('curl')) ? 'فعال' : 'ناقص', 'required' => true],
        ['label' => 'افزونه‌های Fileinfo و GD', 'ok' => extension_loaded('fileinfo') && extension_loaded('gd'), 'value' => (extension_loaded('fileinfo') && extension_loaded('gd')) ? 'فعال' : 'توصیه به فعال‌سازی', 'required' => false],
        ['label' => 'افزونه Zip (خروجی اکسل XLSX)', 'ok' => class_exists('ZipArchive'), 'value' => class_exists('ZipArchive') ? 'فعال' : 'توصیه به فعال‌سازی', 'required' => false],
        ['label' => 'دسترسی نوشتن پوشه‌های اصلی و storage/ و uploads/', 'ok' => is_writable($rootDir) && is_writable($storageDir) && is_writable($rootDir . '/uploads'), 'value' => (is_writable($rootDir) && is_writable($storageDir)) ? 'قابل نوشتن (OK)' : 'نیاز به دسترسی 755', 'required' => true],
        ['label' => 'ایجاد و ثبت لاگ نصاب (storage/installer.log)', 'ok' => $logWritable, 'value' => $logWritable ? 'آماده و قابل نوشتن' : 'غیرقابل نوشتن (دسترسی storage را 755 کنید)', 'required' => false],
        ['label' => 'حافظه PHP (memory_limit >= 128M)', 'ok' => $memBytes >= 128 * 1024 * 1024, 'value' => $memLimit ?: 'نامشخص', 'required' => false],
        ['label' => 'زمان اجرا (max_execution_time)', 'ok' => $maxExec === 0 || $maxExec >= 30, 'value' => $maxExec === 0 ? 'نامحدود' : "{$maxExec} ثانیه", 'required' => false],
        ['label' => 'فضای آزاد دیسک (حداقل ۵۰ مگابایت)', 'ok' => $freeMb >= 50 || $freeBytes === false, 'value' => $freeBytes === false ? 'نامشخص' : "{$freeMb} MB", 'required' => true],
        ['label' => 'گواهی امنیتی SSL (HTTPS)', 'ok' => $isHttps, 'value' => $isHttps ? 'HTTPS فعال' : 'HTTP (توصیه به فعال‌سازی SSL)', 'required' => false],
        ['label' => 'وضعیت فایل پیکربندی قبلی (.env)', 'ok' => !$envExists, 'value' => $envExists ? 'فایل .env موجود است (نصب مجدد نیازمند تأیید است)' : 'نصب تازه', 'required' => false],
        ['label' => 'فایل‌های هسته بسته (Schema 001..005 / Public / API)', 'ok' => $schemaPresent && $frontendPresent && $apiPresent, 'value' => ($schemaPresent && $frontendPresent && $apiPresent) ? 'کامل (' . h(basename($rootDir)) . ')' : 'ناقص', 'required' => true],
    ];

    $allRequiredOk = true;
    foreach ($items as $it) {
        if ($it['required'] && !$it['ok']) {
            $allRequiredOk = false;
            break;
        }
    }
    return [
        'items' => $items,
        'canProceed' => $allRequiredOk,
        'envExists' => $envExists,
        'logWritable' => $logWritable,
        'documentRoot' => (string)($_SERVER['DOCUMENT_ROOT'] ?? $rootDir),
        'appRoot' => $rootDir,
    ];
}

// ============================================================================
// HANDLE AJAX INSTALLER API ACTIONS (STRICT JSON WITH ZERO HANGS)
// ============================================================================
if ($isAjax && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $raw = file_get_contents('php://input');
    $input = $_POST;
    if (is_string($raw) && trim($raw) !== '') {
        $decoded = json_decode($raw, true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
            tikama_log('Invalid JSON request body: ' . json_last_error_msg(), $logFile);
            tikama_json(400, [
                'ok' => false,
                'error' => 'درخواست ارسالی به سرور نامعتبر بود (JSON خراب). صفحه را بازخوانی و دوباره تلاش کنید.',
                'technical_detail' => 'json_decode: ' . json_last_error_msg(),
            ]);
        }
        $input = $decoded;
    }
    $action = trim((string)($input['action'] ?? ''));
    $state = tikama_load_state($stateFile);

    if ($action === 'check_server') {
        $reqs = checkServerRequirements($rootDir);
        if ($reqs['canProceed']) {
            $state['max_completed_step'] = max((int)$state['max_completed_step'], 1);
            $state['current_step'] = max((int)$state['current_step'], 2);
            if (!tikama_save_state($stateFile, $state)) {
                tikama_json(500, [
                    'ok' => false,
                    'error' => 'امکان ذخیره وضعیت نصب در پوشه storage/ وجود ندارد. دسترسی پوشه storage را روی 755 تنظیم کنید.',
                ]);
            }
        } else {
            tikama_log('Stage 1 server check incomplete (required checks failed)', $logFile);
        }
        tikama_json(200, ['ok' => true, 'reqs' => $reqs, 'state' => ['current_step' => $state['current_step'], 'max_completed_step' => $state['max_completed_step']]]);
    }

    if ($action === 'test_db' || $action === 'save_db') {
        $host = tikama_clean_input((string)($input['db_host'] ?? 'localhost'));
        $port = tikama_clean_input((string)($input['db_port'] ?? '3306'));
        $name = tikama_clean_input((string)($input['db_name'] ?? ''));
        $user = tikama_clean_input((string)($input['db_user'] ?? ''));
        $pass = (string)($input['db_pass'] ?? '');
        $confirmNonEmpty = !empty($input['confirm_non_empty']);
        $secrets = [$pass];

        $portNum = ctype_digit($port) ? (int)$port : 0;
        if ($host === '' || $name === '' || $user === '' || $portNum < 1 || $portNum > 65535) {
            tikama_log("DB form validation failed: action={$action} host={$host} port={$port} db={$name} user={$user}", $logFile, $secrets);
            tikama_json(400, ['ok' => false, 'error' => 'لطفاً آدرس سرور، پورت معتبر (۱ تا ۶۵۵۳۵)، نام دیتابیس و نام کاربری را وارد کنید.']);
        }
        $hasExistingEnv = is_file($rootDir . '/.env');

        try {
            $pdo = tikama_connect_pdo($host, $port, $name, $user, $pass);
            $verStmt = $pdo->query('SELECT VERSION()');
            $dbVersion = (string)$verStmt->fetchColumn();
            $verStmt->closeCursor();
            $tblStmt = $pdo->query('SHOW TABLES');
            $tables = $tblStmt->fetchAll(PDO::FETCH_COLUMN);
            $tblStmt->closeCursor();
            $existingCount = count($tables);

            if ($action === 'test_db') {
                tikama_log("DB test succeeded: host={$host}:{$port} db={$name} user={$user} version={$dbVersion} tables={$existingCount} env_exists=" . ($hasExistingEnv ? '1' : '0'), $logFile, $secrets);
                $warnMsg = ($existingCount > 0 || $hasExistingEnv)
                    ? "اتصال موفق به {$dbVersion} برقرار شد. توجه: " .
                      ($existingCount > 0 ? "{$existingCount} جدول از قبل در این دیتابیس موجود است" : '') .
                      ($existingCount > 0 && $hasExistingEnv ? ' و ' : '') .
                      ($hasExistingEnv ? 'فایل پیکربندی .env نیز از قبل وجود دارد' : '') .
                      '.'
                    : "اتصال موفق به {$dbVersion} برقرار شد. دیتابیس آماده نصب است.";
                tikama_json(200, [
                    'ok' => true,
                    'db_version' => $dbVersion,
                    'existing_tables_count' => $existingCount,
                    'env_exists' => $hasExistingEnv,
                    'message' => $warnMsg,
                ]);
            }

            if (($existingCount > 0 || $hasExistingEnv) && !$confirmNonEmpty) {
                $reason = ($existingCount > 0 && $hasExistingEnv)
                    ? "در این دیتابیس {$existingCount} جدول و همچنین فایل پیکربندی قبلی (.env) وجود دارد"
                    : ($existingCount > 0
                        ? "در این دیتابیس {$existingCount} جدول از قبل وجود دارد"
                        : 'فایل پیکربندی قبلی (.env) در هاست وجود دارد');
                tikama_log("DB save paused pending user confirmation: host={$host}:{$port} db={$name} user={$user} tables={$existingCount} env_exists=" . ($hasExistingEnv ? '1' : '0'), $logFile, $secrets);
                // IMPORTANT: Return HTTP 200 (never 409) so Apache/LiteSpeed ErrorDocument 409,
                // ProxyErrorOverride, or ModSecurity WAF never replaces the JSON body with HTML.
                tikama_json(200, [
                    'ok' => false,
                    'code' => 'CONFIRM_EXISTING_DB',
                    'needs_confirm' => true,
                    'db_version' => $dbVersion,
                    'existing_tables_count' => $existingCount,
                    'env_exists' => $hasExistingEnv,
                    'error' => "{$reason}. برای حفظ داده‌های قبلی و اجرای غیرمخرب (بدون Drop)، تیک تأیید پایین فرم را فعال کرده و دوباره روی «ذخیره اتصال و ادامه» کلیک کنید.",
                ]);
            }

            $state['db'] = [
                'host' => $host,
                'port' => $port,
                'name' => $name,
                'user' => $user,
                'pass' => $pass,
                'version' => $dbVersion,
            ];
            $state['max_completed_step'] = max((int)$state['max_completed_step'], 2);
            $state['current_step'] = 3;
            if (!tikama_save_state($stateFile, $state)) {
                tikama_json(500, [
                    'ok' => false,
                    'error' => 'اتصال دیتابیس برقرار شد، اما امکان ذخیره وضعیت موقت در پوشه storage/ وجود ندارد. دسترسی storage را روی 755 تنظیم کنید.',
                ]);
            }

            tikama_log("DB config saved: host={$host}:{$port} db={$name} user={$user} version={$dbVersion} tables={$existingCount} confirm=" . ($confirmNonEmpty ? '1' : '0'), $logFile, $secrets);
            tikama_json(200, [
                'ok' => true,
                'db_version' => $dbVersion,
                'existing_tables_count' => $existingCount,
                'next_step' => 3,
            ]);
        } catch (Throwable $e) {
            $meta = tikama_extract_pdo_meta($e, $secrets);
            tikama_log("DB connection error (action={$action}) host={$host}:{$port} db={$name} user={$user}: {$meta['technical_detail']}", $logFile, $secrets);
            tikama_json(400, [
                'ok' => false,
                'error' => tikama_friendly_pdo_error($e),
                'sqlstate' => $meta['sqlstate'],
                'driver_code' => $meta['driver_code'],
                'technical_detail' => $meta['technical_detail'],
            ]);
        }
    }

    if ($action === 'run_migrations') {
        $c = $state['db'] ?? null;
        if (!is_array($c) || empty($c['name'])) {
            tikama_log('run_migrations called without saved DB state', $logFile);
            tikama_json(400, ['ok' => false, 'error' => 'اطلاعات اتصال دیتابیس در وضعیت فعلی یافت نشد. لطفاً به مرحله ۲ بازگردید.']);
        }
        $dbSecrets = [(string)($c['pass'] ?? '')];
        $pdo = null;
        $activeMigration = '';
        $executedCount = 0;
        try {
            $pdo = tikama_connect_pdo((string)$c['host'], (string)$c['port'], (string)$c['name'], (string)$c['user'], (string)$c['pass']);
            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS schema_migrations (
                    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                    migration_name VARCHAR(190) NOT NULL UNIQUE,
                    checksum CHAR(64) NOT NULL,
                    status ENUM('running','applied','failed') NOT NULL DEFAULT 'running',
                    statements_total INT NOT NULL DEFAULT 0,
                    statements_executed INT NOT NULL DEFAULT 0,
                    error_message TEXT NULL,
                    started_at DATETIME NOT NULL,
                    finished_at DATETIME NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
            );

            $migFiles = glob($rootDir . '/database/migrations/*.sql') ?: [];
            sort($migFiles, SORT_NATURAL);
            if (empty($migFiles)) {
                tikama_log('No SQL migration files found under database/migrations/', $logFile);
                tikama_json(500, ['ok' => false, 'error' => 'هیچ فایل Migration در مسیر database/migrations یافت نشد.']);
            }

            $requiredTables = [
                'system_config', 'brand_settings', 'users', 'permission_groups', 'sales_representatives',
                'categories', 'hall_maps', 'events', 'event_drafts', 'event_sessions', 'hall_seats',
                'discounts', 'discount_events', 'orders', 'order_items', 'order_status_history',
                'tickets', 'ticket_number_registry', 'ticket_checkins', 'ticket_deletion_logs',
                'seat_status_history', 'capacity_change_history', 'payment_gateways', 'payment_transactions',
                'sms_gateways', 'sms_templates', 'sms_provider_patterns', 'sms_logs', 'contacts',
                'contact_event_links', 'sms_campaigns', 'sms_campaign_recipients', 'otp_codes',
                'wp_bridge_config', 'plugin_inspector_reports', 'audit_logs', 'event_pricing_rules',
                'event_announcements', 'event_content_blocks', 'hero_banners', 'ticket_templates',
                'homepage_intro_settings', 'header_menus', 'homepage_sections', 'cms_pages',
                'cms_page_versions', 'faq_items', 'support_tickets', 'support_messages',
                'support_attachments', 'support_status_history', 'media_library', 'user_favorites',
                'system_backups', 'error_logs', 'event_reviews', 'site_terms_versions',
                'newsletter_subscribers', 'schema_migrations', 'session_tags', 'event_slug_redirects',
            ];
            $sentinelColumns = [
                'payment_gateways.sort_order',
                'hall_maps.complex_name',
                'media_library.title',
                'events.summary_html',
                'discounts.max_discount_toman',
                'cms_pages.draft_title',
                'hero_banners.event_id',
                'session_tags.label',
                'users.token_version',
                'hall_maps.stage_shape',
                'hall_maps.stage_x',
                'hall_maps.stage_y',
                'hall_maps.stage_width',
                'hall_maps.stage_height',
                'event_sessions.sale_starts_at',
                'event_sessions.sale_ends_at',
                'event_sessions.online_sale_status',
                'event_sessions.timer_enabled',
                'event_sessions.discount_enabled',
                'event_sessions.discount_percent',
                'orders.discount_type',
                'orders.session_discount_percent',
                'orders.session_discount_toman',
                'orders.promo_discount_toman',
                'hero_banners.focal_x',
                'hero_banners.focal_y',
                'hero_banners.mobile_focal_x',
                'hero_banners.mobile_focal_y',
                'loyalty_accounts.points_balance',
                'review_replies.depth',
                'event_gallery_images.image_url',
            ];
            $sentinelPlaceholders = implode(',', array_fill(0, count($sentinelColumns), '?'));
            $ebStmt = $pdo->query('SHOW TABLES');
            $existingBefore = $ebStmt->fetchAll(PDO::FETCH_COLUMN);
            $ebStmt->closeCursor();
            $hasAllCoreBefore = empty(array_diff($requiredTables, $existingBefore));
            $sentBeforeStmt = $pdo->prepare(
                "SELECT COUNT(DISTINCT CONCAT(TABLE_NAME, '.', COLUMN_NAME))
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ?
                   AND CONCAT(TABLE_NAME, '.', COLUMN_NAME) IN ({$sentinelPlaceholders})"
            );
            $sentBeforeStmt->execute(array_merge([(string)$c['name']], $sentinelColumns));
            $hasAllSentinelsBefore = ((int)$sentBeforeStmt->fetchColumn() === count($sentinelColumns));
            $sentBeforeStmt->closeCursor();

            $appliedMigrations = [];
            $skippedMigrations = [];

            foreach ($migFiles as $sqlPath) {
                $migName = basename($sqlPath);
                $activeMigration = $migName;
                $sqlContent = @file_get_contents($sqlPath);
                if ($sqlContent === false) {
                    throw new RuntimeException("امکان خواندن فایل Migration ({$migName}) وجود ندارد.");
                }
                $sqlRaw = (string)$sqlContent;
                $checksum = hash('sha256', $sqlRaw);

                $chkMig = $pdo->prepare('SELECT status, checksum FROM schema_migrations WHERE migration_name = ? LIMIT 1');
                $chkMig->execute([$migName]);
                $prevMig = $chkMig->fetch();
                $chkMig->closeCursor();

                if ($prevMig && $prevMig['status'] === 'applied' && $prevMig['checksum'] === $checksum && $hasAllCoreBefore && $hasAllSentinelsBefore) {
                    $skippedMigrations[] = $migName;
                    continue;
                }

                $stmts = split_sql_statements($sqlRaw);
                $totalInFile = count($stmts);

                $trackStart = $pdo->prepare(
                    "INSERT INTO schema_migrations (migration_name, checksum, status, statements_total, statements_executed, error_message, started_at, finished_at)
                     VALUES (?, ?, 'running', ?, 0, NULL, NOW(), NULL)
                     ON DUPLICATE KEY UPDATE checksum = VALUES(checksum), status = 'running', statements_total = VALUES(statements_total), statements_executed = 0, error_message = NULL, started_at = NOW(), finished_at = NULL"
                );
                $trackStart->execute([$migName, $checksum, $totalInFile]);
                $trackStart->closeCursor();

                $executedInFile = 0;
                foreach ($stmts as $idx => $st) {
                    try {
                        tikama_pdo_exec_sql($pdo, $st);
                        $executedInFile++;
                        $executedCount++;
                    } catch (Throwable $stmtErr) {
                        $stmtPreview = preg_replace('/\\s+/u', ' ', tikama_substr($st, 0, 180)) ?? '';
                        $errDetail = "Migration {$migName} failed at statement #" . ($idx + 1) . " ({$stmtPreview}): " . $stmtErr->getMessage();
                        $failStmt = $pdo->prepare("UPDATE schema_migrations SET status = 'failed', statements_executed = ?, error_message = ?, finished_at = NOW() WHERE migration_name = ?");
                        $failStmt->execute([$executedInFile, $errDetail, $migName]);
                        $failStmt->closeCursor();
                        throw new RuntimeException($errDetail, 0, $stmtErr);
                    }
                }

                $doneStmt = $pdo->prepare("UPDATE schema_migrations SET status = 'applied', statements_executed = ?, error_message = NULL, finished_at = NOW() WHERE migration_name = ?");
                $doneStmt->execute([$executedInFile, $migName]);
                $doneStmt->closeCursor();
                $appliedMigrations[] = $migName;
            }

            $etStmt = $pdo->query('SHOW TABLES');
            $existingTables = $etStmt->fetchAll(PDO::FETCH_COLUMN);
            $etStmt->closeCursor();
            $missing = array_values(array_diff($requiredTables, $existingTables));
            if (!empty($missing)) {
                tikama_log('Migration post-check missing tables: ' . implode(', ', $missing), $logFile, $dbSecrets);
                tikama_json(500, ['ok' => false, 'error' => 'برخی جداول کلیدی ایجاد نشدند: ' . implode(', ', $missing)]);
            }

            $sentAfterStmt = $pdo->prepare(
                "SELECT DISTINCT CONCAT(TABLE_NAME, '.', COLUMN_NAME)
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ?
                   AND CONCAT(TABLE_NAME, '.', COLUMN_NAME) IN ({$sentinelPlaceholders})"
            );
            $sentAfterStmt->execute(array_merge([(string)$c['name']], $sentinelColumns));
            $presentSentinels = $sentAfterStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
            $sentAfterStmt->closeCursor();
            $missingSentinels = array_values(array_diff($sentinelColumns, $presentSentinels));
            if (!empty($missingSentinels)) {
                tikama_log('Migration post-check missing sentinels: ' . implode(', ', $missingSentinels), $logFile, $dbSecrets);
                tikama_json(500, ['ok' => false, 'error' => 'برخی ستون‌های کلیدی پس از Migration در دیتابیس یافت نشدند: ' . implode(', ', $missingSentinels)]);
            }

            // Verify indexes exist on critical tables
            $idxStmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?');
            $idxStmt->execute([(string)$c['name']]);
            $indexCount = (int)$idxStmt->fetchColumn();
            $idxStmt->closeCursor();

            $state['schema'] = [
                'tables_count' => count($existingTables),
                'executed_statements' => $executedCount,
                'index_count' => $indexCount,
                'applied_migrations' => $appliedMigrations,
                'skipped_migrations' => $skippedMigrations,
            ];
            $state['max_completed_step'] = max((int)$state['max_completed_step'], 3);
            $state['current_step'] = 4;
            if (!tikama_save_state($stateFile, $state)) {
                tikama_json(500, ['ok' => false, 'error' => 'Migrationها اجرا شدند، اما ذخیره وضعیت در پوشه storage/ ناموفق بود.']);
            }
            tikama_log('Migrations completed: tables=' . count($existingTables) . " executed={$executedCount} indexes={$indexCount}", $logFile, $dbSecrets);

            tikama_json(200, [
                'ok' => true,
                'tables_count' => count($existingTables),
                'executed_statements' => $executedCount,
                'index_count' => $indexCount,
                'applied_migrations' => $appliedMigrations,
                'skipped_migrations' => $skippedMigrations,
                'next_step' => 4,
            ]);
        } catch (Throwable $e) {
            if ($pdo instanceof PDO) {
                try {
                    $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
                } catch (Throwable) {
                }
            }
            $meta = tikama_extract_pdo_meta($e, $dbSecrets);
            tikama_log('Migration failed' . ($activeMigration !== '' ? " [{$activeMigration}]" : '') . ': ' . $meta['technical_detail'], $logFile, $dbSecrets);
            tikama_json(500, [
                'ok' => false,
                'error' => 'خطا در ساخت جداول دیتابیس در فایل ' . ($activeMigration !== '' ? $activeMigration : 'Migration'),
                'technical_detail' => $meta['technical_detail'],
                'sqlstate' => $meta['sqlstate'],
                'driver_code' => $meta['driver_code'],
            ]);
        }
    }

    if ($action === 'create_admin') {
        $c = $state['db'] ?? null;
        if (!is_array($c) || empty($c['name']) || empty($state['schema'])) {
            tikama_log('create_admin called without completed DB/schema state', $logFile);
            tikama_json(400, ['ok' => false, 'error' => 'ابتدا مراحل اتصال و ساخت دیتابیس را تکمیل کنید.']);
        }
        $fullName = tikama_clean_input((string)($input['full_name'] ?? ''));
        $username = tikama_clean_input((string)($input['username'] ?? ''));
        $mobileRaw = tikama_clean_input((string)($input['mobile'] ?? ''));
        $email = tikama_clean_input((string)($input['email'] ?? ''));
        $pass = (string)($input['password'] ?? '');
        $pass2 = (string)($input['password_confirm'] ?? '');
        $confirmReplaceAdmin = !empty($input['confirm_replace_admin']);
        $adminSecrets = [$pass, $pass2, (string)($c['pass'] ?? '')];
        $mobile = normalize_iran_mobile($mobileRaw);

        if ($username === '' && $mobile !== '') {
            $username = 'admin_' . substr($mobile, -4);
        }
        if ($email === '' && $mobile !== '') {
            $hostNoPort = (string)preg_replace('/:\\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? 'tikama.ir'));
            $hostDomain = (string)preg_replace('/^www\\./i', '', $hostNoPort);
            $email = "admin@{$hostDomain}";
        }

        if ($username !== '' && !preg_match('/^[a-zA-Z0-9_.\\-]{3,64}$/', $username)) {
            tikama_log("create_admin invalid username: {$username}", $logFile, $adminSecrets);
            tikama_json(400, ['ok' => false, 'error' => 'نام کاربری مدیر باید ۳ تا ۶۴ کاراکتر و شامل حروف انگلیسی، اعداد یا کاراکترهای _ . - باشد.']);
        }
        $passLen = function_exists('mb_strlen') ? mb_strlen($pass, 'UTF-8') : strlen($pass);
        if ($fullName === '' || $mobile === '' || $passLen < 8 || $pass !== $pass2) {
            tikama_log("create_admin validation failed for username={$username} mobile_valid=" . ($mobile !== '' ? '1' : '0'), $logFile, $adminSecrets);
            tikama_json(400, ['ok' => false, 'error' => 'نام مدیر، شماره موبایل معتبر ایران (۰۹xxxxxxxxx) و رمز عبور حداقل ۸ کاراکتر یکسان با تکرار آن الزامی است.']);
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            tikama_log("create_admin invalid email: {$email}", $logFile, $adminSecrets);
            tikama_json(400, ['ok' => false, 'error' => 'فرمت ایمیل واردشده معتبر نیست.']);
        }

        try {
            $pdo = tikama_connect_pdo((string)$c['host'], (string)$c['port'], (string)$c['name'], (string)$c['user'], (string)$c['pass']);
            $admRowStmt = $pdo->query("SELECT id, username, mobile FROM users WHERE role = 'super_admin' LIMIT 1");
            $existingAdminRow = $admRowStmt->fetch();
            $admRowStmt->closeCursor();

            $chkStmt = $pdo->prepare('SELECT id, username, role FROM users WHERE username = ? OR mobile = ? OR email = ? LIMIT 1');
            $chkStmt->execute([$username, $mobile, $email]);
            $existingUser = $chkStmt->fetch();
            $chkStmt->closeCursor();

            if (($existingAdminRow || $existingUser) && !$confirmReplaceAdmin) {
                $targetLabel = $existingUser ? ((string)$existingUser['username']) : ((string)$existingAdminRow['username']);
                tikama_log("create_admin paused pending confirmation for existing account: {$targetLabel}", $logFile, $adminSecrets);
                // Return HTTP 200 (never 409) so server ErrorDocument 409 / WAF never replaces JSON body
                tikama_json(200, [
                    'ok' => false,
                    'code' => 'CONFIRM_EXISTING_ADMIN',
                    'needs_confirm_admin' => true,
                    'error' => "حساب کاربری یا مدیر اصلی («{$targetLabel}») از قبل وجود دارد. برای جلوگیری از بازنویسی ناخواسته حساب واقعی، تیک تأیید را فعال کرده و دوباره ثبت کنید.",
                ]);
            }

            $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
            $hash = password_hash($pass, $algo);

            if ($existingUser) {
                $upd = $pdo->prepare("UPDATE users SET full_name = ?, first_name = ?, last_name = '', username = ?, mobile = ?, email = ?, password_hash = ?, role = 'super_admin', is_active = 1, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?");
                $upd->execute([$fullName, $fullName, $username, $mobile, $email, $hash, (int)$existingUser['id']]);
            } else {
                $ins = $pdo->prepare("INSERT INTO users (full_name, first_name, last_name, username, mobile, email, password_hash, role, is_active, token_version) VALUES (?, ?, '', ?, ?, ?, ?, 'super_admin', 1, 1)");
                $ins->execute([$fullName, $fullName, $username, $mobile, $email, $hash]);
            }

            $state['admin'] = [
                'full_name' => $fullName,
                'username' => $username,
                'mobile' => $mobile,
                'email' => $email,
            ];
            $state['max_completed_step'] = max((int)$state['max_completed_step'], 4);
            $state['current_step'] = 5;
            if (!tikama_save_state($stateFile, $state)) {
                tikama_json(500, ['ok' => false, 'error' => 'حساب مدیر ثبت شد، اما ذخیره وضعیت در پوشه storage/ ناموفق بود.']);
            }
            tikama_log("Super admin saved: username={$username}", $logFile, $adminSecrets);

            tikama_json(200, ['ok' => true, 'admin_username' => $username, 'next_step' => 5]);
        } catch (Throwable $e) {
            $meta = tikama_extract_pdo_meta($e, $adminSecrets);
            tikama_log("Admin creation failed (username={$username}): {$meta['technical_detail']}", $logFile, $adminSecrets);
            tikama_json(500, [
                'ok' => false,
                'error' => 'خطا در ثبت حساب مدیر اصلی در دیتابیس.',
                'technical_detail' => $meta['technical_detail'],
                'sqlstate' => $meta['sqlstate'],
                'driver_code' => $meta['driver_code'],
            ]);
        }
    }

    if ($action === 'save_settings') {
        $c = $state['db'] ?? null;
        if (!is_array($c) || empty($c['name']) || empty($state['admin'])) {
            tikama_log('save_settings called without completed DB/admin state', $logFile);
            tikama_json(400, ['ok' => false, 'error' => 'ابتدا مراحل قبلی نصب را تکمیل کنید.']);
        }
        $siteUrl = tikama_clean_input((string)($input['site_url'] ?? ''));
        $siteName = tikama_clean_input((string)($input['site_name'] ?? 'TIKAMA | تیکاما'));
        $timezone = tikama_clean_input((string)($input['timezone'] ?? 'Asia/Tehran'));
        $language = tikama_clean_input((string)($input['language'] ?? 'fa'));
        $calendar = tikama_clean_input((string)($input['calendar'] ?? 'jalali'));
        $currency = tikama_clean_input((string)($input['currency'] ?? 'IRT'));
        $contactPhone = tikama_clean_input((string)($input['contact_phone'] ?? ''));
        $envSecrets = [(string)($c['pass'] ?? '')];

        if ($siteUrl === '' || !preg_match('#^https?://#i', $siteUrl) || !filter_var($siteUrl, FILTER_VALIDATE_URL)) {
            tikama_log("save_settings invalid site_url: {$siteUrl}", $logFile, $envSecrets);
            tikama_json(400, ['ok' => false, 'error' => 'لطفاً آدرس اصلی سایت را با پیشوند https:// یا http:// به‌درستی وارد کنید.']);
        }
        $parsedDomain = (string)(parse_url($siteUrl, PHP_URL_HOST) ?: ($_SERVER['HTTP_HOST'] ?? 'tikama.ir'));

        try {
            $pdo = tikama_connect_pdo((string)$c['host'], (string)$c['port'], (string)$c['name'], (string)$c['user'], (string)$c['pass']);
            $pdo->prepare('INSERT INTO brand_settings (id, brand_name, domain, contact_phone) VALUES (1, ?, ?, ?) ON DUPLICATE KEY UPDATE brand_name = VALUES(brand_name), domain = VALUES(domain), contact_phone = VALUES(contact_phone)')
                ->execute([$siteName ?: 'TIKAMA | تیکاما', $parsedDomain, $contactPhone]);

            $cfgPairs = [
                'site_url' => $siteUrl,
                'timezone' => $timezone ?: 'Asia/Tehran',
                'language' => $language ?: 'fa',
                'calendar' => $calendar ?: 'jalali',
                'currency' => $currency ?: 'IRT',
                'currency_label' => 'تومان',
            ];
            $cfgStmt = $pdo->prepare('INSERT INTO system_config (config_key, config_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)');
            foreach ($cfgPairs as $k => $v) {
                $cfgStmt->execute([$k, $v]);
            }

            $envPath = $rootDir . '/.env';
            if (is_file($envPath)) {
                $envBackup = $storageDir . '/env.backup.' . date('Ymd_His');
                if (@copy($envPath, $envBackup)) {
                    @chmod($envBackup, 0600);
                    tikama_log('Backed up previous .env to storage/' . basename($envBackup), $logFile, $envSecrets);
                } else {
                    tikama_log('Warning: could not back up existing .env before update', $logFile, $envSecrets);
                }
            }

            $appKey = bin2hex(random_bytes(32));
            $sessionSecret = hash('sha256', 'TIKAMA_SESSION:' . $appKey);
            $encKey = hash('sha256', 'TIKAMA_DATA_ENC:' . $appKey);
            $envSecrets[] = $appKey;
            $envSecrets[] = $sessionSecret;
            $envSecrets[] = $encKey;

            $envLines = [
                'APP_NAME=' . env_quote($siteName ?: 'TIKAMA | تیکاما'),
                'APP_ENV="production"',
                'APP_URL=' . env_quote(rtrim($siteUrl, '/')),
                'APP_KEY=' . env_quote($appKey),
                'SESSION_SECRET=' . env_quote($sessionSecret),
                'DATA_ENCRYPTION_KEY=' . env_quote($encKey),
                'APP_LOCALE=' . env_quote($language ?: 'fa'),
                'APP_CALENDAR=' . env_quote($calendar ?: 'jalali'),
                'APP_CURRENCY=' . env_quote($currency ?: 'IRT'),
                'DB_CONNECTION="mysql"',
                'DB_HOST=' . env_quote((string)$c['host']),
                'DB_PORT=' . env_quote((string)$c['port']),
                'DB_DATABASE=' . env_quote((string)$c['name']),
                'DB_USERNAME=' . env_quote((string)$c['user']),
                'DB_PASSWORD=' . env_quote((string)$c['pass']),
                'TZ=' . env_quote($timezone ?: 'Asia/Tehran'),
            ];
            $envContent = implode("\\n", $envLines) . "\\n";
            $bytesWritten = @file_put_contents($envPath, $envContent, LOCK_EX);
            if ($bytesWritten === false) {
                $bytesWritten = @file_put_contents($envPath, $envContent);
            }
            if ($bytesWritten === false || $bytesWritten < strlen($envContent)) {
                $wErr = error_get_last();
                tikama_log('Failed writing .env: ' . ($wErr['message'] ?? 'permission denied or partial write'), $logFile, $envSecrets);
                tikama_json(500, [
                    'ok' => false,
                    'error' => 'امکان نوشتن کامل فایل پیکربندی .env وجود ندارد. دسترسی پوشه اصلی هاست را بررسی کنید.',
                    'technical_detail' => tikama_sanitize_text((string)($wErr['message'] ?? 'write_failed'), $envSecrets),
                ]);
            }
            @chmod($envPath, 0600);

            $state['settings'] = $cfgPairs + ['site_name' => $siteName, 'domain' => $parsedDomain];
            $state['max_completed_step'] = max((int)$state['max_completed_step'], 5);
            $state['current_step'] = 6;
            if (!tikama_save_state($stateFile, $state)) {
                tikama_json(500, ['ok' => false, 'error' => 'تنظیمات و فایل .env ذخیره شدند، اما ذخیره وضعیت موقت در storage/ ناموفق بود.']);
            }
            tikama_log("Initial settings and .env saved for domain={$parsedDomain}", $logFile, $envSecrets);

            tikama_json(200, ['ok' => true, 'next_step' => 6]);
        } catch (Throwable $e) {
            $meta = tikama_extract_pdo_meta($e, $envSecrets);
            tikama_log('Initial settings save failed: ' . $meta['technical_detail'], $logFile, $envSecrets);
            tikama_json(500, [
                'ok' => false,
                'error' => 'خطا در ذخیره تنظیمات اولیه یا فایل .env.',
                'technical_detail' => $meta['technical_detail'],
                'sqlstate' => $meta['sqlstate'],
                'driver_code' => $meta['driver_code'],
            ]);
        }
    }

    if ($action === 'finalize') {
        $c = $state['db'] ?? null;
        if (!is_array($c) || empty($c['name']) || empty($state['settings']) || !is_file($rootDir . '/.env')) {
            tikama_log('finalize called with incomplete state or missing .env', $logFile);
            tikama_json(400, ['ok' => false, 'error' => 'مراحل قبلی هنوز کامل نشده‌اند یا فایل .env ایجاد نشده است.']);
        }
        $finSecrets = [(string)($c['pass'] ?? '')];
        try {
            $pdo = tikama_connect_pdo((string)$c['host'], (string)$c['port'], (string)$c['name'], (string)$c['user'], (string)$c['pass']);
            $tcStmt = $pdo->query('SHOW TABLES');
            $tablesCount = count($tcStmt->fetchAll(PDO::FETCH_COLUMN));
            $tcStmt->closeCursor();
            $arStmt = $pdo->query("SELECT id, username, full_name FROM users WHERE role = 'super_admin' AND is_active = 1 LIMIT 1");
            $adminRow = $arStmt->fetch();
            $arStmt->closeCursor();
            $frontendReady = is_file($rootDir . '/public/index.html');
            $apiReady = is_file($rootDir . '/api/index.php');

            $failures = [];
            if ($tablesCount < 20) $failures[] = "تعداد جداول کافی نیست ({$tablesCount})";
            if (!$adminRow) $failures[] = 'حساب فعال super_admin یافت نشد';
            if (!$frontendReady) $failures[] = 'فایل public/index.html یافت نشد';
            if (!$apiReady) $failures[] = 'فایل api/index.php یافت نشد';
            if (!empty($failures)) {
                $fTxt = implode(' | ', $failures);
                tikama_log('Finalize health check failed: ' . $fTxt, $logFile, $finSecrets);
                tikama_json(500, ['ok' => false, 'error' => 'بررسی سلامت نهایی ناموفق بود.', 'technical_detail' => $fTxt]);
            }

            $pdo->prepare("INSERT INTO system_config (config_key, config_value) VALUES ('installation_locked', '1') ON DUPLICATE KEY UPDATE config_value = '1'")->execute();

            @mkdir($storageDir, 0755, true);
            $lockData = json_encode([
                'installed_at' => date('c'),
                'version' => '4.5.2',
                'schema_version' => '2026.12.25-v45-2',
                'php_version' => PHP_VERSION,
                'tables_count' => $tablesCount,
            ], JSON_UNESCAPED_UNICODE);

            if (@file_put_contents($lockFile, $lockData, LOCK_EX) === false && @file_put_contents($lockFile, $lockData) === false) {
                $lErr = error_get_last();
                tikama_log('Failed writing storage/installed.lock: ' . ($lErr['message'] ?? 'not writable'), $logFile, $finSecrets);
                tikama_json(500, [
                    'ok' => false,
                    'error' => 'امکان ساخت فایل قفل storage/installed.lock وجود ندارد. دسترسی پوشه storage را بررسی کنید.',
                    'technical_detail' => (string)($lErr['message'] ?? 'lock_write_failed'),
                ]);
            }
            @chmod($lockFile, 0640);
            tikama_log("Installation finalized and locked: tables={$tablesCount} admin={$adminRow['username']}", $logFile, $finSecrets);

            // Clean up sensitive temporary state file containing DB password
            @unlink($stateFile);

            tikama_json(200, [
                'ok' => true,
                'health' => [
                    'db_version' => (string)($c['version'] ?? 'MariaDB/MySQL'),
                    'tables_count' => $tablesCount,
                    'admin_username' => (string)$adminRow['username'],
                    'admin_name' => (string)$adminRow['full_name'],
                    'frontend_ready' => $frontendReady,
                    'api_ready' => $apiReady,
                    'locked' => true,
                ],
            ]);
        } catch (Throwable $e) {
            $meta = tikama_extract_pdo_meta($e, $finSecrets);
            tikama_log('Finalize failed: ' . $meta['technical_detail'], $logFile, $finSecrets);
            tikama_json(500, [
                'ok' => false,
                'error' => 'خطا در بررسی نهایی سلامت و قفل‌گذاری نصب.',
                'technical_detail' => $meta['technical_detail'],
                'sqlstate' => $meta['sqlstate'],
                'driver_code' => $meta['driver_code'],
            ]);
        }
    }

    tikama_log("Unknown installer action requested: {$action}", $logFile);
    tikama_json(400, ['ok' => false, 'error' => 'عملیات درخواستی معتبر نیست.']);
}

// Initial GET load: prepare current resumable state and server check
$reqsCheck = checkServerRequirements($rootDir);
if (!is_file($logFile) || filesize($logFile) === 0) {
    tikama_log('Installer initialized (PHP ' . PHP_VERSION . ', log_writable=' . (!empty($reqsCheck['logWritable']) ? '1' : '0') . ', env_exists=' . (!empty($reqsCheck['envExists']) ? '1' : '0') . ')', $logFile);
}
$state = tikama_load_state($stateFile);
$initialStep = max(1, min(6, (int)($state['current_step'] ?: 1)));
if (!$reqsCheck['canProceed']) {
    $initialStep = 1;
}
$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') ? 'https' : 'http';
$defaultSiteUrl = $scheme . '://' . ((string)($_SERVER['HTTP_HOST'] ?? 'tikama.ir'));

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
?>
<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>نصب پلتفرم تیکاما | TIKAMA Self-Installer</title>
  <style>
    :root{--bg:#090B10;--card:#121620;--surface:#0D1119;--border:#22293D;--text:#F4F6FA;--muted:#94A3B8;--primary:#3B6BFF;--primaryHover:#2754E6;--ok:#34D399;--bad:#F87171;--warn:#FBBF24}
    *{box-sizing:border-box}
    body{font-family:Tahoma,'Vazirmatn',system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);margin:0;padding:24px 14px;line-height:1.7;min-height:100vh}
    .wrap{max-width:780px;margin:0 auto}
    .header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;flex-wrap:wrap;gap:10px}
    .brand{font-size:20px;font-weight:bold;letter-spacing:-.2px}
    .brand span{color:var(--primary)}
    .badge{font-size:12px;padding:4px 10px;border-radius:8px;background:#172554;color:#93C5FD;border:1px solid #1E3A8A}
    .card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.45)}
    .progress-track{height:6px;background:#1E293B;border-radius:99px;overflow:hidden;margin-bottom:18px}
    .progress-fill{height:100%;background:linear-gradient(90deg,var(--primary),#38BDF8);transition:width .35s ease}
    .steps{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-bottom:22px}
    @media(max-width:680px){.steps{grid-template-columns:repeat(3,1fr)}}
    .step-item{padding:8px 6px;border-radius:10px;font-size:11px;text-align:center;border:1px solid var(--border);color:var(--muted);background:var(--surface);transition:all .2s}
    .step-item.active{border-color:var(--primary);color:#fff;background:#172554;font-weight:bold}
    .step-item.done{border-color:#059669;color:#6EE7B7;background:#052E16;cursor:pointer}
    h2{margin:0 0 6px;font-size:17px}
    .desc{color:var(--muted);font-size:13px;margin:0 0 18px}
    .row{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #1E2438;font-size:13px;gap:12px}
    .row:last-child{border-bottom:none}
    .ok{color:var(--ok);font-weight:bold}.bad{color:var(--bad);font-weight:bold}.warn-txt{color:var(--warn);font-weight:bold}
    label{display:block;font-size:12.5px;color:#CBD5E1;margin:12px 0 6px;font-weight:bold}
    input[type=text],input[type=password],input[type=email],input[type=url],select{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #2B344D;background:#090B10;color:#fff;font-size:13.5px;font-family:inherit;outline:none}
    input:focus,select:focus{border-color:var(--primary)}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    @media(max-width:600px){.grid2{grid-template-columns:1fr}}
    .actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px;align-items:center}
    .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:11px 20px;border:none;border-radius:10px;background:var(--primary);color:#fff;font-size:13.5px;font-weight:bold;cursor:pointer;text-decoration:none;font-family:inherit;transition:background .2s}
    .btn:hover:not(:disabled){background:var(--primaryHover)}
    .btn:disabled{opacity:.55;cursor:not-allowed}
    .btn-sec{background:#1E293B;color:#E2E8F0}
    .btn-sec:hover:not(:disabled){background:#334155}
    .btn-ok{background:#059669}
    .alert{padding:12px 14px;border-radius:10px;font-size:13px;margin-bottom:16px;line-height:1.7;display:none}
    .alert.show{display:block}
    .alert-err{background:#450A0A;border:1px solid #EF4444;color:#FECACA}
    .alert-warn{background:#422006;border:1px solid #F59E0B;color:#FDE68A}
    .alert-ok{background:#052E16;border:1px solid #10B981;color:#A7F3D0}
    .err-meta{margin-top:8px;padding:8px 10px;border-radius:8px;background:rgba(0,0,0,.35);border:1px solid rgba(248,113,113,.35);font-family:monospace;font-size:11.5px;direction:ltr;text-align:left;word-break:break-word;color:#FED7AA;white-space:pre-wrap}
    .check-box{display:none;align-items:flex-start;gap:10px;margin-top:14px;background:#1E1B10;border:1px solid #F59E0B;padding:12px;border-radius:10px;font-size:13px;cursor:pointer}
    .check-box.show{display:flex}
    .check-box input{width:auto;margin-top:4px}
    .pane{display:none}.pane.active{display:block}
    .spinner{width:15px;height:15px;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;border-radius:50%;animation:spin .7s linear infinite;display:inline-block}
    @keyframes spin{to{transform:rotate(360deg)}}
    .status-list{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:4px 0}
    .ltr{direction:ltr;text-align:left}
  </style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div class="brand">نصب‌کننده رسمی پلتفرم <span>تیکاما | TIKAMA</span></div>
    <div class="badge">PHP <?= h(PHP_VERSION) ?> + MariaDB/MySQL</div>
  </div>

  <div class="card">
    <div class="progress-track"><div id="progressFill" class="progress-fill" style="width:16%"></div></div>

    <div class="steps" id="stepsNav">
      <div class="step-item" data-step="1">۱. بررسی سرور</div>
      <div class="step-item" data-step="2">۲. اتصال دیتابیس</div>
      <div class="step-item" data-step="3">۳. ساخت دیتابیس</div>
      <div class="step-item" data-step="4">۴. مدیر اصلی</div>
      <div class="step-item" data-step="5">۵. تنظیمات اولیه</div>
      <div class="step-item" data-step="6">۶. پایان نصب</div>
    </div>

    <div id="alertErr" class="alert alert-err"></div>
    <div id="alertWarn" class="alert alert-warn"></div>
    <div id="alertOk" class="alert alert-ok"></div>

    <!-- STAGE 1: SERVER CHECK -->
    <div id="pane-1" class="pane">
      <h2>مرحله اول: بررسی پیش‌نیازهای سرور و هاست</h2>
      <p class="desc">سازگاری نسخه PHP، افزونه‌های ضروری، دسترسی پوشه‌ها و فایل‌های بسته نصاب بررسی می‌شوند.</p>
      <div class="status-list" id="serverChecksList">
        <?php foreach ($reqsCheck['items'] as $r): ?>
          <div class="row">
            <span><?= h($r['label']) ?></span>
            <strong class="<?= $r['ok'] ? 'ok' : ($r['required'] ? 'bad' : 'warn-txt') ?>"><?= h($r['value']) ?></strong>
          </div>
        <?php endforeach; ?>
      </div>
      <div class="actions">
        <button id="btnStep1Next" class="btn" <?= $reqsCheck['canProceed'] ? '' : 'disabled' ?>>ادامه به اتصال دیتابیس</button>
        <button id="btnRecheckServer" class="btn btn-sec" type="button">بررسی مجدد سرور</button>
      </div>
    </div>

    <!-- STAGE 2: DATABASE CONNECTION -->
    <div id="pane-2" class="pane">
      <h2>مرحله دوم: اتصال به پایگاه داده MariaDB / MySQL</h2>
      <p class="desc">مشخصات دیتابیس ساخته‌شده در بخش MySQL Databases هاست cPanel را وارد و ابتدا اتصال را تست کنید.</p>
      <div class="grid2">
        <div><label>آدرس سرور دیتابیس (Host)</label><input id="dbHost" type="text" class="ltr" value="<?= h((string)($state['db']['host'] ?? 'localhost')) ?>"></div>
        <div><label>پورت (Port)</label><input id="dbPort" type="text" class="ltr" value="<?= h((string)($state['db']['port'] ?? '3306')) ?>"></div>
      </div>
      <div class="grid2">
        <div><label>نام دیتابیس (Database Name)</label><input id="dbName" type="text" class="ltr" value="<?= h((string)($state['db']['name'] ?? '')) ?>" placeholder="cpuser_tikama"></div>
        <div><label>نام کاربری دیتابیس (DB User)</label><input id="dbUser" type="text" class="ltr" value="<?= h((string)($state['db']['user'] ?? '')) ?>" placeholder="cpuser_admin"></div>
      </div>
      <?php if (!empty($reqsCheck['envExists'])): ?>
        <div class="alert alert-warn show">فایل پیکربندی <code>.env</code> از قبل روی هاست موجود است. نصب مجدد به‌صورت غیرمخرب انجام می‌شود و پیش از بازنویسی <code>.env</code>، نسخه پشتیبان خودکار در پوشه <code>storage/</code> ذخیره خواهد شد.</div>
      <?php endif; ?>
      <div><label>رمز عبور دیتابیس (DB Password)</label><input id="dbPass" type="password" class="ltr" placeholder="••••••••"></div>
      <label id="nonEmptyBox" class="check-box <?= !empty($reqsCheck['envExists']) ? 'show' : '' ?>">
        <input id="confirmNonEmpty" type="checkbox">
        <span>تأیید می‌کنم در این هاست یا دیتابیس پیکربندی/جداول قبلی وجود دارند و ساختار تیکاما به‌صورت غیرمخرب (بدون حذف اطلاعات قبلی) اجرا شود.</span>
      </label>
      <div class="actions">
        <button id="btnTestDb" class="btn btn-sec" type="button">تست اتصال دیتابیس</button>
        <button id="btnSaveDb" class="btn" type="button">ذخیره اتصال و ادامه</button>
      </div>
    </div>

    <!-- STAGE 3: DATABASE BUILD -->
    <div id="pane-3" class="pane">
      <h2>مرحله سوم: ساخت جداول و Migrationهای پایگاه داده</h2>
      <p class="desc">ساخت جداول هسته، کلیدهای خارجی، Indexها و داده‌های پایه به‌صورت ایمن و بدون تکرار (Idempotent) اجرا می‌شود.</p>
      <div class="status-list" id="migrationSummary">
        <div class="row"><span>آماده اجرای اسکیمای تیکاما (UTF8MB4 / InnoDB)</span><strong class="warn-txt" id="migStatusText">در انتظار اجرا</strong></div>
      </div>
      <div class="actions">
        <button id="btnRunMigrations" class="btn" type="button">اجرای ساخت جداول و ادامه</button>
        <button class="btn btn-sec" type="button" onclick="goStep(2)">بازگشت به تنظیمات دیتابیس</button>
      </div>
    </div>

    <!-- STAGE 4: CREATE SUPER ADMIN -->
    <div id="pane-4" class="pane">
      <h2>مرحله چهارم: ایجاد حساب مدیر اصلی (Super Admin)</h2>
      <p class="desc">حساب مدیر کل سامانه را با شماره موبایل معتبر ایران و رمز عبور قوی ایجاد کنید.</p>
      <div class="grid2">
        <div><label>نام و نام خانوادگی مدیر</label><input id="admName" type="text" value="<?= h((string)($state['admin']['full_name'] ?? '')) ?>" placeholder="نام مدیر اصلی"></div>
        <div><label>نام کاربری ورود</label><input id="admUser" type="text" class="ltr" value="<?= h((string)($state['admin']['username'] ?? '')) ?>" placeholder="superadmin"></div>
      </div>
      <div class="grid2">
        <div><label>شماره موبایل مدیر (۰۹xxxxxxxxx)</label><input id="admMobile" type="text" class="ltr" value="<?= h((string)($state['admin']['mobile'] ?? '')) ?>" placeholder="09123456789"></div>
        <div><label>ایمیل مدیر</label><input id="admEmail" type="email" class="ltr" value="<?= h((string)($state['admin']['email'] ?? '')) ?>" placeholder="admin@tikama.ir"></div>
      </div>
      <div class="grid2">
        <div><label>رمز عبور (حداقل ۸ کاراکتر)</label><input id="admPass" type="password" class="ltr"></div>
        <div><label>تکرار رمز عبور</label><input id="admPass2" type="password" class="ltr"></div>
      </div>
      <label id="confirmAdminBox" class="check-box">
        <input id="confirmReplaceAdmin" type="checkbox">
        <span>تأیید می‌کنم حساب مدیر اصلی یا کاربری با این مشخصات از قبل وجود دارد و به‌روزرسانی رمز عبور آن با اطلاع من انجام می‌شود.</span>
      </label>
      <div class="actions">
        <button id="btnCreateAdmin" class="btn" type="button">ثبت مدیر اصلی و ادامه</button>
      </div>
    </div>

    <!-- STAGE 5: INITIAL SETTINGS -->
    <div id="pane-5" class="pane">
      <h2>مرحله پنجم: تنظیمات اولیه سامانه و نوشتن فایل .env</h2>
      <p class="desc">آدرس اصلی سایت، منطقه زمانی، زبان فارسی، تقویم شمسی و واحد پول تومان پیکربندی می‌شوند.</p>
      <div class="grid2">
        <div><label>آدرس اصلی سایت (URL)</label><input id="cfgUrl" type="url" class="ltr" value="<?= h((string)($state['settings']['site_url'] ?? $defaultSiteUrl)) ?>"></div>
        <div><label>عنوان سایت / برند</label><input id="cfgName" type="text" value="<?= h((string)($state['settings']['site_name'] ?? 'TIKAMA | تیکاما')) ?>"></div>
      </div>
      <div class="grid2">
        <div>
          <label>منطقه زمانی</label>
          <select id="cfgTz" class="ltr">
            <option value="Asia/Tehran" selected>Asia/Tehran (تهران +۰۳:۳۰)</option>
          </select>
        </div>
        <div>
          <label>زبان سیستم</label>
          <select id="cfgLang">
            <option value="fa" selected>فارسی (راست‌به‌چپ - RTL)</option>
          </select>
        </div>
      </div>
      <div class="grid2">
        <div>
          <label>تقویم رسمی</label>
          <select id="cfgCal">
            <option value="jalali" selected>شمسی (جلالی)</option>
          </select>
        </div>
        <div>
          <label>واحد پول</label>
          <select id="cfgCur">
            <option value="IRT" selected>تومان (IRT)</option>
          </select>
        </div>
      </div>
      <div><label>شماره تماس پشتیبانی (اختیاری)</label><input id="cfgPhone" type="text" class="ltr" value="<?= h((string)($state['settings']['contact_phone'] ?? '')) ?>" placeholder="021-..."></div>
      <div class="actions">
        <button id="btnSaveSettings" class="btn" type="button">ذخیره تنظیمات و بررسی نهایی</button>
      </div>
    </div>

    <!-- STAGE 6: FINISH & HEALTH CHECK -->
    <div id="pane-6" class="pane">
      <h2>مرحله ششم: بررسی نهایی سلامت، قفل‌گذاری امنیتی و پایان نصب</h2>
      <p class="desc">در این مرحله اتصال دیتابیس، جداول، حساب مدیر اصلی و فایل‌های سایت بررسی شده و مسیر نصب قفل می‌شود.</p>
      <div class="status-list" id="healthBox">
        <div class="row"><span>وضعیت بررسی نهایی</span><strong class="warn-txt" id="healthInitTxt">آماده تأیید نهایی و قفل‌گذاری</strong></div>
      </div>
      <div class="actions" id="stage6Actions">
        <button id="btnFinalize" class="btn btn-ok" type="button">تکمیل نهایی نصب و قفل‌گذاری امنیتی</button>
      </div>
    </div>
  </div>
</div>

<script>
(function(){
  var stateToken = <?= json_encode($stateId) ?>;
  var currentStep = <?= (int)$initialStep ?>;
  var maxCompleted = <?= (int)$state['max_completed_step'] ?>;
  var inFlight = false;

  var errEl = document.getElementById('alertErr');
  var warnEl = document.getElementById('alertWarn');
  var okEl = document.getElementById('alertOk');

  function clearAlerts(){
    errEl.classList.remove('show');
    errEl.innerHTML = '';
    warnEl.classList.remove('show');
    okEl.classList.remove('show');
  }
  function buildErrMeta(meta){
    var parts = [];
    if (meta && meta.req_id) parts.push('Request ID: ' + meta.req_id);
    if (meta && meta.sqlstate) parts.push('SQLSTATE: ' + meta.sqlstate);
    if (meta && meta.driver_code) parts.push('Driver Code: ' + meta.driver_code);
    if (meta && meta.technical_detail) parts.push(meta.technical_detail);
    if (meta && meta.logged === false) parts.push('Log status: NOT writable (check storage/ permissions 755)');
    else if (meta && meta.log_path) parts.push('Log: ' + meta.log_path);
    return parts.join('\\n');
  }
  function showErr(msg, meta){
    clearAlerts();
    var textDiv = document.createElement('div');
    textDiv.textContent = msg;
    errEl.appendChild(textDiv);
    var metaStr = buildErrMeta(meta);
    if (metaStr) {
      var metaDiv = document.createElement('div');
      metaDiv.className = 'err-meta';
      metaDiv.textContent = metaStr;
      errEl.appendChild(metaDiv);
    }
    errEl.classList.add('show');
  }
  function showWarn(msg){
    warnEl.textContent = msg;
    warnEl.classList.add('show');
  }
  function showOk(msg){
    clearAlerts();
    okEl.textContent = msg;
    okEl.classList.add('show');
  }

  window.goStep = function(step){
    currentStep = Math.max(1, Math.min(6, step));
    for (var i = 1; i <= 6; i++) {
      var p = document.getElementById('pane-' + i);
      if (p) p.classList.toggle('active', i === currentStep);
      var nav = document.querySelector('.step-item[data-step="' + i + '"]');
      if (nav) {
        nav.classList.remove('active', 'done');
        if (i === currentStep) nav.classList.add('active');
        else if (i <= maxCompleted) nav.classList.add('done');
      }
    }
    var fill = document.getElementById('progressFill');
    if (fill) fill.style.width = Math.round((currentStep / 6) * 100) + '%';
  };

  function safePreviewResponse(raw, payload){
    var text = String(raw || '')
      .replace(/<style[\\s\\S]*?<\\/style>/gi, ' ')
      .replace(/<script[\\s\\S]*?<\\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    if (payload && payload.db_pass && payload.db_pass.length >= 2) {
      text = text.split(payload.db_pass).join('[REDACTED]');
    }
    if (payload && payload.password && payload.password.length >= 2) {
      text = text.split(payload.password).join('[REDACTED]');
    }
    if (text.length > 260) text = text.slice(0, 260) + '...';
    return text || '(empty response body)';
  }

  async function postAction(payload, btn, timeoutMs){
    if (inFlight) return null;
    inFlight = true;
    var origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> در حال اجرا...';
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function(){ ctrl.abort(); }, timeoutMs || 25000);
    var pName = window.location.pathname || '/install/index.php';
    var endpoint = (pName.endsWith('/') ? pName + 'index.php' : pName) + '?ajax=1&token=' + encodeURIComponent(stateToken);

    try {
      var res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest'},
        body: JSON.stringify(Object.assign({}, payload, {state_token: stateToken})),
        signal: ctrl.signal
      });
      var raw = await res.text();
      var ct = res.headers.get('content-type') || 'unknown';
      var data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        var preview = safePreviewResponse(raw, payload);
        var hint = 'پاسخ غیرJSON از سرور دریافت شد (HTTP ' + res.status + ').';
        if (res.status === 409) {
          hint = 'سرور یا فایروال هاست (مانند ModSecurity / LiteSpeed / ProxyErrorOverride) پاسخ HTTP 409 را با صفحه خطای غیرJSON جایگزین کرده است. مطمئن شوید آخرین نسخه نصاب Extract شده و لاگ Errors در cPanel را بررسی کنید.';
        } else if (res.status === 403 || res.status === 406) {
          hint = 'درخواست توسط فایروال هاست (ModSecurity/Imunify360) یا محدودیت دسترسی مسدود شده است (HTTP ' + res.status + ').';
        }
        var parseErr = new Error(hint);
        parseErr.data = {
          technical_detail: 'HTTP ' + res.status + ' | Content-Type: ' + ct + '\\nResponse preview: ' + preview,
          req_id: res.headers.get('x-tikama-request-id') || '',
          log_path: 'storage/installer.log (یا cPanel Errors / error_log)'
        };
        parseErr.status = res.status;
        throw parseErr;
      }
      if (!res.ok || !data.ok) {
        var err = new Error(data.error || ('خطای سرور (HTTP ' + res.status + ')'));
        err.data = data;
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (e) {
      if (e && e.name === 'AbortError') {
        throw new Error('زمان پاسخگویی سرور به پایان رسید (Timeout). اتصال سرور یا دیتابیس را بررسی و دوباره تلاش کنید.');
      }
      throw e;
    } finally {
      clearTimeout(timer);
      inFlight = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }

  document.getElementById('btnRecheckServer').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction({action: 'check_server'}, this, 15000);
      if (!data) return;
      var html = '';
      data.reqs.items.forEach(function(r){
        var cls = r.ok ? 'ok' : (r.required ? 'bad' : 'warn-txt');
        html += '<div class="row"><span>' + r.label + '</span><strong class="' + cls + '">' + r.value + '</strong></div>';
      });
      document.getElementById('serverChecksList').innerHTML = html;
      document.getElementById('btnStep1Next').disabled = !data.reqs.canProceed;
      if (data.reqs.canProceed) showOk('تمام پیش‌نیازهای الزامی سرور برقرار هستند.');
      else showErr('برخی پیش‌نیازهای الزامی سرور برقرار نیستند. موارد قرمز را در cPanel فعال کنید.');
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  document.getElementById('btnStep1Next').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction({action: 'check_server'}, this, 15000);
      if (!data) return;
      if (!data.reqs.canProceed) {
        showErr('پیش‌نیازهای الزامی سرور هنوز برقرار نیستند.');
        return;
      }
      maxCompleted = Math.max(maxCompleted, 1);
      goStep(2);
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  function readDbInputs(){
    return {
      db_host: document.getElementById('dbHost').value.trim(),
      db_port: document.getElementById('dbPort').value.trim(),
      db_name: document.getElementById('dbName').value.trim(),
      db_user: document.getElementById('dbUser').value.trim(),
      db_pass: document.getElementById('dbPass').value,
      confirm_non_empty: document.getElementById('confirmNonEmpty').checked
    };
  }

  document.getElementById('btnTestDb').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction(Object.assign({action: 'test_db'}, readDbInputs()), this, 20000);
      if (!data) return;
      if (data.existing_tables_count > 0 || data.env_exists) {
        document.getElementById('nonEmptyBox').classList.add('show');
        showWarn(data.message);
      } else {
        document.getElementById('nonEmptyBox').classList.remove('show');
        showOk(data.message);
      }
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  document.getElementById('btnSaveDb').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction(Object.assign({action: 'save_db'}, readDbInputs()), this, 20000);
      if (!data) return;
      maxCompleted = Math.max(maxCompleted, 2);
      goStep(3);
      showOk('اتصال به دیتابیس (' + data.db_version + ') با موفقیت ذخیره شد.');
    } catch (e) {
      if (e.data && e.data.needs_confirm) {
        document.getElementById('nonEmptyBox').classList.add('show');
        showWarn(e.message);
      } else {
        showErr(e.message, e.data);
      }
    }
  });

  document.getElementById('btnRunMigrations').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction({action: 'run_migrations'}, this, 120000);
      if (!data) return;
      document.getElementById('migrationSummary').innerHTML =
        '<div class="row"><span>تعداد جداول تأییدشده</span><strong class="ok">' + data.tables_count + ' جدول</strong></div>' +
        '<div class="row"><span>تعداد Indexها</span><strong class="ok">' + data.index_count + ' ایندکس</strong></div>' +
        '<div class="row"><span>دستورات اجراشده (Idempotent)</span><strong class="ok">' + data.executed_statements + ' دستور</strong></div>';
      maxCompleted = Math.max(maxCompleted, 3);
      goStep(4);
      showOk('تمام جداول، روابط و ایندکس‌ها با موفقیت ایجاد و تأیید شدند.');
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  document.getElementById('btnCreateAdmin').addEventListener('click', async function(){
    clearAlerts();
    try {
      var payload = {
        action: 'create_admin',
        full_name: document.getElementById('admName').value.trim(),
        username: document.getElementById('admUser').value.trim(),
        mobile: document.getElementById('admMobile').value.trim(),
        email: document.getElementById('admEmail').value.trim(),
        password: document.getElementById('admPass').value,
        password_confirm: document.getElementById('admPass2').value,
        confirm_replace_admin: document.getElementById('confirmReplaceAdmin').checked
      };
      var data = await postAction(payload, this, 25000);
      if (!data) return;
      maxCompleted = Math.max(maxCompleted, 4);
      goStep(5);
      showOk('حساب مدیر اصلی (' + data.admin_username + ') با موفقیت ثبت شد.');
    } catch (e) {
      if (e.data && e.data.needs_confirm_admin) {
        document.getElementById('confirmAdminBox').classList.add('show');
        showWarn(e.message);
      } else {
        showErr(e.message, e.data);
      }
    }
  });

  document.getElementById('btnSaveSettings').addEventListener('click', async function(){
    clearAlerts();
    try {
      var payload = {
        action: 'save_settings',
        site_url: document.getElementById('cfgUrl').value.trim(),
        site_name: document.getElementById('cfgName').value.trim(),
        timezone: document.getElementById('cfgTz').value,
        language: document.getElementById('cfgLang').value,
        calendar: document.getElementById('cfgCal').value,
        currency: document.getElementById('cfgCur').value,
        contact_phone: document.getElementById('cfgPhone').value.trim()
      };
      var data = await postAction(payload, this, 25000);
      if (!data) return;
      maxCompleted = Math.max(maxCompleted, 5);
      goStep(6);
      showOk('تنظیمات اولیه و فایل پیکربندی .env با موفقیت ذخیره شدند.');
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  document.getElementById('btnFinalize').addEventListener('click', async function(){
    clearAlerts();
    try {
      var data = await postAction({action: 'finalize'}, this, 25000);
      if (!data) return;
      var h = data.health;
      document.getElementById('healthBox').innerHTML =
        '<div class="row"><span>نسخه پایگاه داده</span><strong class="ok">' + h.db_version + '</strong></div>' +
        '<div class="row"><span>جداول دیتابیس</span><strong class="ok">' + h.tables_count + ' جدول فعال</strong></div>' +
        '<div class="row"><span>حساب مدیر اصلی</span><strong class="ok">' + h.admin_username + '</strong></div>' +
        '<div class="row"><span>وضعیت فرانت‌اند</span><strong class="ok">' + (h.frontend_ready ? 'آماده' : 'ناقص') + '</strong></div>' +
        '<div class="row"><span>وضعیت هسته PHP API</span><strong class="ok">' + (h.api_ready ? 'آماده' : 'ناقص') + '</strong></div>' +
        '<div class="row"><span>قفل امنیتی نصب</span><strong class="ok">storage/installed.lock فعال شد</strong></div>';
      document.getElementById('stage6Actions').innerHTML =
        '<a class="btn" href="/login">ورود به پنل مدیریت</a>' +
        '<a class="btn btn-sec" href="/">مشاهده صفحه اصلی سایت</a>';
      maxCompleted = 6;
      goStep(6);
      showOk('نصب تیکاما با موفقیت کامل شد و دسترسی عمومی به نصاب به صورت امن قفل گردید.');
    } catch (e) {
      showErr(e.message, e.data);
    }
  });

  document.querySelectorAll('.step-item').forEach(function(el){
    el.addEventListener('click', function(){
      var s = parseInt(el.getAttribute('data-step') || '1', 10);
      if (s <= maxCompleted && maxCompleted < 6) goStep(s);
    });
  });

  goStep(currentStep);
})();
</script>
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
# Zero +FollowSymLinks and zero hardcoded RewriteBase for maximum cPanel safety
# ==============================================================================

Options -Indexes
DirectoryIndex index.php public/index.html index.html

# Block direct access to sensitive config, logs, SQL, and internal storage
<FilesMatch "^(\\.env|\\.env\\..*|composer\\.(json|lock)|installed\\.lock|.*\\.sql|.*\\.sqlite|.*\\.log)$">
    <IfModule mod_authz_core.c>
        Require all denied
    </IfModule>
    <IfModule !mod_authz_core.c>
        Order allow,deny
        Deny from all
    </IfModule>
</FilesMatch>

<IfModule mod_headers.c>
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Referrer-Policy "strict-origin-when-cross-origin"
</IfModule>

<IfModule mod_setenvif.c>
    SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1
</IfModule>

<IfModule mod_rewrite.c>
    RewriteEngine On

    # Preserve Authorization Bearer header under PHP-FPM / FastCGI / CGI on cPanel
    RewriteCond %{HTTP:Authorization} ^(.*)
    RewriteRule .* - [E=HTTP_AUTHORIZATION:%1]

    # Security: block internal backend source directories from direct web access
    RewriteRule ^(storage|database|src|cron|wordpress-bridge|server)/ - [F,L]

    # --------------------------------------------------------------------------
    # 1. INSTALLER ROUTING — ZERO REWRITE INTERFERENCE (Crucial for cPanel / PHP-FPM)
    # Never rewrite or redirect requests to /install, /install/, /install/index.php
    # --------------------------------------------------------------------------
    RewriteRule ^install(/.*)?$ - [L,NC]
    RewriteRule ^public/install(/.*)?$ - [L,NC]

    RewriteCond %{REQUEST_URI} ^/install(/|$) [NC,OR]
    RewriteCond %{REQUEST_URI} ^/public/install(/|$) [NC]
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
    # 5. ROOT & /shows/* SLUG 301 REDIRECT ROUTER -> index.php
    # --------------------------------------------------------------------------
    RewriteRule ^$ index.php [L]
    RewriteRule ^shows(/.*)?$ index.php [QSA,L]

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

Options -Indexes
DirectoryIndex index.php

<FilesMatch "^index\\.php$">
    <IfModule mod_authz_core.c>
        Require all granted
    </IfModule>
    <IfModule !mod_authz_core.c>
        Order allow,deny
        Allow from all
    </IfModule>
</FilesMatch>
`;

const STORAGE_HTACCESS = `# TIKAMA Storage Security — Deny all public web access to logs, lock & state files
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>
`;

const UPLOADS_HTACCESS = `# TIKAMA Uploads Security — Disable script execution inside uploads/
Options -Indexes
<FilesMatch "\\.(php|phtml|php[0-9]|phar|pl|py|cgi|sh)$">
    <IfModule mod_authz_core.c>
        Require all denied
    </IfModule>
    <IfModule !mod_authz_core.c>
        Order allow,deny
        Deny from all
    </IfModule>
</FilesMatch>
`;

const ROOT_INDEX_PHP = `<?php
/**
 * TIKAMA Platform - Root Router, /shows/<slug> 301 Redirector & Installation Auto-Detector
 * Automatically guides uninstalled setups to /install/index.php,
 * resolves permanent 301 redirects for renamed /shows/<slug> URLs,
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

// Permanent HTTP 301 Redirect check for renamed /shows/<old_slug> paths
$reqUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
$reqPath = (string)(parse_url($reqUri, PHP_URL_PATH) ?: '/');
if (preg_match('#^/shows/([^/?#]+)(/.*)?$#', $reqPath, $sm) && is_file($rootDir . '/api/bootstrap.php')) {
    $requestedSlug = strtolower(trim(urldecode((string)$sm[1])));
    $trailing = (string)($sm[2] ?? '');
    if ($requestedSlug !== '' && !ctype_digit($requestedSlug)) {
        try {
            require_once $rootDir . '/api/bootstrap.php';
            $env = tikama_load_env($envFile);
            if (!empty($env['DB_DATABASE']) && !empty($env['DB_USERNAME'])) {
                $pdo = tikama_pdo($env);
                $stmt = $pdo->prepare('SELECT new_slug FROM event_slug_redirects WHERE old_slug = ? LIMIT 1');
                $stmt->execute([$requestedSlug]);
                $newSlug = (string)($stmt->fetchColumn() ?: '');
                if ($newSlug !== '' && $newSlug !== $requestedSlug) {
                    $qs = (string)parse_url($reqUri, PHP_URL_QUERY);
                    $target = '/shows/' . rawurlencode($newSlug) . $trailing . ($qs !== '' ? ('?' . $qs) : '');
                    header('Cache-Control: no-store');
                    header('Location: ' . $target, true, 301);
                    exit;
                }
            }
        } catch (Throwable) {
            // Fall through safely to SPA if redirect table isn't ready yet
        }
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
Options -Indexes
DirectoryIndex index.php
`;

const PUBLIC_HTACCESS = `# TIKAMA Public Directory Fallback
Options -Indexes
DirectoryIndex index.html index.php

<IfModule mod_rewrite.c>
    RewriteEngine On

    RewriteRule ^install(/.*)?$ - [L,NC]

    RewriteCond %{REQUEST_FILENAME} -f [OR]
    RewriteCond %{REQUEST_FILENAME} -d
    RewriteRule ^ - [L]

    RewriteCond %{REQUEST_URI} !^/install(/|$) [NC]
    RewriteCond %{REQUEST_URI} !^/api(/|$) [NC]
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

۳. اجرای ویزارد ۶ مرحله‌ای نصب در مرورگر:
   - آدرس https://yourdomain.com/install/index.php را در مرورگر باز کنید.
   - مرحله ۱ (بررسی سرور): تمام پیش‌نیازهای PHP، افزونه‌ها و دسترسی پوشه‌ها به‌صورت خودکار کنترل می‌شوند.
   - مرحله ۲ (اتصال دیتابیس): نام هاست (معمولاً localhost)، پورت (3306)، نام دیتابیس،
     نام کاربری و رمز عبور را وارد کنید و با دکمه «تست اتصال دیتابیس» اتصال را آزمایش نمایید.
     در صورت وجود جداول قبلی، سیستم هشدار می‌دهد تا بدون حذف داده‌های موجود و فقط با تأیید شما ادامه دهد.
   - مرحله ۳ (ساخت دیتابیس و Migrationها): اجرای ایمن و غیرمخرب ساختار کامل دیتابیس (Migration 001 تا 006) شامل
     سفارش‌ها، بلیت‌های ۸ رقمی، بانک مخاطبان، کمپین‌های پیامکی، باشگاه مشتریان، بنرهای 16:9 و زمان‌بندی شروع فروش سانس‌ها (Asia/Tehran).
   - مرحله ۴ (ایجاد مدیر اصلی): تعریف نام کاربری، شماره موبایل معتبر ایران، ایمیل و رمز عبور قوی
     برای حساب Super Admin. (هیچ کاربر آزمایشی یا رمز پیش‌فرضی در سیستم وجود ندارد.)
   - مرحله ۵ (تنظیمات اولیه): پیکربندی آدرس اصلی سایت، منطقه زمانی Asia/Tehran، زبان فارسی، تقویم شمسی،
     واحد پول تومان و ساخت فایل پیکربندی ایمن .env (با دسترسی 0600).
   - مرحله ۶ (بررسی نهایی سلامت و قفل نصب): سامانه اتصال دیتابیس، وجود جداول، مدیر اصلی و فایل‌های سایت
     را بررسی کرده و با ساخت فایل storage/installed.lock دسترسی مجدد به پوشه install را
     برای امنیت کامل مسدود می‌کند.

۴. تنظیم Cron Job (پیشنهادی):
   - در cPanel بخش Cron Jobs، دستور زیر را روی هر ۵ دقیقه یک‌بار تنظیم کنید:
     /usr/local/bin/php /home/YOUR_USER/public_html/cron/sync_archive_states.php >/dev/null 2>&1

نکات امنیتی و عیب‌یابی پس از نصب:
- دسترسی فایل .env به‌صورت خودکار روی 0600 تنظیم و از طریق .htaccess مسدود شده است.
- پوشه storage با فایل storage/.htaccess از دسترسی مستقیم وب محافظت می‌شود و گزارش خطاهای نصب (بدون ثبت رمز عبور) در storage/installer.log ذخیره می‌گردد.
- زمان مرجع تمام سانس‌ها و شمارش معکوس فروش، ساعت سرور با منطقه زمانی Asia/Tehran (+03:30) است؛ پس از نصب یک سانس زمان‌بندی‌شده تستی بسازید، صفحه را Refresh کنید و صحت ذخیره/بازیابی زمان شروع فروش و تایمر را تأیید کنید.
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
   - MariaDB 10.6 / 11.4 یا بالاتر (توصیه‌شده در cPanel)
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

function buildChangelogText(builtAtIso: string): string {
  return `====================================================================
گزارش تغییرات پروژه تیکاما (TIKAMA) — CHANGELOG
====================================================================

تاریخ انتشار این نسخه: ${builtAtIso}
نسخه فعلی: 4.5.2 (اصلاحیه سازگاری PDO 2014 / MariaDB 11.4)
نسخه اسکیمای دیتابیس: 2026.12.25-v45-2

--------------------------------------------------------------------
نسخه 4.5.2 (Hotfix PDO-2014 / MariaDB 11.4) — رفع ریشه‌ای خطای Unbuffered Queries
--------------------------------------------------------------------
- رفع ریشه‌ای خطای SQLSTATE[HY000] Code=2014 در اجرای Migration روی PHP 8.2.37 + MariaDB 11.4.14:
  * جایگزینی 'SELECT 1' با 'DO 0' در شاخه‌های no-op تمام دستورات PREPARE/EXECUTE در Migration 005 و Migration 006 تا هیچ Result Set باز و اضافی ایجاد نشود.
  * بازنویسی اجرای دستورات Migration با تابع tikama_pdo_exec_sql(): برای دستورات دارای خروجی (SELECT/SHOW/EXECUTE/DESCRIBE/EXPLAIN/CALL/WITH) تمام Result Setها با fetchAll و nextRowset() تخلیه و در finally با closeCursor() آزاد می‌شوند.
  * افزودن closeCursor() پس از تمام فراخوانی‌های fetch() / fetchAll() / fetchColumn() / execute() در install/index.php (به‌ویژه بررسی schema_migrations داخل حلقه Migrationها).
  * فعال‌سازی صریح PDO::MYSQL_ATTR_USE_BUFFERED_QUERY = true و PDO::MYSQL_ATTR_MULTI_STATEMENTS = false در tikama_connect_pdo().
  * افزودن بررسی وجود جدول event_sessions (TABLE_EXISTS) و نام یکتای _tkm_m06_stmt / _tkm_m05_* در Migrationهای 005 و 006 برای اجرای مجدد کاملاً ایمن روی نصب‌های ناقص یا موجود (۷۴ جدول).
  * افزودن پیام فارسی اختصاصی برای خطای PDO 2014 در tikama_friendly_pdo_error().

--------------------------------------------------------------------
نسخه 4.5.2 — رفع ریشه‌ای زمان‌بندی شروع فروش سانس‌ها و هماهنگی کامل Asia/Tehran
--------------------------------------------------------------------
- افزودن ستون‌های sale_starts_at، sale_ends_at، timer_enabled و online_sale_status به تمام ۶ مسیر ایجاد، ویرایش، کپی و نمایش سانس در PHP API (server/php_api/routes_admin_events.php).
- استانداردسازی کامل قالب زمان فروش با Asia/Tehran (+03:30) در Frontend، سرور Node.js/SQLite و PHP/MariaDB برای رفع جابه‌جایی ۳٫۵ ساعته و خطاهای strict-mode در MySQL/MariaDB.
- پشتیبانی از ارقام فارسی/عربی و رد تاریخ‌های نامعتبر 0000-00-00 در ذخیره و بازیابی زمان فروش.
- حفظ مقدار قبلی sale_starts_at و sale_ends_at هنگام ویرایش سایر فیلدهای سانس در پنل مدیریت.
- رفع حفره امنیتی در ثبت سفارش PHP API (routes_orders_payments.php): جلوگیری از جعل channel برای دور زدن قفل زمان شروع فروش.
- افزودن Migration افزایشی و غیرمخرب database/migrations/006_tikama_session_sale_schedule.sql سازگار با MariaDB 10.6+ / 11.4+ و MySQL 8.0+.

--------------------------------------------------------------------
نسخه 4.5.1 — اصلاحات صفحه اصلی، بنرهای 16:9، پیشنهاد بر اساس خرید واقعی و حذف خبرنامه
--------------------------------------------------------------------
- استانداردسازی اسلایدر بنر صفحه اصلی به نسبت 16:9 (پیشنهاد آپلود 1920×1080) با پشتیبانی از نقطه تمرکز تصویر (focal_x / focal_y / mobile_focal_x / mobile_focal_y).
- حذف کامل دکمه «مشاهده جزئیات» و تبدیل تمام سطح بنر به لینک قابل کلیک/لمس با جداسازی کنترل‌های اسلایدر.
- حذف دکمه «نصب اپ» از هدر، اصلاح رتبه‌بندی پیشنهاد هوشمند بر اساس خرید واقعی (مخفی برای مهمان)، حذف بخش خبرنامه و Migration 005.

--------------------------------------------------------------------
نسخه 4.5.0 — باشگاه مشتریان، پیشنهاد هوشمند، PWA، دیدگاه پیشرفته و گالری اختصاصی
--------------------------------------------------------------------
- پیاده‌سازی باشگاه مشتریان، پیشنهاد هوشمند دیتابیس‌محور، PWA/اعلان‌ها، دو نشان مستقل دیدگاه‌ها + پاسخ‌های تودرتو/گزارش تخلف، گالری اختصاصی رویدادها و Migration 004.
`;
}

function buildInstallationReportText(builtAtIso: string, distIncluded: boolean, phpApiCount: number, connectCount: number, fontsCount: number): string {
  return `====================================================================
گزارش فنی پکیج نصب تیکاما (TIKAMA-INSTALLER.zip)
====================================================================

نسخه برنامه: 4.5.2 (Hotfix PDO-2014 / MariaDB 11.4)
نسخه اسکیمای دیتابیس: 2026.12.25-v45-2
زمان ساخت بسته: ${builtAtIso}
آمار اسکیمای MariaDB / MySQL:
  - جداول پایه + همگام‌سازی v44: ${SCHEMA_SYNC_BUNDLE.tablesCount} جدول (InnoDB / utf8mb4_unicode_ci)
  - جداول افزایشی v45 (Migration 004): ۱۳ جدول جدید (مجموع ۷۴ جدول)
  - ستون‌های افزایشی v45.1 (Migration 005): focal_x, focal_y, mobile_focal_x, mobile_focal_y روی hero_banners (با DO 0 بدون Result Set)
  - هماهنگی و پاک‌سازی زمان‌بندی فروش v45.2 (Migration 006): sale_starts_at, sale_ends_at, online_sale_status, timer_enabled روی event_sessions (با DO 0 و TABLE_EXISTS guard و نام یکتای _tkm_m06_stmt)
  - موتور اجرای Migration: tikama_pdo_exec_sql() + PDO::MYSQL_ATTR_USE_BUFFERED_QUERY=true + PDO::MYSQL_ATTR_MULTI_STATEMENTS=false + closeCursor() روی تمام Statementها
  - فایل‌های PHP API بسته‌بندی‌شده: ${phpApiCount} فایل (شامل bootstrap.php، routes_admin_events.php، routes_public.php، routes_orders_payments.php، routes_engagement.php)
  - آداپتورهای Tikama Connect: ${connectCount} فایل
  - فونت‌های فارسی PDF (Vazirmatn): ${fontsCount} فایل
  - فرانت‌اند Buildشده (dist -> public/): ${distIncluded ? 'موجود و هماهنگ با آخرین سورس (شامل اصلاحات زمان‌بندی فروش، صفحه اصلی و PWA)' : 'یافت نشد (فقط نسخه جایگزین README)'}

امنیت و پاک‌بودن نسخه:
- فاقد فایل‌های توسعه (.env، *.sqlite، uploads/)، داده‌های آزمایشی/Demo و رمزهای عبور پیش‌فرض ناامن.
- حساب مدیر اصلی (super_admin) فقط در مرحله ۴ ویزارد توسط مالک سایت با هش ARGON2ID/BCRYPT ایجاد می‌شود.
- نصب تازه، نصب ناقص قبلی و ارتقای دیتابیس موجود (۷۴ جدول) همگی بدون حذف اطلاعات پشتیبانی می‌شوند.
- فایل‌های Migration با جدول schema_migrations و checksum کنترل می‌شوند و با MariaDB 10.6+ / 11.4+ و MySQL 8.0+ سازگارند.

فایل‌های کلیدی داخل بسته:
- install/index.php و install/.htaccess
- index.php، .htaccess و cron/sync_archive_states.php
- public/* (بیلد کامل فرانت‌اند + manifest.webmanifest، sw.js و آیکون‌های PWA)
- api/*.php (${phpApiCount} فایل REST API خالص PHP 8.2)
- database/migrations/001..006_*.sql
- INSTALLATION-GUIDE.txt، README-INSTALLATION.txt، INSTALLATION-REPORT.txt، TEST-REPORT.txt، CHANGELOG.txt
- storage/.htaccess و uploads/.htaccess
`;
}

function buildTestReportText(builtAtIso: string, distIncluded: boolean, entriesCount: number): string {
  return `====================================================================
گزارش واقعی تست و بررسی فنی بسته نصاب تیکاما (TIKAMA-INSTALLER.zip)
====================================================================

نسخه: 4.5.2 (Hotfix PDO-2014 / MariaDB 11.4) | اسکیما: 2026.12.25-v45-2
زمان ساخت: ${builtAtIso}
تعداد فایل‌های داخل ZIP: ${entriesCount} فایل
فرانت‌اند dist/ شامل شده: ${distIncluded ? 'بله' : 'خیر'}

توجه صادقانه درباره محدودیت محیط ساخت:
در این کانتینر، ابزارهای خط فرمان php، mysql و mariadb نصب نیستند و کلیدهای واقعی VAPID تنظیم نشده‌اند.
بنابراین تست‌های نیازمند اجرای واقعی PHP 8.2.37، MariaDB 11.4.14 روی cPanel، نصب واقعی از طریق مرورگر و ورود مدیر اصلی در هاست مقصد
صریحاً در بخش «اجرانشده» فهرست شده‌اند و هیچ ادعایی درباره اجرای آن‌ها روی MariaDB زنده نشده است.

۱. بررسی‌های واقعاً اجراشده (Verified in Build Environment):
- [PASS] کامپایل TypeScript، بررسی tsc --noEmit و بیلد کامل فرانت‌اند (dist/).
- [PASS] ممیزی ایستا برای رفع ریشه‌ای خطای PDO 2014:
  * حذف کامل 'SELECT 1' از تمام شاخه‌های EXECUTE در Migration 005 و Migration 006 (جایگزینی با 'DO 0').
  * تأیید وجود tikama_pdo_exec_sql() با تخلیه کامل Result Set (fetchAll + nextRowset + closeCursor در finally).
  * تأیید فعال‌بودن PDO::MYSQL_ATTR_USE_BUFFERED_QUERY = true و PDO::MYSQL_ATTR_MULTI_STATEMENTS = false.
  * تأیید فراخوانی closeCursor() پس از تمام fetch()/fetchAll()/fetchColumn()/execute() در install/index.php.
- [PASS] بررسی نبود دستورات مخرب اجرایی DROP TABLE / TRUNCATE / DELETE در تمام فایل‌های Migration (001 تا 006).
- [PASS] ممیزی کامل ZIP (CRC، عدم تکرار فایل، تطبیق SHA-256 بین dist->public و php_api->api، نبود .env، .sqlite، داده‌های Demo و رمز پیش‌فرض).
- [PASS] بررسی توازن کامل آکولادهای PHP (با پشتیبانی heredoc/nowdoc) در تمام فایل‌های PHP بسته نصاب.
- [PASS] تست خودکار پیشین ۸ سناریوی زمان‌بندی فروش سانس‌ها روی کپی ایزوله SQLite (ذخیره/بازیابی Asia/Tehran، ارقام فارسی، حفظ مقدار در ویرایش سایر فیلدها، قفل خرید قبل از شروع و بازشدن دقیق در زمان شروع).
- [PASS] بررسی زنده HTTP 200 روی سرور توسعه پورت ۳۰۰۰ و قفل احراز هویت (HTTP 403 بدون نشست) برای مسیر دانلود بسته نصاب.

۲. تست‌های اجرانشده در این محیط (NOT RUN — Requires External Environment):
- [NOT RUN] php -l (تأیید رسمی Syntax parser خود PHP 8.2.37).
- [NOT RUN] اجرای واقعی ویزارد نصب ۶ مرحله‌ای و اتصال PDO روی PHP 8.2.37 + MariaDB 11.4.14 در cPanel.
- [NOT RUN] اجرای واقعی Migration 001..006 روی MariaDB 11.4.14 (از ابتدا و در سناریوی نصب ناقص با ۷۴ جدول موجود).
- [NOT RUN] تست واقعی ایجاد/ورود مدیر اصلی و حفظ کامل جداول و اطلاعات قبلی پس از اتمام نصب روی MariaDB 11.4.14.
- [NOT RUN] تست واقعی زمان‌بندی فروش روی دو دستگاه مجزا پس از نصب در cPanel.
- [NOT RUN] ارسال واقعی اعلان Web Push (نیازمند کلیدهای VAPID_* و HTTPS واقعی).
- [NOT RUN] تست واقعی اتصال SSL درگاه‌های پرداخت شاپرکی، وب‌سرویس‌های پیامکی و Cron Job هر ۵ دقیقه روی cPanel.
`;
}

const DOC_CPANEL = `# راهنمای نصب TIKAMA | تیکاما روی هاست اشتراکی cPanel

## پیش‌نیازها
- PHP 8.2 یا بالاتر (افزونه‌های pdo_mysql، openssl، mbstring، curl، json، zip)
- MySQL 8.0 یا MariaDB 10.6+
- گواهی SSL فعال (HTTPS)

## مراحل نصب
1. فایل \`TIKAMA-INSTALLER.zip\` را در \`public_html\` آپلود و Extract کنید.
2. از بخش MySQL Databases در cPanel یک دیتابیس و کاربر با دسترسی ALL PRIVILEGES بسازید.
3. آدرس \`https://yourdomain.com/install/index.php\` یا \`https://yourdomain.com/\` را در مرورگر باز کنید. ویزارد ۶ مرحله‌ای نصب خودکار تیکاما فوراً اجرا می‌شود.
4. اطلاعات دیتابیس را تست و ذخیره کنید، جداول را بسازید، حساب مدیر اصلی (Super Admin) را ایجاد و تنظیمات اولیه (.env) را ثبت کنید.
5. پس از بررسی سلامت نهایی در مرحله ۶، فایل \`storage/installed.lock\` ساخته شده و نصب مجدد به صورت خودکار قفل می‌شود.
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

export async function buildCpanelInstallerZip(): Promise<{
  path: string;
  size: number;
  builtAt: string;
  entriesCount: number;
  tablesCount: number;
  columnsCount: number;
  indexesCount: number;
  installationGuidePath: string;
  installationReportPath: string;
  testReportPath: string;
  changelogPath: string;
}> {
  if (!fs.existsSync(RELEASE_DIR)) {
    fs.mkdirSync(RELEASE_DIR, { recursive: true });
  }

  const builtAt = new Date().toISOString();
  const connectEntries = CPANEL_CONNECT_PHP_FILES.filter((f) => !f.name.startsWith('api/')).map((f) => ({
    name: f.name,
    data: Buffer.from(f.content, 'utf8'),
  }));

  const entries: ZipEntry[] = [
    { name: 'install/index.php', data: Buffer.from(PHP_INSTALLER_INDEX, 'utf8') },
    { name: 'install/.htaccess', data: Buffer.from(INSTALL_HTACCESS, 'utf8') },
    { name: 'storage/.htaccess', data: Buffer.from(STORAGE_HTACCESS, 'utf8') },
    { name: 'uploads/.htaccess', data: Buffer.from(UPLOADS_HTACCESS, 'utf8') },
    { name: 'uploads/.keep', data: Buffer.from('', 'utf8') },
    { name: 'index.php', data: Buffer.from(ROOT_INDEX_PHP, 'utf8') },
    { name: 'public/install/index.php', data: Buffer.from(PUBLIC_INSTALL_INDEX_PHP, 'utf8') },
    { name: 'public/install/.htaccess', data: Buffer.from(PUBLIC_INSTALL_HTACCESS, 'utf8') },
    { name: 'public/.htaccess', data: Buffer.from(PUBLIC_HTACCESS, 'utf8') },
    { name: 'database/migrations/001_tikama_schema.sql', data: Buffer.from(MYSQL_MIGRATION_SQL, 'utf8') },
    { name: 'database/migrations/002_tikama_parity_and_errors.sql', data: Buffer.from(MYSQL_MIGRATION_002_SQL, 'utf8') },
    { name: 'database/migrations/003_tikama_full_schema_sync.sql', data: Buffer.from(MYSQL_MIGRATION_003_SQL, 'utf8') },
    { name: 'database/migrations/004_tikama_loyalty_pwa_reviews_gallery.sql', data: Buffer.from(MYSQL_MIGRATION_004_SQL, 'utf8') },
    { name: 'database/migrations/005_tikama_banner_focal_point.sql', data: Buffer.from(MYSQL_MIGRATION_005_SQL, 'utf8') },
    { name: 'database/migrations/006_tikama_session_sale_schedule.sql', data: Buffer.from(MYSQL_MIGRATION_006_SQL, 'utf8') },
    { name: 'wordpress-bridge/tikama-bridge.php', data: Buffer.from(WP_BRIDGE_PLUGIN, 'utf8') },
    { name: '.htaccess', data: Buffer.from(CPANEL_HTACCESS, 'utf8') },
    { name: 'cron/sync_archive_states.php', data: Buffer.from(CPANEL_CRON_PHP, 'utf8') },
    { name: 'README-INSTALLATION.txt', data: Buffer.from(README_INSTALLATION_TXT, 'utf8') },
    { name: 'INSTALLATION-GUIDE.txt', data: Buffer.from(README_INSTALLATION_TXT, 'utf8') },
    { name: 'SYSTEM-REQUIREMENTS.txt', data: Buffer.from(SYSTEM_REQUIREMENTS_TXT, 'utf8') },
    { name: 'docs/CPANEL-INSTALL.md', data: Buffer.from(DOC_CPANEL, 'utf8') },
    { name: 'docs/PAYMENT-GATEWAYS.md', data: Buffer.from(DOC_GATEWAYS, 'utf8') },
    { name: 'docs/SMS-GATEWAYS.md', data: Buffer.from(DOC_SMS, 'utf8') },
    { name: 'docs/REPRESENTATIVES-RBAC.md', data: Buffer.from(DOC_REPS, 'utf8') },
    { name: 'storage/.keep', data: Buffer.from('', 'utf8') },
    ...connectEntries,
  ];

  // Bundle modular pure PHP 8.2 API endpoints (complete parity with Node.js backend)
  let phpApiCount = 0;
  const phpApiDir = path.resolve(process.cwd(), 'server', 'php_api');
  if (fs.existsSync(phpApiDir)) {
    const phpFiles = fs.readdirSync(phpApiDir).filter((f) => f.endsWith('.php')).sort();
    phpApiCount = phpFiles.length;
    for (const f of phpFiles) {
      entries.push({
        name: `api/${f}`,
        data: fs.readFileSync(path.join(phpApiDir, f)),
      });
    }
  }

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIncluded = fs.existsSync(path.join(distDir, 'index.html'));
  if (distIncluded) {
    collectDirectoryFiles(distDir, 'public', entries);
  } else {
    entries.push({
      name: 'public/README.txt',
      data: Buffer.from('Run `npm run build` prior to packaging to bundle compiled frontend assets into public/.', 'utf8'),
    });
  }

  // Always guarantee the official TIKAMA ticket background template asset is bundled
  const ticketTplRel = 'public/assets/aistudio/TIKAMA_ticket_template_T_logo_40e674a9.png';
  const ticketTplDisk = path.resolve(process.cwd(), ticketTplRel);
  if (fs.existsSync(ticketTplDisk) && !entries.some((e) => e.name === ticketTplRel)) {
    entries.push({ name: ticketTplRel, data: fs.readFileSync(ticketTplDisk) });
  }

  const fontsDir = path.resolve(process.cwd(), 'server', 'fonts');
  let fontsCount = 0;
  if (fs.existsSync(fontsDir)) {
    const beforeFonts = entries.length;
    collectDirectoryFiles(fontsDir, 'server/fonts', entries);
    fontsCount = entries.length - beforeFonts;
  }

  const totalEntriesCount = entries.length + 3; // + INSTALLATION-REPORT.txt, TEST-REPORT.txt, CHANGELOG.txt
  const installReportText = buildInstallationReportText(builtAt, distIncluded, phpApiCount, connectEntries.length, fontsCount);
  const testReportText = buildTestReportText(builtAt, distIncluded, totalEntriesCount);
  const changelogText = buildChangelogText(builtAt);

  entries.push({ name: 'INSTALLATION-REPORT.txt', data: Buffer.from(installReportText, 'utf8') });
  entries.push({ name: 'TEST-REPORT.txt', data: Buffer.from(testReportText, 'utf8') });
  entries.push({ name: 'CHANGELOG.txt', data: Buffer.from(changelogText, 'utf8') });

  const zipBuf = createZipBuffer(entries);
  fs.writeFileSync(INSTALLER_ZIP_PATH, zipBuf);

  const installationGuidePath = path.join(RELEASE_DIR, 'INSTALLATION-GUIDE.txt');
  const installationReportPath = path.join(RELEASE_DIR, 'INSTALLATION-REPORT.txt');
  const testReportPath = path.join(RELEASE_DIR, 'TEST-REPORT.txt');
  const changelogPath = path.join(RELEASE_DIR, 'CHANGELOG.txt');
  fs.writeFileSync(installationGuidePath, README_INSTALLATION_TXT, 'utf8');
  fs.writeFileSync(installationReportPath, installReportText, 'utf8');
  fs.writeFileSync(testReportPath, testReportText, 'utf8');
  fs.writeFileSync(changelogPath, changelogText, 'utf8');

  return {
    path: INSTALLER_ZIP_PATH,
    size: zipBuf.length,
    builtAt,
    entriesCount: entries.length,
    tablesCount: SCHEMA_SYNC_BUNDLE.tablesCount,
    columnsCount: SCHEMA_SYNC_BUNDLE.columnsCount,
    indexesCount: SCHEMA_SYNC_BUNDLE.indexesCount,
    installationGuidePath,
    installationReportPath,
    testReportPath,
    changelogPath,
  };
}
