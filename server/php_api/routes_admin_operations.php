<?php
/**
 * TIKAMA | تیکاما — Admin Representatives, RBAC, Tickets, Reviews, CMS, Banners, Support, Gateways, SMS & System Routes
 */
declare(strict_types=1);

function tikama_all_rep_permissions(): array
{
    return [
        ['key' => 'view_all_events', 'label' => 'مشاهده تمام رویدادها', 'group' => 'دسترسی رویدادها'],
        ['key' => 'view_selected_events', 'label' => 'مشاهده رویدادهای منتخب', 'group' => 'دسترسی رویدادها'],
        ['key' => 'rep_issue_ticket', 'label' => 'صدور بلیت (پنل نماینده)', 'group' => 'بخش‌های پنل نماینده'],
        ['key' => 'rep_view_tickets', 'label' => 'بلیت‌های صادرشده و حذف بلیت', 'group' => 'بخش‌های پنل نماینده'],
        ['key' => 'rep_view_online_report', 'label' => 'گزارش فروش اینترنتی و کارمزد سایت', 'group' => 'بخش‌های پنل نماینده'],
        ['key' => 'rep_check_in', 'label' => 'چک بلیت و اسکن QR با دوربین', 'group' => 'بخش‌های پنل نماینده'],
        ['key' => 'create_order', 'label' => 'ثبت سفارش در سیستم', 'group' => 'فروش و عملیات'],
        ['key' => 'view_prices', 'label' => 'مشاهده قیمت بلیت‌ها', 'group' => 'فروش و عملیات'],
        ['key' => 'view_capacity', 'label' => 'مشاهده ظرفیت سالن‌ها', 'group' => 'فروش و عملیات'],
        ['key' => 'manage_contacts', 'label' => 'مدیریت بانک مخاطبان', 'group' => 'مخاطبان و ارتباطات'],
        ['key' => 'export_contacts', 'label' => 'خروجی اکسل (XLSX) مخاطبان', 'group' => 'مخاطبان و ارتباطات'],
        ['key' => 'send_bulk_sms', 'label' => 'ارسال پیامک گروهی به مخاطبان رویداد و سانس', 'group' => 'مخاطبان و ارتباطات'],
    ];
}

if (!function_exists('tikama_serialize_hero_banner')) {
    function tikama_serialize_hero_banner(array $row): array
    {
        $desktop = (string)($row['desktop_image_url'] ?: ($row['desktop_image'] ?? ''));
        $mobile = (string)($row['mobile_image_url'] ?: ($row['mobile_image'] ?? '') ?: $desktop);
        $target = (string)($row['target_url'] ?: ($row['link_url'] ?? ''));
        $btn = (string)($row['button_text'] ?: ($row['cta_text'] ?? 'مشاهده'));
        $dur = (int)($row['display_duration_ms'] ?: ($row['duration_ms'] ?? 5000));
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
            'starts_at' => $row['starts_at'] ?? null,
            'ends_at' => $row['ends_at'] ?? null,
            'sort_order' => (int)($row['sort_order'] ?? 0),
            'is_active' => (int)($row['is_active'] ?? 1),
            'created_at' => $row['created_at'] ?? null,
            'updated_at' => $row['updated_at'] ?? null,
        ];
    }
}

function tikama_mask_secret(string $secret): string
{
    $s = trim($secret);
    if ($s === '') {
        return '';
    }
    $len = strlen($s);
    if ($len <= 6) {
        return str_repeat('*', $len);
    }
    return substr($s, 0, 3) . str_repeat('*', max(4, $len - 6)) . substr($s, -3);
}

function tikama_public_base_url(): string
{
    $proto = tikama_is_https() ? 'https' : 'http';
    $rawHost = (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? 'localhost');
    $host = explode(',', $rawHost)[0];
    $host = trim($host);
    if (!preg_match('/^[a-zA-Z0-9.\-]+(:\d{1,5})?$/', $host)) {
        $host = 'localhost';
    }
    return "{$proto}://{$host}";
}

function tikama_gateway_callback_url(array $gw): string
{
    $base = tikama_public_base_url();
    $cb = trim((string)($gw['callback_url'] ?? ''));
    $code = rawurlencode((string)($gw['provider_code'] ?? 'default'));
    if ($cb === '') {
        return "{$base}/api/payments/callback/{$code}";
    }
    if (preg_match('#^https?://#i', $cb)) {
        return $cb;
    }
    return $base . (str_starts_with($cb, '/') ? $cb : '/' . $cb);
}

function tikama_payment_adapter_catalog(): array
{
    return [
        [
            'code' => 'zarinpal',
            'displayName' => 'زرین‌پال (ZarinPal)',
            'isVerifiedAdapter' => true,
            'capabilities' => [
                'supportsVerify' => true,
                'supportsInquiry' => true,
                'supportsReverse' => true,
                'supportsFeeCalculation' => true,
                'supportsSandbox' => true,
                'supportsCurrencySwitch' => true,
                'redirectMethod' => 'GET',
                'verifyWindowMinutes' => 30,
                'notes' => 'پشتیبانی کامل از API نسخه ۴ زرین‌پال، محیط Sandbox، ارز تومان/ریال، استعلام وضعیت و برگشت تراکنش.',
            ],
        ],
        [
            'code' => 'payping',
            'displayName' => 'پی‌پینگ (PayPing)',
            'isVerifiedAdapter' => true,
            'capabilities' => [
                'supportsVerify' => true,
                'supportsInquiry' => true,
                'supportsReverse' => false,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'GET',
                'verifyWindowMinutes' => 20,
                'notes' => 'پشتیبانی کامل از PayPing v3 (Bearer Token، بررسی خطای 202/502 و کد 110).',
            ],
        ],
        [
            'code' => 'sep',
            'displayName' => 'سامان / سپ (SEP)',
            'isVerifiedAdapter' => true,
            'capabilities' => [
                'supportsVerify' => true,
                'supportsInquiry' => false,
                'supportsReverse' => true,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'POST',
                'verifyWindowMinutes' => 20,
                'notes' => 'درگاه پرداخت الکترونیک سامان (SEP) با توکن و VerifyTransaction / ReverseTransaction.',
            ],
        ],
        [
            'code' => 'paystar',
            'displayName' => 'پی‌استار (PayStar)',
            'isVerifiedAdapter' => true,
            'capabilities' => [
                'supportsVerify' => true,
                'supportsInquiry' => true,
                'supportsReverse' => false,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'GET',
                'verifyWindowMinutes' => 10,
                'notes' => 'درگاه پی‌استار با امضای دیجیتال HMAC-SHA512 و تطبیق مبلغ ریالی.',
            ],
        ],
        [
            'code' => 'starpay',
            'displayName' => 'استارپی (StarPay)',
            'isVerifiedAdapter' => false,
            'capabilities' => [
                'supportsVerify' => false,
                'supportsInquiry' => false,
                'supportsReverse' => false,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'GET',
                'verifyWindowMinutes' => 15,
                'notes' => 'در انتظار مستندات رسمی API تاییدشده برای فعال‌سازی عملیاتی.',
            ],
        ],
        [
            'code' => 'behpardakht',
            'displayName' => 'به‌پرداخت ملت',
            'isVerifiedAdapter' => false,
            'capabilities' => [
                'supportsVerify' => false,
                'supportsInquiry' => false,
                'supportsReverse' => false,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'POST',
                'verifyWindowMinutes' => 15,
                'notes' => 'در انتظار مستندات اتصال وب‌سرویس/پل پرداخت.',
            ],
        ],
        [
            'code' => 'idpay',
            'displayName' => 'آیدی‌پی (IDPay)',
            'isVerifiedAdapter' => false,
            'capabilities' => [
                'supportsVerify' => false,
                'supportsInquiry' => false,
                'supportsReverse' => false,
                'supportsFeeCalculation' => false,
                'supportsSandbox' => false,
                'supportsCurrencySwitch' => false,
                'redirectMethod' => 'GET',
                'verifyWindowMinutes' => 15,
                'notes' => 'در انتظار مستندات و فعال‌سازی تاییدشده.',
            ],
        ],
    ];
}

function tikama_sms_adapter_catalog(): array
{
    return [
        [
            'code' => 'pino',
            'displayName' => 'پینو اس‌ام‌اس (Pino SMS)',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => true,
                'supportsDeliveryStatus' => true,
                'supportsCancel' => true,
                'supportsPriceCalc' => true,
                'supportsPatternCreate' => true,
                'notes' => 'پشتیبانی کامل از Pino SMS Edge v1: اعتبار، خطوط، ارسال پترن و وب‌سرویس و استعلام تحویل.',
            ],
        ],
        [
            'code' => 'kavenegar',
            'displayName' => 'کاوه‌نگار (Kavenegar)',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => false,
                'supportsDeliveryStatus' => true,
                'supportsCancel' => false,
                'supportsPriceCalc' => false,
                'supportsPatternCreate' => false,
                'notes' => 'ارسال پترن (Lookup)، وب‌سرویس، استعلام اعتبار و وضعیت پیام.',
            ],
        ],
        [
            'code' => 'ippanel',
            'displayName' => 'فراز اس‌ام‌اس / IPPanel',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => false,
                'supportsDeliveryStatus' => false,
                'supportsCancel' => false,
                'supportsPriceCalc' => false,
                'supportsPatternCreate' => false,
                'notes' => 'پشتیبانی از IPPanel Edge و Legacy برای ارسال پترن و وب‌سرویس.',
            ],
        ],
        [
            'code' => 'smsir',
            'displayName' => 'SMS.ir (اس‌ام‌اس.آی‌آر)',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => false,
                'supportsDeliveryStatus' => false,
                'supportsCancel' => false,
                'supportsPriceCalc' => false,
                'supportsPatternCreate' => false,
                'notes' => 'ارسال سریع (Verify) و وب‌سرویس v1 همراه با استعلام اعتبار.',
            ],
        ],
        [
            'code' => 'melipayamak',
            'displayName' => 'ملی‌پیامک (MeliPayamak)',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => false,
                'supportsDeliveryStatus' => true,
                'supportsCancel' => false,
                'supportsPriceCalc' => false,
                'supportsPatternCreate' => false,
                'notes' => 'ارسال پترن (BaseServiceNumber) و وب‌سرویس REST و استعلام وضعیت.',
            ],
        ],
        [
            'code' => 'farapayamak',
            'displayName' => 'فراپیامک (FaraPayamak)',
            'capabilities' => [
                'supportsPattern' => true,
                'supportsWebservice' => true,
                'supportsCredit' => true,
                'supportsNumbers' => false,
                'supportsDeliveryStatus' => true,
                'supportsCancel' => false,
                'supportsPriceCalc' => false,
                'supportsPatternCreate' => false,
                'notes' => 'ارسال پترن و وب‌سرویس REST و استعلام وضعیت.',
            ],
        ],
    ];
}

function tikama_payment_has_credentials(string $providerCode, array $gw): bool
{
    return match (strtolower(trim($providerCode))) {
        'zarinpal' => trim((string)($gw['merchant_id'] ?: $gw['api_key'] ?? '')) !== '',
        'payping' => trim((string)($gw['api_key'] ?? '')) !== '',
        'sep', 'saman' => trim((string)($gw['terminal_id'] ?: $gw['merchant_id'] ?? '')) !== '',
        'paystar' => trim((string)($gw['merchant_id'] ?? '')) !== '' && trim((string)($gw['sign_key'] ?? $gw['password'] ?? '')) !== '',
        default => false,
    };
}

function tikama_load_support_ticket_detail_admin(PDO $pdo, int $ticketId): ?array
{
    $tStmt = $pdo->prepare(
        'SELECT st.*,
                u.full_name AS user_full_name, u.username AS user_username, u.mobile AS user_mobile,
                au.full_name AS assigned_admin_name,
                sr.rep_code AS rep_code
         FROM support_tickets st
         LEFT JOIN users u ON u.id = st.user_id
         LEFT JOIN users au ON au.id = st.assigned_admin_id
         LEFT JOIN sales_representatives sr ON sr.id = st.rep_id
         WHERE st.id = ? LIMIT 1'
    );
    $tStmt->execute([$ticketId]);
    $ticket = $tStmt->fetch(PDO::FETCH_ASSOC);
    if (!$ticket) {
        return null;
    }

    $mStmt = $pdo->prepare(
        'SELECT sm.*, u.username AS sender_username
         FROM support_messages sm
         LEFT JOIN users u ON u.id = sm.sender_user_id
         WHERE sm.ticket_id = ?
         ORDER BY sm.created_at ASC, sm.id ASC'
    );
    $mStmt->execute([$ticketId]);
    $messages = $mStmt->fetchAll(PDO::FETCH_ASSOC);

    $aStmt = $pdo->prepare(
        'SELECT id, ticket_id, message_id, original_name, original_name AS original_filename, mime_type, size_bytes, uploaded_by_user_id, created_at
         FROM support_attachments
         WHERE ticket_id = ?
         ORDER BY id ASC'
    );
    $aStmt->execute([$ticketId]);
    $attachments = $aStmt->fetchAll(PDO::FETCH_ASSOC);

    $attByMsg = [];
    foreach ($attachments as $att) {
        $mid = (int)$att['message_id'];
        $attByMsg[$mid][] = $att;
    }
    foreach ($messages as &$msg) {
        $msg['attachments'] = $attByMsg[(int)$msg['id']] ?? [];
    }
    unset($msg);

    $hStmt = $pdo->prepare(
        'SELECT *, from_status AS old_status, to_status AS new_status
         FROM support_status_history
         WHERE ticket_id = ?
         ORDER BY created_at ASC, id ASC'
    );
    $hStmt->execute([$ticketId]);
    $statusHistory = $hStmt->fetchAll(PDO::FETCH_ASSOC);

    return [
        'ticket' => $ticket,
        'messages' => $messages,
        'statusHistory' => $statusHistory,
    ];
}

function tikama_inspect_wp_plugin_zip(string $zipFilePath, int $sizeBytes): array
{
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('افزونه ZipArchive در PHP فعال نیست.');
    }
    if ($sizeBytes <= 22) {
        throw new RuntimeException('فایل ZIP نامعتبر یا خالی است.');
    }
    if ($sizeBytes > 10 * 1024 * 1024) {
        throw new RuntimeException('حجم فایل ZIP نباید بیشتر از ۱۰ مگابایت باشد.');
    }

    $zip = new ZipArchive();
    if ($zip->open($zipFilePath) !== true) {
        throw new RuntimeException('ساختار استاندارد آرشیو ZIP یافت نشد.');
    }
    $totalEntries = $zip->numFiles;
    if ($totalEntries > 400) {
        $zip->close();
        throw new RuntimeException('تعداد فایل‌های داخل ZIP بیش از حد مجاز است (حداکثر ۴۰۰ فایل).');
    }

    $files = [];
    $endpoints = [];
    $hooks = [];
    $warnings = [];
    $providerScores = [];
    $pluginName = '';
    $paymentSignal = 0;
    $smsSignal = 0;

    $patterns = [
        'zarinpal' => '/zarinpal/i',
        'payping' => '/payping/i',
        'sep' => '/sep\.shaparak|verifyTxnRandomSessionkey|OnlinePG/i',
        'paystar' => '/paystar\.ir/i',
        'pino' => '/pinosite\.com|pino/i',
        'kavenegar' => '/kavenegar/i',
        'ippanel' => '/ippanel|farazsms/i',
        'smsir' => '/sms\.ir/i',
        'melipayamak' => '/melipayamak|payamak-panel/i',
        'farapayamak' => '/farapayamak/i',
    ];
    $smsCodes = ['pino', 'kavenegar', 'ippanel', 'smsir', 'melipayamak', 'farapayamak'];

    for ($i = 0; $i < $totalEntries; $i++) {
        $stat = $zip->statIndex($i);
        if (!is_array($stat)) {
            continue;
        }
        $fileName = (string)($stat['name'] ?? '');
        if (str_contains($fileName, '..') || str_starts_with($fileName, '/') || str_contains($fileName, '\\..')) {
            $warnings["zipslip_{$i}"] = "مسیر مشکوک Zip-Slip در فایل نادیده گرفته شد: {$fileName}";
            continue;
        }
        if (!str_ends_with($fileName, '/')) {
            $files[] = $fileName;
        }
        $lower = strtolower($fileName);
        if (!str_ends_with($lower, '.php') && !str_ends_with($lower, '.txt') && !str_ends_with($lower, '.json')) {
            continue;
        }
        if ((int)($stat['size'] ?? 0) > 512 * 1024) {
            continue;
        }
        $text = $zip->getFromIndex($i);
        if (!is_string($text) || $text === '') {
            continue;
        }
        if ($pluginName === '' && preg_match('/Plugin Name:\s*(.+)/i', $text, $pm)) {
            $pluginName = mb_substr(trim((string)$pm[1]), 0, 120, 'UTF-8');
        }
        if (preg_match_all('/https?:\/\/[a-zA-Z0-9._\-]+(?::\d+)?\/[^\s\'"`<>)]+/', $text, $um)) {
            foreach (array_slice($um[0], 0, 30) as $u) {
                if (!preg_match('/wordpress\.org|w3\.org|example\.com/i', $u)) {
                    $shortU = substr($u, 0, 140);
                    $endpoints[$shortU] = true;
                }
            }
        }
        if (preg_match_all('/(woocommerce_[a-zA-Z0-9_]+|wp_remote_post|wp_remote_get|WC_Payment_Gateway)/', $text, $hm)) {
            foreach ($hm[0] as $h) {
                $hooks[$h] = true;
                if (str_contains($h, 'WC_Payment_Gateway') || str_contains($h, 'woocommerce_')) {
                    $paymentSignal += 1;
                }
            }
        }
        foreach ($patterns as $prov => $re) {
            $cnt = preg_match_all($re, $text);
            if ($cnt && $cnt > 0) {
                $providerScores[$prov] = ($providerScores[$prov] ?? 0) + $cnt;
                if (in_array($prov, $smsCodes, true)) {
                    $smsSignal += $cnt;
                } else {
                    $paymentSignal += $cnt;
                }
            }
        }
        if (preg_match('/\b(eval|shell_exec|passthru|proc_open|unserialize)\s*\(/i', $text)) {
            $warnings["sec_{$i}"] = "الگوی حساس امنیتی در فایل {$fileName} مشاهده شد (نیاز به بررسی قبل از نصب در وردپرس ایزوله).";
        }
    }
    $zip->close();

    arsort($providerScores);
    $topProvider = (string)(array_key_first($providerScores) ?? '');
    $detectedKind = ($paymentSignal > 0 && $smsSignal > 0)
        ? 'mixed'
        : ($paymentSignal > 0 ? 'payment_gateway' : ($smsSignal > 0 ? 'sms_panel' : 'unknown'));

    return [
        'ok' => true,
        'fileCount' => count($files),
        'detectedKind' => $detectedKind,
        'detectedProvider' => $topProvider,
        'pluginName' => $pluginName !== '' ? $pluginName : 'افزونه بدون سربرگ Plugin Name',
        'endpointsFound' => array_slice(array_keys($endpoints), 0, 20),
        'hooksFound' => array_slice(array_keys($hooks), 0, 20),
        'warnings' => array_values($warnings),
        'filesSample' => array_slice($files, 0, 30),
    ];
}

