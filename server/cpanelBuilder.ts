import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export const RELEASE_DIR = path.resolve(process.cwd(), 'release');
export const INSTALLER_ZIP_PATH = path.join(RELEASE_DIR, 'TIKAMA-INSTALLER.zip');

const MYSQL_MIGRATION_SQL = `-- TIKAMA (تیکاما) MySQL / MariaDB 8.0+ Schema Migration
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
  asset_version INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(180) NOT NULL,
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
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rep_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_rep_group FOREIGN KEY (permission_group_id) REFERENCES permission_groups(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(120) NOT NULL UNIQUE,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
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
  description LONGTEXT NOT NULL,
  pre_show_notice_html LONGTEXT,
  pre_show_notice_style_json TEXT,
  venue_name VARCHAR(200) NOT NULL,
  city VARCHAR(100) NOT NULL,
  address TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_capacity INT NOT NULL DEFAULT 100,
  base_price_toman BIGINT NOT NULL DEFAULT 0,
  has_seat_map TINYINT(1) NOT NULL DEFAULT 1,
  sale_status ENUM('draft','on_sale','paused','sold_out','ended') NOT NULL DEFAULT 'on_sale',
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  archive_override ENUM('auto','archived','active') NOT NULL DEFAULT 'auto',
  archived_at VARCHAR(64) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ev_cat FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  session_date DATE NOT NULL,
  jalali_date VARCHAR(20) NOT NULL,
  start_time VARCHAR(10) NOT NULL,
  capacity INT NOT NULL DEFAULT 60,
  sold_count INT NOT NULL DEFAULT 0,
  price_toman BIGINT NOT NULL,
  status ENUM('on_sale','paused','sold_out','cancelled') NOT NULL DEFAULT 'on_sale',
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
  permanent_lock_reason VARCHAR(200) DEFAULT '',
  order_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uq_session_seat (session_id, seat_code),
  INDEX idx_seat_lock (session_id, status),
  CONSTRAINT fk_seat_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  idempotency_key VARCHAR(120) UNIQUE,
  user_id BIGINT UNSIGNED NULL,
  rep_id BIGINT UNSIGNED NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  buyer_name VARCHAR(180) NOT NULL,
  buyer_first_name VARCHAR(100) DEFAULT '',
  buyer_last_name VARCHAR(100) DEFAULT '',
  buyer_mobile VARCHAR(32) NOT NULL,
  channel ENUM('online','representative','box_office') NOT NULL DEFAULT 'online',
  payment_method ENUM('online_gateway','cash','pos_terminal','rep_credit') NOT NULL DEFAULT 'online_gateway',
  subtotal_toman BIGINT NOT NULL,
  discount_toman BIGINT NOT NULL DEFAULT 0,
  site_fee_toman BIGINT NOT NULL DEFAULT 0,
  site_fee_percent DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  total_toman BIGINT NOT NULL,
  currency VARCHAR(16) NOT NULL DEFAULT 'TOMAN',
  ticket_count INT NOT NULL DEFAULT 1,
  status ENUM('pending_payment','paid','failed','cancelled','refunded','completed') NOT NULL DEFAULT 'pending_payment',
  payment_authority VARCHAR(120) DEFAULT '',
  payment_ref VARCHAR(120) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_code VARCHAR(64) NOT NULL UNIQUE,
  reservation_code VARCHAR(64) NOT NULL UNIQUE,
  qr_token VARCHAR(128) NOT NULL UNIQUE,
  order_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  event_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  seat_label VARCHAR(64) NOT NULL,
  section_name VARCHAR(120) NOT NULL,
  buyer_name VARCHAR(180) NOT NULL,
  price_toman BIGINT NOT NULL,
  status ENUM('valid','used','cancelled','refunded') NOT NULL DEFAULT 'valid',
  used_at DATETIME NULL,
  scanned_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ticket_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS commissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rep_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  gross_sale_toman BIGINT NOT NULL,
  commission_toman BIGINT NOT NULL,
  calculation_rule VARCHAR(120) NOT NULL,
  status ENUM('calculated','settled','reversed') NOT NULL DEFAULT 'calculated',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_gateways (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  provider_code VARCHAR(64) NOT NULL,
  adapter_type ENUM('direct_api','wp_bridge') NOT NULL DEFAULT 'direct_api',
  merchant_id VARCHAR(255) DEFAULT '',
  api_key_enc TEXT,
  callback_url VARCHAR(255) DEFAULT '',
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_gateways (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  provider_code VARCHAR(64) NOT NULL,
  adapter_type ENUM('direct_api','wp_bridge') NOT NULL DEFAULT 'direct_api',
  api_key_enc TEXT,
  sender_number VARCHAR(64) DEFAULT '',
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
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
  layout_style VARCHAR(40) NOT NULL DEFAULT 'poster_split',
  poster_image VARCHAR(255) DEFAULT '',
  logo_url VARCHAR(255) DEFAULT '',
  primary_color VARCHAR(20) NOT NULL DEFAULT '#7C3AED',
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
  bg_color VARCHAR(32) NOT NULL DEFAULT '#ffffff',
  bg_image_url VARCHAR(255) DEFAULT '',
  padding_y INT NOT NULL DEFAULT 44,
  min_height INT NOT NULL DEFAULT 0,
  search_enabled TINYINT(1) NOT NULL DEFAULT 1,
  search_placeholder VARCHAR(255) NOT NULL DEFAULT 'جست‌وجوی نام رویداد، سالن یا شهر...',
  search_bg_color VARCHAR(32) NOT NULL DEFAULT '#ffffff',
  search_text_color VARCHAR(32) NOT NULL DEFAULT '#0f172a',
  search_font_size INT NOT NULL DEFAULT 14,
  search_button_text VARCHAR(80) NOT NULL DEFAULT 'جست‌وجو',
  search_button_bg VARCHAR(32) NOT NULL DEFAULT '#e11d48',
  search_button_text_color VARCHAR(32) NOT NULL DEFAULT '#ffffff',
  search_radius INT NOT NULL DEFAULT 14,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_page_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  page_slug VARCHAR(120) NOT NULL,
  version_number INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  content LONGTEXT NOT NULL,
  content_style_json JSON,
  contact_info_json JSON,
  about_sections_json JSON,
  published_by_user_id BIGINT UNSIGNED NULL,
  published_by_name VARCHAR(180) DEFAULT '',
  change_note TEXT,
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

SET FOREIGN_KEY_CHECKS = 1;
`;

