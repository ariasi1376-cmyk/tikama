import { normalizeIranMobile } from './auth.ts';
import { getSmsAdapter } from './connect/smsAdapters.ts';
import { dispatchRealSmsEvent } from './connect/service.ts';
import { hydrateSmsGatewayConfig } from './connect/types.ts';
import { queryContacts, splitNameParts } from './contactsService.ts';
import { db, writeAuditLog } from './db.ts';

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1BÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = '^{}\\[~]|€';

export function calculateSmsStats(text: string): {
  isUnicode: boolean;
  charCount: number;
  singleLimit: number;
  multipartLimit: number;
  segments: number;
  remainingInSegment: number;
} {
  const s = String(text || '');
  let isUnicode = false;
  let gsmUnits = 0;

  for (const ch of s) {
    if (GSM7_BASIC.includes(ch)) {
      gsmUnits += 1;
    } else if (GSM7_EXT.includes(ch)) {
      gsmUnits += 2;
    } else {
      isUnicode = true;
      break;
    }
  }

  const charCount = isUnicode ? Array.from(s).length : gsmUnits;
  const singleLimit = isUnicode ? 70 : 160;
  const multipartLimit = isUnicode ? 67 : 153;

  if (charCount === 0) {
    return { isUnicode, charCount: 0, singleLimit, multipartLimit, segments: 0, remainingInSegment: singleLimit };
  }

  const segments = charCount <= singleLimit ? 1 : Math.ceil(charCount / multipartLimit);
  const maxForCurrent = segments === 1 ? singleLimit : segments * multipartLimit;
  const remainingInSegment = Math.max(0, maxForCurrent - charCount);

  return {
    isUnicode,
    charCount,
    singleLimit,
    multipartLimit,
    segments,
    remainingInSegment,
  };
}

export function previewCampaignRecipients(input: {
  eventId: number;
  sessionIds?: number[];
  respectConsent?: boolean;
}) {
  const eventId = Number(input.eventId || 0);
  if (!eventId) {
    throw Object.assign(new Error('انتخاب رویداد الزامی است.'), { statusCode: 400 });
  }
  const ev = db.prepare(`SELECT id, title, city, venue_name FROM events WHERE id = ?`).get(eventId) as any;
  if (!ev) {
    throw Object.assign(new Error('رویداد انتخاب‌شده یافت نشد.'), { statusCode: 404 });
  }

  const cleanSessionIds = Array.from(
    new Set((Array.isArray(input.sessionIds) ? input.sessionIds.map(Number) : []).filter((n) => Number.isFinite(n) && n > 0))
  );

  const sessions = db
    .prepare(`SELECT id, title, jalali_date, start_time, status FROM event_sessions WHERE event_id = ? ORDER BY session_date ASC, start_time ASC`)
    .all(eventId) as any[];

  const validSessionIdSet = new Set(sessions.map((s) => Number(s.id)));
  const targetSessionIds = cleanSessionIds.filter((id) => validSessionIdSet.has(id));

  const allMatched = queryContacts({
    eventId,
    sessionIds: targetSessionIds,
    deduplicate: true,
    consentOnly: false,
    limit: 50000,
    offset: 0,
  });

  const respectConsent = input.respectConsent !== false;
  const eligible = allMatched.contacts.filter((c) => !respectConsent || Number(c.sms_consent) === 1);
  const skippedNoConsent = allMatched.contacts.filter((c) => respectConsent && Number(c.sms_consent) !== 1);

  return {
    event: ev,
    sessions,
    selectedSessionIds: targetSessionIds,
    rawRecordsCount: allMatched.filteredRecordCount,
    totalUniqueMatched: allMatched.totalCount,
    eligibleCount: eligible.length,
    skippedNoConsentCount: skippedNoConsent.length,
    recipientsPreview: eligible.slice(0, 500).map((c) => ({
      contact_id: c.id,
      full_name: c.full_name || `${c.first_name} ${c.last_name}`.trim() || 'مخاطب',
      first_name: c.first_name,
      last_name: c.last_name,
      mobile: c.mobile,
      sms_consent: Number(c.sms_consent),
      sessions: c.events.map((e) => ({
        session_id: e.session_id,
        session_title: e.session_title,
        jalali_date: e.jalali_date,
      })),
    })),
  };
}

