import crypto from 'crypto';
import {
  type PaymentGatewayAdapter,
  type PaymentGatewayCapabilities,
  type PaymentGatewayConfig,
  type PaymentInitiateInput,
  type PaymentInitiateResult,
  type PaymentInquiryResult,
  type PaymentReverseResult,
  type PaymentTestResult,
  type PaymentVerifyInput,
  type PaymentVerifyResult,
  rialToToman,
  safeHttpJson,
  tomanToRial,
} from './types.ts';

function normalizeBase(url: string, fallback: string): string {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  return clean || fallback;
}

function hmacSha512Hex(secretKey: string, payload: string): string {
  return crypto.createHmac('sha512', secretKey).update(payload, 'utf8').digest('hex').toLowerCase();
}

// =========================================================================
// 1. ZarinPal v4 Adapter (Live + Sandbox + IRT/IRR + Verify/Inquiry/Reverse)
// =========================================================================
export class ZarinPalAdapter implements PaymentGatewayAdapter {
  readonly code = 'zarinpal';
  readonly displayName = 'زرین‌پال (ZarinPal)';
  readonly isVerifiedAdapter = true;
  readonly capabilities: PaymentGatewayCapabilities = {
    supportsVerify: true,
    supportsInquiry: true,
    supportsReverse: true,
    supportsFeeCalculation: true,
    supportsSandbox: true,
    supportsCurrencySwitch: true,
    redirectMethod: 'GET',
    verifyWindowMinutes: 30,
    notes: 'پشتیبانی کامل از API نسخه ۴ زرین‌پال، محیط Sandbox، ارز تومان/ریال، استعلام وضعیت و برگشت تراکنش.',
  };

  private resolveUrls(gw: PaymentGatewayConfig) {
    const custom = String(gw.endpoint_url || '').trim().replace(/\/+$/, '');
    // Strip legacy /request.json suffix if preserved from v1 config
    const stripped = custom.replace(/\/request\.json$/i, '');
    const isCustomMock =
      stripped &&
      !stripped.includes('zarinpal.com') &&
      process.env.TIKAMA_ALLOW_LOCAL_MOCK_GATEWAYS === '1';

    if (isCustomMock) {
      return {
        apiBase: stripped,
        startPayBase: `${stripped}/StartPay`,
      };
    }

    if (gw.mode === 'sandbox') {
      return {
        apiBase: 'https://sandbox.zarinpal.com/pg/v4/payment',
        startPayBase: 'https://sandbox.zarinpal.com/pg/StartPay',
      };
    }
    return {
      apiBase: stripped || 'https://payment.zarinpal.com/pg/v4/payment',
      startPayBase: 'https://payment.zarinpal.com/pg/StartPay',
    };
  }

  private getMerchantId(gw: PaymentGatewayConfig): string {
    return gw.merchant_id || gw.api_key || '';
  }

  hasRequiredCredentials(gw: PaymentGatewayConfig): boolean {
    return Boolean(this.getMerchantId(gw));
  }

  async testConnection(gw: PaymentGatewayConfig): Promise<PaymentTestResult> {
    const merchantId = this.getMerchantId(gw);
    if (!merchantId) {
      return { ok: false, status: 'missing_credentials', message: 'کد درگاه (Merchant ID) زرین‌پال وارد نشده است.' };
    }
    const { apiBase } = this.resolveUrls(gw);
    const res = await safeHttpJson(`${apiBase}/feeCalculation.json`, {
      method: 'POST',
      body: {
        merchant_id: merchantId,
        amount: gw.currency_mode === 'IRR' ? 100000 : 10000,
        currency: gw.currency_mode === 'IRR' ? 'IRR' : 'IRT',
      },
    });
    if (res.networkError) {
      return { ok: false, status: 'network_error', message: `خطا در ارتباط با زرین‌پال: ${res.text}` };
    }
    if (res.json?.data && (res.json.data.code === 100 || res.json.data.fee !== undefined)) {
      return {
        ok: true,
        status: 'connected_verified',
        message: `اتصال به زرین‌پال (${gw.mode === 'sandbox' ? 'Sandbox' : 'عملیاتی'}) با موفقیت برقرار و Merchant ID تأیید شد.`,
        details: { feeSample: res.json.data.fee, feeType: res.json.data.fee_type },
      };
    }
    const errMsg = res.json?.errors?.message || res.json?.errors?.[0]?.message || `پاسخ غیرمنتظره (${res.status})`;
    return {
      ok: false,
      status: 'auth_failed',
      message: `بررسی زرین‌پال ناموفق بود: ${errMsg}`,
    };
  }

