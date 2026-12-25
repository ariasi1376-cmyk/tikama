<?php
/**
 * TIKAMA | تیکاما — Public Storefront, Catalog, Sessions, Seats, Reviews, CMS & Client Error Routes
 */
declare(strict_types=1);

function tikama_handle_public_routes(
    PDO $pdo,
    array $env,
    string $method,
    string $path,
    ?array $authUser
): bool {
    // 1. Health & System Status
    if ($method === 'GET' && $path === '/api/health') {
        $pdo->query('SELECT 1')->fetchColumn();
        tikama_json_response(200, [
            'ok' => true,
            'runtime' => 'php-8.2-mariadb',
            'version' => TIKAMA_APP_VERSION,
            'schemaVersion' => TIKAMA_SCHEMA_VERSION,
        ]);
    }

    if ($method === 'GET' && $path === '/api/system/status') {
        $adminCnt = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE role = \'super_admin\' AND is_active = 1')->fetchColumn();
        $evCnt = (int)$pdo->query('SELECT COUNT(*) FROM events')->fetchColumn();
        tikama_json_response(200, [
            'ok' => true,
            'installed' => $adminCnt > 0,
            'needsSuperAdminSetup' => $adminCnt === 0,
            'eventsCount' => $evCnt,
            'version' => TIKAMA_APP_VERSION,
            'schemaVersion' => TIKAMA_SCHEMA_VERSION,
            'runtime' => 'php',
        ]);
    }

    // 2. Brand, Header Menus, Sections, Public Settings, Banners, Intro
    if ($method === 'GET' && $path === '/api/brand') {
        $brand = tikama_get_brand($pdo);
        $menus = $pdo->query('SELECT * FROM header_menus WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $sections = $pdo->query('SELECT * FROM homepage_sections ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['brand' => $brand, 'menus' => $menus, 'sections' => $sections]);
    }

    if ($method === 'GET' && $path === '/api/settings/public') {
        $cfg = tikama_get_system_config($pdo);
        $nowMs = tikama_tehran_now_ms();
        tikama_json_response(200, [
            'serverNowIso' => gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000),
            'serverNowMs' => $nowMs,
            'siteName' => $cfg['site_name'] ?? 'TIKAMA | تیکاما',
            'site_url' => $cfg['site_url'] ?? '',
            'currencyLabel' => $cfg['currency_label'] ?? 'تومان',
            'pre_payment_warning_text' => $cfg['pre_payment_warning_text'] ?? "بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.",
            'seatColors' => [
                'available' => $cfg['seat_color_available'] ?? '#10B981',
                'selected' => $cfg['seat_color_selected'] ?? '#3B6BFF',
                'sold' => $cfg['seat_color_sold'] ?? '#475569',
                'blocked' => $cfg['seat_color_blocked'] ?? '#F59E0B',
                'guest' => $cfg['seat_color_guest'] ?? '#8B5CF6',
            ],
            'bestsellers' => [
                'enabled' => ($cfg['bestsellers_enabled'] ?? '1') !== '0',
                'limit' => min(10, max(1, (int)($cfg['bestsellers_limit'] ?? 10))),
                'mode' => ($cfg['bestsellers_mode'] ?? 'events') === 'sessions' ? 'sessions' : 'events',
            ],
            'showcaseTabs' => [
                'all' => ($cfg['showcase_tab_all'] ?? '1') !== '0',
                'featured' => ($cfg['showcase_tab_featured'] ?? '1') !== '0',
                'popular' => ($cfg['showcase_tab_popular'] ?? '1') !== '0',
                'special' => ($cfg['showcase_tab_special'] ?? '1') !== '0',
            ],
            'enamadConfig' => [
                'enabled' => ($cfg['enamad_enabled'] ?? '0') === '1' && trim((string)($cfg['enamad_code'] ?? '')) !== '',
                'code' => ($cfg['enamad_enabled'] ?? '0') === '1' ? trim((string)($cfg['enamad_code'] ?? '')) : '',
            ],
        ]);
    }

    if ($method === 'GET' && $path === '/api/banners/active') {
        $rows = $pdo->query(
            'SELECT hb.*, e.title AS event_title, e.slug AS event_slug
             FROM hero_banners hb
             LEFT JOIN events e ON e.id = hb.event_id
             WHERE hb.is_active = 1
               AND (hb.starts_at IS NULL OR hb.starts_at <= NOW())
               AND (hb.ends_at IS NULL OR hb.ends_at >= NOW())
             ORDER BY hb.sort_order ASC, hb.id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        $serialized = array_map(static function (array $row): array {
            $ser = tikama_serialize_hero_banner($row);
            $ser['event_title'] = (string)($row['event_title'] ?? '');
            $ser['event_slug'] = (string)($row['event_slug'] ?? '');
            return $ser;
        }, $rows);
        tikama_json_response(200, ['banners' => $serialized]);
    }

    if ($method === 'GET' && $path === '/api/homepage-intro') {
        $intro = $pdo->query('SELECT * FROM homepage_intro_settings WHERE id = 1 LIMIT 1')->fetch(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['intro' => $intro ?: ['id' => 1, 'is_active' => 1, 'title' => 'تیکاما؛ بلیت تجربه‌های تازه', 'search_enabled' => 1]]);
    }

    if ($method === 'GET' && $path === '/api/bestsellers') {
        tikama_sync_archive_states($pdo);
        $cfg = tikama_get_system_config($pdo);
        $enabled = ($cfg['bestsellers_enabled'] ?? '1') !== '0';
        $limit = min(10, max(1, (int)($cfg['bestsellers_limit'] ?? 10)));
        $mode = ($cfg['bestsellers_mode'] ?? 'events') === 'sessions' ? 'sessions' : 'events';
        if (!$enabled) {
            tikama_json_response(200, ['enabled' => false, 'mode' => $mode, 'items' => []]);
        }

        $nowMs = tikama_tehran_now_ms();
        $serverNowIso = gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000);
        if ($mode === 'sessions') {
            $stmt = $pdo->prepare(
                'SELECT s.id AS session_id, s.title AS session_title, s.session_date, s.jalali_date, s.start_time,
                        e.id AS event_id, e.title AS event_title, e.slug AS event_slug,
                        COALESCE(NULLIF(e.poster_image, \'\'), e.cover_image) AS cover_image, e.city, e.venue_name,
                        COUNT(t.id) AS online_tickets_sold
                 FROM tickets t
                 JOIN orders o ON o.id = t.order_id
                 JOIN event_sessions s ON s.id = t.session_id
                 JOIN events e ON e.id = t.event_id
                 JOIN categories c ON c.id = e.category_id
                 WHERE t.deleted_at IS NULL
                   AND t.status IN (\'valid\', \'used\')
                   AND o.channel = \'online\'
                   AND o.payment_method = \'online_gateway\'
                   AND o.status IN (\'paid\', \'completed\')
                   AND o.is_guest = 0
                   AND t.is_guest = 0
                   AND e.sale_status != \'draft\'
                   AND e.is_archived = 0
                   AND COALESCE(e.exclude_from_bestsellers, 0) = 0
                   AND s.access_status = \'public\'
                   AND s.status != \'cancelled\'
                 GROUP BY s.id
                 HAVING online_tickets_sold > 0
                 ORDER BY online_tickets_sold DESC, s.id DESC'
            );
            $stmt->execute();
            $filteredItems = array_slice(
                array_values(array_filter(
                    $stmt->fetchAll(PDO::FETCH_ASSOC),
                    static fn (array $row): bool => !tikama_is_session_started($row, $nowMs)
                )),
                0,
                $limit
            );
            tikama_json_response(200, [
                'enabled' => true,
                'mode' => 'sessions',
                'server_now_iso' => $serverNowIso,
                'server_now_ms' => $nowMs,
                'items' => $filteredItems,
            ]);
        }

        $stmt = $pdo->prepare(
            'SELECT e.id, e.title, e.slug, COALESCE(NULLIF(e.poster_image, \'\'), e.cover_image) AS cover_image,
                    e.poster_image, e.city, e.venue_name, e.jalali_date_label, e.sale_status, e.is_featured,
                    e.is_bestseller, e.is_special_offer, e.base_price_toman, c.name AS category_name, c.slug AS category_slug,
                    COUNT(t.id) AS online_tickets_sold
             FROM tickets t
             JOIN orders o ON o.id = t.order_id
             JOIN events e ON e.id = t.event_id
             JOIN categories c ON c.id = e.category_id
             WHERE t.deleted_at IS NULL
               AND t.status IN (\'valid\', \'used\')
               AND o.channel = \'online\'
               AND o.payment_method = \'online_gateway\'
               AND o.status IN (\'paid\', \'completed\')
               AND o.is_guest = 0
               AND t.is_guest = 0
               AND e.sale_status != \'draft\'
               AND e.is_archived = 0
               AND COALESCE(e.exclude_from_bestsellers, 0) = 0
             GROUP BY e.id
             HAVING online_tickets_sold > 0
             ORDER BY online_tickets_sold DESC, e.id DESC
             LIMIT ?'
        );
        $stmt->execute([$limit]);
        $bsEvents = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $sLookup = $pdo->prepare('SELECT session_date, start_time, jalali_date, price_toman, capacity, sold_count, guest_count, online_sale_status FROM event_sessions WHERE event_id = ? AND access_status = \'public\' AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC');
        foreach ($bsEvents as &$be) {
            $sLookup->execute([(int)$be['id']]);
            $future = array_values(array_filter(
                $sLookup->fetchAll(PDO::FETCH_ASSOC),
                static fn (array $sr): bool => !tikama_is_session_started($sr, $nowMs)
            ));
            $minP = null;
            $rem = 0;
            foreach ($future as $sr) {
                $p = (int)($sr['price_toman'] ?? 0);
                if ($minP === null || $p < $minP) $minP = $p;
                $rem += max(0, (int)($sr['capacity'] ?? 0) - (int)($sr['sold_count'] ?? 0) - (int)($sr['guest_count'] ?? 0));
            }
            $be['min_price_toman'] = $minP ?? (int)($be['base_price_toman'] ?? 0);
            $be['remaining_seats'] = $rem;
            $be['next_session_label'] = !empty($future) ? ($future[0]['jalali_date'] . ' · ' . $future[0]['start_time']) : '';
        }
        unset($be);
        tikama_json_response(200, [
            'enabled' => true,
            'mode' => 'events',
            'server_now_iso' => $serverNowIso,
            'server_now_ms' => $nowMs,
            'items' => $bsEvents,
        ]);
    }

    // 3. Catalog, Search, Archive, Single Event & Reviews
    if ($method === 'GET' && $path === '/api/events') {
        tikama_sync_archive_states($pdo);
        $events = $pdo->query(
            'SELECT e.id, e.title, e.slug, e.city, e.venue_name, e.sale_status, e.is_archived,
                    c.name AS category_name, c.slug AS category_slug
             FROM events e
             JOIN categories c ON c.id = e.category_id
             WHERE e.sale_status != \'draft\'
             ORDER BY e.is_archived ASC, e.id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['events' => $events]);
    }

    if ($method === 'GET' && $path === '/api/catalog') {
        tikama_sync_archive_states($pdo);
        $catSlug = trim((string)($_GET['category'] ?? ''));
        $city = trim((string)($_GET['city'] ?? ''));
        $search = trim((string)($_GET['search'] ?? ''));
        $showArchived = ($_GET['archived'] ?? '') === '1';

        $where = ['e.sale_status != \'draft\''];
        $params = [];
        if (!$showArchived) {
            $where[] = 'e.is_archived = 0';
        }
        if ($catSlug !== '' && $catSlug !== 'all') {
            $where[] = 'c.slug = ?';
            $params[] = $catSlug;
        }
        if ($city !== '' && $city !== 'all') {
            $where[] = 'e.city = ?';
            $params[] = $city;
        }
        if ($search !== '') {
            $where[] = '(e.title LIKE ? OR e.venue_name LIKE ? OR e.organizer LIKE ? OR e.city LIKE ?)';
            $like = '%' . $search . '%';
            array_push($params, $like, $like, $like, $like);
        }

        $nowMs = tikama_tehran_now_ms();
        $serverNowIso = gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000);
        $sql = 'SELECT e.*, c.name AS category_name, c.slug AS category_slug
                FROM events e
                JOIN categories c ON c.id = e.category_id
                WHERE ' . implode(' AND ', $where) . '
                ORDER BY e.is_featured DESC, e.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $events = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $sLookup = $pdo->prepare('SELECT session_date, start_time, jalali_date, price_toman, capacity, sold_count, guest_count, online_sale_status FROM event_sessions WHERE event_id = ? AND access_status = \'public\' AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC');
        foreach ($events as &$ce) {
            $sLookup->execute([(int)$ce['id']]);
            $future = array_values(array_filter(
                $sLookup->fetchAll(PDO::FETCH_ASSOC),
                static fn (array $sr): bool => !tikama_is_session_started($sr, $nowMs)
            ));
            $rem = 0;
            $activeCnt = 0;
            $minP = null;
            foreach ($future as $sr) {
                $ost = (string)($sr['online_sale_status'] ?? 'active');
                if ($ost !== 'disabled') $activeCnt++;
                if ($ost !== 'disabled' && $ost !== 'paused') {
                    $rem += max(0, (int)($sr['capacity'] ?? 0) - (int)($sr['sold_count'] ?? 0) - (int)($sr['guest_count'] ?? 0));
                }
                $p = (int)($sr['price_toman'] ?? 0);
                if ($minP === null || $p < $minP) $minP = $p;
            }
            $ce['active_sessions_count'] = $activeCnt;
            $ce['remaining_seats'] = $rem;
            $ce['remaining_capacity'] = $rem;
            $ce['min_price_toman'] = $minP ?? (int)($ce['base_price_toman'] ?? 0);
            $ce['last_session_jalali'] = !empty($future) ? (string)$future[count($future) - 1]['jalali_date'] : '';
        }
        unset($ce);

        $categories = $pdo->query('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        $archivePreview = $pdo->query(
            'SELECT e.id, e.title, e.slug, e.cover_image, e.poster_image, e.city, e.venue_name, e.jalali_date_label,
                    c.name AS category_name, c.slug AS category_slug
             FROM events e
             JOIN categories c ON c.id = e.category_id
             WHERE e.is_archived = 1 AND e.sale_status != \'draft\'
             ORDER BY e.end_date DESC, e.id DESC LIMIT 6'
        )->fetchAll(PDO::FETCH_ASSOC);
        $archiveTotalCount = (int)$pdo->query('SELECT COUNT(*) FROM events WHERE is_archived = 1 AND sale_status != \'draft\'')->fetchColumn();
        $citiesRows = $pdo->query('SELECT city, COUNT(*) AS count FROM events WHERE sale_status != \'draft\' AND is_archived = 0 GROUP BY city ORDER BY count DESC')->fetchAll(PDO::FETCH_ASSOC);
        $orgRows = $pdo->query('SELECT organizer, COUNT(*) AS event_count FROM events WHERE sale_status != \'draft\' AND organizer != \'\' GROUP BY organizer ORDER BY event_count DESC LIMIT 12')->fetchAll(PDO::FETCH_ASSOC);
        $cmsPages = $pdo->query('SELECT slug, title, page_type FROM cms_pages WHERE is_published = 1')->fetchAll(PDO::FETCH_ASSOC);

        tikama_json_response(200, [
            'server_now_iso' => $serverNowIso,
            'server_now_ms' => $nowMs,
            'categories' => $categories,
            'events' => $events,
            'archivePreview' => $archivePreview,
            'archiveTotalCount' => $archiveTotalCount,
            'cities' => $citiesRows,
            'organizers' => $orgRows,
            'cmsPages' => $cmsPages,
        ]);
    }

    if ($method === 'GET' && $path === '/api/events/search') {
        tikama_sync_archive_states($pdo);
        $q = trim((string)($_GET['q'] ?? ''));
        $cat = trim((string)($_GET['category'] ?? ''));
        $city = trim((string)($_GET['city'] ?? ''));
        $includeArchive = ($_GET['includeArchive'] ?? '') === '1';

        $where = ['e.sale_status != \'draft\''];
        $params = [];
        if (!$includeArchive) {
            $where[] = 'e.is_archived = 0';
        }
        if ($cat !== '' && $cat !== 'all') {
            $where[] = 'c.slug = ?';
            $params[] = $cat;
        }
        if ($city !== '' && $city !== 'all') {
            $where[] = 'e.city = ?';
            $params[] = $city;
        }
        if ($q !== '') {
            $where[] = '(e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR e.organizer LIKE ? OR e.artists LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, $like, $like, $like);
        }

        $nowMs = tikama_tehran_now_ms();
        $serverNowIso = gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000);
        $stmt = $pdo->prepare(
            'SELECT e.*, c.name AS category_name, c.slug AS category_slug
             FROM events e
             JOIN categories c ON c.id = e.category_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY e.is_archived ASC, e.is_featured DESC, e.id DESC LIMIT 50'
        );
        $stmt->execute($params);
        $searchItems = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $sLookup = $pdo->prepare('SELECT session_date, start_time, jalali_date, price_toman, capacity, sold_count, guest_count, online_sale_status FROM event_sessions WHERE event_id = ? AND access_status = \'public\' AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC');
        foreach ($searchItems as &$si) {
            $sLookup->execute([(int)$si['id']]);
            $future = array_values(array_filter(
                $sLookup->fetchAll(PDO::FETCH_ASSOC),
                static fn (array $sr): bool => !tikama_is_session_started($sr, $nowMs)
            ));
            $rem = 0;
            $activeCnt = 0;
            $minP = null;
            foreach ($future as $sr) {
                $ost = (string)($sr['online_sale_status'] ?? 'active');
                if ($ost !== 'disabled') $activeCnt++;
                if ($ost !== 'disabled' && $ost !== 'paused') {
                    $rem += max(0, (int)($sr['capacity'] ?? 0) - (int)($sr['sold_count'] ?? 0) - (int)($sr['guest_count'] ?? 0));
                }
                $p = (int)($sr['price_toman'] ?? 0);
                if ($minP === null || $p < $minP) $minP = $p;
            }
            $si['active_sessions_count'] = $activeCnt;
            $si['remaining_seats'] = $rem;
            $si['min_price_toman'] = $minP ?? (int)($si['base_price_toman'] ?? 0);
            $si['last_session_jalali'] = $includeArchive ? (string)($si['last_session_jalali'] ?? '') : (!empty($future) ? (string)$future[count($future) - 1]['jalali_date'] : '');
        }
        unset($si);
        tikama_json_response(200, [
            'server_now_iso' => $serverNowIso,
            'server_now_ms' => $nowMs,
            'items' => $searchItems,
        ]);
    }

    if ($method === 'GET' && $path === '/api/events/archive') {
        tikama_sync_archive_states($pdo);
        $q = trim((string)($_GET['q'] ?? ''));
        $cat = trim((string)($_GET['category'] ?? ''));
        $city = trim((string)($_GET['city'] ?? ''));
        $page = max(1, (int)($_GET['page'] ?? 1));
        $pageSize = min(48, max(6, (int)($_GET['pageSize'] ?? 12)));
        $offset = ($page - 1) * $pageSize;

        $where = ['e.is_archived = 1', 'e.sale_status != \'draft\''];
        $params = [];
        if ($cat !== '' && $cat !== 'all') {
            $where[] = 'c.slug = ?';
            $params[] = $cat;
        }
        if ($city !== '' && $city !== 'all') {
            $where[] = 'e.city = ?';
            $params[] = $city;
        }
        if ($q !== '') {
            $where[] = '(e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR e.organizer LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, $like, $like);
        }
        $whereSql = implode(' AND ', $where);
        $cStmt = $pdo->prepare("SELECT COUNT(*) FROM events e JOIN categories c ON c.id = e.category_id WHERE {$whereSql}");
        $cStmt->execute($params);
        $total = (int)$cStmt->fetchColumn();

        $iStmt = $pdo->prepare(
            "SELECT e.*, c.name AS category_name, c.slug AS category_slug
             FROM events e
             JOIN categories c ON c.id = e.category_id
             WHERE {$whereSql}
             ORDER BY e.end_date DESC, e.id DESC
             LIMIT ? OFFSET ?"
        );
        $iStmt->execute(array_merge($params, [$pageSize, $offset]));

        $categories = $pdo->query('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC')->fetchAll(PDO::FETCH_ASSOC);
        $cities = $pdo->query('SELECT DISTINCT city FROM events WHERE is_archived = 1 AND sale_status != \'draft\' AND city != \'\' ORDER BY city ASC')->fetchAll(PDO::FETCH_COLUMN);

        tikama_json_response(200, [
            'items' => $iStmt->fetchAll(PDO::FETCH_ASSOC),
            'total' => $total,
            'page' => $page,
            'pageSize' => $pageSize,
            'categories' => $categories,
            'cities' => $cities,
        ]);
    }

    if ($method === 'GET' && preg_match('#^/api/events/([^/]+)$#', $path, $m)) {
        tikama_sync_archive_states($pdo);
        $idOrSlug = urldecode($m[1]);
        $stmt = ctype_digit($idOrSlug)
            ? $pdo->prepare('SELECT e.*, c.name AS category_name, c.slug AS category_slug FROM events e JOIN categories c ON c.id = e.category_id WHERE e.id = ? LIMIT 1')
            : $pdo->prepare('SELECT e.*, c.name AS category_name, c.slug AS category_slug FROM events e JOIN categories c ON c.id = e.category_id WHERE e.slug = ? LIMIT 1');
        $stmt->execute([ctype_digit($idOrSlug) ? (int)$idOrSlug : $idOrSlug]);
        $ev = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            $redir = $pdo->prepare('SELECT new_slug FROM event_slug_redirects WHERE old_slug = ? LIMIT 1');
            $redir->execute([$idOrSlug]);
            $newSlug = $redir->fetchColumn();
            if ($newSlug) {
                tikama_json_response(200, ['redirect_to' => (string)$newSlug, 'message' => 'این رویداد به آدرس جدید منتقل شده است.']);
            }
            tikama_json_response(404, ['error' => 'رویداد مورد نظر یافت نشد.']);
        }
        if ($ev['sale_status'] === 'draft' && ($authUser['role'] ?? '') !== 'super_admin') {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد یا هنوز منتشر نشده است.']);
        }

        $nowMs = tikama_tehran_now_ms();
        $serverNowIso = gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000);
        $isStaff = in_array(($authUser['role'] ?? ''), ['super_admin', 'sales_rep', 'scanner'], true);
        $includeStarted = $isStaff && ((($_GET['include_started'] ?? '') === '1') || (($_GET['scope'] ?? '') === 'staff'));
        $sessSql = $includeStarted
            ? 'SELECT * FROM event_sessions WHERE event_id = ? AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC'
            : 'SELECT * FROM event_sessions WHERE event_id = ? AND access_status = \'public\' AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC';
        $sStmt = $pdo->prepare($sessSql);
        $sStmt->execute([(int)$ev['id']]);
        $sessions = $sStmt->fetchAll(PDO::FETCH_ASSOC);
        if (!$includeStarted) {
            $sessions = array_values(array_filter(
                $sessions,
                static fn (array $row): bool => !tikama_is_session_started($row, $nowMs)
            ));
        }

        $cfg = tikama_get_system_config($pdo);
        $cutoff = (int)($cfg['online_sale_cutoff_minutes'] ?? 0);
        $sessions = tikama_compute_session_fill_stats($pdo, $ev, $sessions);
        $sessions = tikama_attach_session_tags($pdo, $sessions);
        foreach ($sessions as &$s) {
            $s = tikama_serialize_session_row($s);
            $avail = tikama_evaluate_session_availability($ev, $s, 'online', $cutoff);
            $s['remaining_seats'] = $avail['remaining'];
            $s['can_buy_online'] = $avail['allowed'];
            $s['unavailable_reason'] = $avail['reason'];
            $s['availability'] = $avail;
        }
        unset($s);

        $annStmt = $pdo->prepare('SELECT * FROM event_announcements WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
        $annStmt->execute([(int)$ev['id']]);
        $announcements = $annStmt->fetchAll(PDO::FETCH_ASSOC);

        $blkStmt = $pdo->prepare('SELECT * FROM event_content_blocks WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
        $blkStmt->execute([(int)$ev['id']]);
        $contentBlocks = $blkStmt->fetchAll(PDO::FETCH_ASSOC);

        $revStmt = $pdo->prepare('SELECT id, user_id, author_name, rating, comment, is_verified_buyer, created_at FROM event_reviews WHERE event_id = ? AND status = \'approved\' ORDER BY id DESC');
        $revStmt->execute([(int)$ev['id']]);
        $reviews = $revStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $revUserIds = array_values(array_unique(array_filter(array_map(static fn($r) => (int)($r['user_id'] ?? 0), $reviews))));
        $buyerMap = function_exists('tikama_compute_verified_buyer_map') ? tikama_compute_verified_buyer_map($pdo, (int)$ev['id'], $revUserIds) : [];
        $loyaltyMap = function_exists('tikama_get_users_loyalty_map') ? tikama_get_users_loyalty_map($pdo, $revUserIds) : [];
        $repliesByReview = [];
        if (!empty($reviews)) {
            $rIds = array_map(static fn($r) => (int)$r['id'], $reviews);
            $rPh = implode(',', array_fill(0, count($rIds), '?'));
            try {
                $rpSt = $pdo->prepare("SELECT id, review_id, parent_reply_id, depth, user_id, author_name, body, is_admin_reply, created_at FROM review_replies WHERE review_id IN ({$rPh}) AND status = 'approved' ORDER BY depth ASC, id ASC");
                $rpSt->execute($rIds);
                $rpRows = $rpSt->fetchAll(PDO::FETCH_ASSOC) ?: [];
                $rpUids = array_values(array_unique(array_filter(array_map(static fn($rp) => (int)($rp['user_id'] ?? 0), $rpRows))));
                $rpBuyerMap = function_exists('tikama_compute_verified_buyer_map') ? tikama_compute_verified_buyer_map($pdo, (int)$ev['id'], $rpUids) : [];
                $rpLoyaltyMap = function_exists('tikama_get_users_loyalty_map') ? tikama_get_users_loyalty_map($pdo, $rpUids) : [];
                foreach ($rpRows as $rp) {
                    $ru = (int)($rp['user_id'] ?? 0);
                    $rp['is_verified_buyer'] = isset($rpBuyerMap[$ru]);
                    $rp['loyalty_tier'] = $rpLoyaltyMap[$ru] ?? null;
                    $repliesByReview[(int)$rp['review_id']][] = $rp;
                }
            } catch (Throwable) {
                // Table may not exist yet on older installs
            }
        }
        foreach ($reviews as &$rv) {
            $ru = (int)($rv['user_id'] ?? 0);
            $rv['is_verified_buyer'] = isset($buyerMap[$ru]);
            $rv['loyalty_tier'] = $loyaltyMap[$ru] ?? null;
            $rv['replies'] = $repliesByReview[(int)$rv['id']] ?? [];
            unset($rv['user_id']);
        }
        unset($rv);
        $galleryImages = function_exists('tikama_eng_get_event_gallery') ? tikama_eng_get_event_gallery($pdo, (int)$ev['id']) : [];

        $isFav = false;
        if ($authUser) {
            $fStmt = $pdo->prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND event_id = ? LIMIT 1');
            $fStmt->execute([(int)$authUser['id'], (int)$ev['id']]);
            $isFav = (bool)$fStmt->fetchColumn();
        }

        $relStmt = $pdo->prepare(
            'SELECT e.id, e.title, e.slug, e.cover_image, e.poster_image, e.city, e.venue_name, e.jalali_date_label,
                    c.name AS category_name, c.slug AS category_slug
             FROM events e JOIN categories c ON c.id = e.category_id
             WHERE e.id != ? AND e.sale_status != \'draft\' AND e.is_archived = 0
             ORDER BY (e.category_id = ?) DESC, e.id DESC LIMIT 4'
        );
        $relStmt->execute([(int)$ev['id'], (int)$ev['category_id']]);
        $related = $relStmt->fetchAll(PDO::FETCH_ASSOC);

        $hallMapLayout = null;
        if (!empty($ev['hall_map_snapshot_json'])) {
            $parsedMap = json_decode((string)$ev['hall_map_snapshot_json'], true);
            if (is_array($parsedMap)) {
                $getList = static function (array $m, string $k1, string $k2): array {
                    if (is_array($m[$k1] ?? null)) return $m[$k1];
                    $raw = $m[$k2] ?? '[]';
                    if (is_array($raw)) return $raw;
                    $dec = json_decode((string)$raw, true);
                    return is_array($dec) ? $dec : [];
                };
                $cw = (int)($parsedMap['canvas_width'] ?? 960);
                $stageGeo = tikama_normalize_stage_geometry($parsedMap, $cw);
                $hallMapLayout = [
                    'stage_label' => (string)($parsedMap['stage_label'] ?? 'صحنه اجرا / STAGE'),
                    'stage_shape' => $stageGeo['stage_shape'],
                    'stage_x' => $stageGeo['stage_x'],
                    'stage_y' => $stageGeo['stage_y'],
                    'stage_width' => $stageGeo['stage_width'],
                    'stage_height' => $stageGeo['stage_height'],
                    'canvas_width' => $cw,
                    'canvas_height' => (int)($parsedMap['canvas_height'] ?? 620),
                    'aisles' => $getList($parsedMap, 'aisles', 'aisles_json'),
                    'rows' => $getList($parsedMap, 'rows', 'rows_json'),
                    'sections' => $getList($parsedMap, 'sections', 'sections_json'),
                ];
            }
        }

        tikama_json_response(200, [
            'server_now_iso' => $serverNowIso,
            'server_now_ms' => $nowMs,
            'event' => $ev,
            'sessions' => $sessions,
            'announcements' => $announcements,
            'contentBlocks' => $contentBlocks,
            'reviews' => $reviews,
            'galleryImages' => $galleryImages,
            'isFavorited' => $isFav,
            'relatedEvents' => $related,
            'similarEvents' => $related,
            'hallMapLayout' => $hallMapLayout,
        ]);
    }

    if ($method === 'POST' && preg_match('#^/api/events/(\d+)/reviews$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $eventId = (int)$m[1];
        $body = tikama_json_body();
        $rating = max(1, min(5, (int)($body['rating'] ?? 5)));
        $comment = trim((string)($body['comment'] ?? ''));
        if (mb_strlen($comment, 'UTF-8') < 4) {
            tikama_json_response(400, ['error' => 'متن دیدگاه باید حداقل ۴ کاراکتر باشد.']);
        }
        $buyerChk = $pdo->prepare('SELECT 1 FROM orders WHERE user_id = ? AND event_id = ? AND status IN (\'paid\', \'completed\') LIMIT 1');
        $buyerChk->execute([(int)$u['id'], $eventId]);
        $isBuyer = (bool)$buyerChk->fetchColumn();
        $pdo->prepare('INSERT INTO event_reviews (event_id, user_id, author_name, rating, comment, status, is_verified_buyer) VALUES (?, ?, ?, ?, ?, \'pending\', ?)')
            ->execute([$eventId, (int)$u['id'], (string)$u['full_name'], $rating, $comment, $isBuyer ? 1 : 0]);
        tikama_json_response(201, [
            'ok' => true,
            'isVerifiedBuyer' => $isBuyer,
            'message' => 'دیدگاه شما ثبت شد و پس از تأیید مدیر منتشر خواهد شد.',
        ]);
    }

    // 4. CMS & Newsletter
    if ($method === 'GET' && preg_match('#^/api/cms/([^/]+)$#', $path, $m)) {
        $slug = urldecode($m[1]);
        $stmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? AND is_published = 1 LIMIT 1');
        $stmt->execute([$slug]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            tikama_json_response(404, ['error' => 'صفحه مورد نظر یافت نشد.']);
        }
        $faqItems = [];
        if ($slug === 'faq') {
            $faqItems = $pdo->query('SELECT * FROM faq_items WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        }
        $page['faq_items'] = $faqItems;
        tikama_json_response(200, ['page' => $page, 'faqItems' => $faqItems]);
    }

    if ($method === 'POST' && $path === '/api/newsletter') {
        $body = tikama_json_body();
        $email = strtolower(trim((string)($body['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            tikama_json_response(400, ['error' => 'آدرس ایمیل معتبر وارد کنید.']);
        }
        $pdo->prepare('INSERT IGNORE INTO newsletter_subscribers (email) VALUES (?)')->execute([$email]);
        tikama_json_response(200, ['ok' => true, 'message' => 'ایمیل شما با موفقیت در خبرنامه تیکاما ثبت شد.']);
    }

    // 5. Session Seats
    if ($method === 'GET' && preg_match('#^/api/sessions/(\d+)/seats$#', $path, $m)) {
        $sessId = (int)$m[1];
        $sStmt = $pdo->prepare(
            'SELECT s.*, e.title AS event_title, e.sale_status AS event_sale_status,
                    e.has_seat_map AS event_has_seat_map, e.hall_map_snapshot_json AS event_hall_map_snapshot_json,
                    e.hall_map_id AS event_hall_map_id
             FROM event_sessions s
             JOIN events e ON e.id = s.event_id
             WHERE s.id = ? LIMIT 1'
        );
        $sStmt->execute([$sessId]);
        $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
        if (!$sess) {
            tikama_json_response(404, ['error' => 'سانس یافت نشد.']);
        }
        $nowMs = tikama_tehran_now_ms();
        $serverNowIso = gmdate('Y-m-d\TH:i:s', (int)floor($nowMs / 1000)) . sprintf('.%03dZ', $nowMs % 1000);
        if (!$authUser || ($authUser['role'] ?? '') === 'customer') {
            if (($sess['access_status'] ?? 'public') !== 'public' || ($sess['status'] ?? '') === 'cancelled') {
                tikama_json_response(403, [
                    'error' => 'دسترسی عمومی برای این سانس فعال نیست.',
                    'server_now_iso' => $serverNowIso,
                    'server_now_ms' => $nowMs,
                ]);
            }
            if (tikama_is_session_started($sess, $nowMs)) {
                tikama_json_response(403, [
                    'error' => 'این سانس آغاز شده است و دیگر قابل مشاهده یا خرید نیست.',
                    'code' => 'SESSION_STARTED',
                    'server_now_iso' => $serverNowIso,
                    'server_now_ms' => $nowMs,
                ]);
            }
        }

        $effectiveHallMapId = !empty($sess['hall_map_id']) ? (int)$sess['hall_map_id'] : (!empty($sess['event_hall_map_id']) ? (int)$sess['event_hall_map_id'] : 0);
        $mapJson = trim((string)($sess['hall_map_snapshot_json'] ?? ''));
        if ($mapJson === '') {
            $mapJson = trim((string)($sess['event_hall_map_snapshot_json'] ?? ''));
        }
        $hallMap = $mapJson !== '' ? json_decode($mapJson, true) : null;
        if (!is_array($hallMap) && $effectiveHallMapId > 0) {
            $mStmt = $pdo->prepare('SELECT * FROM hall_maps WHERE id = ? LIMIT 1');
            $mStmt->execute([$effectiveHallMapId]);
            $hallMap = $mStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        }

        // Count existing seats for this session
        $countStmt = $pdo->prepare('SELECT COUNT(*) FROM hall_seats WHERE session_id = ?');
        $countStmt->execute([$sessId]);
        $seatsCount = (int)$countStmt->fetchColumn();

        $saleType = (string)($sess['sale_type'] ?? '');
        $hasSeatMapFlag = !empty($sess['event_has_seat_map']) || $effectiveHallMapId > 0 || is_array($hallMap);
        $isSeated = ($seatsCount > 0 && $saleType !== 'capacity')
            || ($saleType === 'seated')
            || ($saleType !== 'capacity' && $hasSeatMapFlag);

        if ($isSeated && $seatsCount === 0) {
            $basePrice = (int)($sess['price_toman'] ?? 0);
            $hallSeatsTpl = is_array($hallMap) ? tikama_extract_hall_seats($hallMap) : [];
            $insSeat = $pdo->prepare('INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation) VALUES (?, ?, ?, ?, ?, ?, \'available\', ?, ?, ?, ?, ?, ?, ?, ?)');
            if (!empty($hallSeatsTpl)) {
                foreach ($hallSeatsTpl as $st) {
                    $insSeat->execute([$sessId, $st['section_name'], $st['row_label'], $st['seat_number'], $st['seat_code'], $basePrice, $st['pos_x'], $st['pos_y'], $st['section_color'], $st['is_guest_zone'], $st['row_id'], $st['section_id'], $st['seat_size'], $st['rotation']]);
                }
            } else {
                $rowLabels = ['A', 'B', 'C', 'D', 'E', 'F'];
                foreach ($rowLabels as $rIdx => $rLbl) {
                    for ($sn = 1; $sn <= 10; $sn++) {
                        $insSeat->execute([$sessId, 'همکف', $rLbl, $sn, "{$rLbl}-{$sn}", $basePrice, 60 + ($sn - 1) * 44 + ($sn > 5 ? 24 : 0), 80 + $rIdx * 48, '#7C3AED', 0, "row-{$rLbl}", 'sec-main', 32, 0]);
                    }
                }
            }
        }

        $seatsStmt = $pdo->prepare(
            'SELECT hs.*, t.buyer_name AS guest_buyer_name, sr.rep_code AS owner_rep_code, u.full_name AS owner_rep_name
             FROM hall_seats hs
             LEFT JOIN tickets t ON t.id = hs.guest_ticket_id
             LEFT JOIN sales_representatives sr ON sr.id = hs.issued_by_rep_id
             LEFT JOIN users u ON u.id = sr.user_id
             WHERE hs.session_id = ?
             ORDER BY hs.section_name ASC, hs.row_label ASC, hs.seat_number ASC'
        );
        $seatsStmt->execute([$sessId]);
        $seats = tikama_sanitize_seats_for_caller($seatsStmt->fetchAll(PDO::FETCH_ASSOC), $authUser);

        $parseLayoutList = static function (?array $map, string $arrKey, string $jsonKey): array {
            if (!is_array($map)) {
                return [];
            }
            if (is_array($map[$arrKey] ?? null)) {
                return $map[$arrKey];
            }
            $raw = $map[$jsonKey] ?? '[]';
            if (is_array($raw)) {
                return $raw;
            }
            $dec = json_decode((string)$raw, true);
            return is_array($dec) ? $dec : [];
        };

        $aisles = $parseLayoutList(is_array($hallMap) ? $hallMap : null, 'aisles', 'aisles_json');
        $rowsLayout = $parseLayoutList(is_array($hallMap) ? $hallMap : null, 'rows', 'rows_json');
        $sectionsLayout = $parseLayoutList(is_array($hallMap) ? $hallMap : null, 'sections', 'sections_json');

        $cwSeats = (int)($hallMap['canvas_width'] ?? 960);
        $stageGeoSeats = tikama_normalize_stage_geometry(is_array($hallMap) ? $hallMap : null, $cwSeats);
        $hallMapLayout = [
            'stage_label' => (string)($hallMap['stage_label'] ?? 'صحنه اجرا / STAGE'),
            'stage_shape' => $stageGeoSeats['stage_shape'],
            'stage_x' => $stageGeoSeats['stage_x'],
            'stage_y' => $stageGeoSeats['stage_y'],
            'stage_width' => $stageGeoSeats['stage_width'],
            'stage_height' => $stageGeoSeats['stage_height'],
            'canvas_width' => $cwSeats,
            'canvas_height' => (int)($hallMap['canvas_height'] ?? 620),
            'aisles' => $aisles,
            'rows' => $rowsLayout,
            'sections' => $sectionsLayout,
        ];

        $evObj = [
            'id' => (int)($sess['event_id'] ?? 0),
            'sale_status' => (string)($sess['event_sale_status'] ?? 'on_sale'),
            'has_seat_map' => (int)($sess['event_has_seat_map'] ?? 0),
        ];
        $sessListWithStats = tikama_compute_session_fill_stats($pdo, $evObj, [$sess]);
        $sessListWithStats = tikama_attach_session_tags($pdo, $sessListWithStats);
        $sess = tikama_serialize_session_row($sessListWithStats[0] ?? $sess);

        $cfg = tikama_get_system_config($pdo);
        $cutoff = (int)($cfg['online_sale_cutoff_minutes'] ?? 0);
        $avail = tikama_evaluate_session_availability($evObj, $sess, 'online', $cutoff);

        $seatColors = [
            'available' => (string)($cfg['seat_color_available'] ?? '#10B981'),
            'sold' => (string)($cfg['seat_color_sold'] ?? '#EF4444'),
            'guest' => (string)($cfg['seat_color_guest'] ?? '#8B5CF6'),
            'permanent_locked' => '#09090B',
        ];

        tikama_json_response(200, [
            'server_now_iso' => $avail['server_now_iso'],
            'server_now_ms' => $avail['server_now_ms'],
            'session' => $sess,
            'hasSeatMap' => $isSeated,
            'seats' => $seats,
            'aisles' => $aisles,
            'hallMapLayout' => $hallMapLayout,
            'availability' => $avail,
            'seatColors' => $seatColors,
        ]);
    }

    // 6. Discounts & Active Gateways
    if ($method === 'POST' && $path === '/api/discounts/validate') {
        $body = tikama_json_body();
        $code = (string)($body['code'] ?? '');
        $eventId = (int)tikama_digits_ascii((string)($body['eventId'] ?? $body['event_id'] ?? 0));
        $sessionId = (int)tikama_digits_ascii((string)($body['sessionId'] ?? $body['session_id'] ?? 0));
        $rawSeatIds = $body['seatIds'] ?? $body['seat_ids'] ?? [];
        $seatIds = is_array($rawSeatIds) ? array_map(static fn ($x) => (int)tikama_digits_ascii((string)$x), $rawSeatIds) : [];
        $qty = max(1, min(20, (int)tikama_digits_ascii((string)($body['quantity'] ?? 1))));
        $fallbackSubtotal = max(0, (int)tikama_digits_ascii((string)($body['subtotal'] ?? $body['subtotalToman'] ?? $body['subtotal_toman'] ?? 0)));
        $buyerMobile = '';
        if ($authUser && !empty($authUser['mobile'])) {
            $buyerMobile = (string)$authUser['mobile'];
        } elseif (!empty($body['buyerMobile'] ?? $body['buyer_mobile'] ?? '')) {
            $buyerMobile = tikama_normalize_mobile((string)($body['buyerMobile'] ?? $body['buyer_mobile'] ?? ''));
        }

        $res = tikama_validate_and_compute_discount(
            $pdo,
            $code,
            $eventId,
            $sessionId,
            $seatIds,
            $qty,
            $fallbackSubtotal,
            $buyerMobile
        );
        if (empty($res['valid'])) {
            tikama_json_response((int)($res['status'] ?? 400), ['valid' => false, 'error' => (string)($res['error'] ?? 'کد تخفیف معتبر نیست.')]);
        }
        tikama_json_response(200, [
            'valid' => true,
            'ok' => true,
            'code' => $res['code'],
            'type' => $res['type'],
            'value' => $res['value'],
            'max_discount_toman' => $res['max_discount_toman'],
            'subtotalToman' => $res['subtotalToman'],
            'discountToman' => $res['discountToman'],
            'finalTotalToman' => $res['finalTotalToman'],
            'subtotal_toman' => $res['subtotal_toman'],
            'discount_toman' => $res['discount_toman'],
            'final_toman' => $res['final_toman'],
        ]);
    }

    if ($method === 'GET' && $path === '/api/gateways/active') {
        $rows = $pdo->query('SELECT id, name, provider_code, adapter_type, mode, currency_mode, is_default, sort_order FROM payment_gateways WHERE is_active = 1 ORDER BY is_default DESC, sort_order ASC, id ASC')->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['gateways' => $rows]);
    }

    // 7. Client-side Error Reporting
    if ($method === 'POST' && $path === '/api/errors/client') {
        if (!tikama_rate_limit('client_err:' . tikama_client_ip(), 25, 60)) {
            tikama_json_response(429, ['ok' => false, 'error' => 'Rate limited']);
        }
        $body = tikama_json_body();
        $msg = trim((string)($body['message'] ?? ''));
        if ($msg === '') {
            tikama_json_response(400, ['ok' => false, 'error' => 'message required']);
        }
        tikama_write_error_log($pdo, [
            'source' => 'client',
            'level' => (string)($body['level'] ?? 'error'),
            'method' => 'CLIENT',
            'path' => substr((string)($body['url'] ?? '/'), 0, 320),
            'status_code' => (int)($body['status_code'] ?? 0),
            'user_id' => $authUser['id'] ?? null,
            'user_role' => $authUser['role'] ?? '',
            'message' => $msg,
            'stack' => $body['stack'] ?? null,
            'context' => $body['context'] ?? null,
        ]);
        tikama_json_response(200, ['ok' => true]);
    }

    return false;
}