function buildCampaignVars(params: {
  firstName: string;
  lastName: string;
  fullName: string;
  eventTitle: string;
  sessionTitle: string;
  sessionDate: string;
  customVars?: Record<string, string | number>;
}): Record<string, string | number> {
  return {
    first_name: params.firstName || 'مخاطب',
    last_name: params.lastName || '',
    full_name: params.fullName || 'مخاطب گرامی',
    customer_name: params.fullName || 'مخاطب گرامی',
    event_title: params.eventTitle || '',
    session_title: params.sessionTitle || '',
    session_date: params.sessionDate || '',
    ...(params.customVars || {}),
  };
}

export async function sendCampaignTestSms(
  input: {
    mobile: string;
    eventId?: number | null;
    sessionIds?: number[];
    gatewayId?: number | null;
    sendingType?: 'webservice' | 'pattern';
    patternCode?: string;
    patternParams?: Record<string, string | number>;
    messageBody?: string;
    senderNumber?: string;
  },
  actor: { id: number; full_name: string },
  ip = ''
) {
  const mobile = normalizeIranMobile(String(input.mobile || ''));
  if (!mobile) {
    throw Object.assign(new Error('شماره موبایل تست معتبر (۱۱ رقم با ۰۹) وارد کنید.'), { statusCode: 400 });
  }

  const sendingType = input.sendingType === 'pattern' ? 'pattern' : 'webservice';
  const patternCode = String(input.patternCode || '').trim();
  const messageBody = String(input.messageBody || '').trim();

  if (sendingType === 'pattern' && !patternCode) {
    throw Object.assign(new Error('کد پترن برای ارسال پترن الزامی است.'), { statusCode: 400 });
  }
  if (sendingType === 'webservice' && !messageBody) {
    throw Object.assign(new Error('متن پیامک نمی‌تواند خالی باشد.'), { statusCode: 400 });
  }

  let eventTitle = 'رویداد تیکاما';
  let sessionTitle = '';
  let sessionDate = '';
  if (input.eventId) {
    const ev = db.prepare(`SELECT title FROM events WHERE id = ?`).get(Number(input.eventId)) as { title?: string } | undefined;
    if (ev?.title) eventTitle = ev.title;
  }
  if (Array.isArray(input.sessionIds) && input.sessionIds.length > 0) {
    const s = db
      .prepare(`SELECT title, jalali_date FROM event_sessions WHERE id = ?`)
      .get(Number(input.sessionIds[0])) as { title?: string; jalali_date?: string } | undefined;
    if (s) {
      sessionTitle = s.title || '';
      sessionDate = s.jalali_date || '';
    }
  }

  const parts = splitNameParts(actor.full_name);
  const vars = buildCampaignVars({
    firstName: parts.firstName,
    lastName: parts.lastName,
    fullName: actor.full_name,
    eventTitle,
    sessionTitle,
    sessionDate,
    customVars: input.patternParams,
  });

  const res = await dispatchRealSmsEvent('bulk_campaign_test', mobile, vars, {
    gatewayId: input.gatewayId ? Number(input.gatewayId) : undefined,
    forceActive: true,
    sendingType,
    patternCodeOverride: patternCode || undefined,
    customMessage: messageBody || undefined,
    senderNumberOverride: String(input.senderNumber || '').trim() || undefined,
  });

  writeAuditLog(
    actor.id,
    actor.full_name,
    'sms_campaign_test_sent',
    'sms_gateway',
    input.gatewayId || 'default',
    { mobile, sendingType, ok: res.ok, status: res.status },
    ip
  );

  return res;
}