  async initiatePayment(gw: PaymentGatewayConfig, input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const merchantId = this.getMerchantId(gw);
    if (!merchantId) {
      return { ok: false, errorCode: 'MISSING_CREDENTIALS', errorMessage: 'Merchant ID زرین‌پال تنظیم نشده است.' };
    }
    const { apiBase, startPayBase } = this.resolveUrls(gw);
    const amount = gw.currency_mode === 'IRR' ? tomanToRial(input.amountToman) : Math.round(input.amountToman);
    const res = await safeHttpJson(`${apiBase}/request.json`, {
      method: 'POST',
      body: {
        merchant_id: merchantId,
        amount,
        currency: gw.currency_mode === 'IRR' ? 'IRR' : 'IRT',
        callback_url: input.callbackUrl,
        description: input.description || `پرداخت سفارش ${input.orderNumber}`,
        metadata: {
          mobile: input.buyerMobile || undefined,
          email: input.buyerEmail || undefined,
          order_id: input.orderNumber,
        },
      },
    });

    const data = res.json?.data;
    if (res.ok && data?.code === 100 && data?.authority) {
      return {
        ok: true,
        authority: String(data.authority),
        redirectUrl: `${startPayBase}/${encodeURIComponent(String(data.authority))}`,
        redirectMethod: 'GET',
        amountRial: gw.currency_mode === 'IRR' ? amount : tomanToRial(input.amountToman),
        raw: res.json,
      };
    }

    const msg = res.json?.errors?.message || res.json?.errors?.validations?.[0] || `خطا در ایجاد تراکنش زرین‌پال (کد ${res.status})`;
    return { ok: false, errorCode: String(res.json?.errors?.code || res.status), errorMessage: String(msg), raw: res.json || res.text };
  }

  async verifyCallback(gw: PaymentGatewayConfig, input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const authority = String(input.callbackPayload.Authority || input.callbackPayload.authority || input.expectedAuthority || '').trim();
    const status = String(input.callbackPayload.Status || input.callbackPayload.status || '').trim().toUpperCase();

    if (authority && input.expectedAuthority && authority !== input.expectedAuthority) {
      return { outcome: 'failed', errorCode: 'AUTHORITY_MISMATCH', errorMessage: 'شناسه Authority بازگشتی با سفارش تطابق ندارد.' };
    }
    if (status !== 'OK') {
      return { outcome: 'failed', errorCode: 'CANCELLED_BY_USER', errorMessage: 'تراکنش در صفحه زرین‌پال لغو یا ناموفق اعلام شد.' };
    }

    const merchantId = this.getMerchantId(gw);
    const { apiBase } = this.resolveUrls(gw);
    const amount = gw.currency_mode === 'IRR' ? tomanToRial(input.amountToman) : Math.round(input.amountToman);

    const res = await safeHttpJson(`${apiBase}/verify.json`, {
      method: 'POST',
      body: { merchant_id: merchantId, amount, authority: input.expectedAuthority },
    });

    if (res.networkError || res.status >= 500 || res.status === 202) {
      return {
        outcome: 'verifying',
        pendingRetry: true,
        errorCode: 'VERIFY_PENDING_RETRY',
        errorMessage: 'پاسخ قطعی از زرین‌پال دریافت نشد؛ تراکنش در حالت انتظار استعلام قرار گرفت.',
        raw: res.json || res.text,
      };
    }

    const data = res.json?.data;
    if (data && (data.code === 100 || data.code === 101)) {
      const feeToman =
        data.fee !== undefined
          ? gw.currency_mode === 'IRR'
            ? rialToToman(Number(data.fee))
            : Number(data.fee)
          : 0;
      return {
        outcome: 'verified',
        refId: String(data.ref_id || ''),
        maskedPan: String(data.card_pan || ''),
        hashedPan: String(data.card_hash || ''),
        paidAmountRial: tomanToRial(input.amountToman),
        feeToman,
        raw: res.json,
      };
    }

    const errMsg = res.json?.errors?.message || 'تراکنش توسط زرین‌پال تأیید نشد.';
    return {
      outcome: 'failed',
      errorCode: String(res.json?.errors?.code || res.status),
      errorMessage: String(errMsg),
      raw: res.json || res.text,
    };
  }

  async inquireTransaction(gw: PaymentGatewayConfig, authority: string): Promise<PaymentInquiryResult> {
    const merchantId = this.getMerchantId(gw);
    if (!merchantId) return { status: 'unknown', message: 'Merchant ID زرین‌پال تنظیم نشده است.' };
    const { apiBase } = this.resolveUrls(gw);
    const res = await safeHttpJson(`${apiBase}/inquiry.json`, {
      method: 'POST',
      body: { merchant_id: merchantId, authority },
    });
    const st = String(res.json?.data?.status || '').toUpperCase();
    if (st === 'VERIFIED') return { status: 'verified', message: 'تراکنش قبلاً تأیید و نهایی شده است.', raw: res.json };
    if (st === 'PAID') return { status: 'paid_unverified', message: 'پرداخت در بانک انجام شده اما هنوز Verify نهایی نشده است.', raw: res.json };
    if (st === 'IN_BANK') return { status: 'in_bank', message: 'کاربر در درگاه بانکی است.', raw: res.json };
    if (st === 'REVERSED') return { status: 'reversed', message: 'تراکنش برگشت داده شده است.', raw: res.json };
    if (st === 'FAILED') return { status: 'failed', message: 'تراکنش ناموفق بوده است.', raw: res.json };
    return { status: 'unknown', message: res.json?.errors?.message || 'وضعیت مشخص نیست.', raw: res.json || res.text };
  }

  async reverseTransaction(gw: PaymentGatewayConfig, authority: string): Promise<PaymentReverseResult> {
    const merchantId = this.getMerchantId(gw);
    if (!merchantId) return { ok: false, message: 'Merchant ID زرین‌پال تنظیم نشده است.' };
    const { apiBase } = this.resolveUrls(gw);
    const res = await safeHttpJson(`${apiBase}/reverse.json`, {
      method: 'POST',
      body: { merchant_id: merchantId, authority },
    });
    if (res.json?.data?.code === 100) {
      return { ok: true, message: 'تراکنش زرین‌پال با موفقیت برگشت (Reverse) داده شد.', raw: res.json };
    }
    return { ok: false, message: res.json?.errors?.message || 'برگشت تراکنش زرین‌پال انجام نشد.', raw: res.json || res.text };
  }
}

