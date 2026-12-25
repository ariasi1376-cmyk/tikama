<?php
/**
 * TIKAMA | تیکاما — Pure PHP 8.2 + MariaDB Engagement APIs (v4.5.0)
 * Covers: Loyalty Club, Smart Recommendations, Upgraded Reviews (Dual Badges + Nested Replies + Reports),
 *         Dedicated Per-Event Gallery, and Push Notifications / Preferences.
 */
declare(strict_types=1);

function tikama_eng_cfg(PDO $pdo, string $key, string $default = ''): string
{
    try {
        $st = $pdo->prepare('SELECT config_value FROM system_config WHERE config_key = ? LIMIT 1');
        $st->execute([$key]);
        $val = $st->fetchColumn();
        return ($val === false || $val === null) ? $default : (string)$val;
    } catch (Throwable) {
        return $default;
    }
}

function tikama_eng_set_cfg(PDO $pdo, string $key, string $val): void
{
    $pdo->prepare('INSERT INTO system_config (config_key, config_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)')
        ->execute([$key, $val]);
}

function tikama_eng_sanitize(string $text, int $max = 1500): string
{
    $clean = str_replace(["\0", '<', '>'], ['', '‹', '›'], trim($text));
    return function_exists('mb_substr') ? mb_substr($clean, 0, $max, 'UTF-8') : substr($clean, 0, $max);
}

function tikama_eng_list_tiers(PDO $pdo, bool $includeInactive = false): array
{
    $sql = $includeInactive
        ? 'SELECT * FROM loyalty_tiers ORDER BY min_points ASC, sort_order ASC, id ASC'
        : 'SELECT * FROM loyalty_tiers WHERE is_active = 1 ORDER BY min_points ASC, sort_order ASC, id ASC';
    try {
        $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC) ?: [];
    } catch (Throwable) {
        return [];
    }
    foreach ($rows as &$r) {
        $perks = json_decode((string)($r['perks_json'] ?? '[]'), true);
        $r['perks'] = is_array($perks) ? array_values(array_filter(array_map('strval', $perks))) : [];
        $r['min_points'] = (int)($r['min_points'] ?? 0);
        $r['discount_percent'] = (float)($r['discount_percent'] ?? 0);
        $r['sort_order'] = (int)($r['sort_order'] ?? 0);
        $r['is_active'] = (int)($r['is_active'] ?? 1);
    }
    return $rows;
}

function tikama_eng_resolve_tier(int $points, array $tiers): ?array
{
    $active = array_values(array_filter($tiers, static fn($t) => (int)($t['is_active'] ?? 0) === 1));
    if (empty($active)) return null;
    usort($active, static fn($a, $b) => (int)$a['min_points'] <=> (int)$b['min_points']);
    $chosen = $active[0];
    foreach ($active as $t) {
        if ($points >= (int)$t['min_points']) {
            $chosen = $t;
        }
    }
    return $chosen;
}

function tikama_eng_ensure_account(PDO $pdo, int $userId): array
{
    $st = $pdo->prepare('SELECT * FROM loyalty_accounts WHERE user_id = ? LIMIT 1');
    $st->execute([$userId]);
    $acct = $st->fetch(PDO::FETCH_ASSOC);
    if (!$acct) {
        $tiers = tikama_eng_list_tiers($pdo, false);
        $def = tikama_eng_resolve_tier(0, $tiers);
        $pdo->prepare('INSERT IGNORE INTO loyalty_accounts (user_id, points_balance, lifetime_points_earned, lifetime_points_spent, current_tier_id, tier_updated_at) VALUES (?, 0, 0, 0, ?, NOW())')
            ->execute([$userId, $def ? (int)$def['id'] : null]);
        $st->execute([$userId]);
        $acct = $st->fetch(PDO::FETCH_ASSOC) ?: ['user_id' => $userId, 'points_balance' => 0, 'lifetime_points_earned' => 0, 'lifetime_points_spent' => 0, 'current_tier_id' => null];
    }
    return $acct;
}

function tikama_eng_recompute_tier(PDO $pdo, int $userId, int $balance, string $reason): void
{
    $acct = tikama_eng_ensure_account($pdo, $userId);
    $tiers = tikama_eng_list_tiers($pdo, false);
    $newTier = tikama_eng_resolve_tier(max(0, $balance), $tiers);
    $oldId = $acct['current_tier_id'] ? (int)$acct['current_tier_id'] : null;
    $newId = $newTier ? (int)$newTier['id'] : null;
    if ($oldId !== $newId) {
        $pdo->prepare('UPDATE loyalty_accounts SET current_tier_id = ?, tier_updated_at = NOW(), updated_at = NOW() WHERE user_id = ?')
            ->execute([$newId, $userId]);
        $pdo->prepare('INSERT INTO loyalty_tier_history (user_id, from_tier_id, to_tier_id, points_at_change, reason) VALUES (?, ?, ?, ?, ?)')
            ->execute([$userId, $oldId, $newId, max(0, $balance), $reason]);
    }
}

function tikama_award_loyalty_points(PDO $pdo, int $orderId, ?int $actorId = null): void
{
    try {
        if (tikama_eng_cfg($pdo, 'loyalty_enabled', '1') !== '1') return;
        $st = $pdo->prepare('SELECT id, user_id, order_number, total_toman, status, is_guest FROM orders WHERE id = ? LIMIT 1');
        $st->execute([$orderId]);
        $o = $st->fetch(PDO::FETCH_ASSOC);
        if (!$o || empty($o['user_id']) || (int)($o['is_guest'] ?? 0) === 1) return;
        if (!in_array((string)$o['status'], ['paid', 'completed'], true)) return;
        $amount = max(0, (int)($o['total_toman'] ?? 0));
        $minOrder = max(0, (int)tikama_eng_cfg($pdo, 'loyalty_min_order_toman', '0'));
        if ($amount <= 0 || $amount < $minOrder) return;

        $key = "earn:order:{$orderId}";
        $chk = $pdo->prepare('SELECT id FROM loyalty_transactions WHERE idempotency_key = ? LIMIT 1');
        $chk->execute([$key]);
        if ($chk->fetchColumn()) return;

        $tomanPerPoint = max(100, (int)tikama_eng_cfg($pdo, 'loyalty_toman_per_point', '10000'));
        $pointsPerUnit = max(0.1, (float)tikama_eng_cfg($pdo, 'loyalty_points_per_unit', '1'));
        $points = (int)floor(($amount / $tomanPerPoint) * $pointsPerUnit);
        if ($points <= 0) return;

        $uid = (int)$o['user_id'];
        $acct = tikama_eng_ensure_account($pdo, $uid);
        $nextBal = (int)$acct['points_balance'] + $points;
        $nextEarned = (int)$acct['lifetime_points_earned'] + $points;

        $pdo->prepare('INSERT INTO loyalty_transactions (user_id, order_id, tx_type, points_delta, balance_after, amount_toman_basis, description, idempotency_key, actor_user_id) VALUES (?, ?, \'earn\', ?, ?, ?, ?, ?, ?)')
            ->execute([$uid, $orderId, $points, $nextBal, $amount, 'کسب امتیاز از خرید موفق سفارش ' . $o['order_number'], $key, $actorId]);
        $pdo->prepare('UPDATE loyalty_accounts SET points_balance = ?, lifetime_points_earned = ?, updated_at = NOW() WHERE user_id = ?')
            ->execute([$nextBal, $nextEarned, $uid]);
        tikama_eng_recompute_tier($pdo, $uid, $nextBal, 'کسب امتیاز از سفارش ' . $o['order_number']);
    } catch (Throwable) {
        // Non-fatal loyalty hook
    }
}

