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
        tikama_json_response(200, [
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
        ]);
    }

    if ($method === 'GET' && $path === '/api/banners/active') {
        $rows = $pdo->query(
            'SELECT * FROM hero_banners
             WHERE is_active = 1
               AND (starts_at IS NULL OR starts_at <= NOW())
               AND (ends_at IS NULL OR ends_at >= NOW())
             ORDER BY sort_order ASC, id DESC'
        )->fetchAll(PDO::FETCH_ASSOC);
        tikama_json_response(200, ['banners' => $rows]);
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
                 GROUP BY s.id
                 HAVING online_tickets_sold > 0
                 ORDER BY online_tickets_sold DESC, s.id DESC
                 LIMIT ?'
            );
            $stmt->execute([$limit]);
            tikama_json_response(200, ['enabled' => true, 'mode' => 'sessions', 'items' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        }

        $stmt = $pdo->prepare(
            'SELECT e.id, e.title, e.slug, COALESCE(NULLIF(e.poster_image, \'\'), e.cover_image) AS cover_image,
                    e.poster_image, e.city, e.venue_name, e.jalali_date_label, e.sale_status, e.is_featured,
                    e.is_bestseller, e.is_special_offer, c.name AS category_name, c.slug AS category_slug,
                    COUNT(t.id) AS online_tickets_sold,
                    COALESCE((SELECT MIN(es.price_toman) FROM event_sessions es WHERE es.event_id = e.id AND es.access_status = \'public\' AND es.status != \'cancelled\'), e.base_price_toman) AS min_price_toman,
                    COALESCE((SELECT SUM(es.capacity - es.sold_count) FROM event_sessions es WHERE es.event_id = e.id AND es.access_status = \'public\' AND es.status != \'cancelled\'), 0) AS remaining_seats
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
        tikama_json_response(200, ['enabled' => true, 'mode' => 'events', 'items' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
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

        $sql = 'SELECT e.*, c.name AS category_name, c.slug AS category_slug,
                    COALESCE((SELECT SUM(es.capacity - es.sold_count) FROM event_sessions es WHERE es.event_id = e.id AND es.status != \'cancelled\' AND es.access_status = \'public\'), 0) AS remaining_seats,
                    COALESCE((SELECT MIN(es.price_toman) FROM event_sessions es WHERE es.event_id = e.id AND es.status != \'cancelled\' AND es.access_status = \'public\'), e.base_price_toman) AS min_price_toman
                FROM events e
                JOIN categories c ON c.id = e.category_id
                WHERE ' . implode(' AND ', $where) . '
                ORDER BY e.is_featured DESC, e.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $events = $stmt->fetchAll(PDO::FETCH_ASSOC);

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

        $stmt = $pdo->prepare(
            'SELECT e.*, c.name AS category_name, c.slug AS category_slug,
                    COALESCE((SELECT MIN(es.price_toman) FROM event_sessions es WHERE es.event_id = e.id AND es.access_status = \'public\' AND es.status != \'cancelled\'), e.base_price_toman) AS min_price_toman,
                    COALESCE((SELECT SUM(es.capacity - es.sold_count) FROM event_sessions es WHERE es.event_id = e.id AND es.access_status = \'public\' AND es.status != \'cancelled\'), 0) AS remaining_seats
             FROM events e
             JOIN categories c ON c.id = e.category_id
             WHERE ' . implode(' AND ', $where) . '
             ORDER BY e.is_archived ASC, e.is_featured DESC, e.id DESC LIMIT 50'
        );
        $stmt->execute($params);
        tikama_json_response(200, ['items' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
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
            tikama_json_response(404, ['error' => 'رویداد مورد نظر یافت نشد.']);
        }
        if ($ev['sale_status'] === 'draft' && ($authUser['role'] ?? '') !== 'super_admin') {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد یا هنوز منتشر نشده است.']);
        }

        $isStaff = in_array(($authUser['role'] ?? ''), ['super_admin', 'sales_rep', 'scanner'], true);
        $sessSql = $isStaff
            ? 'SELECT * FROM event_sessions WHERE event_id = ? AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC'
            : 'SELECT * FROM event_sessions WHERE event_id = ? AND access_status = \'public\' AND status != \'cancelled\' ORDER BY session_date ASC, start_time ASC';
        $sStmt = $pdo->prepare($sessSql);
        $sStmt->execute([(int)$ev['id']]);
        $sessions = $sStmt->fetchAll(PDO::FETCH_ASSOC);

        $cfg = tikama_get_system_config($pdo);
        $cutoff = (int)($cfg['online_sale_cutoff_minutes'] ?? 0);
        foreach ($sessions as &$s) {
            $avail = tikama_evaluate_session_availability($ev, $s, 'online', $cutoff);
            $s['remaining_seats'] = $avail['remaining'];
            $s['can_buy_online'] = $avail['allowed'];
            $s['unavailable_reason'] = $avail['reason'];
        }
        unset($s);

        $annStmt = $pdo->prepare('SELECT * FROM event_announcements WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
        $annStmt->execute([(int)$ev['id']]);
        $announcements = $annStmt->fetchAll(PDO::FETCH_ASSOC);

        $blkStmt = $pdo->prepare('SELECT * FROM event_content_blocks WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
        $blkStmt->execute([(int)$ev['id']]);
        $contentBlocks = $blkStmt->fetchAll(PDO::FETCH_ASSOC);

        $revStmt = $pdo->prepare('SELECT id, author_name, rating, comment, is_verified_buyer, created_at FROM event_reviews WHERE event_id = ? AND status = \'approved\' ORDER BY id DESC');
        $revStmt->execute([(int)$ev['id']]);
        $reviews = $revStmt->fetchAll(PDO::FETCH_ASSOC);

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

        tikama_json_response(200, [
            'event' => $ev,
            'sessions' => $sessions,
            'announcements' => $announcements,
            'contentBlocks' => $contentBlocks,
            'reviews' => $reviews,
            'isFavorited' => $isFav,
            'relatedEvents' => $related,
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
        $sStmt = $pdo->prepare('SELECT s.*, e.has_seat_map, e.hall_map_snapshot_json, e.hall_map_id FROM event_sessions s JOIN events e ON e.id = s.event_id WHERE s.id = ? LIMIT 1');
        $sStmt->execute([$sessId]);
        $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
        if (!$sess) {
            tikama_json_response(404, ['error' => 'سانس یافت نشد.']);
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

        $mapJson = (string)($sess['hall_map_snapshot_json'] ?? '');
        $hallMap = $mapJson !== '' ? json_decode($mapJson, true) : null;
        if (!$hallMap && !empty($sess['hall_map_id'])) {
            $mStmt = $pdo->prepare('SELECT * FROM hall_maps WHERE id = ? LIMIT 1');
            $mStmt->execute([(int)$sess['hall_map_id']]);
            $hallMap = $mStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        }
        tikama_json_response(200, ['session' => $sess, 'seats' => $seats, 'hallMap' => $hallMap]);
    }

    // 6. Discounts & Active Gateways
    if ($method === 'POST' && $path === '/api/discounts/validate') {
        $body = tikama_json_body();
        $code = strtoupper(trim((string)($body['code'] ?? '')));
        $eventId = (int)($body['event_id'] ?? 0);
        $subtotal = max(0, (int)($body['subtotal_toman'] ?? 0));
        if ($code === '') {
            tikama_json_response(400, ['error' => 'کد تخفیف را وارد کنید.']);
        }
        $stmt = $pdo->prepare('SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1');
        $stmt->execute([$code]);
        $disc = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$disc) {
            tikama_json_response(404, ['error' => 'کد تخفیف معتبر نیست یا غیرفعال شده است.']);
        }
        if (!empty($disc['starts_at']) && strtotime((string)$disc['starts_at']) > time()) {
            tikama_json_response(400, ['error' => 'زمان شروع این کد تخفیف هنوز فرا نرسیده است.']);
        }
        if (!empty($disc['ends_at']) && strtotime((string)$disc['ends_at']) < time()) {
            tikama_json_response(400, ['error' => 'مهلت استفاده از این کد تخفیف به پایان رسیده است.']);
        }
        if ((int)$disc['max_uses'] > 0 && (int)$disc['used_count'] >= (int)$disc['max_uses']) {
            tikama_json_response(400, ['error' => 'ظرفیت استفاده از این کد تخفیف تکمیل شده است.']);
        }
        if (!(int)$disc['applies_to_all_events'] && $eventId > 0) {
            $chkEv = $pdo->prepare('SELECT 1 FROM discount_events WHERE discount_id = ? AND event_id = ? LIMIT 1');
            $chkEv->execute([(int)$disc['id'], $eventId]);
            if (!$chkEv->fetchColumn() && (int)($disc['event_id'] ?? 0) !== $eventId) {
                tikama_json_response(400, ['error' => 'این کد تخفیف برای رویداد انتخابی معتبر نیست.']);
            }
        }
        $discountAmount = $disc['type'] === 'percent'
            ? (int)floor($subtotal * min(100, (int)$disc['value']) / 100)
            : min($subtotal, (int)$disc['value']);
        $maxDisc = max(0, (int)($disc['max_discount_toman'] ?? 0));
        if ($disc['type'] === 'percent' && $maxDisc > 0) {
            $discountAmount = min($discountAmount, $maxDisc);
        }
        tikama_json_response(200, [
            'ok' => true,
            'code' => (string)$disc['code'],
            'type' => (string)$disc['type'],
            'value' => (int)$disc['value'],
            'max_discount_toman' => $maxDisc,
            'discount_toman' => $discountAmount,
            'final_toman' => max(0, $subtotal - $discountAmount),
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