// =========================================================================
// 2. PayPing v3 Adapter (Strictly Toman IRT + 202/502 Pending + 409/110)
// =========================================================================
export class PayPingAdapter implements PaymentGatewayAdapter {
  readonly code = 'payping';
  readonly displayName = 'پی‌پینگ (PayPing)';
  readonly isVerifiedAdapter = true;
  readonly capabilities: PaymentGatewayCapabilities = {
    supportsVerify: true,
    supportsInquiry: false,
    supportsReverse: false,
    supportsFeeCalculation: false,
    supportsSandbox: false,
    supportsCurrencySwitch: false,
    redirectMethod: 'GET',
    notes: 'اتصال مطابق مستندات رسمی PayPing v3 (مبالغ به تومان؛ پشتیبانی از وضعیت موقت 202/502 و جلوگیری از تأیید تکراری 409/110).',
  };

  private resolveBase(gw: PaymentGatewayConfig): string {
    return normalizeBase(gw.endpoint_url, 'https://api.payping.ir/v3/pay');
  }

  private getToken(gw: PaymentGatewayConfig): string {
    return gw.api_key || gw.merchant_id || '';
  }

  hasRequiredCredentials(gw: PaymentGatewayConfig): boolean {
    return Boolean(this.getToken(gw));
  }

  async testConnection(gw: PaymentGatewayConfig): Promise<PaymentTestResult> {
    const token = this.getToken(gw);
    if (!token) {
      return { ok: false, status: 'missing_credentials', message: 'توکن دسترسی (Bearer Token) پی‌پینگ وارد نشده است.' };
    }
    const base = this.resolveBase(gw);
    const res = await safeHttpJson(`${base}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { paymentRefId: 0, paymentCode: 'tikama-health-probe', amount: 1000 },
    });
    if (res.networkError) {
      return { ok: false, status: 'network_error', message: `عدم دسترسی به سرور پی‌پینگ: ${res.text}` };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: 'auth_failed', message: 'توکن پی‌پینگ نامعتبر یا منقضی است (401/403).' };
    }
    return {
      ok: true,
      status: 'connected_verified',
      message: `اتصال به PayPing v3 برقرار و اعتبار توکن تأیید شد (کد پاسخ بررسی: ${res.status}).`,
    };
  }

  async initiatePayment(gw: PaymentGatewayConfig, input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const token = this.getToken(gw);
    if (!token) {
      return { ok: false, errorCode: 'MISSING_CREDENTIALS', errorMessage: 'توکن پی‌پینگ تنظیم نشده است.' };
    }
    const base = this.resolveBase(gw);
    const amountToman = Math.round(input.amountToman);
    const res = await safeHttpJson(base, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        amount: amountToman,
        returnUrl: input.callbackUrl,
        payerIdentity: input.buyerMobile || undefined,
        payerName: input.buyerName || undefined,
        description: input.description || `سفارش ${input.orderNumber}`,
        clientRefId: input.resNum,
      },
    });

    if (res.ok && res.json?.paymentCode) {
      const code = String(res.json.paymentCode);
      const redirectUrl = res.json.url ? String(res.json.url) : `${base}/gotoipg/${encodeURIComponent(code)}`;
      return {
        ok: true,
        authority: code,
        redirectUrl,
        redirectMethod: 'GET',
        amountRial: tomanToRial(amountToman),
        raw: res.json,
      };
    }

    const msg = res.json?.metaData?.message || res.json?.message || `خطا در ایجاد پرداخت پی‌پینگ (کد ${res.status})`;
    return { ok: false, errorCode: String(res.status), errorMessage: String(msg), raw: res.json || res.text };
  }

  async verifyCallback(gw: PaymentGatewayConfig, input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const p = input.callbackPayload;
    const paymentCode = String(p.paymentCode || p.code || input.expectedAuthority || '').trim();
    const clientRefId = String(p.clientRefId || p.clientrefid || '').trim();
    const rawRefId = p.paymentRefId ?? p.refid ?? p.refId;
    const paymentRefId = rawRefId !== undefined && rawRefId !== '' ? Number(rawRefId) : 0;
    const statusStr = String(p.status ?? '').trim();

    if (paymentCode && input.expectedAuthority && paymentCode !== input.expectedAuthority) {
      return { outcome: 'failed', errorCode: 'CODE_MISMATCH', errorMessage: 'کد پرداخت بازگشتی پی‌پینگ با سفارش تطابق ندارد.' };
    }
    if (clientRefId && clientRefId !== input.resNum) {
      return { outcome: 'failed', errorCode: 'CLIENT_REF_MISMATCH', errorMessage: 'شناسه پیگیری بازگشتی پی‌پینگ تطابق ندارد.' };
    }
    if (statusStr === '0' || !paymentRefId || Number.isNaN(paymentRefId)) {
      return { outcome: 'failed', errorCode: 'CANCELLED_BY_USER', errorMessage: 'پرداخت در پی‌پینگ ناموفق یا توسط کاربر لغو شد.' };
    }

    const token = this.getToken(gw);
    const base = this.resolveBase(gw);
    const expectedAmountToman = Math.round(input.amountToman);

    const res = await safeHttpJson(`${base}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        paymentRefId,
        paymentCode: input.expectedAuthority,
        amount: expectedAmountToman,
      },
    });

    // PayPing v3 requirement: 202 and 502 are temporary pending states, never fail or mark paid!
    if (res.networkError || res.status === 202 || res.status === 502 || res.status >= 500) {
      return {
        outcome: 'verifying',
        pendingRetry: true,
        refId: String(paymentRefId),
        errorCode: `PAYPING_PENDING_${res.status || 'NET'}`,
        errorMessage: 'تراکنش پی‌پینگ در وضعیت در انتظار استعلام نهایی است (کد موقت ۲۰۲/۵۰۲). لطفاً چند لحظه دیگر استعلام مجدد انجام دهید.',
        raw: res.json || res.text,
      };
    }

    if (res.status === 409 && Number(res.json?.metaData?.code) === 110) {
      return {
        outcome: 'verified',
        refId: String(paymentRefId),
        paidAmountRial: tomanToRial(expectedAmountToman),
        raw: res.json,
      };
    }

    if (res.status === 200 && res.json) {
      const paidAmount = res.json.amount !== undefined ? Number(res.json.amount) : expectedAmountToman;
      if (paidAmount !== expectedAmountToman) {
        return {
          outcome: 'failed',
          errorCode: 'AMOUNT_MISMATCH',
          errorMessage: `مغایرت مبلغ در تایید پی‌پینگ: انتظار ${expectedAmountToman} تومان، دریافتی ${paidAmount} تومان.`,
          raw: res.json,
        };
      }
      if (res.json.clientRefId && String(res.json.clientRefId) !== input.resNum) {
        return {
          outcome: 'failed',
          errorCode: 'REF_MISMATCH',
          errorMessage: 'مغایرت clientRefId در پاسخ تأیید پی‌پینگ.',
          raw: res.json,
        };
      }
      const wage = Number(res.json.businessWage || 0) + Number(res.json.paypingVat || 0);
      return {
        outcome: 'verified',
        refId: String(res.json.paymentRefId || paymentRefId),
        maskedPan: String(res.json.cardNumber || p.cardNumber || ''),
        hashedPan: String(res.json.cardHashPan || ''),
        paidAmountRial: tomanToRial(paidAmount),
        feeToman: wage,
        raw: res.json,
      };
    }

    const msg = res.json?.metaData?.message || res.json?.message || `عدم تایید تراکنش پی‌پینگ (کد ${res.status})`;
    return { outcome: 'failed', errorCode: String(res.status), errorMessage: String(msg), raw: res.json || res.text };
  }

  async inquireTransaction(): Promise<PaymentInquiryResult> {
    return { status: 'unknown', message: 'سرویس استعلام جداگانه در پی‌پینگ v3 ارائه نشده است؛ استعلام مجدد از طریق verify انجام می‌شود.' };
  }

  async reverseTransaction(): Promise<PaymentReverseResult> {
    return { ok: false, message: 'برگشت خودکار تراکنش (Reverse) در پی‌پینگ v3 پشتیبانی نمی‌شود.' };
  }
}

