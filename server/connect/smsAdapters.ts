import crypto from 'crypto';
import {
  type SmsCreditResult,
  type SmsDeliveryResult,
  type SmsGatewayConfig,
  type SmsNumbersResult,
  type SmsProviderAdapter,
  type SmsProviderCapabilities,
  type SmsSendInput,
  type SmsSendResult,
  type SmsTestResult,
  safeHttpJson,
} from './types.ts';

function cleanBase(url: string, fallback: string): string {
  return String(url || '').trim().replace(/\/+$/, '') || fallback;
}

// =========================================================================
// 1. Pino SMS Adapter (sms.pinosite.com/v1/api — Bearer + Pattern + Webservice)
// =========================================================================
export class PinoSmsAdapter implements SmsProviderAdapter {
  readonly code = 'pino';
  readonly displayName = 'پینو اس‌ام‌اس (Pino SMS)';
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: true,
    supportsWebservice: true,
    supportsCredit: true,
    supportsNumbers: true,
    supportsDeliveryStatus: true,
    supportsCancel: true,
    supportsPriceCalc: true,
    supportsPatternCreate: true,
    notes: 'پشتیبانی کامل از Pino SMS Edge v1: اعتبار (/me و /payment/credit/mine)، خطوط (/number/numbers)، ارسال پترن و وب‌سرویس با client_ref، استعلام دلیوری و مدیریت محدودیت 429.',
  };

  private base(gw: SmsGatewayConfig): string {
    return cleanBase(gw.endpoint_url, 'https://sms.pinosite.com/v1/api');
  }

  hasRequiredCredentials(gw: SmsGatewayConfig): boolean {
    return Boolean(gw.api_key);
  }

  async testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult> {
    if (!gw.api_key) return { ok: false, status: 'missing_credentials', message: 'کلید API (Bearer Token) پینو اس‌ام‌اس وارد نشده است.' };
    const b = this.base(gw);
    const headers = { Authorization: `Bearer ${gw.api_key}` };
    const [meRes, creditRes, numRes] = await Promise.all([
      safeHttpJson(`${b}/me`, { method: 'GET', headers }),
      this.getCredit(gw),
      this.getNumbers(gw),
    ]);
    if (meRes.networkError) {
      return { ok: false, status: 'network_error', message: `خطا در اتصال به پینو اس‌ام‌اس: ${meRes.text}` };
    }
    if (meRes.ok || creditRes.ok) {
      return {
        ok: true,
        status: 'connected_verified',
        message: 'اتصال به پینو اس‌ام‌اس برقرار شد.',
        credit: creditRes.credit,
        currency: creditRes.currency,
        numbers: numRes.numbers,
      };
    }
    return {
      ok: false,
      status: 'auth_failed',
      message: meRes.json?.message || `عدم احراز هویت در پینو اس‌ام‌اس (کد ${meRes.status})`,
    };
  }

  async getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult> {
    if (!gw.api_key) return { ok: false, message: 'کلید API تنظیم نشده است.' };
    const res = await safeHttpJson(`${this.base(gw)}/payment/credit/mine`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${gw.api_key}` },
    });
    if (res.ok && res.json) {
      const d = res.json.data || res.json;
      const creditVal = Number(d.credit ?? d.balance ?? d.remain_credit ?? 0);
      return {
        ok: true,
        credit: creditVal,
        currency: 'IRR',
        chargeUrl: String(d.charge_url || 'https://sms.pinosite.com/'),
        message: 'موجودی با موفقیت دریافت شد.',
        raw: res.json,
      };
    }
    return { ok: false, message: res.json?.message || `خطا در دریافت اعتبار (${res.status})`, raw: res.json || res.text };
  }

  async getNumbers(gw: SmsGatewayConfig): Promise<SmsNumbersResult> {
    if (!gw.api_key) return { ok: false, numbers: [], message: 'کلید API تنظیم نشده است.' };
    const res = await safeHttpJson(`${this.base(gw)}/number/numbers`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${gw.api_key}` },
    });
    const list = Array.isArray(res.json?.data) ? res.json.data : Array.isArray(res.json?.numbers) ? res.json.numbers : [];
    const numbers = list.map((n: any) => String(typeof n === 'string' ? n : n.number || n.phone || '')).filter(Boolean);
    return { ok: res.ok, numbers, message: res.ok ? 'خطوط دریافت شد.' : res.json?.message || 'خطا در دریافت خطوط', raw: res.json };
  }

  async sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult> {
    if (!gw.api_key) return { ok: false, status: 'failed', providerResponse: 'API Key تنظیم نشده است.' };
    const usePattern = input.sendingType === 'pattern' && Boolean(input.patternCode);
    const clientRef = input.clientRef || `tkm-${crypto.randomUUID().slice(0, 12)}`;
    const sender = input.senderNumber || gw.sender_number || undefined;

    const body: Record<string, any> = usePattern
      ? {
          sending_type: 'pattern',
          from_number: sender,
          sender,
          code: input.patternCode,
          pattern_code: input.patternCode,
          recipients: [input.recipientMobile],
          params: input.patternParams || {},
          client_ref: clientRef,
        }
      : {
          sending_type: 'webservice',
          from_number: sender,
          sender,
          recipients: [input.recipientMobile],
          message: input.message,
          client_ref: clientRef,
        };

    const res = await safeHttpJson(`${this.base(gw)}/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gw.api_key}` },
      body,
    });

    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after') || res.json?.retry_after || 60);
      return {
        ok: false,
        status: 'failed',
        retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60,
        providerResponse: `محدودیت نرخ ارسال (429) — ${retryAfter} ثانیه بعد مجدداً تلاش کنید.`,
        raw: res.json || res.text,
      };
    }

    const msgText = String(res.json?.message || res.text || '');
    const insufficient = res.status === 402 || /credit|balance|اعتبار|موجودی/i.test(msgText);
    const chargeUrl = String(res.json?.data?.charge_url || res.json?.charge_url || (insufficient ? 'https://sms.pinosite.com/' : ''));

    if (res.ok) {
      const d = res.json?.data || res.json || {};
      const msgId = String(d.message_id || d.id || (Array.isArray(d.message_outbox_ids) ? d.message_outbox_ids[0] : '') || '');
      const bulkId = String(d.bulk_id || '');
      const st = String(d.status || 'queued');
      return {
        ok: true,
        status: 'sent',
        providerMessageId: msgId,
        bulkId,
        deliveryStatus: st,
        providerResponse: `Pino SMS: ${st}${msgId ? ` (#${msgId})` : ''}`,
        raw: res.json,
      };
    }

    return {
      ok: false,
      status: 'failed',
      chargeUrl: chargeUrl || undefined,
      providerResponse: msgText || `خطای پینو اس‌ام‌اس (${res.status})`,
      raw: res.json || res.text,
    };
  }

  async getDeliveryStatus(gw: SmsGatewayConfig, messageId: string, bulkId?: string): Promise<SmsDeliveryResult> {
    if (!gw.api_key) return { ok: false, deliveryStatus: 'unknown', message: 'API Key تنظیم نشده است.' };
    const url = bulkId
      ? `${this.base(gw)}/report/recipients?bulk_id=${encodeURIComponent(bulkId)}`
      : `${this.base(gw)}/send/${encodeURIComponent(messageId)}`;
    const res = await safeHttpJson(url, { method: 'GET', headers: { Authorization: `Bearer ${gw.api_key}` } });
    const d = res.json?.data || res.json || {};
    const status = String(d.status || (Array.isArray(d) && d[0]?.status) || 'unknown');
    return {
      ok: res.ok,
      deliveryStatus: status,
      message: res.ok ? `وضعیت تحویل در پینو: ${status}` : res.json?.message || 'خطا در استعلام دلیوری',
      raw: res.json,
    };
  }
}

