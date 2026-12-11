import { validateSafeExternalUrl } from '../auth.ts';
import { decryptSecret } from '../db.ts';

export type GatewayCurrencyMode = 'IRT' | 'IRR';
export type GatewayMode = 'live' | 'sandbox';

export interface PaymentGatewayCapabilities {
  supportsVerify: boolean;
  supportsInquiry: boolean;
  supportsReverse: boolean;
  supportsFeeCalculation: boolean;
  supportsSandbox: boolean;
  supportsCurrencySwitch: boolean;
  redirectMethod: 'GET' | 'POST';
  verifyWindowMinutes?: number;
  notes?: string;
}

export interface PaymentGatewayConfig {
  id: number;
  name: string;
  provider_code: string;
  adapter_type: 'direct_api' | 'wp_bridge';
  mode: GatewayMode;
  currency_mode: GatewayCurrencyMode;
  merchant_id: string;
  terminal_id: string;
  username: string;
  api_key: string;
  password: string;
  sign_key: string;
  callback_url: string;
  endpoint_url: string;
  is_default: boolean;
  is_active: boolean;
  is_verified_adapter: boolean;
  extra: Record<string, any>;
}

export interface PaymentInitiateInput {
  orderId: number;
  orderNumber: string;
  resNum: string;
  amountToman: number;
  callbackUrl: string;
  description: string;
  buyerName: string;
  buyerMobile: string;
  buyerEmail?: string;
}

export interface PaymentInitiateResult {
  ok: boolean;
  authority?: string;
  bankRefNum?: string;
  redirectUrl?: string;
  redirectMethod?: 'GET' | 'POST';
  formFields?: Record<string, string>;
  amountRial?: number;
  errorCode?: string;
  errorMessage?: string;
  raw?: unknown;
}

export interface PaymentVerifyInput {
  orderId: number;
  orderNumber: string;
  resNum: string;
  amountToman: number;
  expectedAuthority: string;
  expectedBankRefNum?: string;
  callbackPayload: Record<string, any>;
  createdAtIso?: string;
}

export interface PaymentVerifyResult {
  outcome: 'verified' | 'verifying' | 'failed';
  refId?: string;
  rrn?: string;
  traceNo?: string;
  maskedPan?: string;
  hashedPan?: string;
  paidAmountRial?: number;
  feeToman?: number;
  pendingRetry?: boolean;
  errorCode?: string;
  errorMessage?: string;
  raw?: unknown;
}

export interface PaymentInquiryResult {
  status: 'verified' | 'paid_unverified' | 'in_bank' | 'failed' | 'reversed' | 'unknown';
  refId?: string;
  message: string;
  raw?: unknown;
}

export interface PaymentReverseResult {
  ok: boolean;
  message: string;
  raw?: unknown;
}

export interface PaymentTestResult {
  ok: boolean;
  status: string;
  message: string;
  details?: Record<string, any>;
}

export interface PaymentGatewayAdapter {
  readonly code: string;
  readonly displayName: string;
  readonly isVerifiedAdapter: boolean;
  readonly capabilities: PaymentGatewayCapabilities;
  hasRequiredCredentials(gw: PaymentGatewayConfig): boolean;
  testConnection(gw: PaymentGatewayConfig): Promise<PaymentTestResult>;
  initiatePayment(gw: PaymentGatewayConfig, input: PaymentInitiateInput): Promise<PaymentInitiateResult>;
  verifyCallback(gw: PaymentGatewayConfig, input: PaymentVerifyInput): Promise<PaymentVerifyResult>;
  inquireTransaction(gw: PaymentGatewayConfig, authority: string, refNum?: string, amountToman?: number): Promise<PaymentInquiryResult>;
  reverseTransaction(gw: PaymentGatewayConfig, authority: string, refNum?: string): Promise<PaymentReverseResult>;
}

export interface SmsProviderCapabilities {
  supportsPattern: boolean;
  supportsWebservice: boolean;
  supportsCredit: boolean;
  supportsNumbers: boolean;
  supportsDeliveryStatus: boolean;
  supportsCancel: boolean;
  supportsPriceCalc: boolean;
  supportsPatternCreate: boolean;
  variants?: string[];
  notes?: string;
}

export interface SmsGatewayConfig {
  id: number;
  name: string;
  provider_code: string;
  adapter_type: 'direct_api' | 'wp_bridge';
  api_variant: string;
  api_key: string;
  username: string;
  password: string;
  sender_number: string;
  endpoint_url: string;
  is_default: boolean;
  is_active: boolean;
  extra: Record<string, any>;
}

export interface SmsSendInput {
  recipientMobile: string;
  message: string;
  sendingType?: 'pattern' | 'webservice';
  patternCode?: string;
  patternParams?: Record<string, string | number>;
  patternParamList?: string[];
  clientRef?: string;
  senderNumber?: string;
}

export interface SmsSendResult {
  ok: boolean;
  status: 'sent' | 'queued' | 'failed';
  providerMessageId?: string;
  bulkId?: string;
  deliveryStatus?: string;
  retryAfterSeconds?: number;
  chargeUrl?: string;
  providerResponse: string;
  raw?: unknown;
}

export interface SmsCreditResult {
  ok: boolean;
  credit?: number;
  currency?: string;
  chargeUrl?: string;
  message: string;
  raw?: unknown;
}

export interface SmsNumbersResult {
  ok: boolean;
  numbers: string[];
  message: string;
  raw?: unknown;
}

