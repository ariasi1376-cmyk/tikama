<?php
/**
 * TIKAMA Connect — Pure PHP 8.2 + MariaDB Gateway Callback, SMS & Atomic Settlement Router
 */
declare(strict_types=1);

require_once __DIR__ . '/../src/Connect/Support/HttpClient.php';
require_once __DIR__ . '/../src/Connect/Contracts/PaymentGatewayInterface.php';
require_once __DIR__ . '/../src/Connect/Contracts/SmsProviderInterface.php';
require_once __DIR__ . '/../src/Connect/Payment/ZarinPalAdapter.php';
require_once __DIR__ . '/../src/Connect/Payment/PayPingAdapter.php';
require_once __DIR__ . '/../src/Connect/Payment/SepAdapter.php';
require_once __DIR__ . '/../src/Connect/Payment/PayStarAdapter.php';
require_once __DIR__ . '/../src/Connect/Sms/PinoSmsAdapter.php';
require_once __DIR__ . '/../src/Connect/Sms/KavenegarAdapter.php';
require_once __DIR__ . '/../src/Connect/Sms/IpPanelAdapter.php';
require_once __DIR__ . '/../src/Connect/Sms/SmsIrAdapter.php';
require_once __DIR__ . '/../src/Connect/Sms/PayamakPanelAdapter.php';

use Tikama\Connect\Contracts\PaymentGatewayInterface;
use Tikama\Connect\Contracts\SmsProviderInterface;
use Tikama\Connect\Payment\PayPingAdapter;
use Tikama\Connect\Payment\PayStarAdapter;
use Tikama\Connect\Payment\SepAdapter;
use Tikama\Connect\Payment\ZarinPalAdapter;
use Tikama\Connect\Sms\IpPanelAdapter;
use Tikama\Connect\Sms\KavenegarAdapter;
use Tikama\Connect\Sms\PayamakPanelAdapter;
use Tikama\Connect\Sms\PinoSmsAdapter;
use Tikama\Connect\Sms\SmsIrAdapter;

function tikama_resolve_payment_adapter(string $code): ?PaymentGatewayInterface
{
    return match (strtolower(trim($code))) {
        'zarinpal' => new ZarinPalAdapter(),
        'payping' => new PayPingAdapter(),
        'sep', 'saman' => new SepAdapter(),
        'paystar' => new PayStarAdapter(),
        default => null,
    };
}

function tikama_resolve_sms_adapter(string $code): ?SmsProviderInterface
{
    return match (strtolower(trim($code))) {
        'kavenegar' => new KavenegarAdapter(),
        'pino', 'pinosms' => new PinoSmsAdapter(),
        'ippanel', 'farazsms' => new IpPanelAdapter(),
        'smsir' => new SmsIrAdapter(),
        'melipayamak', 'farapayamak', 'payamak_panel' => new PayamakPanelAdapter(),
        default => null,
    };
}