// =========================================================================
// 3. SEP / Saman Kish Adapter (OnlinePG Token + POST Form + Verify + Reverse)
// =========================================================================
export class SepAdapter implements PaymentGatewayAdapter {
  readonly code = 'sep';
  readonly displayName = 'سامان / سپ (SEP)';
  readonly isVerifiedAdapter = true;
  readonly capabilities: PaymentGatewayCapabilities = {
    supportsVerify: true,
    supportsInquiry: false,
    supportsReverse: true,
    supportsFeeCalculation: false,
    supportsSandbox: false,
    supportsCurrencySwitch: false,
    redirectMethod: 'POST',
    notes: 'اتصال استاندارد شاپرکی SEP شامل دریافت Token، ارسال فرم POST به OnlinePG، تایید VerifyTransaction و برگشت ReverseTransaction (مبلغ به ریال).',
  };

  private getTerminalId(gw: PaymentGatewayConfig): string {
    return gw.terminal_id || gw.merchant_id || '';
  }

  private resolveUrls(gw: PaymentGatewayConfig) {
    const custom = String(gw.endpoint_url || '').trim().replace(/\/+$/, '');
    const isCustomMock =
      custom &&
      !custom.includes('shaparak.ir') &&
      process.env.TIKAMA_ALLOW_LOCAL_MOCK_GATEWAYS === '1';

    if (isCustomMock) {
      const root = custom.replace(/\/onlinepg\/onlinepg$/i, '');
      return {
        tokenUrl: `${root}/onlinepg/onlinepg`,
        payFormUrl: `${root}/OnlinePG/OnlinePG`,
        verifyUrl: `${root}/verifyTxnRandomSessionkey/ipg/VerifyTransaction`,
        reverseUrl: `${root}/verifyTxnRandomSessionkey/ipg/ReverseTransaction`,
      };
    }
    return {
      tokenUrl: custom || 'https://sep.shaparak.ir/onlinepg/onlinepg',
      payFormUrl: 'https://sep.shaparak.ir/OnlinePG/OnlinePG',
      verifyUrl: 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction',
      reverseUrl: 'https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/ReverseTransaction',
    };
  }

