<?php
/**
 * TIKAMA | تیکاما — Core PHP 8.2 Runtime Bootstrap, Security, Crypto, Jalali & DB Helpers
 */
declare(strict_types=1);

const TIKAMA_APP_VERSION = '4.5.2';
const TIKAMA_SCHEMA_VERSION = '2026.12.25-v45-2';

function tikama_root_dir(): string
{
    return dirname(__DIR__);
}

function tikama_storage_dir(): string
{
    $dir = tikama_root_dir() . '/storage';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir;
}

function tikama_uploads_dir(): string
{
    $dir = tikama_root_dir() . '/uploads';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir;
}

function tikama_load_env(string $envPath = ''): array
{
    static $cached = null;
    if ($cached !== null && $envPath === '') {
        return $cached;
    }
    $path = $envPath !== '' ? $envPath : (tikama_root_dir() . '/.env');
    $vars = [];
    if (is_file($path) && is_readable($path)) {
        $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
        foreach ($lines as $line) {
            $trim = trim($line);
            if ($trim === '' || str_starts_with($trim, '#') || !str_contains($trim, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $trim, 2);
            $k = trim($k);
            $v = trim($v);
            if ((str_starts_with($v, '"') && str_ends_with($v, '"')) || (str_starts_with($v, "'") && str_ends_with($v, "'"))) {
                $v = substr($v, 1, -1);
                $v = str_replace(['\\"', '\\\\', '\\$'], ['"', '\\', '$'], $v);
            }
            $vars[$k] = $v;
        }
    }
    if ($envPath === '') {
        $cached = $vars;
    }
    return $vars;
}

function tikama_request_id(): string
{
    static $rid = null;
    if ($rid === null) {
        $rid = bin2hex(random_bytes(8));
    }
    return $rid;
}

function tikama_is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if (strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
        return true;
    }
    return ((int)($_SERVER['SERVER_PORT'] ?? 0) === 443);
}