// =========================================================================
// 2. Kavenegar Adapter (verify/lookup + sms/send + account/info + sms/status)
// =========================================================================
export class KavenegarAdapter implements SmsProviderAdapter {
  readonly code = 'kavenegar';
  readonly displayName = 'کاوه‌نگار (Kavenegar)';
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: true,
    supportsWebservice: true,
    supportsCredit: true,
    supportsNumbers: false,
    supportsDeliveryStatus: true,
    supportsCancel: false,
    supportsPriceCalc: false,
    supportsPatternCreate: false,
    notes: 'پشتیبانی کامل از verify/lookup.json (الگو/OTP)، sms/send.json، account/info.json (اعتبار) و sms/status.json (تحویل).',
  };

  private baseUrl(gw: SmsGatewayConfig): string {
    const raw = cleanBase(gw.endpoint_url, 'https://api.kavenegar.com/v1');
    return `${raw}/${encodeURIComponent(gw.api_key)}`;
  }

  hasRequiredCredentials(gw: SmsGatewayConfig): boolean {
    return Boolean(gw.api_key);
  }

  async testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult> {
    if (!gw.api_key) return { ok: false, status: 'missing_credentials', message: 'API Key کاوه‌نگار وارد نشده است.' };
    const credit = await this.getCredit(gw);
    return {
      ok: credit.ok,
      status: credit.ok ? 'connected_verified' : 'auth_failed',
      message: credit.message,
      credit: credit.credit,
      currency: credit.currency,
    };
  }

  async getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult> {
    if (!gw.api_key) return { ok: false, message: 'API Key کاوه‌نگار وارد نشده است.' };
    const res = await safeHttpJson(`${this.baseUrl(gw)}/account/info.json`, { method: 'GET' });
    if (res.ok && res.json?.return?.status === 200) {
      const credit = Number(res.json?.entries?.remaincredit ?? 0);
      return {
        ok: true,
        credit,
        currency: 'IRR',
        message: `اتصال کاوه‌نگار تأیید شد. اعتبار باقی‌مانده: ${credit.toLocaleString('en-US')} ریال`,
        raw: res.json,
      };
    }
    return {
      ok: false,
      message: res.json?.return?.message || `خطا در بررسی حساب کاوه‌نگار (${res.status})`,
      raw: res.json || res.text,
    };
  }

  async getNumbers(): Promise<SmsNumbersResult> {
    return { ok: false, numbers: [], message: 'لیست خطوط از طریق API عمومی کاوه‌نگار دریافت نمی‌شود؛ شماره خط را دستی وارد کنید.' };
  }

  async sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult> {
    if (!gw.api_key) return { ok: false, status: 'failed', providerResponse: 'API Key کاوه‌نگار وارد نشده است.' };
    const base = this.baseUrl(gw);

    if (input.sendingType === 'pattern' && input.patternCode) {
      const vals = input.patternParamList && input.patternParamList.length > 0
        ? input.patternParamList
        : Object.values(input.patternParams || {}).map(String);
      const formBody: Record<string, string> = {
        receptor: input.recipientMobile,
        template: input.patternCode,
        token: vals[0] || '',
      };
      if (vals[1]) formBody.token2 = vals[1];
      if (vals[2]) formBody.token3 = vals[2];

      const res = await safeHttpJson(`${base}/verify/lookup.json`, { method: 'POST', formBody });
      if (res.ok && res.json?.return?.status === 200) {
        const entry = Array.isArray(res.json.entries) ? res.json.entries[0] : res.json.entries;
        return {
          ok: true,
          status: 'sent',
          providerMessageId: String(entry?.messageid || ''),
          deliveryStatus: String(entry?.statustext || 'sent'),
          providerResponse: `Kavenegar Lookup OK (#${entry?.messageid || ''})`,
          raw: res.json,
        };
      }
      return {
        ok: false,
        status: 'failed',
        providerResponse: res.json?.return?.message || `خطای کاوه‌نگار (${res.status})`,
        raw: res.json || res.text,
      };
    }

    const formBody: Record<string, string> = {
      receptor: input.recipientMobile,
      message: input.message,
    };
    const sender = input.senderNumber || gw.sender_number;
    if (sender) formBody.sender = sender;

    const res = await safeHttpJson(`${base}/sms/send.json`, { method: 'POST', formBody });
    if (res.ok && res.json?.return?.status === 200) {
      const entry = Array.isArray(res.json.entries) ? res.json.entries[0] : res.json.entries;
      return {
        ok: true,
        status: 'sent',
        providerMessageId: String(entry?.messageid || ''),
        deliveryStatus: String(entry?.statustext || 'sent'),
        providerResponse: `Kavenegar Send OK (#${entry?.messageid || ''})`,
        raw: res.json,
      };
    }
    return {
      ok: false,
      status: 'failed',
      providerResponse: res.json?.return?.message || `خطای ارسال کاوه‌نگار (${res.status})`,
      raw: res.json || res.text,
    };
  }

  async getDeliveryStatus(gw: SmsGatewayConfig, messageId: string): Promise<SmsDeliveryResult> {
    if (!gw.api_key || !messageId) return { ok: false, deliveryStatus: 'unknown', message: 'شناسه پیام یا API Key موجود نیست.' };
    const res = await safeHttpJson(`${this.baseUrl(gw)}/sms/status.json?messageid=${encodeURIComponent(messageId)}`, { method: 'GET' });
    if (res.ok && res.json?.return?.status === 200) {
      const entry = Array.isArray(res.json.entries) ? res.json.entries[0] : res.json.entries;
      return {
        ok: true,
        deliveryStatus: String(entry?.statustext || entry?.status || 'unknown'),
        message: `وضعیت کاوه‌نگار: ${entry?.statustext || entry?.status}`,
        raw: res.json,
      };
    }
    return { ok: false, deliveryStatus: 'unknown', message: res.json?.return?.message || 'خطا در استعلام وضعیت', raw: res.json };
  }
}