  hasRequiredCredentials(gw: PaymentGatewayConfig): boolean {
    return Boolean(this.getTerminalId(gw));
  }

  async testConnection(gw: PaymentGatewayConfig): Promise<PaymentTestResult> {
    const terminalId = this.getTerminalId(gw);
    if (!terminalId) {
      return { ok: false, status: 'missing_credentials', message: 'شماره ترمینال (Terminal ID) درگاه سپ/سامان وارد نشده است.' };
    }
    const { tokenUrl } = this.resolveUrls(gw);
    const res = await safeHttpJson(tokenUrl, {
      method: 'POST',
      body: {
        action: 'token',
        TerminalId: terminalId,
        Amount: 10000,
        ResNum: `PROBE-${Date.now()}`,
        RedirectUrl: gw.callback_url || 'https://tikama.ir/api/payments/callback/sep',
      },
    });
    if (res.networkError) {
      return { ok: false, status: 'network_error', message: `عدم دسترسی به سرور SEP: ${res.text}` };
    }
    if (res.json && Number(res.json.status) === 1 && res.json.token) {
      return {
        ok: true,
        status: 'connected_verified',
        message: 'اتصال به درگاه سامان / سپ (SEP) برقرار و دریافت Token با موفقیت انجام شد.',
      };
    }
    const errMsg = res.json?.errorDesc || `کد خطای SEP: ${res.json?.errorCode || res.status}`;
    return { ok: false, status: 'auth_failed', message: `پاسخ SEP برای ترمینال ${terminalId}: ${errMsg}` };
  }

  async initiatePayment(gw: PaymentGatewayConfig, input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const terminalId = this.getTerminalId(gw);
    if (!terminalId) {
      return { ok: false, errorCode: 'MISSING_CREDENTIALS', errorMessage: 'شماره ترمینال سپ (TerminalId) تنظیم نشده است.' };
    }
    const { tokenUrl, payFormUrl } = this.resolveUrls(gw);
    const amountRial = tomanToRial(input.amountToman);
    const res = await safeHttpJson(tokenUrl, {
      method: 'POST',
      body: {
        action: 'token',
        TerminalId: terminalId,
        Amount: amountRial,
        ResNum: input.resNum,
        RedirectUrl: input.callbackUrl,
        CellNumber: input.buyerMobile || undefined,
      },
    });

    if (res.ok && Number(res.json?.status) === 1 && res.json?.token) {
      const token = String(res.json.token);
      return {
        ok: true,
        authority: token,
        redirectUrl: payFormUrl,
        redirectMethod: 'POST',
        formFields: { Token: token },
        amountRial,
        raw: res.json,
      };
    }

    const msg = res.json?.errorDesc || `خطا در دریافت توکن درگاه سپ (${res.json?.errorCode || res.status})`;
    return { ok: false, errorCode: String(res.json?.errorCode || res.status), errorMessage: String(msg), raw: res.json || res.text };
  }

  async verifyCallback(gw: PaymentGatewayConfig, input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const p = input.callbackPayload;
    const state = String(p.State || '').trim().toUpperCase();
    const statusCode = p.Status !== undefined ? String(p.Status).trim() : '';
    const refNum = String(p.RefNum || '').trim();
    const resNum = String(p.ResNum || '').trim();
    const traceNo = String(p.TraceNo || '').trim();
    const rrn = String(p.RRN || '').trim();
    const securePan = String(p.SecurePan || '').trim();
    const hashedPan = String(p.HashedCardNumber || '').trim();

    if (resNum && resNum !== input.resNum) {
      return { outcome: 'failed', errorCode: 'RESNUM_MISMATCH', errorMessage: 'شماره خرید (ResNum) بازگشتی از سپ با سفارش تطابق ندارد.' };
    }
    if (state !== 'OK' || (statusCode && statusCode !== '2') || !refNum) {
      return {
        outcome: 'failed',
        errorCode: state || 'CANCELLED',
        errorMessage: `پرداخت در درگاه سپ تکمیل نشد (${p.State || 'انصراف کاربر'}).`,
        raw: p,
      };
    }

    const terminalId = this.getTerminalId(gw);
    const { verifyUrl, reverseUrl } = this.resolveUrls(gw);
    const expectedAmountRial = tomanToRial(input.amountToman);

    const res = await safeHttpJson(verifyUrl, {
      method: 'POST',
      body: {
        RefNum: refNum,
        TerminalNumber: Number(terminalId),
      },
    });

    if (res.networkError || res.status >= 500) {
      return {
        outcome: 'verifying',
        pendingRetry: true,
        refId: refNum,
        errorCode: 'VERIFY_PENDING_RETRY',
        errorMessage: 'عدم دریافت پاسخ تایید از سپ؛ تراکنش جهت استعلام مجدد علامت‌گذاری شد.',
        raw: res.json || res.text,
      };
    }

    const detail = res.json?.TransactionDetail || {};
    if (res.json?.Success === true && Number(res.json?.ResultCode) === 0) {
      const paidRial = Number(detail.OrginalAmount ?? detail.AffectiveAmount ?? expectedAmountRial);
      if (paidRial !== expectedAmountRial) {
        // Attempt immediate reverse on amount mismatch
        await safeHttpJson(reverseUrl, {
          method: 'POST',
          body: { RefNum: refNum, TerminalNumber: Number(terminalId) },
        }).catch(() => {});
        return {
          outcome: 'failed',
          refId: refNum,
          errorCode: 'AMOUNT_MISMATCH',
          errorMessage: `مغایرت مبلغ در سپ (انتظار ${expectedAmountRial} ریال، پرداختی ${paidRial} ریال) — درخواست برگشت ارسال شد.`,
          raw: res.json,
        };
      }
      return {
        outcome: 'verified',
        refId: String(detail.RefNum || refNum),
        rrn: String(detail.RRN || rrn),
        traceNo: String(detail.StraceNo || traceNo),
        maskedPan: String(detail.MaskedPan || securePan),
        hashedPan: String(detail.HashedPan || hashedPan),
        paidAmountRial: paidRial,
        raw: res.json,
      };
    }

    return {
      outcome: 'failed',
      refId: refNum,
      errorCode: String(res.json?.ResultCode ?? res.status),
      errorMessage: String(res.json?.ResultDescription || 'تراکنش توسط مرکز سپ تایید نشد.'),
      raw: res.json || res.text,
    };
  }