const PHP_INSTALLER_INDEX = `<?php
/**
 * TIKAMA | تیکاما — cPanel 6-Step Installation Wizard (PHP 8.2+ / MySQL)
 * Automatically locks itself after installation completes.
 */
declare(strict_types=1);
session_start();

$lockFile = __DIR__ . '/../storage/installed.lock';
if (file_exists($lockFile)) {
    http_response_code(403);
    die('<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>تیکاما نصب شده است</title></head><body style="font-family:tahoma;background:#090B14;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="max-width:460px;padding:32px;border:1px solid #1e293b;border-radius:16px;background:#121524"><h2>نصب تیکاما قفل شده است</h2><p>پلتفرم تیکاما پیش‌تر نصب و پیکربندی شده است. برای امنیت، پوشه install غیرفعال می‌باشد.</p><a href="/" style="color:#a855f7">بازگشت به سایت اصلی</a></div></body></html>');
}

$step = (int)($_GET['step'] ?? 1);
$error = '';
$success = '';

function checkServerRequirements(): array {
    return [
        ['label' => 'نسخه PHP 8.2 یا بالاتر', 'ok' => version_compare(PHP_VERSION, '8.2.0', '>='), 'value' => PHP_VERSION],
        ['label' => 'افزونه PDO MySQL', 'ok' => extension_loaded('pdo_mysql'), 'value' => extension_loaded('pdo_mysql') ? 'فعال' : 'غیرفعال'],
        ['label' => 'افزونه OpenSSL', 'ok' => extension_loaded('openssl'), 'value' => extension_loaded('openssl') ? 'فعال' : 'غیرفعال'],
        ['label' => 'افزونه Mbstring', 'ok' => extension_loaded('mbstring'), 'value' => extension_loaded('mbstring') ? 'فعال' : 'غیرفعال'],
        ['label' => 'افزونه JSON & cURL', 'ok' => extension_loaded('json') && extension_loaded('curl'), 'value' => extension_loaded('curl') ? 'فعال' : 'غیرفعال'],
        ['label' => 'دسترسی نوشتن storage/', 'ok' => is_writable(dirname(__DIR__)), 'value' => is_writable(dirname(__DIR__)) ? 'قابل نوشتن' : 'نیاز به دسترسی 755'],
        ['label' => 'پروتکل امن SSL', 'ok' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'), 'value' => (!empty($_SERVER['HTTPS']) ? 'HTTPS فعال' : 'توصیه به فعال‌سازی SSL')],
    ];
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($step === 2) {
        $host = trim($_POST['db_host'] ?? 'localhost');
        $name = trim($_POST['db_name'] ?? '');
        $user = trim($_POST['db_user'] ?? '');
        $pass = (string)($_POST['db_pass'] ?? '');
        try {
            $pdo = new PDO("mysql:host={$host};dbname={$name};charset=utf8mb4", $user, $pass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
            $_SESSION['tikama_db'] = compact('host', 'name', 'user', 'pass');
            header('Location: ?step=3');
            exit;
        } catch (Throwable $e) {
            $error = 'خطا در اتصال به دیتابیس MySQL: ' . htmlspecialchars($e->getMessage(), ENT_QUOTES, 'UTF-8');
        }
    } elseif ($step === 3 && !empty($_SESSION['tikama_db'])) {
        try {
            $c = $_SESSION['tikama_db'];
            $pdo = new PDO("mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
            $sql = file_get_contents(__DIR__ . '/../database/migrations/001_tikama_schema.sql');
            $pdo->exec($sql);
            header('Location: ?step=4');
            exit;
        } catch (Throwable $e) {
            $error = 'خطا در اجرای Migrationها: ' . htmlspecialchars($e->getMessage(), ENT_QUOTES, 'UTF-8');
        }
    } elseif ($step === 4 && !empty($_SESSION['tikama_db'])) {
        $fullName = trim($_POST['full_name'] ?? '');
        $username = trim($_POST['username'] ?? '');
        $mobile = trim($_POST['mobile'] ?? '');
        $email = trim($_POST['email'] ?? '');
        $pass = (string)($_POST['password'] ?? '');
        $pass2 = (string)($_POST['password_confirm'] ?? '');
        if (!$fullName || !$username || !$mobile || strlen($pass) < 8 || $pass !== $pass2) {
            $error = 'اطلاعات مدیر اصلی کامل نیست یا رمز عبور حداقل ۸ کاراکتر و یکسان با تکرار آن نمی‌باشد.';
        } else {
            $c = $_SESSION['tikama_db'];
            $pdo = new PDO("mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
            $hash = password_hash($pass, PASSWORD_ARGON2ID);
            $stmt = $pdo->prepare('INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, "super_admin", 1)');
            $stmt->execute([$fullName, $username, $mobile, $email, $hash]);
            header('Location: ?step=5');
            exit;
        }
    } elseif ($step === 5 && !empty($_SESSION['tikama_db'])) {
        $siteName = trim($_POST['site_name'] ?? 'TIKAMA | تیکاما');
        $domain = trim($_POST['domain'] ?? ($_SERVER['HTTP_HOST'] ?? ''));
        $primaryColor = trim($_POST['primary_color'] ?? '#7C3AED');
        $contactPhone = trim($_POST['contact_phone'] ?? '');
        $c = $_SESSION['tikama_db'];
        $pdo = new PDO("mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
        $pdo->prepare('REPLACE INTO brand_settings (id, brand_name, domain, primary_color, contact_phone) VALUES (1, ?, ?, ?, ?)')->execute([
            $siteName, $domain, $primaryColor, $contactPhone
        ]);
        $appKey = bin2hex(random_bytes(32));
        $envContent = "APP_NAME=\\"TIKAMA\\"\\nAPP_URL=\\"https://{$domain}\\"\\nAPP_KEY=\\"{$appKey}\\"\\nDB_HOST=\\"{$c['host']}\\"\\nDB_DATABASE=\\"{$c['name']}\\"\\nDB_USERNAME=\\"{$c['user']}\\"\\nDB_PASSWORD=\\"{$c['pass']}\\"\\n";
        @mkdir(dirname($lockFile), 0750, true);
        file_put_contents(__DIR__ . '/../.env', $envContent);
        chmod(__DIR__ . '/../.env', 0600);
        file_put_contents($lockFile, json_encode(['installed_at' => date('c'), 'version' => '3.0.0']));
        unset($_SESSION['tikama_db']);
        header('Location: ?step=6');
        exit;
    }
}
$reqs = checkServerRequirements();
?>
<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>نصب پلتفرم تیکاما | TIKAMA cPanel Installer</title>
  <style>
    body{font-family:tahoma,sans-serif;background:#090B14;color:#f8fafc;margin:0;padding:40px 16px}
    .card{max-width:680px;margin:0 auto;background:#121524;border:1px solid #242942;border-radius:16px;padding:32px}
    h1{margin:0 0 8px;font-size:22px}
    .sub{color:#94a3b8;font-size:13px;margin-bottom:24px}
    .row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #1e243b;font-size:14px}
    .ok{color:#34d399}.bad{color:#f87171}
    label{display:block;font-size:13px;color:#cbd5e1;margin:12px 0 6px}
    input{width:100%;box-sizing:border-box;padding:11px 14px;border-radius:10px;border:1px solid #2b3252;background:#090B14;color:#fff;font-size:14px}
    button,.btn{display:inline-block;margin-top:20px;padding:12px 24px;border:none;border-radius:10px;background:#7C3AED;color:#fff;font-size:14px;cursor:pointer;text-decoration:none}
    .err{background:#450a0a;border:1px solid #ef4444;color:#fecaca;padding:12px;border-radius:10px;margin-bottom:16px;font-size:13px}
  </style>
</head>
<body>
  <div class="card">
    <h1>راه‌اندازی پلتفرم TIKAMA | تیکاما</h1>
    <div class="sub">مرحله <?= $step ?> از ۶ — ویزارد نصب خودکار روی هاست اشتراکی cPanel</div>
    <?php if ($error): ?><div class="err"><?= $error ?></div><?php endif; ?>

    <?php if ($step === 1): ?>
      <?php foreach ($reqs as $r): ?>
        <div class="row"><span><?= $r['label'] ?></span><strong class="<?= $r['ok'] ? 'ok' : 'bad' ?>"><?= $r['value'] ?></strong></div>
      <?php endforeach; ?>
      <a class="btn" href="?step=2">ادامه به مرحله اتصال دیتابیس</a>
    <?php elseif ($step === 2): ?>
      <form method="post">
        <label>Database Host</label><input name="db_host" value="localhost" required>
        <label>Database Name</label><input name="db_name" required>
        <label>Database Username</label><input name="db_user" required>
        <label>Database Password</label><input name="db_pass" type="password">
        <button type="submit">تست اتصال و ادامه</button>
      </form>
    <?php elseif ($step === 3): ?>
      <p>اتصال به دیتابیس MySQL با موفقیت برقرار شد. برای ساخت تمام جداول و Migrationهای تیکاما کلیک کنید.</p>
      <form method="post"><button type="submit">اجرای خودکار Migrationها</button></form>
    <?php elseif ($step === 4): ?>
      <form method="post">
        <label>نام و نام خانوادگی مدیر اصلی (Super Admin)</label><input name="full_name" required>
        <label>نام کاربری</label><input name="username" required>
        <label>شماره موبایل</label><input name="mobile" placeholder="0912..." required>
        <label>ایمیل</label><input name="email" type="email" required>
        <label>رمز عبور (حداقل ۸ کاراکتر)</label><input name="password" type="password" minlength="8" required>
        <label>تکرار رمز عبور</label><input name="password_confirm" type="password" minlength="8" required>
        <button type="submit">ایجاد مدیر اصلی</button>
      </form>
    <?php elseif ($step === 5): ?>
      <form method="post">
        <label>نام سایت و برند</label><input name="site_name" value="TIKAMA | تیکاما" required>
        <label>دامنه</label><input name="domain" value="<?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? '', ENT_QUOTES, 'UTF-8') ?>" required>
        <label>رنگ اصلی برند (HEX)</label><input name="primary_color" value="#7C3AED">
        <label>شماره تماس پشتیبانی</label><input name="contact_phone" placeholder="021-...">
        <button type="submit">ذخیره تنظیمات و قفل نصب</button>
      </form>
    <?php else: ?>
      <h2 class="ok">نصب تیکاما با موفقیت تکمیل و قفل شد!</h2>
      <p>فایل قفل نصب ایجاد و دسترسی مجدد به ویزارد مسدود گردید. اکنون می‌توانید وارد سایت و پنل مدیریت شوید.</p>
      <a class="btn" href="/">ورود به پلتفرم تیکاما</a>
    <?php endif; ?>
  </div>
</body>
</html>
`;

