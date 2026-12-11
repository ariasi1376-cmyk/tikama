import crypto from 'crypto';
import type { Request } from 'express';
import { signPaymentReceipt } from '../auth.ts';
import { db, writeAuditLog } from '../db.ts';
import { getPaymentAdapter } from './paymentAdapters.ts';
import { getSmsAdapter } from './smsAdapters.ts';
import {
  hydratePaymentGatewayConfig,
  hydrateSmsGatewayConfig,
  type PaymentGatewayConfig,
  tomanToRial,
} from './types.ts';

export function buildPublicBaseUrl(req?: Request): string {
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  if (!req) return 'http://localhost:3000';
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwdProto === 'https' || fwdProto === 'http' ? fwdProto : req.protocol || 'https';
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = fwdHost || req.get('host') || 'localhost:3000';
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}`;
}

export function buildGatewayCallbackUrl(req: Request | undefined, gw: PaymentGatewayConfig): string {
  const base = buildPublicBaseUrl(req);
  const rawCb = String(gw.callback_url || '').trim();
  const providerSlug = encodeURIComponent(gw.provider_code || 'default');
  if (!rawCb) return `${base}/api/payments/callback/${providerSlug}`;
  if (/^https?:\/\//i.test(rawCb)) return rawCb;
  const rel = rawCb.startsWith('/') ? rawCb : `/${rawCb}`;
  return `${base}${rel}`;
}

// =========================================================================
// REAL SMS DISPATCH SERVICE (Live Provider HTTP + Patterns + Telemetry)
// =========================================================================

export async function dispatchRealSmsEvent(
  eventKey: string,
  recipientMobile: string,
  vars: Record<string, string | number>,
  options: {
    gatewayId?: number;
    forceActive?: boolean;
    sendingType?: 'pattern' | 'webservice';
    patternCodeOverride?: string;
    customMessage?: string;
    senderNumberOverride?: string;
  } = {}
): Promise<{
  skipped?: boolean;
  ok: boolean;
  status: 'sent' | 'queued' | 'failed';
  logId?: number;
  liveSent: boolean;
  messageBody: string;
  providerMessageId?: string;
  retryAfterSeconds?: number;
  chargeUrl?: string;
  providerResponse: string;
}> {
  const tpl = db
    .prepare(`SELECT id, body, is_active, provider_pattern_code, pattern_params_json FROM sms_templates WHERE event_key = ?`)
    .get(eventKey) as
    | {
        id: number;
        body: string;
        is_active: number;
        provider_pattern_code?: string;
        pattern_params_json?: string;
      }
    | undefined;

  if (tpl && !tpl.is_active && !options.forceActive) {
    return {
      skipped: true,
      ok: true,
      status: 'queued',
      liveSent: false,
      messageBody: '',
      providerResponse: 'الگوی پیامکی این رویداد توسط مدیر غیرفعال شده است.',
    };
  }

  let messageBody = String(options.customMessage || tpl?.body || '');
  if (!messageBody) {
    messageBody = Object.entries(vars)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');
  }
  for (const [k, v] of Object.entries(vars)) {
    messageBody = messageBody.replaceAll(`{{${k}}}`, String(v));
  }

  const gwRow = options.gatewayId
    ? (db.prepare(`SELECT * FROM sms_gateways WHERE id = ?`).get(options.gatewayId) as Record<string, any> | undefined)
    : (db.prepare(`SELECT * FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1`).get() as
        | Record<string, any>
        | undefined);

  const clientRef = `tkm-${eventKey}-${crypto.randomBytes(4).toString('hex')}`;

  if (!gwRow) {
    const respText = 'هیچ پنل پیامکی فعالی تنظیم نشده است (صف داخلی).';
    const info = db
      .prepare(
        `INSERT INTO sms_logs (gateway_id, recipient_mobile, event_key, message_body, status, provider_response, sending_type, client_ref)
         VALUES (NULL, ?, ?, ?, 'queued', ?, 'webservice', ?)`
      )
      .run(recipientMobile, eventKey, messageBody, respText, clientRef);
    return {
      ok: true,
      status: 'queued',
      logId: Number(info.lastInsertRowid),
      liveSent: false,
      messageBody,
      providerResponse: respText,
    };
  }

  const gw = hydrateSmsGatewayConfig(gwRow);
  const adapter = getSmsAdapter(gw.provider_code);

  // Check per-provider pattern mapping
  const providerPattern = db
    .prepare(`SELECT template_code, param_names_json, is_active FROM sms_provider_patterns WHERE provider_code = ? AND event_key = ?`)
    .get(gw.provider_code, eventKey) as { template_code: string; param_names_json: string; is_active: number } | undefined;

  const patternCode =
    options.patternCodeOverride ||
    (providerPattern && providerPattern.is_active && providerPattern.template_code ? providerPattern.template_code : '') ||
    String(tpl?.provider_pattern_code || '').trim();

  const sendingType: 'pattern' | 'webservice' =
    options.sendingType || (patternCode && adapter.capabilities.supportsPattern ? 'pattern' : 'webservice');

  const paramNames: string[] = (() => {
    try {
      const parsed = JSON.parse(providerPattern?.param_names_json || tpl?.pattern_params_json || '[]');
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  })();

  const patternParams: Record<string, string | number> = {};
  const patternParamList: string[] = [];
  if (paramNames.length > 0) {
    for (const pName of paramNames) {
      const val = vars[pName] !== undefined ? vars[pName] : '';
      patternParams[pName] = val;
      patternParamList.push(String(val));
    }
  } else {
    for (const [k, v] of Object.entries(vars)) {
      patternParams[k] = v;
      patternParamList.push(String(v));
    }
  }

  if (!adapter.hasRequiredCredentials(gw)) {
    const respText = `پنل «${gw.name}» فاقد کلید/اعتبارنامه فعال است (ثبت در صف داخلی).`;
    const info = db
      .prepare(
        `INSERT INTO sms_logs (
          gateway_id, recipient_mobile, event_key, message_body, status, provider_response,
          sending_type, pattern_code, client_ref
        ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`
      )
      .run(gw.id, recipientMobile, eventKey, messageBody, respText, sendingType, patternCode, clientRef);
    return {
      ok: true,
      status: 'queued',
      logId: Number(info.lastInsertRowid),
      liveSent: false,
      messageBody,
      providerResponse: respText,
    };
  }

  const sendResult = await adapter.sendSms(gw, {
    recipientMobile,
    message: messageBody,
    sendingType,
    patternCode: patternCode || undefined,
    patternParams,
    patternParamList,
    clientRef,
    senderNumber: options.senderNumberOverride || gw.sender_number || undefined,
  });

  const info = db
    .prepare(
      `INSERT INTO sms_logs (
        gateway_id, recipient_mobile, event_key, message_body, status, provider_response,
        sending_type, pattern_code, client_ref, provider_message_id, bulk_id, delivery_status,
        retry_after_seconds, charge_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      gw.id,
      recipientMobile,
      eventKey,
      messageBody,
      sendResult.status,
      sendResult.providerResponse,
      sendingType,
      patternCode,
      clientRef,
      sendResult.providerMessageId || '',
      sendResult.bulkId || '',
      sendResult.deliveryStatus || '',
      sendResult.retryAfterSeconds ?? null,
      sendResult.chargeUrl || ''
    );

  db.prepare(`UPDATE sms_gateways SET last_status = ?, last_checked_at = datetime('now') WHERE id = ?`).run(
    sendResult.ok ? 'connected_verified' : 'send_error',
    gw.id
  );

  return {
    ok: sendResult.ok,
    status: sendResult.status,
    logId: Number(info.lastInsertRowid),
    liveSent: sendResult.ok,
    messageBody,
    providerMessageId: sendResult.providerMessageId,
    retryAfterSeconds: sendResult.retryAfterSeconds,
    chargeUrl: sendResult.chargeUrl,
    providerResponse: sendResult.providerResponse,
  };
}