// =========================================================================
// 3. IPPanel / Faraz SMS Adapter (Edge v1 + Legacy api2 Variant)
// =========================================================================
export class IpPanelFarazAdapter implements SmsProviderAdapter {
  readonly code = 'ippanel';
  readonly displayName = 'فراز اس‌ام‌اس / IPPanel';
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: true,
    supportsWebservice: true,
    supportsCredit: true,
    supportsNumbers: true,
    supportsDeliveryStatus: true,
    supportsCancel: false,
    supportsPriceCalc: false,
    supportsPatternCreate: false,
    variants: ['edge', 'legacy'],
    notes: 'پشتیبانی دوگانه از نسخه جدید Edge (Bearer edge.ippanel.com/v1/api) و نسخه Legacy (apikey api2.ippanel.com).',
  };

  private isLegacy(gw: SmsGatewayConfig): boolean {
    return gw.api_variant === 'legacy' || String(gw.endpoint_url || '').includes('api2.ippanel.com');
  }

  private edgeBase(gw: SmsGatewayConfig): string {
    const raw = cleanBase(gw.endpoint_url, 'https://edge.ippanel.com/v1/api');
    return raw.includes('api2.ippanel.com') ? 'https://edge.ippanel.com/v1/api' : raw;
  }

  private legacyBase(gw: SmsGatewayConfig): string {
    const raw = cleanBase(gw.endpoint_url, 'https://api2.ippanel.com/api/v1');
    return raw.replace(/\/sms\/send\/webservice\/single$/i, '');
  }

  hasRequiredCredentials(gw: SmsGatewayConfig): boolean {
    return Boolean(gw.api_key);
  }

  async testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult> {
    if (!gw.api_key) return { ok: false, status: 'missing_credentials', message: 'کلید API فراز اس‌ام‌اس / IPPanel وارد نشده است.' };
    const credit = await this.getCredit(gw);
    const numbers = this.isLegacy(gw) ? { ok: false, numbers: [], message: '' } : await this.getNumbers(gw);
    return {
      ok: credit.ok,
      status: credit.ok ? 'connected_verified' : 'auth_failed',
      message: credit.message,
      credit: credit.credit,
      currency: credit.currency,
      numbers: numbers.numbers,
    };
  }

  async getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult> {
    if (!gw.api_key) return { ok: false, message: 'API Key تنظیم نشده است.' };
    if (this.isLegacy(gw)) {
      const res = await safeHttpJson(`${this.legacyBase(gw)}/sms/accounting/credit`, {
        method: 'GET',
        headers: { apikey: gw.api_key },
      });
      if (res.ok && res.json?.data?.credit !== undefined) {
        return { ok: true, credit: Number(res.json.data.credit), currency: 'IRR', message: 'اعتبار IPPanel Legacy دریافت شد.', raw: res.json };
      }
      return { ok: false, message: res.json?.error_message || `خطا در بررسی اعتبار IPPanel Legacy (${res.status})`, raw: res.json || res.text };
    }

    const res = await safeHttpJson(`${this.edgeBase(gw)}/payment/credit/mine`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${gw.api_key}` },
    });
    if (res.ok && res.json) {
      const d = res.json.data || res.json;
      const credit = Number(d.credit ?? d.balance ?? 0);
      return { ok: true, credit, currency: 'IRR', message: `اتصال Edge برقرار شد. اعتبار: ${credit.toLocaleString('en-US')}`, raw: res.json };
    }
    return { ok: false, message: res.json?.message || `خطا در بررسی اعتبار IPPanel Edge (${res.status})`, raw: res.json || res.text };
  }

  async getNumbers(gw: SmsGatewayConfig): Promise<SmsNumbersResult> {
    if (!gw.api_key || this.isLegacy(gw)) return { ok: false, numbers: [], message: 'فهرست خطوط در نسخه Edge پشتیبانی می‌شود.' };
    const res = await safeHttpJson(`${this.edgeBase(gw)}/number/numbers`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${gw.api_key}` },
    });
    const list = Array.isArray(res.json?.data) ? res.json.data : [];
    return {
      ok: res.ok,
      numbers: list.map((x: any) => String(typeof x === 'string' ? x : x.number || '')).filter(Boolean),
      message: res.ok ? 'خطوط دریافت شد.' : 'خطا در دریافت خطوط',
      raw: res.json,
    };
  }

  async sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult> {
    if (!gw.api_key) return { ok: false, status: 'failed', providerResponse: 'API Key وارد نشده است.' };
    const sender = input.senderNumber || gw.sender_number || '';
    const usePattern = input.sendingType === 'pattern' && Boolean(input.patternCode);

    if (this.isLegacy(gw)) {
      const b = this.legacyBase(gw);
      const url = usePattern ? `${b}/sms/pattern/normal/send` : `${b}/sms/send/webservice/single`;
      const payload = usePattern
        ? { code: input.patternCode, sender, recipient: input.recipientMobile, variable: input.patternParams || {} }
        : { sender, recipient: [input.recipientMobile], message: input.message };
      const res = await safeHttpJson(url, {
        method: 'POST',
        headers: { apikey: gw.api_key },
        body: payload,
      });
      if (res.ok && (res.json?.code === 200 || res.json?.data)) {
        const msgId = String(res.json?.data?.message_id || res.json?.data?.id || '');
        return { ok: true, status: 'sent', providerMessageId: msgId, deliveryStatus: 'sent', providerResponse: `IPPanel Legacy OK (#${msgId})`, raw: res.json };
      }
      return { ok: false, status: 'failed', providerResponse: res.json?.error_message || res.json?.message || `خطا (${res.status})`, raw: res.json || res.text };
    }

    const clientRef = input.clientRef || `tkm-${crypto.randomUUID().slice(0, 12)}`;
    const payload = usePattern
      ? {
          sending_type: 'pattern',
          from_number: sender,
          code: input.patternCode,
          recipients: [input.recipientMobile],
          params: input.patternParams || {},
          client_ref: clientRef,
        }
      : {
          sending_type: 'webservice',
          from_number: sender,
          recipients: [input.recipientMobile],
          message: input.message,
          client_ref: clientRef,
        };
    const res = await safeHttpJson(`${this.edgeBase(gw)}/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gw.api_key}` },
      body: payload,
    });
    if (res.ok) {
      const d = res.json?.data || {};
      const msgId = String(d.message_id || d.id || (Array.isArray(d.message_outbox_ids) ? d.message_outbox_ids[0] : '') || '');
      return {
        ok: true,
        status: 'sent',
        providerMessageId: msgId,
        bulkId: String(d.bulk_id || ''),
        deliveryStatus: String(d.status || 'queued'),
        providerResponse: `IPPanel Edge OK (#${msgId})`,
        raw: res.json,
      };
    }
    return { ok: false, status: 'failed', providerResponse: res.json?.message || `خطای IPPanel (${res.status})`, raw: res.json || res.text };
  }

  async getDeliveryStatus(gw: SmsGatewayConfig, messageId: string, bulkId?: string): Promise<SmsDeliveryResult> {
    if (!gw.api_key || this.isLegacy(gw)) return { ok: false, deliveryStatus: 'unknown', message: 'استعلام دلیوری خودکار در نسخه Edge در دسترس است.' };
    const url = bulkId
      ? `${this.edgeBase(gw)}/report/recipients?bulk_id=${encodeURIComponent(bulkId)}`
      : `${this.edgeBase(gw)}/send/${encodeURIComponent(messageId)}`;
    const res = await safeHttpJson(url, { method: 'GET', headers: { Authorization: `Bearer ${gw.api_key}` } });
    const d = res.json?.data || {};
    const st = String(d.status || (Array.isArray(d) && d[0]?.status) || 'unknown');
    return { ok: res.ok, deliveryStatus: st, message: `وضعیت IPPanel: ${st}`, raw: res.json };
  }
}

