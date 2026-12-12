<?php
/**
 * TIKAMA | تیکاما — Core PHP 8.2 Runtime Bootstrap, Security, Crypto, Jalali & DB Helpers
 */
declare(strict_types=1);

const TIKAMA_APP_VERSION = '4.0.0';
const TIKAMA_SCHEMA_VERSION = '2026.12.12-v2';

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
    try {
        $verStmt = $pdo->prepare("SELECT config_value FROM system_config WHERE config_key = 'schema_version' LIMIT 1");
        $verStmt->execute();
        $cur = (string)$verStmt->fetchColumn();
        if ($cur === TIKAMA_SCHEMA_VERSION) {
            return;
        }
    } catch (Throwable) {
        // Table may not exist yet or partial install
    }

    $dbName = (string)($env['DB_DATABASE'] ?? '');
    if ($dbName === '') {
        return;
    }

    // Ensure non-destructive parity tables exist
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS error_logs (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS user_favorites (
            user_id BIGINT UNSIGNED NOT NULL,
            event_id BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, event_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS system_backups (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            version VARCHAR(40) NOT NULL,
            filename VARCHAR(255) NOT NULL,
            size_bytes BIGINT NOT NULL DEFAULT 0,
            note TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS site_terms_versions (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            version_number INT NOT NULL,
            title VARCHAR(255) NOT NULL,
            content LONGTEXT NOT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_by_user_id BIGINT UNSIGNED NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    // Safe column additions checked via information_schema.COLUMNS (works cleanly on both MySQL 8.0 and MariaDB 10.6)
    $columnSpecs = [
        'sales_representatives' => [
            'fixed_amount_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'tiered_rules_json' => 'LONGTEXT NULL',
            'original_username' => "VARCHAR(120) DEFAULT ''",
            'deleted_at' => 'DATETIME NULL',
            'deleted_by_user_id' => 'BIGINT UNSIGNED NULL',
        ],
        'events' => [
            'exclude_from_bestsellers' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'is_archived' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'archive_override' => "ENUM('auto','archived','active') NOT NULL DEFAULT 'auto'",
            'archived_at' => "VARCHAR(64) DEFAULT ''",
            'pre_show_notice_html' => 'LONGTEXT NULL',
            'pre_show_notice_style_json' => 'TEXT NULL',
        ],
        'event_sessions' => [
            'sale_type' => "VARCHAR(24) NOT NULL DEFAULT 'seated'",
            'access_status' => "ENUM('draft','reps_only','public') NOT NULL DEFAULT 'public'",
            'rep_access_enabled' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'online_sale_status' => "ENUM('disabled','scheduled','active','paused','sold_out') NOT NULL DEFAULT 'active'",
            'pricing_locked' => 'TINYINT(1) NOT NULL DEFAULT 0',
        ],
        'payment_gateways' => [
            'config_json' => 'JSON NULL',
            'capabilities_json' => 'JSON NULL',
            'sort_order' => 'INT NOT NULL DEFAULT 10',
        ],
        'sms_gateways' => [
            'api_variant' => "VARCHAR(40) NOT NULL DEFAULT 'default'",
            'config_json' => 'JSON NULL',
            'capabilities_json' => 'JSON NULL',
            'last_credit_amount' => 'DECIMAL(18,2) NULL',
            'last_credit_checked_at' => 'DATETIME NULL',
        ],
        'orders' => [
            'ticket_number' => "VARCHAR(16) DEFAULT ''",
            'rep_username_snapshot' => "VARCHAR(120) DEFAULT ''",
            'site_fee_toman' => 'BIGINT NOT NULL DEFAULT 0',
            'site_fee_percent' => 'DECIMAL(5,2) NOT NULL DEFAULT 5.00',
        ],
        'tickets' => [
            'ticket_number' => "VARCHAR(16) DEFAULT ''",
            'sale_type' => "VARCHAR(24) DEFAULT 'seated'",
            'rep_batch_key' => "VARCHAR(64) DEFAULT ''",
            'rep_username_snapshot' => "VARCHAR(120) DEFAULT ''",
            'deleted_at' => 'DATETIME NULL',
        ],
    ];

    $chkCol = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $chkTbl = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?'
    );

    foreach ($columnSpecs as $table => $cols) {
        $chkTbl->execute([$dbName, $table]);
        if ((int)$chkTbl->fetchColumn() === 0) {
            continue;
        }
        foreach ($cols as $colName => $colDef) {
            $chkCol->execute([$dbName, $table, $colName]);
            if ((int)$chkCol->fetchColumn() === 0) {
                try {
                    $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$colName}` {$colDef}");
                } catch (Throwable) {
                    // Ignore concurrent alteration
                }
            }
        }
    }

    try {
        $pdo->prepare(
            'INSERT INTO system_config (config_key, config_value) VALUES (\'schema_version\', ?) ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)'
        )->execute([TIKAMA_SCHEMA_VERSION]);
    } catch (Throwable) {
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
    $hdr = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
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
    @setcookie('tikama_token', $token, [
        'expires' => time() + 7 * 24 * 60 * 60,
        'path' => '/',
        'secure' => tikama_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function tikama_clear_session_cookie(): void
{
    if (headers_sent()) {
        return;
    }
    @setcookie('tikama_token', '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => tikama_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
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

function tikama_evaluate_session_availability(array $event, array $session, string $mode = 'online', int $cutoffMinutes = 0): array
{
    $remaining = max(0, (int)($session['capacity'] ?? 0) - (int)($session['sold_count'] ?? 0));
    if (($session['status'] ?? '') === 'cancelled') {
        return ['allowed' => false, 'reason' => 'این سانس لغو شده است.', 'remaining' => 0];
    }
    if (($session['status'] ?? '') === 'closed') {
        return ['allowed' => false, 'reason' => 'فروش این سانس بسته شده است.', 'remaining' => 0];
    }
    if (($event['sale_status'] ?? '') === 'paused') {
        return ['allowed' => false, 'reason' => 'فروش این رویداد موقتاً متوقف است.', 'remaining' => $remaining];
    }
    if ($remaining <= 0 || ($session['status'] ?? '') === 'sold_out') {
        return ['allowed' => false, 'reason' => 'ظرفیت این سانس تکمیل شده است.', 'remaining' => 0];
    }

    $accessStatus = (string)($session['access_status'] ?? 'public');
    if ($mode === 'rep') {
        if ((int)($session['rep_access_enabled'] ?? 1) === 0) {
            return ['allowed' => false, 'reason' => 'دسترسی نمایندگان برای این سانس غیرفعال است.', 'remaining' => $remaining];
        }
        if ($accessStatus === 'draft' && ($event['sale_status'] ?? '') !== 'draft') {
            return ['allowed' => false, 'reason' => 'این سانس در حالت پیش‌نویس است.', 'remaining' => $remaining];
        }
        return ['allowed' => true, 'reason' => '', 'remaining' => $remaining];
    }

    if ($accessStatus !== 'public') {
        return ['allowed' => false, 'reason' => 'این سانس هنوز برای فروش عمومی باز نشده است.', 'remaining' => $remaining];
    }
    $onlineStatus = (string)($session['online_sale_status'] ?? 'active');
    if ($onlineStatus === 'disabled' || $onlineStatus === 'paused') {
        return ['allowed' => false, 'reason' => 'فروش آنلاین این سانس متوقف است.', 'remaining' => $remaining];
    }
    if ($onlineStatus === 'sold_out') {
        return ['allowed' => false, 'reason' => 'ظرفیت فروش آنلاین تکمیل است.', 'remaining' => 0];
    }
    if (($session['status'] ?? '') === 'paused') {
        return ['allowed' => false, 'reason' => 'فروش این سانس متوقف است.', 'remaining' => $remaining];
    }
    if (!empty($session['sale_starts_at'])) {
        $startTs = strtotime((string)$session['sale_starts_at']);
        if ($startTs !== false && $startTs > time()) {
            return ['allowed' => false, 'reason' => 'زمان فروش آنلاین این سانس هنوز فرا نرسیده است.', 'remaining' => $remaining];
        }
    }
    if (!empty($session['sale_ends_at'])) {
        $endTs = strtotime((string)$session['sale_ends_at']);
        if ($endTs !== false && $endTs < time()) {
            return ['allowed' => false, 'reason' => 'مهلت فروش آنلاین این سانس به پایان رسیده است.', 'remaining' => $remaining];
        }
    }
    if ($cutoffMinutes > 0 && !empty($session['session_date']) && !empty($session['start_time'])) {
        $tStr = trim((string)$session['start_time']);
        if (strlen($tStr) === 5) {
            $tStr .= ':00';
        }
        $sessTs = strtotime((string)$session['session_date'] . ' ' . $tStr . ' +03:30');
        if ($sessTs !== false && time() > ($sessTs - $cutoffMinutes * 60)) {
            return ['allowed' => false, 'reason' => 'مهلت خرید آنلاین پیش از شروع سانس به پایان رسیده است.', 'remaining' => $remaining];
        }
    }
    return ['allowed' => true, 'reason' => '', 'remaining' => $remaining];
}

function tikama_extract_hall_seats(array $mapRow): array
{
    $seatsRaw = json_decode((string)($mapRow['seats_json'] ?? '[]'), true);
    if (!is_array($seatsRaw)) {
        $seatsRaw = [];
    }
    $disabled = json_decode((string)($mapRow['disabled_seats_json'] ?? '[]'), true);
    $disabledSet = is_array($disabled) ? array_flip(array_map('strval', $disabled)) : [];

    $out = [];
    foreach ($seatsRaw as $s) {
        if (!is_array($s)) {
            continue;
        }
        $code = (string)($s['seat_code'] ?? $s['code'] ?? '');
        if ($code === '' && isset($s['row_label'], $s['seat_number'])) {
            $code = $s['row_label'] . '-' . $s['seat_number'];
        }
        if ($code === '' || isset($disabledSet[$code])) {
            continue;
        }
        $out[] = [
            'section_name' => (string)($s['section_name'] ?? 'همکف'),
            'row_label' => (string)($s['row_label'] ?? 'A'),
            'seat_number' => (int)($s['seat_number'] ?? 1),
            'seat_code' => $code,
            'pos_x' => (int)($s['pos_x'] ?? $s['x'] ?? 0),
            'pos_y' => (int)($s['pos_y'] ?? $s['y'] ?? 0),
            'section_color' => (string)($s['section_color'] ?? '#7C3AED'),
            'is_guest_zone' => !empty($s['is_guest_zone']) ? 1 : 0,
            'row_id' => (string)($s['row_id'] ?? ''),
            'section_id' => (string)($s['section_id'] ?? ''),
            'seat_size' => (int)($s['seat_size'] ?? 32),
            'rotation' => (float)($s['rotation'] ?? 0),
        ];
    }
    return $out;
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