  async inquireTransaction(): Promise<PaymentInquiryResult> {
    return { status: 'unknown', message: 'در درگاه سپ برای پیگیری از شناسه RefNum و استعلام VerifyTransaction استفاده می‌شود.' };
  }

  async reverseTransaction(gw: PaymentGatewayConfig, _authority: string, refNum?: string): Promise<PaymentReverseResult> {
    const terminalId = this.getTerminalId(gw);
    if (!terminalId || !refNum) {
      return { ok: false, message: 'Terminal ID و RefNum برای برگشت تراکنش سپ الزامی هستند.' };
    }
    const { reverseUrl } = this.resolveUrls(gw);
    const res = await safeHttpJson(reverseUrl, {
      method: 'POST',
      body: { RefNum: refNum, TerminalNumber: Number(terminalId) },
    });
    if (res.json?.Success === true && Number(res.json?.ResultCode) === 0) {
      return { ok: true, message: 'تراکنش سپ با موفقیت برگشت (Reverse) داده شد.', raw: res.json };
    }
    return {
      ok: false,
      message: String(res.json?.ResultDescription || 'خطا در برگشت تراکنش سپ'),
      raw: res.json || res.text,
    };
  }
}

// =========================================================================
// 4. PayStar Adapter (paystar.ir — HMAC-SHA512 Create/Payment/Verify/Inquiry)
// =========================================================================
export class PayStarAdapter implements PaymentGatewayAdapter {
  readonly code = 'paystar';
  readonly displayName = 'پی‌استار (PayStar)';
  readonly isVerifiedAdapter = true;
  readonly capabilities: PaymentGatewayCapabilities = {
    supportsVerify: true,
    supportsInquiry: true,
    supportsReverse: false,
    supportsFeeCalculation: false,
    supportsSandbox: false,
    supportsCurrencySwitch: false,
    redirectMethod: 'GET',
    verifyWindowMinutes: 10,
    notes: 'پی‌استار (paystar.ir) با هدر Authorization: Bearer <gateway_id>، امضای HMAC-SHA512 در create و verify، مبالغ به ریال و پنجره تایید ۱۰ دقیقه‌ای.',
  };

  private resolveBase(gw: PaymentGatewayConfig): string {
    return normalizeBase(gw.endpoint_url, 'https://core.paystar.ir/api/pardakht');
  }

  private getCredentials(gw: PaymentGatewayConfig): { gatewayId: string; signKey: string } {
    return {
      gatewayId: (gw.merchant_id || gw.api_key || '').trim(),
      signKey: (gw.sign_key || gw.password || '').trim(),
    };
  }

  hasRequiredCredentials(gw: PaymentGatewayConfig): boolean {
    const { gatewayId, signKey } = this.getCredentials(gw);
    return Boolean(gatewayId && signKey);
  }