function tikama_send_sms_event(
    PDO $pdo,
    array $env,
    string $eventKey,
    string $mobileRaw,
    array $vars = [],
    string $fallbackMessage = ''
): array {
    $mobile = tikama_normalize_mobile($mobileRaw);
    if ($mobile === '') {
        return ['ok' => false, 'status' => 'failed', 'error' => 'شماره موبایل نامعتبر است.'];
    }

    $tplStmt = $pdo->prepare('SELECT * FROM sms_templates WHERE event_key = ? LIMIT 1');
    $tplStmt->execute([$eventKey]);
    $tpl = $tplStmt->fetch(PDO::FETCH_ASSOC);

    if ($tpl && !(int)$tpl['is_active']) {
        return ['ok' => true, 'status' => 'skipped', 'message' => 'قالب پیامک غیرفعال است.'];
    }

    $body = $fallbackMessage !== '' ? $fallbackMessage : (string)($tpl['body'] ?? '');
    foreach ($vars as $k => $v) {
        $body = str_replace('{' . $k . '}', (string)$v, $body);
    }
    if ($body === '') {
        $body = "تیکاما: " . implode(' · ', array_values($vars));
    }

    $gw = $pdo->query('SELECT * FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1')->fetch(PDO::FETCH_ASSOC);
    if (!$gw) {
        $pdo->prepare('INSERT INTO sms_logs (gateway_id, recipient_mobile, event_key, message_body, sending_type, status, provider_response) VALUES (NULL, ?, ?, ?, \'webservice\', \'queued\', \'no_active_gateway\')')
            ->execute([$mobile, $eventKey, $body]);
        return ['ok' => false, 'status' => 'queued', 'message' => 'درگاه پیامکی فعال تنظیم نشده است.'];
    }

    $gw = tikama_hydrate_sms_gateway($gw, $env);
    $adapter = tikama_resolve_sms_adapter((string)$gw['provider_code']);
    if (!$adapter) {
        $pdo->prepare('INSERT INTO sms_logs (gateway_id, recipient_mobile, event_key, message_body, sending_type, status, provider_response) VALUES (?, ?, ?, ?, \'webservice\', \'failed\', \'unsupported_provider\')')
            ->execute([(int)$gw['id'], $mobile, $eventKey, $body]);
        return ['ok' => false, 'status' => 'failed', 'message' => 'آداپتور پیامک پشتیبانی نمی‌شود.'];
    }

    $patStmt = $pdo->prepare('SELECT * FROM sms_provider_patterns WHERE provider_code = ? AND event_key = ? AND is_active = 1 LIMIT 1');
    $patStmt->execute([(string)$gw['provider_code'], $eventKey]);
    $pattern = $patStmt->fetch(PDO::FETCH_ASSOC);
    $patternCode = (string)($pattern['template_code'] ?? $tpl['provider_pattern_code'] ?? '');
    $sendingType = $patternCode !== '' ? 'pattern' : 'webservice';

    try {
        $res = $adapter->sendSms($gw, [
            'recipient_mobile' => $mobile,
            'message' => $body,
            'sending_type' => $sendingType,
            'pattern_code' => $patternCode,
            'params' => $vars,
        ]);
        $status = !empty($res['ok']) ? 'sent' : 'failed';
        $pdo->prepare(
            'INSERT INTO sms_logs (gateway_id, recipient_mobile, event_key, message_body, sending_type, pattern_code, provider_message_id, bulk_id, status, provider_response)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            (int)$gw['id'],
            $mobile,
            $eventKey,
            $body,
            $sendingType,
            $patternCode,
            (string)($res['provider_message_id'] ?? ''),
            (string)($res['bulk_id'] ?? ''),
            $status,
            (string)($res['provider_response'] ?? ''),
        ]);
        return $res + ['log_status' => $status];
    } catch (Throwable $e) {
        tikama_write_error_log($pdo, ['source' => 'php_sms', 'level' => 'warning', 'message' => 'SMS send failed: ' . $e->getMessage()]);
        return ['ok' => false, 'status' => 'failed', 'error' => $e->getMessage()];
    }
}

function tikama_cancel_conflicted_order(PDO $pdo, int $orderId, string $reason, ?int $actorUserId = null): void
{
    $pdo->prepare('UPDATE orders SET status = \'failed\' WHERE id = ? AND status = \'pending_payment\'')
        ->execute([$orderId]);
    $pdo->prepare('INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, \'pending_payment\', \'failed\', ?, ?)')
        ->execute([$orderId, $reason, $actorUserId]);
}