function tikama_reverse_loyalty_points(PDO $pdo, int $orderId, string $reason = 'بازگشت امتیاز به‌دلیل استرداد یا لغو سفارش', ?int $actorId = null): void
{
    try {
        $st = $pdo->prepare("SELECT user_id, points_delta, amount_toman_basis FROM loyalty_transactions WHERE order_id = ? AND tx_type = 'earn' ORDER BY id DESC LIMIT 1");
        $st->execute([$orderId]);
        $earned = $st->fetch(PDO::FETCH_ASSOC);
        if (!$earned || (int)$earned['points_delta'] <= 0) return;

        $key = "refund:order:{$orderId}";
        $chk = $pdo->prepare('SELECT id FROM loyalty_transactions WHERE idempotency_key = ? LIMIT 1');
        $chk->execute([$key]);
        if ($chk->fetchColumn()) return;

        $uid = (int)$earned['user_id'];
        $acct = tikama_eng_ensure_account($pdo, $uid);
        $delta = -abs((int)$earned['points_delta']);
        $nextBal = max(0, (int)$acct['points_balance'] + $delta);
        $pdo->prepare('INSERT INTO loyalty_transactions (user_id, order_id, tx_type, points_delta, balance_after, amount_toman_basis, description, idempotency_key, actor_user_id) VALUES (?, ?, \'refund_reversal\', ?, ?, ?, ?, ?, ?)')
            ->execute([$uid, $orderId, $delta, $nextBal, (int)($earned['amount_toman_basis'] ?? 0), $reason, $key, $actorId]);
        $pdo->prepare('UPDATE loyalty_accounts SET points_balance = ?, updated_at = NOW() WHERE user_id = ?')->execute([$nextBal, $uid]);
        tikama_eng_recompute_tier($pdo, $uid, $nextBal, $reason);
    } catch (Throwable) {
        // Non-fatal reversal hook
    }
}

function tikama_get_users_loyalty_map(PDO $pdo, array $userIds): array
{
    $ids = array_values(array_unique(array_filter(array_map('intval', $userIds), static fn($n) => $n > 0)));
    $tiers = tikama_eng_list_tiers($pdo, false);
    $def = tikama_eng_resolve_tier(0, $tiers) ?: ['slug' => 'bronze', 'name_fa' => 'برنزی', 'badge_color' => '#B87333', 'discount_percent' => 0];
    $map = [];
    if (empty($ids)) return $map;

    $ph = implode(',', array_fill(0, count($ids), '?'));
    try {
        $st = $pdo->prepare("SELECT la.user_id, la.points_balance, lt.slug, lt.name_fa, lt.badge_color, lt.discount_percent FROM loyalty_accounts la LEFT JOIN loyalty_tiers lt ON lt.id = la.current_tier_id WHERE la.user_id IN ({$ph})");
        $st->execute($ids);
        $byUid = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) ?: [] as $row) {
            $byUid[(int)$row['user_id']] = $row;
        }
        foreach ($ids as $uid) {
            $r = $byUid[$uid] ?? null;
            if ($r && !empty($r['name_fa'])) {
                $map[$uid] = [
                    'points_balance' => (int)$r['points_balance'],
                    'tier_slug' => (string)$r['slug'],
                    'tier_name_fa' => (string)$r['name_fa'],
                    'badge_color' => (string)($r['badge_color'] ?: $def['badge_color']),
                    'discount_percent' => (float)($r['discount_percent'] ?? 0),
                ];
            } else {
                $bal = $r ? (int)$r['points_balance'] : 0;
                $res = tikama_eng_resolve_tier($bal, $tiers) ?: $def;
                $map[$uid] = [
                    'points_balance' => $bal,
                    'tier_slug' => (string)$res['slug'],
                    'tier_name_fa' => (string)$res['name_fa'],
                    'badge_color' => (string)$res['badge_color'],
                    'discount_percent' => (float)($res['discount_percent'] ?? 0),
                ];
            }
        }
    } catch (Throwable) {
        // return default map if table not ready
    }
    return $map;
}

function tikama_compute_verified_buyer_map(PDO $pdo, int $eventId, array $userIds): array
{
    $ids = array_values(array_unique(array_filter(array_map('intval', $userIds), static fn($n) => $n > 0)));
    $out = [];
    if (empty($ids) || $eventId <= 0) return $out;
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $params = array_merge([$eventId], $ids);
    try {
        $st = $pdo->prepare("SELECT o.user_id, o.id AS order_id, o.order_number FROM orders o WHERE o.event_id = ? AND o.user_id IN ({$ph}) AND o.status IN ('paid','completed') AND COALESCE(o.is_guest, 0) = 0 ORDER BY o.id DESC");
        $st->execute($params);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) ?: [] as $row) {
            $uid = (int)$row['user_id'];
            if (!isset($out[$uid])) {
                $out[$uid] = ['verified' => true, 'order_number' => (string)$row['order_number'], 'order_id' => (int)$row['order_id']];
            }
        }
    } catch (Throwable) {
        // ignore
    }
    return $out;
}

function tikama_eng_get_event_gallery(PDO $pdo, int $eventId): array
{
    try {
        $st = $pdo->prepare('SELECT id, event_id, image_url, caption, alt_text, sort_order, file_size_bytes, mime_type, created_at FROM event_gallery_images WHERE event_id = ? ORDER BY sort_order ASC, id ASC');
        $st->execute([$eventId]);
        return $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
    } catch (Throwable) {
        return [];
    }
}