  async testConnection(gw: PaymentGatewayConfig): Promise<PaymentTestResult> {
    const { gatewayId, signKey } = this.getCredentials(gw);
    if (!gatewayId || !signKey) {
      return {
        ok: false,
        status: 'missing_credentials',
        message: 'شناسه درگاه (Gateway ID) و کلید امضا (Sign Key) پی‌استار هر دو الزامی هستند.',
      };
    }
    const base = this.resolveBase(gw);
    const probeSign = hmacSha512Hex(signKey, `10000#tikama-probe`);
    const res = await safeHttpJson(`${base}/inquiry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gatewayId}` },
      body: { ref_num: 'tikama-probe', amount: 10000, sign: probeSign },
    });
    if (res.networkError) {
      return { ok: false, status: 'network_error', message: `عدم ارتباط با پی‌استار: ${res.text}` };
    }
    if (res.status === 401 || res.status === 403 || Number(res.json?.status) === -1) {
      return {
        ok: false,
        status: 'auth_failed',
        message: res.json?.message || 'شناسه درگاه یا کلید امضای پی‌استار معتبر نیست.',
      };
    }
    return {
      ok: true,
      status: 'connected_verified',
      message: `اتصال به پی‌استار (PayStar) برقرار و امضای HMAC-SHA512 بررسی شد (${res.json?.message || res.status}).`,
    };
  }

  async initiatePayment(gw: PaymentGatewayConfig, input: PaymentInitiateInput): Promise<PaymentInitiateResult> {
    const { gatewayId, signKey } = this.getCredentials(gw);
    if (!gatewayId || !signKey) {
      return { ok: false, errorCode: 'MISSING_CREDENTIALS', errorMessage: 'Gateway ID و Sign Key پی‌استار تنظیم نشده‌اند.' };
    }
    const base = this.resolveBase(gw);
    const amountRial = tomanToRial(input.amountToman);
    const orderIdStr = input.resNum;
    const signPayload = `${amountRial}#${orderIdStr}#${input.callbackUrl}`;
    const sign = hmacSha512Hex(signKey, signPayload);

    const res = await safeHttpJson(`${base}/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gatewayId}` },
      body: {
        amount: amountRial,
        order_id: orderIdStr,
        callback: input.callbackUrl,
        sign,
        name: input.buyerName || undefined,
        phone: input.buyerMobile || undefined,
        mail: input.buyerEmail || undefined,
        description: input.description || `سفارش ${input.orderNumber}`,
        callback_method: 1,
      },
    });

    if (res.ok && Number(res.json?.status) === 1 && res.json?.data?.token && res.json?.data?.ref_num) {
      const token = String(res.json.data.token);
      const refNum = String(res.json.data.ref_num);
      return {
        ok: true,
        authority: token,
        bankRefNum: refNum,
        redirectUrl: `${base}/payment?token=${encodeURIComponent(token)}`,
        redirectMethod: 'GET',
        amountRial,
        raw: res.json,
      };
    }

    const msg = res.json?.message || `خطا در ایجاد تراکنش پی‌استار (کد ${res.json?.status ?? res.status})`;
    return { ok: false, errorCode: String(res.json?.status ?? res.status), errorMessage: String(msg), raw: res.json || res.text };
  }

  async verifyCallback(gw: PaymentGatewayConfig, input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const p = input.callbackPayload;
    const cbStatus = String(p.status ?? '').trim();
    const orderIdStr = String(p.order_id || '').trim();
    const refNum = String(p.ref_num || '').trim();
    const trackingCode = String(p.tracking_code || '').trim();
    const cardNumber = String(p.card_number || '').trim();

    if (orderIdStr && orderIdStr !== input.resNum) {
      return { outcome: 'failed', errorCode: 'ORDER_ID_MISMATCH', errorMessage: 'شناسه سفارش بازگشتی پی‌استار تطابق ندارد.' };
    }
    if (input.expectedBankRefNum && refNum && refNum !== input.expectedBankRefNum) {
      return { outcome: 'failed', errorCode: 'REFNUM_MISMATCH', errorMessage: 'شناسه ref_num بازگشتی پی‌استار با تراکنش ثبت‌شده تطابق ندارد.' };
    }
    if (cbStatus !== '1' || !refNum) {
      return {
        outcome: 'failed',
        refId: refNum,
        errorCode: cbStatus || 'CANCELLED',
        errorMessage: 'پرداخت در درگاه پی‌استار لغو یا ناموفق اعلام شد.',
        raw: p,
      };
    }

    const { gatewayId, signKey } = this.getCredentials(gw);
    const base = this.resolveBase(gw);
    const amountRial = tomanToRial(input.amountToman);
    const verifySignPayload = `${amountRial}#${refNum}#${cardNumber}#${trackingCode}`;
    const verifySign = hmacSha512Hex(signKey, verifySignPayload);

    const res = await safeHttpJson(`${base}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gatewayId}` },
      body: {
        ref_num: refNum,
        amount: amountRial,
        sign: verifySign,
      },
    });

    if (res.networkError || res.status >= 500) {
      return {
        outcome: 'verifying',
        pendingRetry: true,
        refId: trackingCode || refNum,
        rrn: refNum,
        errorCode: 'PAYSTAR_VERIFY_UNCERTAIN',
        errorMessage: 'پاسخ تایید از پی‌استار دریافت نشد؛ لطفاً از طریق استعلام (Inquiry) وضعیت تراکنش را بررسی کنید.',
        raw: res.json || res.text,
      };
    }

    if (res.ok && Number(res.json?.status) === 1) {
      const verifiedPrice = res.json?.data?.price !== undefined ? Number(res.json.data.price) : amountRial;
      if (verifiedPrice !== amountRial) {
        return {
          outcome: 'failed',
          refId: refNum,
          errorCode: 'AMOUNT_MISMATCH',
          errorMessage: `مغایرت مبلغ تایید پی‌استار: انتظار ${amountRial} ریال، دریافتی ${verifiedPrice} ریال.`,
          raw: res.json,
        };
      }
      if (res.json?.data?.ref_num && String(res.json.data.ref_num) !== refNum) {
        return {
          outcome: 'failed',
          errorCode: 'VERIFY_REFNUM_MISMATCH',
          errorMessage: 'عدم تطابق ref_num در پاسخ تایید پی‌استار.',
          raw: res.json,
        };
      }
      return {
        outcome: 'verified',
        refId: trackingCode || refNum,
        rrn: refNum,
        traceNo: trackingCode,
        maskedPan: String(res.json?.data?.card_number || cardNumber),
        paidAmountRial: verifiedPrice,
        raw: res.json,
      };
    }

    return {
      outcome: 'failed',
      refId: refNum,
      errorCode: String(res.json?.status ?? res.status),
      errorMessage: String(res.json?.message || 'تراکنش توسط پی‌استار تأیید نشد.'),
      raw: res.json || res.text,
    };
  }

  async inquireTransaction(gw: PaymentGatewayConfig, _authority: string, refNum?: string, amountToman = 0): Promise<PaymentInquiryResult> {
    const { gatewayId, signKey } = this.getCredentials(gw);
    if (!gatewayId || !signKey || !refNum) {
      return { status: 'unknown', message: 'اطلاعات لازم برای استعلام پی‌استار (Gateway ID, Sign Key, ref_num) کامل نیست.' };
    }
    const base = this.resolveBase(gw);
    const amountRial = tomanToRial(amountToman);
    const sign = hmacSha512Hex(signKey, `${amountRial}#${refNum}`);
    const res = await safeHttpJson(`${base}/inquiry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gatewayId}` },
      body: { ref_num: refNum, amount: amountRial, sign },
    });
    if (res.ok && Number(res.json?.status) === 1) {
      return {
        status: 'verified',
        refId: String(res.json?.data?.tracking_code || refNum),
        message: 'تراکنش پی‌استار در استعلام موفق تأیید شد.',
        raw: res.json,
      };
    }
    return {
      status: Number(res.json?.status) === -98 ? 'failed' : 'unknown',
      message: String(res.json?.message || 'تراکنش در پی‌استار تایید نشد.'),
      raw: res.json || res.text,
    };
  }

  async reverseTransaction(): Promise<PaymentReverseResult> {
    return { ok: false, message: 'برگشت خودکار در API استاندارد پی‌استار وجود ندارد.' };
  }
}

