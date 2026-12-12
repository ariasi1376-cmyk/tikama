/**
 * Pure PHP 8.2 + MariaDB Tikama Connect Payment & SMS Adapters
 * Bundled directly into release/TIKAMA-INSTALLER.zip for cPanel shared hosting (zero Node.js dependency).
 */

export const CPANEL_CONNECT_PHP_FILES: { name: string; content: string }[] = [
  {
    name: 'src/Connect/Support/HttpClient.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Support;

final class HttpClient
{
    public static function validateExternalUrl(string $url): bool
    {
        $parts = parse_url($url);
        if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
            return false;
        }
        $scheme = strtolower((string)$parts['scheme']);
        if (!in_array($scheme, ['https', 'http'], true)) {
            return false;
        }
        $host = strtolower((string)$parts['host']);
        if (in_array($host, ['localhost', '127.0.0.1', '::1', '0.0.0.0'], true) || str_ends_with($host, '.local')) {
            return false;
        }
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }
        return true;
    }

    /**
     * @param array<string, string> $headers
     * @param array<string, mixed>|null $jsonBody
     * @param array<string, string>|null $formBody
     * @return array{ok: bool, status: int, json: array<string, mixed>|null, text: string, retryAfter: int|null}
     */
    public static function request(
        string $method,
        string $url,
        array $headers = [],
        ?array $jsonBody = null,
        ?array $formBody = null,
        int $timeoutSec = 15
    ): array {
        if (!self::validateExternalUrl($url)) {
            return ['ok' => false, 'status' => 0, 'json' => null, 'text' => 'Blocked unsafe external URL', 'retryAfter' => null];
        }

        $ch = curl_init($url);
        if ($ch === false) {
            return ['ok' => false, 'status' => 0, 'json' => null, 'text' => 'cURL initialization failed', 'retryAfter' => null];
        }

        $headerList = ['Accept: application/json'];
        foreach ($headers as $k => $v) {
            $headerList[] = "{$k}: {$v}";
        }

        $payload = null;
        if ($formBody !== null) {
            $headerList[] = 'Content-Type: application/x-www-form-urlencoded';
            $payload = http_build_query($formBody);
        } elseif ($jsonBody !== null) {
            $headerList[] = 'Content-Type: application/json';
            $payload = json_encode($jsonBody, JSON_UNESCAPED_UNICODE);
        }

        $retryAfter = null;
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => strtoupper($method),
            CURLOPT_HTTPHEADER => $headerList,
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_HEADERFUNCTION => static function ($curl, string $headerLine) use (&$retryAfter): int {
                if (stripos($headerLine, 'Retry-After:') === 0) {
                    $val = trim(substr($headerLine, 12));
                    if (ctype_digit($val)) {
                        $retryAfter = (int)$val;
                    }
                }
                return strlen($headerLine);
            },
        ]);

        if ($payload !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        }

        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            return ['ok' => false, 'status' => 0, 'json' => null, 'text' => $err ?: 'Network error', 'retryAfter' => $retryAfter];
        }

        $decoded = json_decode((string)$raw, true);
        return [
            'ok' => $status >= 200 && $status < 300,
            'status' => $status,
            'json' => is_array($decoded) ? $decoded : null,
            'text' => (string)$raw,
            'retryAfter' => $retryAfter,
        ];
    }
}
`,
  },
  {
    name: 'src/Connect/Contracts/PaymentGatewayInterface.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Contracts;

interface PaymentGatewayInterface
{
    public function getCode(): string;

    /** @param array<string, mixed> $gateway @param array<string, mixed> $input @return array<string, mixed> */
    public function initiatePayment(array $gateway, array $input): array;

    /** @param array<string, mixed> $gateway @param array<string, mixed> $input @return array<string, mixed> */
    public function verifyCallback(array $gateway, array $input): array;

    /** @param array<string, mixed> $gateway @return array<string, mixed> */
    public function inquireTransaction(array $gateway, string $authority, string $refNum = '', int $amountToman = 0): array;

    /** @param array<string, mixed> $gateway @return array<string, mixed> */
    public function reverseTransaction(array $gateway, string $authority, string $refNum = ''): array;
}
`,
  },
  {
    name: 'src/Connect/Contracts/SmsProviderInterface.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Contracts;

interface SmsProviderInterface
{
    public function getCode(): string;

    /** @param array<string, mixed> $gateway @return array<string, mixed> */
    public function getCredit(array $gateway): array;

    /** @param array<string, mixed> $gateway @return array<string, mixed> */
    public function getNumbers(array $gateway): array;

    /** @param array<string, mixed> $gateway @param array<string, mixed> $input @return array<string, mixed> */
    public function sendSms(array $gateway, array $input): array;

    /** @param array<string, mixed> $gateway @return array<string, mixed> */
    public function getDeliveryStatus(array $gateway, string $messageId, string $bulkId = ''): array;
}
`,
  },
  {
    name: 'src/Connect/Payment/ZarinPalAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Payment;

use Tikama\\Connect\\Contracts\\PaymentGatewayInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class ZarinPalAdapter implements PaymentGatewayInterface
{
    public function getCode(): string
    {
        return 'zarinpal';
    }

    private function base(array $gw): string
    {
        return (($gw['mode'] ?? 'live') === 'sandbox')
            ? 'https://sandbox.zarinpal.com/pg/v4/payment'
            : 'https://payment.zarinpal.com/pg/v4/payment';
    }

    public function initiatePayment(array $gw, array $input): array
    {
        $isIrr = (($gw['currency_mode'] ?? 'IRT') === 'IRR');
        $amount = $isIrr ? ((int)$input['amount_toman'] * 10) : (int)$input['amount_toman'];
        $res = HttpClient::request('POST', $this->base($gw) . '/request.json', [], [
            'merchant_id' => $gw['merchant_id'],
            'amount' => $amount,
            'currency' => $isIrr ? 'IRR' : 'IRT',
            'description' => $input['description'] ?? 'TIKAMA Ticket',
            'callback_url' => $input['callback_url'],
            'metadata' => ['mobile' => $input['buyer_mobile'] ?? '', 'order_id' => (string)$input['order_number']],
        ]);
        $code = (int)($res['json']['data']['code'] ?? 0);
        $auth = (string)($res['json']['data']['authority'] ?? '');
        if ($code === 100 && $auth !== '') {
            $payHost = (($gw['mode'] ?? 'live') === 'sandbox') ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';
            return [
                'ok' => true,
                'authority' => $auth,
                'redirect_url' => $payHost . '/pg/StartPay/' . rawurlencode($auth),
                'redirect_method' => 'GET',
                'amount_rial' => (int)$input['amount_toman'] * 10,
            ];
        }
        return ['ok' => false, 'error_message' => (string)($res['json']['errors']['message'] ?? 'ZarinPal initiate failed')];
    }

    public function verifyCallback(array $gw, array $input): array
    {
        $cb = $input['callback_payload'] ?? [];
        if (strtoupper((string)($cb['Status'] ?? '')) !== 'OK') {
            return ['outcome' => 'failed', 'error_message' => 'پرداخت توسط کاربر لغو شد.'];
        }
        $authority = (string)($cb['Authority'] ?? $input['expected_authority']);
        if ($authority !== (string)$input['expected_authority']) {
            return ['outcome' => 'failed', 'error_message' => 'مغایرت کد تراکنش زرین‌پال'];
        }
        $isIrr = (($gw['currency_mode'] ?? 'IRT') === 'IRR');
        $amount = $isIrr ? ((int)$input['amount_toman'] * 10) : (int)$input['amount_toman'];
        $res = HttpClient::request('POST', $this->base($gw) . '/verify.json', [], [
            'merchant_id' => $gw['merchant_id'],
            'amount' => $amount,
            'authority' => $authority,
        ]);
        $code = (int)($res['json']['data']['code'] ?? 0);
        if ($code === 100 || $code === 101) {
            return [
                'outcome' => 'verified',
                'ref_id' => (string)($res['json']['data']['ref_id'] ?? $authority),
                'masked_pan' => (string)($res['json']['data']['card_pan'] ?? ''),
                'hashed_pan' => (string)($res['json']['data']['card_hash'] ?? ''),
                'paid_amount_rial' => (int)$input['amount_toman'] * 10,
                'raw' => $res['json'],
            ];
        }
        return ['outcome' => 'failed', 'error_message' => (string)($res['json']['errors']['message'] ?? 'ZarinPal verify failed'), 'raw' => $res['json']];
    }

    public function inquireTransaction(array $gw, string $authority, string $refNum = '', int $amountToman = 0): array
    {
        $res = HttpClient::request('POST', $this->base($gw) . '/inquiry.json', [], [
            'merchant_id' => $gw['merchant_id'],
            'authority' => $authority,
        ]);
        $st = strtoupper((string)($res['json']['data']['status'] ?? ''));
        $mapped = match ($st) {
            'VERIFIED' => 'verified',
            'PAID' => 'paid_unverified',
            'IN_BANK' => 'in_bank',
            'REVERSED' => 'reversed',
            'FAILED' => 'failed',
            default => 'unknown',
        };
        return ['status' => $mapped, 'message' => "ZarinPal status: {$st}", 'raw' => $res['json']];
    }

    public function reverseTransaction(array $gw, string $authority, string $refNum = ''): array
    {
        $res = HttpClient::request('POST', $this->base($gw) . '/reverse.json', [], [
            'merchant_id' => $gw['merchant_id'],
            'authority' => $authority,
        ]);
        $ok = ((int)($res['json']['data']['code'] ?? 0) === 100);
        return ['ok' => $ok, 'message' => $ok ? 'تراکنش زرین‌پال برگشت داده شد.' : 'امکان برگشت تراکنش زرین‌پال میسر نشد.', 'raw' => $res['json']];
    }
}
`,
  },
  {
    name: 'src/Connect/Payment/PayPingAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Payment;

use Tikama\\Connect\\Contracts\\PaymentGatewayInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class PayPingAdapter implements PaymentGatewayInterface
{
    public function getCode(): string
    {
        return 'payping';
    }

    private function base(): string
    {
        return 'https://api.payping.ir/v3/pay';
    }

    public function initiatePayment(array $gw, array $input): array
    {
        $res = HttpClient::request('POST', $this->base(), ['Authorization' => 'Bearer ' . $gw['api_key']], [
            'amount' => (int)$input['amount_toman'],
            'returnUrl' => $input['callback_url'],
            'payerIdentity' => $input['buyer_mobile'] ?? '',
            'payerName' => $input['buyer_name'] ?? '',
            'description' => $input['description'] ?? '',
            'clientRefId' => $input['res_num'],
        ]);
        $code = (string)($res['json']['paymentCode'] ?? '');
        $url = (string)($res['json']['url'] ?? ($code ? "https://api.payping.ir/v3/pay/start/{$code}" : ''));
        if ($res['ok'] && $code !== '') {
            return [
                'ok' => true,
                'authority' => $code,
                'redirect_url' => $url,
                'redirect_method' => 'GET',
                'amount_rial' => (int)$input['amount_toman'] * 10,
            ];
        }
        return ['ok' => false, 'error_message' => 'خطا در ایجاد پرداخت پی‌پینگ'];
    }

    public function verifyCallback(array $gw, array $input): array
    {
        $cb = $input['callback_payload'] ?? [];
        if ((string)($cb['status'] ?? '') === '0') {
            return ['outcome' => 'failed', 'error_message' => 'پرداخت در درگاه پی‌پینگ لغو شد.'];
        }
        $paymentCode = (string)($cb['paymentCode'] ?? $cb['code'] ?? $input['expected_authority']);
        $paymentRefId = (string)($cb['paymentRefId'] ?? $cb['refId'] ?? '');
        if ($paymentRefId === '') {
            return ['outcome' => 'verifying', 'error_message' => 'شناسه پرداخت برای استعلام پی‌پینگ در دسترس نیست.'];
        }
        $res = HttpClient::request('POST', $this->base() . '/verify', ['Authorization' => 'Bearer ' . $gw['api_key']], [
            'paymentRefId' => $paymentRefId,
            'paymentCode' => $paymentCode,
            'amount' => (int)$input['amount_toman'],
        ]);
        if ($res['status'] === 202 || $res['status'] === 502 || !empty($res['json']['errorCode']) && in_array((int)$res['json']['errorCode'], [133, 134], true)) {
            return ['outcome' => 'verifying', 'ref_id' => $paymentRefId, 'error_message' => 'در انتظار پاسخ نهایی بانک (PayPing 202/502)'];
        }
        $ok = ($res['status'] === 200) || ($res['status'] === 409 && (int)($res['json']['errorCode'] ?? 0) === 110);
        if (!$ok) {
            return ['outcome' => 'failed', 'error_message' => 'تأیید تراکنش پی‌پینگ ناموفق بود.', 'raw' => $res['json']];
        }
        $paidAmount = (int)($res['json']['amount'] ?? $input['amount_toman']);
        if ($paidAmount !== (int)$input['amount_toman']) {
            return ['outcome' => 'failed', 'error_message' => 'مغایرت مبلغ پی‌پینگ', 'raw' => $res['json']];
        }
        return [
            'outcome' => 'verified',
            'ref_id' => $paymentRefId,
            'masked_pan' => (string)($res['json']['cardNumber'] ?? ''),
            'hashed_pan' => (string)($res['json']['cardHashPan'] ?? ''),
            'paid_amount_rial' => $paidAmount * 10,
            'raw' => $res['json'],
        ];
    }

    public function inquireTransaction(array $gw, string $authority, string $refNum = '', int $amountToman = 0): array
    {
        if ($refNum === '') {
            return ['status' => 'unknown', 'message' => 'paymentRefId برای استعلام پی‌پینگ وجود ندارد.'];
        }
        $v = $this->verifyCallback($gw, [
            'amount_toman' => $amountToman,
            'expected_authority' => $authority,
            'callback_payload' => ['paymentCode' => $authority, 'paymentRefId' => $refNum, 'status' => '1'],
        ]);
        return ['status' => $v['outcome'] === 'verified' ? 'verified' : ($v['outcome'] === 'verifying' ? 'paid_unverified' : 'failed'), 'message' => (string)($v['error_message'] ?? 'Verified'), 'ref_id' => $refNum];
    }

    public function reverseTransaction(array $gw, string $authority, string $refNum = ''): array
    {
        return ['ok' => false, 'message' => 'API مستقیم پی‌پینگ عملیات Reverse ندارد.'];
    }
}
`,
  },
  {
    name: 'src/Connect/Payment/SepAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Payment;

use Tikama\\Connect\\Contracts\\PaymentGatewayInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class SepAdapter implements PaymentGatewayInterface
{
    public function getCode(): string
    {
        return 'sep';
    }

    public function initiatePayment(array $gw, array $input): array
    {
        $amountRial = (int)$input['amount_toman'] * 10;
        $terminalId = (string)($gw['terminal_id'] ?: $gw['merchant_id']);
        $res = HttpClient::request('POST', 'https://sep.shaparak.ir/onlinepg/onlinepg', [], [
            'action' => 'token',
            'TerminalId' => $terminalId,
            'Amount' => $amountRial,
            'ResNum' => (string)$input['res_num'],
            'RedirectUrl' => (string)$input['callback_url'],
            'CellNumber' => (string)($input['buyer_mobile'] ?? ''),
        ]);
        $token = (string)($res['json']['token'] ?? '');
        if ((int)($res['json']['status'] ?? 0) === 1 && $token !== '') {
            return [
                'ok' => true,
                'authority' => $token,
                'redirect_url' => 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
                'redirect_method' => 'POST',
                'form_fields' => ['Token' => $token],
                'amount_rial' => $amountRial,
            ];
        }
        return ['ok' => false, 'error_message' => (string)($res['json']['errorDesc'] ?? 'SEP token error')];
    }

    public function verifyCallback(array $gw, array $input): array
    {
        $cb = $input['callback_payload'] ?? [];
        if ((string)($cb['State'] ?? '') !== 'OK') {
            return ['outcome' => 'failed', 'error_message' => 'پرداخت در درگاه سپ تکمیل نشد.'];
        }
        $refNum = (string)($cb['RefNum'] ?? '');
        $resNum = (string)($cb['ResNum'] ?? '');
        $terminalId = (string)($gw['terminal_id'] ?: $gw['merchant_id']);
        if ($refNum === '' || ($resNum !== '' && $resNum !== (string)$input['res_num'])) {
            return ['outcome' => 'failed', 'error_message' => 'مغایرت اطلاعات بازگشت درگاه سپ'];
        }
        $res = HttpClient::request('POST', 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction', [], [
            'RefNum' => $refNum,
            'TerminalNumber' => (int)$terminalId,
        ]);
        if (!($res['json']['Success'] ?? false) || (int)($res['json']['ResultCode'] ?? -1) !== 0) {
            return ['outcome' => 'failed', 'error_message' => (string)($res['json']['ResultDescription'] ?? 'SEP verify failed'), 'raw' => $res['json']];
        }
        $expectedRial = (int)$input['amount_toman'] * 10;
        $verifiedRial = (int)($res['json']['TransactionDetail']['AffectiveAmount'] ?? $expectedRial);
        if ($verifiedRial !== $expectedRial) {
            $this->reverseTransaction($gw, '', $refNum);
            return ['outcome' => 'failed', 'error_message' => 'مغایرت مبلغ در درگاه سپ (تراکنش برگشت داده شد).', 'raw' => $res['json']];
        }
        return [
            'outcome' => 'verified',
            'ref_id' => $refNum,
            'rrn' => (string)($cb['RRN'] ?? ''),
            'trace_no' => (string)($cb['TraceNo'] ?? ''),
            'masked_pan' => (string)($cb['SecurePan'] ?? ''),
            'hashed_pan' => (string)($cb['HashedCardNumber'] ?? ''),
            'paid_amount_rial' => $verifiedRial,
            'raw' => $res['json'],
        ];
    }

    public function inquireTransaction(array $gw, string $authority, string $refNum = '', int $amountToman = 0): array
    {
        return ['status' => 'unknown', 'message' => 'استعلام مستقیم بدون RefNum در این آداپتور پشتیبانی نمی‌شود.'];
    }

    public function reverseTransaction(array $gw, string $authority, string $refNum = ''): array
    {
        $terminalId = (string)($gw['terminal_id'] ?: $gw['merchant_id']);
        $res = HttpClient::request('POST', 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/ReverseTransaction', [], [
            'RefNum' => $refNum ?: $authority,
            'TerminalNumber' => (int)$terminalId,
        ]);
        $ok = (bool)($res['json']['Success'] ?? false);
        return ['ok' => $ok, 'message' => $ok ? 'تراکنش سپ برگشت داده شد.' : 'برگشت تراکنش سپ ناموفق بود.', 'raw' => $res['json']];
    }
}
`,
  },
  {
    name: 'src/Connect/Payment/PayStarAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Payment;

use Tikama\\Connect\\Contracts\\PaymentGatewayInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class PayStarAdapter implements PaymentGatewayInterface
{
    public function getCode(): string
    {
        return 'paystar';
    }

    private function base(): string
    {
        return 'https://core.paystar.ir/api/pardakht';
    }

    public function initiatePayment(array $gw, array $input): array
    {
        $amountRial = (int)$input['amount_toman'] * 10;
        $orderId = (string)$input['res_num'];
        $callback = (string)$input['callback_url'];
        $signStr = "{$amountRial}#{$orderId}#{$callback}";
        $sign = strtolower(hash_hmac('sha512', $signStr, (string)$gw['sign_key']));

        $res = HttpClient::request('POST', $this->base() . '/create', ['Authorization' => 'Bearer ' . $gw['merchant_id']], [
            'amount' => $amountRial,
            'order_id' => $orderId,
            'callback' => $callback,
            'sign' => $sign,
            'phone' => (string)($input['buyer_mobile'] ?? ''),
            'name' => (string)($input['buyer_name'] ?? ''),
            'description' => (string)($input['description'] ?? ''),
            'callback_method' => 1,
        ]);
        $token = (string)($res['json']['data']['token'] ?? '');
        $refNum = (string)($res['json']['data']['ref_num'] ?? '');
        if ((int)($res['json']['status'] ?? 0) === 1 && $token !== '') {
            return [
                'ok' => true,
                'authority' => $token,
                'bank_ref_num' => $refNum,
                'redirect_url' => $this->base() . '/payment?token=' . rawurlencode($token),
                'redirect_method' => 'GET',
                'amount_rial' => $amountRial,
            ];
        }
        return ['ok' => false, 'error_message' => (string)($res['json']['message'] ?? 'PayStar create failed')];
    }

    public function verifyCallback(array $gw, array $input): array
    {
        $cb = $input['callback_payload'] ?? [];
        if ((string)($cb['status'] ?? '') !== '1') {
            return ['outcome' => 'failed', 'error_message' => 'پرداخت در پی‌استار (PayStar) لغو یا ناموفق شد.'];
        }
        $refNum = (string)($cb['ref_num'] ?? $input['expected_bank_ref_num'] ?? '');
        $orderId = (string)($cb['order_id'] ?? '');
        $cardNumber = (string)($cb['card_number'] ?? '');
        $trackingCode = (string)($cb['tracking_code'] ?? '');
        if ($orderId !== '' && $orderId !== (string)$input['res_num']) {
            return ['outcome' => 'failed', 'error_message' => 'مغایرت شناسه سفارش پی‌استار'];
        }
        if ($input['expected_bank_ref_num'] !== '' && $refNum !== $input['expected_bank_ref_num']) {
            return ['outcome' => 'failed', 'error_message' => 'مغایرت ref_num پی‌استار'];
        }

        $expectedRial = (int)$input['amount_toman'] * 10;
        $signStr = "{$expectedRial}#{$refNum}#{$cardNumber}#{$trackingCode}";
        $sign = strtolower(hash_hmac('sha512', $signStr, (string)$gw['sign_key']));

        $res = HttpClient::request('POST', $this->base() . '/verify', ['Authorization' => 'Bearer ' . $gw['merchant_id']], [
            'ref_num' => $refNum,
            'amount' => $expectedRial,
            'sign' => $sign,
        ]);
        if ((int)($res['json']['status'] ?? 0) === 1) {
            return [
                'outcome' => 'verified',
                'ref_id' => $trackingCode ?: $refNum,
                'rrn' => $refNum,
                'trace_no' => $trackingCode,
                'masked_pan' => $cardNumber,
                'paid_amount_rial' => $expectedRial,
                'raw' => $res['json'],
            ];
        }
        return ['outcome' => 'failed', 'error_message' => (string)($res['json']['message'] ?? 'PayStar verify failed'), 'raw' => $res['json']];
    }

    public function inquireTransaction(array $gw, string $authority, string $refNum = '', int $amountToman = 0): array
    {
        $res = HttpClient::request('POST', $this->base() . '/inquiry', ['Authorization' => 'Bearer ' . $gw['merchant_id']], [
            'ref_num' => $refNum ?: $authority,
        ]);
        $ok = ((int)($res['json']['status'] ?? 0) === 1);
        return ['status' => $ok ? 'paid_unverified' : 'unknown', 'message' => (string)($res['json']['message'] ?? ''), 'raw' => $res['json']];
    }

    public function reverseTransaction(array $gw, string $authority, string $refNum = ''): array
    {
        return ['ok' => false, 'message' => 'API مستقیم پی‌استار (PayStar) عملیات Reverse ندارد و تراکنش تاییدنشده ظرف ۱۰ دقیقه عودت می‌شود.'];
    }
}
`,
  },
  {
    name: 'src/Connect/Sms/PinoSmsAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Sms;

use Tikama\\Connect\\Contracts\\SmsProviderInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class PinoSmsAdapter implements SmsProviderInterface
{
    public function getCode(): string
    {
        return 'pino';
    }

    private function base(array $gw): string
    {
        return rtrim((string)($gw['endpoint_url'] ?: 'https://sms.pinosite.com/v1/api'), '/');
    }

    public function getCredit(array $gw): array
    {
        $res = HttpClient::request('GET', $this->base($gw) . '/payment/credit/mine', ['Authorization' => 'Bearer ' . $gw['api_key']]);
        $d = $res['json']['data'] ?? $res['json'] ?? [];
        if ($res['ok'] && isset($d['credit'])) {
            return ['ok' => true, 'credit' => (float)$d['credit'], 'charge_url' => (string)($d['charge_url'] ?? '')];
        }
        return ['ok' => false, 'message' => 'خطا در استعلام اعتبار پینو اس‌ام‌اس'];
    }

    public function getNumbers(array $gw): array
    {
        $res = HttpClient::request('GET', $this->base($gw) . '/number/numbers', ['Authorization' => 'Bearer ' . $gw['api_key']]);
        $list = $res['json']['data'] ?? [];
        $nums = array_values(array_filter(array_map(static fn ($n) => (string)($n['number'] ?? ''), is_array($list) ? $list : [])));
        return ['ok' => $res['ok'], 'numbers' => $nums];
    }

    public function sendSms(array $gw, array $input): array
    {
        $isPattern = ($input['sending_type'] ?? '') === 'pattern' && !empty($input['pattern_code']);
        $body = [
            'sending_type' => $isPattern ? 'pattern' : 'webservice',
            'from_number' => $input['sender_number'] ?? $gw['sender_number'] ?? '',
            'recipients' => [$input['recipient_mobile']],
            'client_ref' => $input['client_ref'] ?? uniqid('tkm_', true),
        ];
        if ($isPattern) {
            $body['code'] = $input['pattern_code'];
            $body['params'] = $input['pattern_params'] ?? [];
        } else {
            $body['message'] = $input['message'];
        }
        $res = HttpClient::request('POST', $this->base($gw) . '/send', ['Authorization' => 'Bearer ' . $gw['api_key']], $body);
        $d = $res['json']['data'] ?? [];
        return [
            'ok' => $res['ok'],
            'status' => $res['ok'] ? 'sent' : 'failed',
            'provider_message_id' => (string)($d['id'] ?? $d['send_id'] ?? ''),
            'retry_after' => $res['retryAfter'],
            'charge_url' => (string)($d['charge_url'] ?? $res['json']['charge_url'] ?? ''),
            'provider_response' => $res['ok'] ? 'Sent via Pino SMS' : ((string)($res['json']['message'] ?? 'Pino SMS error')),
        ];
    }

    public function getDeliveryStatus(array $gw, string $messageId, string $bulkId = ''): array
    {
        $res = HttpClient::request('GET', $this->base($gw) . '/send/' . rawurlencode($messageId), ['Authorization' => 'Bearer ' . $gw['api_key']]);
        return ['ok' => $res['ok'], 'delivery_status' => (string)($res['json']['data']['status'] ?? 'unknown')];
    }
}
`,
  },
  {
    name: 'src/Connect/Sms/KavenegarAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Sms;

use Tikama\\Connect\\Contracts\\SmsProviderInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class KavenegarAdapter implements SmsProviderInterface
{
    public function getCode(): string { return 'kavenegar'; }

    public function getCredit(array $gw): array
    {
        $res = HttpClient::request('GET', 'https://api.kavenegar.com/v1/' . rawurlencode((string)$gw['api_key']) . '/account/info.json');
        $rem = $res['json']['entries']['remaincredit'] ?? null;
        return ['ok' => $res['ok'] && $rem !== null, 'credit' => $rem !== null ? (float)$rem : null];
    }

    public function getNumbers(array $gw): array
    {
        return ['ok' => false, 'numbers' => [], 'message' => 'استعلام سرشماره در کاوه‌نگار پشتیبانی نمی‌شود.'];
    }

    public function sendSms(array $gw, array $input): array
    {
        $key = rawurlencode((string)$gw['api_key']);
        $isPattern = ($input['sending_type'] ?? '') === 'pattern' && !empty($input['pattern_code']);
        if ($isPattern) {
            $params = array_values($input['pattern_params'] ?? []);
            $form = ['receptor' => $input['recipient_mobile'], 'template' => (string)$input['pattern_code'], 'token' => (string)($params[0] ?? '')];
            if (isset($params[1])) $form['token2'] = (string)$params[1];
            if (isset($params[2])) $form['token3'] = (string)$params[2];
            $res = HttpClient::request('POST', "https://api.kavenegar.com/v1/{$key}/verify/lookup.json", [], null, $form);
        } else {
            $res = HttpClient::request('POST', "https://api.kavenegar.com/v1/{$key}/sms/send.json", [], null, [
                'receptor' => $input['recipient_mobile'],
                'sender' => (string)($gw['sender_number'] ?? ''),
                'message' => (string)$input['message'],
            ]);
        }
        $msgId = (string)($res['json']['entries'][0]['messageid'] ?? '');
        return ['ok' => $res['ok'], 'status' => $res['ok'] ? 'sent' : 'failed', 'provider_message_id' => $msgId, 'provider_response' => (string)($res['json']['return']['message'] ?? 'Kavenegar')];
    }

    public function getDeliveryStatus(array $gw, string $messageId, string $bulkId = ''): array
    {
        $key = rawurlencode((string)$gw['api_key']);
        $res = HttpClient::request('GET', "https://api.kavenegar.com/v1/{$key}/sms/status.json?messageid=" . rawurlencode($messageId));
        return ['ok' => $res['ok'], 'delivery_status' => (string)($res['json']['entries'][0]['statustext'] ?? 'unknown')];
    }
}
`,
  },
  {
    name: 'src/Connect/Sms/IpPanelAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Sms;

use Tikama\\Connect\\Contracts\\SmsProviderInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class IpPanelAdapter implements SmsProviderInterface
{
    public function getCode(): string { return 'ippanel'; }

    public function getCredit(array $gw): array
    {
        $isLegacy = (($gw['api_variant'] ?? 'edge') === 'legacy');
        if ($isLegacy) {
            $res = HttpClient::request('GET', 'https://api2.ippanel.com/api/v1/sms/accounting/credit/show', ['apikey' => (string)$gw['api_key']]);
            return ['ok' => $res['ok'], 'credit' => $res['json']['data']['credit'] ?? null];
        }
        return ['ok' => false, 'message' => 'برای مشاهده اعتبار دقیق، نسخه Legacy را انتخاب یا تست ارسال انجام دهید.'];
    }

    public function getNumbers(array $gw): array
    {
        return ['ok' => false, 'numbers' => []];
    }

    public function sendSms(array $gw, array $input): array
    {
        $isLegacy = (($gw['api_variant'] ?? 'edge') === 'legacy');
        $isPattern = ($input['sending_type'] ?? '') === 'pattern' && !empty($input['pattern_code']);
        if ($isLegacy) {
            if ($isPattern) {
                $res = HttpClient::request('POST', 'https://api2.ippanel.com/api/v1/sms/pattern/normal/send', ['apikey' => (string)$gw['api_key']], [
                    'code' => $input['pattern_code'],
                    'sender' => (string)($gw['sender_number'] ?? ''),
                    'recipient' => $input['recipient_mobile'],
                    'variable' => $input['pattern_params'] ?? [],
                ]);
            } else {
                $res = HttpClient::request('POST', 'https://api2.ippanel.com/api/v1/sms/send/webservice/single', ['apikey' => (string)$gw['api_key']], [
                    'sender' => (string)($gw['sender_number'] ?? ''),
                    'recipient' => [$input['recipient_mobile']],
                    'message' => $input['message'],
                ]);
            }
            $msgId = (string)($res['json']['data']['message_id'] ?? '');
            return ['ok' => $res['ok'], 'status' => $res['ok'] ? 'sent' : 'failed', 'provider_message_id' => $msgId, 'provider_response' => $res['ok'] ? 'Sent via IPPanel Legacy' : 'IPPanel Legacy error'];
        }
        $body = $isPattern
            ? ['sending_type' => 'pattern', 'from_number' => (string)($gw['sender_number'] ?? ''), 'code' => $input['pattern_code'], 'recipients' => [$input['recipient_mobile']], 'params' => $input['pattern_params'] ?? []]
            : ['sending_type' => 'webservice', 'from_number' => (string)($gw['sender_number'] ?? ''), 'recipients' => [$input['recipient_mobile']], 'message' => $input['message']];
        $res = HttpClient::request('POST', 'https://edge.ippanel.com/v1/api/send', ['Authorization' => (string)$gw['api_key']], $body);
        $msgId = (string)($res['json']['data']['message_outbox_ids'][0] ?? '');
        return ['ok' => $res['ok'], 'status' => $res['ok'] ? 'sent' : 'failed', 'provider_message_id' => $msgId, 'provider_response' => $res['ok'] ? 'Sent via IPPanel Edge' : 'IPPanel Edge error'];
    }

    public function getDeliveryStatus(array $gw, string $messageId, string $bulkId = ''): array
    {
        return ['ok' => false, 'delivery_status' => 'unknown'];
    }
}
`,
  },
  {
    name: 'src/Connect/Sms/SmsIrAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Sms;

use Tikama\\Connect\\Contracts\\SmsProviderInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class SmsIrAdapter implements SmsProviderInterface
{
    public function getCode(): string { return 'smsir'; }

    public function getCredit(array $gw): array
    {
        $res = HttpClient::request('GET', 'https://api.sms.ir/v1/credit', ['X-API-KEY' => (string)$gw['api_key']]);
        return ['ok' => $res['ok'] && (int)($res['json']['status'] ?? 0) === 1, 'credit' => $res['json']['data'] ?? null];
    }

    public function getNumbers(array $gw): array
    {
        return ['ok' => false, 'numbers' => []];
    }

    public function sendSms(array $gw, array $input): array
    {
        $isPattern = ($input['sending_type'] ?? '') === 'pattern' && !empty($input['pattern_code']);
        if ($isPattern) {
            $params = [];
            foreach (($input['pattern_params'] ?? []) as $k => $v) {
                $params[] = ['name' => (string)$k, 'value' => (string)$v];
            }
            $res = HttpClient::request('POST', 'https://api.sms.ir/v1/send/verify', ['X-API-KEY' => (string)$gw['api_key']], [
                'mobile' => $input['recipient_mobile'],
                'templateId' => (int)$input['pattern_code'],
                'parameters' => $params,
            ]);
        } else {
            $res = HttpClient::request('POST', 'https://api.sms.ir/v1/send/bulk', ['X-API-KEY' => (string)$gw['api_key']], [
                'lineNumber' => (string)($gw['sender_number'] ?? ''),
                'messageText' => (string)$input['message'],
                'mobiles' => [$input['recipient_mobile']],
            ]);
        }
        $ok = ((int)($res['json']['status'] ?? 0) === 1);
        return ['ok' => $ok, 'status' => $ok ? 'sent' : 'failed', 'provider_message_id' => (string)($res['json']['data']['messageId'] ?? ''), 'provider_response' => (string)($res['json']['message'] ?? 'SMS.ir')];
    }

    public function getDeliveryStatus(array $gw, string $messageId, string $bulkId = ''): array
    {
        return ['ok' => false, 'delivery_status' => 'unknown'];
    }
}
`,
  },
  {
    name: 'src/Connect/Sms/PayamakPanelAdapter.php',
    content: `<?php
declare(strict_types=1);

namespace Tikama\\Connect\\Sms;

use Tikama\\Connect\\Contracts\\SmsProviderInterface;
use Tikama\\Connect\\Support\\HttpClient;

final class PayamakPanelAdapter implements SmsProviderInterface
{
    public function __construct(private readonly string $code = 'melipayamak') {}
    public function getCode(): string { return $this->code; }

    private function base(array $gw): string
    {
        return rtrim((string)($gw['endpoint_url'] ?: 'https://rest.payamak-panel.com/api/SendSMS'), '/');
    }

    public function getCredit(array $gw): array
    {
        $res = HttpClient::request('POST', $this->base($gw) . '/GetCredit', [], [
            'username' => (string)$gw['username'],
            'password' => (string)$gw['password'],
        ]);
        $ok = ((int)($res['json']['RetStatus'] ?? 0) === 1);
        return ['ok' => $ok, 'credit' => isset($res['json']['Value']) ? (float)$res['json']['Value'] : null];
    }

    public function getNumbers(array $gw): array
    {
        return ['ok' => false, 'numbers' => []];
    }

    public function sendSms(array $gw, array $input): array
    {
        $isPattern = ($input['sending_type'] ?? '') === 'pattern' && !empty($input['pattern_code']);
        if ($isPattern) {
            $res = HttpClient::request('POST', $this->base($gw) . '/BaseServiceNumber', [], [
                'username' => (string)$gw['username'],
                'password' => (string)$gw['password'],
                'text' => implode(';', array_values($input['pattern_params'] ?? [])),
                'to' => $input['recipient_mobile'],
                'bodyId' => (int)$input['pattern_code'],
            ]);
        } else {
            $res = HttpClient::request('POST', $this->base($gw) . '/SendSMS', [], [
                'username' => (string)$gw['username'],
                'password' => (string)$gw['password'],
                'to' => $input['recipient_mobile'],
                'from' => (string)($gw['sender_number'] ?? ''),
                'text' => (string)$input['message'],
                'isFlash' => false,
            ]);
        }
        $ok = ((int)($res['json']['RetStatus'] ?? 0) === 1);
        return ['ok' => $ok, 'status' => $ok ? 'sent' : 'failed', 'provider_message_id' => (string)($res['json']['Value'] ?? ''), 'provider_response' => (string)($res['json']['StrRetStatus'] ?? 'PayamakPanel')];
    }

    public function getDeliveryStatus(array $gw, string $messageId, string $bulkId = ''): array
    {
        $res = HttpClient::request('POST', $this->base($gw) . '/GetDeliveries2', [], [
            'username' => (string)$gw['username'],
            'password' => (string)$gw['password'],
            'recID' => $messageId,
        ]);
        return ['ok' => $res['ok'], 'delivery_status' => (string)($res['json']['Value'] ?? 'unknown')];
    }
}
`,
  },
  {
    name: 'api/connect_router.php',
    content: `<?php
/**
 * TIKAMA Connect — Pure PHP 8.2 + MariaDB Gateway Callback & Settlement Router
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

use Tikama\\Connect\\Contracts\\PaymentGatewayInterface;
use Tikama\\Connect\\Payment\\{ZarinPalAdapter, PayPingAdapter, SepAdapter, PayStarAdapter};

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

function tikama_handle_gateway_callback(PDO $pdo, string $providerCode, array $payload): array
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
        return ['status' => 'paid', 'ref_id' => $tx['ref_id'], 'message' => 'پرداخت قبلاً تأیید شده است.'];
    }

    $gwStmt = $pdo->prepare('SELECT * FROM payment_gateways WHERE id = ? LIMIT 1');
    $gwStmt->execute([$tx['gateway_id']]);
    $gw = $gwStmt->fetch(PDO::FETCH_ASSOC);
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
        $pdo->prepare('UPDATE payment_transactions SET status = "verifying", ref_id = COALESCE(NULLIF(?, ""), ref_id), error_message = ? WHERE id = ?')
            ->execute([(string)($verify['ref_id'] ?? ''), (string)($verify['error_message'] ?? ''), $tx['id']]);
        return ['status' => 'verifying', 'message' => (string)($verify['error_message'] ?? 'در انتظار استعلام نهایی')];
    }

    if ($verify['outcome'] === 'failed') {
        $pdo->prepare('UPDATE payment_transactions SET status = "failed", error_message = ? WHERE id = ?')
            ->execute([(string)($verify['error_message'] ?? 'پرداخت ناموفق'), $tx['id']]);
        $pdo->prepare('UPDATE orders SET status = "failed" WHERE id = ? AND status = "pending_payment"')->execute([$tx['order_id']]);
        return ['status' => 'failed', 'message' => (string)($verify['error_message'] ?? 'پرداخت ناموفق')];
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare('UPDATE orders SET status = "paid", payment_ref = ?, paid_at = NOW() WHERE id = ? AND status = "pending_payment"')
            ->execute([(string)($verify['ref_id'] ?? ''), $tx['order_id']]);
        $pdo->prepare('UPDATE payment_transactions SET status = "verified", ref_id = ?, rrn = ?, masked_pan = ?, verified_at = NOW() WHERE id = ?')
            ->execute([(string)($verify['ref_id'] ?? ''), (string)($verify['rrn'] ?? ''), (string)($verify['masked_pan'] ?? ''), $tx['id']]);
        $pdo->commit();
        return ['status' => 'paid', 'ref_id' => (string)($verify['ref_id'] ?? ''), 'message' => 'پرداخت با موفقیت تأیید شد.'];
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
}
`,
  },
  {
    name: 'api/index.php',
    content: `<?php
/**
 * TIKAMA | تیکاما — Pure PHP 8.2 + MariaDB/MySQL REST API Entrypoint (cPanel Hosting)
 * Zero Node.js dependency. Handles health, auth, payment callbacks, audience contacts,
 * real OOXML .xlsx export via ZipArchive, and bulk SMS campaign endpoints.
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

$rootDir = dirname(__DIR__);
require_once __DIR__ . '/connect_router.php';

use Tikama\\Connect\\Sms\\{PinoSmsAdapter, KavenegarAdapter, IpPanelAdapter, SmsIrAdapter, PayamakPanelAdapter};
use Tikama\\Connect\\Contracts\\SmsProviderInterface;

function tikama_load_env(string $envPath): array
{
    $vars = [];
    if (!is_file($envPath) || !is_readable($envPath)) {
        return $vars;
    }
    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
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
            $v = str_replace(['\\"', "\\\\", '\\$'], ['"', '\\', '$'], $v);
        }
        $vars[$k] = $v;
    }
    return $vars;
}

function tikama_json_response(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function tikama_pdo(array $env): PDO
{
    $host = $env['DB_HOST'] ?? 'localhost';
    $port = $env['DB_PORT'] ?? '3306';
    $db = $env['DB_DATABASE'] ?? '';
    $user = $env['DB_USERNAME'] ?? '';
    $pass = $env['DB_PASSWORD'] ?? '';
    if ($db === '' || $user === '') {
        throw new RuntimeException('پیکربندی دیتابیس در فایل .env کامل نیست.');
    }
    $dsn = "mysql:host={$host};port={$port};dbname={$db};charset=utf8mb4";
    return new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function tikama_digits_ascii(string $s): string
{
    $fa = ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹','٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    $en = ['0','1','2','3','4','5','6','7','8','9','0','1','2','3','4','5','6','7','8','9'];
    return str_replace($fa, $en, $s);
}

function tikama_normalize_mobile(string $raw): string
{
    $d = preg_replace('/[\\s\\-()]/', '', tikama_digits_ascii(trim($raw))) ?? '';
    if (str_starts_with($d, '+98')) $d = '0' . substr($d, 3);
    elseif (str_starts_with($d, '0098')) $d = '0' . substr($d, 4);
    elseif (str_starts_with($d, '98') && strlen($d) === 12) $d = '0' . substr($d, 2);
    elseif (str_starts_with($d, '9') && strlen($d) === 10) $d = '0' . $d;
    return preg_match('/^09\\d{9}$/', $d) ? $d : '';
}

function tikama_split_name(string $full, string $first = '', string $last = ''): array
{
    $f = trim($first);
    $l = trim($last);
    $fullClean = trim(preg_replace('/\\s+/u', ' ', $full) ?? '');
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

function tikama_sign_token(array $payload, string $appKey): string
{
    $b64 = rtrim(strtr(base64_encode(json_encode($payload, JSON_UNESCAPED_UNICODE)), '+/', '-_'), '=');
    $sig = hash_hmac('sha256', $b64, $appKey);
    return $b64 . '.' . $sig;
}

function tikama_verify_token(string $token, string $appKey): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 2) return null;
    [$b64, $sig] = $parts;
    $expected = hash_hmac('sha256', $b64, $appKey);
    if (!hash_equals($expected, $sig)) return null;
    $json = base64_decode(strtr($b64, '-_', '+/'), true);
    if ($json === false) return null;
    $data = json_decode($json, true);
    if (!is_array($data) || empty($data['uid']) || (!empty($data['exp']) && (int)$data['exp'] < time())) {
        return null;
    }
    return $data;
}

function tikama_auth_user(PDO $pdo, string $appKey): ?array
{
    $hdr = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? '');
    $token = '';
    if (stripos($hdr, 'Bearer ') === 0) {
        $token = trim(substr($hdr, 7));
    } elseif (!empty($_COOKIE['tikama_token'])) {
        $token = trim((string)$_COOKIE['tikama_token']);
    }
    if ($token === '') return null;
    $claims = tikama_verify_token($token, $appKey);
    if (!$claims) return null;
    $stmt = $pdo->prepare('SELECT id, full_name, first_name, last_name, username, mobile, email, role, is_active FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([(int)$claims['uid']]);
    $u = $stmt->fetch();
    if (!$u || !(int)$u['is_active']) return null;
    $perms = [];
    if ($u['role'] === 'super_admin') {
        $perms = ['*'];
    } elseif ($u['role'] === 'sales_rep') {
        $repStmt = $pdo->prepare('SELECT sr.custom_permissions_json, pg.permissions_json FROM sales_representatives sr LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id WHERE sr.user_id = ? AND sr.deleted_at IS NULL AND sr.is_active = 1 LIMIT 1');
        $repStmt->execute([(int)$u['id']]);
        $rep = $repStmt->fetch();
        if ($rep) {
            $g = json_decode((string)($rep['permissions_json'] ?? '[]'), true) ?: [];
            $c = json_decode((string)($rep['custom_permissions_json'] ?? '[]'), true) ?: [];
            $perms = array_values(array_unique(array_merge($g, $c)));
        }
    }
    $u['permissions'] = $perms;
    return $u;
}

function tikama_require_perm(?array $user, string $perm): array
{
    if (!$user) {
        tikama_json_response(401, ['error' => 'برای دسترسی به این بخش وارد حساب کاربری شوید.']);
    }
    if ($user['role'] === 'super_admin') return $user;
    if ($user['role'] === 'sales_rep' && in_array($perm, $user['permissions'] ?? [], true)) {
        return $user;
    }
    tikama_json_response(403, ['error' => 'شما مجوز دسترسی به این عملیات را ندارید.']);
}

function tikama_sanitize_xlsx_cell(string $val): string
{
    $v = str_replace(["\\r\\n", "\\r", "\\n", "\\t"], ' ', $val);
    $trimmed = ltrim($v);
    if ($trimmed !== '' && in_array($trimmed[0], ['=', '+', '-', '@'], true)) {
        return "'" . $v;
    }
    return $v;
}

function tikama_xml_escape(string $val): string
{
    return htmlspecialchars($val, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function tikama_col_letter(int $idx): string
{
    $s = '';
    $n = $idx;
    while ($n >= 0) {
        $s = chr(65 + ($n % 26)) . $s;
        $n = intdiv($n, 26) - 1;
    }
    return $s;
}

function tikama_stream_xlsx(array $rows, string $filename): never
{
    if (!class_exists('ZipArchive')) {
        tikama_json_response(500, ['error' => 'افزونه PHP ZipArchive برای تولید فایل اکسل روی سرور فعال نیست.']);
    }
    $tmp = tempnam(sys_get_temp_dir(), 'tkm_xlsx_');
    if ($tmp === false) {
        tikama_json_response(500, ['error' => 'امکان ایجاد فایل موقت اکسل وجود ندارد.']);
    }
    $zip = new ZipArchive();
    if ($zip->open($tmp, ZipArchive::OVERWRITE | ZipArchive::CREATE) !== true) {
        @unlink($tmp);
        tikama_json_response(500, ['error' => 'خطا در ایجاد آرشیو XLSX']);
    }

    $headers = ['ردیف', 'نام', 'نام خانوادگی', 'شماره موبایل', 'نام رویداد', 'عنوان سانس', 'تاریخ سانس'];
    $sheetRowsXml = '<row r="1" ht="26" customHeight="1">';
    foreach ($headers as $ci => $h) {
        $ref = tikama_col_letter($ci) . '1';
        $sheetRowsXml .= '<c r="' . $ref . '" t="inlineStr" s="1"><is><t>' . tikama_xml_escape($h) . '</t></is></c>';
    }
    $sheetRowsXml .= '</row>';

    $rowNum = 2;
    foreach ($rows as $idx => $r) {
        $sheetRowsXml .= '<row r="' . $rowNum . '" ht="21" customHeight="1">';
        $vals = [
            (string)($idx + 1),
            tikama_sanitize_xlsx_cell((string)($r['first_name'] ?? '')),
            tikama_sanitize_xlsx_cell((string)($r['last_name'] ?? '')),
            tikama_sanitize_xlsx_cell((string)($r['mobile'] ?? '')),
            tikama_sanitize_xlsx_cell((string)($r['event_title'] ?? '')),
            tikama_sanitize_xlsx_cell((string)($r['session_title'] ?? '')),
            tikama_sanitize_xlsx_cell((string)($r['session_date'] ?? '')),
        ];
        foreach ($vals as $ci => $cellVal) {
            $ref = tikama_col_letter($ci) . $rowNum;
            $sheetRowsXml .= '<c r="' . $ref . '" t="inlineStr" s="2"><is><t>' . tikama_xml_escape($cellVal) . '</t></is></c>';
        }
        $sheetRowsXml .= '</row>';
        $rowNum++;
    }

    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="مخاطبان تیکاما" sheetId="1" r:id="rId1"/></sheets></workbook>');
    $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    $zip->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf></cellXfs></styleSheet>');
    $zip->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews><cols><col min="1" max="1" width="8" customWidth="1"/><col min="2" max="3" width="22" customWidth="1"/><col min="4" max="4" width="18" customWidth="1"/><col min="5" max="6" width="28" customWidth="1"/><col min="7" max="7" width="18" customWidth="1"/></cols><sheetData>' . $sheetRowsXml . '</sheetData></worksheet>');
    $zip->close();

    $bin = file_get_contents($tmp);
    @unlink($tmp);
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . basename($filename) . '"');
    header('Content-Length: ' . strlen((string)$bin));
    echo $bin;
    exit;
}

$env = tikama_load_env($rootDir . '/.env');
$appKey = $env['APP_KEY'] ?? '';
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($uriPath === '/api/health') {
    $lockExists = is_file($rootDir . '/storage/installed.lock');
    $dbOk = false;
    try {
        $pdo = tikama_pdo($env);
        $pdo->query('SELECT 1');
        $dbOk = true;
    } catch (Throwable) {
        $dbOk = false;
    }
    tikama_json_response(200, [
        'ok' => $lockExists && $dbOk,
        'runtime' => 'php-' . PHP_VERSION,
        'installed' => $lockExists,
        'database' => $dbOk ? 'connected' : 'disconnected',
    ]);
}

if (preg_match('#^/api/payments/callback/([a-zA-Z0-9_-]+)$#', $uriPath, $m)) {
    try {
        $pdo = tikama_pdo($env);
        $payload = array_merge($_GET, $_POST);
        $rawBody = file_get_contents('php://input');
        if (is_string($rawBody) && $rawBody !== '') {
            $json = json_decode($rawBody, true);
            if (is_array($json)) $payload = array_merge($payload, $json);
        }
        $res = tikama_handle_gateway_callback($pdo, $m[1], $payload);
        tikama_json_response(200, $res);
    } catch (Throwable $e) {
        tikama_json_response(500, ['error' => 'خطا در پردازش بازگشت درگاه پرداخت.']);
    }
}

try {
    $pdo = tikama_pdo($env);
} catch (Throwable $e) {
    tikama_json_response(503, ['error' => 'اتصال پایگاه داده برقرار نیست.']);
}

$rawBody = file_get_contents('php://input');
$body = (is_string($rawBody) && $rawBody !== '') ? (json_decode($rawBody, true) ?: []) : [];
$user = ($appKey !== '') ? tikama_auth_user($pdo, $appKey) : null;

function tikama_sys_cfg(PDO $pdo): array
{
    $out = [];
    try {
        $rows = $pdo->query('SELECT config_key, config_value FROM system_config')->fetchAll();
        foreach ($rows as $r) {
            $out[(string)$r['config_key']] = (string)$r['config_value'];
        }
    } catch (Throwable) {
    }
    return $out;
}

if ($uriPath === '/api/system/status' && $method === 'GET') {
    $adminCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin' AND is_active = 1")->fetchColumn();
    $cfg = tikama_sys_cfg($pdo);
    $locked = (($cfg['installation_locked'] ?? '') === '1') || is_file($rootDir . '/storage/installed.lock');
    tikama_json_response(200, [
        'version' => $cfg['app_version'] ?? '4.0.0',
        'needsSuperAdminSetup' => $adminCount === 0,
        'installationLocked' => $locked && $adminCount > 0,
        'hasEnvAdminOverride' => false,
        'todayJalali' => date('Y/m/d'),
    ]);
}

if ($uriPath === '/api/brand' && $method === 'GET') {
    $brand = $pdo->query('SELECT * FROM brand_settings WHERE id = 1 LIMIT 1')->fetch() ?: new stdClass();
    $menus = $pdo->query('SELECT * FROM header_menus WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll();
    $sections = $pdo->query('SELECT * FROM homepage_sections ORDER BY sort_order ASC, id ASC')->fetchAll();
    tikama_json_response(200, ['brand' => $brand, 'menus' => $menus, 'sections' => $sections]);
}

if ($uriPath === '/api/settings/public' && $method === 'GET') {
    $cfg = tikama_sys_cfg($pdo);
    tikama_json_response(200, [
        'serverNowIso' => gmdate('c'),
        'seatColors' => [
            'available' => $cfg['seat_color_available'] ?? '#10B981',
            'sold' => $cfg['seat_color_sold'] ?? '#EF4444',
            'guest' => $cfg['seat_color_guest'] ?? '#8B5CF6',
            'permanent_locked' => '#09090B',
        ],
        'cutoffMinutes' => (int)($cfg['cutoff_minutes'] ?? 20),
        'prePaymentWarningText' => $cfg['pre_payment_warning_text'] ?? "بعد از پرداخت امکان کنسلی و جابجایی نیست.\\n\\n● قبل از پرداخت VPN را خاموش کنید.",
        'bestsellersConfig' => [
            'enabled' => ($cfg['bestsellers_enabled'] ?? '1') !== '0',
            'title' => $cfg['bestsellers_title'] ?? 'بیشترین استقبال',
            'limit' => min(10, max(1, (int)($cfg['bestsellers_limit'] ?? 10))),
            'mode' => (($cfg['bestsellers_mode'] ?? 'events') === 'sessions') ? 'sessions' : 'events',
            'showImage' => ($cfg['bestsellers_show_image'] ?? '1') !== '0',
            'showCount' => ($cfg['bestsellers_show_count'] ?? '1') !== '0',
        ],
        'showcaseTabs' => [
            'all' => ($cfg['showcase_tab_all'] ?? '1') !== '0',
            'featured' => ($cfg['showcase_tab_featured'] ?? '1') !== '0',
            'popular' => ($cfg['showcase_tab_popular'] ?? '1') !== '0',
            'special' => ($cfg['showcase_tab_special'] ?? '1') !== '0',
        ],
    ]);
}

if ($uriPath === '/api/banners/active' && $method === 'GET') {
    $all = $pdo->query('SELECT * FROM hero_banners WHERE is_active = 1 ORDER BY sort_order ASC, id DESC')->fetchAll();
    $now = time();
    $active = [];
    foreach ($all as $b) {
        if (!empty($b['starts_at']) && strtotime((string)$b['starts_at']) > $now) continue;
        if (!empty($b['ends_at']) && strtotime((string)$b['ends_at']) < $now) continue;
        $b['desktop_image'] = (string)($b['desktop_image'] ?? $b['desktop_image_url'] ?? '');
        $b['mobile_image'] = (string)($b['mobile_image'] ?? $b['mobile_image_url'] ?? '');
        $b['link_url'] = (string)($b['link_url'] ?? $b['target_url'] ?? '');
        $b['cta_label'] = (string)($b['cta_text'] ?? $b['button_text'] ?? 'مشاهده جزئیات');
        $active[] = $b;
    }
    tikama_json_response(200, ['banners' => $active, 'serverNowIso' => gmdate('c')]);
}

if ($uriPath === '/api/homepage-intro' && $method === 'GET') {
    $intro = $pdo->query('SELECT * FROM homepage_intro_settings WHERE id = 1 LIMIT 1')->fetch() ?: null;
    tikama_json_response(200, ['intro' => $intro]);
}

if (($uriPath === '/api/bestsellers' || $uriPath === '/api/events/bestsellers') && $method === 'GET') {
    $cfg = tikama_sys_cfg($pdo);
    $enabled = ($cfg['bestsellers_enabled'] ?? '1') !== '0';
    $limit = min(10, max(1, (int)($cfg['bestsellers_limit'] ?? 10)));
    $mode = (($cfg['bestsellers_mode'] ?? 'events') === 'sessions') ? 'sessions' : 'events';
    if (!$enabled) {
        tikama_json_response(200, ['enabled' => false, 'mode' => $mode, 'items' => []]);
    }
    if ($mode === 'sessions') {
        $stmt = $pdo->prepare(
            "SELECT s.id AS session_id, s.title AS session_title, s.session_date, s.jalali_date, s.start_time,
                    e.id AS event_id, e.title AS event_title, e.slug AS event_slug,
                    COALESCE(NULLIF(e.poster_image, ''), e.cover_image) AS cover_image, e.city, e.venue_name,
                    COUNT(t.id) AS online_tickets_sold
             FROM tickets t
             JOIN orders o ON o.id = t.order_id
             JOIN event_sessions s ON s.id = t.session_id
             JOIN events e ON e.id = t.event_id
             JOIN categories c ON c.id = e.category_id
             WHERE t.deleted_at IS NULL AND t.status IN ('valid','used') AND t.is_guest = 0
               AND o.channel = 'online' AND o.payment_method = 'online_gateway'
               AND o.status IN ('paid','completed') AND o.is_guest = 0
               AND e.exclude_from_bestsellers = 0 AND e.sale_status != 'draft'
               AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1
             GROUP BY s.id
             HAVING online_tickets_sold > 0
             ORDER BY online_tickets_sold DESC
             LIMIT ?"
        );
        $stmt->execute([$limit]);
        $items = $stmt->fetchAll();
    } else {
        $stmt = $pdo->prepare(
            "SELECT e.id AS event_id, e.title AS event_title, e.slug AS event_slug,
                    COALESCE(NULLIF(e.poster_image, ''), e.cover_image) AS cover_image,
                    e.city, e.venue_name, e.jalali_date_label, c.name AS category_name,
                    COUNT(t.id) AS online_tickets_sold,
                    (SELECT CONCAT(s.jalali_date, ' · ', s.start_time) FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date ASC LIMIT 1) AS next_session_label
             FROM tickets t
             JOIN orders o ON o.id = t.order_id
             JOIN events e ON e.id = t.event_id
             JOIN categories c ON c.id = e.category_id
             WHERE t.deleted_at IS NULL AND t.status IN ('valid','used') AND t.is_guest = 0
               AND o.channel = 'online' AND o.payment_method = 'online_gateway'
               AND o.status IN ('paid','completed') AND o.is_guest = 0
               AND e.exclude_from_bestsellers = 0 AND e.sale_status != 'draft'
               AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1
             GROUP BY e.id
             HAVING online_tickets_sold > 0
             ORDER BY online_tickets_sold DESC
             LIMIT ?"
        );
        $stmt->execute([$limit]);
        $items = $stmt->fetchAll();
    }
    tikama_json_response(200, [
        'enabled' => true,
        'mode' => $mode,
        'title' => $cfg['bestsellers_title'] ?? 'بیشترین استقبال',
        'showImage' => ($cfg['bestsellers_show_image'] ?? '1') !== '0',
        'showCount' => ($cfg['bestsellers_show_count'] ?? '1') !== '0',
        'items' => $items,
    ]);
}

if ($uriPath === '/api/catalog' && $method === 'GET') {
    $cfg = tikama_sys_cfg($pdo);
    $categories = $pdo->query('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll();

    $category = trim((string)($_GET['category'] ?? ''));
    $city = trim((string)($_GET['city'] ?? ''));
    $search = trim((string)($_GET['search'] ?? ''));
    $status = trim((string)($_GET['status'] ?? ''));

    $sql = "SELECT e.*, c.name AS category_name, c.slug AS category_slug,
                   (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled' AND COALESCE(s.online_sale_status, 'active') != 'disabled') AS active_sessions_count,
                   (SELECT COALESCE(SUM(GREATEST(0, CAST(s.capacity AS SIGNED) - CAST(s.sold_count AS SIGNED) - CAST(COALESCE(s.guest_count, 0) AS SIGNED))), 0) FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled' AND COALESCE(s.online_sale_status, 'active') NOT IN ('disabled','paused')) AS remaining_capacity,
                   (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) AS last_session_jalali,
                   (SELECT COUNT(*) FROM tickets t JOIN orders o ON o.id = t.order_id WHERE t.event_id = e.id AND t.deleted_at IS NULL AND t.status IN ('valid','used') AND o.channel = 'online' AND o.payment_method = 'online_gateway' AND o.status IN ('paid','completed') AND o.is_guest = 0) AS online_tickets_sold
            FROM events e
            JOIN categories c ON c.id = e.category_id
            WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1";
    $params = [];
    if ($category !== '' && $category !== 'all') {
        $sql .= ' AND c.slug = ?';
        $params[] = $category;
    }
    if ($city !== '' && $city !== 'all') {
        $sql .= ' AND e.city = ?';
        $params[] = $city;
    }
    if ($status !== '' && $status !== 'all') {
        $sql .= ' AND e.sale_status = ?';
        $params[] = $status;
    }
    if ($search !== '') {
        $sql .= ' AND (e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR c.name LIKE ? OR e.summary LIKE ?)';
        $q = "%{$search}%";
        array_push($params, $q, $q, $q, $q, $q);
    }
    $sql .= ' ORDER BY e.is_featured DESC, online_tickets_sold DESC, e.id DESC';
    $evStmt = $pdo->prepare($sql);
    $evStmt->execute($params);
    $events = $evStmt->fetchAll();

    $archivePreview = $pdo->query(
        "SELECT e.*, c.name AS category_name, c.slug AS category_slug,
                (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) AS last_session_jalali
         FROM events e JOIN categories c ON c.id = e.category_id
         WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 1
         ORDER BY COALESCE(NULLIF(e.archived_at, ''), CAST(e.end_date AS CHAR), CAST(e.created_at AS CHAR)) DESC, e.id DESC
         LIMIT 3"
    )->fetchAll();
    $archiveTotalCount = (int)$pdo->query("SELECT COUNT(*) FROM events WHERE sale_status != 'draft' AND COALESCE(is_archived, 0) = 1")->fetchColumn();
    $cities = $pdo->query("SELECT e.city, COUNT(*) AS count FROM events e JOIN categories c ON c.id = e.category_id WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1 GROUP BY e.city ORDER BY count DESC")->fetchAll();
    $cmsPages = $pdo->query('SELECT slug, title, page_type, current_version FROM cms_pages WHERE is_published = 1')->fetchAll();

    tikama_json_response(200, [
        'categories' => $categories,
        'events' => $events,
        'archivePreview' => $archivePreview,
        'archiveTotalCount' => $archiveTotalCount,
        'cities' => $cities,
        'organizers' => [],
        'cmsPages' => $cmsPages,
        'showcaseTabs' => [
            'all' => ($cfg['showcase_tab_all'] ?? '1') !== '0',
            'featured' => ($cfg['showcase_tab_featured'] ?? '1') !== '0',
            'popular' => ($cfg['showcase_tab_popular'] ?? '1') !== '0',
            'special' => ($cfg['showcase_tab_special'] ?? '1') !== '0',
        ],
    ]);
}

if (preg_match('#^/api/events/([^/]+)$#', $uriPath, $em) && $method === 'GET' && !in_array($em[1], ['search', 'archive', 'bestsellers'], true)) {
    $param = rawurldecode($em[1]);
    $isNum = ctype_digit($param);
    $stmt = $pdo->prepare(
        "SELECT e.*, c.name AS category_name, c.slug AS category_slug,
                (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) AS last_session_jalali
         FROM events e JOIN categories c ON c.id = e.category_id
         WHERE " . ($isNum ? 'e.id = ?' : 'e.slug = ?') . ' LIMIT 1'
    );
    $stmt->execute([$isNum ? (int)$param : $param]);
    $event = $stmt->fetch();
    if (!$event) {
        tikama_json_response(404, ['error' => 'رویداد مورد نظر یافت نشد.']);
    }
    $sStmt = $pdo->prepare(
        "SELECT s.*, (SELECT COUNT(*) FROM hall_seats hs WHERE hs.session_id = s.id AND hs.status = 'available') AS available_seats
         FROM event_sessions s
         WHERE s.event_id = ? AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled'
         ORDER BY s.session_date ASC, s.start_time ASC"
    );
    $sStmt->execute([(int)$event['id']]);
    $sessions = $sStmt->fetchAll();

    $rStmt = $pdo->prepare("SELECT r.*, COALESCE(u.full_name, r.author_name) AS author_name FROM event_reviews r LEFT JOIN users u ON u.id = r.user_id WHERE r.event_id = ? AND r.status = 'approved' ORDER BY r.created_at DESC");
    $rStmt->execute([(int)$event['id']]);
    $reviews = $rStmt->fetchAll();

    $aStmt = $pdo->prepare('SELECT * FROM event_announcements WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
    $aStmt->execute([(int)$event['id']]);
    $announcements = $aStmt->fetchAll();

    $bStmt = $pdo->prepare('SELECT * FROM event_content_blocks WHERE event_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC');
    $bStmt->execute([(int)$event['id']]);
    $contentBlocks = $bStmt->fetchAll();

    $simStmt = $pdo->prepare(
        "SELECT e.id, e.title, e.slug, e.cover_image, e.poster_image, e.venue_name, e.city, e.sale_status, c.name AS category_name, c.slug AS category_slug
         FROM events e JOIN categories c ON c.id = e.category_id
         WHERE e.id != ? AND e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0
         ORDER BY CASE WHEN e.category_id = ? THEN 0 ELSE 1 END, e.is_featured DESC, e.id DESC LIMIT 4"
    );
    $simStmt->execute([(int)$event['id'], (int)$event['category_id']]);
    $similarEvents = $simStmt->fetchAll();

    tikama_json_response(200, [
        'event' => $event,
        'sessions' => $sessions,
        'reviews' => $reviews,
        'announcements' => $announcements,
        'contentBlocks' => $contentBlocks,
        'similarEvents' => $similarEvents,
        'hallMapLayout' => null,
    ]);
}

if (preg_match('#^/api/cms/([^/]+)$#', $uriPath, $cm) && $method === 'GET') {
    $slug = rawurldecode($cm[1]);
    $stmt = $pdo->prepare('SELECT * FROM cms_pages WHERE slug = ? AND is_published = 1 LIMIT 1');
    $stmt->execute([$slug]);
    $page = $stmt->fetch();
    if (!$page) {
        tikama_json_response(404, ['error' => 'صفحه مورد نظر یافت نشد یا هنوز منتشر نشده است.']);
    }
    $faqItems = $slug === 'faq' ? $pdo->query('SELECT * FROM faq_items WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')->fetchAll() : [];
    $page['faqItems'] = $faqItems;
    tikama_json_response(200, ['page' => $page]);
}

if ($uriPath === '/api/newsletter' && $method === 'POST') {
    $email = strtolower(trim((string)($body['email'] ?? '')));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        tikama_json_response(400, ['error' => 'لطفاً یک آدرس ایمیل معتبر وارد کنید.']);
    }
    $pdo->prepare('INSERT IGNORE INTO newsletter_subscribers (email) VALUES (?)')->execute([$email]);
    tikama_json_response(200, ['ok' => true, 'message' => 'عضویت شما در خبرنامه فرهنگی تیکاما با موفقیت ثبت شد.']);
}

if ($uriPath === '/api/auth/login' && $method === 'POST') {
    $ident = trim((string)($body['identifier'] ?? $body['username'] ?? $body['mobile'] ?? ''));
    $pass = (string)($body['password'] ?? '');
    if ($ident === '' || $pass === '') {
        tikama_json_response(400, ['error' => 'نام کاربری/موبایل و رمز عبور الزامی است.']);
    }
    $normMob = tikama_normalize_mobile($ident);
    $stmt = $pdo->prepare('SELECT * FROM users WHERE (username = ? OR email = ? OR mobile = ? OR (? != "" AND mobile = ?)) LIMIT 1');
    $stmt->execute([$ident, $ident, $ident, $normMob, $normMob]);
    $u = $stmt->fetch();
    if ($u && $u['role'] === 'customer') {
        tikama_json_response(403, ['error' => 'حساب‌های کاربری عادی امکان ورود از بخش «ورود نمایندگان» را ندارند.']);
    }
    if (!$u || !(int)$u['is_active'] || !password_verify($pass, (string)$u['password_hash'])) {
        tikama_json_response(401, ['error' => 'نام کاربری یا رمز عبور نادرست است.']);
    }
    $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([(int)$u['id']]);
    $token = tikama_sign_token(['uid' => (int)$u['id'], 'role' => $u['role'], 'exp' => time() + 86400 * 7], $appKey ?: hash('sha256', __FILE__));
    unset($u['password_hash']);
    $u['permissions'] = $u['role'] === 'super_admin' ? ['*'] : [];
    $redirectTo = match ($u['role']) {
        'super_admin' => '/superadmin',
        'sales_rep' => '/salers',
        default => '/scanner',
    };
    tikama_json_response(200, ['token' => $token, 'user' => $u, 'redirectTo' => $redirectTo]);
}

if ($uriPath === '/api/auth/me' && $method === 'GET') {
    tikama_json_response(200, ['user' => $user]);
}

if ($uriPath === '/api/auth/logout' && $method === 'POST') {
    tikama_json_response(200, ['ok' => true]);
}

if ($uriPath === '/api/admin/contacts' && $method === 'GET') {
    tikama_require_perm($user, 'manage_contacts');
    $search = trim((string)($_GET['search'] ?? ''));
    $dedup = (($_GET['deduplicate'] ?? '1') !== '0');
    $eventIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['eventIds'] ?? ''))), fn ($v) => $v > 0));
    $sessionIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['sessionIds'] ?? ''))), fn ($v) => $v > 0));

    $where = ['c.deleted_at IS NULL'];
    $params = [];
    if ($search !== '') {
        $like = '%' . $search . '%';
        $where[] = '(c.first_name LIKE ? OR c.last_name LIKE ? OR c.full_name LIKE ? OR c.mobile LIKE ? OR c.email LIKE ?)';
        array_push($params, $like, $like, $like, $like, $like);
    }
    $sql = 'SELECT c.* FROM contacts c WHERE ' . implode(' AND ', $where) . ' ORDER BY c.id DESC LIMIT 500';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $contacts = $stmt->fetchAll();

    $linkStmt = $pdo->prepare('SELECT cel.*, COALESCE(e.title, cel.event_title_snapshot) AS event_title, COALESCE(es.title, cel.session_title_snapshot) AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot) AS session_jalali_date FROM contact_event_links cel LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE cel.contact_id = ? ORDER BY cel.id DESC');
    $out = [];
    foreach ($contacts as $c) {
        $linkStmt->execute([(int)$c['id']]);
        $links = $linkStmt->fetchAll();
        if (!empty($eventIds) || !empty($sessionIds)) {
            $links = array_values(array_filter($links, function ($l) use ($eventIds, $sessionIds) {
                if (!empty($sessionIds)) return in_array((int)$l['session_id'], $sessionIds, true);
                return in_array((int)$l['event_id'], $eventIds, true);
            }));
            if (empty($links)) continue;
        }
        $c['links'] = $links;
        $c['events_summary'] = $links;
        if ($dedup) {
            $out[] = $c;
        } else {
            if (empty($links)) {
                $out[] = $c;
            } else {
                foreach ($links as $lk) {
                    $clone = $c;
                    $clone['active_link'] = $lk;
                    $out[] = $clone;
                }
            }
        }
    }
    tikama_json_response(200, ['contacts' => $out, 'total' => count($out)]);
}

if ($uriPath === '/api/admin/contacts' && $method === 'POST') {
    tikama_require_perm($user, 'manage_contacts');
    $mob = tikama_normalize_mobile((string)($body['mobile'] ?? ''));
    if ($mob === '') tikama_json_response(400, ['error' => 'شماره موبایل معتبر نیست.']);
    $sp = tikama_split_name((string)($body['full_name'] ?? ''), (string)($body['first_name'] ?? ''), (string)($body['last_name'] ?? ''));
    $consent = isset($body['sms_consent']) ? ((int)(bool)$body['sms_consent']) : 1;
    $stmt = $pdo->prepare('INSERT INTO contacts (first_name, last_name, full_name, mobile, email, sms_consent, source, notes) VALUES (?, ?, ?, ?, ?, ?, "manual", ?) ON DUPLICATE KEY UPDATE first_name = VALUES(first_name), last_name = VALUES(last_name), full_name = VALUES(full_name), email = VALUES(email), sms_consent = VALUES(sms_consent), deleted_at = NULL');
    $stmt->execute([$sp['first_name'], $sp['last_name'], $sp['full_name'], $mob, trim((string)($body['email'] ?? '')), $consent, trim((string)($body['notes'] ?? ''))]);
    tikama_json_response(201, ['ok' => true, 'mobile' => $mob]);
}

if (preg_match('#^/api/admin/contacts/(\\d+)$#', $uriPath, $cm)) {
    tikama_require_perm($user, 'manage_contacts');
    $cid = (int)$cm[1];
    if ($method === 'DELETE') {
        $pdo->prepare('UPDATE contacts SET deleted_at = NOW() WHERE id = ?')->execute([$cid]);
        tikama_json_response(200, ['ok' => true]);
    }
    if ($method === 'PATCH' || $method === 'PUT') {
        $sp = tikama_split_name((string)($body['full_name'] ?? ''), (string)($body['first_name'] ?? ''), (string)($body['last_name'] ?? ''));
        $pdo->prepare('UPDATE contacts SET first_name = COALESCE(NULLIF(?, ""), first_name), last_name = COALESCE(NULLIF(?, ""), last_name), full_name = COALESCE(NULLIF(?, ""), full_name), email = ?, sms_consent = ?, notes = ? WHERE id = ? AND deleted_at IS NULL')
            ->execute([$sp['first_name'], $sp['last_name'], $sp['full_name'], trim((string)($body['email'] ?? '')), isset($body['sms_consent']) ? (int)(bool)$body['sms_consent'] : 1, trim((string)($body['notes'] ?? '')), $cid]);
        tikama_json_response(200, ['ok' => true]);
    }
}

if ($uriPath === '/api/admin/contacts/export.xlsx' && $method === 'GET') {
    tikama_require_perm($user, 'export_contacts');
    $mode = (($_GET['mode'] ?? 'unique_numbers') === 'with_records') ? 'with_records' : 'unique_numbers';
    $eventIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['eventIds'] ?? ''))), fn ($v) => $v > 0));
    $sessionIds = array_values(array_filter(array_map('intval', explode(',', (string)($_GET['sessionIds'] ?? ''))), fn ($v) => $v > 0));

    $rows = [];
    if ($mode === 'with_records') {
        $sql = 'SELECT c.first_name, c.last_name, c.mobile, COALESCE(e.title, cel.event_title_snapshot, "") AS event_title, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS session_date, cel.event_id, cel.session_id FROM contacts c LEFT JOIN contact_event_links cel ON cel.contact_id = c.id LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE c.deleted_at IS NULL ORDER BY c.id DESC, cel.id DESC';
        $all = $pdo->query($sql)->fetchAll();
        foreach ($all as $r) {
            if (!empty($sessionIds) && !in_array((int)$r['session_id'], $sessionIds, true)) continue;
            if (!empty($eventIds) && empty($sessionIds) && !in_array((int)$r['event_id'], $eventIds, true)) continue;
            $rows[] = $r;
        }
    } else {
        $all = $pdo->query('SELECT id, first_name, last_name, mobile FROM contacts WHERE deleted_at IS NULL ORDER BY id DESC')->fetchAll();
        $lkStmt = $pdo->prepare('SELECT cel.event_id, cel.session_id, COALESCE(e.title, cel.event_title_snapshot, "") AS event_title, COALESCE(es.title, cel.session_title_snapshot, "") AS session_title, COALESCE(es.jalali_date, cel.session_jalali_snapshot, "") AS session_date FROM contact_event_links cel LEFT JOIN events e ON e.id = cel.event_id LEFT JOIN event_sessions es ON es.id = cel.session_id WHERE cel.contact_id = ? ORDER BY cel.id DESC');
        foreach ($all as $c) {
            $lkStmt->execute([(int)$c['id']]);
            $links = $lkStmt->fetchAll();
            if (!empty($eventIds) || !empty($sessionIds)) {
                $links = array_values(array_filter($links, fn ($l) => !empty($sessionIds) ? in_array((int)$l['session_id'], $sessionIds, true) : in_array((int)$l['event_id'], $eventIds, true)));
                if (empty($links)) continue;
            }
            $firstLk = $links[0] ?? ['event_title' => '', 'session_title' => '', 'session_date' => ''];
            $rows[] = array_merge($c, $firstLk);
        }
    }
    tikama_stream_xlsx($rows, 'tikama-contacts-' . date('Ymd-His') . '.xlsx');
}

function tikama_resolve_sms_adapter(string $code): ?SmsProviderInterface
{
    return match (strtolower(trim($code))) {
        'pino' => new PinoSmsAdapter(),
        'kavenegar' => new KavenegarAdapter(),
        'ippanel' => new IpPanelAdapter(),
        'smsir' => new SmsIrAdapter(),
        'melipayamak' => new PayamakPanelAdapter('melipayamak'),
        'farapayamak' => new PayamakPanelAdapter('farapayamak'),
        default => null,
    };
}

if ($uriPath === '/api/admin/sms-campaigns' && $method === 'GET') {
    tikama_require_perm($user, 'send_bulk_sms');
    $rows = $pdo->query('SELECT sc.*, COALESCE(e.title, "") AS event_title, COALESCE(sg.name, "") AS gateway_name FROM sms_campaigns sc LEFT JOIN events e ON e.id = sc.event_id LEFT JOIN sms_gateways sg ON sg.id = sc.gateway_id ORDER BY sc.id DESC LIMIT 100')->fetchAll();
    tikama_json_response(200, ['campaigns' => $rows]);
}

if ($uriPath === '/api/admin/sms-campaigns/preview' && $method === 'POST') {
    tikama_require_perm($user, 'send_bulk_sms');
    $eventId = (int)($body['event_id'] ?? 0);
    $sessionIds = array_values(array_filter(array_map('intval', (array)($body['session_ids'] ?? [])), fn ($v) => $v > 0));
    if ($eventId <= 0) tikama_json_response(400, ['error' => 'انتخاب رویداد الزامی است.']);

    $sql = 'SELECT DISTINCT c.id, c.full_name, c.mobile, c.sms_consent FROM contacts c JOIN contact_event_links cel ON cel.contact_id = c.id WHERE c.deleted_at IS NULL AND cel.event_id = ?';
    $params = [$eventId];
    if (!empty($sessionIds)) {
        $ph = implode(',', array_fill(0, count($sessionIds), '?'));
        $sql .= " AND cel.session_id IN ({$ph})";
        array_push($params, ...$sessionIds);
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $all = $stmt->fetchAll();
    $eligible = array_values(array_filter($all, fn ($r) => (int)$r['sms_consent'] === 1));
    tikama_json_response(200, [
        'total_unique' => count($all),
        'eligible_count' => count($eligible),
        'no_consent_count' => count($all) - count($eligible),
        'sample' => array_slice($eligible, 0, 50),
    ]);
}

if ($uriPath === '/api/admin/sms-campaigns/test-send' && $method === 'POST') {
    tikama_require_perm($user, 'send_bulk_sms');
    $mobile = tikama_normalize_mobile((string)($body['mobile'] ?? ''));
    $msg = trim((string)($body['message_body'] ?? ''));
    $gwId = (int)($body['gateway_id'] ?? 0);
    if ($mobile === '' || $msg === '') {
        tikama_json_response(400, ['error' => 'شماره موبایل تست و متن پیام الزامی است.']);
    }
    if ($gwId > 0) {
        $gwStmt = $pdo->prepare('SELECT * FROM sms_gateways WHERE id = ? LIMIT 1');
        $gwStmt->execute([$gwId]);
        $gw = $gwStmt->fetch();
    } else {
        $gw = $pdo->query('SELECT * FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1')->fetch();
    }
    $adapter = $gw ? tikama_resolve_sms_adapter((string)$gw['provider_code']) : null;
    if (!$gw || !$adapter) {
        tikama_json_response(400, ['error' => 'پنل پیامکی فعال یافت نشد.']);
    }
    $gw['api_key'] = $gw['api_key_enc'] ?? '';
    $gw['password'] = $gw['password_enc'] ?? '';
    $res = $adapter->sendSms($gw, [
        'recipient_mobile' => $mobile,
        'message' => $msg,
        'sending_type' => ($body['sending_type'] ?? 'webservice') === 'pattern' ? 'pattern' : 'webservice',
        'pattern_code' => (string)($body['pattern_code'] ?? ''),
        'pattern_params' => (array)($body['pattern_params'] ?? []),
        'sender_number' => (string)($gw['sender_number'] ?? ''),
    ]);
    tikama_json_response($res['ok'] ? 200 : 400, $res);
}

if ($uriPath === '/api/admin/sms-campaigns' && $method === 'POST') {
    tikama_require_perm($user, 'send_bulk_sms');
    if (empty($body['confirmed'])) {
        tikama_json_response(400, ['error' => 'تأیید نهایی برای شروع ارسال پیامک الزامی است.']);
    }
    $eventId = (int)($body['event_id'] ?? 0);
    $sessionIds = array_values(array_filter(array_map('intval', (array)($body['session_ids'] ?? [])), fn ($v) => $v > 0));
    $msg = trim((string)($body['message_body'] ?? ''));
    if ($eventId <= 0 || $msg === '') {
        tikama_json_response(400, ['error' => 'رویداد و متن پیامک الزامی است.']);
    }
    $gwId = (int)($body['gateway_id'] ?? 0);
    if ($gwId <= 0) {
        $gw = $pdo->query('SELECT id, sender_number FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1')->fetch();
        $gwId = (int)($gw['id'] ?? 0);
    }

    $sql = 'SELECT DISTINCT c.id, c.full_name, c.mobile, c.sms_consent FROM contacts c JOIN contact_event_links cel ON cel.contact_id = c.id WHERE c.deleted_at IS NULL AND cel.event_id = ?';
    $params = [$eventId];
    if (!empty($sessionIds)) {
        $ph = implode(',', array_fill(0, count($sessionIds), '?'));
        $sql .= " AND cel.session_id IN ({$ph})";
        array_push($params, ...$sessionIds);
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $recipients = $stmt->fetchAll();

    $eligibleCount = 0;
    $skippedCount = 0;
    foreach ($recipients as $r) {
        if ((int)$r['sms_consent'] === 1) $eligibleCount++;
        else $skippedCount++;
    }

    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare('INSERT INTO sms_campaigns (title, event_id, session_ids_json, gateway_id, sending_type, pattern_code, pattern_params_json, message_body, total_recipients, queued_count, skipped_count, status, created_by_user_id, confirmed_by_user_id, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "queued", ?, ?, NOW())');
        $ins->execute([
            trim((string)($body['title'] ?? 'کمپین پیامکی تیکاما')),
            $eventId,
            json_encode($sessionIds),
            $gwId ?: null,
            ($body['sending_type'] ?? 'webservice') === 'pattern' ? 'pattern' : 'webservice',
            (string)($body['pattern_code'] ?? ''),
            json_encode($body['pattern_params'] ?? new stdClass(), JSON_UNESCAPED_UNICODE),
            $msg,
            count($recipients),
            $eligibleCount,
            $skippedCount,
            (int)$user['id'],
            (int)$user['id'],
        ]);
        $campId = (int)$pdo->lastInsertId();
        $insRec = $pdo->prepare('INSERT IGNORE INTO sms_campaign_recipients (campaign_id, contact_id, mobile, full_name, event_id, status) VALUES (?, ?, ?, ?, ?, ?)');
        foreach ($recipients as $r) {
            $insRec->execute([
                $campId,
                (int)$r['id'],
                (string)$r['mobile'],
                (string)$r['full_name'],
                $eventId,
                ((int)$r['sms_consent'] === 1) ? 'queued' : 'skipped_no_consent',
            ]);
        }
        $pdo->commit();
        tikama_json_response(201, ['ok' => true, 'campaign_id' => $campId, 'queued_count' => $eligibleCount]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        tikama_json_response(500, ['error' => 'خطا در ثبت صف کمپین پیامکی.']);
    }
}

if ($uriPath === '/api/admin/dashboard-v2' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $kpis = $pdo->query(
        "SELECT
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN total_toman ELSE 0 END), 0) AS total_sales,
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN subtotal_toman ELSE 0 END), 0) AS gross_revenue,
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN site_fee_toman ELSE 0 END), 0) AS total_site_fee,
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 AND DATE(created_at) = CURDATE() THEN total_toman ELSE 0 END), 0) AS today_sales,
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN total_toman ELSE 0 END), 0) AS month_sales,
           COUNT(*) AS total_orders,
           COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN ticket_count ELSE 0 END), 0) AS tickets_sold,
           COALESCE(SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END), 0) AS pending_orders,
           COALESCE(SUM(CASE WHEN status IN ('cancelled','refunded','failed') THEN 1 ELSE 0 END), 0) AS cancelled_orders
         FROM orders"
    )->fetch() ?: [];
    $kpis['guest_tickets'] = (int)$pdo->query("SELECT COUNT(*) FROM tickets WHERE is_guest = 1 AND status != 'cancelled' AND deleted_at IS NULL")->fetchColumn();
    $kpis['active_events'] = (int)$pdo->query("SELECT COUNT(*) FROM events WHERE sale_status = 'on_sale' AND COALESCE(is_archived, 0) = 0")->fetchColumn();
    $kpis['active_sessions'] = (int)$pdo->query("SELECT COUNT(*) FROM event_sessions WHERE status = 'on_sale'")->fetchColumn();
    $kpis['users'] = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE is_active = 1")->fetchColumn();
    $kpis['reps'] = (int)$pdo->query("SELECT COUNT(*) FROM sales_representatives WHERE is_active = 1 AND deleted_at IS NULL")->fetchColumn();
    $kpis['unread_support_tickets'] = (int)$pdo->query("SELECT COUNT(*) FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'")->fetchColumn();
    $kpis['remaining_capacity'] = (int)$pdo->query("SELECT COALESCE(SUM(GREATEST(0, CAST(capacity AS SIGNED) - CAST(sold_count AS SIGNED) - CAST(guest_count AS SIGNED))), 0) FROM event_sessions WHERE status IN ('on_sale','scheduled')")->fetchColumn();
    $salesByChannel = $pdo->query("SELECT channel, COUNT(*) AS order_count, COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN total_toman ELSE 0 END), 0) AS revenue FROM orders GROUP BY channel")->fetchAll();
    tikama_json_response(200, ['kpis' => $kpis, 'chart' => [], 'salesByChannel' => $salesByChannel]);
}

if ($uriPath === '/api/admin/events' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $events = $pdo->query('SELECT e.*, c.name AS category_name FROM events e LEFT JOIN categories c ON c.id = e.category_id ORDER BY e.id DESC')->fetchAll();
    $categories = $pdo->query('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')->fetchAll();
    tikama_json_response(200, ['events' => $events, 'categories' => $categories]);
}

if ($uriPath === '/api/admin/orders' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $orders = $pdo->query('SELECT o.*, e.title AS event_title FROM orders o LEFT JOIN events e ON e.id = o.event_id ORDER BY o.id DESC LIMIT 200')->fetchAll();
    tikama_json_response(200, ['orders' => $orders]);
}

if ($uriPath === '/api/admin/discounts' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $discounts = $pdo->query('SELECT * FROM discounts ORDER BY id DESC')->fetchAll();
    tikama_json_response(200, ['discounts' => $discounts]);
}

if ($uriPath === '/api/admin/cms' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    tikama_json_response(200, [
        'pages' => $pdo->query('SELECT * FROM cms_pages ORDER BY id DESC')->fetchAll(),
        'menus' => $pdo->query('SELECT * FROM header_menus ORDER BY sort_order ASC')->fetchAll(),
        'sections' => $pdo->query('SELECT * FROM homepage_sections ORDER BY sort_order ASC')->fetchAll(),
    ]);
}

if ($uriPath === '/api/admin/users' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $users = $pdo->query('SELECT id, full_name, first_name, last_name, username, mobile, email, role, is_active, last_login_at, created_at FROM users ORDER BY id DESC LIMIT 300')->fetchAll();
    tikama_json_response(200, ['users' => $users]);
}

if ($uriPath === '/api/admin/reports' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $byEvent = $pdo->query(
        "SELECT e.id, e.title, e.city, COUNT(o.id) AS orders,
                COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.ticket_count ELSE 0 END), 0) AS tickets_sold,
                COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.total_toman ELSE 0 END), 0) AS revenue_toman,
                COALESCE(SUM(CASE WHEN o.status = 'refunded' THEN o.total_toman ELSE 0 END), 0) AS refunded_toman,
                (SELECT COALESCE(SUM(CAST(s.capacity AS SIGNED) - CAST(s.sold_count AS SIGNED)), 0) FROM event_sessions s WHERE s.event_id = e.id) AS remaining_capacity
         FROM events e LEFT JOIN orders o ON o.event_id = e.id
         GROUP BY e.id ORDER BY revenue_toman DESC"
    )->fetchAll();
    $auditLogs = $pdo->query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100')->fetchAll();
    tikama_json_response(200, ['byEvent' => $byEvent, 'auditLogs' => $auditLogs]);
}

if ($uriPath === '/api/admin/system/release' && $method === 'GET') {
    if (!$user || $user['role'] !== 'super_admin') tikama_json_response(403, ['error' => 'دسترسی محدود به مدیر کل']);
    $cfg = tikama_sys_cfg($pdo);
    tikama_json_response(200, [
        'version' => $cfg['app_version'] ?? '4.0.0',
        'schemaVersion' => $cfg['schema_version'] ?? '2026.12.12',
        'backups' => [],
        'zipExists' => false,
        'zipSize' => 0,
    ]);
}

if ($uriPath === '/api/support/unread-count' && $method === 'GET') {
    if (!$user) tikama_json_response(200, ['unreadCount' => 0]);
    $c = $user['role'] === 'super_admin'
        ? (int)$pdo->query("SELECT COUNT(*) FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'")->fetchColumn()
        : 0;
    tikama_json_response(200, ['unreadCount' => $c]);
}

if ($uriPath === '/api/admin/sms-stats' && $method === 'GET') {
    tikama_require_perm($user, 'send_bulk_sms');
    $totalSent = (int)$pdo->query("SELECT COUNT(*) FROM sms_logs WHERE status = 'sent'")->fetchColumn();
    $totalFailed = (int)$pdo->query("SELECT COUNT(*) FROM sms_logs WHERE status = 'failed'")->fetchColumn();
    $activeCampaigns = (int)$pdo->query("SELECT COUNT(*) FROM sms_campaigns WHERE status IN ('queued','running')")->fetchColumn();
    tikama_json_response(200, ['totalSent' => $totalSent, 'totalFailed' => $totalFailed, 'activeCampaigns' => $activeCampaigns]);
}

tikama_json_response(404, ['error' => 'مسیر درخواستی در هسته PHP یافت نشد.', 'path' => $uriPath]);
`,
  },
];