// =========================================================================
// REAL PAYMENT GATEWAY INITIATION & CALLBACK / VERIFY / INQUIRY / REVERSE
// =========================================================================

export async function initiateRealPaymentForOrder(
  orderRow: Record<string, any>,
  gatewayRow: Record<string, any> | undefined,
  req: Request
): Promise<{
  mode: 'external_redirect' | 'dev_sandbox_fallback';
  authority: string;
  resNum: string;
  gatewayName: string;
  providerCode: string;
  amountToman: number;
  redirectUrl?: string;
  redirectMethod?: 'GET' | 'POST';
  formFields?: Record<string, string>;
}> {
  const orderId = Number(orderRow.id);
  const amountToman = Number(orderRow.total_toman);
  const fallbackAuthority = String(orderRow.payment_authority || `TKAUTH-${crypto.randomBytes(8).toString('hex').toUpperCase()}`);
  const resNum = `TKMRES-${orderId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  if (!gatewayRow) {
    db.prepare(
      `UPDATE payment_transactions SET res_num = ?, provider_code = 'sandbox' WHERE order_id = ? AND authority = ?`
    ).run(resNum, orderId, fallbackAuthority);
    return {
      mode: 'dev_sandbox_fallback',
      authority: fallbackAuthority,
      resNum,
      gatewayName: 'درگاه آزمایشی تیکاما (فاقد درگاه واقعی پیکربندی‌شده)',
      providerCode: 'sandbox',
      amountToman,
    };
  }

  const gw = hydratePaymentGatewayConfig(gatewayRow);
  const adapter = getPaymentAdapter(gw.provider_code);

  if (!adapter.isVerifiedAdapter) {
    throw new Error(`درگاه «${gw.name}» هنوز در انتظار مستندات رسمی تاییدشده است و نمی‌تواند برای پرداخت آنلاین فعال شود.`);
  }

  if (!adapter.hasRequiredCredentials(gw)) {
    // Allow seamless fallback simulation in unconfigured local setups, clearly labeled
    db.prepare(`UPDATE payment_transactions SET gateway_id = ?, res_num = ?, provider_code = ? WHERE order_id = ? AND authority = ?`).run(
      gw.id,
      resNum,
      gw.provider_code,
      orderId,
      fallbackAuthority
    );
    return {
      mode: 'dev_sandbox_fallback',
      authority: fallbackAuthority,
      resNum,
      gatewayName: `${gw.name} (حالت شبیه‌سازی — کلید درگاه وارد نشده)`,
      providerCode: gw.provider_code,
      amountToman,
    };
  }

  const callbackUrl = buildGatewayCallbackUrl(req, gw);
  const evRow = db.prepare(`SELECT title FROM events WHERE id = ?`).get(orderRow.event_id) as { title?: string } | undefined;

  const initRes = await adapter.initiatePayment(gw, {
    orderId,
    orderNumber: String(orderRow.order_number),
    resNum,
    amountToman,
    callbackUrl,
    description: `خرید بلیت ${evRow?.title || 'تیکاما'} - سفارش ${orderRow.order_number}`,
    buyerName: String(orderRow.buyer_name || ''),
    buyerMobile: String(orderRow.buyer_mobile || ''),
    buyerEmail: String(orderRow.buyer_email || ''),
  });

  if (!initRes.ok || !initRes.authority || !initRes.redirectUrl) {
    db.prepare(
      `UPDATE payment_transactions SET status = 'failed', gateway_state = 'init_failed', error_message = ?, provider_code = ? WHERE order_id = ? AND authority = ?`
    ).run(initRes.errorMessage || 'خطا در اتصال به درگاه', gw.provider_code, orderId, fallbackAuthority);
    throw new Error(initRes.errorMessage || 'امکان برقراری ارتباط با درگاه پرداخت بانکی فراهم نشد.');
  }

  const idemp = `${gw.provider_code}:${resNum}`;
  db.prepare(`UPDATE orders SET gateway_id = ?, payment_authority = ? WHERE id = ?`).run(gw.id, initRes.authority, orderId);
  db.prepare(
    `UPDATE payment_transactions
     SET gateway_id = ?, authority = ?, provider_code = ?, res_num = ?, rrn = ?, paid_amount_rial = ?, idempotency_key = ?, gateway_state = 'redirected_to_bank'
     WHERE order_id = ? AND authority = ?`
  ).run(
    gw.id,
    initRes.authority,
    gw.provider_code,
    resNum,
    initRes.bankRefNum || '',
    initRes.amountRial ?? tomanToRial(amountToman),
    idemp,
    orderId,
    fallbackAuthority
  );

  writeAuditLog(
    orderRow.user_id || null,
    orderRow.buyer_name || 'خریدار',
    'payment_gateway_initiated',
    'payment_transaction',
    orderId,
    {
      provider: gw.provider_code,
      orderNumber: orderRow.order_number,
      resNum,
      amountToman,
      amountRial: initRes.amountRial ?? tomanToRial(amountToman),
    },
    req.ip
  );

  return {
    mode: 'external_redirect',
    authority: initRes.authority,
    resNum,
    gatewayName: gw.name,
    providerCode: gw.provider_code,
    amountToman,
    redirectUrl: initRes.redirectUrl,
    redirectMethod: initRes.redirectMethod || 'GET',
    formFields: initRes.formFields,
  };
}

export interface SettlementCallbacks {
  finalizeOrderSettlementTx: (
    orderId: number,
    outcome: 'success' | 'fail',
    authority: string,
    actorUser: { id: number; full_name: string } | null,
    reqIp: string | undefined,
    externalRefId?: string
  ) => any;
  cancelConflictedOrder: (orderId: number, authority: string, reason: string) => void;
}

function findTransactionForCallback(providerSlug: string, payload: Record<string, any>): Record<string, any> | undefined {
  const candidates = {
    authority: [
      payload.Authority,
      payload.authority,
      payload.paymentCode,
      payload.code,
      payload.Token,
      payload.token,
    ]
      .map((x) => String(x || '').trim())
      .filter(Boolean),
    resNum: [payload.ResNum, payload.res_num, payload.order_id, payload.clientRefId, payload.clientrefid]
      .map((x) => String(x || '').trim())
      .filter(Boolean),
    bankRef: [payload.ref_num, payload.RefNum]
      .map((x) => String(x || '').trim())
      .filter(Boolean),
  };

  for (const r of candidates.resNum) {
    const row = db
      .prepare(
        `SELECT pt.*, o.order_number, o.user_id, o.rep_id, o.status as order_status, o.total_toman
         FROM payment_transactions pt JOIN orders o ON o.id = pt.order_id
         WHERE pt.res_num = ? ORDER BY pt.id DESC LIMIT 1`
      )
      .get(r) as Record<string, any> | undefined;
    if (row) return row;
  }

  for (const a of candidates.authority) {
    const row = db
      .prepare(
        `SELECT pt.*, o.order_number, o.user_id, o.rep_id, o.status as order_status, o.total_toman
         FROM payment_transactions pt JOIN orders o ON o.id = pt.order_id
         WHERE pt.authority = ? ORDER BY pt.id DESC LIMIT 1`
      )
      .get(a) as Record<string, any> | undefined;
    if (row) return row;
  }

  for (const br of candidates.bankRef) {
    const row = db
      .prepare(
        `SELECT pt.*, o.order_number, o.user_id, o.rep_id, o.status as order_status, o.total_toman
         FROM payment_transactions pt JOIN orders o ON o.id = pt.order_id
         WHERE pt.rrn = ? ${providerSlug ? 'AND pt.provider_code = ?' : ''}
         ORDER BY pt.id DESC LIMIT 1`
      )
      .get(...(providerSlug ? [br, providerSlug] : [br])) as Record<string, any> | undefined;
    if (row) return row;
  }
  return undefined;
}

// Guard concurrent in-flight verification calls per transaction ID in process memory as well as DB row state
const inFlightTxVerifications = new Set<number>();

export async function processGatewayCallbackAndVerify(
  providerSlugRaw: string,
  payload: Record<string, any>,
  req: Request,
  callbacks: SettlementCallbacks
): Promise<{
  status: 'paid' | 'verifying' | 'failed' | 'reversed' | 'not_found';
  orderNumber?: string;
  ticketNumber?: string;
  refId?: string;
  txId?: number;
  message: string;
}> {
  const providerSlug = String(providerSlugRaw || '').toLowerCase().trim();
  const txRow = findTransactionForCallback(providerSlug === 'saman' ? 'sep' : providerSlug, payload);
  if (!txRow) {
    return { status: 'not_found', message: 'تراکنش متناظر در سامانه تیکاما یافت نشد.' };
  }

  const txId = Number(txRow.id);
  const orderId = Number(txRow.order_id);

  // Strict idempotency: already verified & paid
  if (txRow.status === 'verified' && (txRow.order_status === 'paid' || txRow.order_status === 'completed')) {
    const ord = db.prepare(`SELECT order_number, ticket_number FROM orders WHERE id = ?`).get(orderId) as any;
    return {
      status: 'paid',
      orderNumber: ord?.order_number || txRow.order_number,
      ticketNumber: ord?.ticket_number || '',
      refId: txRow.ref_id || '',
      txId,
      message: 'پرداخت شما قبلاً با موفقیت تأیید شده است.',
    };
  }

  if (txRow.status === 'reversed') {
    return {
      status: 'reversed',
      orderNumber: txRow.order_number,
      refId: txRow.ref_id || '',
      txId,
      message: txRow.error_message || 'تراکنش به دلیل تداخل صندلی برگشت داده شد.',
    };
  }

  if (txRow.status === 'failed' || txRow.order_status === 'failed' || txRow.order_status === 'cancelled') {
    return {
      status: 'failed',
      orderNumber: txRow.order_number,
      txId,
      message: txRow.error_message || 'تراکنش ناموفق یا منقضی شده است.',
    };
  }

  if (inFlightTxVerifications.has(txId)) {
    return {
      status: 'verifying',
      orderNumber: txRow.order_number,
      txId,
      message: 'درخواست تأیید این تراکنش هم‌اکنون در حال پردازش است. لطفاً چند لحظه بعد وضعیت را بررسی کنید.',
    };
  }

  inFlightTxVerifications.add(txId);
  try {
    // Store raw callback payload + transition state atomically
    db.prepare(
      `UPDATE payment_transactions
       SET raw_callback_json = ?, status = CASE WHEN status = 'initiated' THEN 'verifying' ELSE status END,
           ref_id = COALESCE(NULLIF(?, ''), ref_id)
       WHERE id = ? AND status IN ('initiated', 'verifying')`
    ).run(
      JSON.stringify(payload),
      String(payload.paymentRefId || payload.RefNum || payload.tracking_code || ''),
      txId
    );

    const gwRow = txRow.gateway_id
      ? (db.prepare(`SELECT * FROM payment_gateways WHERE id = ?`).get(txRow.gateway_id) as Record<string, any> | undefined)
      : (db.prepare(`SELECT * FROM payment_gateways WHERE provider_code = ? LIMIT 1`).get(providerSlug) as
          | Record<string, any>
          | undefined);
    if (!gwRow) {
      return { status: 'failed', orderNumber: txRow.order_number, txId, message: 'تنظیمات درگاه پرداخت یافت نشد.' };
    }

    const gw = hydratePaymentGatewayConfig(gwRow);
    const adapter = getPaymentAdapter(gw.provider_code);

    const verifyRes = await adapter.verifyCallback(gw, {
      orderId,
      orderNumber: String(txRow.order_number),
      resNum: String(txRow.res_num || ''),
      amountToman: Number(txRow.amount_toman),
      expectedAuthority: String(txRow.authority || ''),
      expectedBankRefNum: String(txRow.rrn || ''),
      callbackPayload: payload,
      createdAtIso: txRow.created_at,
    });

    if (verifyRes.outcome === 'verifying') {
      db.prepare(
        `UPDATE payment_transactions
         SET status = 'verifying', gateway_state = 'pending_inquiry',
             ref_id = COALESCE(NULLIF(?, ''), ref_id),
             error_message = ?, raw_verify_json = ?
         WHERE id = ?`
      ).run(verifyRes.refId || '', verifyRes.errorMessage || 'در انتظار استعلام نهایی', JSON.stringify(verifyRes.raw || {}), txId);
      return {
        status: 'verifying',
        orderNumber: txRow.order_number,
        refId: verifyRes.refId,
        txId,
        message: verifyRes.errorMessage || 'تراکنش در انتظار استعلام نهایی از درگاه بانکی است.',
      };
    }

    if (verifyRes.outcome === 'failed') {
      const failTx = db.transaction(() => {
        const res = callbacks.finalizeOrderSettlementTx(orderId, 'fail', txRow.authority, null, req.ip);
        db.prepare(
          `UPDATE payment_transactions SET status = 'failed', error_message = ?, raw_verify_json = ? WHERE id = ?`
        ).run(verifyRes.errorMessage || 'تراکنش تایید نشد', JSON.stringify(verifyRes.raw || {}), txId);
        return res;
      });
      failTx.immediate();
      return {
        status: 'failed',
        orderNumber: txRow.order_number,
        txId,
        message: verifyRes.errorMessage || 'پرداخت ناموفق بود یا توسط کاربر لغو شد.',
      };
    }

    // Verified by bank -> finalize atomically & bind seats
    try {
      const settleTx = db.transaction(() => {
        const sig = signPaymentReceipt(txRow.authority, orderId, Number(txRow.amount_toman), 'bank_approved');
        db.prepare(`UPDATE payment_transactions SET gateway_state = 'bank_approved', gateway_receipt_sig = ? WHERE id = ?`).run(
          sig,
          txId
        );
        const settled = callbacks.finalizeOrderSettlementTx(
          orderId,
          'success',
          txRow.authority,
          null,
          req.ip,
          verifyRes.refId
        );
        db.prepare(
          `UPDATE payment_transactions
           SET status = 'verified',
               ref_id = COALESCE(NULLIF(?, ''), ref_id),
               rrn = COALESCE(NULLIF(?, ''), rrn),
               trace_no = COALESCE(NULLIF(?, ''), trace_no),
               masked_pan = COALESCE(NULLIF(?, ''), masked_pan),
               hashed_pan = COALESCE(NULLIF(?, ''), hashed_pan),
               paid_amount_rial = COALESCE(?, paid_amount_rial),
               fee_toman = COALESCE(?, fee_toman),
               raw_verify_json = ?,
               error_message = '',
               verified_at = datetime('now')
           WHERE id = ?`
        ).run(
          verifyRes.refId || '',
          verifyRes.rrn || '',
          verifyRes.traceNo || '',
          verifyRes.maskedPan || '',
          verifyRes.hashedPan || '',
          verifyRes.paidAmountRial ?? tomanToRial(Number(txRow.amount_toman)),
          verifyRes.feeToman ?? 0,
          JSON.stringify(verifyRes.raw || {}),
          txId
        );
        return settled;
      });

      const settled = settleTx.immediate();
      return {
        status: 'paid',
        orderNumber: txRow.order_number,
        ticketNumber: settled?.order?.ticket_number || '',
        refId: settled?.refId || verifyRes.refId || '',
        txId,
        message: 'پرداخت با موفقیت تأیید و بلیت شما صادر شد.',
      };
    } catch (err: any) {
      // Handle seat conflict / capacity exhausted AFTER verified payment -> attempt immediate Reverse
      if ((err?.code === 'SEAT_CONFLICT' || err?.code === 'CAPACITY_EXHAUSTED') && err?.orderId) {
        let reversedOk = false;
        let reverseNote = '';
        if (adapter.capabilities.supportsReverse) {
          const revRes = await adapter.reverseTransaction(gw, String(txRow.authority || ''), verifyRes.refId || txRow.rrn);
          reversedOk = revRes.ok;
          reverseNote = revRes.message;
        }
        callbacks.cancelConflictedOrder(orderId, String(txRow.authority || ''), err.message);
        db.prepare(
          `UPDATE payment_transactions
           SET status = ?,
               ref_id = COALESCE(NULLIF(?, ''), ref_id),
               error_message = ?,
               reversed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE reversed_at END,
               raw_verify_json = ?
           WHERE id = ?`
        ).run(
          reversedOk ? 'reversed' : 'failed',
          verifyRes.refId || '',
          `${err.message}${reverseNote ? ` — ${reverseNote}` : ''}`,
          reversedOk ? 1 : 0,
          JSON.stringify(verifyRes.raw || {}),
          txId
        );
        return {
          status: reversedOk ? 'reversed' : 'failed',
          orderNumber: txRow.order_number,
          refId: verifyRes.refId,
          txId,
          message: reversedOk
            ? `تداخل صندلی هم‌زمان رخ داد و مبلغ با موفقیت به درگاه (${gw.name}) برگشت داده شد.`
            : `${err.message} — درگاه امکان برگشت خودکار نداشت؛ مبلغ جهت عودت ثبت شد.`,
        };
      }
      throw err;
    }
  } finally {
    inFlightTxVerifications.delete(txId);
  }
}

export async function reInquireTransactionById(
  txId: number,
  req: Request,
  callbacks: SettlementCallbacks
) {
  const txRow = db
    .prepare(
      `SELECT pt.*, o.order_number, o.user_id, o.rep_id, o.status as order_status, o.total_toman
       FROM payment_transactions pt JOIN orders o ON o.id = pt.order_id WHERE pt.id = ?`
    )
    .get(txId) as Record<string, any> | undefined;
  if (!txRow) throw new Error('تراکنش یافت نشد.');

  const savedCallback = (() => {
    try {
      return JSON.parse(String(txRow.raw_callback_json || '{}'));
    } catch {
      return {};
    }
  })();

  if (Object.keys(savedCallback).length > 0) {
    return processGatewayCallbackAndVerify(String(txRow.provider_code || ''), savedCallback, req, callbacks);
  }

  const gwRow = txRow.gateway_id
    ? (db.prepare(`SELECT * FROM payment_gateways WHERE id = ?`).get(txRow.gateway_id) as Record<string, any> | undefined)
    : undefined;
  if (!gwRow) throw new Error('درگاه تراکنش یافت نشد.');

  const gw = hydratePaymentGatewayConfig(gwRow);
  const adapter = getPaymentAdapter(gw.provider_code);
  const inq = await adapter.inquireTransaction(gw, String(txRow.authority || ''), String(txRow.rrn || txRow.ref_id || ''), Number(txRow.amount_toman));

  if (inq.status === 'paid_unverified' || inq.status === 'verified') {
    return processGatewayCallbackAndVerify(
      gw.provider_code,
      { Authority: txRow.authority, Status: 'OK', ref_num: txRow.rrn || txRow.ref_id, order_id: txRow.res_num },
      req,
      callbacks
    );
  }
  if (inq.status === 'reversed') {
    db.prepare(`UPDATE payment_transactions SET status = 'reversed', reversed_at = datetime('now'), error_message = ? WHERE id = ?`).run(
      inq.message,
      txId
    );
  } else if (inq.status === 'failed') {
    callbacks.cancelConflictedOrder(Number(txRow.order_id), String(txRow.authority || ''), inq.message);
  }
  return {
    status: inq.status,
    orderNumber: txRow.order_number,
    refId: inq.refId,
    txId,
    message: inq.message,
  };
}