function tikama_finalize_order_settlement(
    PDO $pdo,
    array $env,
    int $orderId,
    string $paymentRef = '',
    ?int $actorUserId = null
): array {
    $secret = tikama_session_secret($env);
    $pdo->beginTransaction();
    try {
        $oStmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? FOR UPDATE');
        $oStmt->execute([$orderId]);
        $order = $oStmt->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            $pdo->rollBack();
            return ['ok' => false, 'conflict' => false, 'error' => 'سفارش یافت نشد.'];
        }

        if ($order['status'] === 'paid' || $order['status'] === 'completed') {
            $tStmt = $pdo->prepare('SELECT * FROM tickets WHERE order_id = ? AND deleted_at IS NULL ORDER BY id ASC');
            $tStmt->execute([$orderId]);
            $existingTickets = $tStmt->fetchAll(PDO::FETCH_ASSOC);
            $pdo->commit();
            return ['ok' => true, 'alreadyPaid' => true, 'order' => $order, 'tickets' => $existingTickets];
        }

        if ($order['status'] !== 'pending_payment') {
            $pdo->rollBack();
            return ['ok' => false, 'conflict' => true, 'error' => 'وضعیت سفارش اجازه تکمیل پرداخت را نمی‌دهد.'];
        }

        $sStmt = $pdo->prepare('SELECT * FROM event_sessions WHERE id = ? FOR UPDATE');
        $sStmt->execute([(int)$order['session_id']]);
        $sess = $sStmt->fetch(PDO::FETCH_ASSOC);
        if (!$sess) {
            tikama_cancel_conflicted_order($pdo, $orderId, 'سانس یافت نشد', $actorUserId);
            $pdo->commit();
            return ['ok' => false, 'conflict' => true, 'error' => 'سانس انتخابی یافت نشد.'];
        }

        $eStmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
        $eStmt->execute([(int)$order['event_id']]);
        $ev = $eStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $itemsStmt = $pdo->prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
        $itemsStmt->execute([$orderId]);
        $items = $itemsStmt->fetchAll(PDO::FETCH_ASSOC);
        if (count($items) === 0) {
            $pdo->rollBack();
            return ['ok' => false, 'conflict' => true, 'error' => 'آیتم‌های سفارش خالی است.'];
        }

        $seatIds = array_values(array_filter(array_map(static fn (array $it) => !empty($it['seat_id']) ? (int)$it['seat_id'] : 0, $items)));
        $seatsById = [];
        if (count($seatIds) > 0) {
            $ph = implode(',', array_fill(0, count($seatIds), '?'));
            $seatLock = $pdo->prepare("SELECT * FROM hall_seats WHERE id IN ({$ph}) FOR UPDATE");
            $seatLock->execute($seatIds);
            foreach ($seatLock->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $seatsById[(int)$row['id']] = $row;
            }
            foreach ($seatIds as $sid) {
                if (!isset($seatsById[$sid]) || $seatsById[$sid]['status'] !== 'available') {
                    tikama_cancel_conflicted_order($pdo, $orderId, 'تداخل رزرو صندلی هم‌زمان', $actorUserId);
                    $pdo->commit();
                    return ['ok' => false, 'conflict' => true, 'error' => 'یکی از صندلی‌های انتخابی پیش‌تر رزرو شده است.'];
                }
            }
        } else {
            $rem = max(0, (int)$sess['capacity'] - (int)$sess['sold_count']);
            if ($rem < count($items)) {
                tikama_cancel_conflicted_order($pdo, $orderId, 'ظرفیت سانس تکمیل شد', $actorUserId);
                $pdo->commit();
                return ['ok' => false, 'conflict' => true, 'error' => 'ظرفیت باقی‌مانده سانس کافی نیست.'];
            }
        }

        // Discount concurrency check
        if (!empty($order['discount_code'])) {
            $dStmt = $pdo->prepare('SELECT * FROM discounts WHERE code = ? FOR UPDATE');
            $dStmt->execute([(string)$order['discount_code']]);
            $disc = $dStmt->fetch(PDO::FETCH_ASSOC);
            if ($disc && (int)$disc['max_uses'] > 0 && (int)$disc['used_count'] >= (int)$disc['max_uses']) {
                tikama_cancel_conflicted_order($pdo, $orderId, 'ظرفیت کد تخفیف به پایان رسید', $actorUserId);
                $pdo->commit();
                return ['ok' => false, 'conflict' => true, 'error' => 'سقف استفاده از کد تخفیف تکمیل شده است.'];
            }
            if ($disc) {
                $pdo->prepare('UPDATE discounts SET used_count = used_count + 1 WHERE id = ?')->execute([(int)$disc['id']]);
            }
        }

        $sharedTicketNumber = (string)($order['ticket_number'] ?? '');
        if ($sharedTicketNumber === '') {
            $sharedTicketNumber = tikama_generate_8digit_ticket_number($pdo, $orderId);
        }

        // Template snapshot
        $tplStmt = $pdo->prepare('SELECT * FROM ticket_templates WHERE event_id = ? LIMIT 1');
        $tplStmt->execute([(int)$order['event_id']]);
        $tplRow = $tplStmt->fetch(PDO::FETCH_ASSOC);
        if (!$tplRow) {
            $tplRow = $pdo->query('SELECT * FROM ticket_templates WHERE event_id IS NULL LIMIT 1')->fetch(PDO::FETCH_ASSOC) ?: [];
        }
        $tplVer = (int)($tplRow['version'] ?? 1);
        $tplJson = json_encode($tplRow, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        // Allocate seats & update session counters
        $isGuest = !empty($order['is_guest']);
        $targetSeatStatus = $isGuest ? 'guest' : 'sold';
        $updSeat = $pdo->prepare('UPDATE hall_seats SET status = ?, order_id = ? WHERE id = ?');
        foreach ($seatIds as $sid) {
            $updSeat->execute([$targetSeatStatus, $orderId, $sid]);
        }

        $newSold = (int)$sess['sold_count'] + count($items);
        $newGuest = (int)$sess['guest_count'] + ($isGuest ? count($items) : 0);
        $newSessStatus = $newSold >= (int)$sess['capacity'] ? 'sold_out' : (string)$sess['status'];
        $newOnlineStatus = $newSold >= (int)$sess['capacity'] ? 'sold_out' : (string)$sess['online_sale_status'];
        $pdo->prepare('UPDATE event_sessions SET sold_count = ?, guest_count = ?, status = ?, online_sale_status = ? WHERE id = ?')
            ->execute([$newSold, $newGuest, $newSessStatus, $newOnlineStatus, (int)$sess['id']]);

        $pdo->prepare('UPDATE orders SET status = \'paid\', payment_ref = COALESCE(NULLIF(?, \'\'), payment_ref), ticket_number = ?, paid_at = NOW() WHERE id = ?')
            ->execute([$paymentRef, $sharedTicketNumber, $orderId]);
        $pdo->prepare('INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, \'pending_payment\', \'paid\', ?, ?)')
            ->execute([$orderId, 'تأیید و صدور بلیت شماره ' . $sharedTicketNumber, $actorUserId]);

        $insTicket = $pdo->prepare(
            'INSERT INTO tickets
             (ticket_code, ticket_number, reservation_code, qr_token, order_id, user_id, event_id, session_id, seat_label, section_name, row_label, seat_number, sale_type, buyer_name, buyer_mobile, price_toman, is_guest, issued_by_rep_id, rep_username_snapshot, template_version, template_snapshot_json, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'valid\')'
        );

        $saleType = (($sess['sale_type'] ?? '') === 'capacity' || empty($seatIds)) ? 'capacity' : 'seated';
        $createdTickets = [];
        foreach ($items as $idx => $item) {
            $seatRow = !empty($item['seat_id']) && isset($seatsById[(int)$item['seat_id']]) ? $seatsById[(int)$item['seat_id']] : null;
            $rowLabel = $saleType === 'capacity' ? '—' : (string)($seatRow['row_label'] ?? '');
            $seatNum = $saleType === 'capacity' ? '—' : (string)($seatRow['seat_number'] ?? '');
            $seatLabel = $saleType === 'capacity' ? 'پذیرش آزاد' : (string)($item['seat_label'] ?? '');
            $ticketCode = $sharedTicketNumber . ($idx === 0 ? '' : '-' . ($idx + 1));
            $qrToken = tikama_sign_tkm8_qr($sharedTicketNumber, (int)$order['event_id'], (int)$order['session_id'], $secret);
            if ($idx > 0) {
                $qrToken .= '-' . ($idx + 1);
            }

            $insTicket->execute([
                $ticketCode,
                $sharedTicketNumber,
                $sharedTicketNumber,
                $qrToken,
                $orderId,
                $order['user_id'],
                (int)$order['event_id'],
                (int)$order['session_id'],
                $seatLabel,
                (string)$item['section_name'],
                $rowLabel,
                $seatNum,
                $saleType,
                (string)$order['buyer_name'],
                (string)$order['buyer_mobile'],
                (int)$item['unit_price_toman'],
                $isGuest ? 1 : 0,
                $order['rep_id'],
                (string)($order['rep_username_snapshot'] ?? ''),
                $tplVer,
                $tplJson,
            ]);
            $tid = (int)$pdo->lastInsertId();
            $createdTickets[] = [
                'id' => $tid,
                'ticket_code' => $ticketCode,
                'ticket_number' => $sharedTicketNumber,
                'reservation_code' => $sharedTicketNumber,
                'qr_token' => $qrToken,
                'seat_label' => $seatLabel,
                'section_name' => (string)$item['section_name'],
                'row_label' => $rowLabel,
                'seat_number' => $seatNum,
                'price_toman' => (int)$item['unit_price_toman'],
            ];
        }

        // Sync audience contact link
        tikama_upsert_contact_link($pdo, [
            'mobile' => (string)$order['buyer_mobile'],
            'full_name' => (string)$order['buyer_name'],
            'first_name' => (string)($order['buyer_first_name'] ?? ''),
            'last_name' => (string)($order['buyer_last_name'] ?? ''),
            'email' => (string)($order['buyer_email'] ?? ''),
            'source' => $isGuest ? 'guest_ticket' : (($order['channel'] ?? '') === 'representative' ? 'rep_sale' : 'purchase'),
            'relation_type' => $isGuest ? 'guest_ticket' : (($order['channel'] ?? '') === 'representative' ? 'rep_sale' : 'purchase'),
            'event_id' => (int)$order['event_id'],
            'session_id' => (int)$order['session_id'],
            'order_id' => $orderId,
            'ticket_id' => $createdTickets[0]['id'] ?? null,
            'event_title' => (string)($ev['title'] ?? ''),
            'session_title' => (string)($sess['title'] ?? ''),
            'session_jalali' => (string)($sess['jalali_date'] ?? ''),
        ]);

        tikama_audit_log($pdo, $actorUserId, (string)$order['buyer_name'], 'order_paid_and_issued', 'order', $orderId, [
            'order_number' => $order['order_number'],
            'ticket_number' => $sharedTicketNumber,
            'count' => count($createdTickets),
        ]);

        $pdo->commit();

        // Dispatch confirmation SMS outside transaction
        tikama_send_sms_event($pdo, $env, 'order_paid', (string)$order['buyer_mobile'], [
            'name' => (string)$order['buyer_name'],
            'order_number' => (string)$order['order_number'],
            'ticket_number' => $sharedTicketNumber,
            'event' => (string)($ev['title'] ?? ''),
            'date' => (string)($sess['jalali_date'] ?? ''),
            'time' => (string)($sess['start_time'] ?? ''),
        ]);

        $order['status'] = 'paid';
        $order['ticket_number'] = $sharedTicketNumber;
        return ['ok' => true, 'alreadyPaid' => false, 'order' => $order, 'tickets' => $createdTickets];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function tikama_handle_gateway_callback(PDO $pdo, array $env, string $providerCode, array $payload): array
{
    $authority = (string)($payload['Authority'] ?? $payload['authority'] ?? $payload['paymentCode'] ?? $payload['Token'] ?? '');
    $resNum = (string)($payload['ResNum'] ?? $payload['res_num'] ?? $payload['order_id'] ?? $payload['clientRefId'] ?? '');

    $stmt = $resNum !== ''
        ? $pdo->prepare('SELECT * FROM payment_transactions WHERE res_num = ? ORDER BY id DESC LIMIT 1')
        : $pdo->prepare('SELECT * FROM payment_transactions WHERE authority = ? ORDER BY id DESC LIMIT 1');
    $stmt->execute([$resNum !== '' ? $resNum : $authority]);
    $tx = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$tx) {
        return ['status' => 'not_found', 'message' => 'تراکنش یافت نشد.'];
    }
    if ($tx['status'] === 'verified') {
        $o = $pdo->prepare('SELECT order_number, ticket_number FROM orders WHERE id = ? LIMIT 1');
        $o->execute([(int)$tx['order_id']]);
        $ord = $o->fetch(PDO::FETCH_ASSOC) ?: [];
        return [
            'status' => 'paid',
            'order_number' => (string)($ord['order_number'] ?? ''),
            'ticket_number' => (string)($ord['ticket_number'] ?? ''),
            'ref_id' => $tx['ref_id'],
            'message' => 'پرداخت قبلاً تأیید شده است.',
        ];
    }

    $gwStmt = $pdo->prepare('SELECT * FROM payment_gateways WHERE id = ? LIMIT 1');
    $gwStmt->execute([$tx['gateway_id']]);
    $gwRaw = $gwStmt->fetch(PDO::FETCH_ASSOC);
    $gw = $gwRaw ? tikama_hydrate_payment_gateway($gwRaw, $env) : null;
    $adapter = $gw ? tikama_resolve_payment_adapter((string)$gw['provider_code']) : null;
    if (!$gw || !$adapter) {
        return ['status' => 'failed', 'message' => 'آداپتور درگاه معتبر نیست.'];
    }

    $verify = $adapter->verifyCallback($gw, [
        'order_id' => (int)$tx['order_id'],
        'res_num' => (string)$tx['res_num'],
        'amount_toman' => (int)$tx['amount_toman'],
        'expected_authority' => (string)$tx['authority'],
        'expected_bank_ref_num' => (string)($tx['rrn'] ?? ''),
        'callback_payload' => $payload,
    ]);

    if ($verify['outcome'] === 'verifying') {
        $pdo->prepare('UPDATE payment_transactions SET status = \'verifying\', ref_id = COALESCE(NULLIF(?, \'\'), ref_id), error_message = ?, raw_callback_json = ? WHERE id = ?')
            ->execute([(string)($verify['ref_id'] ?? ''), (string)($verify['error_message'] ?? ''), json_encode($payload, JSON_UNESCAPED_UNICODE), $tx['id']]);
        return ['status' => 'verifying', 'message' => (string)($verify['error_message'] ?? 'در انتظار استعلام نهایی')];
    }

    if ($verify['outcome'] === 'failed') {
        $pdo->prepare('UPDATE payment_transactions SET status = \'failed\', error_message = ?, raw_callback_json = ? WHERE id = ?')
            ->execute([(string)($verify['error_message'] ?? 'پرداخت ناموفق'), json_encode($payload, JSON_UNESCAPED_UNICODE), $tx['id']]);
        $pdo->prepare('UPDATE orders SET status = \'failed\' WHERE id = ? AND status = \'pending_payment\'')->execute([$tx['order_id']]);
        return ['status' => 'failed', 'message' => (string)($verify['error_message'] ?? 'پرداخت ناموفق')];
    }

    $settlement = tikama_finalize_order_settlement($pdo, $env, (int)$tx['order_id'], (string)($verify['ref_id'] ?? ''));
    if (!$settlement['ok']) {
        $pdo->prepare('UPDATE payment_transactions SET status = \'reversed\', error_message = ? WHERE id = ?')
            ->execute([(string)($settlement['error'] ?? 'تداخل رزرو'), $tx['id']]);
        return ['status' => 'failed', 'message' => (string)($settlement['error'] ?? 'تداخل رزرو صندلی')];
    }

    $pdo->prepare('UPDATE payment_transactions SET status = \'verified\', ref_id = ?, rrn = ?, masked_pan = ?, hashed_pan = ?, raw_callback_json = ?, raw_verify_json = ?, verified_at = NOW() WHERE id = ?')
        ->execute([
            (string)($verify['ref_id'] ?? ''),
            (string)($verify['rrn'] ?? ''),
            (string)($verify['masked_pan'] ?? ''),
            (string)($verify['hashed_pan'] ?? ''),
            json_encode($payload, JSON_UNESCAPED_UNICODE),
            json_encode($verify['raw'] ?? [], JSON_UNESCAPED_UNICODE),
            $tx['id'],
        ]);

    return [
        'status' => 'paid',
        'order_number' => (string)($settlement['order']['order_number'] ?? ''),
        'ticket_number' => (string)($settlement['order']['ticket_number'] ?? ''),
        'ref_id' => (string)($verify['ref_id'] ?? ''),
        'message' => 'پرداخت با موفقیت تأیید شد.',
    ];
}