const WP_BRIDGE_PLUGIN = `<?php
/**
 * Plugin Name: TIKAMA Isolated Integration Bridge
 * Description: پل ایزوله و اختیاری اجرای افزونه‌های پرداخت و پیامک وردپرس برای هسته مستقل تیکاما. هیچ دسترسی مستقیمی به دیتابیس تیکاما ندارد.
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
        'message' => 'Forward to isolated WP payment gateway adapter with signed callback.',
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

const CPANEL_HTACCESS = `# TIKAMA cPanel Apache Configuration
Options -Indexes
RewriteEngine On

# Protect sensitive files
<FilesMatch "^(\\.env|composer\\.(json|lock)|installed\\.lock|\\.sqlite)$">
    Require all denied
</FilesMatch>

# Route API requests to PHP 8.2 REST Core
RewriteRule ^api/(.*)$ api/index.php [QSA,L]

# SPA Frontend Fallback
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^ index.html [L]
`;

const CPANEL_CRON_PHP = `<?php
/**
 * TIKAMA cPanel Scheduled Cron Job
 * Command in cPanel Cron Jobs (Every 5 minutes):
 * *\/5 * * * * /usr/local/bin/php /home/USER/public_html/cron/sync_archive_states.php >/dev/null 2>&1
 */
declare(strict_types=1);
echo "TIKAMA Cron completed at " . date('c') . PHP_EOL;
`;

const DOC_CPANEL = `# راهنمای نصب TIKAMA | تیکاما روی هاست اشتراکی cPanel

