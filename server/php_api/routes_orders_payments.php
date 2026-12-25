<?php
/**
 * TIKAMA | تیکاما — Orders, Gateway Initiation, Callbacks, Verification & Multi-Page Ticket PDFs
 */
declare(strict_types=1);

function tikama_load_pdf_ticket_rows(PDO $pdo, string $whereSql, array $params): array
{
    $stmt = $pdo->prepare(
        "SELECT t.*, e.title AS event_title, e.venue_name, e.complex_name, e.province, e.city, e.district,
                e.address AS venue_address, e.venue_phone, e.has_seat_map AS event_has_seat_map,
                e.pre_show_notice_html, e.pre_show_notice_style_json,
                c.name AS category_name, c.slug AS category_slug,
                s.title AS session_title, s.session_date, s.jalali_date, s.start_time, s.sale_type
         FROM tickets t
         JOIN events e ON e.id = t.event_id
         JOIN categories c ON c.id = e.category_id
         JOIN event_sessions s ON s.id = t.session_id
         WHERE t.deleted_at IS NULL AND {$whereSql}
         ORDER BY t.id ASC"
    );
    $stmt->execute($params);
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
}

function tikama_can_access_ticket(?array $user, array $ticket, ?array $order = null): bool
{
    if (!$user) {
        return false;
    }
    if (($user['role'] ?? '') === 'super_admin') {
        return true;
    }
    if (($user['role'] ?? '') === 'sales_rep' && (int)($ticket['issued_by_rep_id'] ?? 0) === (int)($user['rep_id'] ?? 0)) {
        return true;
    }
    if ((int)($ticket['user_id'] ?? 0) === (int)$user['id']) {
        return true;
    }
    if ($order && (int)($order['user_id'] ?? 0) === (int)$user['id']) {
        return true;
    }
    if (!empty($user['mobile']) && (string)($ticket['buyer_mobile'] ?? '') === (string)$user['mobile']) {
        return true;
    }
    return false;
}