function tikama_client_ip(): string
{
    $xff = trim((string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
    if ($xff !== '') {
        $parts = explode(',', $xff);
        return trim($parts[0]);
    }
    return trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
}

function tikama_redact_sensitive(mixed $value): mixed
{
    $sensitiveKeys = ['password', 'pass', 'pwd', 'secret', 'token', 'api_key', 'apikey', 'signing_secret', 'authorization', 'cookie', 'code_hash', 'password_hash'];
    if (is_array($value)) {
        $out = [];
        foreach ($value as $k => $v) {
            $kl = strtolower((string)$k);
            $isSensitive = false;
            foreach ($sensitiveKeys as $sk) {
                if (str_contains($kl, $sk)) {
                    $isSensitive = true;
                    break;
                }
            }
            $out[$k] = $isSensitive ? '[REDACTED]' : tikama_redact_sensitive($v);
        }
        return $out;
    }
    if (is_string($value)) {
        $s = preg_replace('/(Bearer\s+)[A-Za-z0-9._\-]+/i', '$1[REDACTED]', $value) ?? $value;
        $s = preg_replace('/(password|pass|secret|token|api_key)\s*[:=]\s*[^\s,;]+/i', '$1=[REDACTED]', $s) ?? $s;
        return mb_substr($s, 0, 2000, 'UTF-8');
    }
    return $value;
}

function tikama_write_error_log(?PDO $pdo, array $entry): void
{
    $source = substr((string)($entry['source'] ?? 'php'), 0, 32);
    $level = substr((string)($entry['level'] ?? 'error'), 0, 24);
    $reqId = substr((string)($entry['request_id'] ?? tikama_request_id()), 0, 64);
    $method = substr((string)($entry['method'] ?? ($_SERVER['REQUEST_METHOD'] ?? 'GET')), 0, 16);
    $path = substr((string)($entry['path'] ?? ($_SERVER['REQUEST_URI'] ?? '/')), 0, 320);
    $status = (int)($entry['status_code'] ?? 500);
    $uid = isset($entry['user_id']) && $entry['user_id'] ? (int)$entry['user_id'] : null;
    $role = substr((string)($entry['user_role'] ?? ''), 0, 32);

    // Automatically recover authenticated user context even in global exception / shutdown handlers
    if ($uid === null && is_array($GLOBALS['TIKAMA_AUTH_USER'] ?? null) && !empty($GLOBALS['TIKAMA_AUTH_USER']['id'])) {
        $uid = (int)$GLOBALS['TIKAMA_AUTH_USER']['id'];
        if ($role === '') {
            $role = substr((string)($GLOBALS['TIKAMA_AUTH_USER']['role'] ?? ''), 0, 32);
        }
    }
    if ($uid === null) {
        try {
            $tokInfo = tikama_extract_token_with_source();
            if (($tokInfo['token'] ?? '') !== '') {
                $claims = tikama_verify_token($tokInfo['token'], tikama_session_secret(tikama_load_env()));
                if ($claims && !empty($claims['uid'])) {
                    $uid = (int)$claims['uid'];
                    if ($role === '' && !empty($claims['role'])) {
                        $role = substr((string)$claims['role'], 0, 32);
                    }
                    if ($role === '' && $pdo instanceof PDO) {
                        $rStmt = $pdo->prepare('SELECT role FROM users WHERE id = ? LIMIT 1');
                        $rStmt->execute([$uid]);
                        $role = substr((string)($rStmt->fetchColumn() ?: ''), 0, 32);
                    }
                }
            }
        } catch (Throwable) {
            // Never fail inside error logger token fallback
        }
    }

    $msg = (string)tikama_redact_sensitive((string)($entry['message'] ?? 'Unknown error'));
    $stack = isset($entry['stack']) && $entry['stack'] !== null ? (string)tikama_redact_sensitive((string)$entry['stack']) : null;
    $ctx = isset($entry['context']) ? json_encode(tikama_redact_sensitive($entry['context']), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
    $ip = substr((string)($entry['ip_address'] ?? tikama_client_ip()), 0, 64);

    $logLine = json_encode([
        'ts' => gmdate('c'),
        'request_id' => $reqId,
        'source' => $source,
        'level' => $level,
        'method' => $method,
        'path' => $path,
        'status_code' => $status,
        'user_id' => $uid,
        'user_role' => $role,
        'message' => $msg,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . PHP_EOL;

    $logFile = tikama_storage_dir() . '/app_errors.log';
    @file_put_contents($logFile, $logLine, FILE_APPEND | LOCK_EX);
    @chmod($logFile, 0600);

    if ($pdo instanceof PDO) {
        try {
            $stmt = $pdo->prepare(
                'INSERT INTO error_logs (source, level, request_id, method, path, status_code, user_id, user_role, message, stack, context_json, ip_address)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([$source, $level, $reqId, $method, $path, $status, $uid, $role, $msg, $stack, $ctx, $ip]);
        } catch (Throwable) {
            // Never fail inside error logger
        }
    }
}

function tikama_json_response(int $status, array $payload): never
{
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('X-Request-Id: ' . tikama_request_id());
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function tikama_json_body(): array
{
    static $parsed = null;
    if ($parsed !== null) {
        return $parsed;
    }
    $raw = file_get_contents('php://input');
    if (is_string($raw) && trim($raw) !== '') {
        $ct = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
        if (str_contains($ct, 'application/x-www-form-urlencoded')) {
            parse_str($raw, $form);
            $parsed = is_array($form) ? $form : [];
            return $parsed;
        }
        $dec = json_decode($raw, true);
        if (is_array($dec)) {
            $parsed = $dec;
            return $parsed;
        }
    }
    $parsed = !empty($_POST) ? $_POST : [];
    return $parsed;
}

function tikama_pdo(?array $env = null): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $cfg = $env ?? tikama_load_env();
    $host = $cfg['DB_HOST'] ?? 'localhost';
    $port = $cfg['DB_PORT'] ?? '3306';
    $db = $cfg['DB_DATABASE'] ?? '';
    $user = $cfg['DB_USERNAME'] ?? '';
    $pass = $cfg['DB_PASSWORD'] ?? '';
    if ($db === '' || $user === '') {
        throw new RuntimeException('پیکربندی دیتابیس در فایل .env کامل نیست.');
    }
    $dsn = "mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 8,
    ]);
    return $pdo;
}

function tikama_ensure_mysql_schema(PDO $pdo, array $env): void
{
    static $doneInRequest = false;
    if ($doneInRequest) {
        return;
    }
    $doneInRequest = true;

    $dbName = '';
    try {
        $dbName = trim((string)($pdo->query('SELECT DATABASE()')->fetchColumn() ?: ''));
    } catch (Throwable) {
    }
    if ($dbName === '') {
        $dbName = trim((string)($env['DB_DATABASE'] ?? ''));
    }
    if ($dbName === '') {
        return;
    }

    try {
        $verStmt = $pdo->prepare("SELECT config_value FROM system_config WHERE config_key = 'schema_version' LIMIT 1");
        $verStmt->execute();
        $cur = (string)$verStmt->fetchColumn();
        if ($cur === TIKAMA_SCHEMA_VERSION) {
            $sentinels = [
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
                'loyalty_tiers.min_points',
                'review_replies.depth',
                'review_reports.status',
                'event_gallery_images.image_url',
                'push_subscriptions.endpoint',
                'user_notifications.title',
            ];
            $ph = implode(',', array_fill(0, count($sentinels), '?'));
            $sentinelStmt = $pdo->prepare(
                "SELECT COUNT(DISTINCT CONCAT(TABLE_NAME, '.', COLUMN_NAME))
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ?
                   AND CONCAT(TABLE_NAME, '.', COLUMN_NAME) IN ({$ph})"
            );
            $sentinelStmt->execute(array_merge([$dbName], $sentinels));
            if ((int)$sentinelStmt->fetchColumn() === count($sentinels)) {
                return;
            }
        }
    } catch (Throwable) {
        // Table may not exist yet or partial install
    }

    try {
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
    } catch (Throwable) {
    }

    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS error_logs (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  source VARCHAR(32) NOT NULL DEFAULT 'php',\n  level VARCHAR(24) NOT NULL DEFAULT 'error',\n  request_id VARCHAR(64) DEFAULT '',\n  method VARCHAR(16) DEFAULT '',\n  path VARCHAR(320) DEFAULT '',\n  status_code INT NOT NULL DEFAULT 500,\n  user_id BIGINT UNSIGNED NULL,\n  user_role VARCHAR(32) DEFAULT '',\n  message TEXT NOT NULL,\n  stack LONGTEXT,\n  context_json LONGTEXT,\n  ip_address VARCHAR(64) DEFAULT '',\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  INDEX idx_error_logs_created (created_at),\n  INDEX idx_error_logs_source_level (source, level)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table error_logs failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS user_favorites (\n  user_id BIGINT UNSIGNED NOT NULL,\n  event_id BIGINT UNSIGNED NOT NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (user_id, event_id),\n  CONSTRAINT fk_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n  CONSTRAINT fk_fav_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table user_favorites failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS system_backups (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  version VARCHAR(40) NOT NULL,\n  filename VARCHAR(255) NOT NULL,\n  size_bytes BIGINT NOT NULL DEFAULT 0,\n  note TEXT,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table system_backups failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS site_terms_versions (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  version_number INT NOT NULL,\n  title VARCHAR(255) NOT NULL,\n  content LONGTEXT NOT NULL,\n  is_active TINYINT(1) NOT NULL DEFAULT 1,\n  created_by_user_id BIGINT UNSIGNED NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table site_terms_versions failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS cms_pages (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  slug VARCHAR(120) NOT NULL UNIQUE,\n  title VARCHAR(255) NOT NULL,\n  page_type VARCHAR(40) NOT NULL DEFAULT 'page',\n  content LONGTEXT NOT NULL,\n  draft_title VARCHAR(255) DEFAULT '',\n  draft_content LONGTEXT,\n  content_style_json JSON,\n  contact_info_json JSON,\n  about_sections_json JSON,\n  seo_title VARCHAR(255) DEFAULT '',\n  seo_description TEXT,\n  is_published TINYINT(1) NOT NULL DEFAULT 1,\n  current_version INT NOT NULL DEFAULT 1,\n  published_at DATETIME NULL,\n  published_by_user_id BIGINT UNSIGNED NULL,\n  published_by_name VARCHAR(180) DEFAULT '',\n  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table cms_pages failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS cms_page_versions (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  page_id BIGINT UNSIGNED NULL,\n  page_slug VARCHAR(120) NOT NULL,\n  version_number INT NOT NULL,\n  title VARCHAR(255) NOT NULL,\n  content LONGTEXT NOT NULL,\n  meta_json JSON,\n  status VARCHAR(32) NOT NULL DEFAULT 'published',\n  change_note TEXT,\n  created_by_user_id BIGINT UNSIGNED NULL,\n  created_by_name VARCHAR(180) DEFAULT '',\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  published_at DATETIME NULL,\n  INDEX idx_cms_ver_slug (page_slug, version_number)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table cms_page_versions failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS faq_items (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  question TEXT NOT NULL,\n  answer_html LONGTEXT NOT NULL,\n  sort_order INT NOT NULL DEFAULT 0,\n  is_active TINYINT(1) NOT NULL DEFAULT 1,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table faq_items failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS support_tickets (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  ticket_code VARCHAR(40) NOT NULL UNIQUE,\n  user_id BIGINT UNSIGNED NOT NULL,\n  sender_role ENUM('customer','sales_rep') NOT NULL DEFAULT 'customer',\n  rep_id BIGINT UNSIGNED NULL,\n  category VARCHAR(64) NOT NULL DEFAULT 'general',\n  topic VARCHAR(120) DEFAULT '',\n  subject VARCHAR(255) NOT NULL,\n  message LONGTEXT NOT NULL,\n  status ENUM('new','in_progress','waiting_user','answered','closed') NOT NULL DEFAULT 'new',\n  assigned_admin_id BIGINT UNSIGNED NULL,\n  admin_reply LONGTEXT,\n  unread_by_admin TINYINT(1) NOT NULL DEFAULT 1,\n  unread_by_user TINYINT(1) NOT NULL DEFAULT 0,\n  last_message_at DATETIME NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  closed_at DATETIME NULL\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table support_tickets failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS support_messages (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  ticket_id BIGINT UNSIGNED NOT NULL,\n  sender_user_id BIGINT UNSIGNED NULL,\n  sender_role ENUM('customer','sales_rep','super_admin') NOT NULL,\n  sender_name VARCHAR(180) NOT NULL DEFAULT '',\n  body LONGTEXT NOT NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT fk_sm_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table support_messages failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS support_attachments (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  ticket_id BIGINT UNSIGNED NOT NULL,\n  message_id BIGINT UNSIGNED NOT NULL,\n  stored_filename VARCHAR(255) NOT NULL,\n  original_name VARCHAR(255) NOT NULL,\n  mime_type VARCHAR(120) NOT NULL,\n  size_bytes BIGINT NOT NULL DEFAULT 0,\n  uploaded_by_user_id BIGINT UNSIGNED NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT fk_sa_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,\n  CONSTRAINT fk_sa_msg FOREIGN KEY (message_id) REFERENCES support_messages(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table support_attachments failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS support_status_history (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  ticket_id BIGINT UNSIGNED NOT NULL,\n  from_status VARCHAR(40) DEFAULT '',\n  to_status VARCHAR(40) NOT NULL,\n  changed_by_user_id BIGINT UNSIGNED NULL,\n  changed_by_name VARCHAR(180) DEFAULT '',\n  note TEXT,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT fk_ssh_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table support_status_history failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS media_library (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  title VARCHAR(255) DEFAULT '',\n  filename VARCHAR(255) NOT NULL DEFAULT '',\n  original_name VARCHAR(255) NOT NULL DEFAULT '',\n  url VARCHAR(255) NOT NULL,\n  mime_type VARCHAR(120) DEFAULT '',\n  size_bytes BIGINT NOT NULL DEFAULT 0,\n  uploaded_by_user_id BIGINT UNSIGNED NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table media_library failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS discount_events (\n  discount_id BIGINT UNSIGNED NOT NULL,\n  event_id BIGINT UNSIGNED NOT NULL,\n  PRIMARY KEY (discount_id, event_id),\n  CONSTRAINT fk_de_disc FOREIGN KEY (discount_id) REFERENCES discounts(id) ON DELETE CASCADE,\n  CONSTRAINT fk_de_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table discount_events failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ticket_number_registry (\n  ticket_number CHAR(8) PRIMARY KEY,\n  order_id BIGINT UNSIGNED NULL,\n  rep_batch_key VARCHAR(64) DEFAULT '',\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table ticket_number_registry failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ticket_checkins (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  ticket_number VARCHAR(16) NOT NULL,\n  order_id BIGINT UNSIGNED NULL,\n  session_id BIGINT UNSIGNED NOT NULL,\n  tickets_count INT NOT NULL DEFAULT 1,\n  operator_user_id BIGINT UNSIGNED NULL,\n  operator_name VARCHAR(180) NOT NULL DEFAULT '',\n  method VARCHAR(32) NOT NULL DEFAULT 'manual',\n  checked_in_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  INDEX idx_checkin_number (ticket_number),\n  CONSTRAINT fk_checkin_session FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table ticket_checkins failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS event_slug_redirects (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  event_id BIGINT UNSIGNED NOT NULL,\n  old_slug VARCHAR(190) NOT NULL UNIQUE,\n  new_slug VARCHAR(190) NOT NULL,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  INDEX idx_esr_old (old_slug),\n  CONSTRAINT fk_esr_ev FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table event_slug_redirects failed: ' . $e->getMessage()]);
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS session_tags (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  session_id BIGINT UNSIGNED NOT NULL,\n  label VARCHAR(64) NOT NULL,\n  color VARCHAR(32) NOT NULL DEFAULT 'violet',\n  sort_order INT NOT NULL DEFAULT 0,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n  INDEX idx_session_tags_sess (session_id, sort_order, id),\n  CONSTRAINT fk_stag_sess FOREIGN KEY (session_id) REFERENCES event_sessions(id) ON DELETE CASCADE\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Ensure table session_tags failed: ' . $e->getMessage()]);
    }

    $columnSpecs = [
        'system_config' => [
            'config_value' => 'TEXT NULL',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'brand_settings' => [
            'brand_name' => 'VARCHAR(180) NOT NULL DEFAULT \'TIKAMA | تیکاما\'',
            'slogan' => 'VARCHAR(255) NOT NULL DEFAULT \'تیکاما؛ بلیت تجربه‌های تازه\'',
            'domain' => 'VARCHAR(255) DEFAULT \'\'',
            'contact_phone' => 'VARCHAR(60) DEFAULT \'\'',
            'contact_email' => 'VARCHAR(160) DEFAULT \'\'',
            'contact_address' => 'TEXT NULL',
            'primary_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#3B6BFF\'',
            'secondary_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#2754E6\'',
            'accent_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#E6A23C\'',
            'bg_dark' => 'VARCHAR(20) NOT NULL DEFAULT \'#090B10\'',
            'surface_dark' => 'VARCHAR(20) NOT NULL DEFAULT \'#121620\'',
            'text_dark' => 'VARCHAR(20) NOT NULL DEFAULT \'#F4F6FA\'',
            'button_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#3B6BFF\'',
            'font_family' => 'VARCHAR(80) NOT NULL DEFAULT \'Vazirmatn\'',
            'custom_font_url' => 'VARCHAR(255) DEFAULT \'\'',
            'default_theme' => 'ENUM(\'dark\',\'light\') NOT NULL DEFAULT \'dark\'',
            'logo_main' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_header' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_dark' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_light' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_admin' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_rep' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_ticket' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_pdf' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_footer' => 'VARCHAR(255) DEFAULT \'\'',
            'favicon' => 'VARCHAR(255) DEFAULT \'\'',
            'browser_icon' => 'VARCHAR(255) DEFAULT \'\'',
            'pwa_icon' => 'VARCHAR(255) DEFAULT \'\'',
            'android_icon' => 'VARCHAR(255) DEFAULT \'\'',
            'ios_icon' => 'VARCHAR(255) DEFAULT \'\'',
            'shortcut_icon' => 'VARCHAR(255) DEFAULT \'\'',
            'header_logo_height' => 'INT NOT NULL DEFAULT 36',
            'asset_version' => 'INT NOT NULL DEFAULT 1',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'users' => [
            'full_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'first_name' => 'VARCHAR(100) DEFAULT \'\'',
            'last_name' => 'VARCHAR(100) DEFAULT \'\'',
            'username' => 'VARCHAR(120)',
            'mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'email' => 'VARCHAR(180)',
            'password_hash' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'role' => 'ENUM(\'super_admin\',\'sales_rep\',\'scanner\',\'customer\') NOT NULL DEFAULT \'customer\'',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'token_version' => 'INT NOT NULL DEFAULT 1',
            'last_login_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'permission_groups' => [
            'name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'slug' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'description' => 'TEXT NULL',
            'permissions_json' => 'JSON NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'sales_representatives' => [
            'user_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'rep_code' => 'VARCHAR(40) NOT NULL DEFAULT \'\'',
            'permission_group_id' => 'INT UNSIGNED NULL',
            'custom_permissions_json' => 'JSON NULL',
            'allowed_event_ids_json' => 'JSON NULL',
            'commission_type' => 'ENUM(\'percent\',\'fixed_per_ticket\',\'tiered\') NOT NULL DEFAULT \'percent\'',
            'commission_rate' => 'DECIMAL(5,2) NOT NULL DEFAULT 8.00',
            'fixed_amount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'tiered_rules_json' => 'LONGTEXT NULL',
            'settlement_iban' => 'VARCHAR(64) DEFAULT \'\'',
            'settlement_bank' => 'VARCHAR(100) DEFAULT \'\'',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'notes' => 'TEXT NULL',
            'original_username' => 'VARCHAR(120) DEFAULT \'\'',
            'deleted_at' => 'DATETIME NULL',
            'deleted_by_user_id' => 'BIGINT UNSIGNED NULL',
            'started_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'categories' => [
            'name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'slug' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'icon' => 'VARCHAR(64) DEFAULT \'Ticket\'',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
        ],
        'hall_maps' => [
            'name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'venue_name' => 'VARCHAR(200) NOT NULL DEFAULT \'\'',
            'complex_name' => 'VARCHAR(200) DEFAULT \'\'',
            'province' => 'VARCHAR(100) DEFAULT \'\'',
            'city' => 'VARCHAR(100) NOT NULL DEFAULT \'تهران\'',
            'district' => 'VARCHAR(100) DEFAULT \'\'',
            'address' => 'TEXT NULL',
            'postal_code' => 'VARCHAR(32) DEFAULT \'\'',
            'phone' => 'VARCHAR(60) DEFAULT \'\'',
            'venue_description' => 'TEXT NULL',
            'neshan_code' => 'VARCHAR(80) DEFAULT \'\'',
            'neshan_url' => 'VARCHAR(255) DEFAULT \'\'',
            'geo_lat' => 'DOUBLE NULL',
            'geo_lng' => 'DOUBLE NULL',
            'stage_label' => 'VARCHAR(120) NOT NULL DEFAULT \'صحنه اجرا / استیج\'',
            'stage_position' => 'VARCHAR(24) NOT NULL DEFAULT \'top\'',
            'stage_shape' => 'VARCHAR(24) NOT NULL DEFAULT \'rectangle\'',
            'stage_x' => 'DOUBLE NULL',
            'stage_y' => 'DOUBLE NULL',
            'stage_width' => 'DOUBLE NULL',
            'stage_height' => 'DOUBLE NULL',
            'canvas_width' => 'INT NOT NULL DEFAULT 880',
            'canvas_height' => 'INT NOT NULL DEFAULT 540',
            'sections_json' => 'LONGTEXT NULL',
            'rows_json' => 'LONGTEXT NULL',
            'seats_json' => 'LONGTEXT NULL',
            'aisles_json' => 'LONGTEXT NULL',
            'disabled_seats_json' => 'LONGTEXT NULL',
            'custom_seats_json' => 'LONGTEXT NULL',
            'total_seats' => 'INT NOT NULL DEFAULT 0',
            'version' => 'INT NOT NULL DEFAULT 1',
            'parent_map_id' => 'BIGINT UNSIGNED NULL',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'events' => [
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'slug' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'category_id' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'organizer' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'director' => 'VARCHAR(180) DEFAULT \'\'',
            'artists' => 'TEXT NULL',
            'cover_image' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'poster_image' => 'VARCHAR(255) DEFAULT \'\'',
            'gallery_json' => 'LONGTEXT NULL',
            'promo_video_url' => 'VARCHAR(255) DEFAULT \'\'',
            'summary' => 'TEXT NULL',
            'description' => 'LONGTEXT NULL',
            'summary_html' => 'LONGTEXT NULL',
            'description_html' => 'LONGTEXT NULL',
            'summary_style_json' => 'TEXT NULL',
            'description_style_json' => 'TEXT NULL',
            'pre_show_notice_html' => 'LONGTEXT NULL',
            'pre_show_notice_style_json' => 'TEXT NULL',
            'hall_map_id' => 'BIGINT UNSIGNED NULL',
            'hall_map_snapshot_json' => 'LONGTEXT NULL',
            'pricing_locked' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'ticket_template_id' => 'BIGINT UNSIGNED NULL',
            'venue_name' => 'VARCHAR(200) NOT NULL DEFAULT \'\'',
            'complex_name' => 'VARCHAR(200) DEFAULT \'\'',
            'province' => 'VARCHAR(100) DEFAULT \'\'',
            'city' => 'VARCHAR(100) NOT NULL DEFAULT \'\'',
            'district' => 'VARCHAR(100) DEFAULT \'\'',
            'address' => 'TEXT NULL',
            'postal_code' => 'VARCHAR(32) DEFAULT \'\'',
            'venue_phone' => 'VARCHAR(60) DEFAULT \'\'',
            'venue_description' => 'TEXT NULL',
            'neshan_code' => 'VARCHAR(80) DEFAULT \'\'',
            'neshan_url' => 'VARCHAR(255) DEFAULT \'\'',
            'geo_lat' => 'DOUBLE NULL',
            'geo_lng' => 'DOUBLE NULL',
            'venue_snapshot_json' => 'LONGTEXT NULL',
            'venue_source' => 'VARCHAR(40) DEFAULT \'saved\'',
            'start_date' => 'DATE NULL',
            'end_date' => 'DATE NULL',
            'jalali_date_label' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'duration_minutes' => 'INT NOT NULL DEFAULT 120',
            'age_limit' => 'VARCHAR(80) DEFAULT \'همه سنین\'',
            'rules' => 'TEXT NULL',
            'contact_info' => 'VARCHAR(180) DEFAULT \'\'',
            'total_capacity' => 'INT NOT NULL DEFAULT 100',
            'base_price_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'commission_override_percent' => 'DECIMAL(5,2) NULL',
            'has_seat_map' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'sale_status' => 'ENUM(\'draft\',\'on_sale\',\'paused\',\'sold_out\',\'ended\') NOT NULL DEFAULT \'on_sale\'',
            'is_featured' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_bestseller' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_recommended' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_special_offer' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'exclude_from_bestsellers' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'seo_title' => 'VARCHAR(255) DEFAULT \'\'',
            'seo_description' => 'TEXT NULL',
            'is_archived' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'archive_override' => 'ENUM(\'auto\',\'archived\',\'active\') NOT NULL DEFAULT \'auto\'',
            'archived_at' => 'VARCHAR(64) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'event_drafts' => [
            'author_user_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'current_step' => 'INT NOT NULL DEFAULT 1',
            'payload_json' => 'LONGTEXT NULL',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'event_sessions' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'title' => 'VARCHAR(200) NOT NULL DEFAULT \'\'',
            'session_date' => 'DATE NULL',
            'jalali_date' => 'VARCHAR(20) NOT NULL DEFAULT \'\'',
            'start_time' => 'VARCHAR(10) NOT NULL DEFAULT \'\'',
            'end_time' => 'VARCHAR(10) DEFAULT \'\'',
            'capacity' => 'INT NOT NULL DEFAULT 60',
            'sold_count' => 'INT NOT NULL DEFAULT 0',
            'guest_count' => 'INT NOT NULL DEFAULT 0',
            'price_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'sale_type' => 'VARCHAR(24) NOT NULL DEFAULT \'seated\'',
            'hall_map_id' => 'BIGINT UNSIGNED NULL',
            'hall_map_snapshot_json' => 'LONGTEXT NULL',
            'site_commission_percent' => 'DECIMAL(5,2) NOT NULL DEFAULT 5.00',
            'sale_starts_at' => 'DATETIME NULL',
            'sale_ends_at' => 'DATETIME NULL',
            'badge_text' => 'VARCHAR(64) DEFAULT \'\'',
            'badge_color' => 'VARCHAR(32) DEFAULT \'violet\'',
            'badge_active' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'allow_late_rep_sale' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'pricing_locked' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'access_status' => 'ENUM(\'draft\',\'reps_only\',\'public\') NOT NULL DEFAULT \'public\'',
            'rep_access_enabled' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'online_sale_status' => 'ENUM(\'disabled\',\'scheduled\',\'active\',\'paused\',\'sold_out\') NOT NULL DEFAULT \'active\'',
            'timer_enabled' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'discount_enabled' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'discount_percent' => 'DECIMAL(5,2) NOT NULL DEFAULT 0.00',
            'status' => 'ENUM(\'on_sale\',\'paused\',\'sold_out\',\'cancelled\',\'scheduled\',\'closed\') NOT NULL DEFAULT \'on_sale\'',
        ],
        'session_tags' => [
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'label' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'color' => 'VARCHAR(32) NOT NULL DEFAULT \'violet\'',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'hall_seats' => [
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'section_name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'row_label' => 'VARCHAR(16) NOT NULL DEFAULT \'\'',
            'seat_number' => 'INT NOT NULL DEFAULT 0',
            'seat_code' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'price_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'status' => 'ENUM(\'available\',\'sold\',\'blocked\',\'guest\',\'permanent_locked\') NOT NULL DEFAULT \'available\'',
            'order_id' => 'BIGINT UNSIGNED NULL',
            'pos_x' => 'INT NOT NULL DEFAULT 0',
            'pos_y' => 'INT NOT NULL DEFAULT 0',
            'section_color' => 'VARCHAR(24) DEFAULT \'#7C3AED\'',
            'is_guest_zone' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'guest_ticket_id' => 'BIGINT UNSIGNED NULL',
            'issued_by_rep_id' => 'BIGINT UNSIGNED NULL',
            'row_id' => 'VARCHAR(64) DEFAULT \'\'',
            'section_id' => 'VARCHAR(64) DEFAULT \'\'',
            'seat_size' => 'INT NOT NULL DEFAULT 32',
            'rotation' => 'DOUBLE NOT NULL DEFAULT 0',
            'permanent_lock_reason' => 'VARCHAR(200) DEFAULT \'\'',
            'rep_username_snapshot' => 'VARCHAR(120) DEFAULT \'\'',
        ],
        'discounts' => [
            'code' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'type' => 'ENUM(\'percent\',\'fixed\') NOT NULL DEFAULT \'percent\'',
            'value' => 'BIGINT NOT NULL DEFAULT 0',
            'max_discount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'event_id' => 'BIGINT UNSIGNED NULL',
            'rep_id' => 'BIGINT UNSIGNED NULL',
            'max_uses' => 'INT NOT NULL DEFAULT 100',
            'used_count' => 'INT NOT NULL DEFAULT 0',
            'per_customer_limit' => 'INT NOT NULL DEFAULT 1',
            'applies_to_all_events' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'starts_at' => 'DATETIME NULL',
            'ends_at' => 'DATETIME NULL',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'discount_events' => [
            'discount_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
        ],
        'orders' => [
            'order_number' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'ticket_number' => 'VARCHAR(16) DEFAULT \'\'',
            'idempotency_key' => 'VARCHAR(120)',
            'user_id' => 'BIGINT UNSIGNED NULL',
            'rep_id' => 'BIGINT UNSIGNED NULL',
            'rep_username_snapshot' => 'VARCHAR(120) DEFAULT \'\'',
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'buyer_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'buyer_first_name' => 'VARCHAR(100) DEFAULT \'\'',
            'buyer_last_name' => 'VARCHAR(100) DEFAULT \'\'',
            'buyer_mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'buyer_email' => 'VARCHAR(180) DEFAULT \'\'',
            'channel' => 'ENUM(\'online\',\'representative\',\'box_office\',\'guest\') NOT NULL DEFAULT \'online\'',
            'payment_method' => 'ENUM(\'online_gateway\',\'cash\',\'pos_terminal\',\'rep_credit\',\'complimentary\') NOT NULL DEFAULT \'online_gateway\'',
            'gateway_id' => 'INT UNSIGNED NULL',
            'subtotal_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'discount_code' => 'VARCHAR(80) DEFAULT \'\'',
            'discount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'discount_type' => 'VARCHAR(24) NOT NULL DEFAULT \'none\'',
            'session_discount_percent' => 'DECIMAL(5,2) NOT NULL DEFAULT 0.00',
            'session_discount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'promo_discount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'site_fee_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'site_fee_percent' => 'DECIMAL(5,2) NOT NULL DEFAULT 5.00',
            'total_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'currency' => 'VARCHAR(16) NOT NULL DEFAULT \'TOMAN\'',
            'ticket_count' => 'INT NOT NULL DEFAULT 1',
            'is_guest' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'terms_version_id' => 'BIGINT UNSIGNED NULL',
            'terms_version_number' => 'INT NOT NULL DEFAULT 1',
            'status' => 'ENUM(\'pending_payment\',\'paid\',\'failed\',\'cancelled\',\'refunded\',\'completed\') NOT NULL DEFAULT \'pending_payment\'',
            'payment_authority' => 'VARCHAR(120) DEFAULT \'\'',
            'payment_ref' => 'VARCHAR(120) DEFAULT \'\'',
            'pdf_generated_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'paid_at' => 'DATETIME NULL',
        ],
        'order_items' => [
            'order_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'seat_id' => 'BIGINT UNSIGNED NULL',
            'seat_label' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'section_name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'unit_price_toman' => 'BIGINT NOT NULL DEFAULT 0',
        ],
        'order_status_history' => [
            'order_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'from_status' => 'VARCHAR(40) DEFAULT \'\'',
            'to_status' => 'VARCHAR(40) NOT NULL DEFAULT \'\'',
            'note' => 'TEXT NULL',
            'actor_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'tickets' => [
            'ticket_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'ticket_number' => 'VARCHAR(16) DEFAULT \'\'',
            'reservation_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'rep_batch_key' => 'VARCHAR(64) DEFAULT \'\'',
            'qr_token' => 'VARCHAR(128) NOT NULL DEFAULT \'\'',
            'order_id' => 'BIGINT UNSIGNED NULL',
            'user_id' => 'BIGINT UNSIGNED NULL',
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'seat_label' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'section_name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'row_label' => 'VARCHAR(16) DEFAULT \'\'',
            'seat_number' => 'VARCHAR(16) DEFAULT \'\'',
            'sale_type' => 'VARCHAR(24) DEFAULT \'seated\'',
            'buyer_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'buyer_mobile' => 'VARCHAR(32) DEFAULT \'\'',
            'price_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'is_guest' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'issued_by_rep_id' => 'BIGINT UNSIGNED NULL',
            'rep_username_snapshot' => 'VARCHAR(120) DEFAULT \'\'',
            'template_version' => 'INT NOT NULL DEFAULT 1',
            'template_snapshot_json' => 'LONGTEXT NULL',
            'status' => 'ENUM(\'valid\',\'used\',\'cancelled\',\'refunded\') NOT NULL DEFAULT \'valid\'',
            'used_at' => 'DATETIME NULL',
            'scanned_by_user_id' => 'BIGINT UNSIGNED NULL',
            'deleted_at' => 'DATETIME NULL',
            'deleted_by_user_id' => 'BIGINT UNSIGNED NULL',
            'deleted_by_rep_id' => 'BIGINT UNSIGNED NULL',
            'delete_reason' => 'TEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'ticket_number_registry' => [
            'order_id' => 'BIGINT UNSIGNED NULL',
            'rep_batch_key' => 'VARCHAR(64) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'ticket_checkins' => [
            'ticket_number' => 'VARCHAR(16) NOT NULL DEFAULT \'\'',
            'order_id' => 'BIGINT UNSIGNED NULL',
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'tickets_count' => 'INT NOT NULL DEFAULT 1',
            'operator_user_id' => 'BIGINT UNSIGNED NULL',
            'operator_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'method' => 'VARCHAR(32) NOT NULL DEFAULT \'manual\'',
            'checked_in_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'ticket_deletion_logs' => [
            'ticket_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'ticket_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'rep_id' => 'BIGINT UNSIGNED NULL',
            'rep_username_snapshot' => 'VARCHAR(120) DEFAULT \'\'',
            'deleted_by_user_id' => 'BIGINT UNSIGNED NULL',
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'row_label' => 'VARCHAR(16) DEFAULT \'\'',
            'seat_number' => 'VARCHAR(16) DEFAULT \'\'',
            'seat_label' => 'VARCHAR(64) DEFAULT \'\'',
            'buyer_name' => 'VARCHAR(180) DEFAULT \'\'',
            'reason' => 'TEXT NULL',
            'deleted_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'seat_status_history' => [
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'seat_id' => 'BIGINT UNSIGNED NULL',
            'seat_code' => 'VARCHAR(32) DEFAULT \'\'',
            'from_status' => 'VARCHAR(32) DEFAULT \'\'',
            'to_status' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'actor_user_id' => 'BIGINT UNSIGNED NULL',
            'note' => 'TEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'capacity_change_history' => [
            'session_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'delta' => 'INT NOT NULL DEFAULT 0',
            'reason' => 'TEXT NULL',
            'actor_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'payment_gateways' => [
            'name' => 'VARCHAR(140) NOT NULL DEFAULT \'\'',
            'provider_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'adapter_type' => 'ENUM(\'direct_api\',\'wp_bridge\') NOT NULL DEFAULT \'direct_api\'',
            'mode' => 'ENUM(\'live\',\'sandbox\') NOT NULL DEFAULT \'live\'',
            'currency_mode' => 'ENUM(\'IRT\',\'IRR\') NOT NULL DEFAULT \'IRT\'',
            'merchant_id' => 'VARCHAR(255) DEFAULT \'\'',
            'api_key_enc' => 'TEXT NULL',
            'terminal_id' => 'VARCHAR(255) DEFAULT \'\'',
            'username' => 'VARCHAR(140) DEFAULT \'\'',
            'password_enc' => 'TEXT NULL',
            'callback_url' => 'VARCHAR(255) DEFAULT \'\'',
            'endpoint_url' => 'VARCHAR(255) DEFAULT \'\'',
            'config_json' => 'JSON NULL',
            'capabilities_json' => 'JSON NULL',
            'is_verified_adapter' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'sort_order' => 'INT NOT NULL DEFAULT 10',
            'last_status' => 'VARCHAR(64) DEFAULT \'\'',
            'last_checked_at' => 'DATETIME NULL',
            'is_default' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'payment_transactions' => [
            'order_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'gateway_id' => 'INT UNSIGNED NULL',
            'provider_code' => 'VARCHAR(64) DEFAULT \'\'',
            'amount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'paid_amount_rial' => 'BIGINT NULL',
            'fee_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'authority' => 'VARCHAR(160) DEFAULT \'\'',
            'res_num' => 'VARCHAR(120) DEFAULT \'\'',
            'callback_token' => 'VARCHAR(120) DEFAULT \'\'',
            'idempotency_key' => 'VARCHAR(160) DEFAULT \'\'',
            'ref_id' => 'VARCHAR(160) DEFAULT \'\'',
            'rrn' => 'VARCHAR(160) DEFAULT \'\'',
            'trace_no' => 'VARCHAR(80) DEFAULT \'\'',
            'masked_pan' => 'VARCHAR(64) DEFAULT \'\'',
            'hashed_pan' => 'VARCHAR(160) DEFAULT \'\'',
            'status' => 'ENUM(\'initiated\',\'verifying\',\'verified\',\'failed\',\'cancelled\',\'reversed\',\'refunded\') NOT NULL DEFAULT \'initiated\'',
            'gateway_state' => 'VARCHAR(64) DEFAULT \'pending\'',
            'gateway_receipt_sig' => 'VARCHAR(255) DEFAULT \'\'',
            'raw_callback_json' => 'LONGTEXT NULL',
            'raw_verify_json' => 'LONGTEXT NULL',
            'error_message' => 'TEXT NULL',
            'verified_at' => 'DATETIME NULL',
            'reversed_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'sms_gateways' => [
            'name' => 'VARCHAR(140) NOT NULL DEFAULT \'\'',
            'provider_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'adapter_type' => 'ENUM(\'direct_api\',\'wp_bridge\') NOT NULL DEFAULT \'direct_api\'',
            'api_variant' => 'VARCHAR(40) NOT NULL DEFAULT \'default\'',
            'api_key_enc' => 'TEXT NULL',
            'username' => 'VARCHAR(140) DEFAULT \'\'',
            'password_enc' => 'TEXT NULL',
            'sender_number' => 'VARCHAR(64) DEFAULT \'\'',
            'endpoint_url' => 'VARCHAR(255) DEFAULT \'\'',
            'config_json' => 'JSON NULL',
            'capabilities_json' => 'JSON NULL',
            'last_status' => 'VARCHAR(64) DEFAULT \'\'',
            'last_checked_at' => 'DATETIME NULL',
            'last_credit_amount' => 'DECIMAL(18,2) NULL',
            'last_credit_checked_at' => 'DATETIME NULL',
            'is_default' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'sms_templates' => [
            'event_key' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'title' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'body' => 'TEXT NULL',
            'provider_pattern_code' => 'VARCHAR(120) DEFAULT \'\'',
            'pattern_params_json' => 'JSON NULL',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
        ],
        'sms_provider_patterns' => [
            'provider_code' => 'VARCHAR(64) NOT NULL DEFAULT \'\'',
            'gateway_id' => 'INT UNSIGNED NULL',
            'event_key' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'template_code' => 'VARCHAR(120) DEFAULT \'\'',
            'param_names_json' => 'JSON NULL',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'sms_logs' => [
            'gateway_id' => 'INT UNSIGNED NULL',
            'recipient_mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'event_key' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'message_body' => 'TEXT NULL',
            'sending_type' => 'VARCHAR(24) DEFAULT \'webservice\'',
            'pattern_code' => 'VARCHAR(120) DEFAULT \'\'',
            'client_ref' => 'VARCHAR(120) DEFAULT \'\'',
            'provider_message_id' => 'VARCHAR(120) DEFAULT \'\'',
            'bulk_id' => 'VARCHAR(120) DEFAULT \'\'',
            'delivery_status' => 'VARCHAR(64) DEFAULT \'\'',
            'retry_after_seconds' => 'INT NULL',
            'charge_url' => 'VARCHAR(255) DEFAULT \'\'',
            'status' => 'ENUM(\'queued\',\'sent\',\'failed\') NOT NULL DEFAULT \'queued\'',
            'provider_response' => 'TEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'contacts' => [
            'first_name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'last_name' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'full_name' => 'VARCHAR(200) NOT NULL DEFAULT \'\'',
            'mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'email' => 'VARCHAR(180) DEFAULT \'\'',
            'sms_consent' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'consent_source' => 'VARCHAR(40) NOT NULL DEFAULT \'purchase\'',
            'consent_updated_at' => 'DATETIME NULL',
            'source' => 'VARCHAR(40) NOT NULL DEFAULT \'purchase\'',
            'notes' => 'TEXT NULL',
            'deleted_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'contact_event_links' => [
            'contact_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'event_id' => 'BIGINT UNSIGNED NULL',
            'session_id' => 'BIGINT UNSIGNED NULL',
            'order_id' => 'BIGINT UNSIGNED NULL',
            'ticket_id' => 'BIGINT UNSIGNED NULL',
            'relation_type' => 'ENUM(\'purchase\',\'guest_ticket\',\'rep_sale\',\'manual\') NOT NULL DEFAULT \'purchase\'',
            'event_title_snapshot' => 'VARCHAR(255) DEFAULT \'\'',
            'session_title_snapshot' => 'VARCHAR(255) DEFAULT \'\'',
            'session_jalali_snapshot' => 'VARCHAR(32) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'sms_campaigns' => [
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'event_id' => 'BIGINT UNSIGNED NULL',
            'session_ids_json' => 'JSON NULL',
            'gateway_id' => 'INT UNSIGNED NULL',
            'sending_type' => 'ENUM(\'webservice\',\'pattern\') NOT NULL DEFAULT \'webservice\'',
            'pattern_code' => 'VARCHAR(120) DEFAULT \'\'',
            'pattern_params_json' => 'JSON NULL',
            'message_body' => 'TEXT NULL',
            'sender_number' => 'VARCHAR(64) DEFAULT \'\'',
            'total_recipients' => 'INT NOT NULL DEFAULT 0',
            'queued_count' => 'INT NOT NULL DEFAULT 0',
            'sent_count' => 'INT NOT NULL DEFAULT 0',
            'delivered_count' => 'INT NOT NULL DEFAULT 0',
            'failed_count' => 'INT NOT NULL DEFAULT 0',
            'skipped_count' => 'INT NOT NULL DEFAULT 0',
            'status' => 'ENUM(\'draft\',\'queued\',\'running\',\'paused_rate_limit\',\'paused_credit\',\'completed\',\'failed\',\'cancelled\') NOT NULL DEFAULT \'draft\'',
            'last_error' => 'TEXT NULL',
            'charge_url' => 'VARCHAR(255) DEFAULT \'\'',
            'next_retry_at' => 'DATETIME NULL',
            'created_by_user_id' => 'BIGINT UNSIGNED NULL',
            'confirmed_by_user_id' => 'BIGINT UNSIGNED NULL',
            'confirmed_at' => 'DATETIME NULL',
            'started_at' => 'DATETIME NULL',
            'completed_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'sms_campaign_recipients' => [
            'campaign_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'contact_id' => 'BIGINT UNSIGNED NULL',
            'mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'full_name' => 'VARCHAR(200) DEFAULT \'\'',
            'event_id' => 'BIGINT UNSIGNED NULL',
            'session_id' => 'BIGINT UNSIGNED NULL',
            'sms_log_id' => 'BIGINT UNSIGNED NULL',
            'provider_message_id' => 'VARCHAR(120) DEFAULT \'\'',
            'bulk_id' => 'VARCHAR(120) DEFAULT \'\'',
            'status' => 'ENUM(\'queued\',\'sending\',\'sent\',\'delivered\',\'failed\',\'skipped_no_consent\') NOT NULL DEFAULT \'queued\'',
            'delivery_status' => 'VARCHAR(64) DEFAULT \'\'',
            'error_message' => 'TEXT NULL',
            'attempts' => 'INT NOT NULL DEFAULT 0',
            'sent_at' => 'DATETIME NULL',
            'delivered_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'otp_codes' => [
            'mobile' => 'VARCHAR(32) NOT NULL DEFAULT \'\'',
            'code_hash' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'expires_at' => 'DATETIME NULL',
            'attempts' => 'INT NOT NULL DEFAULT 0',
            'used' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'wp_bridge_config' => [
            'is_enabled' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'bridge_url' => 'VARCHAR(255) DEFAULT \'\'',
            'api_key_enc' => 'TEXT NULL',
            'signing_secret_enc' => 'TEXT NULL',
            'allowed_plugins_json' => 'JSON NULL',
            'last_ping_status' => 'VARCHAR(64) DEFAULT \'disabled\'',
            'last_ping_at' => 'DATETIME NULL',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'plugin_inspector_reports' => [
            'filename' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'size_bytes' => 'BIGINT NOT NULL DEFAULT 0',
            'detected_kind' => 'VARCHAR(64) DEFAULT \'\'',
            'detected_provider' => 'VARCHAR(64) DEFAULT \'\'',
            'findings_json' => 'LONGTEXT NULL',
            'endpoints_json' => 'JSON NULL',
            'hooks_json' => 'JSON NULL',
            'warnings_json' => 'JSON NULL',
            'uploaded_by_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'audit_logs' => [
            'actor_user_id' => 'BIGINT UNSIGNED NULL',
            'actor_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'action' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'entity_type' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'entity_id' => 'VARCHAR(64) DEFAULT \'\'',
            'details_json' => 'JSON NULL',
            'ip_address' => 'VARCHAR(64) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'event_pricing_rules' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'base_price_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'section_prices_json' => 'JSON NULL',
            'row_prices_json' => 'JSON NULL',
            'seat_prices_json' => 'JSON NULL',
            'permanent_locked_seats_json' => 'JSON NULL',
            'permanent_lock_reasons_json' => 'JSON NULL',
            'is_locked' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'event_announcements' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'body' => 'TEXT NULL',
            'text_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#F8FAFC\'',
            'bg_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#1E1B4B\'',
            'font_size' => 'VARCHAR(20) NOT NULL DEFAULT \'14px\'',
            'font_weight' => 'VARCHAR(20) NOT NULL DEFAULT \'600\'',
            'icon' => 'VARCHAR(40) NOT NULL DEFAULT \'megaphone\'',
            'border_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#7C3AED\'',
            'border_width' => 'INT NOT NULL DEFAULT 1',
            'border_radius' => 'INT NOT NULL DEFAULT 14',
            'layout_mode' => 'ENUM(\'full\',\'inline\') NOT NULL DEFAULT \'full\'',
            'style_json' => 'JSON NULL',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'event_content_blocks' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'body' => 'LONGTEXT NULL',
            'text_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#E2E8F0\'',
            'bg_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#121524\'',
            'font_family' => 'VARCHAR(80) NOT NULL DEFAULT \'Vazirmatn\'',
            'font_size' => 'VARCHAR(20) NOT NULL DEFAULT \'14px\'',
            'font_weight' => 'VARCHAR(20) NOT NULL DEFAULT \'400\'',
            'padding_px' => 'INT NOT NULL DEFAULT 20',
            'border_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#272C44\'',
            'border_radius' => 'INT NOT NULL DEFAULT 16',
            'icon' => 'VARCHAR(40) NOT NULL DEFAULT \'file-text\'',
            'image_url' => 'VARCHAR(255) DEFAULT \'\'',
            'style_json' => 'JSON NULL',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'hero_banners' => [
            'event_id' => 'BIGINT UNSIGNED NULL',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'subtitle' => 'TEXT NULL',
            'button_text' => 'VARCHAR(120) DEFAULT \'مشاهده جزئیات\'',
            'target_url' => 'VARCHAR(255) DEFAULT \'\'',
            'desktop_image_url' => 'VARCHAR(255) DEFAULT \'\'',
            'mobile_image_url' => 'VARCHAR(255) DEFAULT \'\'',
            'display_duration_ms' => 'INT NOT NULL DEFAULT 5000',
            'focal_x' => 'INT NOT NULL DEFAULT 50',
            'focal_y' => 'INT NOT NULL DEFAULT 50',
            'mobile_focal_x' => 'INT NOT NULL DEFAULT 50',
            'mobile_focal_y' => 'INT NOT NULL DEFAULT 50',
            'desktop_image' => 'VARCHAR(255) DEFAULT \'\'',
            'mobile_image' => 'VARCHAR(255) DEFAULT \'\'',
            'link_url' => 'VARCHAR(255) DEFAULT \'\'',
            'cta_text' => 'VARCHAR(120) DEFAULT \'\'',
            'duration_ms' => 'INT NOT NULL DEFAULT 6000',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'starts_at' => 'DATETIME NULL',
            'ends_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'event_slug_redirects' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'old_slug' => 'VARCHAR(190) NOT NULL DEFAULT \'\'',
            'new_slug' => 'VARCHAR(190) NOT NULL DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'ticket_templates' => [
            'event_id' => 'BIGINT UNSIGNED NULL',
            'name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'layout_style' => 'VARCHAR(40) NOT NULL DEFAULT \'poster_hero\'',
            'poster_image' => 'VARCHAR(255) DEFAULT \'\'',
            'logo_url' => 'VARCHAR(255) DEFAULT \'\'',
            'bg_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#0F172A\'',
            'card_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#1E293B\'',
            'primary_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#3B6BFF\'',
            'secondary_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#0F172A\'',
            'accent_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#38BDF8\'',
            'text_color' => 'VARCHAR(20) NOT NULL DEFAULT \'#F8FAFC\'',
            'font_family' => 'VARCHAR(80) NOT NULL DEFAULT \'Vazirmatn\'',
            'header_note' => 'TEXT NULL',
            'footer_note' => 'TEXT NULL',
            'show_poster' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'show_logo' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'version' => 'INT NOT NULL DEFAULT 1',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'homepage_intro_settings' => [
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'تیکاما؛ بلیت تجربه‌های تازه\'',
            'description' => 'TEXT NULL',
            'title_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#0f172a\'',
            'text_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#475569\'',
            'title_size' => 'INT NOT NULL DEFAULT 36',
            'text_size' => 'INT NOT NULL DEFAULT 16',
            'font_family' => 'VARCHAR(120) NOT NULL DEFAULT \'Vazirmatn, sans-serif\'',
            'text_align' => 'VARCHAR(20) NOT NULL DEFAULT \'right\'',
            'bg_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#090B10\'',
            'bg_image_url' => 'VARCHAR(255) DEFAULT \'\'',
            'use_adaptive_theme' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'padding_y' => 'INT NOT NULL DEFAULT 44',
            'min_height' => 'INT NOT NULL DEFAULT 0',
            'search_enabled' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'search_placeholder' => 'VARCHAR(255) NOT NULL DEFAULT \'جست‌وجوی نام رویداد، سالن یا شهر...\'',
            'search_bg_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#ffffff\'',
            'search_text_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#0f172a\'',
            'search_font_size' => 'INT NOT NULL DEFAULT 14',
            'search_button_text' => 'VARCHAR(80) NOT NULL DEFAULT \'جست‌وجو\'',
            'search_button_bg' => 'VARCHAR(32) NOT NULL DEFAULT \'#3B6BFF\'',
            'search_button_text_color' => 'VARCHAR(32) NOT NULL DEFAULT \'#ffffff\'',
            'search_radius' => 'INT NOT NULL DEFAULT 14',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'header_menus' => [
            'label' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'target_type' => 'VARCHAR(40) NOT NULL DEFAULT \'view\'',
            'target_value' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
        ],
        'homepage_sections' => [
            'section_key' => 'VARCHAR(80) NOT NULL DEFAULT \'\'',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'subtitle' => 'TEXT NULL',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
        ],
        'cms_pages' => [
            'slug' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'page_type' => 'VARCHAR(40) NOT NULL DEFAULT \'page\'',
            'content' => 'LONGTEXT NULL',
            'draft_title' => 'VARCHAR(255) DEFAULT \'\'',
            'draft_content' => 'LONGTEXT NULL',
            'content_style_json' => 'JSON NULL',
            'contact_info_json' => 'JSON NULL',
            'about_sections_json' => 'JSON NULL',
            'seo_title' => 'VARCHAR(255) DEFAULT \'\'',
            'seo_description' => 'TEXT NULL',
            'is_published' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'current_version' => 'INT NOT NULL DEFAULT 1',
            'published_at' => 'DATETIME NULL',
            'published_by_user_id' => 'BIGINT UNSIGNED NULL',
            'published_by_name' => 'VARCHAR(180) DEFAULT \'\'',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'cms_page_versions' => [
            'page_id' => 'BIGINT UNSIGNED NULL',
            'page_slug' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'version_number' => 'INT NOT NULL DEFAULT 0',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'content' => 'LONGTEXT NULL',
            'meta_json' => 'JSON NULL',
            'status' => 'VARCHAR(32) NOT NULL DEFAULT \'published\'',
            'change_note' => 'TEXT NULL',
            'created_by_user_id' => 'BIGINT UNSIGNED NULL',
            'created_by_name' => 'VARCHAR(180) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'published_at' => 'DATETIME NULL',
        ],
        'faq_items' => [
            'question' => 'TEXT NULL',
            'answer_html' => 'LONGTEXT NULL',
            'sort_order' => 'INT NOT NULL DEFAULT 0',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        ],
        'support_tickets' => [
            'ticket_code' => 'VARCHAR(40) NOT NULL DEFAULT \'\'',
            'user_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'sender_role' => 'ENUM(\'customer\',\'sales_rep\') NOT NULL DEFAULT \'customer\'',
            'rep_id' => 'BIGINT UNSIGNED NULL',
            'category' => 'VARCHAR(64) NOT NULL DEFAULT \'general\'',
            'topic' => 'VARCHAR(120) DEFAULT \'\'',
            'subject' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'message' => 'LONGTEXT NULL',
            'status' => 'ENUM(\'new\',\'in_progress\',\'waiting_user\',\'answered\',\'closed\') NOT NULL DEFAULT \'new\'',
            'assigned_admin_id' => 'BIGINT UNSIGNED NULL',
            'admin_reply' => 'LONGTEXT NULL',
            'unread_by_admin' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'unread_by_user' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'last_message_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
            'updated_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
            'closed_at' => 'DATETIME NULL',
        ],
        'support_messages' => [
            'ticket_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'sender_user_id' => 'BIGINT UNSIGNED NULL',
            'sender_role' => 'ENUM(\'customer\',\'sales_rep\',\'super_admin\') NOT NULL DEFAULT \'customer\'',
            'sender_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'body' => 'LONGTEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'support_attachments' => [
            'ticket_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'message_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'stored_filename' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'original_name' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'mime_type' => 'VARCHAR(120) NOT NULL DEFAULT \'\'',
            'size_bytes' => 'BIGINT NOT NULL DEFAULT 0',
            'uploaded_by_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'support_status_history' => [
            'ticket_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'from_status' => 'VARCHAR(40) DEFAULT \'\'',
            'to_status' => 'VARCHAR(40) NOT NULL DEFAULT \'\'',
            'changed_by_user_id' => 'BIGINT UNSIGNED NULL',
            'changed_by_name' => 'VARCHAR(180) DEFAULT \'\'',
            'note' => 'TEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'media_library' => [
            'title' => 'VARCHAR(255) DEFAULT \'\'',
            'filename' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'original_name' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'url' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'mime_type' => 'VARCHAR(120) DEFAULT \'\'',
            'size_bytes' => 'BIGINT NOT NULL DEFAULT 0',
            'uploaded_by_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'user_favorites' => [
            'user_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'system_backups' => [
            'version' => 'VARCHAR(40) NOT NULL DEFAULT \'\'',
            'filename' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'size_bytes' => 'BIGINT NOT NULL DEFAULT 0',
            'note' => 'TEXT NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'error_logs' => [
            'source' => 'VARCHAR(32) NOT NULL DEFAULT \'php\'',
            'level' => 'VARCHAR(24) NOT NULL DEFAULT \'error\'',
            'request_id' => 'VARCHAR(64) DEFAULT \'\'',
            'method' => 'VARCHAR(16) DEFAULT \'\'',
            'path' => 'VARCHAR(320) DEFAULT \'\'',
            'status_code' => 'INT NOT NULL DEFAULT 500',
            'user_id' => 'BIGINT UNSIGNED NULL',
            'user_role' => 'VARCHAR(32) DEFAULT \'\'',
            'message' => 'TEXT NULL',
            'stack' => 'LONGTEXT NULL',
            'context_json' => 'LONGTEXT NULL',
            'ip_address' => 'VARCHAR(64) DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'event_reviews' => [
            'event_id' => 'BIGINT UNSIGNED NOT NULL DEFAULT 0',
            'user_id' => 'BIGINT UNSIGNED NULL',
            'author_name' => 'VARCHAR(180) NOT NULL DEFAULT \'\'',
            'rating' => 'TINYINT NOT NULL DEFAULT 5',
            'comment' => 'TEXT NULL',
            'status' => 'ENUM(\'pending\',\'approved\',\'rejected\') NOT NULL DEFAULT \'pending\'',
            'rejection_reason' => 'TEXT NULL',
            'is_verified_buyer' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'moderated_by_user_id' => 'BIGINT UNSIGNED NULL',
            'moderated_at' => 'DATETIME NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'site_terms_versions' => [
            'version_number' => 'INT NOT NULL DEFAULT 0',
            'title' => 'VARCHAR(255) NOT NULL DEFAULT \'\'',
            'content' => 'LONGTEXT NULL',
            'is_active' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'created_by_user_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'newsletter_subscribers' => [
            'email' => 'VARCHAR(190) NOT NULL DEFAULT \'\'',
            'created_at' => 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
        ],
        'schema_migrations' => [
            'migration_name' => 'VARCHAR(190) NOT NULL DEFAULT \'\'',
            'checksum' => 'CHAR(64) NOT NULL DEFAULT \'\'',
            'status' => 'ENUM(\'running\',\'applied\',\'failed\') NOT NULL DEFAULT \'running\'',
            'statements_total' => 'INT NOT NULL DEFAULT 0',
            'statements_executed' => 'INT NOT NULL DEFAULT 0',
            'error_message' => 'TEXT NULL',
            'started_at' => 'DATETIME NULL',
            'finished_at' => 'DATETIME NULL',
        ],
    ];

    $indexSpecs = [
        'event_sessions' => [
            'idx_es_event_access' => 'event_id, access_status, session_date',
        ],
        'hall_seats' => [
            'idx_seat_lock' => 'session_id, status',
        ],
        'orders' => [
            'idx_orders_ticket_number' => 'ticket_number',
            'idx_orders_bestsellers' => 'channel, payment_method, status, is_guest, event_id',
        ],
        'tickets' => [
            'idx_ticket_number' => 'ticket_number',
            'idx_ticket_res_code' => 'reservation_code',
        ],
        'ticket_checkins' => [
            'idx_checkin_number' => 'ticket_number',
        ],
        'payment_transactions' => [
            'idx_pt_order' => 'order_id',
            'idx_pt_authority' => 'authority',
            'idx_pt_res_num' => 'res_num',
            'idx_pt_idemp' => 'idempotency_key',
        ],
        'sms_logs' => [
            'idx_sms_logs_msg' => 'provider_message_id',
        ],
        'contacts' => [
            'idx_contacts_mobile_active' => 'mobile, deleted_at',
            'idx_contacts_name' => 'last_name, first_name',
        ],
        'contact_event_links' => [
            'idx_cel_contact' => 'contact_id',
            'idx_cel_event_session' => 'event_id, session_id',
        ],
        'sms_campaigns' => [
            'idx_sms_campaigns_status' => 'status, next_retry_at',
        ],
        'sms_campaign_recipients' => [
            'idx_camp_rec_status' => 'campaign_id, status',
        ],
        'otp_codes' => [
            'idx_otp_mobile' => 'mobile',
        ],
        'cms_page_versions' => [
            'idx_cms_ver_slug' => 'page_slug, version_number',
        ],
        'error_logs' => [
            'idx_error_logs_created' => 'created_at',
            'idx_error_logs_source_level' => 'source, level',
        ],
        'event_slug_redirects' => [
            'idx_esr_old' => 'old_slug',
        ],
        'hero_banners' => [
            'idx_hero_banners_event' => 'event_id',
        ],
        'session_tags' => [
            'idx_session_tags_sess' => 'session_id, sort_order, id',
        ],
    ];

    $existingTables = [];
    $existingCols = [];
    try {
        $tblRows = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tblRows as $tName) {
            $existingTables[(string)$tName] = true;
        }
        $colStmt = $pdo->prepare('SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ?');
        $colStmt->execute([$dbName]);
        while ($row = $colStmt->fetch(PDO::FETCH_ASSOC)) {
            $existingCols[(string)$row['TABLE_NAME']][(string)$row['COLUMN_NAME']] = true;
        }
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'error', 'message' => 'Schema metadata query failed: ' . $e->getMessage()]);
    }

    foreach ($columnSpecs as $table => $cols) {
        if (empty($existingTables[$table])) {
            continue;
        }
        foreach ($cols as $colName => $colDef) {
            if (!empty($existingCols[$table][$colName])) {
                continue;
            }
            try {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$colName}` {$colDef}");
                $existingCols[$table][$colName] = true;
            } catch (Throwable $e) {
                tikama_write_error_log($pdo, [
                    'source' => 'schema_sync',
                    'level' => 'error',
                    'message' => "ADD COLUMN {$table}.{$colName} failed: " . $e->getMessage(),
                ]);
            }
        }
    }

    $existingIdx = [];
    try {
        $idxStmt = $pdo->prepare('SELECT DISTINCT TABLE_NAME, INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?');
        $idxStmt->execute([$dbName]);
        while ($row = $idxStmt->fetch(PDO::FETCH_ASSOC)) {
            $existingIdx[(string)$row['TABLE_NAME']][(string)$row['INDEX_NAME']] = true;
        }
    } catch (Throwable) {
    }

    foreach ($indexSpecs as $table => $idxs) {
        if (empty($existingTables[$table])) {
            continue;
        }
        foreach ($idxs as $idxName => $idxCols) {
            if (!empty($existingIdx[$table][$idxName])) {
                continue;
            }
            try {
                $pdo->exec("ALTER TABLE `{$table}` ADD INDEX `{$idxName}` ({$idxCols})");
                $existingIdx[$table][$idxName] = true;
            } catch (Throwable $e) {
                tikama_write_error_log($pdo, [
                    'source' => 'schema_sync',
                    'level' => 'warning',
                    'message' => "ADD INDEX {$table}.{$idxName} failed: " . $e->getMessage(),
                ]);
            }
        }
    }

    // One-time non-destructive migration of legacy active badges into session_tags
    try {
        $migStmt = $pdo->prepare("SELECT config_value FROM system_config WHERE config_key = 'session_tags_migrated_v1' LIMIT 1");
        $migStmt->execute();
        if ((string)$migStmt->fetchColumn() !== '1' && !empty($existingTables['session_tags'])) {
            $pdo->exec(
                "INSERT INTO session_tags (session_id, label, color, sort_order)
                 SELECT s.id, TRIM(s.badge_text), COALESCE(NULLIF(TRIM(s.badge_color), ''), 'violet'), 0
                 FROM event_sessions s
                 WHERE s.badge_active = 1
                   AND TRIM(COALESCE(s.badge_text, '')) != ''
                   AND NOT EXISTS (SELECT 1 FROM session_tags st WHERE st.session_id = s.id)"
            );
            $pdo->exec("INSERT INTO system_config (config_key, config_value) VALUES ('session_tags_migrated_v1', '1') ON DUPLICATE KEY UPDATE config_value = '1'");
        }
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Session tags legacy migration failed: ' . $e->getMessage()]);
    }

    // v4.5.0 Engagement Tables (Loyalty Club, Recommendations, Replies/Reports, Event Gallery, Push)
    $v45Statements = [
        "CREATE TABLE IF NOT EXISTS loyalty_tiers (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS loyalty_accounts (
            user_id BIGINT UNSIGNED PRIMARY KEY,
            points_balance INT NOT NULL DEFAULT 0,
            lifetime_points_earned INT NOT NULL DEFAULT 0,
            lifetime_points_spent INT NOT NULL DEFAULT 0,
            current_tier_id BIGINT UNSIGNED NULL,
            tier_updated_at DATETIME NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_loyalty_acct_tier (current_tier_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS loyalty_transactions (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS loyalty_tier_history (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id BIGINT UNSIGNED NOT NULL,
            from_tier_id BIGINT UNSIGNED NULL,
            to_tier_id BIGINT UNSIGNED NULL,
            points_at_change INT NOT NULL DEFAULT 0,
            reason TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_loyalty_hist_user (user_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS event_views (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            event_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NULL,
            visitor_key VARCHAR(96) NOT NULL DEFAULT '',
            source VARCHAR(32) NOT NULL DEFAULT 'direct',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_event_views_ev (event_id, created_at),
            INDEX idx_event_views_user (user_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS recommendation_events (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id BIGINT UNSIGNED NULL,
            visitor_key VARCHAR(96) NOT NULL DEFAULT '',
            event_id BIGINT UNSIGNED NOT NULL,
            context VARCHAR(24) NOT NULL DEFAULT 'home',
            action VARCHAR(24) NOT NULL DEFAULT 'impression',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_rec_events_ev (event_id, action, created_at),
            INDEX idx_rec_events_ctx (context, action, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS review_replies (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS review_reports (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS event_gallery_images (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS push_subscriptions (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS user_notification_preferences (
            user_id BIGINT UNSIGNED PRIMARY KEY,
            push_enabled TINYINT(1) NOT NULL DEFAULT 0,
            new_events TINYINT(1) NOT NULL DEFAULT 1,
            order_updates TINYINT(1) NOT NULL DEFAULT 1,
            session_reminders TINYINT(1) NOT NULL DEFAULT 1,
            promotions TINYINT(1) NOT NULL DEFAULT 0,
            loyalty_updates TINYINT(1) NOT NULL DEFAULT 1,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS push_notifications (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "CREATE TABLE IF NOT EXISTS user_notifications (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ];
    foreach ($v45Statements as $v45Sql) {
        try {
            $pdo->exec($v45Sql);
        } catch (Throwable $e) {
            tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'v4.5 table ensure failed: ' . $e->getMessage()]);
        }
    }
    try {
        $pdo->exec("INSERT IGNORE INTO loyalty_tiers (slug, name_fa, min_points, discount_percent, badge_color, description, perks_json, sort_order, is_active) VALUES
            ('bronze', 'برنزی', 0, 0, '#B87333', 'سطح پایه باشگاه مشتریان تیکاما', '[\"کسب امتیاز با هر خرید موفق\",\"نمایش نشان سطح کاربری در دیدگاه‌ها\"]', 1, 1),
            ('silver', 'نقره‌ای', 500, 3, '#94A3B8', 'عضویت نقره‌ای با مزایای ویژه', '[\"۳٪ تخفیف ویژه اعضای نقره‌ای\",\"اطلاع‌رسانی زودهنگام رویدادهای جدید\",\"اولویت در پشتیبانی آنلاین\"]', 2, 1),
            ('gold', 'طلایی', 1500, 6, '#EAB308', 'عضویت طلایی با امتیازات برتر', '[\"۶٪ تخفیف ویژه اعضای طلایی\",\"دسترسی اولویت‌دار به سانس‌های ویژه\",\"پیشنهادهای اختصاصی رویدادها\"]', 3, 1),
            ('vip', 'VIP', 4000, 10, '#3B6BFF', 'بالاترین سطح باشگاه مشتریان تیکاما', '[\"۱۰٪ تخفیف دائمی VIP\",\"پشتیبانی اختصاصی و سریع\",\"اطلاع‌رسانی اختصاصی رویدادهای ویژه و جشنواره‌ها\"]', 4, 1)");
        $pdo->exec("INSERT IGNORE INTO system_config (config_key, config_value) VALUES
            ('loyalty_enabled', '1'),
            ('loyalty_toman_per_point', '10000'),
            ('loyalty_points_per_unit', '1'),
            ('loyalty_min_order_toman', '0'),
            ('loyalty_allow_tier_discount', '1'),
            ('recs_enabled', '1'),
            ('reviews_auto_approve_replies', '0')");
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'v4.5 seed failed: ' . $e->getMessage()]);
    }

    try {
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    } catch (Throwable) {
    }

    try {
        $pdo->prepare(
            'INSERT INTO system_config (config_key, config_value) VALUES (\'schema_version\', ?) ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)'
        )->execute([TIKAMA_SCHEMA_VERSION]);
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'schema_sync', 'level' => 'warning', 'message' => 'Schema version update failed: ' . $e->getMessage()]);
    }
}

function tikama_digits_ascii(string $s): string
{
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    return str_replace($fa, $en, $s);
}

function tikama_to_persian_digits(string|int|float|null $val): string
{
    $s = (string)($val ?? '');
    $en = ['0','1','2','3','4','5','6','7','8','9'];
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹'];
    return str_replace($en, $fa, $s);
}

function tikama_normalize_mobile(string $raw): string
{
    $d = preg_replace('/[\s\-()]/', '', tikama_digits_ascii(trim($raw))) ?? '';
    if (str_starts_with($d, '+98')) {
        $d = '0' . substr($d, 3);
    } elseif (str_starts_with($d, '0098')) {
        $d = '0' . substr($d, 4);
    } elseif (str_starts_with($d, '98') && strlen($d) === 12) {
        $d = '0' . substr($d, 2);
    } elseif (str_starts_with($d, '9') && strlen($d) === 10) {
        $d = '0' . $d;
    }
    return preg_match('/^09\d{9}$/', $d) ? $d : '';
}

function tikama_split_name(string $full, string $first = '', string $last = ''): array
{
    $f = trim($first);
    $l = trim($last);
    $fullClean = trim(preg_replace('/\s+/u', ' ', $full) ?? '');
    if ($f !== '' || $l !== '') {
        return ['first_name' => $f, 'last_name' => $l, 'full_name' => trim("{$f} {$l}") ?: $fullClean];
    }
    if ($fullClean === '') {
        return ['first_name' => '', 'last_name' => '', 'full_name' => ''];
    }
    $parts = explode(' ', $fullClean);
    if (count($parts) === 1) {
        return ['first_name' => $parts[0], 'last_name' => '', 'full_name' => $parts[0]];
    }
    $firstPart = array_shift($parts);
    return ['first_name' => (string)$firstPart, 'last_name' => implode(' ', $parts), 'full_name' => $fullClean];
}

function tikama_slugify(string $raw): string
{
    $clean = trim(mb_strtolower($raw, 'UTF-8'));
    $clean = preg_replace('/[^\p{L}\p{N}\s\-]+/u', '', $clean) ?? '';
    $clean = preg_replace('/[\s\-]+/u', '-', $clean) ?? '';
    $clean = trim($clean, '-');
    return $clean !== '' ? $clean : ('item-' . bin2hex(random_bytes(3)));
}

function tikama_reserved_event_slugs(): array
{
    return [
        'api', 'uploads', 'assets', 'install', 'public', 'storage', 'superadmin',
        'salers', 'scanner', 'login', 'account', 'archive', 'payment-result',
        'faq', 'contact', 'terms', 'about', 'shows', 'sitemap', 'robots',
    ];
}

function tikama_normalize_custom_slug(string $raw): string
{
    $ascii = tikama_digits_ascii(trim($raw));
    $s = strtolower($ascii);
    $s = preg_replace('/[\s_]+/', '-', $s) ?? $s;
    $s = preg_replace('/[^a-z0-9\-]+/', '', $s) ?? $s;
    $s = preg_replace('/-+/', '-', $s) ?? $s;
    return trim($s, '-');
}

function tikama_validate_custom_slug(string $slug): ?string
{
    if ($slug === '') {
        return null;
    }
    if (strlen($slug) < 2 || strlen($slug) > 120) {
        return 'آدرس اختصاصی رویداد باید بین ۲ تا ۱۲۰ کاراکتر باشد.';
    }
    if (!preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/', $slug)) {
        return 'آدرس اختصاصی فقط می‌تواند شامل حروف کوچک انگلیسی، اعداد و خط تیره (-) باشد و نباید با خط تیره شروع یا تمام شود.';
    }
    if (in_array($slug, tikama_reserved_event_slugs(), true)) {
        return 'این آدرس جزء مسیرهای رزروشده سیستم است و قابل انتخاب نیست.';
    }
    return null;
}

function tikama_is_event_slug_taken(PDO $pdo, string $slug, ?int $excludeEventId = null): bool
{
    $stmt = $excludeEventId
        ? $pdo->prepare('SELECT id FROM events WHERE slug = ? AND id != ? LIMIT 1')
        : $pdo->prepare('SELECT id FROM events WHERE slug = ? LIMIT 1');
    $stmt->execute($excludeEventId ? [$slug, $excludeEventId] : [$slug]);
    if ($stmt->fetchColumn()) {
        return true;
    }
    try {
        $rStmt = $excludeEventId
            ? $pdo->prepare('SELECT id FROM event_slug_redirects WHERE old_slug = ? AND event_id != ? LIMIT 1')
            : $pdo->prepare('SELECT id FROM event_slug_redirects WHERE old_slug = ? LIMIT 1');
        $rStmt->execute($excludeEventId ? [$slug, $excludeEventId] : [$slug]);
        if ($rStmt->fetchColumn()) {
            return true;
        }
    } catch (Throwable) {
    }
    return false;
}

function tikama_resolve_unique_event_slug(PDO $pdo, string $rawSlug, ?int $excludeEventId = null): string
{
    $base = tikama_normalize_custom_slug($rawSlug);
    if ($base === '' || in_array($base, tikama_reserved_event_slugs(), true)) {
        $base = 'event-' . time();
    }
    $candidate = substr($base, 0, 110);
    if (!tikama_is_event_slug_taken($pdo, $candidate, $excludeEventId)) {
        return $candidate;
    }
    for ($i = 2; $i <= 50; $i++) {
        $alt = substr($base, 0, 100) . '-' . $i;
        if (!tikama_is_event_slug_taken($pdo, $alt, $excludeEventId)) {
            return $alt;
        }
    }
    return substr($base, 0, 96) . '-' . bin2hex(random_bytes(3));
}

function tikama_record_slug_redirect(PDO $pdo, int $eventId, string $oldSlug, string $newSlug): void
{
    $oldClean = tikama_normalize_custom_slug($oldSlug);
    $newClean = tikama_normalize_custom_slug($newSlug);
    if ($eventId <= 0 || $oldClean === '' || $newClean === '' || $oldClean === $newClean) {
        return;
    }
    try {
        // Remove any stale redirect from newSlug to an older slug
        $pdo->prepare('DELETE FROM event_slug_redirects WHERE old_slug = ?')->execute([$newClean]);
        // Collapse redirect chains so every older slug of this event jumps directly to newSlug in 1 hop
        $pdo->prepare('UPDATE event_slug_redirects SET new_slug = ? WHERE event_id = ?')->execute([$newClean, $eventId]);
        $pdo->prepare(
            'INSERT INTO event_slug_redirects (event_id, old_slug, new_slug) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE event_id = VALUES(event_id), new_slug = VALUES(new_slug)'
        )->execute([$eventId, $oldClean, $newClean]);
    } catch (Throwable) {
    }
}

function tikama_sanitize_html(?string $html): string
{
    $s = trim((string)($html ?? ''));
    if ($s === '') {
        return '';
    }
    $s = preg_replace('#<(script|style|iframe|object|embed|form|input|button)[^>]*>.*?</\1>#is', '', $s) ?? $s;
    $s = preg_replace('#<(script|style|iframe|object|embed|form|input|button)[^>]*/?>#is', '', $s) ?? $s;
    $s = preg_replace('/\s+on[a-z]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $s) ?? $s;
    $s = preg_replace('/(href|src)\s*=\s*(["\'])\s*(?:javascript|data|vbscript):[^"\']*\2/i', '$1=$2#$2', $s) ?? $s;
    return $s;
}

function tikama_validate_safe_external_url(string $url): bool
{
    $parts = parse_url(trim($url));
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
        return false;
    }
    $scheme = strtolower((string)$parts['scheme']);
    if (!in_array($scheme, ['http', 'https'], true)) {
        return false;
    }
    $host = strtolower((string)$parts['host']);
    if (in_array($host, ['localhost', '127.0.0.1', '::1', '0.0.0.0', '169.254.169.254'], true) || str_ends_with($host, '.local')) {
        return false;
    }
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
    }
    return true;
}

function tikama_session_secret(array $env): string
{
    $s = (string)($env['SESSION_SECRET'] ?? $env['APP_KEY'] ?? '');
    if ($s === '') {
        $s = hash('sha256', (string)($env['DB_PASSWORD'] ?? '') . '|' . (string)($env['DB_DATABASE'] ?? '') . '|tikama-fallback');
    }
    return $s;
}

function tikama_enc_key_bytes(array $env): string
{
    $raw = (string)($env['DATA_ENCRYPTION_KEY'] ?? $env['SESSION_SECRET'] ?? $env['APP_KEY'] ?? '');
    return hash('sha256', $raw !== '' ? $raw : tikama_session_secret($env), true);
}

function tikama_encrypt_secret(?string $plain, array $env): string
{
    $p = (string)($plain ?? '');
    if ($p === '') {
        return '';
    }
    $key = tikama_enc_key_bytes($env);
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($p, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) {
        return '';
    }
    return bin2hex($iv) . ':' . bin2hex($tag) . ':' . bin2hex($cipher);
}

function tikama_decrypt_secret(?string $enc, array $env): string
{
    $s = trim((string)($enc ?? ''));
    if ($s === '') {
        return '';
    }
    $parts = explode(':', $s);
    if (count($parts) !== 3 || !ctype_xdigit($parts[0]) || !ctype_xdigit($parts[1]) || !ctype_xdigit($parts[2])) {
        // Legacy plaintext stored before encryption migration
        return $s;
    }
    $iv = hex2bin($parts[0]);
    $tag = hex2bin($parts[1]);
    $cipher = hex2bin($parts[2]);
    if ($iv === false || $tag === false || $cipher === false) {
        return '';
    }
    $key = tikama_enc_key_bytes($env);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $plain !== false ? $plain : '';
}

function tikama_hash_password(string $password): string
{
    $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
    return password_hash($password, $algo);
}

function tikama_verify_password(string $password, string $storedHash): bool
{
    if ($password === '' || $storedHash === '') {
        return false;
    }
    if (str_starts_with($storedHash, '$')) {
        return password_verify($password, $storedHash);
    }
    if (str_starts_with($storedHash, 'scrypt:')) {
        $parts = explode(':', $storedHash);
        if (count($parts) === 3 && function_exists('openssl_scrypt')) {
            // Unavailable on standard PHP unless custom; fallback safe false
        }
    }
    return false;
}

function tikama_sign_token(array $payload, string $secret): string
{
    $b64 = rtrim(strtr(base64_encode((string)json_encode($payload, JSON_UNESCAPED_UNICODE)), '+/', '-_'), '=');
    $sig = hash_hmac('sha256', $b64, $secret);
    return $b64 . '.' . $sig;
}

function tikama_verify_token(string $token, string $secret): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return null;
    }
    [$b64, $sig] = $parts;
    $expected = hash_hmac('sha256', $b64, $secret);
    if (!hash_equals($expected, $sig)) {
        return null;
    }
    $padLen = strlen($b64) % 4;
    if ($padLen > 0) {
        $b64 .= str_repeat('=', 4 - $padLen);
    }
    $json = base64_decode(strtr($b64, '-_', '+/'), true);
    if ($json === false) {
        return null;
    }
    $data = json_decode($json, true);
    if (!is_array($data) || empty($data['uid']) || (!empty($data['exp']) && (int)$data['exp'] < time())) {
        return null;
    }
    return $data;
}

function tikama_extract_token_with_source(): array
{
    $hdr = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if ($hdr === '' && function_exists('apache_request_headers')) {
        $all = apache_request_headers();
        if (is_array($all)) {
            foreach ($all as $k => $v) {
                if (strtolower((string)$k) === 'authorization') {
                    $hdr = (string)$v;
                    break;
                }
            }
        }
    }
    if (stripos($hdr, 'Bearer ') === 0) {
        $tok = trim(substr($hdr, 7));
        if ($tok !== '') {
            return ['token' => $tok, 'source' => 'bearer'];
        }
    }
    if (!empty($_COOKIE['tikama_token'])) {
        $tok = trim((string)$_COOKIE['tikama_token']);
        if ($tok !== '') {
            return ['token' => $tok, 'source' => 'cookie'];
        }
    }
    return ['token' => '', 'source' => 'none'];
}

function tikama_set_session_cookie(string $token): void
{
    if (headers_sent()) {
        return;
    }
    $secure = tikama_is_https();
    @setcookie('tikama_token', $token, [
        'expires' => time() + 30 * 24 * 60 * 60,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => $secure ? 'None' : 'Lax',
    ]);
}

function tikama_clear_session_cookie(): void
{
    if (headers_sent()) {
        return;
    }
    $secure = tikama_is_https();
    @setcookie('tikama_token', '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => $secure ? 'None' : 'Lax',
    ]);
}

function tikama_authenticate_request(PDO $pdo, string $secret): array
{
    $tokenInfo = tikama_extract_token_with_source();
    if ($tokenInfo['token'] === '') {
        return [null, 'none'];
    }
    $claims = tikama_verify_token($tokenInfo['token'], $secret);
    if (!$claims || empty($claims['uid'])) {
        return [null, 'none'];
    }
    $user = tikama_load_auth_user($pdo, (int)$claims['uid']);
    return [$user, $user ? $tokenInfo['source'] : 'none'];
}

function tikama_check_csrf_origin(string $path, string $method, string $authSource): void
{
    if (in_array(strtoupper($method), ['GET', 'HEAD', 'OPTIONS'], true)) {
        return;
    }
    if ($authSource !== 'cookie') {
        return;
    }
    if (str_starts_with($path, '/api/payments/callback') || $path === '/api/errors/client') {
        return;
    }
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    $referer = (string)($_SERVER['HTTP_REFERER'] ?? '');
    $host = strtolower((string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? ''));
    if ($host === '') {
        return;
    }
    if ($origin !== '') {
        $origHost = strtolower((string)(parse_url($origin, PHP_URL_HOST) ?? ''));
        $origPort = parse_url($origin, PHP_URL_PORT);
        $origFull = $origPort ? "{$origHost}:{$origPort}" : $origHost;
        if ($origFull !== $host && $origHost !== explode(':', $host)[0]) {
            tikama_json_response(403, ['error' => 'درخواست متقاطع نامعتبر مسدود شد (CSRF Origin Check).']);
        }
        return;
    }
    if ($referer !== '') {
        $refHost = strtolower((string)(parse_url($referer, PHP_URL_HOST) ?? ''));
        $refPort = parse_url($referer, PHP_URL_PORT);
        $refFull = $refPort ? "{$refHost}:{$refPort}" : $refHost;
        if ($refFull !== $host && $refHost !== explode(':', $host)[0]) {
            tikama_json_response(403, ['error' => 'منبع درخواست نامعتبر مسدود شد (CSRF Referer Check).']);
        }
    }
}

function tikama_load_auth_user(PDO $pdo, int $userId): ?array
{
    $stmt = $pdo->prepare('SELECT id, full_name, first_name, last_name, username, mobile, email, role, is_active FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([$userId]);
    $u = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$u || !(int)$u['is_active']) {
        return null;
    }

    $permissions = [];
    $repId = null;
    $repCode = null;
    $allowedEventIds = [];

    if ($u['role'] === 'super_admin') {
        $permissions = ['*'];
    } elseif ($u['role'] === 'scanner') {
        $permissions = ['scan_tickets'];
    } elseif ($u['role'] === 'sales_rep') {
        $repStmt = $pdo->prepare(
            'SELECT sr.*, pg.permissions_json AS group_permissions_json
             FROM sales_representatives sr
             LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id
             WHERE sr.user_id = ? AND sr.is_active = 1 AND sr.deleted_at IS NULL
             LIMIT 1'
        );
        $repStmt->execute([(int)$u['id']]);
        $rep = $repStmt->fetch(PDO::FETCH_ASSOC);
        if (!$rep) {
            return null;
        }
        $repId = (int)$rep['id'];
        $repCode = (string)$rep['rep_code'];

        $grpPerms = json_decode((string)($rep['group_permissions_json'] ?? '[]'), true);
        $custPerms = json_decode((string)($rep['custom_permissions_json'] ?? '[]'), true);
        $merged = array_merge(
            is_array($grpPerms) ? $grpPerms : [],
            is_array($custPerms) ? $custPerms : []
        );
        $permissions = array_values(array_unique(array_filter(array_map('strval', $merged))));

        $evIds = json_decode((string)($rep['allowed_event_ids_json'] ?? '[]'), true);
        if (is_array($evIds)) {
            $allowedEventIds = array_values(array_filter(array_map('intval', $evIds), static fn (int $n) => $n > 0));
        }
    }

    return [
        'id' => (int)$u['id'],
        'full_name' => (string)$u['full_name'],
        'first_name' => (string)($u['first_name'] ?? ''),
        'last_name' => (string)($u['last_name'] ?? ''),
        'username' => (string)($u['username'] ?? ''),
        'mobile' => (string)$u['mobile'],
        'email' => (string)($u['email'] ?? ''),
        'role' => (string)$u['role'],
        'rep_id' => $repId,
        'rep_code' => $repCode,
        'permissions' => $permissions,
        'allowed_event_ids' => $allowedEventIds,
    ];
}

function tikama_has_permission(?array $user, string $permission): bool
{
    if (!$user) {
        return false;
    }
    if (($user['role'] ?? '') === 'super_admin' || in_array('*', $user['permissions'] ?? [], true)) {
        return true;
    }
    return in_array($permission, $user['permissions'] ?? [], true);
}

function tikama_require_auth(?array $user): array
{
    if (!$user) {
        tikama_json_response(401, ['error' => 'ابتدا وارد حساب کاربری خود شوید.']);
    }
    return $user;
}

function tikama_require_super_admin(?array $user): array
{
    $u = tikama_require_auth($user);
    if (($u['role'] ?? '') !== 'super_admin') {
        tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر اصلی سیستم است.']);
    }
    return $u;
}

function tikama_require_permission(?array $user, string $perm): array
{
    $u = tikama_require_auth($user);
    if (!tikama_has_permission($u, $perm)) {
        tikama_json_response(403, ['error' => 'شما مجوز انجام این عملیات را ندارید.']);
    }
    return $u;
}

function tikama_rate_limit(string $bucketKey, int $maxHits = 10, int $windowSec = 60): bool
{
    $dir = tikama_storage_dir() . '/ratelimits';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    $file = $dir . '/' . hash('sha256', $bucketKey) . '.json';
    $now = time();
    $hits = [];
    if (is_file($file)) {
        $raw = @file_get_contents($file);
        $dec = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($dec)) {
            $hits = array_values(array_filter(array_map('intval', $dec), static fn (int $t) => ($now - $t) < $windowSec));
        }
    }
    if (count($hits) >= $maxHits) {
        return false;
    }
    $hits[] = $now;
    @file_put_contents($file, json_encode($hits), LOCK_EX);
    return true;
}

// =========================================================================
// JALALI CALENDAR HELPERS (MATCHING server/jalali.ts)
// =========================================================================

function tikama_gregorian_to_jalali(int $gy, int $gm, int $gd): array
{
    $gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    $gy2 = $gm > 2 ? ($gy + 1) : $gy;
    $days = 355666 + 365 * $gy + intdiv($gy2 + 3, 4) - intdiv($gy2 + 99, 100) + intdiv($gy2 + 399, 400) + $gd + ($gdm[$gm - 1] ?? 0);
    $jy = -1595 + 33 * intdiv($days, 12053);
    $days %= 12053;
    $jy += 4 * intdiv($days, 1461);
    $days %= 1461;
    if ($days > 365) {
        $jy += intdiv($days - 1, 365);
        $days = ($days - 1) % 365;
    }
    if ($days < 186) {
        $jm = 1 + intdiv($days, 31);
        $jd = 1 + ($days % 31);
    } else {
        $jm = 7 + intdiv($days - 186, 30);
        $jd = 1 + (($days - 186) % 30);
    }
    return ['jy' => $jy, 'jm' => $jm, 'jd' => $jd];
}

function tikama_jalali_to_gregorian(int $jy, int $jm, int $jd): array
{
    $jy += 1595;
    $days = -355668 + 365 * $jy + intdiv($jy, 33) * 8 + intdiv(($jy % 33) + 3, 4) + $jd + ($jm < 7 ? ($jm - 1) * 31 : ($jm - 7) * 30 + 186);
    $gy = 400 * intdiv($days, 146097);
    $days %= 146097;
    if ($days > 36524) {
        $gy += 100 * intdiv(--$days, 36524);
        $days %= 36524;
        if ($days >= 365) {
            $days++;
        }
    }
    $gy += 4 * intdiv($days, 1461);
    $days %= 1461;
    if ($days > 365) {
        $gy += intdiv($days - 1, 365);
        $days = ($days - 1) % 365;
    }
    $gd = $days + 1;
    $salA = [0, 31, ($gy % 4 === 0 && $gy % 100 !== 0) || $gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    $gm = 0;
    for ($gm = 1; $gm <= 12; $gm++) {
        if ($gd <= $salA[$gm]) {
            break;
        }
        $gd -= $salA[$gm];
    }
    return ['gy' => $gy, 'gm' => $gm, 'gd' => $gd];
}

function tikama_to_jalali_date(int $ts = 0): string
{
    $tehranTs = ($ts > 0 ? $ts : time()) + (int)(3.5 * 3600);
    $y = (int)gmdate('Y', $tehranTs);
    $m = (int)gmdate('n', $tehranTs);
    $d = (int)gmdate('j', $tehranTs);
    $j = tikama_gregorian_to_jalali($y, $m, $d);
    return sprintf('%04d/%02d/%02d', $j['jy'], $j['jm'], $j['jd']);
}

function tikama_format_jalali_session_date(?string $sessionDate, ?string $fallbackJalali = ''): array
{
    $months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
    $weekdays = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];
    $gy = 0;
    $gm = 0;
    $gd = 0;
    $jy = 0;
    $jm = 0;
    $jd = 0;
    $weekday = '';

    $sDate = trim((string)($sessionDate ?? ''));
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $sDate, $m)) {
        $gy = (int)$m[1];
        $gm = (int)$m[2];
        $gd = (int)$m[3];
        $j = tikama_gregorian_to_jalali($gy, $gm, $gd);
        $jy = $j['jy'];
        $jm = $j['jm'];
        $jd = $j['jd'];
        $wIdx = (int)gmdate('w', gmmktime(12, 0, 0, $gm, $gd, $gy));
        $weekday = $weekdays[$wIdx] ?? '';
    } else {
        $fb = tikama_digits_ascii(trim((string)($fallbackJalali ?? '')));
        if (preg_match('/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/', $fb, $m)) {
            $jy = (int)$m[1];
            $jm = (int)$m[2];
            $jd = (int)$m[3];
            $g = tikama_jalali_to_gregorian($jy, $jm, $jd);
            $wIdx = (int)gmdate('w', gmmktime(12, 0, 0, $g['gm'], $g['gd'], $g['gy']));
            $weekday = $weekdays[$wIdx] ?? '';
        }
    }
    if ($jy <= 0 || $jm < 1 || $jm > 12) {
        return ['weekdayFa' => '', 'fullDateFa' => tikama_to_persian_digits($fallbackJalali ?: $sDate), 'compactFa' => tikama_to_persian_digits($fallbackJalali ?: $sDate)];
    }
    $mName = $months[$jm - 1] ?? '';
    return [
        'weekdayFa' => $weekday,
        'fullDateFa' => tikama_to_persian_digits((string)$jd) . ' ' . $mName . ' ' . tikama_to_persian_digits((string)$jy),
        'compactFa' => tikama_to_persian_digits(sprintf('%04d/%02d/%02d', $jy, $jm, $jd)),
    ];
}

// =========================================================================
// TKM8 QR & 8-DIGIT TICKET NUMBERS
// =========================================================================

function tikama_sign_tkm8_qr(string $ticketNumber, int $eventId, int $sessionId, string $secret): string
{
    $sig = strtoupper(substr(hash_hmac('sha256', "{$ticketNumber}:{$eventId}:{$sessionId}", $secret), 0, 12));
    return "TKM8:{$ticketNumber}:{$eventId}:{$sessionId}:{$sig}";
}

function tikama_verify_qr_token(string $qrToken, string $secret): ?array
{
    $parts = explode(':', trim($qrToken));
    if (count($parts) === 5 && $parts[0] === 'TKM8') {
        [, $num, $evId, $sessId, $sig] = $parts;
        $expected = strtoupper(substr(hash_hmac('sha256', "{$num}:{$evId}:{$sessId}", $secret), 0, 12));
        if (!hash_equals($expected, strtoupper($sig))) {
            return null;
        }
        return ['version' => 'TKM8', 'ticketNumber' => $num, 'eventId' => (int)$evId, 'sessionId' => (int)$sessId];
    }
    if (count($parts) === 5 && $parts[0] === 'TKM') {
        [, $code, $evId, $sessId, $sig] = $parts;
        $expected = strtoupper(substr(hash_hmac('sha256', "{$code}:{$evId}:{$sessId}", $secret), 0, 12));
        if (!hash_equals($expected, strtoupper($sig))) {
            return null;
        }
        return ['version' => 'TKM', 'ticketCode' => $code, 'eventId' => (int)$evId, 'sessionId' => (int)$sessId];
    }
    return null;
}

function tikama_generate_8digit_ticket_number(PDO $pdo, ?int $orderId = null, string $repBatchKey = ''): string
{
    $ins = $pdo->prepare('INSERT IGNORE INTO ticket_number_registry (ticket_number, order_id, rep_batch_key) VALUES (?, ?, ?)');
    for ($i = 0; $i < 40; $i++) {
        $num = (string)random_int(10000000, 99999999);
        $ins->execute([$num, $orderId, $repBatchKey]);
        if ($ins->rowCount() > 0) {
            return $num;
        }
    }
    throw new RuntimeException('خطا در تولید شماره بلیت ۸ رقمی یکتا.');
}

// =========================================================================
// DOMAIN HELPERS (ARCHIVE SYNC, AVAILABILITY, HALL SEATS, GATEWAYS, SMS, AUDIT)
// =========================================================================

function tikama_get_system_config(PDO $pdo): array
{
    $rows = $pdo->query('SELECT config_key, config_value FROM system_config')->fetchAll(PDO::FETCH_ASSOC);
    $map = [];
    foreach ($rows as $r) {
        $map[(string)$r['config_key']] = (string)$r['config_value'];
    }
    return $map;
}

function tikama_get_brand(PDO $pdo): array
{
    $row = $pdo->query('SELECT * FROM brand_settings WHERE id = 1')->fetch(PDO::FETCH_ASSOC);
    return $row ?: ['id' => 1, 'brand_name' => 'TIKAMA | تیکاما', 'asset_version' => 1];
}

function tikama_sync_archive_states(PDO $pdo): void
{
    try {
        $events = $pdo->query('SELECT id, sale_status, is_archived, archive_override, end_date FROM events')->fetchAll(PDO::FETCH_ASSOC);
        $sessStmt = $pdo->prepare('SELECT id, session_date, start_time, end_time, status FROM event_sessions WHERE event_id = ?');
        $updStmt = $pdo->prepare('UPDATE events SET is_archived = ?, archived_at = ? WHERE id = ?');
        $nowMs = time();

        foreach ($events as $ev) {
            if (($ev['sale_status'] ?? '') === 'draft') {
                if ((int)$ev['is_archived'] !== 0) {
                    $updStmt->execute([0, '', (int)$ev['id']]);
                }
                continue;
            }
            $ovr = (string)($ev['archive_override'] ?? 'auto');
            $target = (int)$ev['is_archived'];
            if ($ovr === 'archived') {
                $target = 1;
            } elseif ($ovr === 'active') {
                $target = 0;
            } else {
                $sessStmt->execute([(int)$ev['id']]);
                $sessions = $sessStmt->fetchAll(PDO::FETCH_ASSOC);
                $activeSess = array_values(array_filter($sessions, static fn (array $s) => ($s['status'] ?? '') !== 'cancelled'));
                if (count($activeSess) > 0) {
                    $allEnded = true;
                    foreach ($activeSess as $s) {
                        $tStr = trim((string)($s['end_time'] ?: $s['start_time'] ?: '23:59'));
                        if (strlen($tStr) === 5) {
                            $tStr .= ':00';
                        }
                        $dt = strtotime((string)$s['session_date'] . ' ' . $tStr . ' +03:30');
                        if ($dt !== false && $dt >= $nowMs) {
                            $allEnded = false;
                            break;
                        }
                    }
                    $target = $allEnded ? 1 : 0;
                } elseif (!empty($ev['end_date'])) {
                    $dt = strtotime((string)$ev['end_date'] . ' 23:59:59 +03:30');
                    $target = ($dt !== false && $dt < $nowMs) ? 1 : 0;
                }
            }
            if ($target !== (int)$ev['is_archived']) {
                $updStmt->execute([$target, $target === 1 ? gmdate('c') : '', (int)$ev['id']]);
            }
        }
    } catch (Throwable) {
    }
}

function tikama_tehran_now_ms(): int
{
    return (int)floor(microtime(true) * 1000.0);
}

function tikama_parse_tehran_ms(string $dateYmd, string $timeHHmm): ?int
{
    $dRaw = str_replace('/', '-', trim(tikama_digits_ascii($dateYmd)));
    $tRaw = trim(tikama_digits_ascii($timeHHmm));
    if ($dRaw === '' || $tRaw === '') {
        return null;
    }
    if (!preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $dRaw, $dm)) {
        return null;
    }
    if (!preg_match('/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/', $tRaw, $tm)) {
        return null;
    }
    $iso = sprintf(
        '%04d-%02d-%02d %02d:%02d:%02d',
        (int)$dm[1],
        (int)$dm[2],
        (int)$dm[3],
        (int)$tm[1],
        (int)$tm[2],
        isset($tm[3]) ? (int)$tm[3] : 0
    );
    try {
        $dt = new DateTimeImmutable($iso, new DateTimeZone('Asia/Tehran'));
        return (int)$dt->getTimestamp() * 1000;
    } catch (Throwable) {
        return null;
    }
}

function tikama_normalize_sale_datetime_tehran(mixed $raw): ?string
{
    if ($raw === null || $raw === false) {
        return null;
    }
    $s = trim(tikama_digits_ascii((string)$raw));
    if ($s === '' || str_starts_with($s, '0000-00-00')) {
        return null;
    }
    try {
        $tzTehran = new DateTimeZone('Asia/Tehran');
        if (preg_match('/(?:Z|[+-]\d{2}:?\d{2})$/i', $s)) {
            $dt = (new DateTimeImmutable($s))->setTimezone($tzTehran);
        } else {
            $clean = str_replace(['/', 'T'], ['-', ' '], $s);
            if (!preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/', $clean, $m)) {
                return null;
            }
            $y = (int)$m[1];
            $mo = (int)$m[2];
            $d = (int)$m[3];
            $h = isset($m[4]) ? (int)$m[4] : 0;
            $mi = isset($m[5]) ? (int)$m[5] : 0;
            $sec = isset($m[6]) ? (int)$m[6] : 0;
            if (!checkdate($mo, $d, $y) || $h < 0 || $h > 23 || $mi < 0 || $mi > 59 || $sec < 0 || $sec > 59) {
                return null;
            }
            $formatted = sprintf('%04d-%02d-%02d %02d:%02d:%02d', $y, $mo, $d, $h, $mi, $sec);
            $dt = new DateTimeImmutable($formatted, $tzTehran);
        }
        // Strict MariaDB/MySQL DATETIME format in Asia/Tehran wall-clock (zero T/Z SQL errors, zero 3.5h drift)
        return $dt->format('Y-m-d H:i:s');
    } catch (Throwable) {
        return null;
    }
}

function tikama_format_sale_datetime_iso(mixed $raw): ?string
{
    $norm = tikama_normalize_sale_datetime_tehran($raw);
    if ($norm === null) {
        return null;
    }
    return str_replace(' ', 'T', $norm) . '+03:30';
}

function tikama_serialize_session_row(array $session): array
{
    if (array_key_exists('sale_starts_at', $session)) {
        $session['sale_starts_at'] = tikama_format_sale_datetime_iso($session['sale_starts_at']);
    }
    if (array_key_exists('sale_ends_at', $session)) {
        $session['sale_ends_at'] = tikama_format_sale_datetime_iso($session['sale_ends_at']);
    }
    if (array_key_exists('timer_enabled', $session)) {
        $session['timer_enabled'] = (int)$session['timer_enabled'];
    }
    return $session;
}

function tikama_parse_sale_ts_ms(?string $raw): ?int
{
    $norm = tikama_normalize_sale_datetime_tehran($raw);
    if ($norm === null) {
        return null;
    }
    try {
        $dt = new DateTimeImmutable($norm, new DateTimeZone('Asia/Tehran'));
        return (int)$dt->getTimestamp() * 1000;
    } catch (Throwable) {
        return null;
    }
}

function tikama_is_session_started(array $session, ?int $nowMs = null): bool
{
    $refMs = $nowMs ?? tikama_tehran_now_ms();
    $startMs = tikama_parse_tehran_ms(
        (string)($session['session_date'] ?? ''),
        (string)($session['start_time'] ?? '')
    );
    return $startMs !== null && $refMs >= $startMs;
}

function tikama_evaluate_session_availability(array $event, array $session, string $mode = 'online', int $cutoffMinutes = 0): array
{
    $nowMs = tikama_tehran_now_ms();
    $nowTs = (int)floor($nowMs / 1000);
    $serverNowIso = gmdate('Y-m-d\TH:i:s', $nowTs) . sprintf('.%03dZ', $nowMs % 1000);
    $cap = max(0, (int)($session['capacity'] ?? 0));
    $sold = max(0, (int)($session['sold_count'] ?? 0));
    $guest = max(0, (int)($session['guest_count'] ?? 0));
    $remaining = isset($session['remaining_seats'])
        ? max(0, (int)$session['remaining_seats'])
        : max(0, $cap - $sold - $guest);

    $sessStartMs = tikama_parse_tehran_ms(
        (string)($session['session_date'] ?? ''),
        (string)($session['start_time'] ?? '')
    );
    $hasStarted = $sessStartMs !== null && $nowMs >= $sessStartMs;
    $cutoffAtIso = null;
    if ($sessStartMs !== null && $cutoffMinutes > 0) {
        $cutoffAtIso = gmdate('c', (int)floor($sessStartMs / 1000) - $cutoffMinutes * 60);
    }

    $saleStartsAtMs = tikama_parse_sale_ts_ms($session['sale_starts_at'] ?? null);
    $hasFutureSaleStart = $saleStartsAtMs !== null && $nowMs < $saleStartsAtMs;
    $remainingMs = $hasFutureSaleStart ? max(0, $saleStartsAtMs - $nowMs) : 0;
    $futureSeconds = $hasFutureSaleStart ? max(1, (int)ceil($remainingMs / 1000.0)) : 0;

    $mk = static function (
        bool $allowed,
        string $effStatus,
        string $reason,
        int $rem,
        int $secsUntil = 0,
        bool $repAllowed = false,
        bool $onlineAllowed = false,
        int $remMs = 0
    ) use ($cutoffAtIso, $serverNowIso, $nowMs, $saleStartsAtMs, $sessStartMs, $hasStarted): array {
        return [
            // Legacy PHP keys preserved for internal callers
            'allowed' => $allowed,
            'remaining' => $rem,
            // Unified Frontend/Node contract keys
            'can_buy' => $allowed,
            'effective_status' => $effStatus,
            'reason' => $reason,
            'remaining_capacity' => $rem,
            'seconds_until_sale' => $secsUntil,
            'remaining_ms' => $remMs,
            'sale_starts_at_ms' => $saleStartsAtMs,
            'session_start_ms' => $sessStartMs,
            'has_started' => $hasStarted,
            'cutoff_at_iso' => $cutoffAtIso,
            'server_now_iso' => $serverNowIso,
            'server_now_ms' => $nowMs,
            'rep_allowed' => $repAllowed,
            'online_allowed' => $onlineAllowed,
        ];
    };

    $repEnabled = (int)($session['rep_access_enabled'] ?? 1) !== 0;

    if (($session['status'] ?? '') === 'cancelled') {
        return $mk(false, 'cancelled', 'این سانس لغو شده است.', 0, 0, false, false, 0);
    }
    if (($session['status'] ?? '') === 'closed') {
        return $mk(false, 'sales_closed', 'فروش این سانس بسته شده است.', 0, 0, false, false, 0);
    }
    if (($event['sale_status'] ?? '') === 'paused') {
        return $mk(false, 'paused', 'فروش این رویداد موقتاً متوقف است.', $remaining, 0, false, false, 0);
    }

    $accessStatus = (string)($session['access_status'] ?? 'public');
    if ($mode === 'rep') {
        $repPermitted = ($accessStatus === 'reps_only') || (($accessStatus === 'public' || $accessStatus === 'draft') && $repEnabled);
        if (!$repPermitted) {
            return $mk(false, 'paused', 'دسترسی نمایندگان برای این سانس غیرفعال است.', $remaining, $futureSeconds, false, false, $remainingMs);
        }
        if ($cutoffMinutes > 0 && $sessStartMs !== null && $nowMs >= ($sessStartMs - $cutoffMinutes * 60000) && empty($session['allow_late_rep_sale'])) {
            return $mk(false, 'sales_closed_cutoff', 'مهلت صدور بلیت برای این سانس به پایان رسیده است.', $remaining, $futureSeconds, false, false, $remainingMs);
        }
        if ($remaining <= 0) {
            return $mk(false, 'sold_out', 'ظرفیت این سانس تکمیل شده است.', 0, $futureSeconds, false, false, $remainingMs);
        }
        $onlineSt = (string)($session['online_sale_status'] ?? 'active');
        $onlineOk = !$hasStarted && $accessStatus === 'public' && !$hasFutureSaleStart
            && ($onlineSt === 'active' || ($onlineSt === 'scheduled' && $saleStartsAtMs !== null));
        return $mk(true, 'on_sale', '', $remaining, $futureSeconds, true, $onlineOk, $remainingMs);
    }

    if ($accessStatus === 'draft') {
        return $mk(false, 'draft', 'این سانس هنوز منتشر نشده است.', $remaining, 0, $repEnabled, false, 0);
    }
    if ($accessStatus === 'reps_only') {
        return $mk(false, 'reps_only', 'این سانس در حال حاضر اختصاصی نمایندگان فروش است.', $remaining, 0, true, false, 0);
    }
    // Strict started-session cutoff for online buyers (even if cutoffMinutes === 0)
    if ($hasStarted) {
        return $mk(false, 'sales_closed_cutoff', 'این سانس آغاز شده است و امکان خرید بلیت وجود ندارد.', $remaining, 0, $repEnabled && !empty($session['allow_late_rep_sale']), false, 0);
    }

    $onlineStatus = (string)($session['online_sale_status'] ?? 'active');
    if ($onlineStatus === 'disabled') {
        return $mk(false, 'sales_closed', 'فروش اینترنتی این سانس غیرفعال است.', $remaining, 0, $repEnabled, false, 0);
    }
    if ($onlineStatus === 'paused' || (($session['status'] ?? '') === 'paused' && $onlineStatus !== 'scheduled' && $onlineStatus !== 'active')) {
        return $mk(false, 'paused', 'فروش آنلاین این سانس موقتاً متوقف است.', $remaining, 0, $repEnabled, false, 0);
    }
    if ($hasFutureSaleStart) {
        return $mk(false, 'scheduled', 'فروش اینترنتی این سانس هنوز آغاز نشده است.', $remaining, $futureSeconds, $repEnabled, false, $remainingMs);
    }
    if ($onlineStatus === 'scheduled' && $saleStartsAtMs === null) {
        return $mk(false, 'scheduled', 'زمان شروع فروش اینترنتی این سانس به‌زودی اعلام می‌شود.', $remaining, 0, $repEnabled, false, 0);
    }
    if (!empty($session['sale_ends_at'])) {
        $endMs = tikama_parse_sale_ts_ms((string)$session['sale_ends_at']);
        if ($endMs !== null && $nowMs >= $endMs) {
            return $mk(false, 'sales_closed', 'مهلت فروش آنلاین این سانس به پایان رسیده است.', $remaining, 0, $repEnabled, false, 0);
        }
    }
    if ($cutoffMinutes > 0 && $sessStartMs !== null && $nowMs >= ($sessStartMs - $cutoffMinutes * 60000)) {
        return $mk(false, 'sales_closed_cutoff', 'مهلت خرید آنلاین پیش از شروع سانس به پایان رسیده است.', $remaining, 0, $repEnabled, false, 0);
    }
    if ($remaining <= 0) {
        return $mk(false, 'sold_out', 'ظرفیت تکمیل', 0, 0, false, false, 0);
    }
    return $mk(true, 'on_sale', '', $remaining, 0, $repEnabled, true, 0);
}

function tikama_extract_hall_seats(array $mapRow): array
{
    $seatsRaw = $mapRow['seats'] ?? null;
    if (!is_array($seatsRaw)) {
        $seatsRaw = json_decode((string)($mapRow['seats_json'] ?? '[]'), true);
    }
    if (!is_array($seatsRaw)) {
        $seatsRaw = [];
    }

    $disabled = $mapRow['disabled_seats'] ?? null;
    if (!is_array($disabled)) {
        $disabled = json_decode((string)($mapRow['disabled_seats_json'] ?? '[]'), true);
    }
    $disabledSet = is_array($disabled) ? array_flip(array_map('strval', $disabled)) : [];

    $sectionsRaw = $mapRow['sections'] ?? null;
    if (!is_array($sectionsRaw)) {
        $sectionsRaw = json_decode((string)($mapRow['sections_json'] ?? '[]'), true);
    }
    $sections = is_array($sectionsRaw) ? $sectionsRaw : [];

    $rowsRaw = $mapRow['rows'] ?? null;
    if (!is_array($rowsRaw)) {
        $rowsRaw = json_decode((string)($mapRow['rows_json'] ?? '[]'), true);
    }
    $rows = is_array($rowsRaw) ? $rowsRaw : [];

    $secById = [];
    foreach ($sections as $sec) {
        if (is_array($sec) && !empty($sec['id'])) {
            $secById[(string)$sec['id']] = $sec;
        }
    }
    $rowById = [];
    foreach ($rows as $rw) {
        if (is_array($rw) && !empty($rw['id'])) {
            $rowById[(string)$rw['id']] = $rw;
        }
    }

    $out = [];
    $seenCodes = [];
    if (!empty($seatsRaw)) {
        foreach ($seatsRaw as $s) {
            if (!is_array($s)) {
                continue;
            }
            $rawNum = trim((string)($s['seat_number'] ?? ''));
            if ($rawNum === '' || $rawNum === '0') {
                continue;
            }
            $rowObj = (!empty($s['row_id']) && isset($rowById[(string)$s['row_id']])) ? $rowById[(string)$s['row_id']] : null;
            $secId = (string)($s['section_id'] ?? ($rowObj['section_id'] ?? ''));
            $secObj = ($secId !== '' && isset($secById[$secId])) ? $secById[$secId] : null;
            $rowLabel = trim((string)($s['row_label'] ?? ($rowObj['name'] ?? 'A'))) ?: 'A';
            $code = trim((string)($s['seat_code'] ?? $s['code'] ?? "{$rowLabel}-{$rawNum}"));
            if ($code === '' || isset($disabledSet[$code]) || !empty($s['disabled']) || (isset($s['is_active']) && $s['is_active'] === false)) {
                continue;
            }
            if (isset($seenCodes[$code])) {
                $code = "{$rowLabel}-{$rawNum}-" . (count($out) + 1);
            }
            $seenCodes[$code] = true;
            $out[] = [
                'section_name' => (string)($s['section_name'] ?? ($secObj['name'] ?? 'همکف')),
                'row_label' => $rowLabel,
                'seat_number' => (int)$rawNum,
                'seat_code' => $code,
                'pos_x' => (int)round((float)($s['pos_x'] ?? $s['x'] ?? 0)),
                'pos_y' => (int)round((float)($s['pos_y'] ?? $s['y'] ?? 0)),
                'section_color' => (string)($s['section_color'] ?? $s['color'] ?? ($secObj['color'] ?? '#7C3AED')),
                'is_guest_zone' => (!empty($s['is_guest_zone']) || ($secObj['zone_type'] ?? '') === 'guest') ? 1 : 0,
                'row_id' => (string)($s['row_id'] ?? ($rowObj['id'] ?? $rowLabel)),
                'section_id' => (string)($s['section_id'] ?? ($secObj['id'] ?? 'default')),
                'seat_size' => (int)($s['seat_size'] ?? $s['size'] ?? ($rowObj['seat_size'] ?? 32)),
                'rotation' => (float)($s['rotation'] ?? ($rowObj['rotation'] ?? 0)),
            ];
        }
        return $out;
    }

    // Legacy fallback: generate seats from sections definition if seats_json is empty
    foreach ($sections as $sIdx => $sec) {
        if (!is_array($sec)) {
            continue;
        }
        $rowLabels = is_array($sec['row_labels'] ?? null) ? $sec['row_labels'] : [];
        $seatsPerRow = max(1, (int)($sec['seats_per_row'] ?? 0));
        $yOffset = 70 + $sIdx * 240;
        foreach ($rowLabels as $rIdx => $rLbl) {
            $rStr = trim((string)$rLbl);
            if ($rStr === '') {
                continue;
            }
            for ($sn = 1; $sn <= $seatsPerRow; $sn++) {
                $code = "{$rStr}-{$sn}";
                if (isset($disabledSet[$code])) {
                    continue;
                }
                $out[] = [
                    'section_name' => (string)($sec['name'] ?? 'همکف'),
                    'row_label' => $rStr,
                    'seat_number' => $sn,
                    'seat_code' => $code,
                    'pos_x' => 70 + ($sn - 1) * 44,
                    'pos_y' => $yOffset + $rIdx * 48,
                    'section_color' => (string)($sec['color'] ?? '#7C3AED'),
                    'is_guest_zone' => ($sec['zone_type'] ?? '') === 'guest' ? 1 : 0,
                    'row_id' => "{$sec['id']}-{$rStr}",
                    'section_id' => (string)($sec['id'] ?? 'default'),
                    'seat_size' => 32,
                    'rotation' => 0.0,
                ];
            }
        }
    }
    return $out;
}

function tikama_compute_session_fill_stats(PDO $pdo, array $event, array $sessions): array
{
    if (empty($sessions)) {
        return [];
    }
    $paidCountStmt = $pdo->prepare(
        "SELECT COUNT(*) FROM tickets t
         WHERE t.session_id = ? AND t.deleted_at IS NULL AND t.status IN ('valid', 'used')
           AND (t.order_id IS NULL OR EXISTS (SELECT 1 FROM orders o WHERE o.id = t.order_id AND o.status IN ('paid', 'completed')))"
    );
    $seatCapStmt = $pdo->prepare(
        "SELECT COUNT(*) FROM hall_seats WHERE session_id = ? AND status != 'permanent_locked'"
    );
    $seatTotalStmt = $pdo->prepare('SELECT COUNT(*) FROM hall_seats WHERE session_id = ?');

    foreach ($sessions as &$s) {
        $sid = (int)$s['id'];
        $paidCountStmt->execute([$sid]);
        $soldPaid = (int)$paidCountStmt->fetchColumn();
        $seatTotalStmt->execute([$sid]);
        $seatTotal = (int)$seatTotalStmt->fetchColumn();
        $effCap = (int)($s['capacity'] ?? 0);
        if ($seatTotal > 0 && (($s['sale_type'] ?? '') === 'seated' || !empty($event['has_seat_map']) || $effCap <= 0)) {
            $seatCapStmt->execute([$sid]);
            $unlockedSeats = (int)$seatCapStmt->fetchColumn();
            if ($unlockedSeats > 0) {
                $effCap = $unlockedSeats;
            }
        }
        $fillPct = $effCap > 0 ? min(100, (int)round(($soldPaid / $effCap) * 100)) : 0;
        $s['sold_count_paid'] = $soldPaid;
        $s['capacity_effective'] = $effCap;
        $s['fill_percent'] = $fillPct;
    }
    unset($s);
    return $sessions;
}

function tikama_sync_event_hero_banner(PDO $pdo, int $eventId, ?bool $showInSlider, string $prevTitle = ''): void
{
    if ($eventId <= 0) {
        return;
    }
    $evStmt = $pdo->prepare('SELECT id, title, slug, cover_image, poster_image, summary, summary_html FROM events WHERE id = ? LIMIT 1');
    $evStmt->execute([$eventId]);
    $ev = $evStmt->fetch(PDO::FETCH_ASSOC);
    if (!$ev) {
        return;
    }

    $bStmt = $pdo->prepare('SELECT * FROM hero_banners WHERE event_id = ? ORDER BY id ASC');
    $bStmt->execute([$eventId]);
    $existingList = $bStmt->fetchAll(PDO::FETCH_ASSOC);
    $existing = $existingList[0] ?? null;

    // De-duplicate legacy extra rows if any
    if (count($existingList) > 1) {
        for ($i = 1; $i < count($existingList); $i++) {
            $pdo->prepare('DELETE FROM hero_banners WHERE id = ?')->execute([(int)$existingList[$i]['id']]);
        }
    }

    $desktopImg = trim((string)($ev['cover_image'] ?: $ev['poster_image'] ?: ''));
    $mobileImg = trim((string)($ev['poster_image'] ?: $desktopImg));
    $targetUrl = '/shows/' . (string)$ev['slug'];
    $evTitle = trim((string)$ev['title']);

    if ($showInSlider === false) {
        if ($existing) {
            $pdo->prepare('UPDATE hero_banners SET is_active = 0, target_url = ?, updated_at = NOW() WHERE id = ?')
                ->execute([$targetUrl, (int)$existing['id']]);
        }
        return;
    }

    if ($showInSlider === null) {
        if ($existing) {
            $newTitle = ((string)$existing['title'] === '' || ($prevTitle !== '' && (string)$existing['title'] === $prevTitle))
                ? $evTitle
                : (string)$existing['title'];
            $pdo->prepare(
                'UPDATE hero_banners SET title = ?, target_url = ?, link_url = ?, desktop_image_url = ?, desktop_image = ?, mobile_image_url = ?, mobile_image = ?, updated_at = NOW() WHERE id = ?'
            )->execute([
                $newTitle,
                $targetUrl,
                $targetUrl,
                $desktopImg !== '' ? $desktopImg : (string)$existing['desktop_image_url'],
                $desktopImg !== '' ? $desktopImg : (string)$existing['desktop_image'],
                $mobileImg !== '' ? $mobileImg : (string)$existing['mobile_image_url'],
                $mobileImg !== '' ? $mobileImg : (string)$existing['mobile_image'],
                (int)$existing['id'],
            ]);
        }
        return;
    }

    // $showInSlider === true
    if ($desktopImg === '' && $mobileImg === '') {
        return;
    }

    if ($existing) {
        $newTitle = ((string)$existing['title'] === '' || ($prevTitle !== '' && (string)$existing['title'] === $prevTitle))
            ? $evTitle
            : (string)$existing['title'];
        $pdo->prepare(
            'UPDATE hero_banners SET title = ?, target_url = ?, link_url = ?, desktop_image_url = ?, desktop_image = ?, mobile_image_url = ?, mobile_image = ?, is_active = 1, updated_at = NOW() WHERE id = ?'
        )->execute([$newTitle, $targetUrl, $targetUrl, $desktopImg, $desktopImg, $mobileImg, $mobileImg, (int)$existing['id']]);
    } else {
        $maxOrder = (int)$pdo->query('SELECT COALESCE(MAX(sort_order), -1) FROM hero_banners')->fetchColumn();
        $pdo->prepare(
            'INSERT INTO hero_banners (event_id, title, subtitle, button_text, cta_text, target_url, link_url, desktop_image_url, desktop_image, mobile_image_url, mobile_image, display_duration_ms, sort_order, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 5000, ?, 1)'
        )->execute([
            $eventId,
            $evTitle,
            '',
            'مشاهده',
            'مشاهده',
            $targetUrl,
            $targetUrl,
            $desktopImg,
            $desktopImg,
            $mobileImg,
            $mobileImg,
            $maxOrder + 1,
        ]);
    }
}

function tikama_sanitize_seats_for_caller(array $seats, ?array $user): array
{
    $isSuper = ($user['role'] ?? '') === 'super_admin';
    $callerRepId = ($user && ($user['role'] ?? '') === 'sales_rep') ? (int)($user['rep_id'] ?? 0) : 0;

    return array_map(static function (array $s) use ($isSuper, $callerRepId): array {
        $isPermLocked = (($s['status'] ?? '') === 'permanent_locked');
        if ($isPermLocked) {
            $s['is_permanent_locked'] = true;
        }
        $seatRepId = (int)($s['issued_by_rep_id'] ?? 0);
        if (($s['status'] ?? '') === 'guest' && !$isSuper && (!$callerRepId || $seatRepId !== $callerRepId)) {
            $s['status'] = 'sold';
            unset($s['guest_ticket_id'], $s['guest_buyer_name'], $s['owner_rep_name'], $s['rep_username_snapshot'], $s['issued_by_rep_id']);
        } elseif (!$isSuper && !$callerRepId) {
            unset($s['guest_buyer_name'], $s['owner_rep_name'], $s['rep_username_snapshot']);
        }
        return $s;
    }, $seats);
}

if (!function_exists('tikama_serialize_hero_banner')) {
    function tikama_serialize_hero_banner(array $row): array
    {
        $desktop = (string)($row['desktop_image_url'] ?: ($row['desktop_image'] ?? ''));
        $mobile = (string)($row['mobile_image_url'] ?: ($row['mobile_image'] ?? '') ?: $desktop);
        $target = (string)($row['target_url'] ?: ($row['link_url'] ?? ''));
        $btn = (string)($row['button_text'] ?: ($row['cta_text'] ?? ''));
        $dur = (int)($row['display_duration_ms'] ?: ($row['duration_ms'] ?? 5000));
        $clamp = static fn($v, int $fb = 50): int => is_numeric($v) ? max(0, min(100, (int)round((float)$v))) : $fb;
        $fx = $clamp($row['focal_x'] ?? null, 50);
        $fy = $clamp($row['focal_y'] ?? null, 50);
        $mfx = $clamp($row['mobile_focal_x'] ?? null, $fx);
        $mfy = $clamp($row['mobile_focal_y'] ?? null, $fy);
        return [
            'id' => (int)$row['id'],
            'event_id' => !empty($row['event_id']) ? (int)$row['event_id'] : null,
            'title' => (string)($row['title'] ?? ''),
            'subtitle' => (string)($row['subtitle'] ?? ''),
            'button_text' => $btn,
            'cta_label' => $btn,
            'target_url' => $target,
            'link_url' => $target,
            'desktop_image_url' => $desktop,
            'desktop_image' => $desktop,
            'mobile_image_url' => $mobile,
            'mobile_image' => $mobile,
            'display_duration_ms' => max(1500, $dur),
            'focal_x' => $fx,
            'focal_y' => $fy,
            'mobile_focal_x' => $mfx,
            'mobile_focal_y' => $mfy,
            'starts_at' => $row['starts_at'] ?? null,
            'ends_at' => $row['ends_at'] ?? null,
            'sort_order' => (int)($row['sort_order'] ?? 0),
            'is_active' => (int)($row['is_active'] ?? 1),
            'created_at' => $row['created_at'] ?? null,
            'updated_at' => $row['updated_at'] ?? null,
        ];
    }
}

function tikama_hydrate_payment_gateway(array $gw, array $env): array
{
    $gw['api_key'] = tikama_decrypt_secret((string)($gw['api_key_enc'] ?? ''), $env);
    $gw['password'] = tikama_decrypt_secret((string)($gw['password_enc'] ?? ''), $env);
    $cfg = json_decode((string)($gw['config_json'] ?? '{}'), true);
    if (!is_array($cfg)) {
        $cfg = [];
    }
    if (!empty($cfg['sign_key_enc']) && empty($cfg['sign_key'])) {
        $cfg['sign_key'] = tikama_decrypt_secret((string)$cfg['sign_key_enc'], $env);
    }
    $gw['sign_key'] = (string)($cfg['sign_key'] ?? '');
    $gw['config'] = $cfg;
    return $gw;
}

function tikama_hydrate_sms_gateway(array $gw, array $env): array
{
    $gw['api_key'] = tikama_decrypt_secret((string)($gw['api_key_enc'] ?? ''), $env);
    $gw['password'] = tikama_decrypt_secret((string)($gw['password_enc'] ?? ''), $env);
    $cfg = json_decode((string)($gw['config_json'] ?? '{}'), true);
    $gw['config'] = is_array($cfg) ? $cfg : [];
    return $gw;
}

function tikama_audit_log(PDO $pdo, ?int $actorId, string $actorName, string $action, string $entityType, string|int $entityId, array $details = [], string $ip = ''): void
{
    try {
        $stmt = $pdo->prepare(
            'INSERT INTO audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, details_json, ip_address)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            $actorId,
            $actorName ?: 'System',
            $action,
            $entityType,
            (string)$entityId,
            json_encode(tikama_redact_sensitive($details), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            $ip ?: tikama_client_ip(),
        ]);
    } catch (Throwable) {
    }
}

function tikama_upsert_contact_link(PDO $pdo, array $data): ?int
{
    $mobile = tikama_normalize_mobile((string)($data['mobile'] ?? ''));
    if ($mobile === '') {
        return null;
    }
    $names = tikama_split_name((string)($data['full_name'] ?? ''), (string)($data['first_name'] ?? ''), (string)($data['last_name'] ?? ''));
    $source = (string)($data['source'] ?? 'purchase');
    $email = trim((string)($data['email'] ?? ''));

    $chk = $pdo->prepare('SELECT id, first_name, last_name, full_name, email, deleted_at FROM contacts WHERE mobile = ? LIMIT 1');
    $chk->execute([$mobile]);
    $existing = $chk->fetch(PDO::FETCH_ASSOC);

    if ($existing) {
        $cid = (int)$existing['id'];
        $f = $existing['first_name'] !== '' ? $existing['first_name'] : $names['first_name'];
        $l = $existing['last_name'] !== '' ? $existing['last_name'] : $names['last_name'];
        $fn = $existing['full_name'] !== '' ? $existing['full_name'] : ($names['full_name'] ?: $mobile);
        $em = $existing['email'] !== '' ? $existing['email'] : $email;
        $pdo->prepare('UPDATE contacts SET first_name = ?, last_name = ?, full_name = ?, email = ?, deleted_at = NULL, updated_at = NOW() WHERE id = ?')
            ->execute([$f, $l, $fn, $em, $cid]);
    } else {
        $pdo->prepare(
            'INSERT INTO contacts (first_name, last_name, full_name, mobile, email, sms_consent, consent_source, source)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
        )->execute([$names['first_name'], $names['last_name'], $names['full_name'] ?: $mobile, $mobile, $email, $source, $source]);
        $cid = (int)$pdo->lastInsertId();
    }

    $eventId = !empty($data['event_id']) ? (int)$data['event_id'] : null;
    $sessionId = !empty($data['session_id']) ? (int)$data['session_id'] : null;
    $orderId = !empty($data['order_id']) ? (int)$data['order_id'] : null;
    $ticketId = !empty($data['ticket_id']) ? (int)$data['ticket_id'] : null;
    $relType = (string)($data['relation_type'] ?? 'purchase');

    if ($eventId || $sessionId || $orderId || $ticketId) {
        $evTitle = (string)($data['event_title'] ?? '');
        $sessTitle = (string)($data['session_title'] ?? '');
        $sessJalali = (string)($data['session_jalali'] ?? '');
        $dup = $pdo->prepare(
            'SELECT id FROM contact_event_links
             WHERE contact_id = ? AND COALESCE(event_id, 0) = ? AND COALESCE(session_id, 0) = ? AND COALESCE(order_id, 0) = ? AND COALESCE(ticket_id, 0) = ?
             LIMIT 1'
        );
        $dup->execute([$cid, $eventId ?? 0, $sessionId ?? 0, $orderId ?? 0, $ticketId ?? 0]);
        if (!$dup->fetch()) {
            $pdo->prepare(
                'INSERT INTO contact_event_links (contact_id, event_id, session_id, order_id, ticket_id, relation_type, event_title_snapshot, session_title_snapshot, session_jalali_snapshot)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$cid, $eventId, $sessionId, $orderId, $ticketId, $relType, $evTitle, $sessTitle, $sessJalali]);
        }
    }
    return $cid;
}

function tikama_backfill_contacts(PDO $pdo): array
{
    $syncedOrders = 0;
    $syncedTickets = 0;
    $syncedUsers = 0;

    $orders = $pdo->query(
        'SELECT o.id, o.event_id, o.session_id, o.buyer_name, o.buyer_first_name, o.buyer_last_name, o.buyer_mobile, o.buyer_email, o.channel, o.is_guest,
                e.title AS event_title, s.title AS session_title, s.jalali_date AS session_jalali
         FROM orders o
         LEFT JOIN events e ON e.id = o.event_id
         LEFT JOIN event_sessions s ON s.id = o.session_id
         WHERE o.buyer_mobile IS NOT NULL AND o.buyer_mobile != \'\''
    )->fetchAll(PDO::FETCH_ASSOC);
    foreach ($orders as $o) {
        $rel = !empty($o['is_guest']) ? 'guest_ticket' : (($o['channel'] ?? '') === 'representative' ? 'rep_sale' : 'purchase');
        $cid = tikama_upsert_contact_link($pdo, [
            'mobile' => $o['buyer_mobile'],
            'full_name' => $o['buyer_name'],
            'first_name' => $o['buyer_first_name'],
            'last_name' => $o['buyer_last_name'],
            'email' => $o['buyer_email'],
            'source' => $rel,
            'relation_type' => $rel,
            'event_id' => $o['event_id'],
            'session_id' => $o['session_id'],
            'order_id' => $o['id'],
            'event_title' => $o['event_title'] ?? '',
            'session_title' => $o['session_title'] ?? '',
            'session_jalali' => $o['session_jalali'] ?? '',
        ]);
        if ($cid) {
            $syncedOrders++;
        }
    }

    $tickets = $pdo->query(
        'SELECT t.id, t.event_id, t.session_id, t.order_id, t.buyer_name, t.buyer_mobile, t.is_guest,
                e.title AS event_title, s.title AS session_title, s.jalali_date AS session_jalali
         FROM tickets t
         LEFT JOIN events e ON e.id = t.event_id
         LEFT JOIN event_sessions s ON s.id = t.session_id
         WHERE t.deleted_at IS NULL AND t.buyer_mobile IS NOT NULL AND t.buyer_mobile != \'\''
    )->fetchAll(PDO::FETCH_ASSOC);
    foreach ($tickets as $t) {
        $rel = !empty($t['is_guest']) ? 'guest_ticket' : 'purchase';
        $cid = tikama_upsert_contact_link($pdo, [
            'mobile' => $t['buyer_mobile'],
            'full_name' => $t['buyer_name'],
            'source' => $rel,
            'relation_type' => $rel,
            'event_id' => $t['event_id'],
            'session_id' => $t['session_id'],
            'order_id' => $t['order_id'],
            'ticket_id' => $t['id'],
            'event_title' => $t['event_title'] ?? '',
            'session_title' => $t['session_title'] ?? '',
            'session_jalali' => $t['session_jalali'] ?? '',
        ]);
        if ($cid) {
            $syncedTickets++;
        }
    }

    $users = $pdo->query('SELECT id, full_name, first_name, last_name, mobile, email FROM users WHERE role = \'customer\'')->fetchAll(PDO::FETCH_ASSOC);
    foreach ($users as $u) {
        $cid = tikama_upsert_contact_link($pdo, [
            'mobile' => $u['mobile'],
            'full_name' => $u['full_name'],
            'first_name' => $u['first_name'],
            'last_name' => $u['last_name'],
            'email' => $u['email'],
            'source' => 'registration',
        ]);
        if ($cid) {
            $syncedUsers++;
        }
    }

    return ['syncedOrders' => $syncedOrders, 'syncedTickets' => $syncedTickets, 'syncedUsers' => $syncedUsers];
}

function tikama_stream_xlsx(string $filename, string $sheetName, array $headers, array $rows): never
{
    if (!class_exists('ZipArchive')) {
        tikama_json_response(500, ['error' => 'افزونه ZipArchive روی PHP فعال نیست.']);
    }
    $esc = static fn (string $v): string => htmlspecialchars($v, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    $colLetter = static function (int $idx): string {
        $s = '';
        $n = $idx;
        while ($n >= 0) {
            $s = chr(65 + ($n % 26)) . $s;
            $n = intdiv($n, 26) - 1;
        }
        return $s;
    };

    $sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetData>';
    $allRows = array_merge([$headers], $rows);
    foreach ($allRows as $rIdx => $row) {
        $rNum = $rIdx + 1;
        $sheetXml .= "<row r=\"{$rNum}\">";
        foreach ($row as $cIdx => $cellVal) {
            $ref = $colLetter((int)$cIdx) . $rNum;
            $strVal = (string)($cellVal ?? '');
            $sheetXml .= "<c r=\"{$ref}\" t=\"inlineStr\"><is><t>" . $esc($strVal) . '</t></is></c>';
        }
        $sheetXml .= '</row>';
    }
    $sheetXml .= '</sheetData></worksheet>';

    $tmp = tempnam(sys_get_temp_dir(), 'tikama_xlsx_');
    $zip = new ZipArchive();
    $zip->open($tmp, ZipArchive::OVERWRITE | ZipArchive::CREATE);
    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' . $esc($sheetName) . '" sheetId="1" r:id="rId1"/></sheets></workbook>');
    $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
    $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml);
    $zip->close();

    $bytes = (string)file_get_contents($tmp);
    @unlink($tmp);

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . basename($filename) . '"');
    header('Content-Length: ' . strlen($bytes));
    header('Cache-Control: no-store');
    echo $bytes;
    exit;
}

function tikama_normalize_tag_color(?string $raw): string
{
    $c = strtolower(trim((string)$raw));
    return in_array($c, ['violet', 'rose', 'amber', 'emerald', 'sky', 'slate'], true) ? $c : 'violet';
}

function tikama_attach_session_tags(PDO $pdo, array $sessions): array
{
    if (empty($sessions)) {
        return [];
    }
    $ids = array_values(array_unique(array_filter(array_map(static fn ($s) => (int)($s['id'] ?? 0), $sessions), static fn ($n) => $n > 0)));
    if (empty($ids)) {
        return array_map(static function ($s) {
            $s['tags'] = [];
            return $s;
        }, $sessions);
    }
    $bySess = [];
    try {
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $pdo->prepare("SELECT id, session_id, label, color, sort_order, created_at FROM session_tags WHERE session_id IN ({$ph}) AND TRIM(COALESCE(label, '')) != '' ORDER BY sort_order ASC, id ASC");
        $stmt->execute($ids);
        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $sid = (int)$row['session_id'];
            $row['id'] = (int)$row['id'];
            $row['session_id'] = $sid;
            $row['sort_order'] = (int)$row['sort_order'];
            $row['color'] = tikama_normalize_tag_color((string)($row['color'] ?? 'violet'));
            $bySess[$sid][] = $row;
        }
    } catch (Throwable) {
        // Ignore if session_tags not created yet on a read before sync
    }
    foreach ($sessions as &$s) {
        $sid = (int)($s['id'] ?? 0);
        $s['tags'] = $bySess[$sid] ?? [];
    }
    unset($s);
    return $sessions;
}

function tikama_sync_session_tags(PDO $pdo, int $sessionId, mixed $rawTags): array
{
    if (!is_array($rawTags)) {
        $rows = tikama_attach_session_tags($pdo, [['id' => $sessionId]]);
        return $rows[0]['tags'] ?? [];
    }
    $pdo->prepare('DELETE FROM session_tags WHERE session_id = ?')->execute([$sessionId]);
    $ins = $pdo->prepare('INSERT INTO session_tags (session_id, label, color, sort_order) VALUES (?, ?, ?, ?)');
    $idx = 0;
    foreach ($rawTags as $t) {
        if (!is_array($t)) {
            continue;
        }
        $label = mb_substr(trim((string)($t['label'] ?? '')), 0, 64, 'UTF-8');
        if ($label === '') {
            continue;
        }
        $color = tikama_normalize_tag_color((string)($t['color'] ?? 'violet'));
        $sortOrder = isset($t['sort_order']) ? (int)$t['sort_order'] : $idx;
        $ins->execute([$sessionId, $label, $color, $sortOrder]);
        $idx++;
    }
    $rows = tikama_attach_session_tags($pdo, [['id' => $sessionId]]);
    return $rows[0]['tags'] ?? [];
}

function tikama_validate_and_compute_discount(
    PDO $pdo,
    string $rawCode,
    int $eventId,
    int $sessionId,
    array $seatIds,
    int $quantity,
    int $fallbackSubtotal,
    string $buyerMobile = ''
): array {
    $code = strtoupper(trim(tikama_digits_ascii($rawCode)));
    if ($code === '') {
        return ['valid' => false, 'status' => 400, 'error' => 'لطفاً کد تخفیف را وارد کنید.'];
    }
    $stmt = $pdo->prepare('SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1');
    $stmt->execute([$code]);
    $disc = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$disc) {
        return ['valid' => false, 'status' => 404, 'error' => 'کد تخفیف معتبر نیست یا غیرفعال شده است.'];
    }

    $resolvedEventId = $eventId;
    $authoritativeSubtotal = max(0, $fallbackSubtotal);
    if ($sessionId > 0) {
        $sStmt = $pdo->prepare('SELECT id, event_id, price_toman, sale_type FROM event_sessions WHERE id = ? LIMIT 1');
        $sStmt->execute([$sessionId]);
        $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
        if ($sess) {
            $resolvedEventId = (int)$sess['event_id'];
            $cleanSeatIds = array_values(array_filter(array_map('intval', $seatIds), static fn ($n) => $n > 0));
            if (!empty($cleanSeatIds)) {
                $ph = implode(',', array_fill(0, count($cleanSeatIds), '?'));
                $seatStmt = $pdo->prepare("SELECT price_toman FROM hall_seats WHERE session_id = ? AND id IN ({$ph})");
                $seatStmt->execute(array_merge([$sessionId], $cleanSeatIds));
                $seatPrices = $seatStmt->fetchAll(PDO::FETCH_COLUMN);
                if (count($seatPrices) === count($cleanSeatIds)) {
                    $authoritativeSubtotal = array_sum(array_map('intval', $seatPrices));
                }
            } else {
                $qty = max(1, min(20, $quantity));
                $authoritativeSubtotal = max(0, (int)$sess['price_toman']) * $qty;
            }
        }
    }

    if (!empty($disc['starts_at']) && strtotime((string)$disc['starts_at']) > time()) {
        return ['valid' => false, 'status' => 400, 'error' => 'زمان شروع استفاده از این کد تخفیف هنوز فرا نرسیده است.'];
    }
    if (!empty($disc['ends_at']) && strtotime((string)$disc['ends_at']) < time()) {
        return ['valid' => false, 'status' => 400, 'error' => 'مهلت استفاده از این کد تخفیف به پایان رسیده است.'];
    }
    if ((int)$disc['max_uses'] > 0 && (int)$disc['used_count'] >= (int)$disc['max_uses']) {
        return ['valid' => false, 'status' => 400, 'error' => 'ظرفیت استفاده از این کد تخفیف به پایان رسیده است.'];
    }

    $deStmt = $pdo->prepare('SELECT event_id FROM discount_events WHERE discount_id = ?');
    $deStmt->execute([(int)$disc['id']]);
    $mappedEvIds = array_map('intval', $deStmt->fetchAll(PDO::FETCH_COLUMN));
    if (empty($mappedEvIds) && !empty($disc['event_id'])) {
        $mappedEvIds = [(int)$disc['event_id']];
    }
    $appliesAll = array_key_exists('applies_to_all_events', $disc) && $disc['applies_to_all_events'] !== null
        ? ((int)$disc['applies_to_all_events'] === 1)
        : empty($mappedEvIds);
    if (!$appliesAll && ($resolvedEventId <= 0 || !in_array($resolvedEventId, $mappedEvIds, true))) {
        return ['valid' => false, 'status' => 400, 'error' => 'این کد تخفیف برای رویداد انتخاب‌شده معتبر نیست.'];
    }

    $perLimit = max(0, (int)($disc['per_customer_limit'] ?? 0));
    if ($perLimit > 0 && $buyerMobile !== '') {
        $cntStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM orders
             WHERE UPPER(discount_code) = UPPER(?) AND buyer_mobile = ? AND status IN ('pending_payment', 'paid', 'completed')"
        );
        $cntStmt->execute([(string)$disc['code'], $buyerMobile]);
        if ((int)$cntStmt->fetchColumn() >= $perLimit) {
            return ['valid' => false, 'status' => 400, 'error' => 'سقف استفاده مجاز شما از این کد تخفیف تکمیل شده است.'];
        }
    }

    $val = max(0, (int)$disc['value']);
    $rawDiscount = $disc['type'] === 'percent'
        ? (int)round($authoritativeSubtotal * min(100, $val) / 100)
        : min($authoritativeSubtotal, $val);
    $maxDisc = max(0, (int)($disc['max_discount_toman'] ?? 0));
    $discountToman = ($disc['type'] === 'percent' && $maxDisc > 0) ? min($rawDiscount, $maxDisc) : $rawDiscount;
    $discountToman = max(0, min($authoritativeSubtotal, $discountToman));
    $finalTotalToman = max(0, $authoritativeSubtotal - $discountToman);

    return [
        'valid' => true,
        'discount' => $disc,
        'code' => (string)$disc['code'],
        'type' => (string)$disc['type'],
        'value' => $val,
        'max_discount_toman' => $maxDisc,
        'discountType' => $discountToman > 0 ? 'promo_code' : 'none',
        'sessionDiscountPercent' => 0,
        'sessionDiscountToman' => 0,
        'promoDiscountToman' => $discountToman,
        'subtotalToman' => $authoritativeSubtotal,
        'discountToman' => $discountToman,
        'finalTotalToman' => $finalTotalToman,
        'subtotal_toman' => $authoritativeSubtotal,
        'discount_toman' => $discountToman,
        'final_toman' => $finalTotalToman,
    ];
}

function tikama_compute_session_discount_breakdown(
    int $originalSubtotal,
    ?array $session,
    int $promoDiscountToman = 0,
    bool $hasValidPromo = false
): array {
    $subtotal = max(0, $originalSubtotal);
    $sessEnabled = !empty($session['discount_enabled']);
    $sessPct = $sessEnabled ? max(0.0, min(100.0, round((float)($session['discount_percent'] ?? 0), 2))) : 0.0;

    if ($hasValidPromo) {
        $cleanPromo = max(0, min($subtotal, $promoDiscountToman));
        return [
            'originalSubtotalToman' => $subtotal,
            'discountType' => $cleanPromo > 0 ? 'promo_code' : 'none',
            'sessionDiscountPercent' => 0.0,
            'sessionDiscountToman' => 0,
            'promoDiscountToman' => $cleanPromo,
            'discountToman' => $cleanPromo,
            'totalToman' => max(0, $subtotal - $cleanPromo),
        ];
    }

    if ($sessEnabled && $sessPct > 0) {
        $sessDiscAmt = max(0, min($subtotal, (int)round(($subtotal * $sessPct) / 100)));
        return [
            'originalSubtotalToman' => $subtotal,
            'discountType' => $sessDiscAmt > 0 ? 'session' : 'none',
            'sessionDiscountPercent' => $sessPct,
            'sessionDiscountToman' => $sessDiscAmt,
            'promoDiscountToman' => 0,
            'discountToman' => $sessDiscAmt,
            'totalToman' => max(0, $subtotal - $sessDiscAmt),
        ];
    }

    return [
        'originalSubtotalToman' => $subtotal,
        'discountType' => 'none',
        'sessionDiscountPercent' => 0.0,
        'sessionDiscountToman' => 0,
        'promoDiscountToman' => 0,
        'discountToman' => 0,
        'totalToman' => $subtotal,
    ];
}

function tikama_normalize_stage_geometry(?array $raw, int $canvasWidth = 960): array
{
    $validShapes = ['ellipse', 'rectangle', 'square', 'circle'];
    $rawShape = strtolower(trim((string)($raw['stage_shape'] ?? 'rectangle')));
    $shape = in_array($rawShape, $validShapes, true) ? $rawShape : 'rectangle';

    $toNumOrNull = static function ($v, float $min, float $max): ?float {
        if ($v === null || $v === '' || !is_numeric($v)) {
            return null;
        }
        return round(max($min, min($max, (float)$v)), 1);
    };

    $w = $toNumOrNull($raw['stage_width'] ?? null, 40, 2400);
    $h = $toNumOrNull($raw['stage_height'] ?? null, 28, 1200);
    if ($shape === 'square' || $shape === 'circle') {
        if ($w !== null && $h === null) {
            $h = $w;
        } elseif ($h !== null && $w === null) {
            $w = $h;
        } elseif ($w !== null && $h !== null) {
            $side = round(max($w, $h));
            $w = $side;
            $h = $side;
        }
    }
    $x = $toNumOrNull($raw['stage_x'] ?? null, 0, max(2400, $canvasWidth * 2));
    $y = $toNumOrNull($raw['stage_y'] ?? null, 0, 2400);

    return [
        'stage_shape' => $shape,
        'stage_x' => $x,
        'stage_y' => $y,
        'stage_width' => $w,
        'stage_height' => $h,
    ];
}