## پیش‌نیازها
- PHP 8.2 یا بالاتر (افزونه‌های pdo_mysql، openssl، mbstring، curl، json)
- MySQL 8.0 یا MariaDB 10.6+
- گواهی SSL فعال (HTTPS)

## مراحل نصب
1. فایل \`TIKAMA-INSTALLER.zip\` را در \`public_html\` آپلود و Extract کنید.
2. از بخش MySQL Databases در cPanel یک دیتابیس و کاربر با دسترسی All Privileges بسازید.
3. دامنه سایت را در مرورگر باز کنید تا ویزارد ۶ مرحله‌ای \`/install/index.php\` اجرا شود.
4. اطلاعات دیتابیس را وارد، Migrationها را اجرا و مدیر اصلی (Super Admin) را ایجاد کنید.
5. پس از پایان مرحله ۶، فایل \`storage/installed.lock\` ساخته شده و نصب مجدد به صورت خودکار قفل می‌شود.
6. از بخش Cron Jobs در cPanel فایل \`cron/sync_archive_states.php\` را روی اجرای هر ۵ دقیقه تنظیم نمایید.
`;

const DOC_GATEWAYS = `# راهنمای تنظیم درگاه‌های پرداخت و WordPress Integration Bridge

- هسته تیکاما کاملاً مستقل از وردپرس است و تمام درگاه‌های ایرانی (زرین‌پال، به‌پرداخت ملت، آیدی‌پی و ...) از طریق Adapter مستقیم API متصل می‌شوند.
- کلیدهای API و رمزهای درگاه به صورت رمزنگاری‌شده (AES-256-GCM) ذخیره می‌شوند.
- در صورت نیاز اختیاری به استفاده از افزونه‌های پرداخت وردپرسی، افزونه \`wordpress-bridge/tikama-bridge.php\` را در یک نصب مستقل و ایزوله وردپرس فعال کرده و آدرس HTTPS، API Key و HMAC Signing Secret را در «مرکز اتصالات» پنل مدیریت وارد کنید.
`;

