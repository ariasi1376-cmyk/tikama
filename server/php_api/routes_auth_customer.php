<?php
/**
 * TIKAMA | تیکاما — Auth, Admin Recovery, Customer, Sales Rep, Entry Scanner & Support Routes
 */
declare(strict_types=1);

function tikama_handle_support_file_upload(PDO $pdo, int $ticketId, int $messageId, int $userId): void
{
    if (empty($_FILES['attachment']) && empty($_FILES['file'])) {
        return;
    }
    $file = $_FILES['attachment'] ?? $_FILES['file'];
    if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        return;
    }
    $size = (int)($file['size'] ?? 0);
    if ($size <= 0 || $size > 5 * 1024 * 1024) {
        tikama_json_response(400, ['error' => 'حجم فایل پیوست نباید بیش از ۵ مگابایت باشد.']);
    }
    $tmp = (string)$file['tmp_name'];
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = $finfo ? (string)finfo_file($finfo, $tmp) : '';
    if ($finfo) {
        finfo_close($finfo);
    }
    $allowed = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'application/pdf' => 'pdf',
    ];
    if (!isset($allowed[$mime])) {
        tikama_json_response(400, ['error' => 'فرمت فایل پیوست مجاز نیست (فقط JPG، PNG، WebP و PDF).']);
    }
    $dir = tikama_storage_dir() . '/private_support_uploads';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
        @file_put_contents($dir . '/.htaccess', "Require all denied\n");
    }
    $stored = bin2hex(random_bytes(16)) . '.' . $allowed[$mime];
    $dest = $dir . '/' . $stored;
    if (!move_uploaded_file($tmp, $dest)) {
        return;
    }
    @chmod($dest, 0640);
    $origName = substr(basename((string)($file['name'] ?? $stored)), 0, 200);
    $pdo->prepare(
        'INSERT INTO support_attachments (ticket_id, message_id, stored_filename, original_name, mime_type, size_bytes, uploaded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$ticketId, $messageId, $stored, $origName, $mime, $size, $userId]);
}