// =========================================================================
// 5. Pending-Docs Guarded Adapter (StarPay / BehPardakht / IDPay)
// =========================================================================
export class PendingDocsPaymentAdapter implements PaymentGatewayAdapter {
  readonly code: string;
  readonly displayName: string;
  readonly isVerifiedAdapter = false;
  readonly capabilities: PaymentGatewayCapabilities = {
    supportsVerify: false,
    supportsInquiry: false,
    supportsReverse: false,
    supportsFeeCalculation: false,
    supportsSandbox: false,
    supportsCurrencySwitch: false,
    redirectMethod: 'GET',
    notes: 'در انتظار مستندات فنی تاییدشده یا اطلاعات اتصال رسمی — بدون حدس Endpoint یا امضای نامعتبر.',
  };

  constructor(code: string, displayName: string) {
    this.code = code;
    this.displayName = displayName;
  }

  hasRequiredCredentials(): boolean {
    return false;
  }

  async testConnection(): Promise<PaymentTestResult> {
    return {
      ok: false,
      status: 'awaiting_docs',
      message: `آداپتور «${this.displayName}» در انتظار مستندات فنی رسمی یا اطلاعات اتصال تاییدشده است.`,
    };
  }

  async initiatePayment(): Promise<PaymentInitiateResult> {
    return {
      ok: false,
      errorCode: 'AWAITING_DOCS',
      errorMessage: `درگاه «${this.displayName}» در حال حاضر در انتظار مستندات رسمی است و امکان شروع پرداخت واقعی با آن وجود ندارد.`,
    };
  }

  async verifyCallback(): Promise<PaymentVerifyResult> {
    return {
      outcome: 'failed',
      errorCode: 'AWAITING_DOCS',
      errorMessage: `آداپتور «${this.displayName}» در انتظار مستندات رسمی است.`,
    };
  }

  async inquireTransaction(): Promise<PaymentInquiryResult> {
    return { status: 'unknown', message: 'در انتظار مستندات فنی رسمی.' };
  }

  async reverseTransaction(): Promise<PaymentReverseResult> {
    return { ok: false, message: 'در انتظار مستندات فنی رسمی.' };
  }
}

export function getPaymentAdapter(providerCode: string): PaymentGatewayAdapter {
  const code = String(providerCode || '').toLowerCase().trim();
  switch (code) {
    case 'zarinpal':
      return new ZarinPalAdapter();
    case 'payping':
      return new PayPingAdapter();
    case 'sep':
    case 'saman':
      return new SepAdapter();
    case 'paystar':
      return new PayStarAdapter();
    case 'starpay':
      return new PendingDocsPaymentAdapter('starpay', 'استارپی (StarPay)');
    case 'behpardakht':
      return new PendingDocsPaymentAdapter('behpardakht', 'به‌پرداخت ملت');
    case 'idpay':
      return new PendingDocsPaymentAdapter('idpay', 'آیدی‌پی (IDPay)');
    case 'wp_payment_bridge':
      return new PendingDocsPaymentAdapter('wp_payment_bridge', 'پل پرداخت وردپرس (نیازمند تنظیم Bridge)');
    default:
      return new PendingDocsPaymentAdapter(code, code || 'درگاه ناشناخته');
  }
}

export function listRegisteredPaymentAdapters(): Array<{
  code: string;
  displayName: string;
  isVerifiedAdapter: boolean;
  capabilities: PaymentGatewayCapabilities;
}> {
  return ['zarinpal', 'payping', 'sep', 'paystar', 'starpay', 'behpardakht', 'idpay'].map((c) => {
    const ad = getPaymentAdapter(c);
    return {
      code: c,
      displayName: ad.displayName,
      isVerifiedAdapter: ad.isVerifiedAdapter,
      capabilities: ad.capabilities,
    };
  });
}