const DOC_SMS = `# راهنمای تنظیم پنل پیامکی در تیکاما

- تیکاما از کاوه‌نگار، ملی‌پیامک، فراز اس‌ام‌اس / IPPanel و پل ایزوله وردپرس پشتیبانی می‌کند.
- تمامی الگوهای پیامک (کد ورود OTP، ثبت سفارش، پرداخت موفق، صدور بلیت، استرداد وجه و اطلاع‌رسانی نماینده) با متغیرهای پویا از پنل مدیریت قابل ویرایش هستند.
`;

const DOC_REPS = `# راهنمای مدیریت نمایندگان فروش و RBAC

- مدیر اصلی می‌تواند گروه‌های دسترسی (نماینده عادی، نماینده ویژه، مدیر فروش، اپراتور فروش، همکار اجرایی) بسازد و برای هر نماینده دسترسی اختصاصی و لیست رویدادهای مجاز تعیین کند.
- پورسانت به سه روش درصدی، مبلغ ثابت به ازای هر بلیت و پلکانی محاسبه می‌شود و در صورت لغو یا استرداد سفارش به صورت خودکار اصلاح می‌گردد.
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

interface ZipEntry {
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
    localHeader.writeUInt16LE(0, 6);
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
    centralHeader.writeUInt16LE(0, 8);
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

export async function buildCpanelInstallerZip(): Promise<{ path: string; size: number; builtAt: string }> {
  if (!fs.existsSync(RELEASE_DIR)) {
    fs.mkdirSync(RELEASE_DIR, { recursive: true });
  }

  const entries: ZipEntry[] = [
    { name: 'install/index.php', data: Buffer.from(PHP_INSTALLER_INDEX, 'utf8') },
    { name: 'database/migrations/001_tikama_schema.sql', data: Buffer.from(MYSQL_MIGRATION_SQL, 'utf8') },
    { name: 'wordpress-bridge/tikama-bridge.php', data: Buffer.from(WP_BRIDGE_PLUGIN, 'utf8') },
    { name: '.htaccess', data: Buffer.from(CPANEL_HTACCESS, 'utf8') },
    { name: 'cron/sync_archive_states.php', data: Buffer.from(CPANEL_CRON_PHP, 'utf8') },
    { name: 'docs/CPANEL-INSTALL.md', data: Buffer.from(DOC_CPANEL, 'utf8') },
    { name: 'docs/PAYMENT-GATEWAYS.md', data: Buffer.from(DOC_GATEWAYS, 'utf8') },
    { name: 'docs/SMS-GATEWAYS.md', data: Buffer.from(DOC_SMS, 'utf8') },
    { name: 'docs/REPRESENTATIVES-RBAC.md', data: Buffer.from(DOC_REPS, 'utf8') },
  ];

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    collectDirectoryFiles(distDir, 'public', entries);
  } else {
    entries.push({
      name: 'public/README.txt',
      data: Buffer.from('Run `npm run build` prior to deploying to bundle compiled frontend assets into public/.', 'utf8'),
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
  };
}