function tikama_handle_orders_payments_routes(
    PDO $pdo,
    array $env,
    string $method,
    string $path,
    ?array $authUser
): bool {
    // 1. Create Order
    if ($method === 'POST' && $path === '/api/orders') {
        $body = tikama_json_body();
        $idempKey = trim((string)($body['idempotency_key'] ?? ''));
        if ($idempKey !== '') {
            $dup = $pdo->prepare('SELECT * FROM orders WHERE idempotency_key = ? LIMIT 1');
            $dup->execute([$idempKey]);
            $existing = $dup->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                $tStmt = $pdo->prepare('SELECT * FROM tickets WHERE order_id = ? AND deleted_at IS NULL ORDER BY id ASC');
                $tStmt->execute([(int)$existing['id']]);
                tikama_json_response(200, ['ok' => true, 'idempotent' => true, 'order' => $existing, 'tickets' => $tStmt->fetchAll(PDO::FETCH_ASSOC)]);
            }
        }

        $sessionId = (int)($body['session_id'] ?? $body['sessionId'] ?? 0);
        $rawSeatIds = $body['seat_ids'] ?? $body['seatIds'] ?? [];
        $seatIds = array_values(array_filter(array_map('intval', is_array($rawSeatIds) ? $rawSeatIds : [])));
        $quantity = max(1, (int)($body['quantity'] ?? (count($seatIds) ?: 1)));
        $buyerMobile = tikama_normalize_mobile((string)($body['buyer_mobile'] ?? $body['buyerMobile'] ?? ($authUser['mobile'] ?? '')));
        $names = tikama_split_name(
            (string)($body['buyer_name'] ?? $body['buyerName'] ?? ($authUser['full_name'] ?? '')),
            (string)($body['buyer_first_name'] ?? $body['buyerFirstName'] ?? ''),
            (string)($body['buyer_last_name'] ?? $body['buyerLastName'] ?? '')
        );
        $buyerEmail = trim((string)($body['buyer_email'] ?? $body['buyerEmail'] ?? ($authUser['email'] ?? '')));
        $discountCode = strtoupper(trim((string)($body['discount_code'] ?? $body['discountCode'] ?? '')));
        $requestedChannel = in_array(($body['channel'] ?? 'online'), ['online', 'representative', 'box_office', 'guest'], true)
            ? (string)$body['channel'] : 'online';
        $callerRole = (string)($authUser['role'] ?? '');
        $isPrivilegedSeller = in_array($callerRole, ['sales_rep', 'super_admin'], true);
        $channel = $isPrivilegedSeller ? $requestedChannel : 'online';
        $requestedPayMethod = in_array(($body['payment_method'] ?? $body['paymentMethod'] ?? 'online_gateway'), ['online_gateway', 'cash', 'pos_terminal', 'rep_credit', 'complimentary'], true)
            ? (string)($body['payment_method'] ?? $body['paymentMethod']) : 'online_gateway';
        $paymentMethod = $isPrivilegedSeller ? $requestedPayMethod : 'online_gateway';

        if ($sessionId <= 0 || $names['full_name'] === '' || $buyerMobile === '') {
            tikama_json_response(400, ['error' => 'مشخصات سانس، نام خریدار و شماره موبایل معتبر الزامی است.']);
        }

        $sStmt = $pdo->prepare('SELECT * FROM event_sessions WHERE id = ? LIMIT 1');
        $sStmt->execute([$sessionId]);
        $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
        if (!$sess) {
            tikama_json_response(404, ['error' => 'سانس انتخابی یافت نشد.']);
        }
        $eStmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
        $eStmt->execute([(int)$sess['event_id']]);
        $ev = $eStmt->fetch(PDO::FETCH_ASSOC);
        if (!$ev) {
            tikama_json_response(404, ['error' => 'رویداد یافت نشد.']);
        }

        $cfg = tikama_get_system_config($pdo);
        $cutoff = (int)($cfg['online_sale_cutoff_minutes'] ?? 0);
        $mode = ($channel === 'representative' || $channel === 'guest') ? 'rep' : 'online';
        $avail = tikama_evaluate_session_availability($ev, $sess, $mode, $cutoff);
        if (!$avail['allowed']) {
            tikama_json_response(400, [
                'error' => $avail['reason'],
                'server_now_iso' => $avail['server_now_iso'],
                'server_now_ms' => $avail['server_now_ms'],
                'availability' => $avail,
            ]);
        }

        $itemsToCreate = [];
        $subtotal = 0;
        if (!empty($seatIds)) {
            $ph = implode(',', array_fill(0, count($seatIds), '?'));
            $stStmt = $pdo->prepare("SELECT * FROM hall_seats WHERE id IN ({$ph}) AND session_id = ?");
            $stStmt->execute(array_merge($seatIds, [$sessionId]));
            $seatRows = $stStmt->fetchAll(PDO::FETCH_ASSOC);
            if (count($seatRows) !== count($seatIds)) {
                tikama_json_response(400, ['error' => 'برخی صندلی‌های انتخابی متعلق به این سانس نیستند.']);
            }
            foreach ($seatRows as $sr) {
                if ($sr['status'] !== 'available') {
                    tikama_json_response(409, ['error' => "صندلی {$sr['seat_code']} در حال حاضر قابل رزرو نیست."]);
                }
                $unit = (int)$sr['price_toman'] > 0 ? (int)$sr['price_toman'] : (int)$sess['price_toman'];
                $subtotal += $unit;
                $itemsToCreate[] = [
                    'seat_id' => (int)$sr['id'],
                    'seat_label' => (string)$sr['seat_code'],
                    'section_name' => (string)$sr['section_name'],
                    'unit_price_toman' => $unit,
                ];
            }
        } else {
            if ($quantity > $avail['remaining']) {
                tikama_json_response(409, ['error' => 'تعداد درخواستی بیشتر از ظرفیت باقی‌مانده است.']);
            }
            $unit = (int)$sess['price_toman'];
            $subtotal = $unit * $quantity;
            for ($i = 0; $i < $quantity; $i++) {
                $itemsToCreate[] = [
                    'seat_id' => null,
                    'seat_label' => 'پذیرش آزاد',
                    'section_name' => 'پذیرش آزاد',
                    'unit_price_toman' => $unit,
                ];
            }
        }

        $promoDiscountToman = 0;
        $hasValidPromo = false;
        $appliedDiscountId = 0;
        $cleanDiscountCode = strtoupper(trim(tikama_digits_ascii($discountCode)));
        if ($cleanDiscountCode !== '') {
            $dRes = tikama_validate_and_compute_discount(
                $pdo,
                $cleanDiscountCode,
                (int)$ev['id'],
                $sessionId,
                $seatIds,
                count($itemsToCreate),
                $subtotal,
                $buyerMobile
            );
            if (empty($dRes['valid'])) {
                tikama_json_response((int)($dRes['status'] ?? 400), ['error' => (string)($dRes['error'] ?? 'کد تخفیف معتبر نیست.')]);
            }
            $appliedDiscountId = (int)($dRes['discount']['id'] ?? 0);
            $cleanDiscountCode = (string)($dRes['code'] ?? $cleanDiscountCode);
            $promoDiscountToman = (int)($dRes['discountToman'] ?? 0);
            $hasValidPromo = true;
        }
        $pricing = tikama_compute_session_discount_breakdown($subtotal, $sess, $promoDiscountToman, $hasValidPromo);
        $discountToman = (int)$pricing['discountToman'];
        $total = (int)$pricing['totalToman'];
        $feePct = (float)($sess['site_commission_percent'] ?? $cfg['default_site_fee_percent'] ?? 5.0);
        $feeToman = (int)round($total * $feePct / 100);
        $orderNumber = 'ORD-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $gatewayId = !empty($body['gateway_id']) ? (int)$body['gateway_id'] : null;
        $repId = ($authUser && ($authUser['role'] ?? '') === 'sales_rep') ? ($authUser['rep_id'] ?? null) : null;
        $repSnap = ($authUser && $repId) ? (string)($authUser['username'] ?: $authUser['full_name']) : '';
        $isGuest = ($channel === 'guest' || $paymentMethod === 'complimentary') ? 1 : 0;

        $pdo->beginTransaction();
        try {
            if ($appliedDiscountId > 0) {
                $updDisc = $pdo->prepare('UPDATE discounts SET used_count = used_count + 1 WHERE id = ? AND (max_uses = 0 OR used_count < max_uses)');
                $updDisc->execute([$appliedDiscountId]);
                if ($updDisc->rowCount() !== 1) {
                    $pdo->rollBack();
                    tikama_json_response(409, ['error' => 'ظرفیت استفاده از این کد تخفیف هم‌اکنون به پایان رسیده است.']);
                }
            }
            $pdo->prepare(
                'INSERT INTO orders
                 (order_number, idempotency_key, user_id, rep_id, rep_username_snapshot, event_id, session_id, buyer_name, buyer_first_name, buyer_last_name, buyer_mobile, buyer_email, channel, payment_method, gateway_id, subtotal_toman, discount_code, discount_toman, discount_type, session_discount_percent, session_discount_toman, promo_discount_toman, site_fee_toman, site_fee_percent, total_toman, ticket_count, is_guest, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'pending_payment\')'
            )->execute([
                $orderNumber,
                $idempKey !== '' ? $idempKey : null,
                $authUser['id'] ?? null,
                $repId,
                $repSnap,
                (int)$ev['id'],
                $sessionId,
                $names['full_name'],
                $names['first_name'],
                $names['last_name'],
                $buyerMobile,
                $buyerEmail,
                $channel,
                $paymentMethod,
                $gatewayId,
                $subtotal,
                $hasValidPromo ? $cleanDiscountCode : '',
                $discountToman,
                $pricing['discountType'],
                $pricing['sessionDiscountPercent'],
                $pricing['sessionDiscountToman'],
                $pricing['promoDiscountToman'],
                $feeToman,
                $feePct,
                $total,
                count($itemsToCreate),
                $isGuest,
            ]);
            $orderId = (int)$pdo->lastInsertId();
            $insItem = $pdo->prepare('INSERT INTO order_items (order_id, seat_id, seat_label, section_name, unit_price_toman) VALUES (?, ?, ?, ?, ?)');
            foreach ($itemsToCreate as $it) {
                $insItem->execute([$orderId, $it['seat_id'], $it['seat_label'], $it['section_name'], $it['unit_price_toman']]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        // Auto-settle free / 100%-discounted orders immediately
        if ($total === 0) {
            $settled = tikama_finalize_order_settlement($pdo, $env, $orderId, 'FREE-' . $orderNumber, $authUser['id'] ?? null);
            if (!$settled['ok']) {
                tikama_json_response(409, ['error' => $settled['error']]);
            }
            tikama_json_response(201, ['ok' => true, 'paid' => true, 'order' => $settled['order'], 'tickets' => $settled['tickets']]);
        }

        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $oStmt->execute([$orderId]);
        tikama_json_response(201, ['ok' => true, 'paid' => false, 'order' => $oStmt->fetch(PDO::FETCH_ASSOC)]);
    }

    // 2. Initiate Payment Transaction for Order
    if ($method === 'POST' && preg_match('#^/api/orders/(\d+)/pay$#', $path, $m)) {
        $orderId = (int)$m[1];
        $body = tikama_json_body();
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $oStmt->execute([$orderId]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        if ($order['status'] === 'paid' || $order['status'] === 'completed') {
            tikama_json_response(200, ['ok' => true, 'alreadyPaid' => true, 'order_number' => $order['order_number']]);
        }
        $gwId = (int)($body['gateway_id'] ?? $order['gateway_id'] ?? 0);
        $gwRaw = $gwId > 0
            ? $pdo->query("SELECT * FROM payment_gateways WHERE id = {$gwId} AND is_active = 1 LIMIT 1")->fetch(PDO::FETCH_ASSOC)
            : $pdo->query('SELECT * FROM payment_gateways WHERE is_active = 1 ORDER BY is_default DESC, sort_order ASC LIMIT 1')->fetch(PDO::FETCH_ASSOC);

        $resNum = 'TX-' . $orderId . '-' . strtoupper(bin2hex(random_bytes(3)));
        if (!$gwRaw) {
            // Simulation fallback only when no live gateway configured yet
            $authCode = 'SIM-' . strtoupper(bin2hex(random_bytes(6)));
            $pdo->prepare(
                'INSERT INTO payment_transactions (order_id, provider_code, amount_toman, paid_amount_rial, authority, res_num, status)
                 VALUES (?, \'sandbox_sim\', ?, ?, ?, ?, \'initiated\')'
            )->execute([$orderId, (int)$order['total_toman'], (int)$order['total_toman'] * 10, $authCode, $resNum]);
            $txId = (int)$pdo->lastInsertId();
            tikama_json_response(200, [
                'ok' => true,
                'mode' => 'simulation',
                'transactionId' => $txId,
                'authority' => $authCode,
                'resNum' => $resNum,
            ]);
        }

        $gw = tikama_hydrate_payment_gateway($gwRaw, $env);
        $adapter = tikama_resolve_payment_adapter((string)$gw['provider_code']);
        if (!$adapter) {
            tikama_json_response(400, ['error' => 'آداپتور درگاه پرداخت پشتیبانی نمی‌شود.']);
        }
        $siteUrl = rtrim((string)($env['APP_URL'] ?? ''), '/');
        if ($siteUrl === '') {
            $scheme = tikama_is_https() ? 'https' : 'http';
            $siteUrl = $scheme . '://' . ((string)($_SERVER['HTTP_HOST'] ?? 'tikama.ir'));
        }
        $cbUrl = $siteUrl . '/api/payments/callback/' . rawurlencode((string)$gw['provider_code']);
        $init = $adapter->initiatePayment($gw, [
            'order_id' => $orderId,
            'order_number' => (string)$order['order_number'],
            'res_num' => $resNum,
            'amount_toman' => (int)$order['total_toman'],
            'buyer_mobile' => (string)$order['buyer_mobile'],
            'callback_url' => $cbUrl,
            'description' => 'بلیت تیکاما - سفارش ' . $order['order_number'],
        ]);
        if (empty($init['ok'])) {
            tikama_json_response(502, ['error' => (string)($init['error_message'] ?? 'خطا در اتصال به درگاه پرداخت')]);
        }
        $authCode = (string)($init['authority'] ?? $resNum);
        $pdo->prepare(
            'INSERT INTO payment_transactions (order_id, gateway_id, provider_code, amount_toman, paid_amount_rial, authority, res_num, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, \'initiated\')'
        )->execute([$orderId, (int)$gw['id'], (string)$gw['provider_code'], (int)$order['total_toman'], (int)($init['amount_rial'] ?? ((int)$order['total_toman'] * 10)), $authCode, $resNum]);
        $txId = (int)$pdo->lastInsertId();
        $pdo->prepare('UPDATE orders SET payment_authority = ?, gateway_id = ? WHERE id = ?')->execute([$authCode, (int)$gw['id'], $orderId]);
        tikama_json_response(200, [
            'ok' => true,
            'mode' => 'gateway',
            'transactionId' => $txId,
            'authority' => $authCode,
            'resNum' => $resNum,
            'redirectUrl' => $init['redirect_url'] ?? '',
            'redirectMethod' => $init['redirect_method'] ?? 'GET',
            'formFields' => $init['form_fields'] ?? null,
        ]);
    }

    // 3. Sandbox Simulate & Verify
    if ($method === 'POST' && $path === '/api/payments/gateway-simulate') {
        $body = tikama_json_body();
        $orderId = (int)($body['order_id'] ?? $body['orderId'] ?? 0);
        $outcome = (string)($body['outcome'] ?? 'success');
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
        $oStmt->execute([$orderId]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        $txStmt = $pdo->prepare('SELECT * FROM payment_transactions WHERE order_id = ? ORDER BY id DESC LIMIT 1');
        $txStmt->execute([$orderId]);
        $tx = $txStmt->fetch(PDO::FETCH_ASSOC);
        if ($outcome !== 'success') {
            if ($tx) {
                $pdo->prepare('UPDATE payment_transactions SET status = \'failed\', error_message = \'تراکنش ناموفق شبیه‌سازی\' WHERE id = ?')->execute([(int)$tx['id']]);
            }
            $pdo->prepare('UPDATE orders SET status = \'failed\' WHERE id = ? AND status = \'pending_payment\'')->execute([$orderId]);
            tikama_json_response(200, ['ok' => false, 'status' => 'failed']);
        }
        tikama_json_response(200, ['ok' => true, 'status' => 'ready_to_verify', 'authority' => $tx['authority'] ?? ($order['payment_authority'] ?: 'SIM-OK')]);
    }

    if ($method === 'POST' && $path === '/api/payments/verify') {
        $body = tikama_json_body();
        $orderId = (int)($body['order_id'] ?? $body['orderId'] ?? 0);
        $orderNumber = trim((string)($body['order_number'] ?? $body['orderNumber'] ?? ''));
        $oStmt = $orderId > 0
            ? $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
            : $pdo->prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1');
        $oStmt->execute([$orderId > 0 ? $orderId : $orderNumber]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        $settled = tikama_finalize_order_settlement($pdo, $env, (int)$order['id'], 'REF-' . strtoupper(bin2hex(random_bytes(4))), $authUser['id'] ?? null);
        if (!$settled['ok']) {
            tikama_json_response(!empty($settled['conflict']) ? 409 : 400, ['error' => $settled['error']]);
        }
        $pdo->prepare('UPDATE payment_transactions SET status = \'verified\', verified_at = NOW() WHERE order_id = ? AND status = \'initiated\'')->execute([(int)$order['id']]);
        tikama_json_response(200, ['ok' => true, 'order' => $settled['order'], 'tickets' => $settled['tickets']]);
    }

    // 4. Real Bank Gateway Callback + Result + Inquire
    if (preg_match('#^/api/payments/callback/([^/]+)$#', $path, $m)) {
        $provider = urldecode($m[1]);
        $payload = array_merge($_GET, $_POST, tikama_json_body());
        $result = tikama_handle_gateway_callback($pdo, $env, $provider, $payload);
        $qs = http_build_query([
            'order' => $result['order_number'] ?? '',
            'status' => $result['status'] ?? 'failed',
            'ref' => $result['ref_id'] ?? '',
            'msg' => $result['message'] ?? '',
        ]);
        header('Location: /payment-result?' . $qs, true, 302);
        exit;
    }

    if ($method === 'GET' && preg_match('#^/api/payments/result/([^/]+)$#', $path, $m)) {
        $ordNum = urldecode($m[1]);
        $stmt = $pdo->prepare(
            'SELECT o.*, e.title AS event_title, e.slug AS event_slug, e.venue_name, e.city,
                    s.title AS session_title, s.jalali_date, s.start_time
             FROM orders o
             JOIN events e ON e.id = o.event_id
             JOIN event_sessions s ON s.id = o.session_id
             WHERE o.order_number = ? LIMIT 1'
        );
        $stmt->execute([$ordNum]);
        $order = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        $txStmt = $pdo->prepare('SELECT id, provider_code, amount_toman, ref_id, authority, status, error_message, created_at, verified_at FROM payment_transactions WHERE order_id = ? ORDER BY id DESC LIMIT 1');
        $txStmt->execute([(int)$order['id']]);
        $tx = $txStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        $tickets = [];
        if ($order['status'] === 'paid' || $order['status'] === 'completed') {
            $tStmt = $pdo->prepare('SELECT * FROM tickets WHERE order_id = ? AND deleted_at IS NULL ORDER BY id ASC');
            $tStmt->execute([(int)$order['id']]);
            $tickets = $tStmt->fetchAll(PDO::FETCH_ASSOC);
        }
        tikama_json_response(200, ['order' => $order, 'transaction' => $tx, 'tickets' => $tickets]);
    }

    if ($method === 'POST' && preg_match('#^/api/payments/transactions/(\d+)/inquire$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $txId = (int)$m[1];
        $txStmt = $pdo->prepare('SELECT pt.*, o.user_id AS owner_id FROM payment_transactions pt JOIN orders o ON o.id = pt.order_id WHERE pt.id = ? LIMIT 1');
        $txStmt->execute([$txId]);
        $tx = $txStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tx) {
            tikama_json_response(404, ['error' => 'تراکنش یافت نشد.']);
        }
        if ($u['role'] !== 'super_admin' && (int)$tx['owner_id'] !== (int)$u['id']) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $gwRaw = !empty($tx['gateway_id']) ? $pdo->query('SELECT * FROM payment_gateways WHERE id = ' . (int)$tx['gateway_id'])->fetch(PDO::FETCH_ASSOC) : null;
        $gw = $gwRaw ? tikama_hydrate_payment_gateway($gwRaw, $env) : null;
        $adapter = $gw ? tikama_resolve_payment_adapter((string)$gw['provider_code']) : null;
        if (!$gw || !$adapter) {
            tikama_json_response(200, ['status' => $tx['status'], 'message' => 'تراکنش بدون آداپتور بانکی است.']);
        }
        $inq = $adapter->inquireTransaction($gw, (string)$tx['authority'], (string)$tx['ref_id'], (int)$tx['amount_toman']);
        if (($inq['outcome'] ?? '') === 'verified') {
            $settle = tikama_finalize_order_settlement($pdo, $env, (int)$tx['order_id'], (string)($inq['ref_id'] ?? $tx['ref_id']), (int)$u['id']);
            if ($settle['ok']) {
                $pdo->prepare('UPDATE payment_transactions SET status = \'verified\', verified_at = NOW() WHERE id = ?')->execute([$txId]);
                tikama_json_response(200, ['status' => 'paid', 'message' => 'تراکنش استعلام و تأیید نهایی شد.']);
            }
        }
        tikama_json_response(200, ['status' => $tx['status'], 'message' => (string)($inq['error_message'] ?? 'وضعیت تراکنش به‌روزرسانی شد.')]);
    }

    // 5. Tickets Lookup & Multi-Page PDF Streaming
    if ($method === 'GET' && preg_match('#^/api/tickets/by-order/([^/]+)$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $ordNum = urldecode($m[1]);
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1');
        $oStmt->execute([$ordNum]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        if ($u['role'] !== 'super_admin' && (int)$order['user_id'] !== (int)$u['id'] && (string)$order['buyer_mobile'] !== (string)$u['mobile']) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $tickets = tikama_load_pdf_ticket_rows($pdo, 't.order_id = ?', [(int)$order['id']]);
        tikama_json_response(200, ['order' => $order, 'tickets' => $tickets]);
    }

    if ($method === 'GET' && preg_match('#^/api/tickets/(\d+)/pdf$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $rows = tikama_load_pdf_ticket_rows($pdo, 't.id = ?', [(int)$m[1]]);
        if (empty($rows)) {
            tikama_json_response(404, ['error' => 'بلیت یافت نشد.']);
        }
        if (!tikama_can_access_ticket($u, $rows[0])) {
            tikama_json_response(403, ['error' => 'شما مجوز دانلود این بلیت را ندارید.']);
        }
        $pdf = tikama_build_tickets_pdf_bytes($rows);
        tikama_stream_pdf_bytes($pdf, 'TIKAMA-' . ($rows[0]['ticket_number'] ?: $rows[0]['id']) . '.pdf');
    }

    if ($method === 'GET' && preg_match('#^/api/tickets/by-number/([^/]+)/pdf$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $num = tikama_digits_ascii(urldecode($m[1]));
        $rows = tikama_load_pdf_ticket_rows($pdo, 't.ticket_number = ?', [$num]);
        if (empty($rows)) {
            tikama_json_response(404, ['error' => 'بلیت یافت نشد.']);
        }
        if (!tikama_can_access_ticket($u, $rows[0])) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $pdf = tikama_build_tickets_pdf_bytes($rows);
        tikama_stream_pdf_bytes($pdf, 'TIKAMA-' . $num . '.pdf');
    }

    if ($method === 'GET' && preg_match('#^/api/orders/([^/]+)/tickets\.pdf$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $ordNum = urldecode($m[1]);
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1');
        $oStmt->execute([$ordNum]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            tikama_json_response(404, ['error' => 'سفارش یافت نشد.']);
        }
        $rows = tikama_load_pdf_ticket_rows($pdo, 't.order_id = ?', [(int)$order['id']]);
        if (empty($rows)) {
            tikama_json_response(404, ['error' => 'بلیتی برای این سفارش صادر نشده است.']);
        }
        if (!tikama_can_access_ticket($u, $rows[0], $order)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $pdf = tikama_build_tickets_pdf_bytes($rows);
        tikama_stream_pdf_bytes($pdf, 'TIKAMA-' . $ordNum . '.pdf');
    }

    if ($method === 'POST' && $path === '/api/tickets/batch-pdf') {
        $u = tikama_require_auth($authUser);
        $body = tikama_json_body();
        $ids = array_values(array_filter(array_map('intval', (array)($body['ticketIds'] ?? $body['ticket_ids'] ?? []))));
        if (empty($ids)) {
            tikama_json_response(400, ['error' => 'حداقل یک بلیت را انتخاب کنید.']);
        }
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $rows = tikama_load_pdf_ticket_rows($pdo, "t.id IN ({$ph})", $ids);
        if (empty($rows)) {
            tikama_json_response(404, ['error' => 'بلیت‌ها یافت نشدند.']);
        }
        foreach ($rows as $r) {
            if (!tikama_can_access_ticket($u, $r)) {
                tikama_json_response(403, ['error' => 'دسترسی به یکی از بلیت‌های انتخابی مجاز نیست.']);
            }
        }
        $pdf = tikama_build_tickets_pdf_bytes($rows);
        tikama_stream_pdf_bytes($pdf, 'tikama-tickets-batch.pdf');
    }

    if ($method === 'POST' && preg_match('#^/api/tickets/(\d+)/send-pdf$#', $path, $m)) {
        $u = tikama_require_auth($authUser);
        $rows = tikama_load_pdf_ticket_rows($pdo, 't.id = ?', [(int)$m[1]]);
        if (empty($rows)) {
            tikama_json_response(404, ['error' => 'بلیت یافت نشد.']);
        }
        $t = $rows[0];
        if (!tikama_can_access_ticket($u, $t)) {
            tikama_json_response(403, ['error' => 'دسترسی غیرمجاز است.']);
        }
        $mobile = (string)($t['buyer_mobile'] ?: $u['mobile']);
        $res = tikama_send_sms_event($pdo, $env, 'order_paid', $mobile, [
            'name' => (string)$t['buyer_name'],
            'ticket_number' => (string)($t['ticket_number'] ?: $t['ticket_code']),
            'event' => (string)$t['event_title'],
        ], 'بلیت تیکاما شماره ' . ($t['ticket_number'] ?: $t['ticket_code']) . ' آماده دانلود است.');
        tikama_json_response(200, ['ok' => true, 'pdf_url' => '/api/tickets/' . (int)$t['id'] . '/pdf', 'sms' => $res]);
    }

    return false;
}