function tikama_eng_sync_gallery_json(PDO $pdo, int $eventId): void
{
    $imgs = tikama_eng_get_event_gallery($pdo, $eventId);
    $urls = array_map(static fn($i) => (string)$i['image_url'], $imgs);
    $pdo->prepare('UPDATE events SET gallery_json = ? WHERE id = ?')->execute([json_encode($urls, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $eventId]);
}

function tikama_eng_vapid_status(array $env): array
{
    $pub = trim((string)($env['VAPID_PUBLIC_KEY'] ?? ''));
    $priv = trim((string)($env['VAPID_PRIVATE_KEY'] ?? ''));
    $subj = trim((string)($env['VAPID_SUBJECT'] ?? ''));
    $configured = ($pub !== '' && $priv !== '');
    return [
        'configured' => $configured,
        'publicKey' => $configured ? $pub : '',
        'hasSubject' => $subj !== '',
        'mode' => $configured ? 'web_push' : 'in_app',
    ];
}

function tikama_handle_engagement_routes(PDO $pdo, array $env, string $method, string $path, ?array $authUser): bool
{
    // 1. Customer Loyalty Profile
    if ($method === 'GET' && $path === '/api/customer/loyalty') {
        $u = tikama_require_auth($authUser);
        $uid = (int)$u['id'];
        $acct = tikama_eng_ensure_account($pdo, $uid);
        $tiers = tikama_eng_list_tiers($pdo, false);
        $bal = (int)$acct['points_balance'];
        $curTier = tikama_eng_resolve_tier($bal, $tiers);
        $nextTier = null;
        foreach ($tiers as $t) {
            if ((int)$t['min_points'] > $bal) {
                $nextTier = $t;
                break;
            }
        }
        $base = $curTier ? (int)$curTier['min_points'] : 0;
        $progress = $nextTier ? (int)max(0, min(100, round((($bal - $base) / max(1, (int)$nextTier['min_points'] - $base)) * 100))) : 100;

        $txSt = $pdo->prepare('SELECT lt.*, o.order_number FROM loyalty_transactions lt LEFT JOIN orders o ON o.id = lt.order_id WHERE lt.user_id = ? ORDER BY lt.id DESC LIMIT 100');
        $txSt->execute([$uid]);
        $hSt = $pdo->prepare('SELECT h.*, ft.name_fa AS from_tier_name, tt.name_fa AS to_tier_name, tt.badge_color AS to_tier_color FROM loyalty_tier_history h LEFT JOIN loyalty_tiers ft ON ft.id = h.from_tier_id LEFT JOIN loyalty_tiers tt ON tt.id = h.to_tier_id WHERE h.user_id = ? ORDER BY h.id DESC LIMIT 50');
        $hSt->execute([$uid]);
        $oSt = $pdo->prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_toman), 0) AS spent FROM orders WHERE user_id = ? AND status IN ('paid','completed') AND COALESCE(is_guest, 0) = 0");
        $oSt->execute([$uid]);
        $oStats = $oSt->fetch(PDO::FETCH_ASSOC) ?: ['cnt' => 0, 'spent' => 0];

        tikama_json_response(200, [
            'config' => [
                'enabled' => tikama_eng_cfg($pdo, 'loyalty_enabled', '1') === '1',
                'toman_per_point' => (int)tikama_eng_cfg($pdo, 'loyalty_toman_per_point', '10000'),
                'points_per_unit' => (float)tikama_eng_cfg($pdo, 'loyalty_points_per_unit', '1'),
                'min_order_toman' => (int)tikama_eng_cfg($pdo, 'loyalty_min_order_toman', '0'),
                'allow_tier_discount' => tikama_eng_cfg($pdo, 'loyalty_allow_tier_discount', '1') === '1',
            ],
            'account' => $acct,
            'currentTier' => $curTier,
            'nextTier' => $nextTier,
            'pointsToNextTier' => $nextTier ? max(0, (int)$nextTier['min_points'] - $bal) : 0,
            'progressPercent' => $progress,
            'tiers' => $tiers,
            'transactions' => $txSt->fetchAll(PDO::FETCH_ASSOC) ?: [],
            'tierHistory' => $hSt->fetchAll(PDO::FETCH_ASSOC) ?: [],
            'paidOrdersCount' => (int)$oStats['cnt'],
            'totalSpentToman' => (int)$oStats['spent'],
        ]);
    }

    // 2. Smart Recommendations (Homepage strictly for logged-in users, based on real purchase history)
    if ($method === 'GET' && $path === '/api/recommendations') {
        if (tikama_eng_cfg($pdo, 'recs_enabled', '1') !== '1') {
            tikama_json_response(200, ['enabled' => false, 'personalized' => false, 'items' => []]);
        }
        $limit = max(1, min(12, (int)($_GET['limit'] ?? 4)));
        $excludeId = (int)($_GET['eventId'] ?? ($_GET['excludeEventId'] ?? 0));
        $context = (($_GET['context'] ?? 'home') === 'similar') ? 'similar' : 'home';

        // Homepage «پیشنهاد تیکاما برای شما» is strictly hidden for guests
        if ($context === 'home' && !$authUser) {
            tikama_json_response(200, ['enabled' => true, 'personalized' => false, 'requiresAuth' => true, 'items' => []]);
        }

        $tokenize = static function (string $raw): array {
            $t = trim($raw);
            if ($t === '') return [];
            $t = str_replace(["\u{064A}", "\u{0643}", "\u{200C}"], ["\u{06CC}", "\u{06A9}", ' '], mb_strtolower($t, 'UTF-8'));
            $parts = preg_split('/[,،;\n|\/]+|\s+و\s+/u', $t) ?: [];
            $out = [];
            foreach ($parts as $p) {
                $c = trim(preg_replace('/\s+/u', ' ', $p) ?? '');
                if (mb_strlen($c, 'UTF-8') >= 2) {
                    $out[$c] = true;
                }
            }
            return array_keys($out);
        };

        $sql = "SELECT e.id, e.title, e.slug, e.category_id, e.director, e.artists,
                       e.cover_image, e.poster_image, e.venue_name, e.city,
                       e.sale_status, e.is_featured, e.is_bestseller, e.is_recommended, e.is_special_offer, e.base_price_toman,
                       c.name AS category_name, c.slug AS category_slug
                FROM events e JOIN categories c ON c.id = e.category_id
                WHERE e.sale_status = 'on_sale' AND COALESCE(e.is_archived, 0) = 0" . ($excludeId > 0 ? ' AND e.id != ?' : '') . ' ORDER BY e.is_recommended DESC, e.is_featured DESC, e.id DESC LIMIT 60';
        $st = $pdo->prepare($sql);
        $st->execute($excludeId > 0 ? [$excludeId] : []);
        $candidates = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $catW = [];
        $dirW = [];
        $artW = [];
        $purchasedIds = [];
        $personalized = false;

        $addPeople = static function (string $dRaw, string $aRaw, int $dw, int $aw) use (&$dirW, &$artW, $tokenize): void {
            foreach ($tokenize($dRaw) as $d) $dirW[$d] = ($dirW[$d] ?? 0) + $dw;
            foreach ($tokenize($aRaw) as $a) $artW[$a] = ($artW[$a] ?? 0) + $aw;
        };

        if ($context === 'similar' && $excludeId > 0) {
            $bSt = $pdo->prepare('SELECT category_id, director, artists FROM events WHERE id = ? LIMIT 1');
            $bSt->execute([$excludeId]);
            $bEv = $bSt->fetch(PDO::FETCH_ASSOC);
            if ($bEv) {
                $cid = (int)$bEv['category_id'];
                $catW[$cid] = ($catW[$cid] ?? 0) + 12;
                $addPeople((string)($bEv['director'] ?? ''), (string)($bEv['artists'] ?? ''), 16, 12);
            }
        }

        if ($authUser) {
            $uid = (int)$authUser['id'];
            $oSt = $pdo->prepare(
                "SELECT DISTINCT o.event_id, e.category_id, e.director, e.artists
                 FROM orders o JOIN events e ON e.id = o.event_id
                 WHERE o.user_id = ? AND o.status IN ('paid','completed') AND COALESCE(o.is_guest, 0) = 0"
            );
            $oSt->execute([$uid]);
            $oRows = $oSt->fetchAll(PDO::FETCH_ASSOC) ?: [];
            if (!empty($oRows)) $personalized = true;
            foreach ($oRows as $or) {
                $purchasedIds[(int)$or['event_id']] = true;
                $cid = (int)$or['category_id'];
                $catW[$cid] = ($catW[$cid] ?? 0) + 10;
                $addPeople((string)($or['director'] ?? ''), (string)($or['artists'] ?? ''), 16, 12);
            }
            $fSt = $pdo->prepare('SELECT uf.event_id, e.category_id, e.director, e.artists FROM user_favorites uf JOIN events e ON e.id = uf.event_id WHERE uf.user_id = ?');
            $fSt->execute([$uid]);
            foreach ($fSt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $fr) {
                if (!$personalized) $personalized = true;
                $cid = (int)$fr['category_id'];
                $catW[$cid] = ($catW[$cid] ?? 0) + 4;
                $addPeople((string)($fr['director'] ?? ''), (string)($fr['artists'] ?? ''), 4, 3);
            }
        }

        $nowMs = (int)round(microtime(true) * 1000);
        $sessSt = $pdo->prepare("SELECT session_date, start_time, capacity, sold_count, guest_count, price_toman FROM event_sessions WHERE event_id = ? AND access_status = 'public' AND status IN ('on_sale','scheduled')");
        $scored = [];
        foreach ($candidates as $ev) {
            $eid = (int)$ev['id'];
            $sessSt->execute([$eid]);
            $valid = [];
            $minPrice = 0;
            foreach ($sessSt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $s) {
                if (function_exists('tikama_is_session_started') && tikama_is_session_started($s, $nowMs)) continue;
                $cap = (int)($s['capacity'] ?? 0);
                if ($cap > 0 && ((int)$s['sold_count'] + (int)($s['guest_count'] ?? 0)) >= $cap) continue;
                $valid[] = $s;
                $p = (int)($s['price_toman'] ?: ($ev['base_price_toman'] ?? 0));
                if ($p > 0 && ($minPrice === 0 || $p < $minPrice)) $minPrice = $p;
            }
            if (empty($valid)) continue;

            $cw = (int)($catW[(int)$ev['category_id']] ?? 0);
            $dw = 0;
            foreach ($tokenize((string)($ev['director'] ?? '')) as $d) $dw += (int)($dirW[$d] ?? 0);
            $aw = 0;
            foreach ($tokenize((string)($ev['artists'] ?? '')) as $a) $aw += (int)($artW[$a] ?? 0);
            $aw = min(36, $aw);

            $score = $cw + $dw + $aw;
            if (!empty($ev['is_recommended'])) $score += 3;
            if (!empty($ev['is_featured'])) $score += 2;
            if (!empty($ev['is_bestseller'])) $score += 2;
            if (!empty($ev['is_special_offer'])) $score += 1;

            $bought = isset($purchasedIds[$eid]);
            if ($context === 'home' && $bought) $score -= 25;

            $reason = 'پیشنهاد فعال تیکاما';
            if ($context === 'similar') {
                if ($dw >= 16) $reason = 'از همان کارگردان';
                elseif ($aw >= 12) $reason = 'با حضور هنرمندان مشابه';
                else $reason = 'مشابه این رویداد';
            } elseif ($bought) {
                $reason = 'قبلاً خریداری کرده‌اید';
            } elseif ($dw >= 16) {
                $reason = 'بر اساس کارگردان خریدهای قبلی شما';
            } elseif ($aw >= 12) {
                $reason = 'با حضور بازیگران/هنرمندان خریدهای قبلی شما';
            } elseif ($cw >= 10) {
                $reason = 'مطابق ژانر خریدهای قبلی شما';
            }

            $scored[] = [
                'id' => $eid,
                'title' => (string)$ev['title'],
                'slug' => (string)$ev['slug'],
                'cover_image' => (string)($ev['cover_image'] ?? ''),
                'poster_image' => (string)($ev['poster_image'] ?? ''),
                'venue_name' => (string)($ev['venue_name'] ?? ''),
                'city' => (string)($ev['city'] ?? ''),
                'category_name' => (string)($ev['category_name'] ?? ''),
                'category_slug' => (string)($ev['category_slug'] ?? ''),
                'min_price_toman' => $minPrice > 0 ? $minPrice : (int)($ev['base_price_toman'] ?? 0),
                'upcoming_sessions_count' => count($valid),
                'reason_label' => $reason,
                '_bought' => ($context === 'home' && $bought) ? 1 : 0,
                '_score' => $score,
            ];
        }
        usort($scored, static fn($a, $b) => ($a['_bought'] <=> $b['_bought']) ?: (($b['_score'] <=> $a['_score']) ?: ($b['id'] <=> $a['id'])));
        $items = [];
        foreach (array_slice($scored, 0, $limit) as $row) {
            unset($row['_score'], $row['_bought']);
            $items[] = $row;
        }
        tikama_json_response(200, ['enabled' => true, 'personalized' => $personalized, 'requiresAuth' => false, 'items' => $items]);
    }

    if ($method === 'POST' && preg_match('#^/api/events/(\d+)/view$#', $path, $m)) {
        $eid = (int)$m[1];
        $visitor = tikama_eng_sanitize((string)($_SERVER['HTTP_X_TIKAMA_VISITOR'] ?? ''), 80);
        try {
            $pdo->prepare("INSERT INTO event_views (event_id, user_id, visitor_key, source) VALUES (?, ?, ?, 'direct')")
                ->execute([$eid, $authUser ? (int)$authUser['id'] : null, $visitor]);
        } catch (Throwable) {
        }
        tikama_json_response(200, ['ok' => true]);
    }

    if ($method === 'POST' && $path === '/api/recommendations/track') {
        $b = tikama_json_body();
        $eid = (int)($b['event_id'] ?? 0);
        $ctx = (($b['context'] ?? 'home') === 'similar') ? 'similar' : 'home';
        $act = (($b['action'] ?? 'impression') === 'click') ? 'click' : 'impression';
        $visitor = tikama_eng_sanitize((string)($_SERVER['HTTP_X_TIKAMA_VISITOR'] ?? ''), 80);
        if ($eid > 0) {
            try {
                $pdo->prepare('INSERT INTO recommendation_events (user_id, visitor_key, event_id, context, action) VALUES (?, ?, ?, ?, ?)')
                    ->execute([$authUser ? (int)$authUser['id'] : null, $visitor, $eid, $ctx, $act]);
            } catch (Throwable) {
            }
        }
        tikama_json_response(200, ['ok' => true]);
    }

    // 3. Review Replies & Reports
    if ($method === 'POST' && preg_match('#^/api/reviews/(\d+)/replies$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $rid = (int)$m[1];
        $b = tikama_json_body();
        $bodyText = tikama_eng_sanitize((string)($b['body'] ?? ''), 1200);
        if (strlen($bodyText) < 2) tikama_json_response(400, ['error' => 'متن پاسخ باید حداقل ۲ کاراکتر باشد.']);
        $parentId = !empty($b['parent_reply_id']) ? (int)$b['parent_reply_id'] : null;
        $depth = 1;
        if ($parentId) {
            $pSt = $pdo->prepare("SELECT depth FROM review_replies WHERE id = ? AND review_id = ? AND status = 'approved' LIMIT 1");
            $pSt->execute([$parentId, $rid]);
            $pDepth = $pSt->fetchColumn();
            if ($pDepth === false) tikama_json_response(404, ['error' => 'پاسخ والد یافت نشد.']);
            $depth = min(2, ((int)$pDepth) + 1);
        }
        $isAdmin = ($u['role'] === 'super_admin');
        $status = $isAdmin ? 'approved' : 'pending';
        $name = $isAdmin ? 'پشتیبانی / مدیریت تیکاما' : tikama_eng_sanitize((string)($u['full_name'] ?? 'کاربر تیکاما'), 80);
        $pdo->prepare('INSERT INTO review_replies (review_id, parent_reply_id, depth, user_id, author_name, body, is_admin_reply, status, moderated_by_user_id, moderated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$rid, $parentId, $depth, (int)$u['id'], $name, $bodyText, $isAdmin ? 1 : 0, $status, $isAdmin ? (int)$u['id'] : null, $isAdmin ? gmdate('Y-m-d H:i:s') : null]);
        tikama_json_response(200, ['ok' => true, 'status' => $status, 'message' => $isAdmin ? 'پاسخ رسمی منتشر شد.' : 'پاسخ شما ثبت شد و پس از تأیید مدیریت نمایش داده می‌شود.']);
    }

    if ($method === 'POST' && $path === '/api/reviews/report') {
        $u = tikama_require_auth($authUser);
        $b = tikama_json_body();
        $tType = (($b['target_type'] ?? 'review') === 'reply') ? 'reply' : 'review';
        $tId = (int)($b['target_id'] ?? 0);
        $reason = tikama_eng_sanitize((string)($b['reason'] ?? 'محتوای نامناسب'), 100);
        $details = tikama_eng_sanitize((string)($b['details'] ?? ''), 500);
        try {
            $pdo->prepare("INSERT INTO review_reports (target_type, target_id, reporter_user_id, reason, details, status) VALUES (?, ?, ?, ?, ?, 'pending')")
                ->execute([$tType, $tId, (int)$u['id'], $reason, $details]);
            tikama_json_response(200, ['ok' => true, 'message' => 'گزارش شما ثبت شد.']);
        } catch (Throwable) {
            tikama_json_response(409, ['error' => 'شما قبلاً این مورد را گزارش کرده‌اید.']);
        }
    }

    // 4. Event Gallery (Public + Admin)
    if ($method === 'GET' && preg_match('#^/api/events/(\d+)/gallery$#', $path, $m)) {
        tikama_json_response(200, ['images' => tikama_eng_get_event_gallery($pdo, (int)$m[1])]);
    }
    if ($method === 'GET' && preg_match('#^/api/admin/events/(\d+)/gallery$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        tikama_json_response(200, ['images' => tikama_eng_get_event_gallery($pdo, (int)$m[1])]);
    }
    if ($method === 'POST' && preg_match('#^/api/admin/events/(\d+)/gallery$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $eid = (int)$m[1];
        $uploadsDir = dirname(__DIR__) . '/uploads';
        if (!is_dir($uploadsDir)) @mkdir($uploadsDir, 0755, true);
        if (empty($_FILES['images'])) tikama_json_response(400, ['error' => 'حداقل یک تصویر انتخاب کنید.']);
        $files = $_FILES['images'];
        $names = is_array($files['name']) ? $files['name'] : [$files['name']];
        $tmps = is_array($files['tmp_name']) ? $files['tmp_name'] : [$files['tmp_name']];
        $sizes = is_array($files['size']) ? $files['size'] : [$files['size']];
        $allowed = ['image/jpeg' => '.jpg', 'image/png' => '.png', 'image/webp' => '.webp', 'image/gif' => '.gif'];
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $stOrd = $pdo->prepare('SELECT COALESCE(MAX(sort_order), -1) FROM event_gallery_images WHERE event_id = ?');
        $stOrd->execute([$eid]);
        $nextOrder = ((int)$stOrd->fetchColumn()) + 1;
        $added = 0;
        foreach ($tmps as $i => $tmp) {
            if (!is_uploaded_file((string)$tmp)) continue;
            if ((int)($sizes[$i] ?? 0) > 6 * 1024 * 1024) continue;
            $mime = (string)$finfo->file((string)$tmp);
            if (!isset($allowed[$mime])) continue;
            $fname = 'gallery-' . bin2hex(random_bytes(12)) . $allowed[$mime];
            if (move_uploaded_file((string)$tmp, $uploadsDir . '/' . $fname)) {
                $pdo->prepare('INSERT INTO event_gallery_images (event_id, image_url, caption, alt_text, sort_order, file_size_bytes, mime_type) VALUES (?, ?, \'\', ?, ?, ?, ?)')
                    ->execute([$eid, '/uploads/' . $fname, 'تصویر گالری', $nextOrder++, (int)$sizes[$i], $mime]);
                $added++;
            }
        }
        if ($added === 0) tikama_json_response(400, ['error' => 'هیچ تصویر معتبری آپلود نشد.']);
        tikama_eng_sync_gallery_json($pdo, $eid);
        tikama_json_response(200, ['ok' => true, 'uploadedCount' => $added, 'images' => tikama_eng_get_event_gallery($pdo, $eid)]);
    }
    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/gallery/reorder$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $eid = (int)$m[1];
        $b = tikama_json_body();
        $orderedIds = is_array($b['orderedIds'] ?? null) ? array_map('intval', $b['orderedIds']) : [];
        $upd = $pdo->prepare('UPDATE event_gallery_images SET sort_order = ?, updated_at = NOW() WHERE id = ? AND event_id = ?');
        foreach ($orderedIds as $idx => $imgId) {
            if ($imgId > 0) $upd->execute([$idx, $imgId, $eid]);
        }
        tikama_eng_sync_gallery_json($pdo, $eid);
        tikama_json_response(200, ['ok' => true, 'images' => tikama_eng_get_event_gallery($pdo, $eid)]);
    }
    if ($method === 'PUT' && preg_match('#^/api/admin/events/(\d+)/gallery/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $pdo->prepare('UPDATE event_gallery_images SET caption = ?, alt_text = ?, updated_at = NOW() WHERE id = ? AND event_id = ?')
            ->execute([tikama_eng_sanitize((string)($b['caption'] ?? ''), 200), tikama_eng_sanitize((string)($b['alt_text'] ?? ''), 200), (int)$m[2], (int)$m[1]]);
        tikama_json_response(200, ['ok' => true, 'images' => tikama_eng_get_event_gallery($pdo, (int)$m[1])]);
    }
    if ($method === 'DELETE' && preg_match('#^/api/admin/events/(\d+)/gallery/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $eid = (int)$m[1];
        $iid = (int)$m[2];
        $pdo->prepare('DELETE FROM event_gallery_images WHERE id = ? AND event_id = ?')->execute([$iid, $eid]);
        tikama_eng_sync_gallery_json($pdo, $eid);
        tikama_json_response(200, ['ok' => true, 'images' => tikama_eng_get_event_gallery($pdo, $eid)]);
    }

    // 5. Push Notifications & Customer Preferences
    if ($method === 'GET' && $path === '/api/push/config') {
        tikama_json_response(200, tikama_eng_vapid_status($env));
    }
    if ($method === 'POST' && $path === '/api/push/subscribe') {
        $u = tikama_require_auth($authUser);
        $b = tikama_json_body();
        $sub = is_array($b['subscription'] ?? null) ? $b['subscription'] : $b;
        $endpoint = trim((string)($sub['endpoint'] ?? ''));
        $p256dh = trim((string)($sub['keys']['p256dh'] ?? ($sub['p256dh'] ?? '')));
        $authKey = trim((string)($sub['keys']['auth'] ?? ($sub['auth'] ?? '')));
        if (!str_starts_with($endpoint, 'https://') || $p256dh === '' || $authKey === '') {
            tikama_json_response(400, ['error' => 'اطلاعات اشتراک اعلان نامعتبر است.']);
        }
        $pdo->prepare('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, platform, is_active) VALUES (?, ?, ?, ?, ?, 1) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth), is_active = 1, updated_at = NOW()')
            ->execute([(int)$u['id'], $endpoint, $p256dh, $authKey, tikama_eng_sanitize((string)($b['platform'] ?? 'web'), 40)]);
        tikama_json_response(200, ['ok' => true]);
    }
    if ($method === 'DELETE' && $path === '/api/push/unsubscribe') {
        $u = tikama_require_auth($authUser);
        $b = tikama_json_body();
        $endpoint = trim((string)($b['endpoint'] ?? ''));
        if ($endpoint !== '') {
            $pdo->prepare('UPDATE push_subscriptions SET is_active = 0 WHERE endpoint = ? AND user_id = ?')->execute([$endpoint, (int)$u['id']]);
        } else {
            $pdo->prepare('UPDATE push_subscriptions SET is_active = 0 WHERE user_id = ?')->execute([(int)$u['id']]);
        }
        tikama_json_response(200, ['ok' => true]);
    }
    if ($method === 'GET' && $path === '/api/customer/notification-preferences') {
        $u = tikama_require_auth($authUser);
        $uid = (int)$u['id'];
        $pdo->prepare('INSERT IGNORE INTO user_notification_preferences (user_id) VALUES (?)')->execute([$uid]);
        $st = $pdo->prepare('SELECT * FROM user_notification_preferences WHERE user_id = ? LIMIT 1');
        $st->execute([$uid]);
        $row = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        $cSt = $pdo->prepare('SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ? AND is_active = 1');
        $cSt->execute([$uid]);
        tikama_json_response(200, [
            'preferences' => [
                'notify_new_events' => (bool)(int)($row['notify_new_events'] ?? 1),
                'notify_session_changes' => (bool)(int)($row['notify_session_changes'] ?? 1),
                'notify_show_reminders' => (bool)(int)($row['notify_show_reminders'] ?? 1),
                'notify_discounts' => (bool)(int)($row['notify_discounts'] ?? 1),
            ],
            'activeSubscriptions' => (int)$cSt->fetchColumn(),
            'pushConfig' => tikama_eng_vapid_status($env),
        ]);
    }
    if ($method === 'PUT' && $path === '/api/customer/notification-preferences') {
        $u = tikama_require_auth($authUser);
        $b = tikama_json_body();
        $n1 = !empty($b['notify_new_events']) ? 1 : 0;
        $n2 = !empty($b['notify_session_changes']) ? 1 : 0;
        $n3 = !empty($b['notify_show_reminders']) ? 1 : 0;
        $n4 = !empty($b['notify_discounts']) ? 1 : 0;
        $pdo->prepare('INSERT INTO user_notification_preferences (user_id, notify_new_events, notify_session_changes, notify_show_reminders, notify_discounts) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE notify_new_events = VALUES(notify_new_events), notify_session_changes = VALUES(notify_session_changes), notify_show_reminders = VALUES(notify_show_reminders), notify_discounts = VALUES(notify_discounts), updated_at = NOW()')
            ->execute([(int)$u['id'], $n1, $n2, $n3, $n4]);
        tikama_json_response(200, ['ok' => true, 'preferences' => ['notify_new_events' => (bool)$n1, 'notify_session_changes' => (bool)$n2, 'notify_show_reminders' => (bool)$n3, 'notify_discounts' => (bool)$n4]]);
    }
    if ($method === 'GET' && $path === '/api/customer/notifications') {
        $u = tikama_require_auth($authUser);
        $uid = (int)$u['id'];
        $st = $pdo->prepare('SELECT * FROM user_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60');
        $st->execute([$uid]);
        $cSt = $pdo->prepare('SELECT COUNT(*) FROM user_notifications WHERE user_id = ? AND is_read = 0');
        $cSt->execute([$uid]);
        tikama_json_response(200, ['notifications' => $st->fetchAll(PDO::FETCH_ASSOC) ?: [], 'unreadCount' => (int)$cSt->fetchColumn()]);
    }
    if ($method === 'POST' && preg_match('#^/api/customer/notifications/(all|\d+)/read$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        if ($m[1] === 'all') {
            $pdo->prepare('UPDATE user_notifications SET is_read = 1 WHERE user_id = ?')->execute([(int)$u['id']]);
        } else {
            $pdo->prepare('UPDATE user_notifications SET is_read = 1 WHERE id = ? AND user_id = ?')->execute([(int)$m[1], (int)$u['id']]);
        }
        tikama_json_response(200, ['ok' => true]);
    }

    // 6. Admin Loyalty / Recs / Push / Replies / Reports
    if ($method === 'GET' && $path === '/api/admin/loyalty/config') {
        tikama_require_super_admin($authUser);
        tikama_json_response(200, [
            'config' => [
                'enabled' => tikama_eng_cfg($pdo, 'loyalty_enabled', '1') === '1',
                'toman_per_point' => (int)tikama_eng_cfg($pdo, 'loyalty_toman_per_point', '10000'),
                'points_per_unit' => (float)tikama_eng_cfg($pdo, 'loyalty_points_per_unit', '1'),
                'min_order_toman' => (int)tikama_eng_cfg($pdo, 'loyalty_min_order_toman', '0'),
                'allow_tier_discount' => tikama_eng_cfg($pdo, 'loyalty_allow_tier_discount', '1') === '1',
            ],
            'tiers' => tikama_eng_list_tiers($pdo, true),
        ]);
    }
    if ($method === 'PUT' && $path === '/api/admin/loyalty/config') {
        tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        tikama_eng_set_cfg($pdo, 'loyalty_enabled', !empty($b['enabled']) ? '1' : '0');
        tikama_eng_set_cfg($pdo, 'loyalty_toman_per_point', (string)max(100, (int)($b['toman_per_point'] ?? 10000)));
        tikama_eng_set_cfg($pdo, 'loyalty_points_per_unit', (string)max(0.1, (float)($b['points_per_unit'] ?? 1)));
        tikama_eng_set_cfg($pdo, 'loyalty_min_order_toman', (string)max(0, (int)($b['min_order_toman'] ?? 0)));
        tikama_eng_set_cfg($pdo, 'loyalty_allow_tier_discount', !empty($b['allow_tier_discount']) ? '1' : '0');
        tikama_json_response(200, ['ok' => true, 'config' => [
            'enabled' => tikama_eng_cfg($pdo, 'loyalty_enabled', '1') === '1',
            'toman_per_point' => (int)tikama_eng_cfg($pdo, 'loyalty_toman_per_point', '10000'),
            'points_per_unit' => (float)tikama_eng_cfg($pdo, 'loyalty_points_per_unit', '1'),
            'min_order_toman' => (int)tikama_eng_cfg($pdo, 'loyalty_min_order_toman', '0'),
            'allow_tier_discount' => tikama_eng_cfg($pdo, 'loyalty_allow_tier_discount', '1') === '1',
        ]]);
    }
    if ($method === 'GET' && $path === '/api/admin/loyalty/members') {
        tikama_require_super_admin($authUser);
        $q = trim((string)($_GET['search'] ?? ''));
        $sql = "SELECT u.id, u.full_name, u.mobile, u.email, u.role, COALESCE(la.points_balance, 0) AS points_balance, lt.name_fa AS tier_name_fa, lt.slug AS tier_slug, lt.badge_color AS tier_color,
                       (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid','completed') AND COALESCE(o.is_guest, 0) = 0) AS paid_orders_count,
                       (SELECT COALESCE(SUM(o.total_toman), 0) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid','completed') AND COALESCE(o.is_guest, 0) = 0) AS total_spent_toman
                FROM users u LEFT JOIN loyalty_accounts la ON la.user_id = u.id LEFT JOIN loyalty_tiers lt ON lt.id = la.current_tier_id";
        $params = [];
        if ($q !== '') {
            $sql .= ' WHERE u.full_name LIKE ? OR u.mobile LIKE ?';
            $params = ["%{$q}%", "%{$q}%"];
        }
        $sql .= ' ORDER BY COALESCE(la.points_balance, 0) DESC, u.id DESC LIMIT 200';
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $members = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $stats = $pdo->query('SELECT COUNT(*) AS accounts_count, COALESCE(SUM(points_balance), 0) AS total_active_points, COALESCE(SUM(lifetime_points_earned), 0) AS total_earned_points FROM loyalty_accounts')->fetch(PDO::FETCH_ASSOC) ?: ['accounts_count' => 0, 'total_active_points' => 0, 'total_earned_points' => 0];
        tikama_json_response(200, ['members' => $members, 'stats' => $stats]);
    }
    if ($method === 'GET' && $path === '/api/admin/recommendations/stats') {
        tikama_require_super_admin($authUser);
        $sum = $pdo->query("SELECT COALESCE(SUM(CASE WHEN action = 'impression' THEN 1 ELSE 0 END), 0) AS imps, COALESCE(SUM(CASE WHEN action = 'click' THEN 1 ELSE 0 END), 0) AS clicks FROM recommendation_events WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)")->fetch(PDO::FETCH_ASSOC) ?: ['imps' => 0, 'clicks' => 0];
        $imps = (int)$sum['imps'];
        $clicks = (int)$sum['clicks'];
        $views = (int)$pdo->query('SELECT COUNT(*) FROM event_views WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)')->fetchColumn();
        $favs = (int)$pdo->query('SELECT COUNT(*) FROM user_favorites')->fetchColumn();
        tikama_json_response(200, [
            'enabled' => tikama_eng_cfg($pdo, 'recs_enabled', '1') === '1',
            'impressions_30d' => $imps,
            'clicks_30d' => $clicks,
            'ctr_percent' => $imps > 0 ? round(($clicks / $imps) * 100, 1) : 0,
            'total_views_30d' => $views,
            'total_favorites' => $favs,
            'byEvent' => [],
        ]);
    }
    if ($method === 'GET' && $path === '/api/admin/push/overview') {
        tikama_require_super_admin($authUser);
        $subs = $pdo->query('SELECT COUNT(*) AS active_subs, COUNT(DISTINCT user_id) AS unique_users FROM push_subscriptions WHERE is_active = 1')->fetch(PDO::FETCH_ASSOC) ?: ['active_subs' => 0, 'unique_users' => 0];
        $hist = $pdo->query('SELECT pn.*, e.title AS event_title, u.full_name AS creator_name FROM push_notifications pn LEFT JOIN events e ON e.id = pn.event_id LEFT JOIN users u ON u.id = pn.created_by_user_id ORDER BY pn.id DESC LIMIT 50')->fetchAll(PDO::FETCH_ASSOC) ?: [];
        tikama_json_response(200, ['vapid' => tikama_eng_vapid_status($env), 'activeSubscriptions' => (int)$subs['active_subs'], 'subscribedUsers' => (int)$subs['unique_users'], 'tiers' => tikama_eng_list_tiers($pdo, false), 'history' => $hist]);
    }
    if ($method === 'POST' && $path === '/api/admin/push/send') {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $title = tikama_eng_sanitize((string)($b['title'] ?? ''), 120);
        $body = tikama_eng_sanitize((string)($b['body'] ?? ''), 500);
        if ($title === '' || $body === '') tikama_json_response(400, ['error' => 'عنوان و متن اعلان الزامی است.']);
        $users = $pdo->query('SELECT id FROM users WHERE is_active = 1')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $vapid = tikama_eng_vapid_status($env);
        $mode = $vapid['configured'] ? 'queued' : 'in_app';
        $pdo->prepare('INSERT INTO push_notifications (title, body, target_url, category, audience, sent_count, failed_count, delivery_mode, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)')
            ->execute([$title, $body, (string)($b['target_url'] ?? '/'), (string)($b['category'] ?? 'new_events'), (string)($b['audience'] ?? 'all'), count($users), $mode, (int)$admin['id']]);
        $nid = (int)$pdo->lastInsertId();
        $insU = $pdo->prepare('INSERT IGNORE INTO user_notifications (user_id, notification_id, title, body, target_url, category, is_read) VALUES (?, ?, ?, ?, ?, ?, 0)');
        foreach ($users as $uid) {
            $insU->execute([(int)$uid, $nid, $title, $body, (string)($b['target_url'] ?? '/'), (string)($b['category'] ?? 'new_events')]);
        }
        tikama_json_response(200, ['ok' => true, 'id' => $nid, 'sentCount' => count($users), 'deliveryMode' => $mode, 'vapidConfigured' => $vapid['configured']]);
    }
    if ($method === 'GET' && $path === '/api/admin/review-replies') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query("SELECT rr.*, e.title AS event_title FROM review_replies rr JOIN event_reviews r ON r.id = rr.review_id JOIN events e ON e.id = r.event_id WHERE rr.status != 'deleted' ORDER BY rr.id DESC LIMIT 200")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        tikama_json_response(200, ['replies' => $rows]);
    }
    if ($method === 'PUT' && preg_match('#^/api/admin/review-replies/(\d+)/moderate$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $st = in_array((string)($b['status'] ?? ''), ['approved', 'rejected', 'deleted'], true) ? (string)$b['status'] : 'approved';
        $pdo->prepare('UPDATE review_replies SET status = ?, moderated_by_user_id = ?, moderated_at = NOW() WHERE id = ?')->execute([$st, (int)$admin['id'], (int)$m[1]]);
        tikama_json_response(200, ['ok' => true, 'status' => $st]);
    }
    if ($method === 'DELETE' && preg_match('#^/api/admin/review-replies/(\d+)$#', $path, $m)) {
        tikama_require_super_admin($authUser);
        $pdo->prepare('DELETE FROM review_replies WHERE id = ?')->execute([(int)$m[1]]);
        tikama_json_response(200, ['ok' => true]);
    }
    if ($method === 'GET' && $path === '/api/admin/review-reports') {
        tikama_require_super_admin($authUser);
        $rows = $pdo->query('SELECT rep.*, u.full_name AS reporter_name FROM review_reports rep LEFT JOIN users u ON u.id = rep.reporter_user_id ORDER BY rep.id DESC LIMIT 200')->fetchAll(PDO::FETCH_ASSOC) ?: [];
        tikama_json_response(200, ['reports' => $rows]);
    }
    if ($method === 'PUT' && preg_match('#^/api/admin/review-reports/(\d+)/resolve$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $st = (($b['status'] ?? '') === 'dismissed') ? 'dismissed' : 'resolved';
        $pdo->prepare('UPDATE review_reports SET status = ?, resolved_by_user_id = ?, resolved_at = NOW() WHERE id = ?')->execute([$st, (int)$admin['id'], (int)$m[1]]);
        tikama_json_response(200, ['ok' => true, 'status' => $st]);
    }
    if ($method === 'POST' && preg_match('#^/api/admin/reviews/(\d+)/reply$#', $path, $m)) {
        $admin = tikama_require_super_admin($authUser);
        $b = tikama_json_body();
        $bodyText = tikama_eng_sanitize((string)($b['body'] ?? ''), 1500);
        if (strlen($bodyText) < 2) tikama_json_response(400, ['error' => 'متن پاسخ مدیریت الزامی است.']);
        $pdo->prepare("INSERT INTO review_replies (review_id, parent_reply_id, depth, user_id, author_name, body, is_admin_reply, status, moderated_by_user_id, moderated_at) VALUES (?, NULL, 1, ?, 'پشتیبانی / مدیریت تیکاما', ?, 1, 'approved', ?, NOW())")
            ->execute([(int)$m[1], (int)$admin['id'], $bodyText, (int)$admin['id']]);
        tikama_json_response(200, ['ok' => true]);
    }

    return false;
}
