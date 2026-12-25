<?php
/**
 * TIKAMA | تیکاما — Master Pure PHP 8.2 + MariaDB/MySQL REST API Dispatcher (cPanel Shared Hosting)
 * Zero external Composer dependencies. Complete feature parity with the Node.js Express backend.
 */
declare(strict_types=1);

ob_start();

// Enforce UTC timezone for internal timestamps, with Jalali formatting at display boundaries
date_default_timezone_set('UTC');

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/connect_router.php';
require_once __DIR__ . '/pdf_helper.php';
require_once __DIR__ . '/routes_public.php';
require_once __DIR__ . '/routes_auth_customer.php';
require_once __DIR__ . '/routes_orders_payments.php';
require_once __DIR__ . '/routes_admin_events.php';
require_once __DIR__ . '/routes_admin_operations.php';
require_once __DIR__ . '/routes_engagement.php';

// Global uncaught exception and shutdown error handlers
set_exception_handler(static function (Throwable $e): void {
    $reqId = tikama_request_id();
    $env = tikama_load_env();
    try {
        $pdo = tikama_pdo($env);
    } catch (Throwable) {
        $pdo = null;
    }
    tikama_write_error_log($pdo, [
        'source' => 'php_uncaught',
        'level' => 'fatal',
        'request_id' => $reqId,
        'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
        'path' => $_SERVER['REQUEST_URI'] ?? '/',
        'status_code' => 500,
        'message' => $e->getMessage(),
        'stack' => $e->getTraceAsString(),
        'context' => [
            'file' => $e->getFile(),
            'line' => $e->getLine(),
        ],
    ]);
    tikama_json_response(500, [
        'error' => 'خطای غیرمنتظره در سرور رخ داد. شناسه پیگیری در گزارش خطا ثبت شد.',
        'requestId' => $reqId,
    ]);
});

register_shutdown_function(static function (): void {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
        $reqId = tikama_request_id();
        $env = tikama_load_env();
        try {
            $pdo = tikama_pdo($env);
        } catch (Throwable) {
            $pdo = null;
        }
        tikama_write_error_log($pdo, [
            'source' => 'php_fatal',
            'level' => 'fatal',
            'request_id' => $reqId,
            'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
            'path' => $_SERVER['REQUEST_URI'] ?? '/',
            'status_code' => 500,
            'message' => (string)($err['message'] ?? 'Fatal PHP error'),
            'context' => [
                'file' => $err['file'] ?? '',
                'line' => $err['line'] ?? 0,
            ],
        ]);
        tikama_json_response(500, [
            'error' => 'خطای بحرانی در مفسر PHP سرور.',
            'requestId' => $reqId,
        ]);
    }
});

// Load environment configuration
$env = tikama_load_env();

// HTTP Method
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Handle CORS Preflight if applicable
if ($method === 'OPTIONS') {
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}

// Clean and normalize API path
$rawUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
$path = parse_url($rawUri, PHP_URL_PATH) ?? '/';

// If path does not start with /api (e.g. redirected by RewriteRule ^api/(.*)$ api/index.php), normalize
if (!str_starts_with($path, '/api')) {
    $path = '/api/' . ltrim($path, '/');
}
// Strip redundant trailing slashes except for exact /api
if (strlen($path) > 4 && str_ends_with($path, '/')) {
    $path = rtrim($path, '/');
}

// Check database credentials availability
$dbName = (string)($env['DB_DATABASE'] ?? '');
$dbUser = (string)($env['DB_USERNAME'] ?? '');
if ($dbName === '' || $dbUser === '') {
    tikama_json_response(503, [
        'error' => 'تنظیمات دیتابیس در فایل .env هاست یافت نشد یا نصب تکمیل نشده است.',
        'installed' => false,
        'path' => $path,
    ]);
}

try {
    $pdo = tikama_pdo($env);
} catch (Throwable $e) {
    tikama_write_error_log(null, [
        'source' => 'db_connection',
        'level' => 'fatal',
        'message' => 'Database connection failed: ' . $e->getMessage(),
        'path' => $path,
        'status_code' => 503,
    ]);
    tikama_json_response(503, [
        'error' => 'خطا در برقراری اتصال به پایگاه داده MySQL/MariaDB هاست.',
        'installed' => false,
    ]);
}

// Ensure non-destructive parity schema tables are verified
tikama_ensure_mysql_schema($pdo, $env);

// Authenticate session & CSRF origin validation
$secret = tikama_session_secret($env);
[$authUser, $authSource] = tikama_authenticate_request($pdo, $secret);
$GLOBALS['TIKAMA_AUTH_USER'] = $authUser;
tikama_check_csrf_origin($path, $method, $authSource);

// 1. Dispatch Public & Storefront Routes
if (tikama_handle_public_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// 2. Dispatch Authentication & Customer/Staff Portal Routes
if (tikama_handle_auth_customer_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// 3. Dispatch Orders & Payments Routes
if (tikama_handle_orders_payments_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// 4. Dispatch Super Admin Events, Contacts, Campaigns & Discounts Routes
if (tikama_handle_admin_events_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// 5. Dispatch Super Admin Operations, Gateways, SMS, CMS, Support & System Routes
if (tikama_handle_admin_operations_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// 6. Dispatch Engagement Routes (Loyalty, Recommendations, Reviews, Gallery, Push)
if (tikama_handle_engagement_routes($pdo, $env, $method, $path, $authUser)) {
    exit;
}

// Route not matched by any module
tikama_json_response(404, [
    'error' => 'مسیر درخواستی در سرور تیکاما یافت نشد.',
    'path' => $path,
    'method' => $method,
]);