// =========================================================================
// 4. SMS.ir v1 Adapter (X-API-KEY + /send/verify + /send/bulk + /credit)
// =========================================================================
export class SmsIrAdapter implements SmsProviderAdapter {
  readonly code = 'smsir';
  readonly displayName = 'SMS.ir (اس‌ام‌اس.آی‌آر)';
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: true,
    supportsWebservice: true,
    supportsCredit: true,
    supportsNumbers: false,
    supportsDeliveryStatus: false,
    supportsCancel: false,
    supportsPriceCalc: false,
    supportsPatternCreate: false,
    notes: 'پشتیبانی کامل از API نسخه ۱ سرویس SMS.ir (ارسال وریفای/پترن، ارسال وب‌سرویس و بررسی اعتبار).',
  };

  private base(gw: SmsGatewayConfig): string {
    return cleanBase(gw.endpoint_url, 'https://api.sms.ir/v1');
  }

  hasRequiredCredentials(gw: SmsGatewayConfig): boolean {
    return Boolean(gw.api_key);
  }

  async testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult> {
    if (!gw.api_key) return { ok: false, status: 'missing_credentials', message: 'کلید X-API-KEY برای SMS.ir وارد نشده است.' };
    const credit = await this.getCredit(gw);
    return {
      ok: credit.ok,
      status: credit.ok ? 'connected_verified' : 'auth_failed',
      message: credit.message,
      credit: credit.credit,
      currency: credit.currency,
    };
  }

  async getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult> {
    if (!gw.api_key) return { ok: false, message: 'API Key تنظیم نشده است.' };
    const res = await safeHttpJson(`${this.base(gw)}/credit`, {
      method: 'GET',
      headers: { 'X-API-KEY': gw.api_key },
    });
    if (res.ok && Number(res.json?.status) === 1) {
      const credit = Number(res.json.data ?? 0);
      return { ok: true, credit, currency: 'SMS', message: `اتصال SMS.ir تأیید شد. اعتبار: ${credit}`, raw: res.json };
    }
    return { ok: false, message: res.json?.message || `خطا در بررسی اعتبار SMS.ir (${res.status})`, raw: res.json || res.text };
  }

  async getNumbers(): Promise<SmsNumbersResult> {
    return { ok: false, numbers: [], message: 'شماره خط ارسال را از پنل SMS.ir کپی و در تنظیمات وارد کنید.' };
  }

  async sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult> {
    if (!gw.api_key) return { ok: false, status: 'failed', providerResponse: 'API Key SMS.ir تنظیم نشده است.' };
    const b = this.base(gw);

    if (input.sendingType === 'pattern' && input.patternCode) {
      const params = Object.entries(input.patternParams || {}).map(([name, value]) => ({ name, value: String(value) }));
      const res = await safeHttpJson(`${b}/send/verify`, {
        method: 'POST',
        headers: { 'X-API-KEY': gw.api_key },
        body: {
          mobile: input.recipientMobile,
          templateId: Number(input.patternCode) || input.patternCode,
          parameters: params,
        },
      });
      if (res.ok && Number(res.json?.status) === 1) {
        const msgId = String(res.json?.data?.messageId || '');
        return { ok: true, status: 'sent', providerMessageId: msgId, deliveryStatus: 'sent', providerResponse: `SMS.ir Verify OK (#${msgId})`, raw: res.json };
      }
      return { ok: false, status: 'failed', providerResponse: res.json?.message || `خطای SMS.ir (${res.status})`, raw: res.json || res.text };
    }

    const res = await safeHttpJson(`${b}/send/bulk`, {
      method: 'POST',
      headers: { 'X-API-KEY': gw.api_key },
      body: {
        lineNumber: Number(input.senderNumber || gw.sender_number || 0) || (input.senderNumber || gw.sender_number),
        messageText: input.message,
        mobiles: [input.recipientMobile],
      },
    });
    if (res.ok && Number(res.json?.status) === 1) {
      const packId = String(res.json?.data?.packId || '');
      return { ok: true, status: 'sent', providerMessageId: packId, deliveryStatus: 'sent', providerResponse: `SMS.ir Bulk OK (#${packId})`, raw: res.json };
    }
    return { ok: false, status: 'failed', providerResponse: res.json?.message || `خطای ارسال SMS.ir (${res.status})`, raw: res.json || res.text };
  }

  async getDeliveryStatus(): Promise<SmsDeliveryResult> {
    return { ok: false, deliveryStatus: 'unknown', message: 'گزارش تحویل با messageId از پنل SMS.ir قابل مشاهده است.' };
  }
}