export function createAndEnqueueCampaign(
  input: {
    title?: string;
    eventId: number;
    sessionIds?: number[];
    gatewayId?: number | null;
    sendingType?: 'webservice' | 'pattern';
    patternCode?: string;
    patternParams?: Record<string, string | number>;
    messageBody?: string;
    senderNumber?: string;
    respectConsent?: boolean;
    confirmed?: boolean;
  },
  actor: { id: number; full_name: string },
  ip = ''
) {
  if (input.confirmed !== true) {
    throw Object.assign(new Error('تایید نهایی مدیر برای آغاز ارسال گروهی پیامک الزامی است.'), { statusCode: 400 });
  }

  const eventId = Number(input.eventId || 0);
  if (!eventId) {
    throw Object.assign(new Error('انتخاب رویداد الزامی است.'), { statusCode: 400 });
  }
  const ev = db.prepare(`SELECT id, title FROM events WHERE id = ?`).get(eventId) as { id: number; title: string } | undefined;
  if (!ev) {
    throw Object.assign(new Error('رویداد یافت نشد.'), { statusCode: 404 });
  }

  const sendingType: 'webservice' | 'pattern' = input.sendingType === 'pattern' ? 'pattern' : 'webservice';
  const patternCode = String(input.patternCode || '').trim();
  const messageBody = String(input.messageBody || '').trim();

  if (sendingType === 'pattern' && !patternCode) {
    throw Object.assign(new Error('کد پترن برای ارسال با الگو الزامی است.'), { statusCode: 400 });
  }
  if (sendingType === 'webservice' && !messageBody) {
    throw Object.assign(new Error('متن پیامک نمی‌تواند خالی باشد.'), { statusCode: 400 });
  }

  let gatewayId: number | null = input.gatewayId ? Number(input.gatewayId) : null;
  const gwRow = gatewayId
    ? (db.prepare(`SELECT id, name, is_active FROM sms_gateways WHERE id = ?`).get(gatewayId) as any)
    : (db.prepare(`SELECT id, name, is_active FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1`).get() as any);

  if (!gwRow) {
    throw Object.assign(new Error('هیچ پنل پیامکی فعالی در تنظیمات یافت نشد. ابتدا پنل پیامک را تنظیم کنید.'), { statusCode: 400 });
  }
  if (gatewayId && !gwRow.is_active) {
    throw Object.assign(new Error(`پنل پیامکی «${gwRow.name}» غیرفعال است.`), { statusCode: 400 });
  }
  gatewayId = Number(gwRow.id);

  const cleanSessionIds = Array.from(
    new Set((Array.isArray(input.sessionIds) ? input.sessionIds.map(Number) : []).filter((n) => Number.isFinite(n) && n > 0))
  );
  const validSessions = db
    .prepare(`SELECT id, title, jalali_date FROM event_sessions WHERE event_id = ?`)
    .all(eventId) as { id: number; title: string; jalali_date: string }[];
  const validSet = new Set(validSessions.map((s) => Number(s.id)));
  const targetSessionIds = cleanSessionIds.filter((id) => validSet.has(id));

  const matched = queryContacts({
    eventId,
    sessionIds: targetSessionIds,
    deduplicate: true,
    consentOnly: false,
    limit: 50000,
    offset: 0,
  });

  if (matched.contacts.length === 0) {
    throw Object.assign(new Error('هیچ مخاطبی برای این رویداد / سانس‌های انتخاب‌شده یافت نشد.'), { statusCode: 400 });
  }

  const respectConsent = input.respectConsent !== false;
  const title =
    String(input.title || '').trim() ||
    `ارسال به مخاطبان «${ev.title}» (${targetSessionIds.length > 0 ? `${targetSessionIds.length} سانس` : 'همه سانس‌ها'})`;

  let campaignId = 0;

  const tx = db.transaction(() => {
    const insCamp = db
      .prepare(
        `INSERT INTO sms_campaigns (
          title, event_id, session_ids_json, gateway_id, sending_type, pattern_code, pattern_params_json,
          message_body, sender_number, total_recipients, queued_count, skipped_count, status,
          created_by_user_id, confirmed_by_user_id, confirmed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 'queued', ?, ?, datetime('now'))`
      )
      .run(
        title,
        eventId,
        JSON.stringify(targetSessionIds),
        gatewayId,
        sendingType,
        patternCode,
        JSON.stringify(input.patternParams || {}),
        messageBody,
        String(input.senderNumber || '').trim(),
        actor.id,
        actor.id
      );
    campaignId = Number(insCamp.lastInsertRowid);

    const insRec = db.prepare(
      `INSERT OR IGNORE INTO sms_campaign_recipients (
        campaign_id, contact_id, mobile, full_name, event_id, session_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    let totalInserted = 0;
    let queuedCount = 0;
    let skippedCount = 0;

    for (const c of matched.contacts) {
      const mobile = normalizeIranMobile(c.mobile);
      if (!mobile) continue;
      const firstEv = c.events[0];
      const recStatus = respectConsent && Number(c.sms_consent) !== 1 ? 'skipped_no_consent' : 'queued';
      const info = insRec.run(
        campaignId,
        c.id,
        mobile,
        c.full_name || `${c.first_name} ${c.last_name}`.trim(),
        firstEv?.event_id || eventId,
        firstEv?.session_id || (targetSessionIds[0] || null),
        recStatus
      );
      if (info.changes > 0) {
        totalInserted += 1;
        if (recStatus === 'queued') queuedCount += 1;
        else skippedCount += 1;
      }
    }

    if (queuedCount === 0) {
      throw Object.assign(new Error('تمامی مخاطبان انتخاب‌شده فاقد مجوز دریافت پیامک تبلیغاتی هستند.'), { statusCode: 400 });
    }

    db.prepare(
      `UPDATE sms_campaigns SET total_recipients = ?, queued_count = ?, skipped_count = ? WHERE id = ?`
    ).run(totalInserted, queuedCount, skippedCount, campaignId);

    writeAuditLog(
      actor.id,
      actor.full_name,
      'sms_campaign_started',
      'sms_campaign',
      campaignId,
      { eventId, sessionIds: targetSessionIds, totalRecipients: totalInserted, queuedCount, skippedCount, sendingType },
      ip
    );
  });

  tx.immediate();

  scheduleCampaignWorker(25);
  return getCampaignDetail(campaignId);
}

export function recomputeCampaignCounters(campaignId: number) {
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status IN ('queued', 'sending') THEN 1 ELSE 0 END) as queued_c,
         SUM(CASE WHEN status IN ('sent', 'delivered') THEN 1 ELSE 0 END) as sent_c,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered_c,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_c,
         SUM(CASE WHEN status = 'skipped_no_consent' THEN 1 ELSE 0 END) as skipped_c
       FROM sms_campaign_recipients WHERE campaign_id = ?`
    )
    .get(campaignId) as any;

  db.prepare(
    `UPDATE sms_campaigns
     SET total_recipients = ?,
         queued_count = ?,
         sent_count = ?,
         delivered_count = ?,
         failed_count = ?,
         skipped_count = ?
     WHERE id = ?`
  ).run(
    Number(counts?.total || 0),
    Number(counts?.queued_c || 0),
    Number(counts?.sent_c || 0),
    Number(counts?.delivered_c || 0),
    Number(counts?.failed_c || 0),
    Number(counts?.skipped_c || 0),
    campaignId
  );
}

function isCreditFailure(respText: string, chargeUrl?: string): boolean {
  if (chargeUrl) return true;
  const t = String(respText || '').toLowerCase();
  return t.includes('اعتبار') || t.includes('credit') || t.includes('balance') || t.includes('موجودی');
}

function isDeliveredStatusText(raw: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return false;
  return (
    s === 'delivered' ||
    s === '10' ||
    s === '1' ||
    s.includes('رسیده') ||
    s.includes('تحویل') ||
    s.includes('delivered')
  );
}

function isFailedDeliveryText(raw: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return false;
  return s === 'failed' || s === 'undelivered' || s === 'blacklisted' || s.includes('نرسیده') || s.includes('بلک');
}

let workerTimer: ReturnType<typeof setTimeout> | null = null;
let workerRunning = false;

export function scheduleCampaignWorker(delayMs = 50) {
  if (workerTimer) return;
  workerTimer = setTimeout(() => {
    workerTimer = null;
    processCampaignQueueLoop().catch(() => {});
  }, Math.max(10, delayMs));
}

async function processCampaignQueueLoop(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;
  try {
    // Re-activate rate-limit paused campaigns whose cooldown has elapsed
    db.prepare(
      `UPDATE sms_campaigns
       SET status = 'running', next_retry_at = NULL
       WHERE status = 'paused_rate_limit' AND (next_retry_at IS NULL OR next_retry_at <= datetime('now'))`
    ).run();

    const campaign = db
      .prepare(
        `SELECT c.*, e.title as event_title
         FROM sms_campaigns c
         LEFT JOIN events e ON e.id = c.event_id
         WHERE c.status IN ('running', 'queued')
         ORDER BY CASE WHEN c.status = 'running' THEN 0 ELSE 1 END, c.id ASC
         LIMIT 1`
      )
      .get() as any;

    if (!campaign) {
      // Check if any rate-limited campaign is waiting
      const waiting = db
        .prepare(`SELECT next_retry_at FROM sms_campaigns WHERE status = 'paused_rate_limit' ORDER BY next_retry_at ASC LIMIT 1`)
        .get() as { next_retry_at?: string } | undefined;
      if (waiting?.next_retry_at) {
        const waitMs = Math.max(1000, Math.min(60000, new Date(waiting.next_retry_at + 'Z').getTime() - Date.now()));
        scheduleCampaignWorker(waitMs);
      }
      return;
    }

    const campaignId = Number(campaign.id);
    if (campaign.status === 'queued') {
      db.prepare(`UPDATE sms_campaigns SET status = 'running', started_at = COALESCE(started_at, datetime('now')) WHERE id = ?`).run(campaignId);
    }

    // Recover any stale 'sending' items back to 'queued' if crashed mid-tick
    db.prepare(`UPDATE sms_campaign_recipients SET status = 'queued' WHERE campaign_id = ? AND status = 'sending'`).run(campaignId);

    const batch = db
      .prepare(
        `SELECT r.*, c.first_name, c.last_name,
                s.title as session_title, s.jalali_date as session_jalali
         FROM sms_campaign_recipients r
         LEFT JOIN contacts c ON c.id = r.contact_id
         LEFT JOIN event_sessions s ON s.id = r.session_id
         WHERE r.campaign_id = ? AND r.status = 'queued'
         ORDER BY r.id ASC
         LIMIT 5`
      )
      .all(campaignId) as any[];

    if (batch.length === 0) {
      recomputeCampaignCounters(campaignId);
      const fresh = db.prepare(`SELECT sent_count, delivered_count, failed_count FROM sms_campaigns WHERE id = ?`).get(campaignId) as any;
      const finalStatus =
        Number(fresh?.sent_count || 0) === 0 && Number(fresh?.delivered_count || 0) === 0 && Number(fresh?.failed_count || 0) > 0
          ? 'failed'
          : 'completed';
      db.prepare(`UPDATE sms_campaigns SET status = ?, completed_at = datetime('now') WHERE id = ?`).run(finalStatus, campaignId);
      scheduleCampaignWorker(50);
      return;
    }

    const patternParams = (() => {
      try {
        return JSON.parse(campaign.pattern_params_json || '{}');
      } catch {
        return {};
      }
    })();

    let pausedThisTick = false;

    for (const rec of batch) {
      const currentCamp = db.prepare(`SELECT status FROM sms_campaigns WHERE id = ?`).get(campaignId) as { status: string } | undefined;
      if (!currentCamp || currentCamp.status === 'cancelled' || currentCamp.status === 'paused_credit' || currentCamp.status === 'paused_rate_limit') {
        pausedThisTick = true;
        break;
      }

      db.prepare(`UPDATE sms_campaign_recipients SET status = 'sending', attempts = attempts + 1 WHERE id = ?`).run(rec.id);

      const parts = splitNameParts(rec.full_name, rec.first_name, rec.last_name);
      const vars = buildCampaignVars({
        firstName: parts.firstName,
        lastName: parts.lastName,
        fullName: parts.fullName || rec.full_name,
        eventTitle: campaign.event_title || '',
        sessionTitle: rec.session_title || '',
        sessionDate: rec.session_jalali || '',
        customVars: patternParams,
      });

      const sendRes = await dispatchRealSmsEvent('bulk_campaign', rec.mobile, vars, {
        gatewayId: campaign.gateway_id ? Number(campaign.gateway_id) : undefined,
        forceActive: true,
        sendingType: campaign.sending_type === 'pattern' ? 'pattern' : 'webservice',
        patternCodeOverride: campaign.pattern_code || undefined,
        customMessage: campaign.message_body || undefined,
        senderNumberOverride: campaign.sender_number || undefined,
      });

      if (sendRes.retryAfterSeconds && sendRes.retryAfterSeconds > 0 && !sendRes.ok) {
        const retrySec = Math.max(2, Math.min(300, Number(sendRes.retryAfterSeconds)));
        db.prepare(`UPDATE sms_campaign_recipients SET status = 'queued', error_message = ? WHERE id = ?`).run(
          sendRes.providerResponse || 'محدودیت نرخ ارسال (429)',
          rec.id
        );
        db.prepare(
          `UPDATE sms_campaigns
           SET status = 'paused_rate_limit',
               last_error = ?,
               next_retry_at = datetime('now', '+' || ? || ' seconds')
           WHERE id = ?`
        ).run(sendRes.providerResponse || `محدودیت نرخ ارسال؛ تلاش مجدد تا ${retrySec} ثانیه دیگر`, retrySec, campaignId);
        recomputeCampaignCounters(campaignId);
        pausedThisTick = true;
        scheduleCampaignWorker(retrySec * 1000);
        break;
      }

      if (!sendRes.ok && isCreditFailure(sendRes.providerResponse, sendRes.chargeUrl)) {
        db.prepare(`UPDATE sms_campaign_recipients SET status = 'queued', error_message = ? WHERE id = ?`).run(
          sendRes.providerResponse || 'کمبود اعتبار پنل پیامک',
          rec.id
        );
        db.prepare(
          `UPDATE sms_campaigns SET status = 'paused_credit', last_error = ?, charge_url = ? WHERE id = ?`
        ).run(sendRes.providerResponse || 'اعتبار پنل پیامک کافی نیست.', sendRes.chargeUrl || '', campaignId);
        recomputeCampaignCounters(campaignId);
        pausedThisTick = true;
        break;
      }

      if (sendRes.status === 'failed' || !sendRes.ok) {
        db.prepare(
          `UPDATE sms_campaign_recipients
           SET status = 'failed', sms_log_id = ?, error_message = ?
           WHERE id = ?`
        ).run(sendRes.logId || null, sendRes.providerResponse || 'خطا در ارسال پیامک', rec.id);
      } else {
        const logRow = sendRes.logId
          ? (db.prepare(`SELECT provider_message_id, bulk_id, delivery_status FROM sms_logs WHERE id = ?`).get(sendRes.logId) as any)
          : null;
        const msgId = sendRes.providerMessageId || logRow?.provider_message_id || '';
        const bulkId = logRow?.bulk_id || '';
        const dlv = logRow?.delivery_status || (sendRes.status === 'sent' ? 'sent' : 'queued');
        const nextStatus = isDeliveredStatusText(dlv) ? 'delivered' : 'sent';
        db.prepare(
          `UPDATE sms_campaign_recipients
           SET status = ?,
               sms_log_id = ?,
               provider_message_id = ?,
               bulk_id = ?,
               delivery_status = ?,
               error_message = ?,
               sent_at = datetime('now'),
               delivered_at = CASE WHEN ? = 'delivered' THEN datetime('now') ELSE delivered_at END
           WHERE id = ?`
        ).run(
          nextStatus,
          sendRes.logId || null,
          msgId,
          bulkId,
          dlv,
          sendRes.liveSent ? '' : sendRes.providerResponse || '',
          nextStatus,
          rec.id
        );
      }

      recomputeCampaignCounters(campaignId);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    if (!pausedThisTick) {
      const remaining = (
        db.prepare(`SELECT COUNT(*) as c FROM sms_campaign_recipients WHERE campaign_id = ? AND status = 'queued'`).get(campaignId) as { c: number }
      ).c;
      if (remaining === 0) {
        recomputeCampaignCounters(campaignId);
        const fresh = db.prepare(`SELECT sent_count, delivered_count, failed_count FROM sms_campaigns WHERE id = ?`).get(campaignId) as any;
        const finalStatus =
          Number(fresh?.sent_count || 0) === 0 && Number(fresh?.delivered_count || 0) === 0 && Number(fresh?.failed_count || 0) > 0
            ? 'failed'
            : 'completed';
        db.prepare(`UPDATE sms_campaigns SET status = ?, completed_at = datetime('now') WHERE id = ?`).run(finalStatus, campaignId);
      }
      scheduleCampaignWorker(40);
    }
  } finally {
    workerRunning = false;
  }
}

export function initSmsCampaignWorker() {
  const pending = db
    .prepare(`SELECT COUNT(*) as c FROM sms_campaigns WHERE status IN ('queued', 'running', 'paused_rate_limit')`)
    .get() as { c: number };
  if (pending.c > 0) {
    scheduleCampaignWorker(200);
  }
}

export function listCampaigns(limit = 50) {
  return db
    .prepare(
      `SELECT c.*, e.title as event_title, sg.name as gateway_name, sg.provider_code as gateway_provider
       FROM sms_campaigns c
       LEFT JOIN events e ON e.id = c.event_id
       LEFT JOIN sms_gateways sg ON sg.id = c.gateway_id
       ORDER BY c.id DESC
       LIMIT ?`
    )
    .all(limit);
}

export function getCampaignDetail(campaignId: number) {
  const campaign = db
    .prepare(
      `SELECT c.*, e.title as event_title, sg.name as gateway_name, sg.provider_code as gateway_provider
       FROM sms_campaigns c
       LEFT JOIN events e ON e.id = c.event_id
       LEFT JOIN sms_gateways sg ON sg.id = c.gateway_id
       WHERE c.id = ?`
    )
    .get(campaignId) as any;
  if (!campaign) return null;

  const recipients = db
    .prepare(
      `SELECT r.*, sl.provider_response, sl.sending_type as log_sending_type
       FROM sms_campaign_recipients r
       LEFT JOIN sms_logs sl ON sl.id = r.sms_log_id
       WHERE r.campaign_id = ?
       ORDER BY r.id ASC
       LIMIT 1000`
    )
    .all(campaignId);

  return { campaign, recipients };
}

export function updateCampaignControl(campaignId: number, action: 'resume' | 'cancel', actor: { id: number; full_name: string }, ip = '') {
  const camp = db.prepare(`SELECT * FROM sms_campaigns WHERE id = ?`).get(campaignId) as any;
  if (!camp) throw Object.assign(new Error('کمپین پیامکی یافت نشد.'), { statusCode: 404 });

  if (action === 'cancel') {
    db.prepare(`UPDATE sms_campaigns SET status = 'cancelled', completed_at = datetime('now') WHERE id = ?`).run(campaignId);
    writeAuditLog(actor.id, actor.full_name, 'sms_campaign_cancelled', 'sms_campaign', campaignId, {}, ip);
  } else if (action === 'resume') {
    db.prepare(`UPDATE sms_campaigns SET status = 'queued', next_retry_at = NULL, last_error = '' WHERE id = ?`).run(campaignId);
    writeAuditLog(actor.id, actor.full_name, 'sms_campaign_resumed', 'sms_campaign', campaignId, {}, ip);
    scheduleCampaignWorker(20);
  }
  return getCampaignDetail(campaignId);
}

export async function refreshCampaignDeliveryStatuses(campaignId: number) {
  const camp = db.prepare(`SELECT * FROM sms_campaigns WHERE id = ?`).get(campaignId) as any;
  if (!camp) throw Object.assign(new Error('کمپین یافت نشد.'), { statusCode: 404 });
  if (!camp.gateway_id) {
    return { updatedCount: 0, message: 'برای این کمپین پنل پیامک ثبت نشده است.', detail: getCampaignDetail(campaignId) };
  }
  const gwRow = db.prepare(`SELECT * FROM sms_gateways WHERE id = ?`).get(camp.gateway_id) as Record<string, any> | undefined;
  if (!gwRow) {
    return { updatedCount: 0, message: 'تنظیمات پنل پیامک یافت نشد.', detail: getCampaignDetail(campaignId) };
  }
  const gw = hydrateSmsGatewayConfig(gwRow);
  const adapter = getSmsAdapter(gw.provider_code);
  if (!adapter.capabilities.supportsDeliveryStatus || !adapter.hasRequiredCredentials(gw)) {
    return {
      updatedCount: 0,
      message: `پنل «${gw.name}» از استعلام لحظه‌ای وضعیت تحویل پشتیبانی نمی‌کند یا اعتبارنامه آن کامل نیست.`,
      detail: getCampaignDetail(campaignId),
    };
  }

  const targets = db
    .prepare(
      `SELECT * FROM sms_campaign_recipients
       WHERE campaign_id = ? AND status = 'sent' AND (COALESCE(provider_message_id, '') != '' OR COALESCE(bulk_id, '') != '')
       LIMIT 100`
    )
    .all(campaignId) as any[];

  let updatedCount = 0;
  for (const rec of targets) {
    try {
      const res = await adapter.getDeliveryStatus(gw, String(rec.provider_message_id || ''), String(rec.bulk_id || ''));
      if (res.ok && res.deliveryStatus) {
        updatedCount += 1;
        const delivered = isDeliveredStatusText(res.deliveryStatus);
        const failed = isFailedDeliveryText(res.deliveryStatus);
        const nextStatus = delivered ? 'delivered' : failed ? 'failed' : 'sent';
        db.prepare(
          `UPDATE sms_campaign_recipients
           SET delivery_status = ?,
               status = ?,
               delivered_at = CASE WHEN ? = 'delivered' THEN COALESCE(delivered_at, datetime('now')) ELSE delivered_at END
           WHERE id = ?`
        ).run(res.deliveryStatus, nextStatus, nextStatus, rec.id);
        if (rec.sms_log_id) {
          db.prepare(`UPDATE sms_logs SET delivery_status = ? WHERE id = ?`).run(res.deliveryStatus, rec.sms_log_id);
        }
      }
    } catch {
      // continue next recipient cleanly
    }
  }

  recomputeCampaignCounters(campaignId);
  return {
    updatedCount,
    message: updatedCount > 0 ? `وضعیت تحویل ${updatedCount} پیامک از پنل پیامکی استعلام و به‌روزرسانی شد.` : 'تغییر جدیدی در وضعیت تحویل گزارش نشد.',
    detail: getCampaignDetail(campaignId),
  };
}