function tikama_sanitize_text_appearance_style(mixed $raw): array
{
    if (!is_array($raw)) {
        return [];
    }
    $clean = [];
    foreach (['color', 'bgColor', 'fontSize', 'fontWeight', 'textAlign', 'fontFamily', 'lineHeight', 'borderRadius', 'padding'] as $k) {
        if (isset($raw[$k]) && is_scalar($raw[$k])) {
            $clean[$k] = mb_substr(trim((string)$raw[$k]), 0, 80, 'UTF-8');
        }
    }
    return $clean;
}

function tikama_handle_admin_operations_routes(
    PDO $pdo,
    array $env,
    string $method,
    string $path,
    ?array $authUser
): bool {
    // =========================================================================
    // 1. SALES REPRESENTATIVES & RBAC PERMISSION GROUPS
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/representatives') {
        tikama_require_super_admin($authUser);
        $reps = $pdo->query(
            "SELECT sr.id, sr.user_id, sr.rep_code, sr.permission_group_id, sr.custom_permissions_json,
                    sr.allowed_event_ids_json, sr.original_username, sr.started_at, sr.is_active, sr.notes,
                    u.full_name, u.username, u.is_active AS user_active,
                    pg.name AS group_name, pg.permissions_json AS group_permissions_json,
                    (SELECT COALESCE(SUM(total_toman), 0) FROM orders o WHERE o.rep_id = sr.id AND o.status IN ('paid','completed')) AS total_sales,
                    (SELECT COUNT(*) FROM tickets t WHERE t.issued_by_rep_id = sr.id AND t.deleted_at IS NULL AND t.status IN ('valid','used')) AS tickets_issued_count
             FROM sales_representatives sr
             JOIN users u ON u.id = sr.user_id
             LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id
             WHERE sr.deleted_at IS NULL
             ORDER BY sr.id DESC"
        )->fetchAll(PDO::FETCH_ASSOC);
        $groups = $pdo->query('SELECT * FROM permission_groups ORDER BY id ASC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, [
            'reps' => $reps,
            'groups' => $groups,
            'allPermissions' => tikama_all_rep_permissions(),
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/representatives') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $cleanUsername = trim((string)($b['username'] ?? ''));
        $rawPassword = (string)($b['password'] ?? '');
        if (mb_strlen($cleanUsername, 'UTF-8') < 3 || strlen($rawPassword) < 6) {
            tikama_json_response(400, ['error' => 'نام کاربری (حداقل ۳ کاراکتر) و رمز عبور (حداقل ۶ کاراکتر) الزامی هستند.']);
        }
        $dupStmt = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
        $dupStmt->execute([$cleanUsername]);
        if ($dupStmt->fetch()) {
            tikama_json_response(409, ['error' => 'این نام کاربری قبلاً در سیستم ثبت شده است.']);
        }

        $displayName = trim((string)($b['full_name'] ?? '')) ?: $cleanUsername;
        $syntheticMobile = trim((string)($b['mobile'] ?? '')) ?: ('REP-' . substr((string)time(), -6) . '-' . random_int(1000, 9999));
        $emailVal = trim((string)($b['email'] ?? ''));

        $pdo->beginTransaction();
        try {
            $hash = tikama_hash_password($rawPassword);
            $pdo->prepare(
                'INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active)
                 VALUES (?, ?, ?, ?, ?, \'sales_rep\', 1)'
            )->execute([$displayName, $cleanUsername, $syntheticMobile, $emailVal, $hash]);
            $userId = (int)$pdo->lastInsertId();

            $repCode = trim((string)($b['rep_code'] ?? '')) !== '' ? strtoupper(trim((string)$b['rep_code'])) : ('REP-' . random_int(1000, 9999));
            $chkCode = $pdo->prepare('SELECT 1 FROM sales_representatives WHERE rep_code = ? LIMIT 1');
            while (true) {
                $chkCode->execute([$repCode]);
                if (!$chkCode->fetch()) {
                    break;
                }
                $repCode = 'REP-' . random_int(10000, 99999);
            }

            $groupId = !empty($b['permission_group_id']) ? (int)$b['permission_group_id'] : null;
            $customPerms = is_array($b['custom_permissions'] ?? null) ? array_values(array_map('strval', $b['custom_permissions'])) : [];
            $allowedEvs = is_array($b['allowed_event_ids'] ?? null)
                ? array_values(array_filter(array_map('intval', $b['allowed_event_ids']), static fn (int $n): bool => $n > 0))
                : [];

            $pdo->prepare(
                'INSERT INTO sales_representatives (
                    user_id, rep_code, permission_group_id, custom_permissions_json, allowed_event_ids_json,
                    original_username, is_active, notes
                 ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
            )->execute([
                $userId,
                $repCode,
                $groupId,
                json_encode($customPerms, JSON_UNESCAPED_UNICODE),
                json_encode($allowedEvs),
                $cleanUsername,
                (string)($b['notes'] ?? ''),
            ]);
            $repId = (int)$pdo->lastInsertId();

            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'rep_created', 'representative', $repId, [
                'repCode' => $repCode,
                'username' => $cleanUsername,
                'permission_group_id' => $groupId,
                'allowed_event_ids' => $allowedEvs,
            ]);
            $pdo->commit();
            tikama_json_response(201, ['ok' => true, 'id' => $repId]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            tikama_json_response(409, ['error' => 'نام کاربری یا کد نمایندگی تکراری است.']);
        }
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/representatives/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();

        $exStmt = $pdo->prepare(
            'SELECT sr.id, sr.user_id, sr.is_active, u.username
             FROM sales_representatives sr
             JOIN users u ON u.id = sr.user_id
             WHERE sr.id = ? AND sr.deleted_at IS NULL LIMIT 1'
        );
        $exStmt->execute([$id]);
        $existing = $exStmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            tikama_json_response(404, ['error' => 'نماینده فروش یافت نشد.']);
        }

        if (array_key_exists('username', $b)) {
            $cleanUser = trim((string)$b['username']);
            if (mb_strlen($cleanUser, 'UTF-8') < 3) {
                tikama_json_response(400, ['error' => 'نام کاربری باید حداقل ۳ کاراکتر باشد.']);
            }
            $conf = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1');
            $conf->execute([$cleanUser, (int)$existing['user_id']]);
            if ($conf->fetch()) {
                tikama_json_response(409, ['error' => 'این نام کاربری قبلاً برای حساب دیگری ثبت شده است.']);
            }
        }
        if (array_key_exists('password', $b) && (string)$b['password'] !== '' && strlen((string)$b['password']) < 6) {
            tikama_json_response(400, ['error' => 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.']);
        }

        $pdo->beginTransaction();
        try {
            $userId = (int)$existing['user_id'];
            if (array_key_exists('username', $b)) {
                $cleanUser = trim((string)$b['username']);
                $pdo->prepare('UPDATE users SET username = ?, full_name = ? WHERE id = ?')->execute([$cleanUser, $cleanUser, $userId]);
            }
            if (!empty($b['password']) && strlen((string)$b['password']) >= 6) {
                $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([tikama_hash_password((string)$b['password']), $userId]);
            }
            if (array_key_exists('is_active', $b)) {
                $pdo->prepare('UPDATE users SET is_active = ? WHERE id = ?')->execute([!empty($b['is_active']) ? 1 : 0, $userId]);
            }

            $hasGroup = array_key_exists('permission_group_id', $b);
            $nextGroupId = $hasGroup ? (!empty($b['permission_group_id']) ? (int)$b['permission_group_id'] : null) : null;
            $customPermsJson = is_array($b['custom_permissions'] ?? null) ? json_encode(array_values(array_map('strval', $b['custom_permissions'])), JSON_UNESCAPED_UNICODE) : null;
            $allowedEvJson = is_array($b['allowed_event_ids'] ?? null)
                ? json_encode(array_values(array_filter(array_map('intval', $b['allowed_event_ids']), static fn (int $n): bool => $n > 0)))
                : null;
            $nextActiveVal = array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : null;
            $notesVal = array_key_exists('notes', $b) ? (string)($b['notes'] ?? '') : null;

            if ($hasGroup) {
                $pdo->prepare(
                    'UPDATE sales_representatives SET
                        permission_group_id = ?,
                        custom_permissions_json = COALESCE(?, custom_permissions_json),
                        allowed_event_ids_json = COALESCE(?, allowed_event_ids_json),
                        is_active = COALESCE(?, is_active),
                        notes = COALESCE(?, notes)
                     WHERE id = ?'
                )->execute([$nextGroupId, $customPermsJson, $allowedEvJson, $nextActiveVal, $notesVal, $id]);
            } else {
                $pdo->prepare(
                    'UPDATE sales_representatives SET
                        custom_permissions_json = COALESCE(?, custom_permissions_json),
                        allowed_event_ids_json = COALESCE(?, allowed_event_ids_json),
                        is_active = COALESCE(?, is_active),
                        notes = COALESCE(?, notes)
                     WHERE id = ?'
                )->execute([$customPermsJson, $allowedEvJson, $nextActiveVal, $notesVal, $id]);
            }

            $safeLog = $b;
            if (array_key_exists('password', $safeLog)) {
                $safeLog['password'] = '[REDACTED]';
            }
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'rep_updated', 'representative', $id, $safeLog);
            $pdo->commit();
            tikama_json_response(200, ['ok' => true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            tikama_json_response(409, ['error' => 'خطا در به‌روزرسانی اطلاعات نماینده فروش.']);
        }
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/representatives/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $exStmt = $pdo->prepare(
            'SELECT sr.id, sr.user_id, sr.rep_code, u.username
             FROM sales_representatives sr
             JOIN users u ON u.id = sr.user_id
             WHERE sr.id = ? AND sr.deleted_at IS NULL LIMIT 1'
        );
        $exStmt->execute([$id]);
        $existing = $exStmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            tikama_json_response(404, ['error' => 'نماینده فروش یافت نشد یا قبلاً حذف شده است.']);
        }
        $pdo->beginTransaction();
        try {
            $pdo->prepare('UPDATE sales_representatives SET is_active = 0, deleted_at = NOW(), deleted_by_user_id = ? WHERE id = ?')
                ->execute([(int)$admin['id'], $id]);
            $pdo->prepare('UPDATE users SET is_active = 0 WHERE id = ?')->execute([(int)$existing['user_id']]);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'rep_soft_deleted', 'representative', $id, [
                'user_id' => $existing['user_id'],
                'rep_code' => $existing['rep_code'],
                'username' => $existing['username'],
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'Rep soft-delete failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
            ]);
            tikama_json_response(500, ['error' => 'خطا در حذف نماینده فروش. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }
        tikama_json_response(200, [
            'ok' => true,
            'message' => 'حساب نماینده حذف و دسترسی ورود آن فوراً قطع شد (تمام سوابق فروش، بلیت‌ها و صندلی‌ها دست‌نخورده باقی ماندند).',
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/permission-groups') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $name = trim((string)($b['name'] ?? ''));
        if ($name === '') {
            tikama_json_response(400, ['error' => 'نام گروه دسترسی الزامی است.']);
        }
        $slug = 'group_' . time() . '_' . random_int(100, 999);
        $perms = is_array($b['permissions'] ?? null) ? array_values(array_map('strval', $b['permissions'])) : [];
        $pdo->prepare('INSERT INTO permission_groups (name, slug, description, permissions_json) VALUES (?, ?, ?, ?)')
            ->execute([$name, $slug, (string)($b['description'] ?? ''), json_encode($perms, JSON_UNESCAPED_UNICODE)]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/permissions-overview') {
        tikama_require_super_admin($authUser);
        $groups = $pdo->query('SELECT * FROM permission_groups ORDER BY id ASC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['groups' => $groups]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/permission-groups/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $name = array_key_exists('name', $b) ? (string)$b['name'] : null;
        $desc = array_key_exists('description', $b) ? (string)$b['description'] : null;
        $permsJson = is_array($b['permissions'] ?? null) ? json_encode(array_values(array_map('strval', $b['permissions'])), JSON_UNESCAPED_UNICODE) : null;
        $pdo->prepare(
            'UPDATE permission_groups
             SET name = COALESCE(?, name), description = COALESCE(?, description), permissions_json = COALESCE(?, permissions_json)
             WHERE id = ?'
        )->execute([$name, $desc, $permsJson, $id]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'permission_group_updated', 'permission_group', $id, ['name' => $name]);
        tikama_json_response(200, ['ok' => true]);
    }

    // =========================================================================
    // 2. ADMIN TICKETS & REVIEWS MODERATION
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/tickets') {
        tikama_require_super_admin($authUser);
        $filter = (string)($_GET['filter'] ?? 'all');
        $search = trim((string)($_GET['search'] ?? ''));

        $sql = "SELECT t.*, e.title AS event_title, s.title AS session_title, s.session_date, s.jalali_date, s.start_time,
                       o.order_number, o.ticket_number AS order_ticket_number, sr.rep_code
                FROM tickets t
                JOIN events e ON e.id = t.event_id
                JOIN event_sessions s ON s.id = t.session_id
                LEFT JOIN orders o ON o.id = t.order_id
                LEFT JOIN sales_representatives sr ON sr.id = t.issued_by_rep_id
                WHERE 1=1";
        $params = [];
        if ($filter === 'guest') {
            $sql .= ' AND t.is_guest = 1 AND t.deleted_at IS NULL';
        } elseif ($filter === 'used') {
            $sql .= " AND t.status = 'used' AND t.deleted_at IS NULL";
        } elseif ($filter === 'unused') {
            $sql .= " AND t.status = 'valid' AND t.deleted_at IS NULL";
        } elseif ($filter === 'cancelled') {
            $sql .= " AND (t.status IN ('cancelled', 'refunded') OR t.deleted_at IS NOT NULL)";
        } else {
            $sql .= ' AND t.deleted_at IS NULL';
        }

        if ($search !== '') {
            $norm = tikama_digits_ascii($search);
            $q = "%{$norm}%";
            $sql .= ' AND (t.ticket_number LIKE ? OR t.ticket_code LIKE ? OR t.buyer_name LIKE ? OR t.buyer_mobile LIKE ? OR e.title LIKE ?)';
            array_push($params, $q, $q, $q, $q, $q);
        }
        $sql .= ' ORDER BY t.created_at DESC LIMIT 200';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        tikama_json_response(200, ['tickets' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/tickets/(\d+)/cancel$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT * FROM tickets WHERE id = ? FOR UPDATE');
            $stmt->execute([$id]);
            $t = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$t) {
                $pdo->rollBack();
                tikama_json_response(409, ['error' => 'بلیت یافت نشد.']);
            }
            if (($t['status'] ?? '') === 'cancelled') {
                $pdo->rollBack();
                tikama_json_response(409, ['error' => 'بلیت قبلاً لغو شده است.']);
            }

            $pdo->prepare("UPDATE tickets SET status = 'cancelled' WHERE id = ?")->execute([$id]);
            $pdo->prepare("UPDATE hall_seats SET status = 'available', guest_ticket_id = NULL, issued_by_rep_id = NULL, order_id = NULL WHERE session_id = ? AND (guest_ticket_id = ? OR seat_code = ?)")
                ->execute([(int)$t['session_id'], $id, (string)$t['seat_label']]);

            if (!empty($t['is_guest'])) {
                $pdo->prepare("UPDATE event_sessions SET guest_count = GREATEST(0, CAST(guest_count AS SIGNED) - 1), status = 'on_sale' WHERE id = ?")
                    ->execute([(int)$t['session_id']]);
            } else {
                $pdo->prepare("UPDATE event_sessions SET sold_count = GREATEST(0, CAST(sold_count AS SIGNED) - 1), status = 'on_sale' WHERE id = ?")
                    ->execute([(int)$t['session_id']]);
            }
            $pdo->prepare('INSERT INTO capacity_change_history (session_id, delta, reason, actor_user_id) VALUES (?, 1, ?, ?)')
                ->execute([(int)$t['session_id'], 'لغو بلیت ' . (string)$t['ticket_code'], (int)$admin['id']]);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'ticket_cancelled', 'ticket', $id, ['ticket_code' => $t['ticket_code']]);
            $pdo->commit();
            tikama_json_response(200, ['ok' => true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'Ticket cancel failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['ticket_id' => $id],
            ]);
            tikama_json_response(500, ['error' => 'خطا در لغو بلیت. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }
    }

    if ($method === 'GET' && $path === '/api/admin/reviews') {
        tikama_require_super_admin($authUser);
        $status = trim((string)($_GET['status'] ?? 'all'));
        $rawEventId = trim((string)($_GET['eventId'] ?? 'all'));
        $eventId = ($rawEventId !== 'all' && ctype_digit($rawEventId)) ? (int)$rawEventId : 0;
        $search = trim((string)($_GET['search'] ?? ''));
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = min(100, max(1, (int)($_GET['limit'] ?? 20)));

        $buildWhere = static function (string $st, int $evId, string $q): array {
            $clauses = ['1=1'];
            $params = [];
            if (in_array($st, ['pending', 'approved', 'rejected'], true)) {
                $clauses[] = 'r.status = ?';
                $params[] = $st;
            }
            if ($evId > 0) {
                $clauses[] = 'r.event_id = ?';
                $params[] = $evId;
            }
            if ($q !== '') {
                $like = '%' . $q . '%';
                $numId = ctype_digit($q) ? (int)$q : -1;
                $clauses[] = "(COALESCE(NULLIF(u.full_name, ''), r.author_name) LIKE ? OR COALESCE(u.mobile, '') LIKE ? OR r.comment LIKE ? OR e.title LIKE ? OR EXISTS (SELECT 1 FROM orders o WHERE o.event_id = r.event_id AND o.user_id = r.user_id AND (o.order_number LIKE ? OR (? > 0 AND o.id = ?))))";
                array_push($params, $like, $like, $like, $like, $like, $numId, $numId);
            }
            return [implode(' AND ', $clauses), $params];
        };

        [$whereSql, $params] = $buildWhere($status, $eventId, $search);
        [$countsWhere, $countsParams] = $buildWhere('all', $eventId, $search);

        $cStmt = $pdo->prepare("SELECT COUNT(*) FROM event_reviews r LEFT JOIN users u ON u.id = r.user_id JOIN events e ON e.id = r.event_id WHERE {$whereSql}");
        $cStmt->execute($params);
        $totalCount = (int)$cStmt->fetchColumn();
        $totalPages = max(1, (int)ceil($totalCount / $limit));
        $safePage = min($page, $totalPages);
        $offset = ($safePage - 1) * $limit;

        $sql = "SELECT r.*, COALESCE(NULLIF(u.full_name, ''), r.author_name) AS author_name,
                       COALESCE(u.mobile, '') AS author_mobile, e.title AS event_title, e.slug AS event_slug,
                       (SELECT o.order_number FROM orders o WHERE o.event_id = r.event_id AND o.user_id = r.user_id ORDER BY CASE WHEN o.status = 'paid' THEN 0 ELSE 1 END, o.id DESC LIMIT 1) AS related_order_number,
                       (SELECT o.id FROM orders o WHERE o.event_id = r.event_id AND o.user_id = r.user_id ORDER BY CASE WHEN o.status = 'paid' THEN 0 ELSE 1 END, o.id DESC LIMIT 1) AS related_order_id
                FROM event_reviews r
                LEFT JOIN users u ON u.id = r.user_id
                JOIN events e ON e.id = r.event_id
                WHERE {$whereSql}
                ORDER BY r.created_at DESC, r.id DESC
                LIMIT {$limit} OFFSET {$offset}";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $reviews = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $stStmt = $pdo->prepare("SELECT r.status, COUNT(*) AS cnt FROM event_reviews r LEFT JOIN users u ON u.id = r.user_id JOIN events e ON e.id = r.event_id WHERE {$countsWhere} GROUP BY r.status");
        $stStmt->execute($countsParams);
        $statusCounts = ['pending' => 0, 'approved' => 0, 'rejected' => 0, 'all' => 0];
        foreach ($stStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $k = (string)($row['status'] ?? '');
            $c = (int)($row['cnt'] ?? 0);
            if (isset($statusCounts[$k])) {
                $statusCounts[$k] = $c;
            }
            $statusCounts['all'] += $c;
        }

        tikama_json_response(200, [
            'reviews' => $reviews,
            'totalCount' => $totalCount,
            'page' => $safePage,
            'limit' => $limit,
            'totalPages' => $totalPages,
            'statusCounts' => $statusCounts,
        ]);
    }

    if ($method === 'PUT' && $path === '/api/admin/reviews/batch-moderate') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $status = (string)($b['status'] ?? '');
        if (!in_array($status, ['approved', 'rejected'], true)) {
            tikama_json_response(400, ['error' => 'وضعیت انتخاب‌شده نامعتبر است.']);
        }
        $reason = $status === 'rejected' ? mb_substr(trim((string)($b['rejection_reason'] ?? '')), 0, 500) : '';
        $adminId = (int)$admin['id'];
        $affectedCount = 0;
        $scopeLabel = '';

        $pdo->beginTransaction();
        try {
            if (!empty($b['reviewIds']) && is_array($b['reviewIds'])) {
                $ids = array_values(array_unique(array_filter(array_map('intval', $b['reviewIds']), static fn(int $n): bool => $n > 0)));
                if (count($ids) === 0 || count($ids) > 1000) {
                    $pdo->rollBack();
                    tikama_json_response(400, ['error' => 'شناسه دیدگاه‌های انتخاب‌شده نامعتبر است.']);
                }
                $ph = implode(',', array_fill(0, count($ids), '?'));
                $stmt = $pdo->prepare("UPDATE event_reviews SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = NOW() WHERE id IN ({$ph})");
                $stmt->execute(array_merge([$status, $reason, $adminId], $ids));
                $affectedCount = $stmt->rowCount();
                $scopeLabel = 'selected_ids';
            } elseif (!empty($b['applyToAllFiltered'])) {
                $clauses = ['1=1'];
                $params = [];
                $fStatus = trim((string)($b['filterStatus'] ?? 'all'));
                if (in_array($fStatus, ['pending', 'approved', 'rejected'], true)) {
                    $clauses[] = 'r.status = ?';
                    $params[] = $fStatus;
                }
                $fEv = isset($b['eventId']) && (string)$b['eventId'] !== 'all' ? (int)$b['eventId'] : 0;
                if ($fEv > 0) {
                    $clauses[] = 'r.event_id = ?';
                    $params[] = $fEv;
                }
                $fQ = trim((string)($b['filterSearch'] ?? ''));
                if ($fQ !== '') {
                    $like = '%' . $fQ . '%';
                    $numId = ctype_digit($fQ) ? (int)$fQ : -1;
                    $clauses[] = "(COALESCE(NULLIF(u.full_name, ''), r.author_name) LIKE ? OR COALESCE(u.mobile, '') LIKE ? OR r.comment LIKE ? OR e.title LIKE ? OR EXISTS (SELECT 1 FROM orders o WHERE o.event_id = r.event_id AND o.user_id = r.user_id AND (o.order_number LIKE ? OR (? > 0 AND o.id = ?))))";
                    array_push($params, $like, $like, $like, $like, $like, $numId, $numId);
                }
                $whereSql = implode(' AND ', $clauses);
                $sel = $pdo->prepare("SELECT r.id FROM event_reviews r LEFT JOIN users u ON u.id = r.user_id JOIN events e ON e.id = r.event_id WHERE {$whereSql}");
                $sel->execute($params);
                $ids = array_map('intval', $sel->fetchAll(PDO::FETCH_COLUMN));
                if (count($ids) > 0) {
                    $ph = implode(',', array_fill(0, count($ids), '?'));
                    $upd = $pdo->prepare("UPDATE event_reviews SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = NOW() WHERE id IN ({$ph})");
                    $upd->execute(array_merge([$status, $reason, $adminId], $ids));
                    $affectedCount = $upd->rowCount();
                }
                $scopeLabel = 'filtered_all';
            } elseif (isset($b['eventId']) && (string)$b['eventId'] !== 'all' && (int)$b['eventId'] > 0) {
                $evId = (int)$b['eventId'];
                $upd = $pdo->prepare('UPDATE event_reviews SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = NOW() WHERE event_id = ?');
                $upd->execute([$status, $reason, $adminId, $evId]);
                $affectedCount = $upd->rowCount();
                $scopeLabel = "event_{$evId}";
            } else {
                $pdo->rollBack();
                tikama_json_response(400, ['error' => 'هیچ دیدگاه یا رویدادی برای تغییر وضعیت گروهی مشخص نشده است.']);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            tikama_json_response(500, ['error' => 'خطا در اجرای عملیات گروهی روی دیدگاه‌ها.']);
        }

        tikama_audit_log($pdo, $adminId, (string)$admin['full_name'], "reviews_batch_{$status}", 'review_batch', $scopeLabel, ['affectedCount' => $affectedCount, 'rejectionReason' => $reason]);
        tikama_json_response(200, ['ok' => true, 'affectedCount' => $affectedCount, 'status' => $status]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/reviews/(\d+)/moderate$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $rawStatus = (string)($b['status'] ?? '');
        if (!in_array($rawStatus, ['approved', 'rejected'], true)) {
            tikama_json_response(400, ['error' => 'وضعیت نامعتبر است.']);
        }
        $reason = $rawStatus === 'rejected' ? mb_substr(trim((string)($b['rejection_reason'] ?? '')), 0, 500) : '';
        $stmt = $pdo->prepare('UPDATE event_reviews SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = NOW() WHERE id = ?');
        $stmt->execute([$rawStatus, $reason, (int)$admin['id'], $id]);
        if ($stmt->rowCount() === 0) {
            tikama_json_response(404, ['error' => 'دیدگاه موردنظر یافت نشد.']);
        }
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], "review_{$rawStatus}", 'review', $id, ['rejectionReason' => $reason]);
        tikama_json_response(200, ['ok' => true, 'status' => $rawStatus]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/reviews/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $pdo->prepare('DELETE FROM event_reviews WHERE id = ?')->execute([$id]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'review_deleted', 'review', $id);
        tikama_json_response(200, ['ok' => true]);
    }

    // =========================================================================
    // 3. SYSTEM SETTINGS, HERO BANNERS & HOMEPAGE INTRO
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/settings') {
        tikama_require_super_admin($authUser);
        tikama_json_response(200, ['settings' => tikama_get_system_config($pdo)]);
    }

    if ($method === 'PUT' && $path === '/api/admin/settings') {
        $admin = tikama_require_super_admin($authUser);
        $incoming = tikama_json_body();
        $allowed = [
            'seat_color_available', 'seat_color_sold', 'seat_color_guest',
            'cutoff_minutes', 'pre_payment_warning_text', 'default_site_fee_percent', 'timezone',
            'bestsellers_enabled', 'bestsellers_title', 'bestsellers_limit', 'bestsellers_mode',
            'bestsellers_show_image', 'bestsellers_show_count',
            'showcase_tab_all', 'showcase_tab_featured', 'showcase_tab_popular', 'showcase_tab_special',
            'enamad_enabled', 'enamad_code',
        ];
        if (array_key_exists('enamad_code', $incoming)) {
            $ec = trim((string)($incoming['enamad_code'] ?? ''));
            if ($ec !== '') {
                if (strlen($ec) > 8000) {
                    tikama_json_response(400, ['error' => 'کد اینماد بیش از حد طولانی است.']);
                }
                if (preg_match('/javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=|<\s*(svg|object|embed|style|form|input|button|textarea|select|link|meta|base|math)\b|document\.cookie|localStorage|sessionStorage|eval\s*\(/i', $ec)) {
                    tikama_json_response(400, ['error' => 'کد اینماد حاوی الگو یا تگ غیرایمن است.']);
                }
                if (preg_match_all('/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/i', $ec, $sm, PREG_SET_ORDER)) {
                    foreach ($sm as $m) {
                        if (trim($m[2]) !== '') {
                            tikama_json_response(400, ['error' => 'اسکریپت درون‌خطی در کد اینماد مجاز نیست.']);
                        }
                    }
                }
                if (preg_match_all('/<\/?([a-zA-Z0-9-]+)\b([^>]*)>/', $ec, $tm, PREG_SET_ORDER)) {
                    $hasEnamadUrl = false;
                    $allowedTags = ['a', 'img', 'iframe', 'script', 'span', 'div'];
                    foreach ($tm as $t) {
                        $tag = strtolower($t[1]);
                        if (!in_array($tag, $allowedTags, true)) {
                            tikama_json_response(400, ['error' => "تگ <{$tag}> در کد اینماد مجاز نیست."]);
                        }
                        if (preg_match_all('/\b(?:href|src)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))/i', $t[2], $um, PREG_SET_ORDER)) {
                            foreach ($um as $u) {
                                $rawUrl = html_entity_decode($u[1] !== '' ? $u[1] : ($u[2] !== '' ? $u[2] : $u[3]), ENT_QUOTES | ENT_HTML5);
                                $host = strtolower((string)parse_url($rawUrl, PHP_URL_HOST));
                                $scheme = strtolower((string)parse_url($rawUrl, PHP_URL_SCHEME));
                                if (!in_array($scheme, ['http', 'https'], true) || ($host !== 'enamad.ir' && !str_ends_with($host, '.enamad.ir'))) {
                                    tikama_json_response(400, ['error' => 'آدرس لینک یا تصویر در کد اینماد باید متعلق به دامنه enamad.ir باشد.']);
                                }
                                $hasEnamadUrl = true;
                            }
                        }
                    }
                    if (!$hasEnamadUrl) {
                        tikama_json_response(400, ['error' => 'کد واردشده باید شامل لینک یا تصویر رسمی trustseal.enamad.ir باشد.']);
                    }
                } else {
                    tikama_json_response(400, ['error' => 'کد HTML اینماد نامعتبر است.']);
                }
            }
            $incoming['enamad_code'] = $ec;
        }
        $upsert = $pdo->prepare('INSERT INTO system_config (config_key, config_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)');
        foreach ($incoming as $k => $v) {
            if (in_array((string)$k, $allowed, true)) {
                if ((string)$k === 'enamad_enabled') {
                    $val = ((string)$v === '1' || $v === true) ? '1' : '0';
                } else {
                    $val = is_scalar($v) ? (string)$v : json_encode($v, JSON_UNESCAPED_UNICODE);
                }
                $upsert->execute([(string)$k, $val]);
            }
        }
        $auditMeta = $incoming;
        if (isset($auditMeta['enamad_code'])) {
            $auditMeta['enamad_code'] = '[length:' . strlen((string)$auditMeta['enamad_code']) . ']';
        }
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'site_settings_updated', 'system_config', 'settings', $auditMeta);
        tikama_json_response(200, ['ok' => true, 'settings' => tikama_get_system_config($pdo)]);
    }

    if ($method === 'GET' && $path === '/api/admin/banners') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query(
            'SELECT hb.*, e.title AS event_title, e.slug AS event_slug
             FROM hero_banners hb
             LEFT JOIN events e ON e.id = hb.event_id
             ORDER BY hb.sort_order ASC, hb.id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        $mapped = array_map(static function (array $row): array {
            $ser = tikama_serialize_hero_banner($row);
            $ser['event_title'] = (string)($row['event_title'] ?? '');
            $ser['event_slug'] = (string)($row['event_slug'] ?? '');
            return $ser;
        }, $rows);
        tikama_json_response(200, ['banners' => $mapped]);
    }

    if ($method === 'POST' && $path === '/api/admin/banners') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $desktopImg = trim((string)($b['desktop_image_url'] ?? $b['desktop_image'] ?? ''));
        $mobileImg = trim((string)($b['mobile_image_url'] ?? $b['mobile_image'] ?? ''));
        $linkUrl = trim((string)($b['target_url'] ?? $b['link_url'] ?? ''));
        $ctaText = trim((string)($b['button_text'] ?? $b['cta_label'] ?? ''));
        $linkedEventId = !empty($b['event_id']) ? (int)$b['event_id'] : null;
        $clampFocal = static fn($v, int $fb = 50): int => is_numeric($v) ? max(0, min(100, (int)round((float)$v))) : $fb;
        $focalX = $clampFocal($b['focal_x'] ?? null, 50);
        $focalY = $clampFocal($b['focal_y'] ?? null, 50);
        $mobileFocalX = $clampFocal($b['mobile_focal_x'] ?? null, $focalX);
        $mobileFocalY = $clampFocal($b['mobile_focal_y'] ?? null, $focalY);

        if ($desktopImg === '' && $mobileImg === '') {
            tikama_json_response(400, ['error' => 'حداقل یک تصویر برای بنر (دسکتاپ یا موبایل) الزامی است.']);
        }
        $maxOrder = (int)$pdo->query('SELECT COALESCE(MAX(sort_order), -1) FROM hero_banners')->fetchColumn();
        $dur = max(1500, min(30000, (int)($b['display_duration_ms'] ?? 5000)));
        $startsAt = !empty($b['starts_at']) ? (string)$b['starts_at'] : null;
        $endsAt = !empty($b['ends_at']) ? (string)$b['ends_at'] : null;
        $sortOrder = array_key_exists('sort_order', $b) && $b['sort_order'] !== null ? (int)$b['sort_order'] : ($maxOrder + 1);
        $isActive = (array_key_exists('is_active', $b) && ($b['is_active'] === false || $b['is_active'] === 0 || $b['is_active'] === '0')) ? 0 : 1;

        $pdo->prepare(
            'INSERT INTO hero_banners (event_id, title, subtitle, button_text, target_url, desktop_image_url, mobile_image_url, display_duration_ms, focal_x, focal_y, mobile_focal_x, mobile_focal_y, starts_at, ends_at, sort_order, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $linkedEventId,
            trim((string)($b['title'] ?? '')),
            trim((string)($b['subtitle'] ?? '')),
            $ctaText,
            $linkUrl,
            $desktopImg !== '' ? $desktopImg : $mobileImg,
            $mobileImg !== '' ? $mobileImg : $desktopImg,
            $dur,
            $focalX,
            $focalY,
            $mobileFocalX,
            $mobileFocalY,
            $startsAt,
            $endsAt,
            $sortOrder,
            $isActive,
        ]);
        $id = (int)$pdo->lastInsertId();
        $row = $pdo->query("SELECT * FROM hero_banners WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'hero_banner_created', 'hero_banner', $id, ['title' => (string)($b['title'] ?? '')]);
        tikama_json_response(200, ['ok' => true, 'id' => $id, 'banner' => $row ? tikama_serialize_hero_banner($row) : null]);
    }

    if ($method === 'PUT' && $path === '/api/admin/banners/reorder') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $ids = is_array($b['ids'] ?? null) ? array_map('intval', $b['ids']) : [];
        $upd = $pdo->prepare('UPDATE hero_banners SET sort_order = ? WHERE id = ?');
        foreach (array_values($ids) as $idx => $id) {
            if ($id > 0) {
                $upd->execute([$idx, $id]);
            }
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/banners/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $ex = $pdo->query("SELECT * FROM hero_banners WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$ex) {
            tikama_json_response(404, ['error' => 'بنر مورد نظر یافت نشد.']);
        }
        $b = tikama_json_body();
        $desktopImg = array_key_exists('desktop_image_url', $b) ? $b['desktop_image_url'] : ($b['desktop_image'] ?? null);
        $mobileImg = array_key_exists('mobile_image_url', $b) ? $b['mobile_image_url'] : ($b['mobile_image'] ?? null);
        $linkUrl = array_key_exists('target_url', $b) ? $b['target_url'] : ($b['link_url'] ?? null);
        $ctaText = array_key_exists('button_text', $b) ? $b['button_text'] : ($b['cta_label'] ?? null);
        $clampFocal = static fn($v, int $fb = 50): int => is_numeric($v) ? max(0, min(100, (int)round((float)$v))) : $fb;
        $focalX = array_key_exists('focal_x', $b) ? $clampFocal($b['focal_x'], 50) : null;
        $focalY = array_key_exists('focal_y', $b) ? $clampFocal($b['focal_y'], 50) : null;
        $mobileFocalX = array_key_exists('mobile_focal_x', $b) ? $clampFocal($b['mobile_focal_x'], 50) : null;
        $mobileFocalY = array_key_exists('mobile_focal_y', $b) ? $clampFocal($b['mobile_focal_y'], 50) : null;

        $pdo->prepare(
            'UPDATE hero_banners SET
                title = COALESCE(?, title),
                subtitle = COALESCE(?, subtitle),
                button_text = COALESCE(?, button_text),
                target_url = COALESCE(?, target_url),
                desktop_image_url = COALESCE(?, desktop_image_url),
                mobile_image_url = COALESCE(?, mobile_image_url),
                display_duration_ms = COALESCE(?, display_duration_ms),
                focal_x = COALESCE(?, focal_x),
                focal_y = COALESCE(?, focal_y),
                mobile_focal_x = COALESCE(?, mobile_focal_x),
                mobile_focal_y = COALESCE(?, mobile_focal_y),
                starts_at = ?,
                ends_at = ?,
                sort_order = COALESCE(?, sort_order),
                is_active = COALESCE(?, is_active),
                updated_at = NOW()
             WHERE id = ?'
        )->execute([
            array_key_exists('title', $b) ? (string)$b['title'] : null,
            array_key_exists('subtitle', $b) ? (string)$b['subtitle'] : null,
            $ctaText !== null ? (string)$ctaText : null,
            $linkUrl !== null ? (string)$linkUrl : null,
            $desktopImg !== null ? (string)$desktopImg : null,
            $mobileImg !== null ? (string)$mobileImg : null,
            isset($b['display_duration_ms']) ? max(1500, min(30000, (int)$b['display_duration_ms'])) : null,
            $focalX,
            $focalY,
            $mobileFocalX,
            $mobileFocalY,
            array_key_exists('starts_at', $b) ? (!empty($b['starts_at']) ? (string)$b['starts_at'] : null) : $ex['starts_at'],
            array_key_exists('ends_at', $b) ? (!empty($b['ends_at']) ? (string)$b['ends_at'] : null) : $ex['ends_at'],
            isset($b['sort_order']) ? (int)$b['sort_order'] : null,
            array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : null,
            $id,
        ]);
        $updated = $pdo->query("SELECT * FROM hero_banners WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'hero_banner_updated', 'hero_banner', $id, ['title' => (string)($b['title'] ?? $ex['title'])]);
        tikama_json_response(200, ['ok' => true, 'banner' => $updated ? tikama_serialize_hero_banner($updated) : null]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/banners/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $pdo->prepare('DELETE FROM hero_banners WHERE id = ?')->execute([(int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/homepage-intro') {
        tikama_require_super_admin($authUser);
        $intro = $pdo->query('SELECT * FROM homepage_intro_settings WHERE id = 1 LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['intro' => $intro]);
    }

    if ($method === 'PUT' && $path === '/api/admin/homepage-intro') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $ex = $pdo->query('SELECT * FROM homepage_intro_settings WHERE id = 1 LIMIT 1')->fetch(PDO::FETCH_ASSOC) ?: [];
        $align = in_array((string)($b['text_align'] ?? ''), ['right', 'center', 'left'], true)
            ? (string)$b['text_align']
            : (string)($ex['text_align'] ?? 'right');

        $paddingY = array_key_exists('padding_y', $b) && is_numeric($b['padding_y']) ? (int)$b['padding_y'] : (int)($ex['padding_y'] ?? 36);
        $minHeight = array_key_exists('min_height', $b) && is_numeric($b['min_height']) ? (int)$b['min_height'] : (int)($ex['min_height'] ?? 0);

        $pdo->prepare(
            'UPDATE homepage_intro_settings SET
                is_active = ?, use_adaptive_theme = ?, title = ?, description = ?,
                title_color = ?, text_color = ?, title_size = ?, text_size = ?, font_family = ?, text_align = ?,
                bg_color = ?, bg_image_url = ?, padding_y = ?, min_height = ?,
                search_enabled = ?, search_placeholder = ?, search_bg_color = ?, search_text_color = ?,
                search_font_size = ?, search_button_text = ?, search_button_bg = ?, search_button_text_color = ?,
                search_radius = ?, updated_at = NOW()
             WHERE id = 1'
        )->execute([
            array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : (int)($ex['is_active'] ?? 1),
            array_key_exists('use_adaptive_theme', $b) ? (!empty($b['use_adaptive_theme']) ? 1 : 0) : (int)($ex['use_adaptive_theme'] ?? 1),
            array_key_exists('title', $b) ? trim((string)$b['title']) : (string)($ex['title'] ?? ''),
            array_key_exists('description', $b) ? trim((string)$b['description']) : (string)($ex['description'] ?? ''),
            array_key_exists('title_color', $b) ? trim((string)$b['title_color']) : (string)($ex['title_color'] ?? ''),
            array_key_exists('text_color', $b) ? trim((string)$b['text_color']) : (string)($ex['text_color'] ?? ''),
            max(16, min(64, (int)($b['title_size'] ?? $ex['title_size'] ?? 30) ?: 30)),
            max(11, min(28, (int)($b['text_size'] ?? $ex['text_size'] ?? 14) ?: 14)),
            array_key_exists('font_family', $b) ? (trim((string)$b['font_family']) ?: 'Vazirmatn') : (string)($ex['font_family'] ?? 'Vazirmatn'),
            $align,
            array_key_exists('bg_color', $b) ? trim((string)$b['bg_color']) : (string)($ex['bg_color'] ?? ''),
            array_key_exists('bg_image_url', $b) ? trim((string)$b['bg_image_url']) : (string)($ex['bg_image_url'] ?? ''),
            max(0, min(160, $paddingY)),
            max(0, min(640, $minHeight)),
            array_key_exists('search_enabled', $b) ? (!empty($b['search_enabled']) ? 1 : 0) : (int)($ex['search_enabled'] ?? 1),
            array_key_exists('search_placeholder', $b) ? (string)$b['search_placeholder'] : (string)($ex['search_placeholder'] ?? ''),
            array_key_exists('search_bg_color', $b) ? trim((string)$b['search_bg_color']) : (string)($ex['search_bg_color'] ?? ''),
            array_key_exists('search_text_color', $b) ? trim((string)$b['search_text_color']) : (string)($ex['search_text_color'] ?? ''),
            max(11, min(22, (int)($b['search_font_size'] ?? $ex['search_font_size'] ?? 14) ?: 14)),
            array_key_exists('search_button_text', $b) ? trim((string)$b['search_button_text']) : (string)($ex['search_button_text'] ?? 'جست‌وجو'),
            array_key_exists('search_button_bg', $b) ? trim((string)$b['search_button_bg']) : (string)($ex['search_button_bg'] ?? '#7C3AED'),
            array_key_exists('search_button_text_color', $b) ? trim((string)$b['search_button_text_color']) : (string)($ex['search_button_text_color'] ?? '#FFFFFF'),
            max(0, min(32, (int)($b['search_radius'] ?? $ex['search_radius'] ?? 12))),
        ]);
        $updated = $pdo->query('SELECT * FROM homepage_intro_settings WHERE id = 1 LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'homepage_intro_updated', 'homepage_intro', 1, [
            'is_active' => $updated['is_active'] ?? 1,
            'search_enabled' => $updated['search_enabled'] ?? 1,
        ]);
        tikama_json_response(200, ['ok' => true, 'intro' => $updated]);
    }

    // =========================================================================
    // 4. CMS PAGES VERSIONING, HOMEPAGE SECTIONS & FAQ
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/cms/pages') {
        tikama_require_super_admin($authUser);
        $pages = $pdo->query(
            "SELECT p.*, (SELECT COUNT(*) FROM cms_page_versions v WHERE v.page_id = p.id) AS versions_count
             FROM cms_pages p
             ORDER BY CASE p.slug WHEN 'faq' THEN 1 WHEN 'contact' THEN 2 WHEN 'terms' THEN 3 WHEN 'about' THEN 4 ELSE 5 END, p.id ASC"
        )->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['pages' => $pages]);
    }

    if ($method === 'POST' && $path === '/api/admin/cms/pages') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $id = !empty($b['id']) ? (int)$b['id'] : 0;
        $title = trim((string)($b['title'] ?? ''));
        $pageType = (string)($b['page_type'] ?? 'page');
        $content = tikama_sanitize_html((string)($b['content'] ?? ''));
        $seoTitle = (string)($b['seo_title'] ?? '');
        $seoDesc = (string)($b['seo_description'] ?? '');
        $isPub = !empty($b['is_published']) ? 1 : 0;
        if ($id > 0) {
            $pdo->prepare('UPDATE cms_pages SET title = ?, page_type = ?, content = ?, seo_title = ?, seo_description = ?, is_published = ?, updated_at = NOW() WHERE id = ?')
                ->execute([$title, $pageType, $content, $seoTitle, $seoDesc, $isPub, $id]);
        } else {
            $slug = trim((string)($b['slug'] ?? '')) ?: ('page-' . time());
            $pdo->prepare('INSERT INTO cms_pages (slug, title, page_type, content, seo_title, seo_description, is_published) VALUES (?, ?, ?, ?, ?, ?, ?)')
                ->execute([$slug, $title, $pageType, $content, $seoTitle ?: $title, $seoDesc, $isPub]);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/cms/pages/([^/]+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $slug = rawurldecode(trim((string)$m[1]));
        $stmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? LIMIT 1');
        $stmt->execute([$slug]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            tikama_json_response(404, ['error' => 'صفحه مورد نظر یافت نشد.']);
        }
        $vStmt = $pdo->prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC');
        $vStmt->execute([(int)$page['id']]);
        $versions = $vStmt->fetchAll(PDO::FETCH_ASSOC);
        $faqItems = $slug === 'faq'
            ? $pdo->query('SELECT * FROM faq_items ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC)
            : [];
        $page['versions'] = $versions;
        $page['faqItems'] = $faqItems;
        tikama_json_response(200, ['page' => $page]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/cms/pages/([^/]+)/draft$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $slug = rawurldecode(trim((string)$m[1]));
        $stmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? LIMIT 1');
        $stmt->execute([$slug]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            tikama_json_response(404, ['error' => 'صفحه یافت نشد.']);
        }
        $b = tikama_json_body();
        $draftTitle = array_key_exists('title', $b) ? trim((string)$b['title']) : (string)($page['draft_title'] ?: $page['title']);
        $draftContent = array_key_exists('content', $b) ? tikama_sanitize_html((string)$b['content']) : (string)($page['draft_content'] ?: $page['content']);
        $contentStyle = isset($b['content_style'])
            ? json_encode(tikama_sanitize_text_appearance_style($b['content_style']), JSON_UNESCAPED_UNICODE)
            : (string)($page['content_style_json'] ?: '{}');
        $contactInfo = array_key_exists('contact_info', $b)
            ? json_encode($b['contact_info'], JSON_UNESCAPED_UNICODE)
            : (string)($page['contact_info_json'] ?: '{}');
        $aboutSections = array_key_exists('about_sections', $b)
            ? json_encode($b['about_sections'], JSON_UNESCAPED_UNICODE)
            : (string)($page['about_sections_json'] ?: '{}');

        $pdo->prepare(
            'UPDATE cms_pages SET
                draft_title = ?, draft_content = ?, content_style_json = ?,
                contact_info_json = ?, about_sections_json = ?,
                seo_title = COALESCE(?, seo_title), seo_description = COALESCE(?, seo_description),
                updated_at = NOW()
             WHERE id = ?'
        )->execute([
            $draftTitle,
            $draftContent,
            $contentStyle,
            $contactInfo,
            $aboutSections,
            array_key_exists('seo_title', $b) ? (string)$b['seo_title'] : null,
            array_key_exists('seo_description', $b) ? (string)$b['seo_description'] : null,
            (int)$page['id'],
        ]);
        $updated = $pdo->query('SELECT * FROM cms_pages WHERE id = ' . (int)$page['id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'cms_page_draft_saved', 'cms_page', $slug, ['title' => $draftTitle]);
        tikama_json_response(200, ['ok' => true, 'page' => $updated]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/cms/pages/([^/]+)/publish$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $slug = rawurldecode(trim((string)$m[1]));
        $stmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? LIMIT 1');
        $stmt->execute([$slug]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            tikama_json_response(404, ['error' => 'صفحه یافت نشد.']);
        }
        $b = tikama_json_body();
        $finalTitle = trim((string)($b['title'] ?? $page['draft_title'] ?? $page['title'])) ?: (string)$page['title'];
        $finalContent = tikama_sanitize_html(array_key_exists('content', $b) ? (string)$b['content'] : (string)($page['draft_content'] ?: $page['content']));
        $contentStyle = isset($b['content_style'])
            ? json_encode(tikama_sanitize_text_appearance_style($b['content_style']), JSON_UNESCAPED_UNICODE)
            : (string)($page['content_style_json'] ?: '{}');
        $contactInfo = array_key_exists('contact_info', $b)
            ? json_encode($b['contact_info'], JSON_UNESCAPED_UNICODE)
            : (string)($page['contact_info_json'] ?: '{}');
        $aboutSections = array_key_exists('about_sections', $b)
            ? json_encode($b['about_sections'], JSON_UNESCAPED_UNICODE)
            : (string)($page['about_sections_json'] ?: '{}');
        $changeNote = trim((string)($b['change_note'] ?? ''));

        $pdo->beginTransaction();
        try {
            $maxVer = (int)$pdo->query('SELECT COALESCE(MAX(version_number), 0) FROM cms_page_versions WHERE page_id = ' . (int)$page['id'])->fetchColumn();
            $nextVersion = $maxVer + 1;

            $pdo->prepare("UPDATE cms_page_versions SET status = 'archived' WHERE page_id = ? AND status = 'published'")
                ->execute([(int)$page['id']]);

            $metaJson = json_encode([
                'content_style_json' => $contentStyle,
                'contact_info_json' => $contactInfo,
                'about_sections_json' => $aboutSections,
                'seo_title' => (string)($b['seo_title'] ?? $page['seo_title'] ?? ''),
                'seo_description' => (string)($b['seo_description'] ?? $page['seo_description'] ?? ''),
            ], JSON_UNESCAPED_UNICODE);

            $pdo->prepare(
                "INSERT INTO cms_page_versions (
                    page_id, page_slug, version_number, title, content, meta_json, status, change_note,
                    created_by_user_id, created_by_name, published_at
                 ) VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, NOW())"
            )->execute([
                (int)$page['id'],
                $slug,
                $nextVersion,
                $finalTitle,
                $finalContent,
                $metaJson,
                $changeNote !== '' ? $changeNote : "انتشار نسخه {$nextVersion}",
                (int)$admin['id'],
                (string)$admin['full_name'],
            ]);
            $verId = (int)$pdo->lastInsertId();

            $pdo->prepare(
                'UPDATE cms_pages SET
                    title = ?, content = ?, draft_title = ?, draft_content = ?,
                    content_style_json = ?, contact_info_json = ?, about_sections_json = ?,
                    seo_title = COALESCE(?, seo_title), seo_description = COALESCE(?, seo_description),
                    is_published = 1, current_version = ?, published_at = NOW(),
                    published_by_user_id = ?, published_by_name = ?, updated_at = NOW()
                 WHERE id = ?'
            )->execute([
                $finalTitle,
                $finalContent,
                $finalTitle,
                $finalContent,
                $contentStyle,
                $contactInfo,
                $aboutSections,
                array_key_exists('seo_title', $b) ? (string)$b['seo_title'] : null,
                array_key_exists('seo_description', $b) ? (string)$b['seo_description'] : null,
                $nextVersion,
                (int)$admin['id'],
                (string)$admin['full_name'],
                (int)$page['id'],
            ]);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'cms_page_published', 'cms_page', $slug, [
                'version' => $nextVersion,
                'title' => $finalTitle,
                'changeNote' => $changeNote,
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'CMS publish failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['slug' => $slug],
            ]);
            tikama_json_response(500, ['error' => 'خطا در انتشار صفحه CMS. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }

        $updatedPage = $pdo->query('SELECT * FROM cms_pages WHERE id = ' . (int)$page['id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        $vStmt = $pdo->prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC');
        $vStmt->execute([(int)$page['id']]);
        $updatedPage['versions'] = $vStmt->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'versionId' => $verId, 'versionNumber' => $nextVersion, 'page' => $updatedPage]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/cms/pages/([^/]+)/unpublish$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $slug = rawurldecode(trim((string)$m[1]));
        $stmt = $pdo->prepare('SELECT id, title FROM cms_pages WHERE slug = ? LIMIT 1');
        $stmt->execute([$slug]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            tikama_json_response(404, ['error' => 'صفحه یافت نشد.']);
        }
        $pdo->prepare('UPDATE cms_pages SET is_published = 0, updated_at = NOW() WHERE id = ?')->execute([(int)$page['id']]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'cms_page_unpublished', 'cms_page', $slug, ['title' => $page['title']]);
        $updated = $pdo->query('SELECT * FROM cms_pages WHERE id = ' . (int)$page['id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'page' => $updated]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/cms/pages/([^/]+)/revert/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $slug = rawurldecode(trim((string)$m[1]));
        $versionId = (int)$m[2];
        $pStmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? LIMIT 1');
        $pStmt->execute([$slug]);
        $page = $pStmt->fetch(PDO::FETCH_ASSOC);
        $vStmt = $pdo->prepare('SELECT * FROM cms_page_versions WHERE id = ? AND page_slug = ? LIMIT 1');
        $vStmt->execute([$versionId, $slug]);
        $targetVer = $vStmt->fetch(PDO::FETCH_ASSOC);
        if (!$page || !$targetVer) {
            tikama_json_response(404, ['error' => 'نسخه مورد نظر یافت نشد.']);
        }

        $pdo->beginTransaction();
        try {
            $meta = json_decode((string)($targetVer['meta_json'] ?? '{}'), true);
            if (!is_array($meta)) {
                $meta = [];
            }
            $maxVer = (int)$pdo->query('SELECT COALESCE(MAX(version_number), 0) FROM cms_page_versions WHERE page_id = ' . (int)$page['id'])->fetchColumn();
            $nextVersion = $maxVer + 1;

            $pdo->prepare("UPDATE cms_page_versions SET status = 'archived' WHERE page_id = ? AND status = 'published'")
                ->execute([(int)$page['id']]);
            $pdo->prepare(
                "INSERT INTO cms_page_versions (
                    page_id, page_slug, version_number, title, content, meta_json, status, change_note,
                    created_by_user_id, created_by_name, published_at
                 ) VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, NOW())"
            )->execute([
                (int)$page['id'],
                $slug,
                $nextVersion,
                (string)$targetVer['title'],
                (string)$targetVer['content'],
                (string)($targetVer['meta_json'] ?: '{}'),
                'بازگشت به نسخه ' . (string)$targetVer['version_number'],
                (int)$admin['id'],
                (string)$admin['full_name'],
            ]);

            $pdo->prepare(
                'UPDATE cms_pages SET
                    title = ?, content = ?, draft_title = ?, draft_content = ?,
                    content_style_json = COALESCE(?, content_style_json),
                    contact_info_json = COALESCE(?, contact_info_json),
                    about_sections_json = COALESCE(?, about_sections_json),
                    is_published = 1, current_version = ?, published_at = NOW(),
                    published_by_user_id = ?, published_by_name = ?, updated_at = NOW()
                 WHERE id = ?'
            )->execute([
                (string)$targetVer['title'],
                (string)$targetVer['content'],
                (string)$targetVer['title'],
                (string)$targetVer['content'],
                $meta['content_style_json'] ?? null,
                $meta['contact_info_json'] ?? null,
                $meta['about_sections_json'] ?? null,
                $nextVersion,
                (int)$admin['id'],
                (string)$admin['full_name'],
                (int)$page['id'],
            ]);

            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'cms_page_reverted', 'cms_page', $slug, [
                'revertedFromVersion' => $targetVer['version_number'],
                'newVersion' => $nextVersion,
            ]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'CMS revert failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['slug' => $slug, 'version_id' => $versionId],
            ]);
            tikama_json_response(500, ['error' => 'خطا در بازیابی نسخه صفحه. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }

        $updatedPage = $pdo->query('SELECT * FROM cms_pages WHERE id = ' . (int)$page['id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        $lvStmt = $pdo->prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC');
        $lvStmt->execute([(int)$page['id']]);
        $updatedPage['versions'] = $lvStmt->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'newVersion' => $nextVersion, 'page' => $updatedPage]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/homepage-sections/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $pdo->prepare('UPDATE homepage_sections SET title = ?, subtitle = ?, sort_order = ?, is_active = ? WHERE id = ?')
            ->execute([(string)($b['title'] ?? ''), (string)($b['subtitle'] ?? ''), (int)($b['sort_order'] ?? 0), !empty($b['is_active']) ? 1 : 0, (int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/faq') {
        tikama_require_super_admin($authUser);
        tikama_json_response(200, ['items' => $pdo->query('SELECT * FROM faq_items ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'POST' && $path === '/api/admin/faq') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $question = trim((string)($b['question'] ?? ''));
        $answerHtml = tikama_sanitize_html((string)($b['answer_html'] ?? $b['answer'] ?? ''));
        if ($question === '' || $answerHtml === '') {
            tikama_json_response(400, ['error' => 'متن سوال و پاسخ هر دو الزامی هستند.']);
        }
        $maxOrder = (int)$pdo->query('SELECT COALESCE(MAX(sort_order), -1) FROM faq_items')->fetchColumn();
        $sortOrder = array_key_exists('sort_order', $b) && $b['sort_order'] !== null ? (int)$b['sort_order'] : ($maxOrder + 1);
        $isActive = (array_key_exists('is_active', $b) && ($b['is_active'] === false || $b['is_active'] === 0 || $b['is_active'] === '0')) ? 0 : 1;
        $pdo->prepare('INSERT INTO faq_items (question, answer_html, sort_order, is_active) VALUES (?, ?, ?, ?)')
            ->execute([$question, $answerHtml, $sortOrder, $isActive]);
        $id = (int)$pdo->lastInsertId();
        $item = $pdo->query("SELECT * FROM faq_items WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'faq_item_created', 'faq_item', $id, ['question' => $question]);
        tikama_json_response(200, ['ok' => true, 'id' => $id, 'item' => $item]);
    }

    if ($method === 'PUT' && $path === '/api/admin/faq/reorder') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $ids = is_array($b['ids'] ?? null) ? array_map('intval', $b['ids']) : [];
        $upd = $pdo->prepare('UPDATE faq_items SET sort_order = ?, updated_at = NOW() WHERE id = ?');
        foreach (array_values($ids) as $idx => $id) {
            if ($id > 0) {
                $upd->execute([$idx, $id]);
            }
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/faq/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $ex = $pdo->query("SELECT * FROM faq_items WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$ex) {
            tikama_json_response(404, ['error' => 'سوال مورد نظر یافت نشد.']);
        }
        $b = tikama_json_body();
        $question = array_key_exists('question', $b) ? trim((string)$b['question']) : (string)$ex['question'];
        $answerHtml = array_key_exists('answer_html', $b)
            ? tikama_sanitize_html((string)$b['answer_html'])
            : (array_key_exists('answer', $b) ? tikama_sanitize_html((string)$b['answer']) : (string)$ex['answer_html']);
        $isActive = array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : (int)$ex['is_active'];
        $sortOrder = array_key_exists('sort_order', $b) ? (int)$b['sort_order'] : (int)$ex['sort_order'];

        $pdo->prepare('UPDATE faq_items SET question = ?, answer_html = ?, sort_order = ?, is_active = ?, updated_at = NOW() WHERE id = ?')
            ->execute([$question, $answerHtml, $sortOrder, $isActive, $id]);
        $item = $pdo->query("SELECT * FROM faq_items WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'faq_item_updated', 'faq_item', $id, ['question' => $question, 'isActive' => $isActive]);
        tikama_json_response(200, ['ok' => true, 'item' => $item]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/faq/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $pdo->prepare('DELETE FROM faq_items WHERE id = ?')->execute([$id]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'faq_item_deleted', 'faq_item', $id);
        tikama_json_response(200, ['ok' => true]);
    }

    // =========================================================================
    // 5. ADMIN SUPPORT TICKETS MANAGEMENT
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/support/tickets') {
        tikama_require_super_admin($authUser);
        $allowedStatuses = ['new', 'in_progress', 'waiting_user', 'answered', 'closed'];
        $status = trim((string)($_GET['status'] ?? 'all'));
        $category = trim((string)($_GET['category'] ?? 'all'));
        $senderRole = trim((string)($_GET['sender_role'] ?? 'all'));
        $dateFrom = trim((string)($_GET['date_from'] ?? ''));
        $dateTo = trim((string)($_GET['date_to'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));

        $sql = "SELECT st.*,
                       u.full_name AS user_full_name, u.username AS user_username, u.mobile AS user_mobile,
                       au.full_name AS assigned_admin_name,
                       sr.rep_code AS rep_code,
                       (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) AS messages_count,
                       (SELECT COUNT(*) FROM support_attachments sa WHERE sa.ticket_id = st.id) AS attachments_count
                FROM support_tickets st
                LEFT JOIN users u ON u.id = st.user_id
                LEFT JOIN users au ON au.id = st.assigned_admin_id
                LEFT JOIN sales_representatives sr ON sr.id = st.rep_id
                WHERE 1=1";
        $params = [];
        if ($status !== '' && $status !== 'all' && in_array($status, $allowedStatuses, true)) {
            $sql .= ' AND st.status = ?';
            $params[] = $status;
        }
        if ($category !== '' && $category !== 'all') {
            $sql .= ' AND st.category = ?';
            $params[] = $category;
        }
        if ($senderRole !== '' && $senderRole !== 'all') {
            $sql .= ' AND st.sender_role = ?';
            $params[] = $senderRole;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
            $sql .= ' AND DATE(st.created_at) >= ?';
            $params[] = $dateFrom;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
            $sql .= ' AND DATE(st.created_at) <= ?';
            $params[] = $dateTo;
        }
        if ($search !== '') {
            $q = "%{$search}%";
            $sql .= " AND (st.ticket_code LIKE ? OR st.subject LIKE ? OR st.message LIKE ? OR COALESCE(u.full_name, '') LIKE ? OR COALESCE(u.username, '') LIKE ? OR COALESCE(u.mobile, '') LIKE ?)";
            array_push($params, $q, $q, $q, $q, $q, $q);
        }
        $sql .= ' ORDER BY st.unread_by_admin DESC, COALESCE(st.last_message_at, st.created_at) DESC, st.id DESC LIMIT 300';

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $tickets = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $countsRaw = $pdo->query('SELECT status, COUNT(*) AS c FROM support_tickets GROUP BY status')->fetchAll(PDO::FETCH_ASSOC);
        $counts = ['all' => 0, 'new' => 0, 'in_progress' => 0, 'waiting_user' => 0, 'answered' => 0, 'closed' => 0];
        foreach ($countsRaw as $r) {
            $c = (int)$r['c'];
            $counts[(string)$r['status']] = $c;
            $counts['all'] += $c;
        }
        $unreadCount = (int)$pdo->query("SELECT COUNT(*) FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'")->fetchColumn();
        $admins = $pdo->query("SELECT id, full_name, username FROM users WHERE role = 'super_admin' AND is_active = 1 ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);

        tikama_json_response(200, [
            'tickets' => $tickets,
            'counts' => $counts,
            'unreadCount' => $unreadCount,
            'admins' => $admins,
        ]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/support/tickets/(\d+)$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $ticketId = (int)$m[1];
        $existing = $pdo->query("SELECT * FROM support_tickets WHERE id = {$ticketId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            tikama_json_response(404, ['error' => 'تیکت مورد نظر یافت نشد.']);
        }
        $b = tikama_json_body();
        $allowedStatuses = ['new', 'in_progress', 'waiting_user', 'answered', 'closed'];
        $nextStatus = array_key_exists('status', $b) ? trim((string)$b['status']) : (string)$existing['status'];
        if (!in_array($nextStatus, $allowedStatuses, true)) {
            tikama_json_response(400, ['error' => 'وضعیت انتخاب‌شده برای تیکت معتبر نیست.']);
        }
        $nextAssigned = array_key_exists('assigned_admin_id', $b)
            ? (!empty($b['assigned_admin_id']) ? (int)$b['assigned_admin_id'] : null)
            : ($existing['assigned_admin_id'] ? (int)$existing['assigned_admin_id'] : null);
        $note = trim((string)($b['note'] ?? ''));

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                "UPDATE support_tickets
                 SET status = ?,
                     assigned_admin_id = ?,
                     closed_at = CASE WHEN ? = 'closed' THEN COALESCE(closed_at, NOW()) ELSE NULL END,
                     unread_by_admin = 0,
                     updated_at = NOW()
                 WHERE id = ?"
            )->execute([$nextStatus, $nextAssigned, $nextStatus, $ticketId]);

            if ($existing['status'] !== $nextStatus) {
                $defaultNote = $nextStatus === 'closed'
                    ? 'بستن تیکت توسط مدیر'
                    : ($existing['status'] === 'closed' ? 'بازگشایی تیکت توسط مدیر' : 'تغییر وضعیت تیکت');
                $pdo->prepare(
                    'INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note)
                     VALUES (?, ?, ?, ?, ?, ?)'
                )->execute([
                    $ticketId,
                    (string)$existing['status'],
                    $nextStatus,
                    (int)$admin['id'],
                    (string)($admin['full_name'] ?: 'مدیر کل'),
                    $note !== '' ? $note : $defaultNote,
                ]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'Support ticket update failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['ticket_id' => $ticketId],
            ]);
            tikama_json_response(500, ['error' => 'خطا در به‌روزرسانی وضعیت تیکت. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }

        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'support_ticket_updated', 'support_ticket', $ticketId, [
            'from' => $existing['status'],
            'to' => $nextStatus,
            'assigned_admin_id' => $nextAssigned,
        ]);
        $detail = tikama_load_support_ticket_detail_admin($pdo, $ticketId);
        tikama_json_response(200, array_merge(['ok' => true], $detail ?: []));
    }

    // =========================================================================
    // 6. INTEGRATIONS CENTER, PAYMENT GATEWAYS, SMS GATEWAYS & WP BRIDGE
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/integrations') {
        tikama_require_super_admin($authUser);
        $payCatalog = [];
        foreach (tikama_payment_adapter_catalog() as $c) {
            $payCatalog[$c['code']] = $c;
        }
        $smsCatalog = [];
        foreach (tikama_sms_adapter_catalog() as $c) {
            $smsCatalog[$c['code']] = $c;
        }

        $payRows = $pdo->query('SELECT * FROM payment_gateways ORDER BY sort_order ASC, is_default DESC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $paymentGateways = [];
        foreach ($payRows as $g) {
            $hyd = tikama_hydrate_payment_gateway($g, $env);
            $code = strtolower(trim((string)($hyd['provider_code'] ?? '')));
            $cat = $payCatalog[$code] ?? null;
            $extra = $hyd['config'] ?? [];
            $isVerified = $cat ? !empty($cat['isVerifiedAdapter']) : (bool)($g['is_verified_adapter'] ?? false);
            $caps = $cat['capabilities'] ?? (json_decode((string)($g['capabilities_json'] ?? '{}'), true) ?: []);
            $paymentGateways[] = [
                'id' => (int)$g['id'],
                'name' => (string)$g['name'],
                'provider_code' => $code,
                'adapter_type' => (string)($g['adapter_type'] ?? 'direct_api'),
                'mode' => (string)($g['mode'] ?? 'live'),
                'currency_mode' => (string)($g['currency_mode'] ?? 'IRT'),
                'merchant_id' => (string)($g['merchant_id'] ?? ''),
                'terminal_id' => (string)($g['terminal_id'] ?? ''),
                'username' => (string)($g['username'] ?? ''),
                'callback_url' => (string)($g['callback_url'] ?? ''),
                'resolved_callback_url' => tikama_gateway_callback_url($hyd),
                'endpoint_url' => (string)($g['endpoint_url'] ?? ''),
                'is_default' => (bool)$g['is_default'],
                'is_active' => (bool)$g['is_active'],
                'is_verified_adapter' => $isVerified,
                'sort_order' => (int)($g['sort_order'] ?? 10),
                'last_status' => (string)($g['last_status'] ?? ''),
                'last_checked_at' => $g['last_checked_at'] ?? null,
                'api_key_masked' => tikama_mask_secret((string)($hyd['api_key'] ?? '')),
                'has_api_key' => (string)($hyd['api_key'] ?? '') !== '',
                'has_password' => (string)($hyd['password'] ?? '') !== '',
                'has_sign_key' => !empty($extra['sign_key_enc']) || (string)($hyd['password'] ?? '') !== '',
                'has_required_credentials' => tikama_payment_has_credentials($code, $hyd),
                'capabilities' => $caps,
            ];
        }

        $smsRows = $pdo->query('SELECT * FROM sms_gateways ORDER BY is_default DESC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $smsGateways = [];
        foreach ($smsRows as $g) {
            $hyd = tikama_hydrate_sms_gateway($g, $env);
            $code = strtolower(trim((string)($hyd['provider_code'] ?? '')));
            $cat = $smsCatalog[$code] ?? null;
            $hasCreds = match ($code) {
                'pino', 'kavenegar', 'smsir' => (string)($hyd['api_key'] ?? '') !== '',
                'ippanel', 'farazsms' => (string)($hyd['api_key'] ?? '') !== '' || ((string)($g['username'] ?? '') !== '' && (string)($hyd['password'] ?? '') !== ''),
                'melipayamak', 'farapayamak', 'payamak_panel' => (string)($g['username'] ?? '') !== '' && (string)($hyd['password'] ?? '') !== '',
                default => false,
            };
            $smsGateways[] = [
                'id' => (int)$g['id'],
                'name' => (string)$g['name'],
                'provider_code' => $code,
                'adapter_type' => (string)($g['adapter_type'] ?? 'direct_api'),
                'api_variant' => (string)($g['api_variant'] ?? 'default'),
                'username' => (string)($g['username'] ?? ''),
                'sender_number' => (string)($g['sender_number'] ?? ''),
                'endpoint_url' => (string)($g['endpoint_url'] ?? ''),
                'is_default' => (bool)$g['is_default'],
                'is_active' => (bool)$g['is_active'],
                'last_status' => (string)($g['last_status'] ?? ''),
                'last_checked_at' => $g['last_checked_at'] ?? null,
                'last_credit_amount' => $g['last_credit_amount'] !== null ? (float)$g['last_credit_amount'] : null,
                'last_credit_checked_at' => $g['last_credit_checked_at'] ?? null,
                'api_key_masked' => tikama_mask_secret((string)($hyd['api_key'] ?? '')),
                'has_api_key' => (string)($hyd['api_key'] ?? '') !== '',
                'has_password' => (string)($hyd['password'] ?? '') !== '',
                'has_required_credentials' => $hasCreds,
                'capabilities' => $cat['capabilities'] ?? (json_decode((string)($g['capabilities_json'] ?? '{}'), true) ?: []),
            ];
        }

        $smsTemplates = $pdo->query('SELECT * FROM sms_templates ORDER BY id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $smsPatterns = $pdo->query('SELECT * FROM sms_provider_patterns ORDER BY provider_code ASC, event_key ASC')->fetchAll(PDO::FETCH_ASSOC);
        $smsLogs = $pdo->query(
            'SELECT sl.*, sg.name AS gateway_name, sg.provider_code AS gateway_provider
             FROM sms_logs sl
             LEFT JOIN sms_gateways sg ON sg.id = sl.gateway_id
             ORDER BY sl.id DESC LIMIT 60'
        )->fetchAll(PDO::FETCH_ASSOC);
        $paymentTx = $pdo->query(
            'SELECT pt.id, pt.order_id, pt.gateway_id, pt.provider_code, pt.amount_toman, pt.paid_amount_rial, pt.fee_toman,
                    pt.authority, pt.res_num, pt.ref_id, pt.rrn, pt.trace_no, pt.masked_pan, pt.status, pt.gateway_state,
                    pt.error_message, pt.verified_at, pt.reversed_at, pt.created_at,
                    o.order_number, pg.name AS gateway_name
             FROM payment_transactions pt
             JOIN orders o ON o.id = pt.order_id
             LEFT JOIN payment_gateways pg ON pg.id = pt.gateway_id
             ORDER BY pt.id DESC LIMIT 60'
        )->fetchAll(PDO::FETCH_ASSOC);

        $wpRaw = $pdo->query('SELECT * FROM wp_bridge_config WHERE id = 1 LIMIT 1')->fetch(PDO::FETCH_ASSOC) ?: [];
        $wpBridge = $wpRaw;
        $wpBridge['has_api_key'] = !empty($wpRaw['api_key_enc']);
        $wpBridge['has_signing_secret'] = !empty($wpRaw['signing_secret_enc']);
        unset($wpBridge['api_key_enc'], $wpBridge['signing_secret_enc']);

        $pluginReports = $pdo->query('SELECT * FROM plugin_inspector_reports ORDER BY id DESC LIMIT 15')->fetchAll(PDO::FETCH_ASSOC);

        tikama_json_response(200, [
            'paymentGateways' => $paymentGateways,
            'smsGateways' => $smsGateways,
            'smsTemplates' => $smsTemplates,
            'smsPatterns' => $smsPatterns,
            'smsLogs' => $smsLogs,
            'paymentTx' => $paymentTx,
            'wpBridge' => $wpBridge,
            'pluginReports' => $pluginReports,
            'paymentAdaptersCatalog' => tikama_payment_adapter_catalog(),
            'smsAdaptersCatalog' => tikama_sms_adapter_catalog(),
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/gateways/payment') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $providerCode = strtolower(trim((string)($b['provider_code'] ?? '')));
        $name = trim((string)($b['name'] ?? ''));
        if ($name === '' || $providerCode === '') {
            tikama_json_response(400, ['error' => 'نام و شناسه ارائه‌دهنده درگاه الزامی است.']);
        }
        if (!empty($b['endpoint_url']) && !tikama_validate_safe_external_url((string)$b['endpoint_url'])) {
            tikama_json_response(400, ['error' => 'آدرس URL درگاه نامعتبر یا غیرمجاز است.']);
        }
        $adapter = tikama_resolve_payment_adapter($providerCode);
        $isVerified = $adapter !== null;
        $wantActive = !empty($b['is_active']);
        if ($wantActive && !$isVerified) {
            tikama_json_response(400, [
                'error' => "درگاه «{$name}» در انتظار مستندات یا اطلاعات اتصال تاییدشده است و امکان فعال‌سازی آن در فروش واقعی وجود ندارد.",
            ]);
        }

        $mode = (($b['mode'] ?? '') === 'sandbox') ? 'sandbox' : 'live';
        $currencyMode = (($b['currency_mode'] ?? '') === 'IRR')
            ? 'IRR'
            : (in_array($providerCode, ['sep', 'paystar'], true) ? 'IRR' : 'IRT');

        $existingExtra = [];
        if (!empty($b['id'])) {
            $exCfg = $pdo->prepare('SELECT config_json FROM payment_gateways WHERE id = ? LIMIT 1');
            $exCfg->execute([(int)$b['id']]);
            $dec = json_decode((string)($exCfg->fetchColumn() ?: '{}'), true);
            if (is_array($dec)) {
                $existingExtra = $dec;
            }
        }
        if (!empty($b['sign_key']) && trim((string)$b['sign_key']) !== '') {
            $existingExtra['sign_key_enc'] = tikama_encrypt_secret(trim((string)$b['sign_key']), $env);
        }

        if (!empty($b['is_default'])) {
            $pdo->exec('UPDATE payment_gateways SET is_default = 0');
        }

        $apiKeyRaw = trim((string)($b['api_key'] ?? ''));
        $apiKeyEnc = $apiKeyRaw !== '' ? tikama_encrypt_secret($apiKeyRaw, $env) : '';
        $passRaw = trim((string)($b['password'] ?? ''));
        $passEnc = $passRaw !== '' ? tikama_encrypt_secret($passRaw, $env) : '';

        if (!empty($b['id'])) {
            $pdo->prepare(
                'UPDATE payment_gateways SET
                    name = ?, provider_code = ?, adapter_type = ?, mode = ?, currency_mode = ?,
                    merchant_id = ?, terminal_id = ?, username = ?, callback_url = ?, endpoint_url = ?,
                    config_json = ?, is_verified_adapter = ?, is_default = ?, is_active = ?,
                    api_key_enc = CASE WHEN ? != \'\' THEN ? ELSE api_key_enc END,
                    password_enc = CASE WHEN ? != \'\' THEN ? ELSE password_enc END
                 WHERE id = ?'
            )->execute([
                $name,
                $providerCode,
                (string)($b['adapter_type'] ?? 'direct_api'),
                $mode,
                $currencyMode,
                (string)($b['merchant_id'] ?? ''),
                (string)($b['terminal_id'] ?? ''),
                (string)($b['username'] ?? ''),
                (string)($b['callback_url'] ?? ''),
                (string)($b['endpoint_url'] ?? ''),
                json_encode($existingExtra, JSON_UNESCAPED_UNICODE),
                $isVerified ? 1 : 0,
                !empty($b['is_default']) ? 1 : 0,
                $wantActive ? 1 : 0,
                $apiKeyRaw,
                $apiKeyEnc,
                $passRaw,
                $passEnc,
                (int)$b['id'],
            ]);
        } else {
            $pdo->prepare(
                'INSERT INTO payment_gateways (
                    name, provider_code, adapter_type, mode, currency_mode, merchant_id, api_key_enc, terminal_id, username,
                    password_enc, callback_url, endpoint_url, config_json, is_verified_adapter, is_default, is_active, last_status
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $name,
                $providerCode,
                (string)($b['adapter_type'] ?? 'direct_api'),
                $mode,
                $currencyMode,
                (string)($b['merchant_id'] ?? ''),
                $apiKeyEnc,
                (string)($b['terminal_id'] ?? ''),
                (string)($b['username'] ?? ''),
                $passEnc,
                (string)($b['callback_url'] ?? ''),
                (string)($b['endpoint_url'] ?? ''),
                json_encode($existingExtra, JSON_UNESCAPED_UNICODE),
                $isVerified ? 1 : 0,
                !empty($b['is_default']) ? 1 : 0,
                $wantActive ? 1 : 0,
                $isVerified ? 'ready_for_credentials' : 'awaiting_docs',
            ]);
        }
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_gateway_saved', 'payment_gateway', $b['id'] ?? $providerCode, [
            'name' => $name,
            'providerCode' => $providerCode,
            'mode' => $mode,
            'currencyMode' => $currencyMode,
        ]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/gateways/payment/(\d+)/test$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $row = $pdo->query("SELECT * FROM payment_gateways WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            tikama_json_response(404, ['error' => 'درگاه یافت نشد.']);
        }
        $gw = tikama_hydrate_payment_gateway($row, $env);
        $code = strtolower(trim((string)($gw['provider_code'] ?? '')));
        $adapter = tikama_resolve_payment_adapter($code);
        if (!$adapter) {
            $result = [
                'ok' => false,
                'status' => 'awaiting_docs',
                'message' => 'این درگاه هنوز مستندات تاییدشده عملیاتی ندارد.',
            ];
        } elseif (!tikama_payment_has_credentials($code, $gw)) {
            $result = [
                'ok' => false,
                'status' => 'missing_credentials',
                'message' => 'اطلاعات احراز هویت درگاه (مانند Merchant ID / API Key / Terminal ID) وارد نشده است.',
            ];
        } else {
            if ($code === 'zarinpal') {
                $baseUrl = (($gw['mode'] ?? 'live') === 'sandbox')
                    ? 'https://sandbox.zarinpal.com/pg/v4/payment/feeCalculation.json'
                    : 'https://payment.zarinpal.com/pg/v4/payment/feeCalculation.json';
                $res = \Tikama\Connect\Support\HttpClient::request('POST', $baseUrl, [], [
                    'merchant_id' => (string)($gw['merchant_id'] ?: $gw['api_key']),
                    'amount' => (($gw['currency_mode'] ?? 'IRT') === 'IRR') ? 100000 : 10000,
                    'currency' => (($gw['currency_mode'] ?? 'IRT') === 'IRR') ? 'IRR' : 'IRT',
                ]);
                $d = $res['json']['data'] ?? null;
                if (is_array($d) && (((int)($d['code'] ?? 0) === 100) || isset($d['fee']))) {
                    $result = [
                        'ok' => true,
                        'status' => 'connected_verified',
                        'message' => 'اتصال به زرین‌پال برقرار و Merchant ID تأیید شد.',
                    ];
                } elseif ((int)($res['status'] ?? 0) === 0) {
                    $result = [
                        'ok' => false,
                        'status' => 'network_error',
                        'message' => 'خطا در ارتباط با زرین‌پال: ' . (string)($res['text'] ?? ''),
                    ];
                } else {
                    $errMsg = (string)($res['json']['errors']['message'] ?? ('پاسخ نامعتبر (' . ($res['status'] ?? 0) . ')'));
                    $result = [
                        'ok' => false,
                        'status' => 'auth_failed',
                        'message' => 'بررسی زرین‌پال ناموفق بود: ' . $errMsg,
                    ];
                }
            } else {
                $result = [
                    'ok' => true,
                    'status' => 'configured_ready',
                    'message' => 'اطلاعات اتصال درگاه ثبت و ساختار درخواست آماده پرداخت است.',
                ];
            }
        }
        $pdo->prepare('UPDATE payment_gateways SET last_status = ?, last_checked_at = NOW() WHERE id = ?')
            ->execute([(string)$result['status'], $id]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_gateway_tested', 'payment_gateway', $id, [
            'status' => $result['status'],
            'ok' => $result['ok'],
        ]);
        tikama_json_response(200, $result);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/gateways/payment/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $pdo->prepare('DELETE FROM payment_gateways WHERE id = ?')->execute([(int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/payments/transactions/(\d+)/inquire$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $txId = (int)$m[1];
        $txStmt = $pdo->prepare(
            'SELECT pt.*, o.order_number, o.user_id, o.rep_id, o.status AS order_status, o.total_toman
             FROM payment_transactions pt
             JOIN orders o ON o.id = pt.order_id
             WHERE pt.id = ? LIMIT 1'
        );
        $txStmt->execute([$txId]);
        $txRow = $txStmt->fetch(PDO::FETCH_ASSOC);
        if (!$txRow) {
            tikama_json_response(404, ['error' => 'تراکنش یافت نشد.']);
        }

        $savedCb = json_decode((string)($txRow['raw_callback_json'] ?? '{}'), true);
        if (is_array($savedCb) && count($savedCb) > 0) {
            $out = tikama_handle_gateway_callback($pdo, $env, (string)($txRow['provider_code'] ?? ''), $savedCb);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_tx_reinquired', 'payment_transaction', $txId, $out);
            tikama_json_response(200, $out);
        }

        $gwRaw = !empty($txRow['gateway_id'])
            ? $pdo->query('SELECT * FROM payment_gateways WHERE id = ' . (int)$txRow['gateway_id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC)
            : null;
        if (!$gwRaw) {
            tikama_json_response(502, ['error' => 'درگاه تراکنش یافت نشد.']);
        }
        $gw = tikama_hydrate_payment_gateway($gwRaw, $env);
        $adapter = tikama_resolve_payment_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(502, ['error' => 'آداپتور درگاه معتبر نیست.']);
        }

        $inq = $adapter->inquireTransaction(
            $gw,
            (string)($txRow['authority'] ?? ''),
            (string)(($txRow['rrn'] ?? '') ?: ($txRow['ref_id'] ?? '')),
            (int)$txRow['amount_toman']
        );
        $inqStatus = (string)($inq['status'] ?? 'unknown');
        if ($inqStatus === 'paid_unverified' || $inqStatus === 'verified') {
            $out = tikama_handle_gateway_callback($pdo, $env, (string)$gw['provider_code'], [
                'Authority' => (string)($txRow['authority'] ?? ''),
                'Status' => 'OK',
                'ref_num' => (string)(($txRow['rrn'] ?? '') ?: ($txRow['ref_id'] ?? '')),
                'order_id' => (string)($txRow['res_num'] ?? ''),
            ]);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_tx_reinquired', 'payment_transaction', $txId, $out);
            tikama_json_response(200, $out);
        }
        if ($inqStatus === 'reversed') {
            $pdo->prepare("UPDATE payment_transactions SET status = 'reversed', reversed_at = NOW(), error_message = ? WHERE id = ?")
                ->execute([(string)($inq['message'] ?? ''), $txId]);
        } elseif ($inqStatus === 'failed') {
            tikama_cancel_conflicted_order($pdo, (int)$txRow['order_id'], (string)($inq['message'] ?? 'تراکنش ناموفق در استعلام'), (int)$admin['id']);
        }
        $resPayload = [
            'status' => $inqStatus,
            'orderNumber' => $txRow['order_number'],
            'refId' => $inq['ref_id'] ?? ($inq['refId'] ?? null),
            'txId' => $txId,
            'message' => (string)($inq['message'] ?? ''),
        ];
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_tx_reinquired', 'payment_transaction', $txId, $resPayload);
        tikama_json_response(200, $resPayload);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/payments/transactions/(\d+)/reverse$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $txId = (int)$m[1];
        $txStmt = $pdo->prepare(
            'SELECT pt.*, o.status AS order_status, o.session_id, o.ticket_count, o.discount_code
             FROM payment_transactions pt
             JOIN orders o ON o.id = pt.order_id
             WHERE pt.id = ? LIMIT 1'
        );
        $txStmt->execute([$txId]);
        $txRow = $txStmt->fetch(PDO::FETCH_ASSOC);
        if (!$txRow) {
            tikama_json_response(404, ['error' => 'تراکنش یافت نشد.']);
        }
        $gwRaw = !empty($txRow['gateway_id'])
            ? $pdo->query('SELECT * FROM payment_gateways WHERE id = ' . (int)$txRow['gateway_id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC)
            : null;
        if (!$gwRaw) {
            tikama_json_response(400, ['error' => 'اطلاعات درگاه این تراکنش یافت نشد.']);
        }
        $gw = tikama_hydrate_payment_gateway($gwRaw, $env);
        $adapter = tikama_resolve_payment_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['error' => 'آداپتور درگاه معتبر نیست.']);
        }
        $rev = $adapter->reverseTransaction($gw, (string)($txRow['authority'] ?? ''), (string)(($txRow['rrn'] ?? '') ?: ($txRow['ref_id'] ?? '')));
        if (empty($rev['ok'])) {
            tikama_json_response(400, ['error' => (string)($rev['message'] ?? 'برگشت تراکنش از سوی درگاه تایید نشد.')]);
        }

        $pdo->beginTransaction();
        try {
            $revMsg = (string)($rev['message'] ?? 'برگشت تراکنش');
            $pdo->prepare("UPDATE payment_transactions SET status = 'reversed', reversed_at = NOW(), error_message = ? WHERE id = ?")
                ->execute(['برگشت توسط مدیر: ' . $revMsg, $txId]);

            if (in_array((string)$txRow['order_status'], ['paid', 'completed'], true)) {
                $pdo->prepare("UPDATE orders SET status = 'refunded' WHERE id = ?")->execute([(int)$txRow['order_id']]);
                $pdo->prepare("UPDATE tickets SET status = 'refunded' WHERE order_id = ?")->execute([(int)$txRow['order_id']]);
                $pdo->prepare("UPDATE hall_seats SET status = 'available', order_id = NULL WHERE order_id = ?")->execute([(int)$txRow['order_id']]);
                $pdo->prepare("UPDATE event_sessions SET sold_count = GREATEST(0, CAST(sold_count AS SIGNED) - ?), status = 'on_sale' WHERE id = ?")
                    ->execute([(int)($txRow['ticket_count'] ?? 0), (int)$txRow['session_id']]);
                if (function_exists('tikama_reverse_loyalty_points')) {
                    tikama_reverse_loyalty_points($pdo, (int)$txRow['order_id'], 'بازگشت امتیاز به‌دلیل برگشت تراکنش بانکی', (int)$admin['id']);
                }
            } elseif ((string)$txRow['order_status'] === 'pending_payment') {
                $pdo->prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?")->execute([(int)$txRow['order_id']]);
            }

            $pdo->prepare("INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, ?, 'refunded', ?, ?)")
                ->execute([(int)$txRow['order_id'], (string)$txRow['order_status'], $revMsg, (int)$admin['id']]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'Payment tx reverse DB failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['tx_id' => $txId],
            ]);
            tikama_json_response(500, ['error' => 'خطا در ثبت برگشت تراکنش در دیتابیس. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'payment_tx_reversed', 'payment_transaction', $txId, [
            'ok' => true,
            'message' => $rev['message'] ?? '',
        ]);
        tikama_json_response(200, ['ok' => true, 'message' => (string)($rev['message'] ?? 'تراکنش برگشت داده شد.')]);
    }

    if ($method === 'POST' && $path === '/api/admin/gateways/sms') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $providerCode = strtolower(trim((string)($b['provider_code'] ?? '')));
        $name = trim((string)($b['name'] ?? ''));
        if ($name === '' || $providerCode === '') {
            tikama_json_response(400, ['error' => 'نام و شناسه سرویس پیامک الزامی است.']);
        }
        if (!empty($b['endpoint_url']) && !tikama_validate_safe_external_url((string)$b['endpoint_url'])) {
            tikama_json_response(400, ['error' => 'آدرس URL پنل پیامکی نامعتبر یا غیرمجاز است.']);
        }
        $apiVariant = trim((string)($b['api_variant'] ?? 'default')) ?: 'default';
        if (!empty($b['is_default'])) {
            $pdo->exec('UPDATE sms_gateways SET is_default = 0');
        }
        $apiKeyRaw = trim((string)($b['api_key'] ?? ''));
        $apiKeyEnc = $apiKeyRaw !== '' ? tikama_encrypt_secret($apiKeyRaw, $env) : '';
        $passRaw = trim((string)($b['password'] ?? ''));
        $passEnc = $passRaw !== '' ? tikama_encrypt_secret($passRaw, $env) : '';

        if (!empty($b['id'])) {
            $pdo->prepare(
                'UPDATE sms_gateways SET
                    name = ?, provider_code = ?, adapter_type = ?, api_variant = ?, username = ?, sender_number = ?, endpoint_url = ?, is_default = ?, is_active = ?,
                    api_key_enc = CASE WHEN ? != \'\' THEN ? ELSE api_key_enc END,
                    password_enc = CASE WHEN ? != \'\' THEN ? ELSE password_enc END
                 WHERE id = ?'
            )->execute([
                $name,
                $providerCode,
                (string)($b['adapter_type'] ?? 'direct_api'),
                $apiVariant,
                (string)($b['username'] ?? ''),
                (string)($b['sender_number'] ?? ''),
                (string)($b['endpoint_url'] ?? ''),
                !empty($b['is_default']) ? 1 : 0,
                !empty($b['is_active']) ? 1 : 0,
                $apiKeyRaw,
                $apiKeyEnc,
                $passRaw,
                $passEnc,
                (int)$b['id'],
            ]);
        } else {
            $pdo->prepare(
                'INSERT INTO sms_gateways (name, provider_code, adapter_type, api_variant, api_key_enc, username, password_enc, sender_number, endpoint_url, is_default, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $name,
                $providerCode,
                (string)($b['adapter_type'] ?? 'direct_api'),
                $apiVariant,
                $apiKeyEnc,
                (string)($b['username'] ?? ''),
                $passEnc,
                (string)($b['sender_number'] ?? ''),
                (string)($b['endpoint_url'] ?? ''),
                !empty($b['is_default']) ? 1 : 0,
                !empty($b['is_active']) ? 1 : 0,
            ]);
        }
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'sms_gateway_saved', 'sms_gateway', $b['id'] ?? $providerCode, [
            'name' => $name,
            'providerCode' => $providerCode,
            'apiVariant' => $apiVariant,
        ]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/gateways/sms/(\d+)/test-connection$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $row = $pdo->query("SELECT * FROM sms_gateways WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            tikama_json_response(404, ['error' => 'پنل پیامکی یافت نشد.']);
        }
        $gw = tikama_hydrate_sms_gateway($row, $env);
        $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['ok' => false, 'status' => 'unsupported_provider', 'message' => 'آداپتور پیامک پشتیبانی نمی‌شود.']);
        }

        $creditRes = $adapter->getCredit($gw);
        $numRes = $adapter->getNumbers($gw);
        $ok = !empty($creditRes['ok']) || !empty($numRes['ok']);
        $statusStr = $ok ? 'connected_verified' : 'auth_failed';
        $creditVal = isset($creditRes['credit']) && $creditRes['credit'] !== null ? (float)$creditRes['credit'] : null;

        $pdo->prepare(
            'UPDATE sms_gateways SET
                last_status = ?,
                last_checked_at = NOW(),
                last_credit_amount = COALESCE(?, last_credit_amount),
                last_credit_checked_at = CASE WHEN ? IS NOT NULL THEN NOW() ELSE last_credit_checked_at END
             WHERE id = ?'
        )->execute([$statusStr, $creditVal, $creditVal, $id]);

        tikama_json_response(200, [
            'ok' => $ok,
            'status' => $statusStr,
            'message' => $ok
                ? 'اتصال به پنل پیامکی با موفقیت برقرار شد.'
                : (string)($creditRes['message'] ?? $numRes['message'] ?? 'عدم موفقیت در برقراری اتصال با پنل پیامکی.'),
            'credit' => $creditVal,
            'currency' => 'IRR',
            'numbers' => $numRes['numbers'] ?? [],
        ]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/gateways/sms/(\d+)/credit$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $row = $pdo->query("SELECT * FROM sms_gateways WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            tikama_json_response(404, ['error' => 'پنل پیامکی یافت نشد.']);
        }
        $gw = tikama_hydrate_sms_gateway($row, $env);
        $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['ok' => false, 'message' => 'آداپتور پیامک پشتیبانی نمی‌شود.']);
        }
        $res = $adapter->getCredit($gw);
        if (!empty($res['ok']) && isset($res['credit']) && $res['credit'] !== null) {
            $pdo->prepare('UPDATE sms_gateways SET last_credit_amount = ?, last_credit_checked_at = NOW() WHERE id = ?')
                ->execute([(float)$res['credit'], $id]);
        }
        $chargeUrl = (string)($res['charge_url'] ?? $res['chargeUrl'] ?? '');
        tikama_json_response(200, [
            'ok' => !empty($res['ok']),
            'credit' => $res['credit'] ?? null,
            'currency' => 'IRR',
            'chargeUrl' => $chargeUrl,
            'message' => !empty($res['ok'])
                ? 'موجودی با موفقیت دریافت شد.'
                : (string)($res['message'] ?? 'خطا در دریافت اعتبار پنل پیامکی.'),
        ]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/gateways/sms/(\d+)/numbers$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $row = $pdo->query("SELECT * FROM sms_gateways WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            tikama_json_response(404, ['error' => 'پنل پیامکی یافت نشد.']);
        }
        $gw = tikama_hydrate_sms_gateway($row, $env);
        $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['ok' => false, 'numbers' => [], 'message' => 'آداپتور پیامک پشتیبانی نمی‌شود.']);
        }
        $res = $adapter->getNumbers($gw);
        $nums = is_array($res['numbers'] ?? null) ? $res['numbers'] : [];
        tikama_json_response(200, [
            'ok' => !empty($res['ok']),
            'numbers' => $nums,
            'message' => (string)($res['message'] ?? (!empty($res['ok']) ? 'خطوط دریافت شد.' : 'استعلام خطوط برای این سرویس پشتیبانی نمی‌شود.')),
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/gateways/sms/test') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $rawMobile = trim((string)($b['mobile'] ?? $admin['mobile'] ?? ''));
        $mobile = tikama_normalize_mobile($rawMobile) ?: $rawMobile;
        $gatewayId = !empty($b['gatewayId']) ? (int)$b['gatewayId'] : 0;
        $sendingType = (($b['sendingType'] ?? '') === 'pattern') ? 'pattern' : ((($b['sendingType'] ?? '') === 'webservice') ? 'webservice' : '');
        $patternCodeOverride = trim((string)($b['patternCode'] ?? ''));
        $customMessage = trim((string)($b['message'] ?? ''));
        $testCode = trim((string)($b['testCode'] ?? '123456')) ?: '123456';

        $eventKey = $sendingType === 'pattern' ? 'otp_login' : 'admin_alert';
        $smsRes = tikama_send_sms_event(
            $pdo,
            $env,
            $eventKey,
            $mobile,
            ['otp_code' => $testCode, 'code' => $testCode, 'order_number' => 'TEST-1001', 'amount' => '500,000'],
            $customMessage,
            [
                'gatewayId' => $gatewayId,
                'forceActive' => true,
                'sendingType' => $sendingType,
                'patternCodeOverride' => $patternCodeOverride,
            ]
        );
        $liveSent = !empty($smsRes['liveSent']);
        $provResp = (string)($smsRes['providerResponse'] ?? '');
        tikama_json_response(200, array_merge($smsRes, [
            'message' => $liveSent
                ? "پیامک آزمایشی برای شماره {$mobile} با موفقیت ارسال شد."
                : ($provResp !== '' ? $provResp : "پیامک آزمایشی برای شماره {$mobile} در گزارش پیامک‌ها ثبت شد."),
        ]));
    }

    if ($method === 'POST' && preg_match('#^/api/admin/sms/logs/(\d+)/refresh-status$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $log = $pdo->query("SELECT * FROM sms_logs WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$log) {
            tikama_json_response(404, ['error' => 'رکورد پیامک یافت نشد.']);
        }
        if (empty($log['gateway_id'])) {
            tikama_json_response(400, ['error' => 'این پیامک از طریق پنل زنده ارسال نشده است.']);
        }
        $gwRow = $pdo->query('SELECT * FROM sms_gateways WHERE id = ' . (int)$log['gateway_id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        if (!$gwRow) {
            tikama_json_response(404, ['error' => 'پنل پیامکی مرتبط یافت نشد.']);
        }
        $gw = tikama_hydrate_sms_gateway($gwRow, $env);
        $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['error' => 'آداپتور پیامک پشتیبانی نمی‌شود.']);
        }
        $res = $adapter->getDeliveryStatus($gw, (string)($log['provider_message_id'] ?? ''), (string)($log['bulk_id'] ?? ''));
        $deliveryStatus = (string)($res['delivery_status'] ?? $res['deliveryStatus'] ?? 'unknown');
        if (!empty($res['ok'])) {
            $pdo->prepare('UPDATE sms_logs SET delivery_status = ? WHERE id = ?')->execute([$deliveryStatus, $id]);
        }
        tikama_json_response(200, [
            'ok' => !empty($res['ok']),
            'deliveryStatus' => $deliveryStatus,
            'delivery_status' => $deliveryStatus,
            'message' => !empty($res['ok']) ? "وضعیت تحویل: {$deliveryStatus}" : 'استعلام وضعیت تحویل ناموفق بود یا پشتیبانی نمی‌شود.',
        ]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/sms-templates/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $patParams = array_key_exists('pattern_params_json', $b)
            ? (is_string($b['pattern_params_json']) ? $b['pattern_params_json'] : json_encode($b['pattern_params_json'], JSON_UNESCAPED_UNICODE))
            : null;
        $pdo->prepare(
            'UPDATE sms_templates SET
                body = ?,
                is_active = ?,
                provider_pattern_code = COALESCE(?, provider_pattern_code),
                pattern_params_json = COALESCE(?, pattern_params_json)
             WHERE id = ?'
        )->execute([
            (string)($b['body'] ?? ''),
            !empty($b['is_active']) ? 1 : 0,
            array_key_exists('provider_pattern_code', $b) ? (string)($b['provider_pattern_code'] ?? '') : null,
            $patParams,
            $id,
        ]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && $path === '/api/admin/sms-patterns') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $prov = strtolower(trim((string)($b['provider_code'] ?? '')));
        $ev = trim((string)($b['event_key'] ?? ''));
        if ($prov === '' || $ev === '') {
            tikama_json_response(400, ['error' => 'شناسه سرویس‌دهنده و کلید رویداد الزامی است.']);
        }
        $rawParams = $b['param_names_json'] ?? '[]';
        $paramStr = is_array($rawParams)
            ? json_encode(array_values(array_map('strval', $rawParams)), JSON_UNESCAPED_UNICODE)
            : (trim((string)$rawParams) ?: '[]');
        $isActive = array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : 1;

        $pdo->prepare(
            'INSERT INTO sms_provider_patterns (provider_code, event_key, template_code, param_names_json, is_active, updated_at)
             VALUES (?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE
                template_code = VALUES(template_code),
                param_names_json = VALUES(param_names_json),
                is_active = VALUES(is_active),
                updated_at = NOW()'
        )->execute([$prov, $ev, trim((string)($b['template_code'] ?? '')), $paramStr, $isActive]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && $path === '/api/admin/wp-bridge') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $bridgeUrl = trim((string)($b['bridge_url'] ?? ''));
        if ($bridgeUrl !== '' && !tikama_validate_safe_external_url($bridgeUrl)) {
            tikama_json_response(400, ['error' => 'آدرس URL پل وردپرس نامعتبر یا غیرمجاز است.']);
        }
        $isEnabled = !empty($b['is_enabled']) ? 1 : 0;
        $apiKeyRaw = trim((string)($b['api_key'] ?? ''));
        $apiKeyEnc = $apiKeyRaw !== '' ? tikama_encrypt_secret($apiKeyRaw, $env) : '';
        $sigRaw = trim((string)($b['signing_secret'] ?? ''));
        $sigEnc = $sigRaw !== '' ? tikama_encrypt_secret($sigRaw, $env) : '';
        $allowedPlugins = is_array($b['allowed_plugins'] ?? null)
            ? array_values(array_map('strval', $b['allowed_plugins']))
            : ['zarinpal-wp', 'idpay-wp', 'kavenegar-wp'];

        $pdo->prepare(
            'UPDATE wp_bridge_config SET
                is_enabled = ?,
                bridge_url = ?,
                api_key_enc = CASE WHEN ? != \'\' THEN ? ELSE api_key_enc END,
                signing_secret_enc = CASE WHEN ? != \'\' THEN ? ELSE signing_secret_enc END,
                allowed_plugins_json = ?,
                last_ping_status = ?,
                last_ping_at = NOW(),
                updated_at = NOW()
             WHERE id = 1'
        )->execute([
            $isEnabled,
            $bridgeUrl,
            $apiKeyRaw,
            $apiKeyEnc,
            $sigRaw,
            $sigEnc,
            json_encode($allowedPlugins, JSON_UNESCAPED_UNICODE),
            ($isEnabled && $bridgeUrl !== '') ? 'configured_isolated_https' : 'disabled',
        ]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'wp_bridge_updated', 'wp_bridge', '1', [
            'is_enabled' => (bool)$isEnabled,
            'bridge_url' => $bridgeUrl,
        ]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && $path === '/api/admin/wp-bridge/inspect-zip') {
        $admin = tikama_require_super_admin($authUser);
        if (empty($_FILES['plugin_zip']) || ($_FILES['plugin_zip']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            tikama_json_response(400, ['error' => 'فایل ZIP انتخاب نشده است یا آپلود ناموفق بود.']);
        }
        $file = $_FILES['plugin_zip'];
        $origName = substr(basename((string)($file['name'] ?? 'plugin.zip')), 0, 200);
        $size = (int)($file['size'] ?? 0);
        $tmpPath = (string)($file['tmp_name'] ?? '');

        try {
            $report = tikama_inspect_wp_plugin_zip($tmpPath, $size);
            $pdo->prepare(
                'INSERT INTO plugin_inspector_reports (filename, size_bytes, detected_kind, detected_provider, findings_json, endpoints_json, hooks_json, warnings_json, uploaded_by_user_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $origName,
                $size,
                $report['detectedKind'],
                $report['detectedProvider'],
                json_encode($report, JSON_UNESCAPED_UNICODE),
                json_encode($report['endpointsFound'], JSON_UNESCAPED_UNICODE),
                json_encode($report['hooksFound'], JSON_UNESCAPED_UNICODE),
                json_encode($report['warnings'], JSON_UNESCAPED_UNICODE),
                (int)$admin['id'],
            ]);
            tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'wp_plugin_zip_inspected', 'plugin_inspector', $origName, [
                'detectedKind' => $report['detectedKind'],
                'detectedProvider' => $report['detectedProvider'],
                'warningCount' => count($report['warnings']),
            ]);
            tikama_json_response(200, ['ok' => true, 'report' => $report]);
        } catch (Throwable $e) {
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => $e instanceof PDOException ? 'error' : 'warning',
                'request_id' => $reqId,
                'status_code' => $e instanceof PDOException ? 500 : 400,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'WP plugin inspect failed: ' . $e->getMessage(),
            ]);
            if ($e instanceof PDOException) {
                tikama_json_response(500, ['error' => 'خطا در ذخیره گزارش بررسی افزونه. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
            }
            tikama_json_response(400, ['error' => $e->getMessage()]);
        }
    }

    // =========================================================================
    // 7. REPORTS CSV EXPORT, SYSTEM BACKUP, DEMO PURGE & INSTALLER ZIP
    // =========================================================================

    if ($method === 'GET' && $path === '/api/admin/reports/export.csv') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query(
            'SELECT o.order_number, o.created_at, e.title AS event_title, o.buyer_name, o.buyer_mobile,
                    o.channel, o.payment_method, o.ticket_count, o.subtotal_toman, o.discount_toman, o.total_toman, o.status
             FROM orders o
             JOIN events e ON e.id = o.event_id
             ORDER BY o.created_at DESC'
        )->fetchAll(PDO::FETCH_ASSOC);

        $header = ['شماره سفارش', 'تاریخ شمسی', 'رویداد', 'خریدار', 'موبایل', 'کانال فروش', 'روش پرداخت', 'تعداد بلیت', 'مبلغ پایه (تومان)', 'تخفیف (تومان)', 'مبلغ نهایی (تومان)', 'وضعیت'];
        $lines = ["\xEF\xBB\xBF" . implode(',', $header)];
        foreach ($rows as $r) {
            $ts = strtotime((string)($r['created_at'] ?? '')) ?: time();
            $jDate = tikama_to_jalali_date($ts);
            $evTitle = '"' . str_replace('"', '""', (string)$r['event_title']) . '"';
            $buyerName = '"' . str_replace('"', '""', (string)$r['buyer_name']) . '"';
            $lines[] = implode(',', [
                (string)$r['order_number'],
                $jDate,
                $evTitle,
                $buyerName,
                (string)$r['buyer_mobile'],
                (string)$r['channel'],
                (string)$r['payment_method'],
                (string)$r['ticket_count'],
                (string)$r['subtotal_toman'],
                (string)$r['discount_toman'],
                (string)$r['total_toman'],
                (string)$r['status'],
            ]);
        }
        $csv = implode("\n", $lines);

        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="tikama-financial-report.csv"');
        header('Content-Length: ' . strlen($csv));
        header('Cache-Control: no-store');
        echo $csv;
        exit;
    }

    if ($method === 'POST' && $path === '/api/admin/system/backup') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $backupDir = tikama_storage_dir() . '/backups';
        if (!is_dir($backupDir)) {
            @mkdir($backupDir, 0755, true);
        }
        $cfg = tikama_get_system_config($pdo);
        $version = (string)($cfg['app_version'] ?? TIKAMA_APP_VERSION);
        $filename = 'tikama-backup-' . date('Ymd-His') . '-' . time() . '.sql';
        $dest = $backupDir . '/' . $filename;

        $fp = @fopen($dest, 'wb');
        if (!$fp) {
            tikama_json_response(500, ['error' => 'امکان ایجاد فایل پشتیبان در پوشه storage/backups وجود ندارد.']);
        }
        fwrite($fp, "-- TIKAMA MySQL/MariaDB Backup\n-- Generated UTC: " . gmdate('c') . "\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n");
        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tables as $tbl) {
            $tblName = str_replace('`', '', (string)$tbl);
            $createRow = $pdo->query("SHOW CREATE TABLE `{$tblName}`")->fetch(PDO::FETCH_NUM);
            if ($createRow && !empty($createRow[1])) {
                fwrite($fp, "DROP TABLE IF EXISTS `{$tblName}`;\n" . $createRow[1] . ";\n\n");
            }
            $dataStmt = $pdo->query("SELECT * FROM `{$tblName}`");
            while ($row = $dataStmt->fetch(PDO::FETCH_ASSOC)) {
                $cols = array_map(static fn (string $c): string => '`' . str_replace('`', '', $c) . '`', array_keys($row));
                $vals = array_map(static function (mixed $v) use ($pdo): string {
                    if ($v === null) {
                        return 'NULL';
                    }
                    return $pdo->quote((string)$v);
                }, array_values($row));
                fwrite($fp, "INSERT INTO `{$tblName}` (" . implode(', ', $cols) . ') VALUES (' . implode(', ', $vals) . ");\n");
            }
            fwrite($fp, "\n");
        }
        fwrite($fp, "SET FOREIGN_KEY_CHECKS = 1;\n");
        fclose($fp);
        @chmod($dest, 0600);

        $size = is_file($dest) ? (int)filesize($dest) : 0;
        $note = trim((string)($b['note'] ?? '')) ?: 'پشتیبان‌گیری دستی پیش از به‌روزرسانی';
        $pdo->prepare('INSERT INTO system_backups (version, filename, size_bytes, note) VALUES (?, ?, ?, ?)')
            ->execute([$version, $filename, $size, $note]);
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'system_backup_created', 'system', $filename, ['size' => $size]);
        tikama_json_response(200, ['ok' => true, 'filename' => $filename, 'size' => $size]);
    }

    if ($method === 'POST' && $path === '/api/admin/system/purge-demo-data') {
        $admin = tikama_require_super_admin($authUser);
        $demoSlugs = [
            'tehran-nocturne-symphony',
            'grey-shadows-theater',
            'silent-nights-piano-cello',
            'prism-digital-light-exhibition',
            'white-frame-film-festival',
            'digital-architecture-summit-1405',
        ];
        $demoMediaUrls = [
            '/src/assets/images/hero_concert_stage_1796331385306.jpg',
            '/src/assets/images/event_theater_stage_1796331389055.jpg',
            '/src/assets/images/event_music_festival_1796331387736.jpg',
            '/src/assets/images/event_art_exhibition_1796331389056.jpg',
            '/src/assets/images/event_cinema_premiere_1796331387288.jpg',
            '/src/assets/images/event_workshop_summit_1796331390681.jpg',
        ];
        $demoHallMapNames = [
            'تالار وحدت — چیدمان ارکسترال',
            'تماشاخانه ایرانشهر — سالن بلک‌باکس',
        ];

        $removedEvents = 0;
        $skippedRealEvents = 0;
        $removedDiscounts = 0;
        $removedMedia = 0;
        $removedHallMaps = 0;

        $pdo->beginTransaction();
        try {
            $evLookup = $pdo->prepare('SELECT id FROM events WHERE slug = ? LIMIT 1');
            $ordCnt = $pdo->prepare('SELECT COUNT(*) FROM orders WHERE event_id = ?');
            $tktCnt = $pdo->prepare('SELECT COUNT(*) FROM tickets WHERE event_id = ?');
            $evDel = $pdo->prepare('DELETE FROM events WHERE id = ?');
            foreach ($demoSlugs as $slug) {
                $evLookup->execute([$slug]);
                $eid = (int)($evLookup->fetchColumn() ?: 0);
                if ($eid <= 0) {
                    continue;
                }
                $ordCnt->execute([$eid]);
                $tktCnt->execute([$eid]);
                if ((int)$ordCnt->fetchColumn() > 0 || (int)$tktCnt->fetchColumn() > 0) {
                    $skippedRealEvents++;
                    continue;
                }
                $evDel->execute([$eid]);
                $removedEvents++;
            }

            $disc = $pdo->query("SELECT id, used_count FROM discounts WHERE code = 'TIKAMA15' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            if ($disc && (int)$disc['used_count'] === 0) {
                $pdo->prepare('DELETE FROM discounts WHERE id = ?')->execute([(int)$disc['id']]);
                $removedDiscounts++;
            }

            $delMedia = $pdo->prepare('DELETE FROM media_library WHERE url = ?');
            foreach ($demoMediaUrls as $u) {
                $delMedia->execute([$u]);
                $removedMedia += $delMedia->rowCount();
            }

            $hmLookup = $pdo->prepare('SELECT id FROM hall_maps WHERE name = ? LIMIT 1');
            $refEv = $pdo->prepare('SELECT COUNT(*) FROM events WHERE hall_map_id = ?');
            $refSes = $pdo->prepare('SELECT COUNT(*) FROM event_sessions WHERE hall_map_id = ?');
            $delHm = $pdo->prepare('DELETE FROM hall_maps WHERE id = ?');
            foreach ($demoHallMapNames as $hmName) {
                $hmLookup->execute([$hmName]);
                $hid = (int)($hmLookup->fetchColumn() ?: 0);
                if ($hid <= 0) {
                    continue;
                }
                $refEv->execute([$hid]);
                $refSes->execute([$hid]);
                if ((int)$refEv->fetchColumn() === 0 && (int)$refSes->fetchColumn() === 0) {
                    $delHm->execute([$hid]);
                    $removedHallMaps++;
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $admin['id'] ?? null,
                'user_role' => $admin['role'] ?? '',
                'message' => 'Demo purge failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
            ]);
            tikama_json_response(500, ['error' => 'خطا در پاک‌سازی داده‌های آزمایشی. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }

        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'demo_data_purged', 'system', 'cleanup', [
            'removedEvents' => $removedEvents,
            'removedHallMaps' => $removedHallMaps,
            'removedDiscounts' => $removedDiscounts,
            'removedMedia' => $removedMedia,
        ]);
        tikama_json_response(200, [
            'ok' => true,
            'removed' => [
                'events' => $removedEvents,
                'hallMaps' => $removedHallMaps,
                'discounts' => $removedDiscounts,
                'media' => $removedMedia,
            ],
            'report' => [
                'eventsRemoved' => $removedEvents,
                'hallMapsRemoved' => $removedHallMaps,
                'discountsRemoved' => $removedDiscounts,
                'mediaRemoved' => $removedMedia,
                'removedEvents' => $removedEvents,
                'removedHallMaps' => $removedHallMaps,
                'removedDiscounts' => $removedDiscounts,
                'removedMedia' => $removedMedia,
                'skippedRealEvents' => $skippedRealEvents,
            ],
        ]);
    }

    if ($method === 'GET' && $path === '/api/admin/system/download-cpanel-zip') {
        tikama_require_super_admin($authUser);
        $zipPath = tikama_root_dir() . '/release/TIKAMA-INSTALLER.zip';
        if (!is_file($zipPath) || !is_readable($zipPath)) {
            tikama_json_response(404, ['error' => 'بسته نصب TIKAMA-INSTALLER.zip روی این هاست موجود نیست. لطفاً فایل ZIP نهایی را از سرور بیلد دریافت کنید.']);
        }
        $size = (int)filesize($zipPath);
        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="TIKAMA-INSTALLER.zip"');
        header('Content-Length: ' . $size);
        header('Cache-Control: no-store');
        readfile($zipPath);
        exit;
    }

    if ($method === 'POST' && $path === '/api/admin/system/build-cpanel-zip') {
        tikama_require_super_admin($authUser);
        $zipPath = tikama_root_dir() . '/release/TIKAMA-INSTALLER.zip';
        if (is_file($zipPath)) {
            tikama_json_response(200, [
                'ok' => true,
                'exists' => true,
                'size' => (int)filesize($zipPath),
                'message' => 'فایل بسته نصب TIKAMA-INSTALLER.zip روی سرور آماده دانلود است.',
            ]);
        }
        tikama_json_response(400, [
            'error' => 'بازسازی بسته نصب نیازمند محیط ساخت (Node Builder) است و روی هاست اشتراکی cPanel فقط بسته از پیش ساخته‌شده قابل دانلود می‌باشد.',
        ]);
    }

    return false;
}