// =========================================================================
// 5. Melipayamak & Farapayamak Adapter (rest.payamak-panel.com/api/SendSMS)
// =========================================================================
export class PayamakPanelAdapter implements SmsProviderAdapter {
  readonly code: string;
  readonly displayName: string;
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: true,
    supportsWebservice: true,
    supportsCredit: true,
    supportsNumbers: false,
    supportsDeliveryStatus: true,
    supportsCancel: false,
    supportsPriceCalc: false,
    supportsPatternCreate: false,
    notes: 'پشتیبانی کامل از REST ملی‌پیامک و فراپیامک (BaseServiceNumber برای پترن خدماتی، SendSMS، GetCredit و GetDeliveries2).',
  };

  constructor(code: 'melipayamak' | 'farapayamak') {
    this.code = code;
    this.displayName = code === 'farapayamak' ? 'فراپیامک (FaraPayamak)' : 'ملی‌پیامک (MeliPayamak)';
  }

  private base(gw: SmsGatewayConfig): string {
    const raw = cleanBase(gw.endpoint_url, 'https://rest.payamak-panel.com/api/SendSMS');
    if (raw.includes('console.melipayamak.com')) return 'https://rest.payamak-panel.com/api/SendSMS';
    return raw;
  }

  hasRequiredCredentials(gw: SmsGatewayConfig): boolean {
    return Boolean(gw.username && (gw.password || gw.api_key));
  }

  private authObj(gw: SmsGatewayConfig) {
    return { username: gw.username, password: gw.password || gw.api_key };
  }

  async testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult> {
    if (!this.hasRequiredCredentials(gw)) {
      return { ok: false, status: 'missing_credentials', message: `نام کاربری و رمز عبور / کلید ${this.displayName} الزامی است.` };
    }
    const credit = await this.getCredit(gw);
    return {
      ok: credit.ok,
      status: credit.ok ? 'connected_verified' : 'auth_failed',
      message: credit.message,
      credit: credit.credit,
      currency: credit.currency,
    };
  }

  async getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult> {
    if (!this.hasRequiredCredentials(gw)) return { ok: false, message: 'اطلاعات ورود تنظیم نشده است.' };
    const res = await safeHttpJson(`${this.base(gw)}/GetCredit`, {
      method: 'POST',
      body: this.authObj(gw),
    });
    if (res.ok && res.json && Number(res.json.RetStatus) === 1) {
      const credit = Number(res.json.Value ?? 0);
      return { ok: true, credit, currency: 'SMS', message: `اعتبار ${this.displayName}: ${credit}`, raw: res.json };
    }
    return {
      ok: false,
      message: res.json?.StrRetStatus || `خطا در بررسی اعتبار (${res.status})`,
      raw: res.json || res.text,
    };
  }

  async getNumbers(): Promise<SmsNumbersResult> {
    return { ok: false, numbers: [], message: 'شماره خط ارسال را مستقیم در تنظیمات وارد کنید.' };
  }

  async sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult> {
    if (!this.hasRequiredCredentials(gw)) {
      return { ok: false, status: 'failed', providerResponse: 'نام کاربری و رمز عبور پنل پیامک تنظیم نشده است.' };
    }
    const b = this.base(gw);
    const auth = this.authObj(gw);

    if (input.sendingType === 'pattern' && input.patternCode) {
      const vals = input.patternParamList && input.patternParamList.length > 0
        ? input.patternParamList
        : Object.values(input.patternParams || {}).map(String);
      const res = await safeHttpJson(`${b}/BaseServiceNumber`, {
        method: 'POST',
        body: {
          ...auth,
          text: vals.join(';'),
          to: input.recipientMobile,
          bodyId: Number(input.patternCode) || input.patternCode,
        },
      });
      if (res.ok && Number(res.json?.RetStatus) === 1) {
        const recId = String(res.json?.Value || '');
        return { ok: true, status: 'sent', providerMessageId: recId, deliveryStatus: 'sent', providerResponse: `${this.code} Pattern OK (#${recId})`, raw: res.json };
      }
      return { ok: false, status: 'failed', providerResponse: res.json?.StrRetStatus || `خطا (${res.status})`, raw: res.json || res.text };
    }

    const res = await safeHttpJson(`${b}/SendSMS`, {
      method: 'POST',
      body: {
        ...auth,
        to: input.recipientMobile,
        from: input.senderNumber || gw.sender_number || '',
        text: input.message,
        isflash: false,
      },
    });
    if (res.ok && Number(res.json?.RetStatus) === 1) {
      const recId = String(res.json?.Value || '');
      return { ok: true, status: 'sent', providerMessageId: recId, deliveryStatus: 'sent', providerResponse: `${this.code} Send OK (#${recId})`, raw: res.json };
    }
    return { ok: false, status: 'failed', providerResponse: res.json?.StrRetStatus || `خطای ارسال (${res.status})`, raw: res.json || res.text };
  }

  async getDeliveryStatus(gw: SmsGatewayConfig, messageId: string): Promise<SmsDeliveryResult> {
    if (!this.hasRequiredCredentials(gw) || !messageId) {
      return { ok: false, deliveryStatus: 'unknown', message: 'اطلاعات لازم برای استعلام دلیوری کامل نیست.' };
    }
    const res = await safeHttpJson(`${this.base(gw)}/GetDeliveries2`, {
      method: 'POST',
      body: { ...this.authObj(gw), recId: Number(messageId) || messageId },
    });
    if (res.ok && Number(res.json?.RetStatus) === 1) {
      const val = String(res.json?.Value ?? 'unknown');
      return { ok: true, deliveryStatus: val, message: `کد وضعیت تحویل: ${val}`, raw: res.json };
    }
    return { ok: false, deliveryStatus: 'unknown', message: res.json?.StrRetStatus || 'خطا در استعلام تحویل', raw: res.json };
  }
}