export interface SmsDeliveryResult {
  ok: boolean;
  deliveryStatus: string;
  message: string;
  raw?: unknown;
}

export interface SmsTestResult {
  ok: boolean;
  status: string;
  message: string;
  credit?: number;
  currency?: string;
  numbers?: string[];
}

export interface SmsProviderAdapter {
  readonly code: string;
  readonly displayName: string;
  readonly capabilities: SmsProviderCapabilities;
  hasRequiredCredentials(gw: SmsGatewayConfig): boolean;
  testConnection(gw: SmsGatewayConfig): Promise<SmsTestResult>;
  getCredit(gw: SmsGatewayConfig): Promise<SmsCreditResult>;
  getNumbers(gw: SmsGatewayConfig): Promise<SmsNumbersResult>;
  sendSms(gw: SmsGatewayConfig, input: SmsSendInput): Promise<SmsSendResult>;
  getDeliveryStatus(gw: SmsGatewayConfig, messageId: string, bulkId?: string): Promise<SmsDeliveryResult>;
}

export function tomanToRial(toman: number): number {
  return Math.max(0, Math.round(Number(toman || 0) * 10));
}

export function rialToToman(rial: number): number {
  return Math.max(0, Math.round(Number(rial || 0) / 10));
}

export function parseGatewayExtraJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function hydratePaymentGatewayConfig(row: Record<string, any>): PaymentGatewayConfig {
  const extra = parseGatewayExtraJson(row.config_json);
  const apiKey = decryptSecret(String(row.api_key_enc || ''));
  const password = decryptSecret(String(row.password_enc || ''));
  const signKey = extra.sign_key_enc ? decryptSecret(String(extra.sign_key_enc)) : '';
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    provider_code: String(row.provider_code || '').toLowerCase(),
    adapter_type: row.adapter_type === 'wp_bridge' ? 'wp_bridge' : 'direct_api',
    mode: row.mode === 'sandbox' ? 'sandbox' : 'live',
    currency_mode: row.currency_mode === 'IRR' ? 'IRR' : 'IRT',
    merchant_id: String(row.merchant_id || '').trim(),
    terminal_id: String(row.terminal_id || '').trim(),
    username: String(row.username || '').trim(),
    api_key: apiKey.trim(),
    password: password.trim(),
    sign_key: (signKey || password || '').trim(),
    callback_url: String(row.callback_url || '').trim(),
    endpoint_url: String(row.endpoint_url || '').trim(),
    is_default: Boolean(row.is_default),
    is_active: Boolean(row.is_active),
    is_verified_adapter: row.is_verified_adapter !== undefined ? Boolean(row.is_verified_adapter) : true,
    extra,
  };
}

export function hydrateSmsGatewayConfig(row: Record<string, any>): SmsGatewayConfig {
  const extra = parseGatewayExtraJson(row.config_json);
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    provider_code: String(row.provider_code || '').toLowerCase(),
    adapter_type: row.adapter_type === 'wp_bridge' ? 'wp_bridge' : 'direct_api',
    api_variant: String(row.api_variant || 'default'),
    api_key: decryptSecret(String(row.api_key_enc || '')).trim(),
    username: String(row.username || '').trim(),
    password: decryptSecret(String(row.password_enc || '')).trim(),
    sender_number: String(row.sender_number || '').trim(),
    endpoint_url: String(row.endpoint_url || '').trim(),
    is_default: Boolean(row.is_default),
    is_active: Boolean(row.is_active),
    extra,
  };
}

export function validateEndpointForOutboundCall(rawUrl: string): { ok: true; url: string } | { ok: false; reason: string } {
  if (process.env.TIKAMA_ALLOW_LOCAL_MOCK_GATEWAYS === '1') {
    try {
      const u = new URL(rawUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return { ok: true, url: u.toString() };
      }
    } catch {
      return { ok: false, reason: 'آدرس سرویس نامعتبر است.' };
    }
  }
  const check = validateSafeExternalUrl(rawUrl);
  if (!check.valid) return { ok: false, reason: check.reason || 'آدرس خارجی غیرمجاز است.' };
  return { ok: true, url: rawUrl };
}

export async function safeHttpJson(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers?: Record<string, string>;
    body?: unknown;
    formBody?: Record<string, string>;
    timeoutMs?: number;
  } = {}
): Promise<{
  ok: boolean;
  status: number;
  headers: Headers;
  json: any;
  text: string;
  networkError?: boolean;
  timedOut?: boolean;
}> {
  const checked = validateEndpointForOutboundCall(url);
  if (!checked.ok) {
    return {
      ok: false,
      status: 0,
      headers: new Headers(),
      json: null,
      text: checked.reason,
      networkError: true,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers || {}),
    };
    let reqBody: string | undefined;
    if (options.formBody) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      reqBody = new URLSearchParams(options.formBody).toString();
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      reqBody = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    const res = await fetch(checked.url, {
      method: options.method || (reqBody ? 'POST' : 'GET'),
      headers,
      body: reqBody,
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      headers: res.headers,
      json,
      text,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('abort');
    return {
      ok: false,
      status: 0,
      headers: new Headers(),
      json: null,
      text: err?.message || 'خطا در برقراری ارتباط با سرویس‌دهنده',
      networkError: true,
      timedOut: isAbort,
    };
  } finally {
    clearTimeout(timeout);
  }
}