function tikama_handle_auth_customer_routes(
    PDO $pdo,
    array $env,
    string $method,
    string $path,
    ?array $authUser
): bool {
    $secret = tikama_session_secret($env);

    // 1. Auth Endpoints
    if ($method === 'GET' && $path === '/api/auth/me') {
        tikama_json_response(200, ['user' => $authUser]);
    }

    if ($method === 'POST' && $path === '/api/auth/logout') {
        tikama_clear_session_cookie();
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && $path === '/api/auth/register') {
        tikama_json_response(403, ['error' => 'ثبت‌نام کاربران فقط از طریق شماره موبایل و کد تأیید یک‌بارمصرف انجام می‌شود.']);
    }

    if ($method === 'POST' && $path === '/api/installer/complete') {
        $adminCnt = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE role = \'super_admin\' AND is_active = 1')->fetchColumn();
        if ($adminCnt > 0) {
            tikama_json_response(403, ['error' => 'حساب مدیر اصلی قبلاً ایجاد شده است.']);
        }
        $body = tikama_json_body();
        $fullName = trim((string)($body['full_name'] ?? ''));
        $username = trim((string)($body['username'] ?? 'admin'));
        $mobile = tikama_normalize_mobile((string)($body['mobile'] ?? ''));
        $email = trim((string)($body['email'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($fullName === '' || $mobile === '' || strlen($password) < 8) {
            tikama_json_response(400, ['error' => 'نام کامل، موبایل معتبر و رمز عبور حداقل ۸ کاراکتر الزامی است.']);
        }
        $hash = tikama_hash_password($password);
        $pdo->prepare('INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, \'super_admin\', 1)')
            ->execute([$fullName, $username, $mobile, $email !== '' ? $email : null, $hash]);
        $uid = (int)$pdo->lastInsertId();
        $user = tikama_load_auth_user($pdo, $uid);
        $tok = tikama_sign_token(['uid' => $uid, 'role' => 'super_admin', 'iat' => time(), 'exp' => time() + 7 * 86400], $secret);
        tikama_set_session_cookie($tok);
        tikama_json_response(201, ['ok' => true, 'token' => $tok, 'user' => $user]);
    }

    if ($method === 'POST' && $path === '/api/auth/login') {
        $ip = tikama_client_ip();
        if (!tikama_rate_limit("login:{$ip}", 20, 300)) {
            tikama_json_response(429, ['error' => 'تعداد تلاش‌های ورود بیش از حد مجاز است. چند دقیقه دیگر تلاش کنید.']);
        }
        $body = tikama_json_body();
        $identifier = trim((string)($body['identifier'] ?? $body['username'] ?? $body['email'] ?? $body['mobile'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($identifier === '' || $password === '') {
            tikama_json_response(400, ['error' => 'نام کاربری و رمز عبور الزامی است.']);
        }
        $normMobile = tikama_normalize_mobile($identifier);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE (username = ? OR email = ? OR mobile = ? OR mobile = ?) LIMIT 1');
        $stmt->execute([$identifier, strtolower($identifier), $identifier, $normMobile ?: $identifier]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row || !(int)$row['is_active']) {
            tikama_json_response(401, ['error' => 'نام کاربری یا رمز عبور نادرست است.']);
        }
        if ($row['role'] === 'customer') {
            tikama_json_response(403, ['error' => 'ورود کاربران از بخش «ورود کاربران» و با کد یک‌بارمصرف انجام می‌شود.']);
        }
        if (!tikama_verify_password($password, (string)$row['password_hash'])) {
            tikama_json_response(401, ['error' => 'نام کاربری یا رمز عبور نادرست است.']);
        }

        $user = tikama_load_auth_user($pdo, (int)$row['id']);
        if (!$user) {
            tikama_json_response(403, ['error' => 'حساب کاربری یا نمایندگی شما غیرفعال است.']);
        }
        $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([(int)$row['id']]);
        $tok = tikama_sign_token(['uid' => (int)$row['id'], 'role' => (string)$row['role'], 'iat' => time(), 'exp' => time() + 7 * 86400], $secret);
        tikama_set_session_cookie($tok);
        tikama_audit_log($pdo, (int)$row['id'], (string)$row['full_name'], 'staff_login', 'user', (int)$row['id'], ['role' => $row['role']]);
        tikama_json_response(200, ['ok' => true, 'token' => $tok, 'user' => $user]);
    }

    if ($method === 'POST' && $path === '/api/auth/admin-recovery/request') {
        $ip = tikama_client_ip();
        if (!tikama_rate_limit("admin_rec:{$ip}", 5, 600)) {
            tikama_json_response(429, ['error' => 'درخواست‌های بازیابی بیش از حد مجاز است. دقایقی دیگر تلاش کنید.']);
        }
        $body = tikama_json_body();
        $identifier = trim((string)($body['identifier'] ?? ''));
        if ($identifier === '') {
            tikama_json_response(400, ['error' => 'نام کاربری، ایمیل یا موبایل مدیر اصلی را وارد کنید.']);
        }
        $normMobile = tikama_normalize_mobile($identifier);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE role = \'super_admin\' AND is_active = 1 AND (username = ? OR email = ? OR mobile = ? OR mobile = ?) LIMIT 1');
        $stmt->execute([$identifier, strtolower($identifier), $identifier, $normMobile ?: $identifier]);
        $admin = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($admin) {
            $code = (string)random_int(100000, 999999);
            $codeHash = hash_hmac('sha256', $code, $secret);
            $exp = gmdate('Y-m-d H:i:s', time() + 600);
            $pdo->prepare('INSERT INTO otp_codes (mobile, code_hash, expires_at) VALUES (?, ?, ?)')
                ->execute(['RECOVERY:' . $admin['id'], $codeHash, $exp]);

            $smsRes = tikama_send_sms_event($pdo, $env, 'otp_login', (string)$admin['mobile'], ['code' => $code], "کد بازیابی رمز عبور مدیر تیکاما: {$code}");
            if (empty($smsRes['ok'])) {
                $recFile = tikama_storage_dir() . '/admin_recovery.token';
                @file_put_contents($recFile, json_encode([
                    'user_id' => (int)$admin['id'],
                    'username' => (string)$admin['username'],
                    'code' => $code,
                    'expires_at' => $exp,
                ], JSON_UNESCAPED_UNICODE), LOCK_EX);
                @chmod($recFile, 0600);
            }
        }
        tikama_json_response(200, [
            'ok' => true,
            'message' => 'در صورت وجود حساب مدیر اصلی، کد بازیابی ۶ رقمی ارسال شد (یا در صورت نبود پنل پیامک، در فایل امن storage/admin_recovery.token سرور ذخیره گردید).',
        ]);
    }

    if ($method === 'POST' && $path === '/api/auth/admin-recovery/confirm') {
        $ip = tikama_client_ip();
        if (!tikama_rate_limit("admin_rec_confirm:{$ip}", 10, 600)) {
            tikama_json_response(429, ['error' => 'تعداد تلاش‌ها بیش از حد مجاز است.']);
        }
        $body = tikama_json_body();
        $identifier = trim((string)($body['identifier'] ?? ''));
        $code = tikama_digits_ascii(trim((string)($body['code'] ?? '')));
        $newPass = (string)($body['new_password'] ?? '');
        if ($identifier === '' || !preg_match('/^\d{6}$/', $code) || strlen($newPass) < 8) {
            tikama_json_response(400, ['error' => 'شناسه، کد ۶ رقمی معتبر و رمز عبور جدید حداقل ۸ کاراکتر الزامی است.']);
        }
        $normMobile = tikama_normalize_mobile($identifier);
        $stmt = $pdo->prepare('SELECT * FROM users WHERE role = \'super_admin\' AND is_active = 1 AND (username = ? OR email = ? OR mobile = ? OR mobile = ?) LIMIT 1');
        $stmt->execute([$identifier, strtolower($identifier), $identifier, $normMobile ?: $identifier]);
        $admin = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$admin) {
            tikama_json_response(400, ['error' => 'کد بازیابی معتبر نیست یا منقضی شده است.']);
        }
        $cStmt = $pdo->prepare('SELECT * FROM otp_codes WHERE mobile = ? AND used = 0 AND expires_at >= UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1');
        $cStmt->execute(['RECOVERY:' . $admin['id']]);
        $otp = $cStmt->fetch(PDO::FETCH_ASSOC);
        $expectedHash = hash_hmac('sha256', $code, $secret);
        if (!$otp || !hash_equals((string)$otp['code_hash'], $expectedHash)) {
            if ($otp) {
                $pdo->prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?')->execute([(int)$otp['id']]);
            }
            tikama_json_response(400, ['error' => 'کد بازیابی نادرست است یا منقضی شده است.']);
        }
        $pdo->prepare('UPDATE otp_codes SET used = 1 WHERE id = ?')->execute([(int)$otp['id']]);
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([tikama_hash_password($newPass), (int)$admin['id']]);
        @unlink(tikama_storage_dir() . '/admin_recovery.token');
        tikama_audit_log($pdo, (int)$admin['id'], (string)$admin['full_name'], 'admin_password_recovered', 'user', (int)$admin['id']);
        tikama_json_response(200, ['ok' => true, 'message' => 'رمز عبور مدیر اصلی با موفقیت تغییر یافت. اکنون می‌توانید وارد شوید.']);
    }

    if ($method === 'POST' && $path === '/api/auth/otp-request') {
        $body = tikama_json_body();
        $mobile = tikama_normalize_mobile((string)($body['mobile'] ?? ''));
        if ($mobile === '') {
            tikama_json_response(400, ['error' => 'شماره موبایل معتبر ایران وارد کنید (مانند ۰۹۱۲۳۴۵۶۷۸۹).']);
        }
        if (!tikama_rate_limit("otp:{$mobile}", 5, 300)) {
            tikama_json_response(429, ['error' => 'درخواست ارسال کد بیش از حد مجاز است. لطفاً چند دقیقه صبر کنید.']);
        }
        $code = (string)random_int(100000, 999999);
        $codeHash = hash_hmac('sha256', $code, $secret);
        $exp = gmdate('Y-m-d H:i:s', time() + 300);
        $pdo->prepare('INSERT INTO otp_codes (mobile, code_hash, expires_at) VALUES (?, ?, ?)')->execute([$mobile, $codeHash, $exp]);

        $smsRes = tikama_send_sms_event($pdo, $env, 'otp_login', $mobile, ['code' => $code], "کد ورود به تیکاما: {$code}");
        $resp = [
            'ok' => true,
            'mobile' => $mobile,
            'message' => !empty($smsRes['ok']) ? 'کد تأیید به شماره موبایل شما ارسال شد.' : 'پنل پیامک فعال تنظیم نشده است؛ برای تست محیط استقرار کد تولید شد.',
        ];
        if (empty($smsRes['ok']) && (($env['APP_ENV'] ?? 'production') !== 'production' || !empty($env['SHOW_OTP_PREVIEW']))) {
            $resp['previewOtpCode'] = $code;
        }
        tikama_json_response(200, $resp);
    }

    if ($method === 'POST' && $path === '/api/auth/otp-verify') {
        $body = tikama_json_body();
        $mobile = tikama_normalize_mobile((string)($body['mobile'] ?? ''));
        $code = tikama_digits_ascii(trim((string)($body['code'] ?? '')));
        if ($mobile === '' || !preg_match('/^\d{6}$/', $code)) {
            tikama_json_response(400, ['error' => 'شماره موبایل و کد ۶ رقمی الزامی است.']);
        }
        $stmt = $pdo->prepare('SELECT * FROM otp_codes WHERE mobile = ? AND used = 0 AND expires_at >= UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1');
        $stmt->execute([$mobile]);
        $otp = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$otp || (int)$otp['attempts'] >= 5) {
            tikama_json_response(400, ['error' => 'کد تأیید منقضی شده یا نامعتبر است.']);
        }
        $expected = hash_hmac('sha256', $code, $secret);
        if (!hash_equals((string)$otp['code_hash'], $expected)) {
            $pdo->prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?')->execute([(int)$otp['id']]);
            tikama_json_response(400, ['error' => 'کد تأیید واردشده نادرست است.']);
        }
        $pdo->prepare('UPDATE otp_codes SET used = 1 WHERE id = ?')->execute([(int)$otp['id']]);

        $uStmt = $pdo->prepare('SELECT * FROM users WHERE mobile = ? LIMIT 1');
        $uStmt->execute([$mobile]);
        $existing = $uStmt->fetch(PDO::FETCH_ASSOC);

        if ($existing) {
            if (!(int)$existing['is_active']) {
                tikama_json_response(403, ['error' => 'این حساب کاربری مسدود است.']);
            }
            $uid = (int)$existing['id'];
            $role = (string)$existing['role'];
            $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([$uid]);
        } else {
            $names = tikama_split_name((string)($body['full_name'] ?? $body['name'] ?? ''), (string)($body['first_name'] ?? ''), (string)($body['last_name'] ?? ''));
            $fullName = $names['full_name'] !== '' ? $names['full_name'] : 'کاربر تیکاما';
            $randHash = tikama_hash_password(bin2hex(random_bytes(16)));
            $pdo->prepare('INSERT INTO users (full_name, first_name, last_name, mobile, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, \'customer\', 1)')
                ->execute([$fullName, $names['first_name'], $names['last_name'], $mobile, $randHash]);
            $uid = (int)$pdo->lastInsertId();
            $role = 'customer';
            tikama_upsert_contact_link($pdo, [
                'mobile' => $mobile,
                'full_name' => $fullName,
                'first_name' => $names['first_name'],
                'last_name' => $names['last_name'],
                'source' => 'registration',
            ]);
        }

        $user = tikama_load_auth_user($pdo, $uid);
        $tok = tikama_sign_token(['uid' => $uid, 'role' => $role, 'iat' => time(), 'exp' => time() + 7 * 86400], $secret);
        tikama_set_session_cookie($tok);
        tikama_json_response(200, ['ok' => true, 'token' => $tok, 'user' => $user]);
    }

    // 2. Customer Account
    if ($method === 'GET' && $path === '/api/customer/dashboard') {
        $u = tikama_require_auth($authUser);
        $ordersStmt = $pdo->prepare(
            'SELECT o.*, e.title AS event_title, e.slug AS event_slug, e.cover_image, s.title AS session_title, s.jalali_date, s.start_time
             FROM orders o
             JOIN events e ON e.id = o.event_id
             JOIN event_sessions s ON s.id = o.session_id
             WHERE o.user_id = ? OR o.buyer_mobile = ?
             ORDER BY o.id DESC'
        );
        $ordersStmt->execute([(int)$u['id'], (string)$u['mobile']]);
        $orders = $ordersStmt->fetchAll(PDO::FETCH_ASSOC);

        $tStmt = $pdo->prepare(
            'SELECT t.*, e.title AS event_title, e.slug AS event_slug, e.venue_name, e.city, e.address AS venue_address,
                    s.title AS session_title, s.session_date, s.jalali_date, s.start_time
             FROM tickets t
             JOIN events e ON e.id = t.event_id
             JOIN event_sessions s ON s.id = t.session_id
             WHERE t.deleted_at IS NULL AND (t.user_id = ? OR t.buyer_mobile = ?)
             ORDER BY t.id DESC'
        );
        $tStmt->execute([(int)$u['id'], (string)$u['mobile']]);
        $tickets = $tStmt->fetchAll(PDO::FETCH_ASSOC);

        $favStmt = $pdo->prepare(
            'SELECT e.id, e.title, e.slug, e.cover_image, e.poster_image, e.city, e.venue_name, e.jalali_date_label
             FROM user_favorites uf JOIN events e ON e.id = uf.event_id
             WHERE uf.user_id = ? ORDER BY uf.created_at DESC'
        );
        $favStmt->execute([(int)$u['id']]);
        $favorites = $favStmt->fetchAll(PDO::FETCH_ASSOC);

        tikama_json_response(200, ['orders' => $orders, 'tickets' => $tickets, 'favorites' => $favorites]);
    }

    if ($method === 'POST' && preg_match('#^/api/customer/favorites/(\d+)$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $evId = (int)$m[1];
        $chk = $pdo->prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND event_id = ? LIMIT 1');
        $chk->execute([(int)$u['id'], $evId]);
        if ($chk->fetchColumn()) {
            $pdo->prepare('DELETE FROM user_favorites WHERE user_id = ? AND event_id = ?')->execute([(int)$u['id'], $evId]);
            tikama_json_response(200, ['favorited' => false]);
        }
        $pdo->prepare('INSERT IGNORE INTO user_favorites (user_id, event_id) VALUES (?, ?)')->execute([(int)$u['id'], $evId]);
        tikama_json_response(200, ['favorited' => true]);
    }

    if ($method === 'PUT' && $path === '/api/customer/profile') {
        $u = tikama_require_auth($authUser);
        $body = tikama_json_body();
        $names = tikama_split_name((string)($body['full_name'] ?? $body['name'] ?? ''), (string)($body['first_name'] ?? ''), (string)($body['last_name'] ?? ''));
        $email = trim((string)($body['email'] ?? ''));
        if ($names['full_name'] === '') {
            tikama_json_response(400, ['error' => 'نام الزامی است.']);
        }
        $pdo->prepare('UPDATE users SET full_name = ?, first_name = ?, last_name = ?, email = ? WHERE id = ?')
            ->execute([$names['full_name'], $names['first_name'], $names['last_name'], $email !== '' ? $email : null, (int)$u['id']]);
        tikama_json_response(200, ['ok' => true, 'user' => tikama_load_auth_user($pdo, (int)$u['id'])]);
    }

    // 3. Sales Rep Panel Routes
    if ($method === 'GET' && $path === '/api/rep/dashboard') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی محدود به نمایندگان فروش است.']);
        }
        $repId = (int)($u['rep_id'] ?? 0);
        $soldStmt = $repId > 0
            ? $pdo->prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(price_toman), 0) AS total FROM tickets WHERE issued_by_rep_id = ? AND deleted_at IS NULL AND status IN (\'valid\', \'used\')')
            : $pdo->query('SELECT COUNT(*) AS cnt, COALESCE(SUM(price_toman), 0) AS total FROM tickets WHERE is_guest = 1 AND deleted_at IS NULL');
        if ($repId > 0) {
            $soldStmt->execute([$repId]);
        }
        $stats = $soldStmt->fetch(PDO::FETCH_ASSOC) ?: ['cnt' => 0, 'total' => 0];
        tikama_json_response(200, ['stats' => $stats, 'rep_id' => $repId, 'permissions' => $u['permissions']]);
    }

    if ($method === 'GET' && $path === '/api/rep/events') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        tikama_sync_archive_states($pdo);
        $viewAll = $u['role'] === 'super_admin' || in_array('view_all_events', $u['permissions'] ?? [], true);
        $allowed = $u['allowed_event_ids'] ?? [];
        if (!$viewAll && empty($allowed)) {
            tikama_json_response(200, ['events' => []]);
        }
        if ($viewAll) {
            $events = $pdo->query('SELECT e.*, c.name AS category_name FROM events e JOIN categories c ON c.id = e.category_id WHERE e.is_archived = 0 ORDER BY e.id DESC')->fetchAll(PDO::FETCH_ASSOC);
        } else {
            $ph = implode(',', array_fill(0, count($allowed), '?'));
            $stmt = $pdo->prepare("SELECT e.*, c.name AS category_name FROM events e JOIN categories c ON c.id = e.category_id WHERE e.id IN ({$ph}) AND e.is_archived = 0 ORDER BY e.id DESC");
            $stmt->execute($allowed);
            $events = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }
        $sessStmt = $pdo->prepare('SELECT * FROM event_sessions WHERE event_id = ? AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC');
        foreach ($events as &$ev) {
            $sessStmt->execute([(int)$ev['id']]);
            $sessions = tikama_compute_session_fill_stats($pdo, $ev, $sessStmt->fetchAll(PDO::FETCH_ASSOC));
            $sessions = tikama_attach_session_tags($pdo, $sessions);
            foreach ($sessions as &$s) {
                $av = tikama_evaluate_session_availability($ev, $s, 'rep');
                $s['remaining_seats'] = $av['remaining'];
                $s['can_issue_rep'] = $av['allowed'];
                $s['unavailable_reason'] = $av['reason'];
            }
            unset($s);
            $ev['sessions'] = $sessions;
        }
        unset($ev);
        tikama_json_response(200, ['events' => $events]);
    }

    if ($method === 'GET' && ($path === '/api/rep/tickets' || $path === '/api/rep/guest-tickets')) {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $repId = (int)($u['rep_id'] ?? 0);
        $rawEventId = $_GET['eventId'] ?? $_GET['event_id'] ?? 0;
        $rawSessionId = $_GET['sessionId'] ?? $_GET['session_id'] ?? 0;
        $eventId = !empty($rawEventId) ? (int)$rawEventId : 0;
        $sessionId = !empty($rawSessionId) ? (int)$rawSessionId : 0;
        $search = trim((string)($_GET['search'] ?? ''));

        $where = ['t.deleted_at IS NULL', 't.is_guest = 1'];
        $params = [];
        if ($u['role'] !== 'super_admin' && !in_array('view_all_events', $u['permissions'] ?? [], true)) {
            $where[] = 't.issued_by_rep_id = ?';
            $params[] = $repId;
        }
        if ($eventId > 0) {
            $where[] = 't.event_id = ?';
            $params[] = $eventId;
        }
        if ($sessionId > 0) {
            $where[] = 't.session_id = ?';
            $params[] = $sessionId;
        }
        if ($search !== '') {
            $where[] = '(t.buyer_name LIKE ? OR t.buyer_mobile LIKE ? OR t.ticket_number LIKE ? OR t.seat_label LIKE ?)';
            $lk = '%' . $search . '%';
            array_push($params, $lk, $lk, $lk, $lk);
        }
        $stmt = $pdo->prepare(
            'SELECT t.id, t.order_id, t.rep_batch_key, t.ticket_code, t.ticket_number, t.qr_token, t.event_id, t.session_id,
                    t.seat_label, t.section_name, t.row_label, t.seat_number, t.sale_type, t.is_guest,
                    t.buyer_name, t.status, t.used_at, t.created_at,
                    t.issued_by_rep_id, t.rep_username_snapshot,
                    e.title AS event_title, e.venue_name, e.complex_name, e.province, e.city, e.district,
                    e.address, e.venue_phone, e.cover_image, e.poster_image, e.pre_show_notice_html,
                    e.pre_show_notice_style_json, s.title AS session_title, s.session_date, s.jalali_date, s.start_time
             FROM tickets t
             JOIN events e ON e.id = t.event_id
             JOIN event_sessions s ON s.id = t.session_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY t.id DESC LIMIT 500'
        );
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['tickets' => $rows, 'totalInSession' => count($rows)]);
    }

    if ($method === 'POST' && ($path === '/api/rep/tickets' || $path === '/api/rep/guest-tickets')) {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        if ($u['role'] === 'sales_rep') {
            $canIssue = count(array_intersect($u['permissions'] ?? [], ['rep_issue_ticket', 'issue_ticket', 'issue_guest_ticket', 'sell_ticket'])) > 0;
            if (!$canIssue) {
                tikama_json_response(403, ['error' => 'مجوز صدور بلیت برای این نماینده فعال نیست.']);
            }
        }
        $body = tikama_json_body();
        $sessionId = (int)($body['sessionId'] ?? $body['session_id'] ?? 0);
        $rawSeatIds = $body['seatIds'] ?? $body['seat_ids'] ?? [];
        $seatIds = array_values(array_filter(array_map('intval', is_array($rawSeatIds) ? $rawSeatIds : [])));
        $quantity = max(1, (int)($body['quantity'] ?? (count($seatIds) ?: 1)));
        $unifiedName = trim((string)($body['buyerName'] ?? $body['buyer_name'] ?? $body['guestName'] ?? $body['guest_name'] ?? ''));
        $firstNamePart = trim((string)($body['buyerFirstName'] ?? $body['buyer_first_name'] ?? $body['firstName'] ?? ''));
        $lastNamePart = trim((string)($body['buyerLastName'] ?? $body['buyer_last_name'] ?? $body['lastName'] ?? ''));
        $combinedName = trim($unifiedName !== '' ? $unifiedName : trim($firstNamePart . ' ' . $lastNamePart));
        $buyerName = $combinedName !== '' ? $combinedName : 'مهمان';
        $buyerMobile = tikama_normalize_mobile((string)($body['buyerMobile'] ?? $body['buyer_mobile'] ?? $body['guestMobile'] ?? $body['guest_mobile'] ?? $body['mobile'] ?? ''));
        if ($path === '/api/rep/tickets' && ($combinedName === '' || $buyerMobile === '')) {
            tikama_json_response(400, ['error' => 'نام خریدار و شماره موبایل معتبر الزامی هستند.']);
        }

        $pdo->beginTransaction();
        try {
            $sStmt = $pdo->prepare('SELECT * FROM event_sessions WHERE id = ? FOR UPDATE');
            $sStmt->execute([$sessionId]);
            $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
            if (!$sess) {
                $pdo->rollBack();
                tikama_json_response(404, ['error' => 'سانس انتخابی یافت نشد.']);
            }
            $eStmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
            $eStmt->execute([(int)$sess['event_id']]);
            $ev = $eStmt->fetch(PDO::FETCH_ASSOC) ?: [];
            if ($u['role'] === 'sales_rep' && !in_array('view_all_events', $u['permissions'] ?? [], true) && !in_array((int)$ev['id'], $u['allowed_event_ids'] ?? [], true)) {
                $pdo->rollBack();
                tikama_json_response(403, ['error' => 'شما مجوز دسترسی به این رویداد را ندارید.']);
            }
            $av = tikama_evaluate_session_availability($ev, $sess, 'rep');
            if (!$av['allowed']) {
                $pdo->rollBack();
                tikama_json_response(400, ['error' => $av['reason']]);
            }

            $isSeated = !empty($seatIds);
            $countToIssue = $isSeated ? count($seatIds) : $quantity;
            if ($countToIssue > $av['remaining']) {
                $pdo->rollBack();
                tikama_json_response(409, ['error' => 'ظرفیت باقی‌مانده سانس کافی نیست.']);
            }

            $lockedSeats = [];
            if ($isSeated) {
                $ph = implode(',', array_fill(0, count($seatIds), '?'));
                $stLock = $pdo->prepare("SELECT * FROM hall_seats WHERE id IN ({$ph}) AND session_id = ? FOR UPDATE");
                $stLock->execute(array_merge($seatIds, [$sessionId]));
                $lockedSeats = $stLock->fetchAll(PDO::FETCH_ASSOC);
                if (count($lockedSeats) !== count($seatIds)) {
                    $pdo->rollBack();
                    tikama_json_response(400, ['error' => 'برخی صندلی‌ها معتبر نیستند.']);
                }
                foreach ($lockedSeats as $ls) {
                    if ($ls['status'] !== 'available') {
                        $pdo->rollBack();
                        tikama_json_response(409, ['error' => "صندلی {$ls['seat_code']} قبلاً رزرو یا قفل شده است."]);
                    }
                }
            }

            $sharedNum = tikama_generate_8digit_ticket_number($pdo, null, 'REP-' . bin2hex(random_bytes(4)));
            $repId = (int)($u['rep_id'] ?? 0) ?: null;
            $repSnap = (string)($u['username'] ?: $u['full_name']);
            $insT = $pdo->prepare(
                'INSERT INTO tickets (ticket_code, ticket_number, reservation_code, rep_batch_key, qr_token, event_id, session_id, seat_label, section_name, row_label, seat_number, sale_type, buyer_name, buyer_mobile, price_toman, is_guest, issued_by_rep_id, rep_username_snapshot, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, \'valid\')'
            );
            $updSeat = $pdo->prepare('UPDATE hall_seats SET status = \'guest\', guest_ticket_id = ?, issued_by_rep_id = ?, rep_username_snapshot = ? WHERE id = ?');

            $created = [];
            for ($i = 0; $i < $countToIssue; $i++) {
                $ls = $isSeated ? $lockedSeats[$i] : null;
                $rowLbl = $ls ? (string)$ls['row_label'] : '—';
                $seatNum = $ls ? (string)$ls['seat_number'] : '—';
                $seatLbl = $ls ? (string)$ls['seat_code'] : 'پذیرش آزاد';
                $secName = $ls ? (string)$ls['section_name'] : 'پذیرش آزاد';
                $tCode = $sharedNum . ($i === 0 ? '' : '-' . ($i + 1));
                $qr = tikama_sign_tkm8_qr($sharedNum, (int)$ev['id'], $sessionId, $secret) . ($i === 0 ? '' : '-' . ($i + 1));
                $insT->execute([$tCode, $sharedNum, $sharedNum, 'REP', $qr, (int)$ev['id'], $sessionId, $seatLbl, $secName, $rowLbl, $seatNum, $isSeated ? 'seated' : 'capacity', $buyerName, $buyerMobile, $repId, $repSnap]);
                $tid = (int)$pdo->lastInsertId();
                if ($ls) {
                    $updSeat->execute([$tid, $repId, $repSnap, (int)$ls['id']]);
                }
                $created[] = ['id' => $tid, 'ticket_code' => $tCode, 'ticket_number' => $sharedNum, 'qr_token' => $qr, 'seat_label' => $seatLbl, 'row_label' => $rowLbl, 'seat_number' => $seatNum, 'buyer_name' => $buyerName];
            }

            $pdo->prepare('UPDATE event_sessions SET sold_count = sold_count + ?, guest_count = guest_count + ? WHERE id = ?')
                ->execute([$countToIssue, $countToIssue, $sessionId]);

            if ($buyerMobile !== '') {
                tikama_upsert_contact_link($pdo, [
                    'mobile' => $buyerMobile,
                    'full_name' => $buyerName,
                    'source' => 'guest_ticket',
                    'relation_type' => 'guest_ticket',
                    'event_id' => (int)$ev['id'],
                    'session_id' => $sessionId,
                    'ticket_id' => $created[0]['id'] ?? null,
                    'event_title' => (string)($ev['title'] ?? ''),
                    'session_title' => (string)($sess['title'] ?? ''),
                    'session_jalali' => (string)($sess['jalali_date'] ?? ''),
                ]);
            }

            tikama_audit_log($pdo, (int)$u['id'], $repSnap, 'rep_issue_guest_ticket', 'session', $sessionId, ['ticket_number' => $sharedNum, 'count' => $countToIssue]);
            $pdo->commit();
            tikama_json_response(201, ['ok' => true, 'tickets' => $created]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    if ($method === 'DELETE' && preg_match('#^/api/rep/tickets/(\d+)$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $tid = (int)$m[1];
        $body = tikama_json_body();
        $reason = trim((string)($body['reason'] ?? 'حذف توسط نماینده'));
        $pdo->beginTransaction();
        try {
            $tStmt = $pdo->prepare('SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL FOR UPDATE');
            $tStmt->execute([$tid]);
            $t = $tStmt->fetch(PDO::FETCH_ASSOC);
            if (!$t) {
                $pdo->rollBack();
                tikama_json_response(404, ['error' => 'بلیت یافت نشد.']);
            }
            if ($u['role'] !== 'super_admin' && (int)$t['issued_by_rep_id'] !== (int)($u['rep_id'] ?? 0)) {
                $pdo->rollBack();
                tikama_json_response(403, ['error' => 'شما فقط مجاز به حذف بلیت‌های صادرشده توسط خودتان هستید.']);
            }
            $pdo->prepare('UPDATE tickets SET deleted_at = NOW(), deleted_by_user_id = ?, deleted_by_rep_id = ?, delete_reason = ?, status = \'cancelled\' WHERE id = ?')
                ->execute([(int)$u['id'], $u['rep_id'], $reason, $tid]);
            $pdo->prepare('UPDATE hall_seats SET status = \'available\', guest_ticket_id = NULL, issued_by_rep_id = NULL, rep_username_snapshot = \'\' WHERE guest_ticket_id = ?')
                ->execute([$tid]);
            $pdo->prepare('UPDATE event_sessions SET sold_count = GREATEST(0, sold_count - 1), guest_count = GREATEST(0, guest_count - 1) WHERE id = ?')
                ->execute([(int)$t['session_id']]);
            $pdo->prepare(
                'INSERT INTO ticket_deletion_logs (ticket_id, ticket_code, rep_id, rep_username_snapshot, deleted_by_user_id, event_id, session_id, row_label, seat_number, seat_label, buyer_name, reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$tid, $t['ticket_code'], $u['rep_id'], (string)$t['rep_username_snapshot'], (int)$u['id'], (int)$t['event_id'], (int)$t['session_id'], $t['row_label'], $t['seat_number'], $t['seat_label'], $t['buyer_name'], $reason]);
            $pdo->commit();
            tikama_json_response(200, ['ok' => true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    if ($method === 'GET' && $path === '/api/rep/online-report') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['sales_rep', 'super_admin'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $eventId = !empty($_GET['event_id']) ? (int)$_GET['event_id'] : 0;
        $sessionId = !empty($_GET['session_id']) ? (int)$_GET['session_id'] : 0;
        $viewAll = $u['role'] === 'super_admin' || in_array('view_all_events', $u['permissions'] ?? [], true);
        $allowed = $u['allowed_event_ids'] ?? [];
        if (!$viewAll && empty($allowed)) {
            tikama_json_response(200, ['orders' => [], 'summary' => ['orders_count' => 0, 'tickets_count' => 0, 'total_amount' => 0]]);
        }

        $where = ['o.channel = \'online\'', 'o.payment_method = \'online_gateway\'', 'o.status IN (\'paid\', \'completed\')', 'o.is_guest = 0'];
        $params = [];
        if (!$viewAll) {
            $ph = implode(',', array_fill(0, count($allowed), '?'));
            $where[] = "o.event_id IN ({$ph})";
            $params = array_merge($params, $allowed);
        }
        if ($eventId > 0) {
            $where[] = 'o.event_id = ?';
            $params[] = $eventId;
        }
        if ($sessionId > 0) {
            $where[] = 'o.session_id = ?';
            $params[] = $sessionId;
        }
        $stmt = $pdo->prepare(
            'SELECT o.id, o.order_number, o.ticket_number, o.buyer_name, o.buyer_mobile, o.ticket_count, o.total_toman, o.paid_at,
                    e.title AS event_title, s.title AS session_title, s.jalali_date, s.start_time
             FROM orders o
             JOIN events e ON e.id = o.event_id
             JOIN event_sessions s ON s.id = o.session_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY o.id DESC LIMIT 300'
        );
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $totalAmount = 0;
        $totalTickets = 0;
        foreach ($rows as $r) {
            $totalAmount += (int)$r['total_toman'];
            $totalTickets += (int)$r['ticket_count'];
        }
        tikama_json_response(200, [
            'orders' => $rows,
            'summary' => ['orders_count' => count($rows), 'tickets_count' => $totalTickets, 'total_amount' => $totalAmount],
        ]);
    }

    // 4. Entry Scanner (ZERO reservation_code/order_number acceptance, ZERO financial exposure!)
    if ($method === 'GET' && $path === '/api/scanner/session-stats') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['super_admin', 'scanner', 'sales_rep'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $sid = (int)($_GET['sessionId'] ?? $_GET['session_id'] ?? 0);
        $total = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE session_id = {$sid} AND deleted_at IS NULL AND status IN ('valid','used')")->fetchColumn();
        $used = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE session_id = {$sid} AND deleted_at IS NULL AND status = 'used'")->fetchColumn();
        $remaining = max(0, $total - $used);
        tikama_json_response(200, ['sessionId' => $sid, 'totalTickets' => $total, 'checkedIn' => $used, 'remaining' => $remaining]);
    }

    if ($method === 'POST' && $path === '/api/scanner/verify') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['super_admin', 'scanner', 'sales_rep'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی به اسکنر ورود ندارید.']);
        }
        $body = tikama_json_body();
        $raw = trim((string)($body['code'] ?? $body['qr_token'] ?? $body['ticket_number'] ?? ''));
        $expectedEventId = (int)($body['expectedEventId'] ?? $body['eventId'] ?? $body['event_id'] ?? 0);
        $expectedSessionId = (int)($body['expectedSessionId'] ?? $body['sessionId'] ?? $body['session_id'] ?? 0);
        if ($raw === '') {
            tikama_json_response(400, ['error' => 'کد QR یا شماره بلیت ۸ رقمی را وارد کنید.']);
        }
        // Strictly reject reservation_code / order_number formats (e.g. TKM-...)
        if (str_starts_with(strtoupper($raw), 'TKM-') || str_starts_with(strtoupper($raw), 'ORD-')) {
            tikama_json_response(400, [
                'valid' => false,
                'outcome' => 'invalid',
                'reason' => 'کد رزرو یا شماره سفارش قابل اسکن نیست؛ فقط QR رسمی یا شماره بلیت ۸ رقمی معتبر است.',
                'error' => 'کد رزرو یا شماره سفارش قابل اسکن نیست؛ فقط QR رسمی یا شماره بلیت ۸ رقمی معتبر است.',
            ]);
        }

        $ticket = null;
        $qrIntegrity = true;
        $upperRaw = strtoupper($raw);
        if (str_starts_with($upperRaw, 'TKM8:') || str_starts_with($upperRaw, 'TKM8.') || str_starts_with($upperRaw, 'TKM:')) {
            $isDotToken = str_starts_with($upperRaw, 'TKM8.');
            if ($isDotToken) {
                $parts = explode('.', $upperRaw);
                $numCandidate = (count($parts) === 4 && preg_match('/^\d{8}$/', $parts[1])) ? $parts[1] : '';
                if ($numCandidate === '') {
                    tikama_json_response(400, ['ok' => false, 'valid' => false, 'outcome' => 'invalid', 'reason' => 'فرمت کد QR نامعتبر است.', 'message' => 'فرمت کد QR نامعتبر است.']);
                }
                $st = $pdo->prepare(
                    'SELECT t.id, t.ticket_code, t.ticket_number, t.qr_token, t.event_id, t.session_id, t.seat_label, t.section_name, t.row_label, t.seat_number, t.sale_type, t.buyer_name, t.status, t.used_at, t.is_guest, t.order_id,
                            e.title AS event_title, e.venue_name, e.city, s.title AS session_title, s.session_date, s.jalali_date, s.start_time, s.status AS session_status,
                            o.order_number AS order_number, o.status AS order_status
                     FROM tickets t
                     JOIN events e ON e.id = t.event_id
                     JOIN event_sessions s ON s.id = t.session_id
                     LEFT JOIN orders o ON o.id = t.order_id
                     WHERE t.deleted_at IS NULL AND (UPPER(t.qr_token) = ? OR t.ticket_number = ?) LIMIT 1'
                );
                $st->execute([$upperRaw, $numCandidate]);
                $ticket = $st->fetch(PDO::FETCH_ASSOC);
                if ($ticket && strtoupper((string)($ticket['qr_token'] ?? '')) !== $upperRaw) {
                    $qrIntegrity = false;
                }
            } else {
                $baseQr = preg_replace('/-\d+$/', '', $raw) ?? $raw;
                $verified = tikama_verify_qr_token($baseQr, $secret);
                if (!$verified) {
                    tikama_json_response(400, ['ok' => false, 'valid' => false, 'outcome' => 'invalid', 'reason' => 'امضای دیجیتال کد QR نامعتبر است.', 'message' => 'امضای دیجیتال کد QR نامعتبر است.']);
                }
                $st = $pdo->prepare(
                    'SELECT t.id, t.ticket_code, t.ticket_number, t.qr_token, t.event_id, t.session_id, t.seat_label, t.section_name, t.row_label, t.seat_number, t.sale_type, t.buyer_name, t.status, t.used_at, t.is_guest, t.order_id,
                            e.title AS event_title, e.venue_name, e.city, s.title AS session_title, s.session_date, s.jalali_date, s.start_time, s.status AS session_status,
                            o.order_number AS order_number, o.status AS order_status
                     FROM tickets t
                     JOIN events e ON e.id = t.event_id
                     JOIN event_sessions s ON s.id = t.session_id
                     LEFT JOIN orders o ON o.id = t.order_id
                     WHERE t.deleted_at IS NULL AND (t.qr_token = ? OR t.ticket_number = ?) LIMIT 1'
                );
                $st->execute([$raw, $verified['ticketNumber'] ?? $verified['ticketCode'] ?? '']);
                $ticket = $st->fetch(PDO::FETCH_ASSOC);
            }
        } elseif (preg_match('/^\d{8}$/', tikama_digits_ascii($raw))) {
            $num = tikama_digits_ascii($raw);
            $st = $pdo->prepare(
                'SELECT t.id, t.ticket_code, t.ticket_number, t.qr_token, t.event_id, t.session_id, t.seat_label, t.section_name, t.row_label, t.seat_number, t.sale_type, t.buyer_name, t.status, t.used_at, t.is_guest, t.order_id,
                        e.title AS event_title, e.venue_name, e.city, s.title AS session_title, s.session_date, s.jalali_date, s.start_time, s.status AS session_status,
                        o.order_number AS order_number, o.status AS order_status
                 FROM tickets t
                 JOIN events e ON e.id = t.event_id
                 JOIN event_sessions s ON s.id = t.session_id
                 LEFT JOIN orders o ON o.id = t.order_id
                 WHERE t.deleted_at IS NULL AND t.ticket_number = ? ORDER BY t.id ASC LIMIT 1'
            );
            $st->execute([$num]);
            $ticket = $st->fetch(PDO::FETCH_ASSOC);
        }

        if (!$ticket) {
            tikama_json_response(404, [
                'ok' => false,
                'valid' => false,
                'status' => 'not_found',
                'outcome' => 'invalid',
                'reason' => 'بلیت معتبر نیست — این شماره بلیت در سیستم تیکاما ثبت نشده است.',
                'message' => 'بلیت با این مشخصات یافت نشد.',
            ]);
        }

        $gStmt = $pdo->prepare(
            'SELECT id, ticket_code, seat_label, section_name, row_label, seat_number, sale_type, status, used_at
             FROM tickets WHERE ticket_number = ? AND deleted_at IS NULL ORDER BY id ASC'
        );
        $gStmt->execute([(string)$ticket['ticket_number']]);
        $group = $gStmt->fetchAll(PDO::FETCH_ASSOC);
        if (empty($group)) {
            $group = [$ticket];
        }

        $eventMatch = ($expectedEventId <= 0 || (int)$ticket['event_id'] === $expectedEventId);
        $sessionMatch = ($expectedSessionId <= 0 || (int)$ticket['session_id'] === $expectedSessionId);
        $sessionActive = ((string)($ticket['session_status'] ?? '') !== 'cancelled');
        $paymentValid = ((int)($ticket['is_guest'] ?? 0) === 1)
            || empty($ticket['order_id'])
            || in_array((string)($ticket['order_status'] ?? ''), ['paid', 'completed'], true);
        $anyUsed = false;
        $allValid = true;
        $notDeleted = true;
        $usedAt = null;
        foreach ($group as $g) {
            if (($g['status'] ?? '') === 'used') {
                $anyUsed = true;
                if (!$usedAt && !empty($g['used_at'])) {
                    $usedAt = $g['used_at'];
                }
            }
            if (($g['status'] ?? '') !== 'valid') {
                $allValid = false;
            }
            if (in_array((string)($g['status'] ?? ''), ['cancelled', 'refunded'], true)) {
                $notDeleted = false;
            }
        }

        $outcome = 'valid';
        $reason = count($group) > 1
            ? 'بلیت معتبر است (' . count($group) . ' صندلی در این سفارش آماده ثبت ورود است).'
            : 'بلیت معتبر و آماده ثبت ورود است.';

        if (!$qrIntegrity) {
            $outcome = 'invalid';
            $reason = 'بلیت معتبر نیست — امضای امنیتی کد QR نامعتبر است.';
        } elseif (!$notDeleted) {
            $outcome = 'invalid';
            $reason = 'بلیت معتبر نیست — این بلیت لغو یا مسترد شده است.';
        } elseif (!$sessionActive) {
            $outcome = 'invalid';
            $reason = 'بلیت معتبر نیست — این سانس لغو شده است.';
        } elseif (!$paymentValid) {
            $outcome = 'invalid';
            $reason = 'بلیت معتبر نیست — پرداخت این سفارش نهایی نشده است.';
        } elseif (!$eventMatch) {
            $outcome = 'wrong_session';
            $reason = 'بلیت متعلق به رویداد دیگری است («' . (string)($ticket['event_title'] ?? '') . '»).';
        } elseif (!$sessionMatch) {
            $outcome = 'wrong_session';
            $reason = 'بلیت متعلق به سانس دیگری است.';
        } elseif ($anyUsed) {
            $outcome = 'already_used';
            $reason = 'این بلیت قبلاً استفاده شده است' . ($usedAt ? " (زمان ثبت ورود: {$usedAt})" : '') . '.';
        } elseif (!$allValid) {
            $outcome = 'invalid';
            $reason = 'بلیت معتبر نیست (وضعیت: ' . (string)($ticket['status'] ?? '') . ').';
        }

        $dateParts = tikama_format_jalali_session_date((string)($ticket['session_date'] ?? ''), (string)($ticket['jalali_date'] ?? ''));
        $ticketPayload = array_merge($ticket, [
            'ticket_code' => (string)($ticket['ticket_number'] ?: $ticket['ticket_code']),
            'order_number' => (string)($ticket['order_number'] ?? ''),
            'weekday_fa' => $dateParts['weekdayFa'] ?? '',
            'formatted_date_fa' => $dateParts['fullDateFa'] ?? (string)($ticket['jalali_date'] ?? ''),
            'total_tickets_count' => count($group),
            'seats' => $group,
            'status' => $anyUsed ? 'used' : ($notDeleted ? ($allValid ? 'valid' : (string)$ticket['status']) : 'cancelled'),
            'used_at' => $usedAt,
        ]);

        tikama_json_response(200, [
            'ok' => true,
            'valid' => ($outcome === 'valid'),
            'status' => $outcome,
            'outcome' => $outcome,
            'reason' => $reason,
            'checks' => [
                'exists' => true,
                'notDeleted' => $notDeleted,
                'qrIntegrity' => $qrIntegrity,
                'eventMatch' => $eventMatch,
                'sessionMatch' => $sessionMatch,
                'sessionActive' => $sessionActive,
                'paymentValid' => $paymentValid,
                'notUsed' => (!$anyUsed && $allValid),
            ],
            'ticket' => $ticketPayload,
            'groupTickets' => $group,
        ]);
    }

    if ($method === 'POST' && $path === '/api/scanner/confirm-entry') {
        $u = tikama_require_auth($authUser);
        if (!in_array($u['role'], ['super_admin', 'scanner', 'sales_rep'], true)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $body = tikama_json_body();
        $ticketId = (int)($body['ticket_id'] ?? $body['ticketId'] ?? 0);
        $ticketNumber = tikama_digits_ascii(trim((string)($body['ticket_number'] ?? $body['ticketNumber'] ?? '')));
        $methodIn = in_array(($body['method'] ?? 'qr'), ['qr', 'manual'], true) ? (string)$body['method'] : 'qr';

        $pdo->beginTransaction();
        try {
            if ($ticketId > 0) {
                $stmt = $pdo->prepare('SELECT * FROM tickets WHERE id = ? AND deleted_at IS NULL FOR UPDATE');
                $stmt->execute([$ticketId]);
            } elseif (preg_match('/^\d{8}$/', $ticketNumber)) {
                $stmt = $pdo->prepare('SELECT * FROM tickets WHERE ticket_number = ? AND deleted_at IS NULL FOR UPDATE');
                $stmt->execute([$ticketNumber]);
            } else {
                $pdo->rollBack();
                tikama_json_response(400, ['error' => 'شناسه یا شماره بلیت ۸ رقمی معتبر الزامی است.']);
            }
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($rows)) {
                $pdo->rollBack();
                tikama_json_response(404, ['error' => 'بلیت یافت نشد.']);
            }
            $toCheckIn = array_values(array_filter($rows, static fn (array $r) => $r['status'] === 'valid'));
            if (empty($toCheckIn)) {
                $pdo->rollBack();
                tikama_json_response(409, ['error' => 'این بلیت قبلاً مصرف شده یا لغو گردیده است.', 'status' => 'already_used']);
            }
            $upd = $pdo->prepare('UPDATE tickets SET status = \'used\', used_at = NOW(), scanned_by_user_id = ? WHERE id = ?');
            foreach ($toCheckIn as $tr) {
                $upd->execute([(int)$u['id'], (int)$tr['id']]);
            }
            $first = $toCheckIn[0];
            $pdo->prepare('INSERT INTO ticket_checkins (ticket_number, order_id, session_id, tickets_count, operator_user_id, operator_name, method) VALUES (?, ?, ?, ?, ?, ?, ?)')
                ->execute([(string)$first['ticket_number'], $first['order_id'], (int)$first['session_id'], count($toCheckIn), (int)$u['id'], (string)$u['full_name'], $methodIn]);
            $pdo->commit();
            $first['status'] = 'used';
            tikama_json_response(200, ['ok' => true, 'checkedInCount' => count($toCheckIn), 'ticket' => $first]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    // 5. Support Tickets
    $loadSupportDetail = static function (int $ticketId) use ($pdo): ?array {
        $tStmt = $pdo->prepare(
            'SELECT st.*,
                    u.full_name AS user_full_name, u.username AS user_username, u.mobile AS user_mobile, u.role AS user_role,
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
        $mStmt = $pdo->prepare('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC, id ASC');
        $mStmt->execute([$ticketId]);
        $rawMessages = $mStmt->fetchAll(PDO::FETCH_ASSOC);

        $aStmt = $pdo->prepare(
            'SELECT id, ticket_id, message_id, original_name AS original_filename, mime_type, size_bytes, uploaded_by_user_id, created_at
             FROM support_attachments WHERE ticket_id = ? ORDER BY id ASC'
        );
        $aStmt->execute([$ticketId]);
        $attByMsg = [];
        foreach ($aStmt->fetchAll(PDO::FETCH_ASSOC) as $att) {
            $mid = (int)($att['message_id'] ?? 0);
            $attByMsg[$mid][] = $att;
        }
        $messages = array_map(static function (array $m) use ($attByMsg): array {
            $m['attachments'] = $attByMsg[(int)$m['id']] ?? [];
            return $m;
        }, $rawMessages);

        $hStmt = $pdo->prepare(
            'SELECT id, ticket_id, from_status AS old_status, to_status AS new_status, changed_by_user_id, changed_by_name, note, created_at
             FROM support_status_history WHERE ticket_id = ? ORDER BY created_at DESC, id DESC'
        );
        $hStmt->execute([$ticketId]);
        $statusHistory = $hStmt->fetchAll(PDO::FETCH_ASSOC);

        return ['ticket' => $ticket, 'messages' => $messages, 'statusHistory' => $statusHistory];
    };

    if ($method === 'GET' && $path === '/api/support/unread-count') {
        $u = tikama_require_auth($authUser);
        $cnt = $u['role'] === 'super_admin'
            ? (int)$pdo->query("SELECT COUNT(*) FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'")->fetchColumn()
            : (int)$pdo->query('SELECT COUNT(*) FROM support_tickets WHERE user_id = ' . (int)$u['id'] . ' AND unread_by_user = 1')->fetchColumn();
        tikama_json_response(200, ['unreadCount' => $cnt]);
    }

    if ($method === 'GET' && $path === '/api/support/tickets') {
        $u = tikama_require_auth($authUser);
        $statusFilter = trim((string)($_GET['status'] ?? ''));
        $allowedStatuses = ['new', 'in_progress', 'waiting_user', 'answered', 'closed'];
        $sql = 'SELECT st.*,
                       (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) AS messages_count,
                       (SELECT COUNT(*) FROM support_attachments sa WHERE sa.ticket_id = st.id) AS attachments_count
                FROM support_tickets st WHERE st.user_id = ?';
        $params = [(int)$u['id']];
        if ($statusFilter !== '' && in_array($statusFilter, $allowedStatuses, true)) {
            $sql .= ' AND st.status = ?';
            $params[] = $statusFilter;
        }
        $sql .= ' ORDER BY COALESCE(st.last_message_at, st.created_at) DESC, st.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $tickets = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $unread = (int)$pdo->query('SELECT COUNT(*) FROM support_tickets WHERE user_id = ' . (int)$u['id'] . ' AND unread_by_user = 1')->fetchColumn();
        tikama_json_response(200, ['tickets' => $tickets, 'unreadCount' => $unread]);
    }

    if ($method === 'POST' && ($path === '/api/support/tickets' || $path === '/api/customer/support')) {
        $u = tikama_require_auth($authUser);
        $body = tikama_json_body();
        $subject = trim((string)($body['subject'] ?? $_POST['subject'] ?? ''));
        $message = trim((string)($body['message'] ?? $_POST['message'] ?? ''));
        $category = trim((string)($body['category'] ?? $_POST['category'] ?? 'general')) ?: 'general';
        $topic = trim((string)($body['topic'] ?? $_POST['topic'] ?? ''));
        if (mb_strlen($subject, 'UTF-8') < 3 || mb_strlen($message, 'UTF-8') < 3) {
            tikama_json_response(400, ['error' => 'عنوان تیکت و متن پیام پشتیبانی الزامی است.']);
        }
        $code = 'SUP-' . strtoupper(bin2hex(random_bytes(3)));
        $senderRole = $u['role'] === 'sales_rep' ? 'sales_rep' : 'customer';
        $senderName = $u['role'] === 'sales_rep' ? ((string)$u['username'] ?: (string)$u['full_name']) : ((string)$u['full_name'] ?: (string)$u['mobile']);
        $pdo->prepare('INSERT INTO support_tickets (ticket_code, user_id, sender_role, rep_id, category, topic, subject, message, status, unread_by_admin, unread_by_user, last_message_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'new\', 1, 0, NOW())')
            ->execute([$code, (int)$u['id'], $senderRole, $u['rep_id'], $category, $topic, $subject, $message]);
        $tid = (int)$pdo->lastInsertId();
        $pdo->prepare('INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body) VALUES (?, ?, ?, ?, ?)')
            ->execute([$tid, (int)$u['id'], $senderRole, $senderName, $message]);
        $mid = (int)$pdo->lastInsertId();
        tikama_handle_support_file_upload($pdo, $tid, $mid, (int)$u['id']);
        $pdo->prepare("INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note) VALUES (?, '', 'new', ?, ?, 'ایجاد تیکت توسط کاربر')")
            ->execute([$tid, (int)$u['id'], $senderName]);
        $detail = $loadSupportDetail($tid) ?? [];
        tikama_json_response(201, array_merge(['ok' => true, 'id' => $tid, 'ticket_code' => $code], $detail));
    }

    if ($method === 'GET' && preg_match('#^/api/support/tickets/(\d+)$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $tid = (int)$m[1];
        $stmt = $pdo->prepare('SELECT id, user_id FROM support_tickets WHERE id = ? LIMIT 1');
        $stmt->execute([$tid]);
        $base = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$base) {
            tikama_json_response(404, ['error' => 'تیکت یافت نشد.']);
        }
        if ($u['role'] !== 'super_admin' && (int)$base['user_id'] !== (int)$u['id']) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز به این تیکت.']);
        }
        if ($u['role'] === 'super_admin') {
            $pdo->prepare('UPDATE support_tickets SET unread_by_admin = 0 WHERE id = ?')->execute([$tid]);
        } else {
            $pdo->prepare('UPDATE support_tickets SET unread_by_user = 0 WHERE id = ?')->execute([$tid]);
        }
        $detail = $loadSupportDetail($tid);
        tikama_json_response(200, $detail ?? ['ticket' => null, 'messages' => [], 'statusHistory' => []]);
    }

    if ($method === 'POST' && preg_match('#^/api/support/tickets/(\d+)/messages$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $tid = (int)$m[1];
        $stmt = $pdo->prepare('SELECT st.*, u.mobile AS owner_mobile FROM support_tickets st LEFT JOIN users u ON u.id = st.user_id WHERE st.id = ? LIMIT 1');
        $stmt->execute([$tid]);
        $t = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$t) {
            tikama_json_response(404, ['error' => 'تیکت یافت نشد.']);
        }
        $isAdmin = $u['role'] === 'super_admin';
        if (!$isAdmin && (int)$t['user_id'] !== (int)$u['id']) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        if (!$isAdmin && $t['status'] === 'closed') {
            tikama_json_response(400, ['error' => 'این تیکت بسته شده است و امکان ارسال پاسخ جدید وجود ندارد.']);
        }
        $body = tikama_json_body();
        $msgText = trim((string)($body['body'] ?? $body['message'] ?? $_POST['body'] ?? $_POST['message'] ?? ''));
        $hasFile = (!empty($_FILES['attachment']) && ($_FILES['attachment']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK)
            || (!empty($_FILES['file']) && ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK);
        if ($msgText === '' && !$hasFile) {
            tikama_json_response(400, ['error' => 'لطفاً متن پاسخ یا فایل پیوست را وارد کنید.']);
        }
        $allowedStatuses = ['new', 'in_progress', 'waiting_user', 'answered', 'closed'];
        $reqStatus = trim((string)($body['status'] ?? $_POST['status'] ?? ''));
        $nextStatus = $isAdmin
            ? (in_array($reqStatus, $allowedStatuses, true) ? $reqStatus : 'answered')
            : ($t['status'] === 'new' ? 'new' : 'in_progress');
        $senderRole = $isAdmin ? 'super_admin' : ($u['role'] === 'sales_rep' ? 'sales_rep' : 'customer');
        $senderName = $isAdmin ? ((string)$u['full_name'] ?: 'پشتیبانی تیکاما') : ($u['role'] === 'sales_rep' ? ((string)$u['username'] ?: (string)$u['full_name']) : ((string)$u['full_name'] ?: (string)$u['mobile']));

        $pdo->prepare('INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body) VALUES (?, ?, ?, ?, ?)')
            ->execute([$tid, (int)$u['id'], $senderRole, $senderName, $msgText !== '' ? $msgText : '(فایل پیوست ارسال شد)']);
        $mid = (int)$pdo->lastInsertId();
        tikama_handle_support_file_upload($pdo, $tid, $mid, (int)$u['id']);

        if ($isAdmin) {
            $pdo->prepare("UPDATE support_tickets SET status = ?, admin_reply = ?, unread_by_user = 1, unread_by_admin = 0, closed_at = CASE WHEN ? = 'closed' THEN NOW() ELSE NULL END, last_message_at = NOW() WHERE id = ?")
                ->execute([$nextStatus, $msgText !== '' ? $msgText : (string)($t['admin_reply'] ?? ''), $nextStatus, $tid]);
        } else {
            $pdo->prepare('UPDATE support_tickets SET status = ?, unread_by_admin = 1, unread_by_user = 0, last_message_at = NOW() WHERE id = ?')
                ->execute([$nextStatus, $tid]);
        }
        if ($t['status'] !== $nextStatus) {
            $pdo->prepare('INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$tid, (string)$t['status'], $nextStatus, (int)$u['id'], $senderName, $isAdmin ? 'پاسخ مدیر پشتیبانی' : 'پاسخ کاربر']);
        }
        if ($isAdmin && !empty($t['owner_mobile'])) {
            tikama_send_sms_event($pdo, $env, 'support_reply', (string)$t['owner_mobile'], [
                'ticket_code' => (string)($t['ticket_code'] ?? "#{$tid}"),
                'subject' => (string)($t['subject'] ?? ''),
            ]);
        }
        $detail = $loadSupportDetail($tid) ?? [];
        tikama_json_response(201, array_merge(['ok' => true, 'messageId' => $mid], $detail));
    }

    if ($method === 'GET' && preg_match('#^/api/support/attachments/(\d+)$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $aid = (int)$m[1];
        $stmt = $pdo->prepare(
            'SELECT sa.*, st.user_id AS owner_user_id
             FROM support_attachments sa JOIN support_tickets st ON st.id = sa.ticket_id
             WHERE sa.id = ? LIMIT 1'
        );
        $stmt->execute([$aid]);
        $att = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$att) {
            tikama_json_response(404, ['error' => 'فایل پیوست یافت نشد.']);
        }
        if ($u['role'] !== 'super_admin' && (int)$att['owner_user_id'] !== (int)$u['id']) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $baseDir = realpath(tikama_storage_dir() . '/private_support_uploads');
        $fullPath = $baseDir ? realpath($baseDir . '/' . basename((string)$att['stored_filename'])) : false;
        if (!$baseDir || !$fullPath || !str_starts_with($fullPath, $baseDir . DIRECTORY_SEPARATOR) || !is_file($fullPath)) {
            tikama_json_response(404, ['error' => 'فایل روی سرور موجود نیست.']);
        }
        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        $safeDisplayName = preg_replace('/[\r\n"\\\\]/', '_', (string)($att['original_name'] ?: 'attachment')) ?? 'attachment';
        header('X-Content-Type-Options: nosniff');
        header('Content-Type: ' . ((string)$att['mime_type'] ?: 'application/octet-stream'));
        header("Content-Disposition: attachment; filename=\"{$safeDisplayName}\"; filename*=UTF-8''" . rawurlencode($safeDisplayName));
        header('Content-Length: ' . filesize($fullPath));
        readfile($fullPath);
        exit;
    }

    return false;
}