class UnsupportedSmsAdapter implements SmsProviderAdapter {
  readonly code: string;
  readonly displayName: string;
  readonly capabilities: SmsProviderCapabilities = {
    supportsPattern: false,
    supportsWebservice: false,
    supportsCredit: false,
    supportsNumbers: false,
    supportsDeliveryStatus: false,
    supportsCancel: false,
    supportsPriceCalc: false,
    supportsPatternCreate: false,
    notes: 'از طریق پل ایزوله وردپرس یا در انتظار پیکربندی.',
  };

  constructor(code: string, displayName: string) {
    this.code = code;
    this.displayName = displayName;
  }

  hasRequiredCredentials() {
    return false;
  }
  async testConnection() {
    return { ok: false, status: 'awaiting_config', message: `سرویس ${this.displayName} نیاز به پیکربندی فعال دارد.` };
  }
  async getCredit() {
    return { ok: false, message: 'پشتیبانی نمی‌شود.' };
  }
  async getNumbers() {
    return { ok: false, numbers: [], message: 'پشتیبانی نمی‌شود.' };
  }
  async sendSms(): Promise<SmsSendResult> {
    return { ok: false, status: 'failed', providerResponse: `آداپتور ${this.displayName} هنوز فعال نشده است.` };
  }
  async getDeliveryStatus() {
    return { ok: false, deliveryStatus: 'unknown', message: 'پشتیبانی نمی‌شود.' };
  }
}

export function getSmsAdapter(providerCode: string): SmsProviderAdapter {
  const code = String(providerCode || '').toLowerCase().trim();
  switch (code) {
    case 'pino':
      return new PinoSmsAdapter();
    case 'kavenegar':
      return new KavenegarAdapter();
    case 'ippanel':
    case 'farazsms':
      return new IpPanelFarazAdapter();
    case 'smsir':
      return new SmsIrAdapter();
    case 'melipayamak':
      return new PayamakPanelAdapter('melipayamak');
    case 'farapayamak':
      return new PayamakPanelAdapter('farapayamak');
    case 'wp_sms_bridge':
      return new UnsupportedSmsAdapter('wp_sms_bridge', 'پل پیامکی وردپرس');
    default:
      return new UnsupportedSmsAdapter(code, code || 'سرویس ناشناخته');
  }
}

export function listRegisteredSmsAdapters() {
  return ['pino', 'kavenegar', 'ippanel', 'smsir', 'melipayamak', 'farapayamak'].map((c) => {
    const ad = getSmsAdapter(c);
    return {
      code: c,
      displayName: ad.displayName,
      capabilities: ad.capabilities,
    };
  });
}
