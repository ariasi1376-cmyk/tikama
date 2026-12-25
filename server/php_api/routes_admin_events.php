<?php
/**
 * TIKAMA | تیکاما — Admin Dashboard, Brand, Media, Categories, Hall Maps, Events & Sessions Routes
 */
declare(strict_types=1);

function tikama_handle_file_upload_to_uploads(string $fieldName = 'file'): array
{
    if (empty($_FILES[$fieldName]) || ($_FILES[$fieldName]['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        tikama_json_response(400, ['error' => 'فایلی انتخاب نشده یا آپلود با خطا مواجه شد.']);
    }
    $f = $_FILES[$fieldName];
    $size = (int)($f['size'] ?? 0);
    if ($size <= 0 || $size > 8 * 1024 * 1024) {
        tikama_json_response(400, ['error' => 'حجم فایل باید بین ۱ بایت تا ۸ مگابایت باشد.']);
    }
    $tmp = (string)$f['tmp_name'];
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = $finfo ? (string)finfo_file($finfo, $tmp) : '';
    if ($finfo) {
        finfo_close($finfo);
    }
    $extMap = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/svg+xml' => 'svg',
        'image/x-icon' => 'ico',
        'image/vnd.microsoft.icon' => 'ico',
    ];
    if (!isset($extMap[$mime])) {
        tikama_json_response(400, ['error' => 'فرمت فایل مجاز نیست.']);
    }
    $dir = tikama_uploads_dir();
    $filename = 'tikama-' . date('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.' . $extMap[$mime];
    $dest = $dir . '/' . $filename;
    if (!move_uploaded_file($tmp, $dest)) {
        tikama_json_response(500, ['error' => 'خطا در ذخیره فایل آپلودشده.']);
    }
    @chmod($dest, 0644);
    return [
        'filename' => $filename,
        'original_name' => substr(basename((string)($f['name'] ?? $filename)), 0, 200),
        'url' => '/uploads/' . $filename,
        'mime_type' => $mime,
        'size_bytes' => $size,
    ];
}

function tikama_handle_admin_events_routes(
    PDO $pdo,
    array $env,
    string $method,
    string $path,
    ?array $authUser
): bool {
    // 1. Dashboard & Dashboard V2
    if ($method === 'GET' && ($path === '/api/admin/dashboard' || $path === '/api/admin/dashboard-v2')) {
        $u = tikama_require_super_admin($authUser);
        tikama_sync_archive_states($pdo);

        $period = (string)($_GET['period'] ?? 'daily');
        $totalSales = (int)$pdo->query('SELECT COALESCE(SUM(total_toman), 0) FROM orders WHERE status IN (\'paid\', \'completed\')')->fetchColumn();
        $todaySales = (int)$pdo->query('SELECT COALESCE(SUM(total_toman), 0) FROM orders WHERE status IN (\'paid\', \'completed\') AND DATE(COALESCE(paid_at, created_at)) = CURDATE()')->fetchColumn();
        $monthSales = (int)$pdo->query('SELECT COALESCE(SUM(total_toman), 0) FROM orders WHERE status IN (\'paid\', \'completed\') AND DATE_FORMAT(COALESCE(paid_at, created_at), \'%Y-%m\') = DATE_FORMAT(CURDATE(), \'%Y-%m\')')->fetchColumn();
        $siteFee = (int)$pdo->query('SELECT COALESCE(SUM(site_fee_toman), 0) FROM orders WHERE status IN (\'paid\', \'completed\')')->fetchColumn();
        $totalOrders = (int)$pdo->query('SELECT COUNT(*) FROM orders')->fetchColumn();
        $pendingOrders = (int)$pdo->query('SELECT COUNT(*) FROM orders WHERE status = \'pending_payment\'')->fetchColumn();
        $cancelledOrders = (int)$pdo->query('SELECT COUNT(*) FROM orders WHERE status IN (\'cancelled\', \'refunded\', \'failed\')')->fetchColumn();
        $ticketsSold = (int)$pdo->query('SELECT COUNT(*) FROM tickets WHERE deleted_at IS NULL AND status IN (\'valid\', \'used\') AND is_guest = 0')->fetchColumn();
        $guestTickets = (int)$pdo->query('SELECT COUNT(*) FROM tickets WHERE deleted_at IS NULL AND status IN (\'valid\', \'used\') AND is_guest = 1')->fetchColumn();
        $activeEvents = (int)$pdo->query('SELECT COUNT(*) FROM events WHERE sale_status = \'on_sale\' AND is_archived = 0')->fetchColumn();
        $activeSessions = (int)$pdo->query('SELECT COUNT(*) FROM event_sessions WHERE status IN (\'on_sale\', \'scheduled\')')->fetchColumn();
        $usersCnt = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        $repsCnt = (int)$pdo->query('SELECT COUNT(*) FROM sales_representatives WHERE is_active = 1 AND deleted_at IS NULL')->fetchColumn();
        $remCap = (int)$pdo->query('SELECT COALESCE(SUM(GREATEST(0, capacity - sold_count)), 0) FROM event_sessions WHERE status != \'cancelled\'')->fetchColumn();

        $dateExpr = match ($period) {
            'monthly' => "DATE_FORMAT(COALESCE(paid_at, created_at), '%Y-%m')",
            'yearly' => "DATE_FORMAT(COALESCE(paid_at, created_at), '%Y')",
            'weekly' => "DATE_FORMAT(COALESCE(paid_at, created_at), '%x-W%v')",
            default => "DATE(COALESCE(paid_at, created_at))",
        };
        $chartRows = $pdo->query(
            "SELECT {$dateExpr} AS label, COALESCE(SUM(total_toman), 0) AS amount, COUNT(*) AS orders_count
             FROM orders WHERE status IN ('paid', 'completed')
             GROUP BY {$dateExpr} ORDER BY label DESC LIMIT 14"
        )->fetchAll(PDO::FETCH_ASSOC);
        $chartRows = array_reverse($chartRows);

        $channels = $pdo->query(
            'SELECT channel, COUNT(*) AS orders_count, COALESCE(SUM(total_toman), 0) AS total_toman
             FROM orders WHERE status IN (\'paid\', \'completed\') GROUP BY channel'
        )->fetchAll(PDO::FETCH_ASSOC);

        $topEvents = $pdo->query(
            'SELECT e.id, e.title, COUNT(o.id) AS orders_count, COALESCE(SUM(o.total_toman), 0) AS revenue
             FROM orders o JOIN events e ON e.id = o.event_id
             WHERE o.status IN (\'paid\', \'completed\')
             GROUP BY e.id ORDER BY revenue DESC LIMIT 5'
        )->fetchAll(PDO::FETCH_ASSOC);

        tikama_json_response(200, [
            'kpis' => [
                'total_sales' => $totalSales,
                'today_sales' => $todaySales,
                'month_sales' => $monthSales,
                'gross_revenue' => $totalSales,
                'total_site_fee' => $siteFee,
                'total_orders' => $totalOrders,
                'tickets_sold' => $ticketsSold,
                'guest_tickets' => $guestTickets,
                'active_events' => $activeEvents,
                'active_sessions' => $activeSessions,
                'users' => $usersCnt,
                'reps' => $repsCnt,
                'pending_orders' => $pendingOrders,
                'cancelled_orders' => $cancelledOrders,
                'remaining_capacity' => $remCap,
            ],
            'chart' => $chartRows,
            'channels' => $channels,
            'topEvents' => $topEvents,
        ]);
    }

    // 2. Brand & Media Library
    if ($method === 'PUT' && $path === '/api/admin/brand') {
        $u = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $allowedCols = [
            'brand_name', 'slogan', 'domain', 'contact_phone', 'contact_email', 'contact_address',
            'primary_color', 'secondary_color', 'accent_color', 'bg_dark', 'surface_dark', 'text_dark',
            'button_color', 'font_family', 'custom_font_url', 'default_theme', 'logo_main', 'logo_header',
            'logo_dark', 'logo_light', 'logo_admin', 'logo_rep', 'logo_ticket', 'logo_pdf', 'logo_footer',
            'favicon', 'browser_icon', 'pwa_icon', 'android_icon', 'ios_icon', 'shortcut_icon', 'header_logo_height',
        ];
        $sets = ['asset_version = asset_version + 1'];
        $vals = [];
        foreach ($allowedCols as $col) {
            if (array_key_exists($col, $b)) {
                $sets[] = "`{$col}` = ?";
                $vals[] = $col === 'header_logo_height' ? (int)$b[$col] : (string)$b[$col];
            }
        }
        $pdo->prepare('UPDATE brand_settings SET ' . implode(', ', $sets) . ' WHERE id = 1')->execute($vals);
        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'brand_updated', 'brand', 1);
        tikama_json_response(200, ['ok' => true, 'brand' => tikama_get_brand($pdo)]);
    }

    if ($method === 'POST' && $path === '/api/admin/brand/upload') {
        $u = tikama_require_super_admin($authUser);
        if (!empty($_FILES['file']) && (int)($_FILES['file']['size'] ?? 0) > 4 * 1024 * 1024) {
            tikama_json_response(400, ['error' => 'حجم فایل لوگو نباید بیشتر از ۴ مگابایت باشد.']);
        }
        $up = tikama_handle_file_upload_to_uploads('file');
        if (($up['mime_type'] ?? '') === 'image/svg+xml') {
            $svgPath = tikama_uploads_dir() . '/' . basename((string)$up['filename']);
            $svgContent = is_file($svgPath) ? (string)file_get_contents($svgPath) : '';
            if (
                !preg_match('/<svg[\s>]/i', $svgContent) ||
                !preg_match('/<\/svg\s*>/i', $svgContent) ||
                preg_match('/<\s*(script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i', $svgContent)
            ) {
                @unlink($svgPath);
                tikama_json_response(400, ['error' => 'فایل SVG حاوی کد یا تگ غیرایمن است و مجاز نیست.']);
            }
        }
        $field = trim((string)($_POST['slot'] ?? $_POST['field'] ?? 'logo_header'));
        $allowedFields = [
            'logo_main', 'logo_header', 'logo_dark', 'logo_light', 'logo_admin', 'logo_rep',
            'logo_ticket', 'logo_pdf', 'logo_footer', 'favicon', 'browser_icon', 'pwa_icon',
            'android_icon', 'ios_icon', 'shortcut_icon',
        ];
        if (!in_array($field, $allowedFields, true)) {
            $field = 'logo_header';
        }
        $pdo->prepare("UPDATE brand_settings SET `{$field}` = ?, asset_version = asset_version + 1 WHERE id = 1")->execute([$up['url']]);
        $pdo->prepare('INSERT INTO media_library (title, filename, original_name, url, mime_type, size_bytes, uploaded_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$field, $up['filename'], $up['original_name'], $up['url'], $up['mime_type'], $up['size_bytes'], (int)$u['id']]);
        tikama_json_response(200, ['ok' => true, 'url' => $up['url'], 'brand' => tikama_get_brand($pdo)]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/brand/assets/([a-z_]+)$#', $path, $m)) {
        $u = tikama_require_super_admin($authUser);
        $field = (string)$m[1];
        $allowedFields = [
            'logo_main', 'logo_header', 'logo_dark', 'logo_light', 'logo_admin', 'logo_rep',
            'logo_ticket', 'logo_pdf', 'logo_footer', 'favicon', 'browser_icon', 'pwa_icon',
            'android_icon', 'ios_icon', 'shortcut_icon',
        ];
        if (!in_array($field, $allowedFields, true)) {
            tikama_json_response(400, ['error' => 'جایگاه فایل برندینگ نامعتبر است.']);
        }
        $pdo->prepare("UPDATE brand_settings SET `{$field}` = '', asset_version = asset_version + 1 WHERE id = 1")->execute();
        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'brand_asset_deleted', 'brand_settings', $field);
        tikama_json_response(200, ['ok' => true, 'brand' => tikama_get_brand($pdo)]);
    }

    if ($method === 'DELETE' && $path === '/api/admin/brand/logo') {
        $u = tikama_require_super_admin($authUser);
        $pdo->prepare("UPDATE brand_settings SET `logo_header` = '', asset_version = asset_version + 1 WHERE id = 1")->execute();
        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'brand_logo_deleted', 'brand_settings', 'logo_header');
        tikama_json_response(200, ['ok' => true, 'brand' => tikama_get_brand($pdo)]);
    }

    if ($method === 'GET' && $path === '/api/admin/media') {
        tikama_require_super_admin($authUser);
        $items = $pdo->query('SELECT * FROM media_library ORDER BY id DESC LIMIT 200')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['items' => $items]);
    }

    if ($method === 'POST' && $path === '/api/admin/media/upload') {
        $u = tikama_require_super_admin($authUser);
        $up = tikama_handle_file_upload_to_uploads('file');
        $title = trim((string)($_POST['title'] ?? $up['original_name']));
        $pdo->prepare('INSERT INTO media_library (title, filename, original_name, url, mime_type, size_bytes, uploaded_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$title, $up['filename'], $up['original_name'], $up['url'], $up['mime_type'], $up['size_bytes'], (int)$u['id']]);
        tikama_json_response(201, ['ok' => true, 'id' => (int)$pdo->lastInsertId(), 'url' => $up['url']]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/media/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $row = $pdo->query("SELECT * FROM media_library WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC);
        if ($row && !empty($row['filename'])) {
            $base = realpath(tikama_uploads_dir());
            $target = $base ? realpath($base . '/' . basename((string)$row['filename'])) : false;
            if ($base && $target && str_starts_with($target, $base . DIRECTORY_SEPARATOR)) {
                @unlink($target);
            }
        }
        $pdo->prepare('DELETE FROM media_library WHERE id = ?')->execute([$id]);
        tikama_json_response(200, ['ok' => true]);
    }

    // 3. Categories
    if ($method === 'POST' && $path === '/api/admin/categories') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $name = trim((string)($b['name'] ?? ''));
        if ($name === '') {
            tikama_json_response(400, ['error' => 'نام دسته‌بندی الزامی است.']);
        }
        $rawSlug = trim((string)($b['slug'] ?? ''));
        $baseSlug = $rawSlug !== '' ? strtolower(trim(preg_replace('/[^a-z0-9-]+/i', '-', $rawSlug) ?? '', '-')) : tikama_slugify($name);
        if ($baseSlug === '' || strpos($baseSlug, 'event-') === 0) {
            $baseSlug = 'cat-' . bin2hex(random_bytes(3));
        }
        $slug = $baseSlug;
        $chkSlug = $pdo->prepare('SELECT 1 FROM categories WHERE slug = ? LIMIT 1');
        $suffix = 1;
        while (true) {
            $chkSlug->execute([$slug]);
            if (!$chkSlug->fetch()) {
                break;
            }
            $slug = $baseSlug . '-' . (++$suffix);
        }
        $icon = trim((string)($b['icon'] ?? 'Ticket')) ?: 'Ticket';
        $sort = isset($b['sort_order']) ? (int)$b['sort_order'] : 99;
        $pdo->prepare('INSERT INTO categories (name, slug, icon, sort_order, is_active) VALUES (?, ?, ?, ?, 1)')
            ->execute([$name, $slug, $icon, $sort]);
        $cid = (int)$pdo->lastInsertId();
        $catRow = $pdo->query("SELECT * FROM categories WHERE id = {$cid} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(201, ['ok' => true, 'id' => $cid, 'category' => $catRow]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/categories/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $sets = [];
        $vals = [];
        foreach (['name', 'slug', 'icon'] as $col) {
            if (array_key_exists($col, $b)) {
                $sets[] = "`{$col}` = ?";
                $vals[] = trim((string)$b[$col]);
            }
        }
        if (array_key_exists('sort_order', $b)) {
            $sets[] = 'sort_order = ?';
            $vals[] = (int)$b['sort_order'];
        }
        if (array_key_exists('is_active', $b)) {
            $sets[] = 'is_active = ?';
            $vals[] = !empty($b['is_active']) ? 1 : 0;
        }
        if (!empty($sets)) {
            $vals[] = $id;
            $pdo->prepare('UPDATE categories SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($vals);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    // 4. Hall Maps CRUD
    if ($method === 'GET' && $path === '/api/admin/hall-maps') {
        tikama_require_super_admin($authUser);
        $activeOnly = ($_GET['activeOnly'] ?? '') === '1';
        $sql = $activeOnly ? 'SELECT * FROM hall_maps WHERE is_active = 1 ORDER BY id DESC' : 'SELECT * FROM hall_maps ORDER BY id DESC';
        $maps = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['maps' => $maps]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/hall-maps/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $stmt = $pdo->prepare('SELECT * FROM hall_maps WHERE id = ? LIMIT 1');
        $stmt->execute([(int)$m[1]]);
        $map = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$map) {
            tikama_json_response(404, ['error' => 'نقشه سالن یافت نشد.']);
        }
        tikama_json_response(200, ['map' => $map]);
    }

    if ($method === 'POST' && $path === '/api/admin/hall-maps') {
        $u = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $name = trim((string)($b['name'] ?? 'نقشه سالن'));
        $seatsJson = is_string($b['seats_json'] ?? null) ? $b['seats_json'] : json_encode($b['seats'] ?? [], JSON_UNESCAPED_UNICODE);
        $sectionsJson = is_string($b['sections_json'] ?? null) ? $b['sections_json'] : json_encode($b['sections'] ?? [], JSON_UNESCAPED_UNICODE);
        $rowsJson = is_string($b['rows_json'] ?? null) ? $b['rows_json'] : json_encode($b['rows'] ?? [], JSON_UNESCAPED_UNICODE);
        $aislesJson = is_string($b['aisles_json'] ?? null) ? $b['aisles_json'] : json_encode($b['aisles'] ?? [], JSON_UNESCAPED_UNICODE);
        $disabledJson = is_string($b['disabled_seats_json'] ?? null) ? $b['disabled_seats_json'] : json_encode($b['disabled_seats'] ?? [], JSON_UNESCAPED_UNICODE);
        $totalSeats = (int)($b['total_seats'] ?? count(json_decode((string)$seatsJson, true) ?: []));

        $canvasW = (int)($b['canvas_width'] ?? 880);
        $stageGeo = tikama_normalize_stage_geometry($b, $canvasW);
        $pdo->prepare(
            'INSERT INTO hall_maps (name, venue_name, complex_name, province, city, district, address, postal_code, phone, venue_description, neshan_code, neshan_url, geo_lat, geo_lng, stage_label, stage_position, stage_shape, stage_x, stage_y, stage_width, stage_height, canvas_width, canvas_height, sections_json, rows_json, seats_json, aisles_json, disabled_seats_json, total_seats, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
        )->execute([
            $name,
            (string)($b['venue_name'] ?? $name),
            (string)($b['complex_name'] ?? ''),
            (string)($b['province'] ?? ''),
            (string)($b['city'] ?? 'تهران'),
            (string)($b['district'] ?? ''),
            (string)($b['address'] ?? ''),
            (string)($b['postal_code'] ?? ''),
            (string)($b['phone'] ?? ''),
            (string)($b['venue_description'] ?? ''),
            (string)($b['neshan_code'] ?? ''),
            (string)($b['neshan_url'] ?? ''),
            isset($b['geo_lat']) && $b['geo_lat'] !== '' ? (float)$b['geo_lat'] : null,
            isset($b['geo_lng']) && $b['geo_lng'] !== '' ? (float)$b['geo_lng'] : null,
            (string)($b['stage_label'] ?? 'صحنه اجرا / استیج'),
            (string)($b['stage_position'] ?? 'top'),
            $stageGeo['stage_shape'],
            $stageGeo['stage_x'],
            $stageGeo['stage_y'],
            $stageGeo['stage_width'],
            $stageGeo['stage_height'],
            $canvasW,
            (int)($b['canvas_height'] ?? 540),
            $sectionsJson,
            $rowsJson,
            $seatsJson,
            $aislesJson,
            $disabledJson,
            $totalSeats,
        ]);
        $id = (int)$pdo->lastInsertId();
        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'hall_map_created', 'hall_map', $id, ['name' => $name]);
        tikama_json_response(201, ['ok' => true, 'id' => $id]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/hall-maps/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $strCols = ['name', 'venue_name', 'complex_name', 'province', 'city', 'district', 'address', 'postal_code', 'phone', 'venue_description', 'neshan_code', 'neshan_url', 'stage_label', 'stage_position'];
        $sets = ['version = version + 1'];
        $vals = [];
        foreach ($strCols as $c) {
            if (array_key_exists($c, $b)) {
                $sets[] = "`{$c}` = ?";
                $vals[] = (string)$b[$c];
            }
        }
        foreach (['canvas_width', 'canvas_height', 'total_seats'] as $ic) {
            if (array_key_exists($ic, $b)) {
                $sets[] = "`{$ic}` = ?";
                $vals[] = (int)$b[$ic];
            }
        }
        if (array_key_exists('stage_shape', $b) || array_key_exists('stage_x', $b) || array_key_exists('stage_y', $b) || array_key_exists('stage_width', $b) || array_key_exists('stage_height', $b)) {
            $curMap = $pdo->query("SELECT stage_shape, stage_x, stage_y, stage_width, stage_height, canvas_width FROM hall_maps WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC) ?: [];
            $merged = array_merge($curMap, array_intersect_key($b, array_flip(['stage_shape', 'stage_x', 'stage_y', 'stage_width', 'stage_height', 'canvas_width'])));
            $stageGeo = tikama_normalize_stage_geometry($merged, (int)($merged['canvas_width'] ?? 880));
            foreach (['stage_shape', 'stage_x', 'stage_y', 'stage_width', 'stage_height'] as $sk) {
                $sets[] = "`{$sk}` = ?";
                $vals[] = $stageGeo[$sk];
            }
        }
        foreach (['sections' => 'sections_json', 'rows' => 'rows_json', 'seats' => 'seats_json', 'aisles' => 'aisles_json', 'disabled_seats' => 'disabled_seats_json'] as $ak => $jc) {
            if (array_key_exists($jc, $b)) {
                $sets[] = "`{$jc}` = ?";
                $vals[] = is_string($b[$jc]) ? $b[$jc] : json_encode($b[$jc], JSON_UNESCAPED_UNICODE);
            } elseif (array_key_exists($ak, $b)) {
                $sets[] = "`{$jc}` = ?";
                $vals[] = json_encode($b[$ak], JSON_UNESCAPED_UNICODE);
            }
        }
        $vals[] = $id;
        $pdo->prepare('UPDATE hall_maps SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($vals);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/hall-maps/(\d+)/toggle-active$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $pdo->prepare('UPDATE hall_maps SET is_active = 1 - is_active WHERE id = ?')->execute([$id]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/hall-maps/(\d+)/clone$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $orig = $pdo->query("SELECT * FROM hall_maps WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC);
        if (!$orig) {
            tikama_json_response(404, ['error' => 'نقشه یافت نشد.']);
        }
        $pdo->prepare(
            'INSERT INTO hall_maps (name, venue_name, complex_name, province, city, district, address, postal_code, phone, venue_description, stage_label, stage_position, stage_shape, stage_x, stage_y, stage_width, stage_height, canvas_width, canvas_height, sections_json, rows_json, seats_json, aisles_json, disabled_seats_json, total_seats, parent_map_id, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
        )->execute([
            $orig['name'] . ' (کپی)', $orig['venue_name'], $orig['complex_name'], $orig['province'], $orig['city'],
            $orig['district'], $orig['address'], $orig['postal_code'], $orig['phone'], $orig['venue_description'],
            $orig['stage_label'], $orig['stage_position'],
            $orig['stage_shape'] ?? 'rectangle', $orig['stage_x'] ?? null, $orig['stage_y'] ?? null,
            $orig['stage_width'] ?? null, $orig['stage_height'] ?? null,
            $orig['canvas_width'], $orig['canvas_height'],
            $orig['sections_json'], $orig['rows_json'], $orig['seats_json'], $orig['aisles_json'], $orig['disabled_seats_json'],
            $orig['total_seats'], $id,
        ]);
        tikama_json_response(201, ['ok' => true, 'id' => (int)$pdo->lastInsertId()]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/hall-maps/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $used = (int)$pdo->query("SELECT COUNT(*) FROM events WHERE hall_map_id = {$id}")->fetchColumn();
        if ($used > 0) {
            tikama_json_response(409, ['error' => 'این نقشه به رویدادهای فعال متصل است؛ به جای حذف می‌توانید آن را غیرفعال کنید.']);
        }
        $pdo->prepare('DELETE FROM hall_maps WHERE id = ?')->execute([$id]);
        tikama_json_response(200, ['ok' => true]);
    }

    // 5. Events CRUD + Drafts + Wizard Commit + Archive Override + Pricing + Content + Templates
    if ($method === 'GET' && $path === '/api/admin/events') {
        tikama_require_super_admin($authUser);
        tikama_sync_archive_states($pdo);
        $events = $pdo->query(
            'SELECT e.*, c.name AS category_name,
                    (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id AND s.status != \'cancelled\') AS sessions_count,
                    (SELECT COALESCE(SUM(s.sold_count), 0) FROM event_sessions s WHERE s.event_id = e.id) AS total_sold
             FROM events e JOIN categories c ON c.id = e.category_id ORDER BY e.id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        $cats = $pdo->query('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['events' => $events, 'categories' => $cats]);
    }

    if ($method === 'GET' && $path === '/api/admin/events/check-slug') {
        tikama_require_super_admin($authUser);
        $raw = trim((string)($_GET['slug'] ?? ''));
        $excludeId = !empty($_GET['excludeEventId']) ? (int)$_GET['excludeEventId'] : null;
        if ($raw === '') {
            tikama_json_response(200, ['valid' => true, 'available' => true, 'normalized' => '', 'url_preview' => '/shows/']);
        }
        $normalized = tikama_normalize_custom_slug($raw);
        $err = tikama_validate_custom_slug($normalized);
        if ($err !== null || $normalized === '') {
            tikama_json_response(200, [
                'valid' => false,
                'available' => false,
                'normalized' => $normalized,
                'error' => $err ?: 'آدرس اختصاصی معتبر نیست.',
                'url_preview' => '/shows/' . $normalized,
            ]);
        }
        $taken = tikama_is_event_slug_taken($pdo, $normalized, $excludeId);
        tikama_json_response(200, [
            'valid' => true,
            'available' => !$taken,
            'normalized' => $normalized,
            'error' => $taken ? 'این آدرس قبلاً برای رویداد دیگری استفاده شده است.' : null,
            'url_preview' => '/shows/' . $normalized,
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/events') {
        $u = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        if (empty($b['title']) || empty($b['category_id']) || empty($b['venue_name']) || empty($b['city'])) {
            tikama_json_response(400, ['error' => 'عنوان، دسته‌بندی، سالن و شهر رویداد الزامی هستند.']);
        }
        $rawSlug = trim((string)($b['slug'] ?? ''));
        if ($rawSlug !== '') {
            $slug = tikama_normalize_custom_slug($rawSlug);
            $slugErr = tikama_validate_custom_slug($slug);
            if ($slugErr !== null || $slug === '') {
                tikama_json_response(400, ['error' => $slugErr ?: 'آدرس اختصاصی رویداد معتبر نیست.']);
            }
            if (tikama_is_event_slug_taken($pdo, $slug)) {
                tikama_json_response(409, ['error' => 'این آدرس اختصاصی قبلاً برای رویداد دیگری ثبت شده است.']);
            }
        } else {
            $slug = tikama_resolve_unique_event_slug($pdo, (string)$b['title']);
        }
        $cover = (string)($b['cover_image'] ?? '/assets/aistudio/placeholder.jpg');
        $hallMapId = !empty($b['hall_map_id']) ? (int)$b['hall_map_id'] : null;
        $hallMap = $hallMapId ? $pdo->query("SELECT * FROM hall_maps WHERE id = {$hallMapId}")->fetch(PDO::FETCH_ASSOC) : null;
        $hasSeatMap = !empty($b['has_seat_map']) || $hallMap ? 1 : 0;
        $basePrice = (int)($b['base_price_toman'] ?? 350000);
        $startDate = (string)($b['start_date'] ?? date('Y-m-d'));
        $endDate = (string)($b['end_date'] ?? $startDate);
        $jalaliLabel = (string)($b['jalali_date_label'] ?? tikama_to_jalali_date());

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO events (title, slug, category_id, organizer, director, artists, cover_image, poster_image, summary, description, hall_map_id, venue_source, venue_name, complex_name, province, city, district, address, postal_code, venue_phone, venue_description, neshan_code, neshan_url, geo_lat, geo_lng, start_date, end_date, jalali_date_label, duration_minutes, age_limit, rules, contact_info, total_capacity, base_price_toman, has_seat_map, sale_status, is_featured, is_bestseller, is_recommended, is_special_offer, seo_title, seo_description)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                trim((string)$b['title']),
                $slug,
                (int)$b['category_id'],
                (string)($b['organizer'] ?? ''),
                (string)($b['director'] ?? ''),
                (string)($b['artists'] ?? ''),
                $cover,
                (string)($b['poster_image'] ?? $cover),
                (string)($b['summary'] ?? ''),
                (string)($b['description'] ?? ($b['summary'] ?? '')),
                $hallMapId,
                (string)($b['venue_source'] ?? 'saved'),
                trim((string)$b['venue_name']),
                (string)($b['complex_name'] ?? ''),
                (string)($b['province'] ?? ''),
                trim((string)$b['city']),
                (string)($b['district'] ?? ''),
                (string)($b['address'] ?? $b['venue_name']),
                (string)($b['postal_code'] ?? ''),
                (string)($b['venue_phone'] ?? ''),
                (string)($b['venue_description'] ?? ''),
                (string)($b['neshan_code'] ?? ''),
                (string)($b['neshan_url'] ?? ''),
                isset($b['geo_lat']) && $b['geo_lat'] !== '' ? (float)$b['geo_lat'] : null,
                isset($b['geo_lng']) && $b['geo_lng'] !== '' ? (float)$b['geo_lng'] : null,
                $startDate,
                $endDate,
                $jalaliLabel,
                (int)($b['duration_minutes'] ?? 90),
                (string)($b['age_limit'] ?? 'همه سنین'),
                trim((string)($b['rules'] ?? '')),
                (string)($b['contact_info'] ?? ($b['venue_phone'] ?? '021-88901234')),
                (int)($b['total_capacity'] ?? ($hallMap['total_seats'] ?? 60)),
                $basePrice,
                $hasSeatMap,
                (string)($b['sale_status'] ?? 'on_sale'),
                !empty($b['is_featured']) ? 1 : 0,
                !empty($b['is_bestseller']) ? 1 : 0,
                !empty($b['is_recommended']) ? 1 : 0,
                !empty($b['is_special_offer']) ? 1 : 0,
                (string)($b['seo_title'] ?? ((string)$b['title'] . ' | تیکاما')),
                (string)($b['seo_description'] ?? ($b['summary'] ?? '')),
            ]);
            $eventId = (int)$pdo->lastInsertId();

            $hallSeatsTpl = $hallMap ? tikama_extract_hall_seats($hallMap) : [];
            $sType = $hasSeatMap ? 'seated' : 'capacity';
            $cap = $hasSeatMap ? (!empty($hallSeatsTpl) ? count($hallSeatsTpl) : 60) : max(1, (int)($b['total_capacity'] ?? 100));
            $sSaleStart = tikama_normalize_sale_datetime_tehran($b['sale_starts_at'] ?? null);
            $sSaleEnd = tikama_normalize_sale_datetime_tehran($b['sale_ends_at'] ?? null);
            $sOnlineStatus = in_array(($b['online_sale_status'] ?? ''), ['disabled', 'scheduled', 'active', 'paused', 'sold_out'], true) ? (string)$b['online_sale_status'] : ($sSaleStart !== null ? 'scheduled' : 'active');
            $sTimerEnabled = (!empty($b['timer_enabled']) || ($sOnlineStatus === 'scheduled' && $sSaleStart !== null)) ? 1 : 0;
            $pdo->prepare(
                'INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, capacity, price_toman, sale_type, hall_map_id, hall_map_snapshot_json, sale_starts_at, sale_ends_at, access_status, rep_access_enabled, online_sale_status, timer_enabled, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $eventId,
                (string)($b['first_session_title'] ?? 'سانس افتتاحیه'),
                $startDate,
                $jalaliLabel,
                (string)($b['start_time'] ?? '20:00'),
                $cap,
                $basePrice,
                $sType,
                $hallMapId,
                $hallMap ? json_encode($hallMap, JSON_UNESCAPED_UNICODE) : null,
                $sSaleStart,
                $sSaleEnd,
                in_array(($b['access_status'] ?? ''), ['draft', 'reps_only', 'public'], true) ? $b['access_status'] : 'public',
                isset($b['rep_access_enabled']) ? ((int)!empty($b['rep_access_enabled'])) : 1,
                $sOnlineStatus,
                $sTimerEnabled,
                'on_sale',
            ]);
            $sid = (int)$pdo->lastInsertId();
            if ($hasSeatMap) {
                $insSeat = $pdo->prepare('INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation) VALUES (?, ?, ?, ?, ?, ?, \'available\', ?, ?, ?, ?, ?, ?, ?, ?)');
                if (!empty($hallSeatsTpl)) {
                    foreach ($hallSeatsTpl as $st) {
                        $insSeat->execute([$sid, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'], $basePrice, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'], $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation']]);
                    }
                } else {
                    $rowLabels = ['A', 'B', 'C', 'D', 'E', 'F'];
                    foreach ($rowLabels as $rIdx => $rLbl) {
                        for ($sn = 1; $sn <= 10; $sn++) {
                            $insSeat->execute([$sid, 'همکف', $rLbl, $sn, "{$rLbl}-{$sn}", $basePrice, $sn * 42, ($rIdx + 1) * 44, '#7C3AED', 0, "row-{$rLbl}", 'sec-main', 32, 0]);
                        }
                    }
                }
            }
            if (!empty($b['show_in_slider'])) {
                tikama_sync_event_hero_banner($pdo, $eventId, true, trim((string)$b['title']));
            }
            $pdo->commit();
            tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'event_created', 'event', $eventId, ['title' => $b['title'], 'slug' => $slug]);
            tikama_json_response(201, ['ok' => true, 'id' => $eventId, 'slug' => $slug]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    if ($method === 'GET' && $path === '/api/admin/event-drafts/latest') {
        $u = tikama_require_super_admin($authUser);
        $stmt = $pdo->prepare('SELECT * FROM event_drafts WHERE author_user_id = ? ORDER BY updated_at DESC LIMIT 1');
        $stmt->execute([(int)$u['id']]);
        tikama_json_response(200, ['draft' => $stmt->fetch(PDO::FETCH_ASSOC) ?: null]);
    }

    if ($method === 'POST' && ($path === '/api/admin/event-drafts' || $path === '/api/admin/event-drafts/save')) {
        $u = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $id = !empty($b['id']) ? (int)$b['id'] : 0;
        $step = (int)($b['current_step'] ?? 1);
        $payload = json_encode($b['payload'] ?? [], JSON_UNESCAPED_UNICODE);
        if ($id > 0) {
            $pdo->prepare('UPDATE event_drafts SET current_step = ?, payload_json = ? WHERE id = ? AND author_user_id = ?')
                ->execute([$step, $payload, $id, (int)$u['id']]);
            tikama_json_response(200, ['ok' => true, 'id' => $id]);
        }
        $pdo->prepare('INSERT INTO event_drafts (author_user_id, current_step, payload_json) VALUES (?, ?, ?)')
            ->execute([(int)$u['id'], $step, $payload]);
        tikama_json_response(201, ['ok' => true, 'id' => (int)$pdo->lastInsertId()]);
    }

    if ($method === 'POST' && $path === '/api/admin/events/wizard-commit') {
        $u = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $ev = $b['event'] ?? [];
        if (empty($ev['title']) || empty($ev['category_id']) || empty($ev['venue_name']) || empty($ev['city'])) {
            tikama_json_response(400, ['error' => 'اطلاعات پایه مرحله اول (عنوان، دسته‌بندی، سالن و شهر) کامل نیست.']);
        }
        $rawSlug = trim((string)($ev['slug'] ?? ''));
        if ($rawSlug !== '') {
            $slug = tikama_normalize_custom_slug($rawSlug);
            $slugErr = tikama_validate_custom_slug($slug);
            if ($slugErr !== null || $slug === '') {
                tikama_json_response(400, ['error' => $slugErr ?: 'آدرس اختصاصی رویداد معتبر نیست.']);
            }
            if (tikama_is_event_slug_taken($pdo, $slug)) {
                tikama_json_response(409, ['error' => 'این آدرس اختصاصی قبلاً برای رویداد دیگری ثبت شده است.']);
            }
        } else {
            $slug = tikama_resolve_unique_event_slug($pdo, (string)$ev['title']);
        }
        $hallMapId = !empty($ev['hall_map_id']) ? (int)$ev['hall_map_id'] : null;
        $hallMap = $hallMapId ? $pdo->query("SELECT * FROM hall_maps WHERE id = {$hallMapId}")->fetch(PDO::FETCH_ASSOC) : null;
        $mapSnapshot = $hallMap ? json_encode($hallMap, JSON_UNESCAPED_UNICODE) : null;
        $saleStatus = (($b['publishMode'] ?? 'publish') === 'draft') ? 'draft' : 'on_sale';

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                'INSERT INTO events (title, slug, category_id, organizer, director, artists, cover_image, poster_image, summary, description, summary_html, description_html, pre_show_notice_html, rules, hall_map_id, hall_map_snapshot_json, venue_name, complex_name, province, city, district, address, venue_phone, neshan_code, neshan_url, start_date, end_date, jalali_date_label, total_capacity, base_price_toman, has_seat_map, sale_status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                trim((string)$ev['title']),
                $slug,
                (int)$ev['category_id'],
                (string)($ev['organizer'] ?? 'تیکاما'),
                (string)($ev['director'] ?? ''),
                (string)($ev['artists'] ?? ''),
                (string)($ev['cover_image'] ?? '/assets/aistudio/placeholder.jpg'),
                (string)($ev['poster_image'] ?? ($ev['cover_image'] ?? '')),
                (string)($ev['summary'] ?? ''),
                (string)($ev['description'] ?? ''),
                tikama_sanitize_html((string)($ev['summary_html'] ?? '')),
                tikama_sanitize_html((string)($ev['description_html'] ?? '')),
                tikama_sanitize_html((string)($ev['pre_show_notice_html'] ?? '')),
                trim((string)($ev['rules'] ?? '')),
                $hallMapId,
                $mapSnapshot,
                trim((string)$ev['venue_name']),
                (string)($ev['complex_name'] ?? ''),
                (string)($ev['province'] ?? ''),
                trim((string)$ev['city']),
                (string)($ev['district'] ?? ''),
                (string)($ev['address'] ?? ''),
                (string)($ev['venue_phone'] ?? ''),
                (string)($ev['neshan_code'] ?? ''),
                (string)($ev['neshan_url'] ?? ''),
                (string)($ev['start_date'] ?? date('Y-m-d')),
                (string)($ev['end_date'] ?? date('Y-m-d', strtotime('+30 days'))),
                (string)($ev['jalali_date_label'] ?? tikama_to_jalali_date()),
                (int)($ev['total_capacity'] ?? ($hallMap['total_seats'] ?? 100)),
                (int)($ev['base_price_toman'] ?? ($b['pricing']['base_price_toman'] ?? 0)),
                !empty($ev['has_seat_map']) || $hallMap ? 1 : 0,
                $saleStatus,
            ]);
            $eventId = (int)$pdo->lastInsertId();

            $sessions = is_array($b['sessions'] ?? null) ? $b['sessions'] : [];
            $hallSeatsTemplate = $hallMap ? tikama_extract_hall_seats($hallMap) : [];
            $insSess = $pdo->prepare(
                'INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman, sale_type, hall_map_id, hall_map_snapshot_json, sale_starts_at, sale_ends_at, discount_enabled, discount_percent, access_status, online_sale_status, timer_enabled, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'on_sale\')'
            );
            $insSeat = $pdo->prepare(
                'INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation)
                 VALUES (?, ?, ?, ?, ?, ?, \'available\', ?, ?, ?, ?, ?, ?, ?, ?)'
            );

            $basePrice = (int)($ev['base_price_toman'] ?? ($b['pricing']['base_price_toman'] ?? 0));
            foreach ($sessions as $s) {
                $sType = ($s['sale_type'] ?? ($hallMap ? 'seated' : 'capacity')) === 'capacity' ? 'capacity' : 'seated';
                $cap = $sType === 'seated' && !empty($hallSeatsTemplate) ? count($hallSeatsTemplate) : max(1, (int)($s['capacity'] ?? 100));
                $sPrice = (int)($s['price_toman'] ?? $basePrice);
                $jDate = (string)($s['jalali_date'] ?? tikama_to_jalali_date());
                $sTime = (string)($s['start_time'] ?? '20:00');
                $sTitle = trim((string)($s['title'] ?? ''));
                if ($sTitle === '') {
                    $sTitle = 'سانس ' . $jDate . ' ساعت ' . $sTime;
                }
                $sDiscPct = min(100, max(0, (float)($s['discount_percent'] ?? 0)));
                $sDiscEn = (!empty($s['discount_enabled']) && $sDiscPct > 0) ? 1 : 0;
                $sSaleStart = tikama_normalize_sale_datetime_tehran($s['sale_starts_at'] ?? null);
                $sSaleEnd = tikama_normalize_sale_datetime_tehran($s['sale_ends_at'] ?? null);
                $sOnlineStatus = in_array(($s['online_sale_status'] ?? ''), ['disabled', 'scheduled', 'active', 'paused', 'sold_out'], true) ? (string)$s['online_sale_status'] : ($sSaleStart !== null ? 'scheduled' : 'active');
                $sTimerEnabled = (!empty($s['timer_enabled']) || ($sOnlineStatus === 'scheduled' && $sSaleStart !== null)) ? 1 : 0;
                $insSess->execute([
                    $eventId,
                    $sTitle,
                    (string)($s['session_date'] ?? date('Y-m-d')),
                    $jDate,
                    $sTime,
                    (string)($s['end_time'] ?? ''),
                    $cap,
                    $sPrice,
                    $sType,
                    $hallMapId,
                    $mapSnapshot,
                    $sSaleStart,
                    $sSaleEnd,
                    $sDiscEn,
                    $sDiscEn ? $sDiscPct : 0,
                    (string)($s['access_status'] ?? 'public'),
                    $sOnlineStatus,
                    $sTimerEnabled,
                ]);
                $sid = (int)$pdo->lastInsertId();
                if (is_array($s['tags'] ?? null)) {
                    tikama_sync_session_tags($pdo, $sid, $s['tags']);
                }
                if ($sType === 'seated' && !empty($hallSeatsTemplate)) {
                    foreach ($hallSeatsTemplate as $st) {
                        $insSeat->execute([
                            $sid, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'],
                            $sPrice, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'],
                            $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation'],
                        ]);
                    }
                }
            }

            if (!empty($b['draftId'])) {
                $pdo->prepare('DELETE FROM event_drafts WHERE id = ?')->execute([(int)$b['draftId']]);
            }
            if (!empty($ev['show_in_slider'])) {
                tikama_sync_event_hero_banner($pdo, $eventId, true, trim((string)$ev['title']));
            }
            tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'event_wizard_committed', 'event', $eventId, ['title' => $ev['title'], 'slug' => $slug]);
            $pdo->commit();
            tikama_json_response(201, ['ok' => true, 'eventId' => $eventId, 'slug' => $slug]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $ev = $pdo->query("SELECT * FROM events WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد.']);
        }
        $ev['issued_tickets_count'] = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE event_id = {$id} AND deleted_at IS NULL")->fetchColumn();
        $bRow = $pdo->query("SELECT id, is_active, title, target_url FROM hero_banners WHERE event_id = {$id} ORDER BY id ASC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $ev['show_in_slider'] = $bRow && (int)($bRow['is_active'] ?? 0) === 1;
        $ev['linked_banner'] = $bRow ?: null;
        $sStmt = $pdo->prepare(
            'SELECT s.*, (SELECT COUNT(*) FROM tickets t WHERE t.session_id = s.id AND t.deleted_at IS NULL) AS issued_tickets_count
             FROM event_sessions s WHERE s.event_id = ? ORDER BY s.session_date ASC, s.start_time ASC'
        );
        $sStmt->execute([$id]);
        $sessRows = tikama_attach_session_tags($pdo, $sStmt->fetchAll(PDO::FETCH_ASSOC));
        tikama_json_response(200, ['event' => $ev, 'sessions' => $sessRows]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)$#', $path, $m)) {
        $u = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $existing = $pdo->query("SELECT * FROM events WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد.']);
        }
        $b = tikama_json_body();
        $prevSlug = (string)($existing['slug'] ?? '');
        $prevTitle = (string)($existing['title'] ?? '');

        if (array_key_exists('slug', $b)) {
            $rawSlug = trim((string)($b['slug'] ?? ''));
            if ($rawSlug !== '') {
                $normSlug = tikama_normalize_custom_slug($rawSlug);
                $slugErr = tikama_validate_custom_slug($normSlug);
                if ($slugErr !== null || $normSlug === '') {
                    tikama_json_response(400, ['error' => $slugErr ?: 'آدرس اختصاصی رویداد معتبر نیست.']);
                }
                if ($normSlug !== $prevSlug && tikama_is_event_slug_taken($pdo, $normSlug, $id)) {
                    tikama_json_response(409, ['error' => 'این آدرس اختصاصی قبلاً برای رویداد دیگری ثبت شده است.']);
                }
                $b['slug'] = $normSlug;
            } else {
                unset($b['slug']);
            }
        }

        $strCols = ['title', 'slug', 'organizer', 'director', 'artists', 'cover_image', 'poster_image', 'promo_video_url', 'summary', 'description', 'venue_name', 'complex_name', 'province', 'city', 'district', 'address', 'postal_code', 'venue_phone', 'venue_description', 'neshan_code', 'neshan_url', 'start_date', 'end_date', 'jalali_date_label', 'age_limit', 'rules', 'contact_info', 'sale_status', 'seo_title', 'seo_description'];
        $htmlCols = ['summary_html', 'description_html', 'pre_show_notice_html'];
        $intCols = ['category_id', 'duration_minutes', 'total_capacity', 'base_price_toman', 'has_seat_map', 'is_featured', 'is_bestseller', 'is_recommended', 'is_special_offer', 'exclude_from_bestsellers', 'hall_map_id'];

        $hallMapRow = null;
        $mapExplicit = array_key_exists('hall_map_id', $b) || array_key_exists('has_seat_map', $b);
        $nextMapId = array_key_exists('hall_map_id', $b) ? (!empty($b['hall_map_id']) ? (int)$b['hall_map_id'] : null) : (!empty($existing['hall_map_id']) ? (int)$existing['hall_map_id'] : null);
        if ($mapExplicit && $nextMapId) {
            $hallMapRow = $pdo->query("SELECT * FROM hall_maps WHERE id = {$nextMapId} LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: null;
            if ($hallMapRow && !array_key_exists('has_seat_map', $b)) {
                $b['has_seat_map'] = 1;
            }
        }

        $sets = [];
        $vals = [];
        foreach ($strCols as $c) {
            if (array_key_exists($c, $b)) {
                $sets[] = "`{$c}` = ?";
                $vals[] = trim((string)$b[$c]);
            }
        }
        foreach ($htmlCols as $hc) {
            if (array_key_exists($hc, $b)) {
                $sets[] = "`{$hc}` = ?";
                $vals[] = tikama_sanitize_html((string)$b[$hc]);
            }
        }
        foreach ($intCols as $ic) {
            if (array_key_exists($ic, $b)) {
                $sets[] = "`{$ic}` = ?";
                $vals[] = $b[$ic] === null || $b[$ic] === '' ? null : (int)$b[$ic];
            }
        }
        if ($hallMapRow) {
            $sets[] = '`hall_map_snapshot_json` = ?';
            $vals[] = json_encode($hallMapRow, JSON_UNESCAPED_UNICODE);
        }
        if (!empty($sets)) {
            $vals[] = $id;
            $pdo->prepare('UPDATE events SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($vals);
        }

        $nextSlug = (string)($b['slug'] ?? $prevSlug);
        if ($prevSlug !== '' && $nextSlug !== '' && $prevSlug !== $nextSlug) {
            tikama_record_slug_redirect($pdo, $id, $prevSlug, $nextSlug);
        }

        if ($mapExplicit && $hallMapRow && (!array_key_exists('has_seat_map', $b) || !empty($b['has_seat_map']))) {
            $seatsTpl = tikama_extract_hall_seats($hallMapRow);
            $snapJson = json_encode($hallMapRow, JSON_UNESCAPED_UNICODE);
            $sessRows = $pdo->query("SELECT id, price_toman FROM event_sessions WHERE event_id = {$id}")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($sessRows as $sr) {
                $sid = (int)$sr['id'];
                $tCnt = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE session_id = {$sid} AND deleted_at IS NULL")->fetchColumn();
                if ($tCnt === 0) {
                    $pdo->exec("DELETE FROM hall_seats WHERE session_id = {$sid}");
                    $pdo->prepare('UPDATE event_sessions SET sale_type = \'seated\', hall_map_id = ?, hall_map_snapshot_json = ?, capacity = ? WHERE id = ?')
                        ->execute([$nextMapId, $snapJson, !empty($seatsTpl) ? count($seatsTpl) : 60, $sid]);
                    if (!empty($seatsTpl)) {
                        $insSeat = $pdo->prepare('INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation) VALUES (?, ?, ?, ?, ?, ?, \'available\', ?, ?, ?, ?, ?, ?, ?, ?)');
                        $sPrice = (int)($sr['price_toman'] ?? $existing['base_price_toman'] ?? 0);
                        foreach ($seatsTpl as $st) {
                            $insSeat->execute([$sid, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'], $sPrice, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'], $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation']]);
                        }
                    }
                }
            }
        }

        $sliderChoice = array_key_exists('show_in_slider', $b) ? (bool)$b['show_in_slider'] : null;
        tikama_sync_event_hero_banner($pdo, $id, $sliderChoice, $prevTitle);

        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'event_updated', 'event', $id, ['slug' => $nextSlug]);
        $updatedEv = $pdo->query("SELECT * FROM events WHERE id = {$id} LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: [];
        $bRow = $pdo->query("SELECT id, is_active FROM hero_banners WHERE event_id = {$id} ORDER BY id ASC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $updatedEv['show_in_slider'] = $bRow && (int)($bRow['is_active'] ?? 0) === 1;
        tikama_json_response(200, ['ok' => true, 'event' => $updatedEv]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/status$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $st = (string)($b['sale_status'] ?? 'on_sale');
        $pdo->prepare('UPDATE events SET sale_status = ? WHERE id = ?')->execute([$st, (int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/bestseller-flag$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $ex = !empty($b['exclude_from_bestsellers']) ? 1 : 0;
        $pdo->prepare('UPDATE events SET exclude_from_bestsellers = ? WHERE id = ?')->execute([$ex, (int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/(archive|archive-override)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $b = tikama_json_body();
        $ovr = (string)($b['archive_override'] ?? (!empty($b['is_archived']) ? 'archived' : 'active'));
        if (!in_array($ovr, ['auto', 'archived', 'active'], true)) {
            $ovr = 'auto';
        }
        $pdo->prepare('UPDATE events SET archive_override = ? WHERE id = ?')->execute([$ovr, $id]);
        tikama_sync_archive_states($pdo);
        $row = $pdo->query("SELECT is_archived, archive_override FROM events WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'event' => $row]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/events/(\d+)$#', $path, $m)) {
        $u = tikama_require_super_admin($authUser);
        $id = (int)$m[1];
        $ordCnt = (int)$pdo->query("SELECT COUNT(*) FROM orders WHERE event_id = {$id} AND status IN ('paid', 'completed')")->fetchColumn();
        if ($ordCnt > 0) {
            tikama_json_response(409, ['error' => 'این رویداد دارای سفارش پرداخت‌شده است و برای حفظ سوابق مالی قابل حذف نیست. می‌توانید آن را آرشیو کنید.']);
        }
        $pdo->prepare('DELETE FROM events WHERE id = ?')->execute([$id]);
        tikama_audit_log($pdo, (int)$u['id'], (string)$u['full_name'], 'event_deleted', 'event', $id);
        tikama_json_response(200, ['ok' => true]);
    }

    // 6. Sessions CRUD
    if ($method === 'GET' && $path === '/api/admin/sessions') {
        tikama_require_super_admin($authUser);
        $evId = (int)($_GET['event_id'] ?? 0);
        $search = trim((string)($_GET['search'] ?? ''));
        $where = ['1=1'];
        $params = [];
        if ($evId > 0) {
            $where[] = 's.event_id = ?';
            $params[] = $evId;
        }
        if ($search !== '') {
            $where[] = '(s.title LIKE ? OR s.jalali_date LIKE ? OR s.start_time LIKE ? OR e.title LIKE ?)';
            $lk = '%' . $search . '%';
            array_push($params, $lk, $lk, $lk, $lk);
        }
        $stmt = $pdo->prepare(
            'SELECT s.*, e.title AS event_title, e.city AS city, e.sale_status AS event_sale_status
             FROM event_sessions s JOIN events e ON e.id = s.event_id
             WHERE ' . implode(' AND ', $where) . ' ORDER BY s.session_date DESC, s.start_time ASC'
        );
        $stmt->execute($params);
        $cfg = tikama_get_system_config($pdo);
        $cutoff = (int)($cfg['online_sale_cutoff_minutes'] ?? 0);
        $sessRows = tikama_attach_session_tags($pdo, $stmt->fetchAll(PDO::FETCH_ASSOC));
        foreach ($sessRows as &$sr) {
            $sr = tikama_serialize_session_row($sr);
            $evObj = ['id' => (int)($sr['event_id'] ?? 0), 'sale_status' => (string)($sr['event_sale_status'] ?? 'on_sale')];
            $sr['availability'] = tikama_evaluate_session_availability($evObj, $sr, 'online', $cutoff);
        }
        unset($sr);
        tikama_json_response(200, ['sessions' => $sessRows]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/events/(\d+)/sessions$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $b = tikama_json_body();
        $ev = $pdo->query("SELECT * FROM events WHERE id = {$evId}")->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد.']);
        }
        $mapId = !empty($b['hall_map_id']) ? (int)$b['hall_map_id'] : (!empty($ev['hall_map_id']) ? (int)$ev['hall_map_id'] : null);
        $hallMap = $mapId ? $pdo->query("SELECT * FROM hall_maps WHERE id = {$mapId}")->fetch(PDO::FETCH_ASSOC) : null;
        $seatsTpl = $hallMap ? tikama_extract_hall_seats($hallMap) : [];
        $saleType = (($b['sale_type'] ?? ($hallMap ? 'seated' : 'capacity')) === 'capacity') ? 'capacity' : 'seated';
        $cap = ($saleType === 'seated' && !empty($seatsTpl)) ? count($seatsTpl) : max(1, (int)($b['capacity'] ?? 100));
        $price = (int)($b['price_toman'] ?? $ev['base_price_toman'] ?? 0);
        $jDate = (string)($b['jalali_date'] ?? tikama_to_jalali_date());
        $sTime = (string)($b['start_time'] ?? '20:00');
        $sTitle = trim((string)($b['title'] ?? ''));
        if ($sTitle === '') {
            $sTitle = 'سانس ' . $jDate . ' ساعت ' . $sTime;
        }

        $discPct = min(100, max(0, (float)($b['discount_percent'] ?? 0)));
        $discEn = (!empty($b['discount_enabled']) && $discPct > 0) ? 1 : 0;

        $rawSaleStart = $b['sale_starts_at'] ?? null;
        $rawSaleEnd = $b['sale_ends_at'] ?? null;
        $normSaleStart = tikama_normalize_sale_datetime_tehran($rawSaleStart);
        $normSaleEnd = tikama_normalize_sale_datetime_tehran($rawSaleEnd);
        if ($rawSaleStart !== null && trim((string)$rawSaleStart) !== '' && !str_starts_with(trim((string)$rawSaleStart), '0000-00-00') && $normSaleStart === null) {
            tikama_json_response(400, ['error' => 'فرمت زمان شروع فروش اینترنتی معتبر نیست.']);
        }
        if ($rawSaleEnd !== null && trim((string)$rawSaleEnd) !== '' && !str_starts_with(trim((string)$rawSaleEnd), '0000-00-00') && $normSaleEnd === null) {
            tikama_json_response(400, ['error' => 'فرمت زمان پایان فروش اینترنتی معتبر نیست.']);
        }
        $onlineSaleStatus = in_array(($b['online_sale_status'] ?? ''), ['disabled', 'scheduled', 'active', 'paused', 'sold_out'], true)
            ? (string)$b['online_sale_status']
            : ($normSaleStart !== null ? 'scheduled' : 'active');
        $timerEnabled = (!empty($b['timer_enabled']) || ($onlineSaleStatus === 'scheduled' && $normSaleStart !== null)) ? 1 : 0;
        $repAccess = isset($b['rep_access_enabled']) ? ((int)!empty($b['rep_access_enabled'])) : 1;
        $allowLateRep = !empty($b['allow_late_rep_sale']) ? 1 : 0;
        $commPct = isset($b['site_commission_percent']) ? (float)$b['site_commission_percent'] : 5.0;

        $pdo->prepare(
            'INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman, sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent, sale_starts_at, sale_ends_at, allow_late_rep_sale, discount_enabled, discount_percent, access_status, rep_access_enabled, online_sale_status, timer_enabled, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'on_sale\')'
        )->execute([
            $evId,
            $sTitle,
            (string)($b['session_date'] ?? date('Y-m-d')),
            $jDate,
            $sTime,
            (string)($b['end_time'] ?? ''),
            $cap,
            $price,
            $saleType,
            $mapId,
            $hallMap ? json_encode($hallMap, JSON_UNESCAPED_UNICODE) : null,
            $commPct,
            $normSaleStart,
            $normSaleEnd,
            $allowLateRep,
            $discEn,
            $discEn ? $discPct : 0,
            (string)($b['access_status'] ?? 'public'),
            $repAccess,
            $onlineSaleStatus,
            $timerEnabled,
        ]);
        $sid = (int)$pdo->lastInsertId();
        if (is_array($b['tags'] ?? null)) {
            tikama_sync_session_tags($pdo, $sid, $b['tags']);
        }
        if ($saleType === 'seated' && !empty($seatsTpl)) {
            $insSeat = $pdo->prepare('INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation) VALUES (?, ?, ?, ?, ?, ?, \'available\', ?, ?, ?, ?, ?, ?, ?, ?)');
            foreach ($seatsTpl as $st) {
                $insSeat->execute([$sid, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'], $price, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'], $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation']]);
            }
        }
        $createdSess = $pdo->query("SELECT * FROM event_sessions WHERE id = {$sid} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if ($createdSess) {
            $createdSess = tikama_serialize_session_row(tikama_attach_session_tags($pdo, [$createdSess])[0]);
            $cfg = tikama_get_system_config($pdo);
            $createdSess['availability'] = tikama_evaluate_session_availability($ev, $createdSess, 'online', (int)($cfg['online_sale_cutoff_minutes'] ?? 0));
        }
        tikama_json_response(201, ['ok' => true, 'id' => $sid, 'session' => $createdSess ?: null]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/sessions/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $sid = (int)$m[1];
        $existing = $pdo->query("SELECT * FROM event_sessions WHERE id = {$sid} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            tikama_json_response(404, ['error' => 'سانس مورد نظر یافت نشد.']);
        }
        $b = tikama_json_body();
        $sets = [];
        $vals = [];
        foreach (['title', 'session_date', 'jalali_date', 'start_time', 'end_time', 'access_status', 'online_sale_status', 'status', 'badge_text', 'badge_color'] as $c) {
            if (array_key_exists($c, $b)) {
                $sets[] = "`{$c}` = ?";
                $vals[] = (string)$b[$c];
            }
        }
        foreach (['capacity', 'price_toman', 'rep_access_enabled', 'timer_enabled', 'badge_active', 'allow_late_rep_sale'] as $ic) {
            if (array_key_exists($ic, $b)) {
                $sets[] = "`{$ic}` = ?";
                $vals[] = (int)$b[$ic];
            }
        }
        if (array_key_exists('site_commission_percent', $b) && $b['site_commission_percent'] !== null && $b['site_commission_percent'] !== '') {
            $sets[] = '`site_commission_percent` = ?';
            $vals[] = (float)$b['site_commission_percent'];
        }

        // Preserve existing sale_starts_at / sale_ends_at when omitted; validate & normalize to Asia/Tehran when provided
        $effectiveSaleStart = tikama_normalize_sale_datetime_tehran($existing['sale_starts_at'] ?? null);
        if (array_key_exists('sale_starts_at', $b)) {
            $rawS = $b['sale_starts_at'];
            $trimS = ($rawS === null || $rawS === false) ? '' : trim((string)$rawS);
            if ($trimS === '' || str_starts_with($trimS, '0000-00-00')) {
                $effectiveSaleStart = null;
            } else {
                $normS = tikama_normalize_sale_datetime_tehran($rawS);
                if ($normS === null) {
                    tikama_json_response(400, ['error' => 'فرمت زمان شروع فروش اینترنتی معتبر نیست.']);
                }
                $effectiveSaleStart = $normS;
            }
            $sets[] = '`sale_starts_at` = ?';
            $vals[] = $effectiveSaleStart;
        }
        if (array_key_exists('sale_ends_at', $b)) {
            $rawE = $b['sale_ends_at'];
            $trimE = ($rawE === null || $rawE === false) ? '' : trim((string)$rawE);
            if ($trimE === '' || str_starts_with($trimE, '0000-00-00')) {
                $normE = null;
            } else {
                $normE = tikama_normalize_sale_datetime_tehran($rawE);
                if ($normE === null) {
                    tikama_json_response(400, ['error' => 'فرمت زمان پایان فروش اینترنتی معتبر نیست.']);
                }
            }
            $sets[] = '`sale_ends_at` = ?';
            $vals[] = $normE;
        }
        $effectiveOnlineStatus = array_key_exists('online_sale_status', $b) ? (string)$b['online_sale_status'] : (string)($existing['online_sale_status'] ?? 'active');
        if ($effectiveOnlineStatus === 'scheduled' && $effectiveSaleStart !== null && !in_array('`timer_enabled` = ?', $sets, true)) {
            $sets[] = '`timer_enabled` = ?';
            $vals[] = 1;
        } elseif ($effectiveOnlineStatus === 'scheduled' && $effectiveSaleStart !== null) {
            $tIdx = array_search('`timer_enabled` = ?', $sets, true);
            if ($tIdx !== false) {
                $vals[$tIdx] = 1;
            }
        }

        if (array_key_exists('discount_enabled', $b) || array_key_exists('discount_percent', $b)) {
            $nextPct = array_key_exists('discount_percent', $b) ? min(100, max(0, (float)$b['discount_percent'])) : min(100, max(0, (float)($existing['discount_percent'] ?? 0)));
            $nextEn = array_key_exists('discount_enabled', $b) ? (!empty($b['discount_enabled']) && $nextPct > 0 ? 1 : 0) : (!empty($existing['discount_enabled']) && $nextPct > 0 ? 1 : 0);
            $sets[] = '`discount_enabled` = ?';
            $vals[] = $nextEn;
            $sets[] = '`discount_percent` = ?';
            $vals[] = $nextEn ? $nextPct : 0;
        }
        if (!empty($sets)) {
            $vals[] = $sid;
            $pdo->prepare('UPDATE event_sessions SET ' . implode(', ', $sets) . ' WHERE id = ?')->execute($vals);
        }
        if (isset($b['tags']) && is_array($b['tags'])) {
            tikama_sync_session_tags($pdo, $sid, $b['tags']);
        }
        $updSess = $pdo->query("SELECT * FROM event_sessions WHERE id = {$sid} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if ($updSess) {
            $updSess = tikama_serialize_session_row(tikama_attach_session_tags($pdo, [$updSess])[0]);
            $evRow = $pdo->query('SELECT id, sale_status FROM events WHERE id = ' . (int)$updSess['event_id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC) ?: ['id' => (int)$updSess['event_id'], 'sale_status' => 'on_sale'];
            $cfg = tikama_get_system_config($pdo);
            $updSess['availability'] = tikama_evaluate_session_availability($evRow, $updSess, 'online', (int)($cfg['online_sale_cutoff_minutes'] ?? 0));
        }
        tikama_json_response(200, ['ok' => true, 'session' => $updSess ?: null]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/sessions/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $sid = (int)$m[1];
        $sold = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE session_id = {$sid} AND deleted_at IS NULL")->fetchColumn();
        if ($sold > 0) {
            tikama_json_response(409, ['error' => 'برای این سانس بلیت صادر شده است و قابل حذف نیست.']);
        }
        $pdo->prepare('DELETE FROM event_sessions WHERE id = ?')->execute([$sid]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/sessions/(\d+)/copy$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $sid = (int)$m[1];
        $orig = $pdo->query("SELECT * FROM event_sessions WHERE id = {$sid}")->fetch(PDO::FETCH_ASSOC);
        if (!$orig) {
            tikama_json_response(404, ['error' => 'سانس یافت نشد.']);
        }
        $pdo->prepare(
            'INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman, sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent, sale_starts_at, sale_ends_at, discount_enabled, discount_percent, access_status, rep_access_enabled, online_sale_status, timer_enabled, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'on_sale\')'
        )->execute([
            $orig['event_id'], $orig['title'] . ' (کپی)', $orig['session_date'], $orig['jalali_date'],
            $orig['start_time'], $orig['end_time'], $orig['capacity'], $orig['price_toman'], $orig['sale_type'],
            $orig['hall_map_id'], $orig['hall_map_snapshot_json'], $orig['site_commission_percent'],
            tikama_normalize_sale_datetime_tehran($orig['sale_starts_at'] ?? null),
            tikama_normalize_sale_datetime_tehran($orig['sale_ends_at'] ?? null),
            (!empty($orig['discount_enabled']) && (float)($orig['discount_percent'] ?? 0) > 0) ? 1 : 0,
            !empty($orig['discount_enabled']) ? (float)($orig['discount_percent'] ?? 0) : 0,
            $orig['access_status'], $orig['rep_access_enabled'], $orig['online_sale_status'], (int)($orig['timer_enabled'] ?? 0),
        ]);
        $newSid = (int)$pdo->lastInsertId();
        $origTagsStmt = $pdo->prepare("SELECT label, color, sort_order FROM session_tags WHERE session_id = ? AND TRIM(COALESCE(label, '')) != '' ORDER BY sort_order ASC, id ASC");
        $origTagsStmt->execute([$sid]);
        $origTags = $origTagsStmt->fetchAll(PDO::FETCH_ASSOC);
        if (!empty($origTags)) {
            tikama_sync_session_tags($pdo, $newSid, $origTags);
        }
        $seats = $pdo->query("SELECT * FROM hall_seats WHERE session_id = {$sid}")->fetchAll(PDO::FETCH_ASSOC);
        $ins = $pdo->prepare('INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        foreach ($seats as $st) {
            $stStatus = $st['status'] === 'permanent_locked' ? 'permanent_locked' : 'available';
            $ins->execute([$newSid, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'], $st['price_toman'], $stStatus, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'], $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation']]);
        }
        tikama_json_response(201, ['ok' => true, 'id' => $newSid]);
    }

    // 6B. Independent Unlimited Session Tags CRUD
    if (preg_match('#^/api/admin/sessions/(\d+)/tags(?:/(\d+))?$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $sid = (int)$m[1];
        $tagId = isset($m[2]) ? (int)$m[2] : 0;
        $exists = $pdo->query("SELECT id FROM event_sessions WHERE id = {$sid} LIMIT 1")->fetchColumn();
        if (!$exists) {
            tikama_json_response(404, ['error' => 'سانس یافت نشد.']);
        }
        if ($method === 'GET' && $tagId === 0) {
            $rows = tikama_attach_session_tags($pdo, [['id' => $sid]])[0]['tags'] ?? [];
            tikama_json_response(200, ['tags' => $rows]);
        }
        if ($method === 'POST' && $tagId === 0) {
            $b = tikama_json_body();
            $label = mb_substr(trim((string)($b['label'] ?? '')), 0, 64);
            if ($label === '') {
                tikama_json_response(400, ['error' => 'عنوان تگ نمی‌تواند خالی باشد.']);
            }
            $color = tikama_normalize_tag_color($b['color'] ?? 'violet');
            $maxSort = (int)$pdo->query("SELECT COALESCE(MAX(sort_order), -1) FROM session_tags WHERE session_id = {$sid}")->fetchColumn();
            $sort = isset($b['sort_order']) ? (int)$b['sort_order'] : ($maxSort + 1);
            $pdo->prepare('INSERT INTO session_tags (session_id, label, color, sort_order) VALUES (?, ?, ?, ?)')->execute([$sid, $label, $color, $sort]);
            $newTagId = (int)$pdo->lastInsertId();
            $tagRow = $pdo->query("SELECT * FROM session_tags WHERE id = {$newTagId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            $rows = tikama_attach_session_tags($pdo, [['id' => $sid]])[0]['tags'] ?? [];
            tikama_json_response(201, ['ok' => true, 'tag' => $tagRow, 'tags' => $rows]);
        }
        if ($method === 'PUT' && $tagId > 0) {
            $existingTag = $pdo->prepare('SELECT * FROM session_tags WHERE id = ? AND session_id = ? LIMIT 1');
            $existingTag->execute([$tagId, $sid]);
            $tagObj = $existingTag->fetch(PDO::FETCH_ASSOC);
            if (!$tagObj) {
                tikama_json_response(404, ['error' => 'تگ مورد نظر یافت نشد.']);
            }
            $b = tikama_json_body();
            $nextLabel = array_key_exists('label', $b) ? mb_substr(trim((string)$b['label']), 0, 64) : (string)$tagObj['label'];
            if ($nextLabel === '') {
                tikama_json_response(400, ['error' => 'عنوان تگ نمی‌تواند خالی باشد.']);
            }
            $nextColor = array_key_exists('color', $b) ? tikama_normalize_tag_color($b['color']) : tikama_normalize_tag_color($tagObj['color'] ?? 'violet');
            $nextSort = array_key_exists('sort_order', $b) ? (int)$b['sort_order'] : (int)($tagObj['sort_order'] ?? 0);
            $pdo->prepare('UPDATE session_tags SET label = ?, color = ?, sort_order = ? WHERE id = ? AND session_id = ?')->execute([$nextLabel, $nextColor, $nextSort, $tagId, $sid]);
            $tagRow = $pdo->query("SELECT * FROM session_tags WHERE id = {$tagId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            $rows = tikama_attach_session_tags($pdo, [['id' => $sid]])[0]['tags'] ?? [];
            tikama_json_response(200, ['ok' => true, 'tag' => $tagRow, 'tags' => $rows]);
        }
        if ($method === 'DELETE' && $tagId > 0) {
            $del = $pdo->prepare('DELETE FROM session_tags WHERE id = ? AND session_id = ?');
            $del->execute([$tagId, $sid]);
            if ($del->rowCount() === 0) {
                tikama_json_response(404, ['error' => 'تگ مورد نظر یافت نشد.']);
            }
            $rows = tikama_attach_session_tags($pdo, [['id' => $sid]])[0]['tags'] ?? [];
            tikama_json_response(200, ['ok' => true, 'tags' => $rows]);
        }
    }

    // 7. Pricing, Locks, Announcements, Content Blocks, Ticket Templates & Preview PDF
    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)/pricing$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $ev = $pdo->query("SELECT id, title, base_price_toman, pricing_locked FROM events WHERE id = {$evId}")->fetch(PDO::FETCH_ASSOC);
        $rule = $pdo->query("SELECT * FROM event_pricing_rules WHERE event_id = {$evId}")->fetch(PDO::FETCH_ASSOC);
        $sessions = $pdo->query("SELECT id, title, price_toman, pricing_locked FROM event_sessions WHERE event_id = {$evId}")->fetchAll(PDO::FETCH_ASSOC);
        $seats = !empty($sessions)
            ? $pdo->query('SELECT id, session_id, section_name, row_label, seat_number, seat_code, price_toman, status, permanent_lock_reason FROM hall_seats WHERE session_id = ' . (int)$sessions[0]['id'] . ' ORDER BY section_name, row_label, seat_number')->fetchAll(PDO::FETCH_ASSOC)
            : [];
        tikama_json_response(200, ['event' => $ev, 'rule' => $rule ?: null, 'sessions' => $sessions, 'seats' => $seats]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/pricing$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $b = tikama_json_body();
        $basePrice = (int)($b['base_price_toman'] ?? 0);
        $secPrices = json_encode($b['section_prices'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);
        $rowPrices = json_encode($b['row_prices'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);
        $seatPrices = json_encode($b['seat_prices'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);
        $locks = json_encode($b['permanent_locked_seats'] ?? [], JSON_UNESCAPED_UNICODE);
        $lockReasons = json_encode($b['permanent_lock_reasons'] ?? new stdClass(), JSON_UNESCAPED_UNICODE);

        $pdo->prepare(
            'INSERT INTO event_pricing_rules (event_id, base_price_toman, section_prices_json, row_prices_json, seat_prices_json, permanent_locked_seats_json, permanent_lock_reasons_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE base_price_toman = VALUES(base_price_toman), section_prices_json = VALUES(section_prices_json), row_prices_json = VALUES(row_prices_json), seat_prices_json = VALUES(seat_prices_json)'
        )->execute([$evId, $basePrice, $secPrices, $rowPrices, $seatPrices, $locks, $lockReasons]);

        $pdo->prepare('UPDATE events SET base_price_toman = ? WHERE id = ?')->execute([$basePrice, $evId]);
        $pdo->prepare('UPDATE event_sessions SET price_toman = ? WHERE event_id = ? AND pricing_locked = 0')->execute([$basePrice, $evId]);

        $secArr = is_array($b['section_prices'] ?? null) ? $b['section_prices'] : [];
        $rowArr = is_array($b['row_prices'] ?? null) ? $b['row_prices'] : [];
        $seatArr = is_array($b['seat_prices'] ?? null) ? $b['seat_prices'] : [];
        $sessIds = $pdo->query("SELECT id FROM event_sessions WHERE event_id = {$evId} AND pricing_locked = 0")->fetchAll(PDO::FETCH_COLUMN);
        if (!empty($sessIds)) {
            $ph = implode(',', array_map('intval', $sessIds));
            $allSeats = $pdo->query("SELECT id, section_name, row_label, seat_code FROM hall_seats WHERE session_id IN ({$ph})")->fetchAll(PDO::FETCH_ASSOC);
            $upd = $pdo->prepare('UPDATE hall_seats SET price_toman = ? WHERE id = ?');
            foreach ($allSeats as $st) {
                $p = $basePrice;
                if (isset($secArr[$st['section_name']])) {
                    $p = (int)$secArr[$st['section_name']];
                }
                if (isset($rowArr[$st['row_label']])) {
                    $p = (int)$rowArr[$st['row_label']];
                }
                if (isset($seatArr[$st['seat_code']])) {
                    $p = (int)$seatArr[$st['seat_code']];
                }
                $upd->execute([$p, (int)$st['id']]);
            }
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/permanent-locks$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $b = tikama_json_body();
        $codes = array_map('strval', (array)($b['seat_codes'] ?? $b['permanent_locked_seats'] ?? []));
        $reason = (string)($b['reason'] ?? 'قفل دائمی توسط مدیر');
        $sessIds = $pdo->query("SELECT id FROM event_sessions WHERE event_id = {$evId}")->fetchAll(PDO::FETCH_COLUMN);
        if (!empty($sessIds)) {
            $ph = implode(',', array_map('intval', $sessIds));
            $pdo->exec("UPDATE hall_seats SET status = 'available', permanent_lock_reason = '' WHERE session_id IN ({$ph}) AND status = 'permanent_locked'");
            if (!empty($codes)) {
                $cph = implode(',', array_fill(0, count($codes), '?'));
                $pdo->prepare("UPDATE hall_seats SET status = 'permanent_locked', permanent_lock_reason = ? WHERE session_id IN ({$ph}) AND seat_code IN ({$cph}) AND status = 'available'")
                    ->execute(array_merge([$reason], $codes));
            }
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/(events|sessions)/(\d+)/pricing-lock$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $tbl = $m[1] === 'events' ? 'events' : 'event_sessions';
        $b = tikama_json_body();
        $locked = !empty($b['is_locked']) || !empty($b['pricing_locked']) ? 1 : 0;
        $pdo->prepare("UPDATE {$tbl} SET pricing_locked = ? WHERE id = ?")->execute([$locked, (int)$m[2]]);
        tikama_json_response(200, ['ok' => true, 'pricing_locked' => $locked]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)/page-content$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $ann = $pdo->query("SELECT * FROM event_announcements WHERE event_id = {$evId} ORDER BY sort_order ASC, id ASC")->fetchAll(PDO::FETCH_ASSOC);
        $blk = $pdo->query("SELECT * FROM event_content_blocks WHERE event_id = {$evId} ORDER BY sort_order ASC, id ASC")->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['announcements' => $ann, 'contentBlocks' => $blk]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/announcements$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $b = tikama_json_body();
        $items = (array)($b['announcements'] ?? []);
        $pdo->prepare('DELETE FROM event_announcements WHERE event_id = ?')->execute([$evId]);
        $ins = $pdo->prepare('INSERT INTO event_announcements (event_id, title, body, text_color, bg_color, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)');
        foreach ($items as $idx => $it) {
            $ins->execute([$evId, (string)($it['title'] ?? ''), (string)($it['body'] ?? ''), (string)($it['text_color'] ?? '#F8FAFC'), (string)($it['bg_color'] ?? '#1E1B4B'), $idx, !empty($it['is_active']) ? 1 : 0]);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/content-blocks$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $b = tikama_json_body();
        $items = (array)($b['contentBlocks'] ?? []);
        $pdo->prepare('DELETE FROM event_content_blocks WHERE event_id = ?')->execute([$evId]);
        $ins = $pdo->prepare('INSERT INTO event_content_blocks (event_id, title, body, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)');
        foreach ($items as $idx => $it) {
            $ins->execute([$evId, (string)($it['title'] ?? ''), tikama_sanitize_html((string)($it['body'] ?? '')), (string)($it['image_url'] ?? ''), $idx, !empty($it['is_active']) ? 1 : 0]);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/ticket-templates') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query('SELECT * FROM ticket_templates ORDER BY event_id IS NULL DESC, id DESC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['templates' => $rows]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)/ticket-template$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $row = $pdo->query("SELECT * FROM ticket_templates WHERE event_id = {$evId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            $row = $pdo->query('SELECT * FROM ticket_templates WHERE event_id IS NULL LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        }
        tikama_json_response(200, ['template' => $row ?: null]);
    }

    if ($method === 'PUT' && $path === '/api/admin/ticket-templates') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $evId = !empty($b['event_id']) ? (int)$b['event_id'] : null;
        if ($evId) {
            $pdo->prepare(
                'INSERT INTO ticket_templates (event_id, name, layout_style, bg_color, card_color, primary_color, secondary_color, accent_color, text_color, header_note, footer_note, show_poster, show_logo, version)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                 ON DUPLICATE KEY UPDATE name = VALUES(name), layout_style = VALUES(layout_style), bg_color = VALUES(bg_color), primary_color = VALUES(primary_color), header_note = VALUES(header_note), footer_note = VALUES(footer_note), version = version + 1'
            )->execute([
                $evId, (string)($b['name'] ?? 'قالب اختصاصی'), (string)($b['layout_style'] ?? 'poster_hero'),
                (string)($b['bg_color'] ?? '#0F172A'), (string)($b['card_color'] ?? '#1E293B'),
                (string)($b['primary_color'] ?? '#3B6BFF'), (string)($b['secondary_color'] ?? '#0F172A'),
                (string)($b['accent_color'] ?? '#38BDF8'), (string)($b['text_color'] ?? '#F8FAFC'),
                (string)($b['header_note'] ?? ''), (string)($b['footer_note'] ?? ''),
                !empty($b['show_poster']) ? 1 : 0, !empty($b['show_logo']) ? 1 : 0,
            ]);
        } else {
            $pdo->prepare('INSERT INTO ticket_templates (id, event_id, name, header_note, footer_note) VALUES (1, NULL, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), header_note = VALUES(header_note), footer_note = VALUES(footer_note), version = version + 1')
                ->execute([(string)($b['name'] ?? 'قالب پیش‌فرض تیکاما'), (string)($b['header_note'] ?? ''), (string)($b['footer_note'] ?? '')]);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)/ticket-preview\.pdf$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $evId = (int)$m[1];
        $ev = $pdo->query("SELECT e.*, c.name AS category_name, c.slug AS category_slug FROM events e JOIN categories c ON c.id = e.category_id WHERE e.id = {$evId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد.']);
        }
        $sess = $pdo->query("SELECT * FROM event_sessions WHERE event_id = {$evId} ORDER BY id ASC LIMIT 1")->fetch(PDO::FETCH_ASSOC) ?: [];
        $isFree = empty($ev['has_seat_map']) || (($sess['sale_type'] ?? '') === 'capacity');
        $sample = [[
            'id' => 0,
            'ticket_number' => '84920175',
            'ticket_code' => '84920175',
            'qr_token' => 'TKM8:84920175:' . $evId . ':' . ($sess['id'] ?? 1) . ':PREVIEW00000',
            'event_id' => $evId,
            'event_title' => $ev['title'],
            'category_name' => $ev['category_name'],
            'category_slug' => $ev['category_slug'],
            'venue_name' => $ev['venue_name'],
            'city' => $ev['city'],
            'venue_address' => $ev['address'],
            'pre_show_notice_html' => $ev['pre_show_notice_html'],
            'event_has_seat_map' => (int)$ev['has_seat_map'],
            'sale_type' => $sess['sale_type'] ?? 'seated',
            'session_date' => $sess['session_date'] ?? date('Y-m-d'),
            'jalali_date' => $sess['jalali_date'] ?? tikama_to_jalali_date(),
            'start_time' => $sess['start_time'] ?? '20:00',
            'row_label' => $isFree ? '—' : '۲',
            'seat_number' => $isFree ? '—' : '۱۲',
            'seat_label' => $isFree ? 'پذیرش آزاد' : '2-12',
        ]];
        $pdf = tikama_build_tickets_pdf_bytes($sample);
        tikama_stream_pdf_bytes($pdf, 'ticket-preview-' . $evId . '.pdf');
    }

    // =========================================================================
    // 10. ERROR LOGS (TELEMETRY & LOG VIEWER)
    // =========================================================================
    if ($method === 'GET' && $path === '/api/admin/error-logs') {
        tikama_require_super_admin($authUser);
        $src = trim((string)($_GET['source'] ?? ''));
        $lvl = trim((string)($_GET['level'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));
        $limit = min(200, max(10, (int)($_GET['limit'] ?? 100)));
        $where = [];
        $params = [];
        if ($src !== '' && $src !== 'all') {
            $where[] = 'source = ?';
            $params[] = $src;
        }
        if ($lvl !== '' && $lvl !== 'all') {
            $where[] = 'level = ?';
            $params[] = $lvl;
        }
        if ($search !== '') {
            $where[] = '(message LIKE ? OR path LIKE ? OR request_id LIKE ?)';
            $params[] = "%{$search}%";
            $params[] = "%{$search}%";
            $params[] = "%{$search}%";
        }
        $whereSql = !empty($where) ? ('WHERE ' . implode(' AND ', $where)) : '';
        $stmt = $pdo->prepare("SELECT * FROM error_logs {$whereSql} ORDER BY id DESC LIMIT {$limit}");
        $stmt->execute($params);
        $logs = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $summary = $pdo->query("SELECT source, level, COUNT(*) AS count FROM error_logs GROUP BY source, level")->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['logs' => $logs, 'summary' => $summary]);
    }

    if ($method === 'DELETE' && preg_match('#^/api/admin/error-logs/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $pdo->prepare('DELETE FROM error_logs WHERE id = ?')->execute([(int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'DELETE' && $path === '/api/admin/error-logs') {
        tikama_require_super_admin($authUser);
        $cnt = $pdo->exec('DELETE FROM error_logs');
        tikama_json_response(200, ['ok' => true, 'deleted' => $cnt]);
    }

    // =========================================================================
    // 11. AUDIENCE CONTACTS BANK (بانک مخاطبان و خروجی اکسل)
    // =========================================================================
    if ($method === 'GET' && $path === '/api/admin/contacts') {
        tikama_require_permission($authUser, 'manage_contacts');
        $search = trim((string)($_GET['search'] ?? ''));
        $dedupRaw = strtolower((string)($_GET['deduplicate'] ?? 'true'));
        $dedup = ($dedupRaw !== 'false' && $dedupRaw !== '0');
        $consentOnly = in_array(strtolower((string)($_GET['consentOnly'] ?? '')), ['true', '1'], true);
        $eventIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['eventIds'] ?? $_GET['eventId'] ?? ''))), fn ($v) => $v > 0));
        $sessionIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['sessionIds'] ?? $_GET['sessionId'] ?? ''))), fn ($v) => $v > 0));
        $limit = max(1, min(50000, (int)($_GET['limit'] ?? 250)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));

        $where = ['c.deleted_at IS NULL'];
        $params = [];
        if ($consentOnly) {
            $where[] = 'c.sms_consent = 1';
        }
        if ($search !== '') {
            $like = '%' . $search . '%';
            $ascii = '%' . tikama_digits_ascii($search) . '%';
            $where[] = '(c.first_name LIKE ? OR c.last_name LIKE ? OR c.full_name LIKE ? OR c.mobile LIKE ? OR c.mobile LIKE ? OR c.email LIKE ?)';
            array_push($params, $like, $like, $like, $like, $ascii, $like);
        }
        $sql = 'SELECT c.* FROM contacts c WHERE ' . implode(' AND ', $where) . ' ORDER BY c.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $contacts = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $linkStmt = $pdo->prepare('SELECT cel.event_id, cel.session_id, cel.relation_type, COALESCE(e.title, cel.event_title_snapshot, "") AS event_title, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS jalali_date FROM contact_event_links cel LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE cel.contact_id = ? ORDER BY cel.id DESC');
        $matchedUnique = [];
        $matchedRecordsCount = 0;
        $nonDedupOut = [];
        $uniqueMobileSet = [];

        foreach ($contacts as $c) {
            $linkStmt->execute([(int)$c['id']]);
            $rawLinks = $linkStmt->fetchAll(PDO::FETCH_ASSOC);
            $links = [];
            $seenScope = [];
            foreach ($rawLinks as $l) {
                if (!empty($sessionIds) && !in_array((int)$l['session_id'], $sessionIds, true)) {
                    continue;
                }
                if (!empty($eventIds) && empty($sessionIds) && !in_array((int)$l['event_id'], $eventIds, true)) {
                    continue;
                }
                $key = ((int)($l['event_id'] ?? 0)) . ':' . ((int)($l['session_id'] ?? 0));
                if (isset($seenScope[$key])) {
                    continue;
                }
                $seenScope[$key] = true;
                $links[] = [
                    'event_id' => $l['event_id'] !== null ? (int)$l['event_id'] : null,
                    'event_title' => (string)$l['event_title'],
                    'session_id' => $l['session_id'] !== null ? (int)$l['session_id'] : null,
                    'session_title' => (string)$l['session_title'],
                    'jalali_date' => (string)$l['jalali_date'],
                    'relation_type' => (string)($l['relation_type'] ?: 'purchase'),
                ];
            }
            if ((!empty($eventIds) || !empty($sessionIds)) && empty($links)) {
                continue;
            }
            $uniqueMobileSet[(string)$c['mobile']] = true;
            $matchedRecordsCount += max(1, count($links));
            $c['events'] = $links;
            $c['links'] = $links;
            $c['records_count'] = max(1, count($links));

            if ($dedup) {
                $matchedUnique[] = $c;
            } else {
                if (empty($links)) {
                    $clone = $c;
                    $clone['records_count'] = 1;
                    $clone['events'] = [];
                    $nonDedupOut[] = $clone;
                } else {
                    foreach ($links as $lk) {
                        $clone = $c;
                        $clone['records_count'] = 1;
                        $clone['event_id'] = $lk['event_id'];
                        $clone['event_title'] = $lk['event_title'];
                        $clone['session_id'] = $lk['session_id'];
                        $clone['session_title'] = $lk['session_title'];
                        $clone['jalali_date'] = $lk['jalali_date'];
                        $clone['relation_type'] = $lk['relation_type'];
                        $clone['events'] = [$lk];
                        $nonDedupOut[] = $clone;
                    }
                }
            }
        }

        $finalList = $dedup ? $matchedUnique : $nonDedupOut;
        $totalCount = count($finalList);
        $paged = array_slice($finalList, $offset, $limit);
        tikama_json_response(200, [
            'contacts' => $paged,
            'totalCount' => $totalCount,
            'uniqueMobileCount' => count($uniqueMobileSet),
            'filteredRecordCount' => $matchedRecordsCount,
            'deduplicated' => $dedup,
            'total' => $totalCount,
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/contacts') {
        tikama_require_permission($authUser, 'manage_contacts');
        $b = tikama_json_body();
        $mob = tikama_normalize_mobile((string)($b['mobile'] ?? ''));
        if ($mob === '') {
            tikama_json_response(400, ['error' => 'شماره موبایل معتبر ایران (۰۹xxxxxxxxx) الزامی است.']);
        }
        $cid = tikama_upsert_contact_link($pdo, [
            'first_name' => (string)($b['first_name'] ?? ''),
            'last_name' => (string)($b['last_name'] ?? ''),
            'full_name' => (string)($b['full_name'] ?? ''),
            'mobile' => $mob,
            'email' => (string)($b['email'] ?? ''),
            'sms_consent' => isset($b['sms_consent']) ? (bool)$b['sms_consent'] : true,
            'notes' => (string)($b['notes'] ?? ''),
            'source' => 'manual',
            'relation_type' => 'manual',
            'event_id' => !empty($b['event_id']) ? (int)$b['event_id'] : null,
            'session_id' => !empty($b['session_id']) ? (int)$b['session_id'] : null,
        ]);
        tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'contact_created', 'contact', $cid ?: 0);
        $cRow = $cid ? $pdo->query("SELECT * FROM contacts WHERE id = {$cid} LIMIT 1")->fetch(PDO::FETCH_ASSOC) : null;
        tikama_json_response(201, ['ok' => true, 'id' => $cid, 'contact' => $cRow]);
    }

    if (preg_match('#^/api/admin/contacts/(\d+)$#', $path, $m)) {
        tikama_require_permission($authUser, 'manage_contacts');
        $cid = (int)$m[1];
        if ($method === 'DELETE') {
            $pdo->prepare('UPDATE contacts SET deleted_at = NOW() WHERE id = ?')->execute([$cid]);
            tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'contact_deleted', 'contact', $cid);
            tikama_json_response(200, ['ok' => true]);
        }
        if ($method === 'PUT' || $method === 'PATCH') {
            $b = tikama_json_body();
            $sp = tikama_split_name((string)($b['full_name'] ?? ''), (string)($b['first_name'] ?? ''), (string)($b['last_name'] ?? ''));
            $pdo->prepare('UPDATE contacts SET first_name = COALESCE(NULLIF(?, ""), first_name), last_name = COALESCE(NULLIF(?, ""), last_name), full_name = COALESCE(NULLIF(?, ""), full_name), email = ?, sms_consent = ?, notes = ? WHERE id = ? AND deleted_at IS NULL')
                ->execute([$sp['first_name'], $sp['last_name'], $sp['full_name'], trim((string)($b['email'] ?? '')), isset($b['sms_consent']) ? (int)(bool)$b['sms_consent'] : 1, trim((string)($b['notes'] ?? '')), $cid]);
            $cRow = $pdo->query("SELECT * FROM contacts WHERE id = {$cid} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            tikama_json_response(200, ['ok' => true, 'contact' => $cRow]);
        }
    }

    if ($method === 'POST' && $path === '/api/admin/contacts/sync') {
        tikama_require_permission($authUser, 'manage_contacts');
        $synced = tikama_backfill_contacts($pdo);
        tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'contacts_backfill_sync', 'contacts', 0, $synced);
        tikama_json_response(200, array_merge(['ok' => true], $synced));
    }

    if ($method === 'GET' && ($path === '/api/admin/contacts/export.xlsx' || $path === '/api/admin/contacts/export-xlsx')) {
        tikama_require_permission($authUser, 'export_contacts');
        $mode = (($_GET['mode'] ?? 'unique_numbers') === 'with_records') ? 'with_records' : 'unique_numbers';
        $consentOnly = in_array(strtolower((string)($_GET['consentOnly'] ?? '')), ['true', '1'], true);
        $eventIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['eventIds'] ?? $_GET['eventId'] ?? ''))), fn ($v) => $v > 0));
        $sessionIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['sessionIds'] ?? $_GET['sessionId'] ?? ''))), fn ($v) => $v > 0));

        $whereExtra = $consentOnly ? ' AND c.sms_consent = 1 ' : '';
        $rows = [];
        if ($mode === 'with_records') {
            $sql = 'SELECT c.first_name, c.last_name, c.mobile, COALESCE(e.title, cel.event_title_snapshot, "") AS event_title, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS session_date, c.sms_consent, cel.event_id, cel.session_id FROM contacts c LEFT JOIN contact_event_links cel ON cel.contact_id = c.id LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE c.deleted_at IS NULL' . $whereExtra . ' ORDER BY c.id DESC, cel.id DESC';
            $all = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
            $idx = 1;
            foreach ($all as $r) {
                if (!empty($sessionIds) && !in_array((int)$r['session_id'], $sessionIds, true)) continue;
                if (!empty($eventIds) && empty($sessionIds) && !in_array((int)$r['event_id'], $eventIds, true)) continue;
                $rows[] = [
                    (string)$idx++,
                    (string)$r['first_name'],
                    (string)$r['last_name'],
                    (string)$r['mobile'],
                    (string)$r['event_title'],
                    (string)$r['session_title'],
                    (string)$r['session_date'],
                    (int)$r['sms_consent'] === 1 ? 'بله' : 'خیر',
                ];
            }
        } else {
            $all = $pdo->query('SELECT id, first_name, last_name, mobile, sms_consent FROM contacts c WHERE c.deleted_at IS NULL' . $whereExtra . ' ORDER BY id DESC')->fetchAll(PDO::FETCH_ASSOC);
            $lkStmt = $pdo->prepare('SELECT cel.event_id, cel.session_id, COALESCE(e.title, cel.event_title_snapshot, "") AS event_title, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS session_date FROM contact_event_links cel LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE cel.contact_id = ? ORDER BY cel.id DESC');
            $idx = 1;
            foreach ($all as $c) {
                $lkStmt->execute([(int)$c['id']]);
                $links = $lkStmt->fetchAll(PDO::FETCH_ASSOC);
                if (!empty($eventIds) || !empty($sessionIds)) {
                    $links = array_values(array_filter($links, fn ($l) => !empty($sessionIds) ? in_array((int)$l['session_id'], $sessionIds, true) : in_array((int)$l['event_id'], $eventIds, true)));
                    if (empty($links)) continue;
                }
                $firstLk = $links[0] ?? ['event_title' => '', 'session_title' => '', 'session_date' => ''];
                $rows[] = [
                    (string)$idx++,
                    (string)$c['first_name'],
                    (string)$c['last_name'],
                    (string)$c['mobile'],
                    (string)$firstLk['event_title'],
                    (string)$firstLk['session_title'],
                    (string)$firstLk['session_date'],
                    (int)$c['sms_consent'] === 1 ? 'بله' : 'خیر',
                ];
            }
        }
        $headers = ['ردیف', 'نام', 'نام خانوادگی', 'شماره موبایل', 'نام رویداد', 'عنوان سانس', 'تاریخ سانس (شمسی)', 'رضایت پیامک'];
        tikama_stream_xlsx('tikama-contacts-' . date('Ymd-His') . '.xlsx', 'مخاطبان تیکاما', $headers, $rows);
    }

    // =========================================================================
    // 12. BULK EVENT/SESSION SMS CAMPAIGNS (ارسال پیامک رویداد و سانس)
    // =========================================================================
    if ($method === 'GET' && $path === '/api/admin/sms-campaigns') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $rows = $pdo->query('SELECT sc.*, COALESCE(e.title, "") AS event_title, COALESCE(sg.name, "") AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id ORDER BY sc.id DESC LIMIT 100')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['campaigns' => $rows]);
    }

    if ($method === 'POST' && $path === '/api/admin/sms-campaigns/preview') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $b = tikama_json_body();
        $evId = (int)($b['eventId'] ?? $b['event_id'] ?? 0);
        if ($evId <= 0) {
            tikama_json_response(400, ['error' => 'انتخاب رویداد الزامی است.']);
        }
        $ev = $pdo->query("SELECT id, title, city, venue_name FROM events WHERE id = {$evId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            tikama_json_response(404, ['error' => 'رویداد انتخاب‌شده یافت نشد.']);
        }
        $sIdsRaw = array_values(array_filter(array_map('intval', (array)($b['sessionIds'] ?? $b['session_ids'] ?? [])), fn ($n) => $n > 0));
        $sessions = $pdo->query("SELECT id, title, jalali_date, start_time, status FROM event_sessions WHERE event_id = {$evId} ORDER BY session_date ASC, start_time ASC")->fetchAll(PDO::FETCH_ASSOC);
        $validSet = array_flip(array_map(fn ($s) => (int)$s['id'], $sessions));
        $selectedSessionIds = array_values(array_filter($sIdsRaw, fn ($id) => isset($validSet[$id])));
        $respectConsent = !array_key_exists('respectConsent', $b) || $b['respectConsent'] !== false;

        $sql = 'SELECT c.id, c.first_name, c.last_name, c.full_name, c.mobile, c.sms_consent, cel.session_id, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS jalali_date
                FROM contacts c
                JOIN contact_event_links cel ON cel.contact_id = c.id
                LEFT JOIN event_sessions es ON es.id = cel.session_id
                WHERE c.deleted_at IS NULL AND cel.event_id = ?';
        $params = [$evId];
        if (!empty($selectedSessionIds)) {
            $ph = implode(',', array_fill(0, count($selectedSessionIds), '?'));
            $sql .= " AND cel.session_id IN ({$ph})";
            $params = array_merge($params, $selectedSessionIds);
        }
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rawRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $byContact = [];
        $rawScopeSeen = [];
        foreach ($rawRows as $r) {
            $cid = (int)$r['id'];
            $sid = $r['session_id'] !== null ? (int)$r['session_id'] : null;
            $rawScopeSeen[$cid . ':' . ($sid ?? 0)] = true;
            if (!isset($byContact[$cid])) {
                $byContact[$cid] = [
                    'contact_id' => $cid,
                    'full_name' => (string)($r['full_name'] ?: trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? '')) ?: 'مخاطب'),
                    'first_name' => (string)($r['first_name'] ?? ''),
                    'last_name' => (string)($r['last_name'] ?? ''),
                    'mobile' => (string)$r['mobile'],
                    'sms_consent' => (int)$r['sms_consent'],
                    'sessions' => [],
                ];
            }
            if ($sid !== null || $r['session_title'] !== '') {
                $byContact[$cid]['sessions'][] = [
                    'session_id' => $sid,
                    'session_title' => (string)$r['session_title'],
                    'jalali_date' => (string)$r['jalali_date'],
                ];
            }
        }
        $uniqueMatched = array_values($byContact);
        $eligible = array_values(array_filter($uniqueMatched, fn ($c) => !$respectConsent || $c['sms_consent'] === 1));
        $skippedNoConsent = array_values(array_filter($uniqueMatched, fn ($c) => $respectConsent && $c['sms_consent'] !== 1));
        $smsStats = tikama_calculate_sms_stats((string)($b['messageBody'] ?? $b['message_body'] ?? ''));

        tikama_json_response(200, [
            'event' => $ev,
            'sessions' => $sessions,
            'selectedSessionIds' => $selectedSessionIds,
            'rawRecordsCount' => count($rawScopeSeen),
            'totalUniqueMatched' => count($uniqueMatched),
            'eligibleCount' => count($eligible),
            'skippedNoConsentCount' => count($skippedNoConsent),
            'recipientsPreview' => array_slice($eligible, 0, 500),
            'smsStats' => $smsStats,
        ]);
    }

    if ($method === 'POST' && $path === '/api/admin/sms-campaigns/test-send') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $b = tikama_json_body();
        $mob = tikama_normalize_mobile((string)($b['mobile'] ?? ''));
        $sendingType = (($b['sendingType'] ?? $b['sending_type'] ?? 'webservice') === 'pattern') ? 'pattern' : 'webservice';
        $patternCode = trim((string)($b['patternCode'] ?? $b['pattern_code'] ?? ''));
        $msg = trim((string)($b['messageBody'] ?? $b['message_body'] ?? ''));
        if ($mob === '') {
            tikama_json_response(400, ['error' => 'شماره موبایل تست معتبر (۱۱ رقم با ۰۹) وارد کنید.']);
        }
        if ($sendingType === 'pattern' && $patternCode === '') {
            tikama_json_response(400, ['error' => 'کد پترن برای ارسال پترن الزامی است.']);
        }
        if ($sendingType === 'webservice' && $msg === '') {
            tikama_json_response(400, ['error' => 'متن پیامک نمی‌تواند خالی باشد.']);
        }
        $evId = (int)($b['eventId'] ?? $b['event_id'] ?? 0);
        $evTitle = 'رویداد تیکاما';
        if ($evId > 0) {
            $evTitle = (string)($pdo->query("SELECT title FROM events WHERE id = {$evId} LIMIT 1")->fetchColumn() ?: $evTitle);
        }
        $sp = tikama_split_name((string)$authUser['full_name']);
        $vars = array_merge([
            'first_name' => $sp['first_name'] ?: 'مخاطب',
            'last_name' => $sp['last_name'],
            'full_name' => (string)$authUser['full_name'],
            'customer_name' => (string)$authUser['full_name'],
            'event_title' => $evTitle,
        ], is_array($b['patternParams'] ?? null) ? $b['patternParams'] : []);

        $res = tikama_send_sms_event($pdo, $env, 'bulk_campaign_test', $mob, $vars, $msg, [
            'gatewayId' => !empty($b['gatewayId']) ? (int)$b['gatewayId'] : null,
            'forceActive' => true,
            'sendingType' => $sendingType,
            'patternCodeOverride' => $patternCode !== '' ? $patternCode : null,
            'senderNumberOverride' => trim((string)($b['senderNumber'] ?? '')) ?: null,
        ]);
        tikama_json_response(200, array_merge($res, [
            'message' => !empty($res['liveSent'])
                ? 'پیامک تست با موفقیت به شماره شما ارسال شد.'
                : ((string)($res['providerResponse'] ?? $res['error'] ?? 'پیامک تست در صف / گزارش پنل ثبت شد.')),
        ]));
    }

    if ($method === 'POST' && $path === '/api/admin/sms-campaigns') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $b = tikama_json_body();
        if (($b['confirmed'] ?? false) !== true) {
            tikama_json_response(400, ['error' => 'تایید نهایی مدیر برای آغاز ارسال گروهی پیامک الزامی است.']);
        }
        $title = trim((string)($b['title'] ?? 'کمپین پیامکی تیکاما'));
        $evId = (int)($b['eventId'] ?? $b['event_id'] ?? 0);
        $sIds = array_values(array_filter(array_map('intval', (array)($b['sessionIds'] ?? $b['session_ids'] ?? [])), fn ($n) => $n > 0));
        $sendingType = (($b['sendingType'] ?? $b['sending_type'] ?? 'webservice') === 'pattern') ? 'pattern' : 'webservice';
        $patternCode = trim((string)($b['patternCode'] ?? $b['pattern_code'] ?? ''));
        $msg = trim((string)($b['messageBody'] ?? $b['message_body'] ?? ''));
        $gwId = (int)($b['gatewayId'] ?? $b['gateway_id'] ?? 0);
        $respectConsent = !array_key_exists('respectConsent', $b) || $b['respectConsent'] !== false;
        if ($evId <= 0) {
            tikama_json_response(400, ['error' => 'انتخاب رویداد الزامی است.']);
        }
        if ($sendingType === 'pattern' && $patternCode === '') {
            tikama_json_response(400, ['error' => 'کد پترن برای ارسال با الگو الزامی است.']);
        }
        if ($sendingType === 'webservice' && $msg === '') {
            tikama_json_response(400, ['error' => 'متن پیامک نمی‌تواند خالی باشد.']);
        }
        if ($gwId <= 0) {
            $gwId = (int)($pdo->query("SELECT id FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1")->fetchColumn() ?: 0);
        }
        if ($gwId <= 0) {
            tikama_json_response(400, ['error' => 'هیچ پنل پیامکی فعالی در تنظیمات یافت نشد. ابتدا پنل پیامک را تنظیم کنید.']);
        }
        $sql = 'SELECT c.id, c.full_name, c.mobile, c.sms_consent, MAX(cel.session_id) AS session_id FROM contacts c JOIN contact_event_links cel ON cel.contact_id = c.id WHERE c.deleted_at IS NULL AND cel.event_id = ?';
        $params = [$evId];
        if (!empty($sIds)) {
            $ph = implode(',', array_fill(0, count($sIds), '?'));
            $sql .= " AND cel.session_id IN ({$ph})";
            $params = array_merge($params, $sIds);
        }
        $sql .= ' GROUP BY c.id';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $all = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $eligibleCount = 0;
        $skipped = 0;
        foreach ($all as $r) {
            if ($respectConsent && (int)$r['sms_consent'] !== 1) {
                $skipped++;
            } else {
                $eligibleCount++;
            }
        }

        $pdo->beginTransaction();
        try {
            $ins = $pdo->prepare('INSERT INTO sms_campaigns (title, event_id, session_ids_json, gateway_id, sending_type, pattern_code, pattern_params_json, message_body, sender_number, total_recipients, queued_count, skipped_count, status, created_by_user_id, confirmed_by_user_id, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "queued", ?, ?, NOW())');
            $ins->execute([
                $title ?: 'کمپین پیامکی تیکاما',
                $evId,
                json_encode($sIds),
                $gwId,
                $sendingType,
                $patternCode,
                json_encode($b['patternParams'] ?? $b['pattern_params'] ?? new stdClass(), JSON_UNESCAPED_UNICODE),
                $msg,
                trim((string)($b['senderNumber'] ?? '')),
                count($all),
                $eligibleCount,
                $skipped,
                (int)$authUser['id'],
                (int)$authUser['id'],
            ]);
            $campId = (int)$pdo->lastInsertId();
            $insRec = $pdo->prepare('INSERT INTO sms_campaign_recipients (campaign_id, contact_id, mobile, full_name, event_id, session_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
            foreach ($all as $r) {
                $st = ($respectConsent && (int)$r['sms_consent'] !== 1) ? 'skipped_no_consent' : 'queued';
                $insRec->execute([$campId, (int)$r['id'], (string)$r['mobile'], (string)$r['full_name'], $evId, $r['session_id'] ? (int)$r['session_id'] : null, $st]);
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
                'user_id' => $authUser['id'] ?? null,
                'user_role' => $authUser['role'] ?? '',
                'message' => 'SMS campaign enqueue failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
            ]);
            tikama_json_response(500, ['error' => 'خطا در ثبت صف ارسال پیامک. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }

        // Dispatch initial batch synchronously in cPanel pure-PHP runtime
        tikama_dispatch_sms_campaign_batch($pdo, $env, $campId, 200);

        $cRow = $pdo->query("SELECT sc.*, COALESCE(e.title, '') AS event_title, COALESCE(sg.name, '') AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id WHERE sc.id = {$campId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $recRows = $pdo->query("SELECT * FROM sms_campaign_recipients WHERE campaign_id = {$campId} ORDER BY id ASC LIMIT 500")->fetchAll(PDO::FETCH_ASSOC);
        tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'sms_campaign_created', 'sms_campaign', $campId);
        tikama_json_response(201, ['ok' => true, 'campaign' => $cRow, 'recipients' => $recRows]);
    }

    if (preg_match('#^/api/admin/sms-campaigns/(\d+)$#', $path, $m) && $method === 'GET') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $cId = (int)$m[1];
        $cRow = $pdo->query("SELECT sc.*, COALESCE(e.title, '') AS event_title, COALESCE(sg.name, '') AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id WHERE sc.id = {$cId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$cRow) {
            tikama_json_response(404, ['error' => 'کمپین پیامکی یافت نشد.']);
        }
        $recRows = $pdo->query("SELECT * FROM sms_campaign_recipients WHERE campaign_id = {$cId} ORDER BY id ASC LIMIT 500")->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['campaign' => $cRow, 'recipients' => $recRows]);
    }

    if (preg_match('#^/api/admin/sms-campaigns/(\d+)/control$#', $path, $m) && $method === 'POST') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $cId = (int)$m[1];
        $b = tikama_json_body();
        $action = (($b['action'] ?? 'resume') === 'cancel') ? 'cancel' : 'resume';
        $newStatus = $action === 'cancel' ? 'cancelled' : 'queued';
        $pdo->prepare("UPDATE sms_campaigns SET status = ?, last_error = CASE WHEN ? = 'queued' THEN '' ELSE last_error END, next_retry_at = NULL WHERE id = ?")
            ->execute([$newStatus, $newStatus, $cId]);
        if ($action === 'resume') {
            tikama_dispatch_sms_campaign_batch($pdo, $env, $cId, 200);
        }
        $cRow = $pdo->query("SELECT sc.*, COALESCE(e.title, '') AS event_title, COALESCE(sg.name, '') AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id WHERE sc.id = {$cId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $recRows = $pdo->query("SELECT * FROM sms_campaign_recipients WHERE campaign_id = {$cId} ORDER BY id ASC LIMIT 500")->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'campaign' => $cRow, 'recipients' => $recRows]);
    }

    if (preg_match('#^/api/admin/sms-campaigns/(\d+)/refresh-delivery$#', $path, $m) && $method === 'POST') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $cId = (int)$m[1];
        $camp = $pdo->query("SELECT * FROM sms_campaigns WHERE id = {$cId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$camp) {
            tikama_json_response(404, ['error' => 'کمپین یافت نشد.']);
        }
        $gwRaw = !empty($camp['gateway_id']) ? $pdo->query('SELECT * FROM sms_gateways WHERE id = ' . (int)$camp['gateway_id'] . ' LIMIT 1')->fetch(PDO::FETCH_ASSOC) : null;
        $updated = 0;
        if ($gwRaw) {
            $gw = tikama_hydrate_sms_gateway($gwRaw, $env);
            $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
            if ($adapter) {
                $sentRecs = $pdo->query("SELECT * FROM sms_campaign_recipients WHERE campaign_id = {$cId} AND status = 'sent' AND provider_message_id != '' LIMIT 100")->fetchAll(PDO::FETCH_ASSOC);
                $upd = $pdo->prepare("UPDATE sms_campaign_recipients SET status = ?, delivery_status = ?, delivered_at = CASE WHEN ? = 'delivered' THEN NOW() ELSE delivered_at END WHERE id = ?");
                foreach ($sentRecs as $sr) {
                    $stRes = $adapter->getDeliveryStatus($gw, (string)$sr['provider_message_id'], (string)($sr['bulk_id'] ?? ''));
                    if (!empty($stRes['ok'])) {
                        $ds = strtolower((string)($stRes['delivery_status'] ?? ''));
                        $isDelivered = str_contains($ds, 'deliver') || $ds === '1' || $ds === 'sent_to_user';
                        $upd->execute([$isDelivered ? 'delivered' : 'sent', (string)($stRes['delivery_status'] ?? ''), $isDelivered ? 'delivered' : 'sent', (int)$sr['id']]);
                        $updated++;
                    }
                }
                $delivCnt = (int)$pdo->query("SELECT COUNT(*) FROM sms_campaign_recipients WHERE campaign_id = {$cId} AND status = 'delivered'")->fetchColumn();
                $pdo->prepare('UPDATE sms_campaigns SET delivered_count = ? WHERE id = ?')->execute([$delivCnt, $cId]);
            }
        }
        $cRow = $pdo->query("SELECT sc.*, COALESCE(e.title, '') AS event_title, COALESCE(sg.name, '') AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id WHERE sc.id = {$cId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['ok' => true, 'updated' => $updated, 'campaign' => $cRow]);
    }

    if (preg_match('#^/api/admin/sms-campaigns/(\d+)/recipients$#', $path, $m) && $method === 'GET') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $cId = (int)$m[1];
        $st = trim((string)($_GET['status'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));
        $where = ['campaign_id = ?'];
        $params = [$cId];
        if ($st !== '' && $st !== 'all') {
            $where[] = 'status = ?';
            $params[] = $st;
        }
        if ($search !== '') {
            $where[] = '(full_name LIKE ? OR mobile LIKE ?)';
            $params[] = "%{$search}%";
            $params[] = "%{$search}%";
        }
        $stmt = $pdo->prepare('SELECT * FROM sms_campaign_recipients WHERE ' . implode(' AND ', $where) . ' ORDER BY id ASC LIMIT 500');
        $stmt->execute($params);
        tikama_json_response(200, ['recipients' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'GET' && $path === '/api/admin/sms-stats') {
        tikama_require_permission($authUser, 'send_bulk_sms');
        $totalSent = (int)$pdo->query("SELECT COUNT(*) FROM sms_logs WHERE status = 'sent'")->fetchColumn();
        $totalFailed = (int)$pdo->query("SELECT COUNT(*) FROM sms_logs WHERE status = 'failed'")->fetchColumn();
        $activeCampaigns = (int)$pdo->query("SELECT COUNT(*) FROM sms_campaigns WHERE status IN ('queued', 'running')")->fetchColumn();
        tikama_json_response(200, ['totalSent' => $totalSent, 'totalFailed' => $totalFailed, 'activeCampaigns' => $activeCampaigns]);
    }

    // =========================================================================
    // 13. ORDERS, DISCOUNTS, CMS PAGES, USERS & REPORTS
    // =========================================================================
    if ($method === 'GET' && $path === '/api/admin/orders') {
        tikama_require_super_admin($authUser);
        $q = trim((string)($_GET['search'] ?? ''));
        $st = trim((string)($_GET['status'] ?? ''));
        $ch = trim((string)($_GET['channel'] ?? ''));
        $evId = (int)($_GET['eventId'] ?? 0);
        $where = [];
        $params = [];
        if ($q !== '') {
            $where[] = '(o.order_number LIKE ? OR o.buyer_name LIKE ? OR o.buyer_mobile LIKE ?)';
            $params[] = "%{$q}%"; $params[] = "%{$q}%"; $params[] = "%{$q}%";
        }
        if ($st !== '' && $st !== 'all') {
            $where[] = 'o.status = ?';
            $params[] = $st;
        }
        if ($ch !== '' && $ch !== 'all') {
            $where[] = 'o.channel = ?';
            $params[] = $ch;
        }
        if ($evId > 0) {
            $where[] = 'o.event_id = ?';
            $params[] = $evId;
        }
        $whereSql = !empty($where) ? ('WHERE ' . implode(' AND ', $where)) : '';
        $stmt = $pdo->prepare("SELECT o.*, e.title AS event_title, s.title AS session_title, s.jalali_date AS session_jalali FROM orders o LEFT JOIN events e ON e.id = o.event_id LEFT JOIN event_sessions s ON s.id = o.session_id {$whereSql} ORDER BY o.id DESC LIMIT 300");
        $stmt->execute($params);
        tikama_json_response(200, ['orders' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    }

    if ($method === 'POST' && preg_match('#^/api/admin/orders/(\d+)/refund$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $oId = (int)$m[1];
        $b = tikama_json_body();
        $actionType = (($b['action'] ?? '') === 'cancel') ? 'cancelled' : 'refunded';
        $note = trim((string)($b['note'] ?? ($actionType === 'refunded' ? 'استرداد وجه توسط مدیر اصلی' : 'لغو سفارش توسط مدیر اصلی')));

        $pdo->beginTransaction();
        try {
            $oStmt = $pdo->prepare('SELECT id, order_number, status, session_id, ticket_count, buyer_mobile FROM orders WHERE id = ? FOR UPDATE');
            $oStmt->execute([$oId]);
            $order = $oStmt->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                $pdo->rollBack();
                tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
            }
            if ($order['status'] === 'refunded' || $order['status'] === 'cancelled') {
                $pdo->rollBack();
                tikama_json_response(409, ['error' => 'این سفارش قبلاً لغو یا مسترد شده است.']);
            }

            $pdo->prepare('UPDATE orders SET status = ? WHERE id = ?')->execute([$actionType, $oId]);
            $pdo->prepare('INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, ?, ?, ?, ?)')
                ->execute([$oId, (string)$order['status'], $actionType, $note, (int)$authUser['id']]);
            $pdo->prepare('UPDATE tickets SET status = ? WHERE order_id = ?')->execute([$actionType, $oId]);
            $pdo->prepare("UPDATE hall_seats SET status = 'available', order_id = NULL WHERE order_id = ?")->execute([$oId]);
            if ($order['status'] === 'paid' || $order['status'] === 'completed') {
                $pdo->prepare("UPDATE event_sessions SET sold_count = GREATEST(0, CAST(sold_count AS SIGNED) - ?), status = 'on_sale' WHERE id = ?")
                    ->execute([(int)$order['ticket_count'], (int)$order['session_id']]);
                if (function_exists('tikama_reverse_loyalty_points')) {
                    tikama_reverse_loyalty_points($pdo, $oId, $note !== '' ? $note : 'بازگشت امتیاز به‌دلیل استرداد یا لغو سفارش', (int)$authUser['id']);
                }
            }
            $pdo->commit();
            tikama_send_sms_event($pdo, $env, 'order_refunded', (string)$order['buyer_mobile'], ['order_number' => (string)$order['order_number']]);
            tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], "order_{$actionType}", 'order', $oId, ['note' => $note]);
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
                'user_id' => $authUser['id'] ?? null,
                'user_role' => $authUser['role'] ?? '',
                'message' => 'Order refund failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
                'context' => ['order_id' => $oId],
            ]);
            tikama_json_response(500, ['error' => 'خطا در ثبت استرداد سفارش. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }
    }

    if ($method === 'GET' && $path === '/api/admin/discounts') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query(
            'SELECT d.*, e.title AS event_title, sr.rep_code
             FROM discounts d
             LEFT JOIN events e ON e.id = d.event_id
             LEFT JOIN sales_representatives sr ON sr.id = d.rep_id
             ORDER BY d.id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        $deRows = $pdo->query('SELECT de.discount_id, de.event_id, ev.title AS event_title FROM discount_events de JOIN events ev ON ev.id = de.event_id ORDER BY ev.id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $byDisc = [];
        foreach ($deRows as $dr) {
            $did = (int)$dr['discount_id'];
            $byDisc[$did]['ids'][] = (int)$dr['event_id'];
            $byDisc[$did]['titles'][] = (string)$dr['event_title'];
        }
        $discounts = array_map(static function (array $d) use ($byDisc): array {
            $did = (int)$d['id'];
            $mapped = $byDisc[$did] ?? null;
            $appliesAll = (int)($d['applies_to_all_events'] ?? 1) === 1;
            $evIds = $mapped ? $mapped['ids'] : (!empty($d['event_id']) && !$appliesAll ? [(int)$d['event_id']] : []);
            $evTitles = $mapped ? $mapped['titles'] : (!empty($d['event_title']) && !$appliesAll ? [(string)$d['event_title']] : []);
            $d['applies_to_all_events'] = $appliesAll ? 1 : 0;
            $d['max_discount_toman'] = max(0, (int)($d['max_discount_toman'] ?? 0));
            $d['event_ids'] = $appliesAll ? [] : $evIds;
            $d['event_titles'] = $appliesAll ? [] : $evTitles;
            return $d;
        }, $rows);
        tikama_json_response(200, ['discounts' => $discounts]);
    }

    if (($method === 'GET' || $method === 'POST') && $path === '/api/admin/discounts/generate-code') {
        tikama_require_super_admin($authUser);
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        $code = '';
        for ($attempt = 0; $attempt < 40; $attempt++) {
            $cand = '';
            for ($i = 0; $i < 6; $i++) {
                $cand .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            $chk = $pdo->prepare('SELECT 1 FROM discounts WHERE UPPER(code) = ? LIMIT 1');
            $chk->execute([strtoupper($cand)]);
            if (!$chk->fetch()) {
                $code = $cand;
                break;
            }
        }
        if ($code === '' || !preg_match('/^[A-Za-z0-9]{6}$/', $code)) {
            tikama_json_response(500, ['error' => 'امکان تولید کد تخفیف ۶ کاراکتری یکتا فراهم نشد.']);
        }
        tikama_json_response(200, ['code' => $code]);
    }

    if ($method === 'POST' && $path === '/api/admin/discounts') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $code = strtoupper(trim(tikama_digits_ascii((string)($b['code'] ?? ''))));
        $discType = (($b['type'] ?? 'percent') === 'fixed') ? 'fixed' : 'percent';
        $discVal = (int)round((float)tikama_digits_ascii((string)($b['value'] ?? '0')));
        if (strlen($code) < 2 || $discVal <= 0) {
            tikama_json_response(400, ['error' => 'کد تخفیف معتبر و مقدار مثبت الزامی است.']);
        }
        if ($discType === 'percent' && $discVal > 100) {
            tikama_json_response(400, ['error' => 'درصد تخفیف نمی‌تواند بیشتر از ۱۰۰ باشد.']);
        }
        $rawEvIds = is_array($b['event_ids'] ?? null)
            ? array_values(array_unique(array_filter(array_map('intval', $b['event_ids']), fn ($n) => $n > 0)))
            : (!empty($b['event_id']) ? [(int)$b['event_id']] : []);
        $appliesAll = array_key_exists('applies_to_all_events', $b) ? (bool)$b['applies_to_all_events'] : empty($rawEvIds);
        if (!$appliesAll && empty($rawEvIds)) {
            tikama_json_response(400, ['error' => 'حداقل یک رویداد انتخاب کنید یا گزینه «همه رویدادها» را فعال نمایید.']);
        }
        $maxUses = max(0, (int)tikama_digits_ascii((string)($b['max_uses'] ?? '0')));
        $maxDiscountToman = max(0, (int)tikama_digits_ascii((string)($b['max_discount_toman'] ?? '0')));
        $perCustLimit = max(0, (int)tikama_digits_ascii((string)($b['per_customer_limit'] ?? '0')));
        $isActive = (!array_key_exists('is_active', $b) || !empty($b['is_active'])) ? 1 : 0;
        $endsAt = !empty($b['ends_at']) ? (string)$b['ends_at'] : (!empty($b['expires_at']) ? (string)$b['expires_at'] : null);

        $pdo->beginTransaction();
        try {
            $pdo->prepare('INSERT INTO discounts (code, type, value, max_discount_toman, event_id, applies_to_all_events, rep_id, max_uses, per_customer_limit, starts_at, ends_at, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([
                    $code,
                    $discType,
                    $discVal,
                    $maxDiscountToman,
                    (!$appliesAll && count($rawEvIds) === 1) ? $rawEvIds[0] : null,
                    $appliesAll ? 1 : 0,
                    !empty($b['rep_id']) ? (int)$b['rep_id'] : null,
                    $maxUses,
                    $perCustLimit,
                    !empty($b['starts_at']) ? (string)$b['starts_at'] : null,
                    $endsAt,
                    $isActive,
                ]);
            $dId = (int)$pdo->lastInsertId();
            if (!$appliesAll && !empty($rawEvIds)) {
                $insDe = $pdo->prepare('INSERT IGNORE INTO discount_events (discount_id, event_id) VALUES (?, ?)');
                foreach ($rawEvIds as $eid) {
                    $insDe->execute([$dId, $eid]);
                }
            }
            $pdo->commit();
            tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'discount_created', 'discount', $dId);
            tikama_json_response(201, ['ok' => true, 'id' => $dId]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $sqlState = (string)$e->getCode();
            if ($sqlState === '23000') {
                tikama_json_response(409, ['error' => 'این کد تخفیف قبلاً ثبت شده است.']);
            }
            $reqId = tikama_request_id();
            tikama_write_error_log($pdo, [
                'source' => 'php_admin',
                'level' => 'error',
                'request_id' => $reqId,
                'status_code' => 500,
                'user_id' => $authUser['id'] ?? null,
                'user_role' => $authUser['role'] ?? '',
                'message' => 'Discount create failed: ' . $e->getMessage(),
                'stack' => $e->getTraceAsString(),
            ]);
            tikama_json_response(500, ['error' => 'خطا در ثبت کد تخفیف. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
        }
    }

    if (preg_match('#^/api/admin/discounts/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $dId = (int)$m[1];
        if ($method === 'DELETE') {
            $pdo->prepare('DELETE FROM discount_events WHERE discount_id = ?')->execute([$dId]);
            $pdo->prepare('DELETE FROM discounts WHERE id = ?')->execute([$dId]);
            tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'discount_deleted', 'discount', $dId);
            tikama_json_response(200, ['ok' => true]);
        }
        if ($method === 'PUT') {
            $existing = $pdo->query("SELECT * FROM discounts WHERE id = {$dId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            if (!$existing) {
                tikama_json_response(404, ['error' => 'کد تخفیف یافت نشد.']);
            }
            $b = tikama_json_body();
            if (count($b) === 1 && array_key_exists('is_active', $b)) {
                $nextActive = !empty($b['is_active']) ? 1 : 0;
                $pdo->prepare('UPDATE discounts SET is_active = ? WHERE id = ?')->execute([$nextActive, $dId]);
                tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'discount_toggle', 'discount', $dId, ['is_active' => $nextActive]);
                tikama_json_response(200, ['ok' => true, 'is_active' => $nextActive]);
            }
            $code = array_key_exists('code', $b) ? strtoupper(trim(tikama_digits_ascii((string)$b['code']))) : (string)$existing['code'];
            $discType = array_key_exists('type', $b) ? (($b['type'] === 'fixed') ? 'fixed' : 'percent') : (string)$existing['type'];
            $discVal = array_key_exists('value', $b) ? (int)round((float)tikama_digits_ascii((string)$b['value'])) : (int)$existing['value'];
            if (strlen($code) < 2 || $discVal <= 0) {
                tikama_json_response(400, ['error' => 'کد تخفیف معتبر و مقدار مثبت الزامی است.']);
            }
            if ($discType === 'percent' && $discVal > 100) {
                tikama_json_response(400, ['error' => 'درصد تخفیف نمی‌تواند بیشتر از ۱۰۰ باشد.']);
            }
            $rawEvIds = is_array($b['event_ids'] ?? null)
                ? array_values(array_unique(array_filter(array_map('intval', $b['event_ids']), fn ($n) => $n > 0)))
                : $pdo->query("SELECT event_id FROM discount_events WHERE discount_id = {$dId}")->fetchAll(PDO::FETCH_COLUMN);
            $appliesAll = array_key_exists('applies_to_all_events', $b) ? (bool)$b['applies_to_all_events'] : ((int)$existing['applies_to_all_events'] === 1);
            $endsAt = array_key_exists('ends_at', $b) ? ($b['ends_at'] ?: null) : (array_key_exists('expires_at', $b) ? ($b['expires_at'] ?: null) : $existing['ends_at']);
            $maxDiscountToman = array_key_exists('max_discount_toman', $b) ? max(0, (int)tikama_digits_ascii((string)$b['max_discount_toman'])) : max(0, (int)($existing['max_discount_toman'] ?? 0));
            $pdo->beginTransaction();
            try {
                $pdo->prepare('UPDATE discounts SET code = ?, type = ?, value = ?, max_discount_toman = ?, event_id = ?, applies_to_all_events = ?, max_uses = ?, per_customer_limit = ?, starts_at = ?, ends_at = ?, is_active = ? WHERE id = ?')
                    ->execute([
                        $code,
                        $discType,
                        $discVal,
                        $maxDiscountToman,
                        (!$appliesAll && count($rawEvIds) === 1) ? (int)$rawEvIds[0] : null,
                        $appliesAll ? 1 : 0,
                        array_key_exists('max_uses', $b) ? max(0, (int)tikama_digits_ascii((string)$b['max_uses'])) : (int)$existing['max_uses'],
                        array_key_exists('per_customer_limit', $b) ? max(0, (int)tikama_digits_ascii((string)$b['per_customer_limit'])) : (int)$existing['per_customer_limit'],
                        array_key_exists('starts_at', $b) ? ($b['starts_at'] ?: null) : $existing['starts_at'],
                        $endsAt,
                        array_key_exists('is_active', $b) ? (!empty($b['is_active']) ? 1 : 0) : (int)$existing['is_active'],
                        $dId,
                    ]);
                if (array_key_exists('applies_to_all_events', $b) || is_array($b['event_ids'] ?? null)) {
                    $pdo->prepare('DELETE FROM discount_events WHERE discount_id = ?')->execute([$dId]);
                    if (!$appliesAll && !empty($rawEvIds)) {
                        $insDe = $pdo->prepare('INSERT IGNORE INTO discount_events (discount_id, event_id) VALUES (?, ?)');
                        foreach ($rawEvIds as $eid) {
                            $insDe->execute([$dId, (int)$eid]);
                        }
                    }
                }
                $pdo->commit();
                tikama_json_response(200, ['ok' => true]);
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                $sqlState = (string)$e->getCode();
                if ($sqlState === '23000') {
                    tikama_json_response(409, ['error' => 'کد تخفیف تکراری است.']);
                }
                $reqId = tikama_request_id();
                tikama_write_error_log($pdo, [
                    'source' => 'php_admin',
                    'level' => 'error',
                    'request_id' => $reqId,
                    'status_code' => 500,
                    'user_id' => $authUser['id'] ?? null,
                    'user_role' => $authUser['role'] ?? '',
                    'message' => 'Discount update failed: ' . $e->getMessage(),
                    'stack' => $e->getTraceAsString(),
                ]);
                tikama_json_response(500, ['error' => 'خطا در به‌روزرسانی کد تخفیف. شناسه پیگیری: ' . $reqId, 'requestId' => $reqId]);
            }
        }
    }

    if ($method === 'GET' && $path === '/api/admin/cms') {
        tikama_require_super_admin($authUser);
        tikama_json_response(200, [
            'pages' => $pdo->query('SELECT * FROM cms_pages ORDER BY id DESC')->fetchAll(PDO::FETCH_ASSOC),
            'menus' => $pdo->query('SELECT * FROM header_menus ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC),
            'sections' => $pdo->query('SELECT * FROM homepage_sections ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC),
        ]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/cms/pages/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $pdo->prepare('UPDATE cms_pages SET title = ?, content = ?, seo_description = ?, is_published = ?, updated_at = NOW() WHERE id = ?')
            ->execute([(string)($b['title'] ?? ''), tikama_sanitize_html((string)($b['content'] ?? $b['body'] ?? '')), (string)($b['seo_description'] ?? $b['meta_description'] ?? ''), !empty($b['is_published']) ? 1 : 0, (int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'GET' && $path === '/api/admin/users') {
        tikama_require_super_admin($authUser);
        $users = $pdo->query(
            'SELECT u.id, u.full_name, u.first_name, u.last_name, u.username, u.mobile, u.email, u.role, u.is_active, u.last_login_at, u.created_at,
                    (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count
             FROM users u
             WHERE NOT EXISTS (SELECT 1 FROM sales_representatives sr WHERE sr.user_id = u.id AND sr.deleted_at IS NOT NULL)
             ORDER BY u.id DESC LIMIT 300'
        )->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['users' => $users]);
    }

    if ($method === 'PUT' && preg_match('#^/api/admin/users/(\d+)/toggle$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $uId = (int)$m[1];
        if ($uId === (int)$authUser['id']) {
            tikama_json_response(400, ['error' => 'امکان غیرفعال کردن حساب مدیر اصلی فعلی وجود ندارد.']);
        }
        $uRow = $pdo->query("SELECT id, role, is_active FROM users WHERE id = {$uId} LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        if (!$uRow) {
            tikama_json_response(404, ['error' => 'کاربر یافت نشد.']);
        }
        if ($uRow['role'] === 'sales_rep') {
            $delRep = $pdo->query("SELECT id FROM sales_representatives WHERE user_id = {$uId} AND deleted_at IS NOT NULL LIMIT 1")->fetch(PDO::FETCH_ASSOC);
            if ($delRep) {
                tikama_json_response(400, ['error' => 'این حساب نماینده به‌صورت دائمی حذف شده و قابل فعال‌سازی مجدد نیست.']);
            }
        }
        $next = (int)$uRow['is_active'] ? 0 : 1;
        $pdo->prepare('UPDATE users SET is_active = ? WHERE id = ?')->execute([$next, $uId]);
        if ($uRow['role'] === 'sales_rep') {
            $pdo->prepare('UPDATE sales_representatives SET is_active = ? WHERE user_id = ? AND deleted_at IS NULL')->execute([$next, $uId]);
        }
        tikama_audit_log($pdo, (int)$authUser['id'], (string)$authUser['full_name'], 'user_status_toggled', 'user', $uId, ['is_active' => $next]);
        tikama_json_response(200, ['ok' => true, 'is_active' => $next]);
    }

    if ($method === 'GET' && $path === '/api/admin/reports') {
        tikama_require_super_admin($authUser);
        $byEvent = $pdo->query(
            "SELECT e.id, e.title, e.city, COUNT(o.id) AS orders,
                    COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.ticket_count ELSE 0 END), 0) AS tickets_sold,
                    COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.total_toman ELSE 0 END), 0) AS revenue_toman,
                    COALESCE(SUM(CASE WHEN o.status = 'refunded' THEN o.total_toman ELSE 0 END), 0) AS refunded_toman,
                    (SELECT COALESCE(SUM(CAST(s.capacity AS SIGNED) - CAST(s.sold_count AS SIGNED)), 0) FROM event_sessions s WHERE s.event_id = e.id) AS remaining_capacity
             FROM events e LEFT JOIN orders o ON o.event_id = e.id
             GROUP BY e.id ORDER BY revenue_toman DESC"
        )->fetchAll(PDO::FETCH_ASSOC);
        $auditLogs = $pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['byEvent' => $byEvent, 'auditLogs' => $auditLogs]);
    }

    if ($method === 'GET' && $path === '/api/admin/system/release') {
        tikama_require_super_admin($authUser);
        $cfg = tikama_get_system_config($pdo);
        $backups = $pdo->query('SELECT * FROM system_backups ORDER BY id DESC LIMIT 20')->fetchAll(PDO::FETCH_ASSOC);
        $zipFile = tikama_root_dir() . '/release/TIKAMA-INSTALLER.zip';
        tikama_json_response(200, [
            'version' => $cfg['app_version'] ?? TIKAMA_APP_VERSION,
            'schemaVersion' => $cfg['schema_version'] ?? TIKAMA_SCHEMA_VERSION,
            'backups' => $backups,
            'zipExists' => is_file($zipFile),
            'zipSize' => is_file($zipFile) ? (int)filesize($zipFile) : 0,
        ]);
    }

    return false;
}

