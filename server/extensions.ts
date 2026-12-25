import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import {
  type AuthUser,
  generateSecureQrToken,
  generateTicketNumberQrToken,
  hasSellerSectionAccess,
  normalizeDigitsToAscii,
  normalizeIranMobile,
  requireAuth,
  requireSuperAdmin,
  type SellerPanelSection,
} from './auth.ts';
import { upsertContactAndLink } from './contactsService.ts';
import {
  attachTagsToSessions,
  buildSeatsFromHallMapLayout,
  buildVenueSnapshot,
  db,
  decryptSecret,
  type EventPricingRules,
  extractCoordsFromNeshanUrl,
  extractRealSeatsFromHallMap,
  generateSeatsForSession,
  generateUnique8DigitTicketNumber,
  generateUniqueSupportTicketCode,
  getEventPricingRules,
  getSessionTags,
  getSystemSettingsMap,
  type HallMapSectionSpec,
  instantiateSessionSeatsFromSnapshot,
  normalizeCoordinate,
  normalizeSaleTimestampTehran,
  normalizeSessionControls,
  normalizeStageGeometry,
  normalizeTagColor,
  PRIVATE_SUPPORT_UPLOADS_DIR,
  purgeConfirmedDemoData,
  resolveSafeNeshanUrl,
  sanitizeHttpUrl,
  syncFutureSessionPricesForEvent,
  syncPermanentSeatLocksForEvent,
  syncSessionTags,
  toJalaliDate,
  writeAuditLog,
} from './db.ts';
import { formatJalaliSessionDate, gregorianToJalali, JALALI_MONTH_NAMES_FA, toPersianDigits } from './jalali.ts';
import { buildTicketsPdfBuffer, getEffectiveTicketTemplate, type PdfTicketPayload } from './pdfTicket.ts';
import { buildCpanelInstallerZip, INSTALLER_ZIP_PATH } from './cpanelBuilder.ts';
import { sanitizeRichHtml, sanitizeTextAppearanceStyle, stripHtmlToPlainText } from './htmlSanitizer.ts';
import { dispatchRealSmsEvent } from './connect/service.ts';
import { computeEventVerifiedBuyerMap, getUsersLoyaltyMap } from './engagementService.ts';
import {
  attachSessionFillStats,
  isEventSlugTaken,
  normalizeCustomSlug,
  recordEventSlugRedirect,
  resolveUniqueEventSlug,
  syncEventHeroBanner,
  validateCustomSlug,
} from './slugAndBanner.ts';

// Helper: parse session date + HH:mm in Asia/Tehran (+03:30) to epoch ms
// Note: Iran permanently abolished DST in 2022, so Asia/Tehran is fixed UTC+03:30.
export function parseTehranDateTimeMs(dateYmd: string, timeHHmm: string): number | null {
  if (!dateYmd || !timeHHmm) return null;
  const normalizeDigits = (s: string) =>
    String(s)
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .trim();
  const dRaw = normalizeDigits(dateYmd).replace(/\//g, '-');
  const tRaw = normalizeDigits(timeHHmm);
  const dMatch = dRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const tMatch = tRaw.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!dMatch || !tMatch) return null;
  const yyyy = dMatch[1];
  const mm = dMatch[2].padStart(2, '0');
  const dd = dMatch[3].padStart(2, '0');
  const hh = tMatch[1].padStart(2, '0');
  const mi = tMatch[2].padStart(2, '0');
  const ss = (tMatch[3] || '00').padStart(2, '0');
  const parsed = new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

export function isSessionStartedTehran(
  session: { session_date?: string | null; start_time?: string | null },
  nowMs: number = Date.now()
): boolean {
  const startMs = parseTehranDateTimeMs(String(session.session_date || ''), String(session.start_time || ''));
  return startMs !== null && nowMs >= startMs;
}

export function parseSaleTimestampMs(raw?: string | null): number {
  if (!raw || !String(raw).trim()) return NaN;
  const s = normalizeDigitsToAscii(String(raw)).trim();
  if (!s || s.startsWith('0000-00-00')) return NaN;
  // If timezone offset or trailing Z exists, parse directly; otherwise interpret as Asia/Tehran (+03:30)
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    return new Date(s).getTime();
  }
  const isoLike = s.replace(/\//g, '-').replace(' ', 'T');
  const m = isoLike.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (m) {
    const yyyy = m[1];
    const mm = m[2].padStart(2, '0');
    const dd = m[3].padStart(2, '0');
    const hh = (m[4] || '00').padStart(2, '0');
    const mi = (m[5] || '00').padStart(2, '0');
    const ss = (m[6] || '00').padStart(2, '0');
    return new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`).getTime();
  }
  return new Date(`${isoLike}+03:30`).getTime();
}

export function computeSessionEndMs(
  session: { session_date: string; start_time: string; end_time?: string | null },
  durationMinutes = 120
): number | null {
  const startMs = parseTehranDateTimeMs(session.session_date, session.start_time);
  if (session.end_time && String(session.end_time).trim()) {
    const endMs = parseTehranDateTimeMs(session.session_date, String(session.end_time).trim());
    if (endMs !== null) {
      if (startMs !== null && endMs <= startMs) {
        return endMs + 24 * 60 * 60 * 1000;
      }
      return endMs;
    }
  }
  if (startMs !== null) {
    return startMs + Math.max(30, Number(durationMinutes || 120)) * 60 * 1000;
  }
  return null;
}

/**
 * Authoritative server-side synchronization of event archive state from real session schedules.
 * - archive_override = 'archived' -> always archived (manual Super Admin lock)
 * - archive_override = 'active'   -> always active (manual Super Admin override)
 * - archive_override = 'auto'     -> archived ONLY when ALL non-cancelled sessions have ended
 *   (if any upcoming session exists, the event MUST remain active and NOT enter archive early).
 */
export function syncEventArchiveStates(targetEventId?: number) {
  const nowMs = Date.now();
  const events = (
    targetEventId
      ? db
          .prepare(
            `SELECT id, sale_status, is_archived, COALESCE(archive_override, 'auto') as archive_override,
                    archived_at, end_date, duration_minutes
             FROM events WHERE id = ?`
          )
          .all(targetEventId)
      : db
          .prepare(
            `SELECT id, sale_status, is_archived, COALESCE(archive_override, 'auto') as archive_override,
                    archived_at, end_date, duration_minutes
             FROM events WHERE sale_status != 'draft'`
          )
          .all()
  ) as {
    id: number;
    sale_status: string;
    is_archived: number;
    archive_override: string;
    archived_at: string | null;
    end_date: string | null;
    duration_minutes: number | null;
  }[];

  if (events.length === 0) return;

  const sessionsStmt = db.prepare(
    `SELECT id, session_date, start_time, end_time, jalali_date, status
     FROM event_sessions
     WHERE event_id = ?
     ORDER BY session_date ASC, start_time ASC`
  );
  const updateStmt = db.prepare(
    `UPDATE events SET is_archived = ?, archived_at = ?, sale_status = ? WHERE id = ?`
  );

  const syncTx = db.transaction(() => {
    for (const ev of events) {
      if (ev.sale_status === 'draft') continue;
      const override = ev.archive_override === 'archived' || ev.archive_override === 'active' ? ev.archive_override : 'auto';
      const sessions = sessionsStmt.all(ev.id) as {
        id: number;
        session_date: string;
        start_time: string;
        end_time: string | null;
        jalali_date: string;
        status: string;
      }[];

      const relevantSessions = sessions.filter((s) => s.status !== 'cancelled');
      const evalSessions = relevantSessions.length > 0 ? relevantSessions : sessions;

      let maxEndMs: number | null = null;
      let hasFutureSession = false;

      for (const s of evalSessions) {
        const endMs = computeSessionEndMs(s, Number(ev.duration_minutes || 120));
        if (endMs !== null) {
          if (maxEndMs === null || endMs > maxEndMs) maxEndMs = endMs;
          if (endMs > nowMs) hasFutureSession = true;
        }
      }

      let shouldArchive = false;
      let computedArchivedAt = ev.archived_at || '';

      if (override === 'archived') {
        shouldArchive = true;
        if (!computedArchivedAt) {
          computedArchivedAt = maxEndMs ? new Date(maxEndMs).toISOString() : new Date(nowMs).toISOString();
        }
      } else if (override === 'active') {
        shouldArchive = false;
        computedArchivedAt = '';
      } else {
        // Automatic calculation strictly from real session schedule
        if (evalSessions.length > 0) {
          shouldArchive = !hasFutureSession && maxEndMs !== null && maxEndMs <= nowMs;
          computedArchivedAt = shouldArchive && maxEndMs ? new Date(maxEndMs).toISOString() : '';
        } else {
          // No sessions defined: only archive if explicitly ended or end_date has passed
          const endOfDayMs = ev.end_date ? parseTehranDateTimeMs(ev.end_date, '23:59') : null;
          shouldArchive = ev.sale_status === 'ended' || (endOfDayMs !== null && endOfDayMs < nowMs);
          computedArchivedAt = shouldArchive
            ? ev.archived_at || (endOfDayMs ? new Date(endOfDayMs).toISOString() : new Date(nowMs).toISOString())
            : '';
        }
      }

      const nextArchivedInt = shouldArchive ? 1 : 0;
      let nextSaleStatus = ev.sale_status;
      if (shouldArchive && (ev.sale_status === 'on_sale' || ev.sale_status === 'sold_out')) {
        nextSaleStatus = 'ended';
      } else if (!shouldArchive && ev.sale_status === 'ended') {
        nextSaleStatus = 'on_sale';
      }

      if (
        Number(ev.is_archived || 0) !== nextArchivedInt ||
        String(ev.archived_at || '') !== computedArchivedAt ||
        ev.sale_status !== nextSaleStatus
      ) {
        updateStmt.run(nextArchivedInt, computedArchivedAt, nextSaleStatus, ev.id);
      }
    }
  });
  syncTx();
}

export interface SessionAvailabilityInfo {
  effective_status: 'on_sale' | 'scheduled' | 'sold_out' | 'sales_closed_cutoff' | 'sales_closed' | 'paused' | 'cancelled' | 'reps_only' | 'draft';
  can_buy: boolean;
  reason: string;
  remaining_capacity: number;
  seconds_until_sale: number;
  remaining_ms: number;
  sale_starts_at_ms: number | null;
  session_start_ms: number | null;
  has_started: boolean;
  cutoff_at_iso: string | null;
  server_now_iso: string;
  server_now_ms: number;
  rep_allowed?: boolean;
  online_allowed?: boolean;
}

// Authoritative server-side evaluator strictly separating Access Status, Rep Access, and Online Sale Timing
export function evaluateSessionAvailability(
  session: {
    id: number;
    session_date: string;
    start_time: string;
    capacity: number;
    sold_count: number;
    guest_count?: number;
    sale_type?: string;
    sale_starts_at?: string | null;
    sale_ends_at?: string | null;
    allow_late_rep_sale?: number;
    access_status?: string;
    rep_access_enabled?: number;
    online_sale_status?: string;
    timer_enabled?: number;
    status: string;
  },
  caller?: AuthUser | null,
  options?: { channel?: 'online' | 'rep' | 'admin' }
): SessionAvailabilityInfo {
  const settings = getSystemSettingsMap();
  const cutoffMinutes = Math.max(0, Number(settings.cutoff_minutes ?? 20));
  const nowMs = Date.now();
  const serverNowIso = new Date(nowMs).toISOString();

  // Calculate true remaining capacity directly from DB
  let remaining = 0;
  if ((session.sale_type || 'seated') === 'seated') {
    const stats = db
      .prepare(
        `SELECT
           COUNT(*) as total_seats,
           SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as avail_seats
         FROM hall_seats
         WHERE session_id = ?`
      )
      .get(session.id) as {
      total_seats: number;
      avail_seats: number | null;
    };
    const totalSeats = Number(stats?.total_seats || 0);
    const availSeats = Number(stats?.avail_seats || 0);
    remaining = totalSeats > 0 ? availSeats : Math.max(0, session.capacity - session.sold_count - (session.guest_count || 0));
  } else {
    remaining = Math.max(0, session.capacity - session.sold_count - (session.guest_count || 0));
  }

  const startMs = parseTehranDateTimeMs(session.session_date, session.start_time);
  const hasStarted = startMs !== null && nowMs >= startMs;
  const cutoffMs = startMs ? startMs - cutoffMinutes * 60 * 1000 : null;
  const cutoffAtIso = cutoffMs ? new Date(cutoffMs).toISOString() : null;

  const accessStatus = String(session.access_status || 'public');
  const repEnabled = session.rep_access_enabled !== undefined ? Boolean(Number(session.rep_access_enabled)) : true;
  const onlineStatus = String(session.online_sale_status || 'active');
  const saleStartMs = parseSaleTimestampMs(session.sale_starts_at);
  const saleStartsAtMs = !Number.isNaN(saleStartMs) ? saleStartMs : null;
  const hasFutureSaleStart = saleStartsAtMs !== null && nowMs < saleStartsAtMs;
  const remainingMs = hasFutureSaleStart ? Math.max(0, saleStartsAtMs! - nowMs) : 0;
  const futureSeconds = hasFutureSaleStart ? Math.max(1, Math.ceil(remainingMs / 1000)) : 0;

  const timeMeta = {
    remaining_ms: remainingMs,
    sale_starts_at_ms: saleStartsAtMs,
    session_start_ms: startMs,
    has_started: hasStarted,
    cutoff_at_iso: cutoffAtIso,
    server_now_iso: serverNowIso,
    server_now_ms: nowMs,
  };

  if (session.status === 'cancelled') {
    return {
      effective_status: 'cancelled',
      can_buy: false,
      reason: 'این سانس لغو شده است.',
      remaining_capacity: 0,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: false,
      online_allowed: false,
    };
  }

  const effectiveChannel =
    options?.channel ||
    (caller?.role === 'sales_rep' ? 'rep' : caller?.role === 'super_admin' ? 'admin' : 'online');

  // Reopen/update sold_out flag cleanly without overriding paused/disabled/scheduled
  if (remaining <= 0) {
    if (onlineStatus === 'active' || session.status === 'on_sale') {
      db.prepare(`UPDATE event_sessions SET status = 'sold_out', online_sale_status = CASE WHEN online_sale_status = 'active' THEN 'sold_out' ELSE online_sale_status END WHERE id = ?`).run(session.id);
    }
  } else if (onlineStatus === 'sold_out' || session.status === 'sold_out') {
    db.prepare(`UPDATE event_sessions SET status = 'on_sale', online_sale_status = CASE WHEN online_sale_status = 'sold_out' THEN 'active' ELSE online_sale_status END WHERE id = ?`).run(session.id);
  }

  // --- SALES REPRESENTATIVE EVALUATION: strictly independent from online_sale_status & sale_starts_at countdown! ---
  if (effectiveChannel === 'rep') {
    const repPermitted =
      accessStatus === 'reps_only' || ((accessStatus === 'public' || accessStatus === 'draft') && repEnabled);

    if (!repPermitted) {
      return {
        effective_status: 'paused',
        can_buy: false,
        reason: 'دسترسی صدور بلیت برای نمایندگان در این سانس غیرفعال است.',
        remaining_capacity: remaining,
        seconds_until_sale: futureSeconds,
        ...timeMeta,
        rep_allowed: false,
        online_allowed: false,
      };
    }

    if (cutoffMs && nowMs >= cutoffMs && !session.allow_late_rep_sale) {
      return {
        effective_status: 'sales_closed_cutoff',
        can_buy: false,
        reason: 'مهلت صدور بلیت برای این سانس به پایان رسیده است.',
        remaining_capacity: remaining,
        seconds_until_sale: futureSeconds,
        ...timeMeta,
        rep_allowed: false,
        online_allowed: false,
      };
    }

    if (remaining <= 0) {
      return {
        effective_status: 'sold_out',
        can_buy: false,
        reason: 'ظرفیت این سانس تکمیل شده است.',
        remaining_capacity: 0,
        seconds_until_sale: futureSeconds,
        ...timeMeta,
        rep_allowed: false,
        online_allowed: false,
      };
    }

    return {
      effective_status: 'on_sale',
      can_buy: true,
      reason: '',
      remaining_capacity: remaining,
      seconds_until_sale: futureSeconds,
      ...timeMeta,
      rep_allowed: true,
      online_allowed: !hasStarted && accessStatus === 'public' && (onlineStatus === 'active' || (onlineStatus === 'scheduled' && saleStartsAtMs !== null && !hasFutureSaleStart)) && !hasFutureSaleStart,
    };
  }

  // --- PUBLIC / ONLINE CUSTOMER EVALUATION ---
  if (accessStatus === 'draft') {
    return {
      effective_status: 'draft',
      can_buy: false,
      reason: 'این سانس هنوز منتشر نشده است.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  if (accessStatus === 'reps_only') {
    return {
      effective_status: 'reps_only',
      can_buy: false,
      reason: 'این سانس در حال حاضر اختصاصی نمایندگان فروش است.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: true,
      online_allowed: false,
    };
  }

  // Strict started-session cutoff for public/online buyers (even if cutoffMinutes === 0)
  if (hasStarted && effectiveChannel !== 'admin') {
    return {
      effective_status: 'sales_closed_cutoff',
      can_buy: false,
      reason: 'این سانس آغاز شده است و امکان خرید بلیت وجود ندارد.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: Boolean(repEnabled && session.allow_late_rep_sale),
      online_allowed: false,
    };
  }

  if (onlineStatus === 'disabled') {
    return {
      effective_status: 'sales_closed',
      can_buy: false,
      reason: 'فروش اینترنتی این سانس غیرفعال است.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  if (onlineStatus === 'paused' || (session.status === 'paused' && onlineStatus !== 'scheduled' && onlineStatus !== 'active')) {
    return {
      effective_status: 'paused',
      can_buy: false,
      reason: 'فروش اینترنتی این سانس موقتاً متوقف شده است.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  // Scheduled future online sale start (countdown strictly enforced on server to exact millisecond)
  if (hasFutureSaleStart) {
    return {
      effective_status: 'scheduled',
      can_buy: false,
      reason: 'فروش اینترنتی این سانس هنوز آغاز نشده است.',
      remaining_capacity: remaining,
      seconds_until_sale: futureSeconds,
      ...timeMeta,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  if (onlineStatus === 'scheduled' && !session.sale_starts_at) {
    return {
      effective_status: 'scheduled',
      can_buy: false,
      reason: 'زمان شروع فروش اینترنتی این سانس به‌زودی اعلام می‌شود.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  if (session.sale_ends_at) {
    const saleEndMs = parseSaleTimestampMs(session.sale_ends_at);
    if (!Number.isNaN(saleEndMs) && nowMs >= saleEndMs) {
      return {
        effective_status: 'sales_closed',
        can_buy: false,
        reason: 'مهلت خرید اینترنتی این سانس به پایان رسیده است.',
        remaining_capacity: remaining,
        seconds_until_sale: 0,
        ...timeMeta,
        remaining_ms: 0,
        rep_allowed: repEnabled,
        online_allowed: false,
      };
    }
  }

  if (cutoffMs && nowMs >= cutoffMs && effectiveChannel !== 'admin') {
    return {
      effective_status: 'sales_closed_cutoff',
      can_buy: false,
      reason: 'مهلت خرید اینترنتی این سانس به پایان رسیده است.',
      remaining_capacity: remaining,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: repEnabled,
      online_allowed: false,
    };
  }

  if (remaining <= 0) {
    return {
      effective_status: 'sold_out',
      can_buy: false,
      reason: 'ظرفیت تکمیل',
      remaining_capacity: 0,
      seconds_until_sale: 0,
      ...timeMeta,
      remaining_ms: 0,
      rep_allowed: false,
      online_allowed: false,
    };
  }

  return {
    effective_status: 'on_sale',
    can_buy: true,
    reason: '',
    remaining_capacity: remaining,
    seconds_until_sale: 0,
    ...timeMeta,
    remaining_ms: 0,
    rep_allowed: repEnabled,
    online_allowed: true,
  };
}

// Enforce strict cross-rep privacy on rep-issued seats and permanent admin locks
export function sanitizeSeatsForCaller(sessionId: number, caller?: AuthUser | null) {
  const rows = db
    .prepare(
      `SELECT hs.*,
              t.buyer_name as guest_buyer_name,
              t.ticket_code as guest_ticket_code,
              sr.rep_code as owner_rep_code,
              u.full_name as owner_rep_name
       FROM hall_seats hs
       LEFT JOIN tickets t ON t.id = hs.guest_ticket_id AND t.deleted_at IS NULL
       LEFT JOIN sales_representatives sr ON sr.id = hs.issued_by_rep_id
       LEFT JOIN users u ON u.id = sr.user_id
       WHERE hs.session_id = ?
       ORDER BY hs.row_label ASC, hs.seat_number ASC`
    )
    .all(sessionId) as Record<string, any>[];

  const isSuperAdmin = caller?.role === 'super_admin';
  const callerRepId = caller?.rep_id || null;

  return rows.map((s) => {
    const isOwnerRep = Boolean(callerRepId && s.issued_by_rep_id === callerRepId);

    // Super Admin permanent lock for this event — always strictly exposed as 'permanent_locked' (#09090B)
    if (s.status === 'permanent_locked') {
      return {
        ...s,
        status: 'permanent_locked',
        display_status: 'permanent_locked',
        is_permanent_locked: true,
        permanent_lock_reason: s.permanent_lock_reason || 'قفل دائمی توسط مدیریت',
        is_mine: false,
        guest_buyer_name: undefined,
        owner_rep_name: undefined,
      };
    }

    if (s.status === 'guest') {
      if (isSuperAdmin || isOwnerRep) {
        return {
          ...s,
          display_status: 'guest',
          is_mine: isOwnerRep,
        };
      }
      // Mask another rep's issued seat completely as sold (#EF4444) with zero PII
      return {
        id: s.id,
        session_id: s.session_id,
        section_name: s.section_name,
        section_id: s.section_id,
        row_id: s.row_id,
        row_label: s.row_label,
        seat_number: s.seat_number,
        seat_code: s.seat_code,
        price_toman: s.price_toman,
        pos_x: s.pos_x,
        pos_y: s.pos_y,
        seat_size: s.seat_size,
        rotation: s.rotation,
        section_color: s.section_color,
        status: 'sold',
        display_status: 'sold',
        is_mine: false,
      };
    }

    return {
      ...s,
      display_status: s.status,
      is_mine: false,
      guest_buyer_name: undefined,
      owner_rep_name: undefined,
    };
  });
}

function isAllowedEnamadHost(rawUrl: string): boolean {
  try {
    const cleaned = rawUrl.trim().replace(/&amp;/gi, '&');
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'enamad.ir' || host.endsWith('.enamad.ir');
  } catch {
    return false;
  }
}

export function validateEnamadSnippet(raw: string): { ok: boolean; value: string; error?: string } {
  const code = String(raw || '').trim();
  if (!code) return { ok: true, value: '' };
  if (code.length > 8000) {
    return { ok: false, value: '', error: 'کد اینماد بیش از حد طولانی است (حداکثر ۸۰۰۰ کاراکتر).' };
  }
  const blockedPatterns = [
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*text\/html/i,
    /\bon[a-z]+\s*=/i,
    /<\s*(svg|object|embed|style|form|input|button|textarea|select|link|meta|base|math)\b/i,
    /document\.cookie/i,
    /localStorage/i,
    /sessionStorage/i,
    /eval\s*\(/i,
    /new\s+Function/i,
  ];
  if (blockedPatterns.some((re) => re.test(code))) {
    return {
      ok: false,
      value: '',
      error: 'کد واردشده حاوی الگو یا تگ غیرایمن است و فقط کد رسمی اینماد مجاز می‌باشد.',
    };
  }

  // Disallow inline script bodies (only external scripts from *.enamad.ir are allowed)
  const scriptBlockRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptBlockRe.exec(code)) !== null) {
    const attrs = scriptMatch[1] || '';
    const body = (scriptMatch[2] || '').trim();
    if (body.length > 0) {
      return {
        ok: false,
        value: '',
        error: 'اسکریپت درون‌خطی (inline script) مجاز نیست؛ فقط تگ اسکریپت رسمی با دامنه enamad.ir مجاز است.',
      };
    }
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const srcUrl = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || '') : '';
    if (!srcUrl || !isAllowedEnamadHost(srcUrl)) {
      return {
        ok: false,
        value: '',
        error: 'منبع اسکریپت باید حتماً از دامنه رسمی enamad.ir باشد.',
      };
    }
  }

  // Allowlist tags and verify every href/src attribute strictly targets *.enamad.ir
  const allowedTags = new Set(['a', 'img', 'iframe', 'script', 'span', 'div']);
  const tagRe = /<\/?([a-zA-Z0-9-]+)\b([^>]*)>/g;
  let tagMatch: RegExpExecArray | null;
  let hasEnamadUrl = false;
  let tagCount = 0;

  while ((tagMatch = tagRe.exec(code)) !== null) {
    tagCount++;
    const tagName = tagMatch[1].toLowerCase();
    if (!allowedTags.has(tagName)) {
      return {
        ok: false,
        value: '',
        error: `تگ <${tagName}> در کد اینماد مجاز نیست.`,
      };
    }
    const attrs = tagMatch[2] || '';
    const urlAttrRe = /\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let urlMatch: RegExpExecArray | null;
    while ((urlMatch = urlAttrRe.exec(attrs)) !== null) {
      const attrVal = urlMatch[2] || urlMatch[3] || urlMatch[4] || '';
      if (!isAllowedEnamadHost(attrVal)) {
        return {
          ok: false,
          value: '',
          error: 'آدرس لینک یا تصویر در کد اینماد باید حتماً متعلق به دامنه رسمی enamad.ir باشد.',
        };
      }
      hasEnamadUrl = true;
    }
    const isClosingTag = tagMatch[0].startsWith('</');
    if (!isClosingTag && tagName === 'iframe' && !/\bsrc\s*=/i.test(attrs)) {
      return { ok: false, value: '', error: 'تگ iframe باید دارای آدرس رسمی enamad.ir باشد.' };
    }
    if (!isClosingTag && tagName === 'script' && !/\bsrc\s*=/i.test(attrs)) {
      return { ok: false, value: '', error: 'تگ script باید دارای آدرس رسمی enamad.ir باشد.' };
    }
  }

  if (tagCount === 0 || !hasEnamadUrl) {
    return {
      ok: false,
      value: '',
      error: 'کد واردشده باید شامل کد HTML رسمی نماد اعتماد الکترونیکی (trustseal.enamad.ir) باشد.',
    };
  }

  return { ok: true, value: code };
}

export function createExtensionsRouter(upload: multer.Multer) {
  const router = express.Router();

  // =========================================================================
  // A. PUBLIC SETTINGS & TOP-10 ONLINE BESTSELLERS
  // =========================================================================

  router.get('/api/settings/public', (_req, res) => {
    const cfg = getSystemSettingsMap();
    const enamadRaw = String(cfg.enamad_code || '').trim();
    const enamadValidation = enamadRaw ? validateEnamadSnippet(enamadRaw) : { ok: true, value: '' };
    const enamadEnabled = cfg.enamad_enabled === '1' && enamadValidation.ok && Boolean(enamadValidation.value);
    const serverNowMs = Date.now();
    res.json({
      serverNowIso: new Date(serverNowMs).toISOString(),
      serverNowMs,
      seatColors: {
        available: cfg.seat_color_available || '#10B981',
        sold: cfg.seat_color_sold || '#EF4444',
        guest: cfg.seat_color_guest || '#8B5CF6',
        permanent_locked: '#09090B',
      },
      cutoffMinutes: Number(cfg.cutoff_minutes ?? 20),
      prePaymentWarningText:
        cfg.pre_payment_warning_text ||
        'بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.',
      bestsellersConfig: {
        enabled: cfg.bestsellers_enabled !== '0',
        title: cfg.bestsellers_title || 'بیشترین استقبال',
        limit: Math.min(10, Math.max(1, Number(cfg.bestsellers_limit || 10))),
        mode: cfg.bestsellers_mode === 'sessions' ? 'sessions' : 'events',
        showImage: cfg.bestsellers_show_image !== '0',
        showCount: cfg.bestsellers_show_count !== '0',
      },
      showcaseTabs: {
        all: cfg.showcase_tab_all !== '0',
        featured: cfg.showcase_tab_featured !== '0',
        popular: cfg.showcase_tab_popular !== '0',
        special: cfg.showcase_tab_special !== '0',
      },
      enamadConfig: {
        enabled: enamadEnabled,
        code: enamadEnabled ? enamadValidation.value : '',
      },
    });
  });

  router.get('/api/events', (_req, res) => {
    syncEventArchiveStates();
    const events = db
      .prepare(
        `SELECT e.id, e.title, e.slug, e.city, e.venue_name, e.sale_status, e.is_archived,
                c.name as category_name, c.slug as category_slug
         FROM events e
         JOIN categories c ON c.id = e.category_id
         WHERE e.sale_status != 'draft'
         ORDER BY e.is_archived ASC, e.id DESC`
      )
      .all();
    res.json({ events });
  });

  // Strict Online-Only Verified Bestsellers Ranking (counts ONLY real non-deleted paid online gateway tickets; excludes rep, guest, box_office, failed, cancelled, refunded, holds, views)
  router.get('/api/bestsellers', (_req, res) => {
    syncEventArchiveStates();
    const cfg = getSystemSettingsMap();
    const enabled = cfg.bestsellers_enabled !== '0';
    const limit = Math.min(10, Math.max(1, Number(cfg.bestsellers_limit || 10)));
    const mode = cfg.bestsellers_mode === 'sessions' ? 'sessions' : 'events';

    if (!enabled) {
      res.json({ enabled: false, mode, items: [] });
      return;
    }

    const nowMs = Date.now();
    if (mode === 'sessions') {
      const rawItems = db
        .prepare(
          `SELECT s.id as session_id, s.title as session_title, s.session_date, s.jalali_date, s.start_time,
                  e.id as event_id, e.title as event_title, e.slug as event_slug,
                  COALESCE(NULLIF(e.poster_image, ''), e.cover_image) as cover_image, e.city, e.venue_name,
                  COUNT(t.id) as online_tickets_sold
           FROM tickets t
           JOIN orders o ON o.id = t.order_id
           JOIN event_sessions s ON s.id = t.session_id
           JOIN events e ON e.id = t.event_id
           JOIN categories c ON c.id = e.category_id
           WHERE t.deleted_at IS NULL
             AND t.status IN ('valid', 'used')
             AND t.is_guest = 0
             AND o.channel = 'online'
             AND o.payment_method = 'online_gateway'
             AND o.status IN ('paid', 'completed')
             AND o.is_guest = 0
             AND e.exclude_from_bestsellers = 0
             AND e.sale_status != 'draft'
             AND COALESCE(e.is_archived, 0) = 0
             AND COALESCE(s.access_status, 'public') = 'public'
             AND s.status != 'cancelled'
             AND c.is_active = 1
           GROUP BY s.id
           HAVING online_tickets_sold > 0
           ORDER BY online_tickets_sold DESC`
        )
        .all() as any[];

      const items = rawItems.filter((s) => !isSessionStartedTehran(s, nowMs)).slice(0, limit);

      res.json({
        enabled: true,
        mode,
        server_now_iso: new Date(nowMs).toISOString(),
        server_now_ms: nowMs,
        title: cfg.bestsellers_title || 'بیشترین استقبال',
        showImage: cfg.bestsellers_show_image !== '0',
        showCount: cfg.bestsellers_show_count !== '0',
        items,
      });
      return;
    }

    const rawEventItems = db
      .prepare(
        `SELECT e.id as event_id, e.title as event_title, e.slug as event_slug,
                COALESCE(NULLIF(e.poster_image, ''), e.cover_image) as cover_image,
                e.city, e.venue_name, e.jalali_date_label,
                c.name as category_name,
                COUNT(t.id) as online_tickets_sold
         FROM tickets t
         JOIN orders o ON o.id = t.order_id
         JOIN events e ON e.id = t.event_id
         JOIN categories c ON c.id = e.category_id
         WHERE t.deleted_at IS NULL
           AND t.status IN ('valid', 'used')
           AND t.is_guest = 0
           AND o.channel = 'online'
           AND o.payment_method = 'online_gateway'
           AND o.status IN ('paid', 'completed')
           AND o.is_guest = 0
           AND e.exclude_from_bestsellers = 0
           AND e.sale_status != 'draft'
           AND COALESCE(e.is_archived, 0) = 0
           AND c.is_active = 1
         GROUP BY e.id
         HAVING online_tickets_sold > 0
         ORDER BY online_tickets_sold DESC
         LIMIT ?`
      )
      .all(limit) as any[];

    const sessLookup = db.prepare(
      `SELECT session_date, jalali_date, start_time FROM event_sessions
       WHERE event_id = ? AND COALESCE(access_status, 'public') = 'public' AND status != 'cancelled'
       ORDER BY session_date ASC, start_time ASC`
    );
    const items = rawEventItems.map((it) => {
      const evSess = sessLookup.all(it.event_id) as { session_date: string; jalali_date: string; start_time: string }[];
      const nextUpcoming = evSess.find((s) => !isSessionStartedTehran(s, nowMs));
      return {
        ...it,
        next_session_label: nextUpcoming ? `${nextUpcoming.jalali_date} · ${nextUpcoming.start_time}` : '',
      };
    });

    res.json({
      enabled: true,
      mode,
      server_now_iso: new Date(nowMs).toISOString(),
      server_now_ms: nowMs,
      title: cfg.bestsellers_title || 'بیشترین استقبال',
      showImage: cfg.bestsellers_show_image !== '0',
      showCount: cfg.bestsellers_show_count !== '0',
      items,
    });
  });

  // =========================================================================
  // B. SUPER ADMIN DASHBOARD V2 (ALL 15 KPIs + JALALI CHARTS)
  // =========================================================================

  router.get('/api/admin/dashboard-v2', requireSuperAdmin, (req, res) => {
    const period = String(req.query.period || 'daily');

    const kpis = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN total_toman ELSE 0 END), 0) as total_sales,
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN subtotal_toman ELSE 0 END), 0) as gross_revenue,
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN site_fee_toman ELSE 0 END), 0) as total_site_fee,
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 AND date(created_at) = date('now') THEN total_toman ELSE 0 END), 0) as today_sales,
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 AND created_at >= datetime('now','-30 days') THEN total_toman ELSE 0 END), 0) as month_sales,
          COUNT(*) as total_orders,
          COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN ticket_count ELSE 0 END), 0) as tickets_sold,
          COALESCE(SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END), 0) as pending_orders,
          COALESCE(SUM(CASE WHEN status IN ('cancelled','refunded','failed') THEN 1 ELSE 0 END), 0) as cancelled_orders
         FROM orders`
      )
      .get() as Record<string, number>;

    const guestTicketsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE is_guest = 1 AND status != 'cancelled' AND deleted_at IS NULL`).get() as { c: number }
    ).c;
    const activeEvents = (db.prepare(`SELECT COUNT(*) as c FROM events WHERE sale_status = 'on_sale' AND COALESCE(is_archived, 0) = 0`).get() as { c: number }).c;
    const activeSessions = (db.prepare(`SELECT COUNT(*) as c FROM event_sessions WHERE status = 'on_sale'`).get() as { c: number }).c;
    const usersCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_active = 1`).get() as { c: number }).c;
    const repsCount = (db.prepare(`SELECT COUNT(*) as c FROM sales_representatives WHERE is_active = 1 AND deleted_at IS NULL`).get() as { c: number }).c;
    const unreadSupportCount = (
      db.prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'`).get() as { c: number }
    ).c;
    const remainingCapacity = (
      db
        .prepare(`SELECT COALESCE(SUM(MAX(0, capacity - sold_count - guest_count)), 0) as c FROM event_sessions WHERE status IN ('on_sale','scheduled')`)
        .get() as { c: number }
    ).c;

    // Aggregate all orders strictly into Jalali (Asia/Tehran) buckets — zero Gregorian labels!
    const rawOrders = db
      .prepare(
        `SELECT created_at, status, is_guest, total_toman, ticket_count
         FROM orders
         ORDER BY created_at ASC`
      )
      .all() as { created_at: string; status: string; is_guest: number; total_toman: number; ticket_count: number }[];

    const pad2 = (n: number) => String(n).padStart(2, '0');
    const bucketMap = new Map<string, { bucket: string; label: string; orders: number; revenue: number; tickets: number }>();

    for (const o of rawOrders) {
      const normalized = o.created_at.includes('T') ? o.created_at : `${o.created_at.replace(' ', 'T')}Z`;
      const ms = Date.parse(normalized);
      if (Number.isNaN(ms)) continue;
      const tehran = new Date(ms + 3.5 * 60 * 60 * 1000);
      const gy = tehran.getUTCFullYear();
      const gm = tehran.getUTCMonth() + 1;
      const gd = tehran.getUTCDate();
      const j = gregorianToJalali(gy, gm, gd);

      let bucket = '';
      let label = '';
      if (period === 'yearly') {
        bucket = `${j.jy}`;
        label = toPersianDigits(j.jy);
      } else if (period === 'monthly') {
        bucket = `${j.jy}-${pad2(j.jm)}`;
        label = `${JALALI_MONTH_NAMES_FA[j.jm - 1] || ''} ${toPersianDigits(j.jy)}`;
      } else if (period === 'weekly') {
        // Compute Saturday start of the Iranian week
        const jsDay = new Date(Date.UTC(gy, gm - 1, gd, 12, 0, 0)).getUTCDay();
        const daysSinceSaturday = (jsDay + 1) % 7;
        const satDate = new Date(Date.UTC(gy, gm - 1, gd - daysSinceSaturday, 12, 0, 0));
        const sj = gregorianToJalali(satDate.getUTCFullYear(), satDate.getUTCMonth() + 1, satDate.getUTCDate());
        bucket = `${sj.jy}-${pad2(sj.jm)}-${pad2(sj.jd)}`;
        label = `هفته ${toPersianDigits(sj.jd)} ${JALALI_MONTH_NAMES_FA[sj.jm - 1] || ''}`;
      } else {
        bucket = `${j.jy}-${pad2(j.jm)}-${pad2(j.jd)}`;
        label = `${toPersianDigits(j.jy)}/${toPersianDigits(pad2(j.jm))}/${toPersianDigits(pad2(j.jd))}`;
      }

      let entry = bucketMap.get(bucket);
      if (!entry) {
        entry = { bucket, label, orders: 0, revenue: 0, tickets: 0 };
        bucketMap.set(bucket, entry);
      }
      entry.orders += 1;
      if ((o.status === 'paid' || o.status === 'completed') && !o.is_guest) {
        entry.revenue += Number(o.total_toman || 0);
        entry.tickets += Number(o.ticket_count || 0);
      }
    }

    const chart = Array.from(bucketMap.values())
      .sort((a, b) => a.bucket.localeCompare(b.bucket))
      .slice(-30);

    const salesByChannel = db
      .prepare(
        `SELECT channel, COUNT(*) as order_count,
                COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN total_toman ELSE 0 END), 0) as revenue
         FROM orders GROUP BY channel`
      )
      .all();

    res.json({
      kpis: {
        ...kpis,
        guest_tickets: guestTicketsCount,
        active_events: activeEvents,
        active_sessions: activeSessions,
        users: usersCount,
        reps: repsCount,
        unread_support_tickets: unreadSupportCount,
        remaining_capacity: remainingCapacity,
      },
      chart,
      salesByChannel,
    });
  });

  // =========================================================================
  // C. INDEPENDENT VENUES & HALL MAPS MODULE (VISUAL SEAT MAP DESIGNER)
  // =========================================================================

  const enrichHallMapRow = (hm: Record<string, any>) => {
    const usedByEvents = db
      .prepare(
        `SELECT e.id, e.title, e.sale_status, COALESCE(e.is_archived, 0) as is_archived,
                (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.deleted_at IS NULL) as issued_tickets_count
         FROM events e
         WHERE e.hall_map_id = ?
            OR EXISTS (SELECT 1 FROM event_sessions s WHERE s.event_id = e.id AND s.hall_map_id = ?)
         ORDER BY e.id DESC`
      )
      .all(hm.id, hm.id) as {
      id: number;
      title: string;
      sale_status: string;
      is_archived: number;
      issued_tickets_count: number;
    }[];
    return {
      ...hm,
      neshan_resolved_url: resolveSafeNeshanUrl(hm),
      usage_count: usedByEvents.length,
      has_issued_tickets: usedByEvents.some((ev) => Number(ev.issued_tickets_count || 0) > 0),
      used_by_events: usedByEvents,
    };
  };

  router.get('/api/admin/hall-maps', requireSuperAdmin, (req, res) => {
    const search = String(req.query.search || '').trim();
    const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
    const includeInactive = req.query.includeInactive !== '0' && !activeOnly;

    let sql = `SELECT * FROM hall_maps WHERE 1=1`;
    const params: unknown[] = [];
    if (!includeInactive) {
      sql += ` AND COALESCE(is_active, 1) = 1`;
    }
    if (search) {
      const q = `%${search}%`;
      sql += ` AND (name LIKE ? OR venue_name LIKE ? OR city LIKE ? OR COALESCE(complex_name, '') LIKE ? OR COALESCE(province, '') LIKE ?)`;
      params.push(q, q, q, q, q);
    }
    sql += ` ORDER BY updated_at DESC, id DESC`;
    const rawMaps = db.prepare(sql).all(...params) as Record<string, any>[];
    res.json({ maps: rawMaps.map(enrichHallMapRow) });
  });

  router.get('/api/admin/hall-maps/:id', requireSuperAdmin, (req, res) => {
    const row = db.prepare(`SELECT * FROM hall_maps WHERE id = ?`).get(Number(req.params.id)) as Record<string, any> | undefined;
    if (!row) {
      res.status(404).json({ error: 'سالن و نقشه مورد نظر یافت نشد.' });
      return;
    }
    res.json({ map: enrichHallMapRow(row) });
  });

  const extractVenueFieldsFromBody = (b: Record<string, any>, fallback?: Record<string, any>) => {
    const cleanUrl = b.neshan_url !== undefined ? sanitizeHttpUrl(b.neshan_url) : sanitizeHttpUrl(fallback?.neshan_url);
    if (b.neshan_url && String(b.neshan_url).trim() && !cleanUrl) {
      throw Object.assign(new Error('لینک نشان باید یک آدرس اینترنتی معتبر (https://...) باشد.'), { statusCode: 400 });
    }
    let geoLat =
      b.geo_lat !== undefined
        ? normalizeCoordinate(b.geo_lat, -90, 90)
        : normalizeCoordinate(fallback?.geo_lat, -90, 90);
    let geoLng =
      b.geo_lng !== undefined
        ? normalizeCoordinate(b.geo_lng, -180, 180)
        : normalizeCoordinate(fallback?.geo_lng, -180, 180);

    if ((geoLat === null || geoLng === null) && cleanUrl) {
      const extracted = extractCoordsFromNeshanUrl(cleanUrl);
      if (extracted) {
        geoLat = extracted.lat;
        geoLng = extracted.lng;
      }
    }
    if (geoLat === null || geoLng === null) {
      geoLat = null;
      geoLng = null;
    }

    return {
      name: String(b.name ?? fallback?.name ?? '').trim(),
      venue_name: String(b.venue_name ?? fallback?.venue_name ?? b.name ?? '').trim(),
      complex_name: String(b.complex_name ?? fallback?.complex_name ?? '').trim(),
      province: String(b.province ?? fallback?.province ?? '').trim(),
      city: String(b.city ?? fallback?.city ?? 'تهران').trim(),
      district: String(b.district ?? fallback?.district ?? '').trim(),
      address: String(b.address ?? fallback?.address ?? '').trim(),
      postal_code: String(b.postal_code ?? fallback?.postal_code ?? '').trim(),
      phone: String(b.phone ?? fallback?.phone ?? '').trim(),
      venue_description: String(b.venue_description ?? fallback?.venue_description ?? '').trim(),
      neshan_code: String(b.neshan_code ?? fallback?.neshan_code ?? '').trim(),
      neshan_url: cleanUrl,
      geo_lat: geoLat,
      geo_lng: geoLng,
    };
  };

  router.post('/api/admin/hall-maps', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) {
      res.status(400).json({ error: 'نام سالن / نقشه الزامی است.' });
      return;
    }

    let venueFields: ReturnType<typeof extractVenueFieldsFromBody>;
    try {
      venueFields = extractVenueFieldsFromBody(b);
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err.message });
      return;
    }

    const sections: HallMapSectionSpec[] = Array.isArray(b.sections) ? b.sections : [];
    const rows = Array.isArray(b.rows) ? b.rows : [];
    const rawSeats = Array.isArray(b.seats) ? b.seats : [];
    // STRICT RULE: Reject any seat with number 0 or empty number (aisles/spaces never produce seat records)
    const cleanSeats = rawSeats.filter((st: any) => {
      const n = String(st?.seat_number ?? '').trim();
      return n.length > 0 && n !== '0';
    });
    const aisles = Array.isArray(b.aisles) ? b.aisles : [];
    const disabledSeats: string[] = Array.isArray(b.disabled_seats) ? b.disabled_seats : [];

    const pseudoRow = {
      sections_json: JSON.stringify(sections),
      rows_json: JSON.stringify(rows),
      seats_json: JSON.stringify(cleanSeats),
      disabled_seats_json: JSON.stringify(disabledSeats),
    };
    const generated = extractRealSeatsFromHallMap(pseudoRow);
    const activeTotal = generated.filter((s) => !s.disabled && s.is_active !== false).length;

    const canvasW = Number(b.canvas_width || 960);
    const canvasH = Number(b.canvas_height || 600);
    const stageGeo = normalizeStageGeometry(b, canvasW);

    const info = db
      .prepare(
        `INSERT INTO hall_maps (
          name, venue_name, complex_name, province, city, district, address, postal_code, phone, venue_description,
          neshan_code, neshan_url, geo_lat, geo_lng,
          canvas_width, canvas_height, stage_label,
          stage_shape, stage_x, stage_y, stage_width, stage_height,
          sections_json, rows_json, seats_json, aisles_json, disabled_seats_json, custom_seats_json, total_seats, version, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        venueFields.name,
        venueFields.venue_name,
        venueFields.complex_name,
        venueFields.province,
        venueFields.city,
        venueFields.district,
        venueFields.address,
        venueFields.postal_code,
        venueFields.phone,
        venueFields.venue_description,
        venueFields.neshan_code,
        venueFields.neshan_url,
        venueFields.geo_lat,
        venueFields.geo_lng,
        canvasW,
        canvasH,
        String(b.stage_label || 'صحنه اجرا / STAGE'),
        stageGeo.stage_shape,
        stageGeo.stage_x,
        stageGeo.stage_y,
        stageGeo.stage_width,
        stageGeo.stage_height,
        JSON.stringify(sections),
        JSON.stringify(rows),
        JSON.stringify(cleanSeats),
        JSON.stringify(aisles),
        JSON.stringify(disabledSeats),
        JSON.stringify(Array.isArray(b.custom_seats) ? b.custom_seats : []),
        activeTotal,
        b.is_active === false || b.is_active === 0 ? 0 : 1
      );

    const id = Number(info.lastInsertRowid);
    const created = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any>;
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hall_map_created', 'hall_map', id, { name: venueFields.name, city: venueFields.city, total_seats: activeTotal }, req.ip);
    res.json({ ok: true, id, map: enrichHallMapRow(created) });
  });

  router.put('/api/admin/hall-maps/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'نقشه سالن یافت نشد.' });
      return;
    }
    const b = req.body || {};

    let venueFields: ReturnType<typeof extractVenueFieldsFromBody>;
    try {
      venueFields = extractVenueFieldsFromBody(b, existing);
    } catch (err: any) {
      res.status(err?.statusCode || 400).json({ error: err.message });
      return;
    }

    const sections: HallMapSectionSpec[] = Array.isArray(b.sections) ? b.sections : JSON.parse(existing.sections_json || '[]');
    const rows = Array.isArray(b.rows) ? b.rows : JSON.parse(existing.rows_json || '[]');
    const rawSeats = Array.isArray(b.seats) ? b.seats : JSON.parse(existing.seats_json || '[]');
    const cleanSeats = rawSeats.filter((st: any) => {
      const n = String(st?.seat_number ?? '').trim();
      return n.length > 0 && n !== '0';
    });
    const aisles = Array.isArray(b.aisles) ? b.aisles : JSON.parse(existing.aisles_json || '[]');
    const disabledSeats: string[] = Array.isArray(b.disabled_seats) ? b.disabled_seats : JSON.parse(existing.disabled_seats_json || '[]');

    const pseudoRow = {
      sections_json: JSON.stringify(sections),
      rows_json: JSON.stringify(rows),
      seats_json: JSON.stringify(cleanSeats),
      disabled_seats_json: JSON.stringify(disabledSeats),
    };
    const generated = extractRealSeatsFromHallMap(pseudoRow);
    const activeTotal = generated.filter((s) => !s.disabled && s.is_active !== false).length;

    const nextCanvasW = b.canvas_width ? Number(b.canvas_width) : Number(existing.canvas_width || 960);
    const hasStageUpdate =
      b.stage_shape !== undefined ||
      b.stage_x !== undefined ||
      b.stage_y !== undefined ||
      b.stage_width !== undefined ||
      b.stage_height !== undefined;
    const mergedStageGeo = normalizeStageGeometry(
      {
        stage_shape: b.stage_shape !== undefined ? b.stage_shape : existing.stage_shape,
        stage_x: b.stage_x !== undefined ? b.stage_x : existing.stage_x,
        stage_y: b.stage_y !== undefined ? b.stage_y : existing.stage_y,
        stage_width: b.stage_width !== undefined ? b.stage_width : existing.stage_width,
        stage_height: b.stage_height !== undefined ? b.stage_height : existing.stage_height,
      },
      nextCanvasW
    );

    // Updating master hall_map increments version and NEVER mutates published events' snapshots or issued tickets!
    db.prepare(
      `UPDATE hall_maps SET
        name = ?,
        venue_name = ?,
        complex_name = ?,
        province = ?,
        city = ?,
        district = ?,
        address = ?,
        postal_code = ?,
        phone = ?,
        venue_description = ?,
        neshan_code = ?,
        neshan_url = ?,
        geo_lat = ?,
        geo_lng = ?,
        canvas_width = COALESCE(?, canvas_width),
        canvas_height = COALESCE(?, canvas_height),
        stage_label = COALESCE(?, stage_label),
        stage_shape = ?,
        stage_x = ?,
        stage_y = ?,
        stage_width = ?,
        stage_height = ?,
        sections_json = ?,
        rows_json = ?,
        seats_json = ?,
        aisles_json = ?,
        disabled_seats_json = ?,
        custom_seats_json = ?,
        total_seats = ?,
        is_active = COALESCE(?, is_active),
        version = version + 1,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      venueFields.name || existing.name,
      venueFields.venue_name || existing.venue_name,
      venueFields.complex_name,
      venueFields.province,
      venueFields.city || existing.city,
      venueFields.district,
      venueFields.address,
      venueFields.postal_code,
      venueFields.phone,
      venueFields.venue_description,
      venueFields.neshan_code,
      venueFields.neshan_url,
      venueFields.geo_lat,
      venueFields.geo_lng,
      b.canvas_width ? Number(b.canvas_width) : null,
      b.canvas_height ? Number(b.canvas_height) : null,
      b.stage_label || null,
      hasStageUpdate ? mergedStageGeo.stage_shape : (existing.stage_shape || 'rectangle'),
      hasStageUpdate ? mergedStageGeo.stage_x : (existing.stage_x ?? null),
      hasStageUpdate ? mergedStageGeo.stage_y : (existing.stage_y ?? null),
      hasStageUpdate ? mergedStageGeo.stage_width : (existing.stage_width ?? null),
      hasStageUpdate ? mergedStageGeo.stage_height : (existing.stage_height ?? null),
      JSON.stringify(sections),
      JSON.stringify(rows),
      JSON.stringify(cleanSeats),
      JSON.stringify(aisles),
      JSON.stringify(disabledSeats),
      JSON.stringify(Array.isArray(b.custom_seats) ? b.custom_seats : JSON.parse(existing.custom_seats_json || '[]')),
      activeTotal,
      b.is_active !== undefined ? (b.is_active ? 1 : 0) : null,
      id
    );
    const updated = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any>;
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hall_map_updated', 'hall_map', id, { name: venueFields.name, total_seats: activeTotal }, req.ip);
    res.json({ ok: true, map: enrichHallMapRow(updated) });
  });

  router.put('/api/admin/hall-maps/:id/toggle-active', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سالن مورد نظر یافت نشد.' });
      return;
    }
    const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active ? 0 : 1;
    db.prepare(`UPDATE hall_maps SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(nextActive, id);
    const updated = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any>;
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, nextActive ? 'hall_map_activated' : 'hall_map_deactivated', 'hall_map', id, { name: existing.name, is_active: nextActive }, req.ip);
    res.json({ ok: true, is_active: nextActive, map: enrichHallMapRow(updated) });
  });

  router.post('/api/admin/hall-maps/:id/clone', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const src = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!src) {
      res.status(404).json({ error: 'نقشه سالن یافت نشد.' });
      return;
    }
    const isNewVersion = Boolean(req.body?.asNewVersion);
    const newName = String(req.body?.name || (isNewVersion ? `${src.name} — نسخه ${Number(src.version) + 1}` : `${src.name} (کپی نسخه ${Number(src.version) + 1})`));
    const info = db
      .prepare(
        `INSERT INTO hall_maps (
          name, venue_name, complex_name, province, city, district, address, postal_code, phone, venue_description,
          neshan_code, neshan_url, geo_lat, geo_lng,
          canvas_width, canvas_height, stage_label,
          stage_shape, stage_x, stage_y, stage_width, stage_height,
          sections_json, rows_json, seats_json, aisles_json, disabled_seats_json, custom_seats_json, total_seats, version, parent_map_id, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        newName,
        src.venue_name,
        src.complex_name || '',
        src.province || '',
        src.city,
        src.district || '',
        src.address || '',
        src.postal_code || '',
        src.phone || '',
        src.venue_description || '',
        src.neshan_code || '',
        src.neshan_url || '',
        src.geo_lat ?? null,
        src.geo_lng ?? null,
        src.canvas_width,
        src.canvas_height,
        src.stage_label,
        src.stage_shape || 'rectangle',
        src.stage_x ?? null,
        src.stage_y ?? null,
        src.stage_width ?? null,
        src.stage_height ?? null,
        src.sections_json,
        src.rows_json || '[]',
        src.seats_json || '[]',
        src.aisles_json || '[]',
        src.disabled_seats_json,
        src.custom_seats_json,
        src.total_seats,
        Number(src.version) + 1,
        src.id
      );
    const created = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, any>;
    res.json({ ok: true, id: Number(info.lastInsertRowid), map: enrichHallMapRow(created) });
  });

  router.delete('/api/admin/hall-maps/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, name FROM hall_maps WHERE id = ?').get(id) as { id: number; name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سالن مورد نظر یافت نشد.' });
      return;
    }

    const usedByEvents = db
      .prepare(
        `SELECT e.id, e.title, e.sale_status
         FROM events e
         WHERE e.hall_map_id = ?
            OR EXISTS (SELECT 1 FROM event_sessions s WHERE s.event_id = e.id AND s.hall_map_id = ?)`
      )
      .all(id, id) as { id: number; title: string; sale_status: string }[];

    if (usedByEvents.length > 0) {
      res.status(409).json({
        code: 'HAS_DEPENDENCIES',
        usedByEvents,
        error: `این سالن و نقشه در ${usedByEvents.length} رویداد («${usedByEvents.map((e) => e.title).slice(0, 2).join('، ')}») استفاده شده و برای حفظ یکپارچگی سوابق قابل حذف نیست. می‌توانید وضعیت آن را «غیرفعال» کنید.`,
      });
      return;
    }

    db.prepare('DELETE FROM hall_maps WHERE id = ?').run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hall_map_deleted', 'hall_map', id, { name: existing.name }, req.ip);
    res.json({ ok: true });
  });

  // =========================================================================
  // D. 4-STEP EVENT CREATION WIZARD (AUTO-SAVE DRAFT + COMMIT WITH SNAPSHOT)
  // =========================================================================

  router.get('/api/admin/event-drafts/latest', requireSuperAdmin, (req, res) => {
    const draft = db
      .prepare(`SELECT * FROM event_drafts WHERE author_user_id = ? ORDER BY updated_at DESC LIMIT 1`)
      .get(req.authUser!.id);
    res.json({ draft: draft || null });
  });

  const handleSaveEventDraft = (req: Request, res: Response) => {
    const { id, current_step, payload } = req.body || {};
    if (id) {
      db.prepare(`UPDATE event_drafts SET current_step = ?, payload_json = ?, updated_at = datetime('now') WHERE id = ? AND author_user_id = ?`).run(
        Number(current_step || 1),
        JSON.stringify(payload || {}),
        Number(id),
        req.authUser!.id
      );
      res.json({ ok: true, id: Number(id) });
    } else {
      const info = db
        .prepare(`INSERT INTO event_drafts (author_user_id, current_step, payload_json) VALUES (?, ?, ?)`)
        .run(req.authUser!.id, Number(current_step || 1), JSON.stringify(payload || {}));
      res.json({ ok: true, id: Number(info.lastInsertRowid) });
    }
  };
  router.post('/api/admin/event-drafts/save', requireSuperAdmin, handleSaveEventDraft);
  router.post('/api/admin/event-drafts', requireSuperAdmin, handleSaveEventDraft);

  router.post('/api/admin/events/wizard-commit', requireSuperAdmin, (req, res) => {
    const { draftId, event: ev, sessions, pricing, announcements, contentBlocks, ticketTemplate, publishMode } = req.body || {};
    if (!ev?.title || !ev?.category_id || !ev?.venue_name || !ev?.city) {
      res.status(400).json({ error: 'اطلاعات پایه مرحله اول (عنوان، دسته‌بندی، سالن و شهر) کامل نیست.' });
      return;
    }
    const sessList: any[] = Array.isArray(sessions) ? sessions : [];
    if (sessList.length === 0) {
      res.status(400).json({ error: 'حداقل یک سانس باید در مرحله دوم تعریف شود.' });
      return;
    }

    const rawDesiredSlug = typeof ev.slug === 'string' ? ev.slug.trim() : '';
    let normalizedDesiredSlug = rawDesiredSlug ? normalizeCustomSlug(rawDesiredSlug) : '';
    if (rawDesiredSlug) {
      const slugErr = validateCustomSlug(normalizedDesiredSlug);
      if (slugErr || !normalizedDesiredSlug) {
        res.status(400).json({ error: slugErr || 'آدرس اختصاصی واردشده معتبر نیست.' });
        return;
      }
      if (isEventSlugTaken(normalizedDesiredSlug)) {
        res.status(409).json({ error: 'این آدرس اختصاصی قبلاً برای رویداد دیگری ثبت شده است.' });
        return;
      }
    }

    try {
      const commitTx = db.transaction(() => {
        const cleanSlug = normalizedDesiredSlug || resolveUniqueEventSlug(String(ev.title || ''));
        const hasAnySeated = sessList.some((s) => s.sale_type === 'seated');

        // Event-level Hall Map selection (chosen ONCE per event, shared across ALL seated sessions)
        const eventHallMapId: number | null =
          hasAnySeated && (ev.hall_map_id || sessList.find((s) => s.hall_map_id)?.hall_map_id)
            ? Number(ev.hall_map_id || sessList.find((s) => s.hall_map_id)?.hall_map_id)
            : null;

        let eventHallMapRow: Record<string, any> | undefined;
        let eventSeatsSpec: ReturnType<typeof extractRealSeatsFromHallMap> | null = null;
        let eventSnapshotJson = '';

        if (hasAnySeated && eventHallMapId) {
          eventHallMapRow = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(eventHallMapId) as Record<string, any> | undefined;
          if (eventHallMapRow) {
            eventSeatsSpec = extractRealSeatsFromHallMap(eventHallMapRow);
            const eventStageGeo = normalizeStageGeometry(eventHallMapRow, Number(eventHallMapRow.canvas_width || 960));
            eventSnapshotJson = JSON.stringify({
              hall_map_id: eventHallMapRow.id,
              hall_map_name: eventHallMapRow.name,
              hall_map_version: eventHallMapRow.version,
              stage_label: eventHallMapRow.stage_label,
              ...eventStageGeo,
              canvas_width: eventHallMapRow.canvas_width,
              canvas_height: eventHallMapRow.canvas_height,
              sections: JSON.parse(eventHallMapRow.sections_json || '[]'),
              rows: JSON.parse(eventHallMapRow.rows_json || '[]'),
              aisles: JSON.parse(eventHallMapRow.aisles_json || '[]'),
              seats: eventSeatsSpec,
            });
          }
        }

        // Event-level pricing rules + permanent seat locks (independent of session & master hall map!)
        const permanentLockedSeats: string[] = Array.isArray(pricing?.permanent_locked_seats)
          ? Array.from(new Set(pricing.permanent_locked_seats.map((c: unknown) => String(c || '').trim()).filter(Boolean)))
          : [];
        const permanentLockReasons: Record<string, string> = {};
        if (pricing?.permanent_lock_reasons && typeof pricing.permanent_lock_reasons === 'object') {
          for (const code of permanentLockedSeats) {
            const r = String(pricing.permanent_lock_reasons[code] || '').trim();
            if (r) permanentLockReasons[code] = r;
          }
        }
        const permanentLockedSet = new Set(permanentLockedSeats);

        const eventPricingRules: EventPricingRules = {
          base_price_toman: Number(pricing?.base_price_toman ?? ev.base_price_toman ?? sessList[0]?.price_toman ?? 350000),
          section_prices: pricing?.section_prices || sessList[0]?.price_overrides || {},
          row_prices: pricing?.row_prices || {},
          seat_prices: pricing?.seat_prices || {},
          permanent_locked_seats: permanentLockedSeats,
          permanent_lock_reasons: permanentLockReasons,
        };

        const activeSeatCount = eventSeatsSpec
          ? eventSeatsSpec.filter((s) => !s.disabled && s.is_active !== false && !permanentLockedSet.has(s.seat_code)).length
          : 60;
        const totalCap = sessList.reduce((acc, s) => acc + (s.sale_type === 'seated' ? activeSeatCount : Number(s.capacity || 60)), 0);
        const firstDate = sessList[0]?.session_date || new Date().toISOString().slice(0, 10);
        const lastDate = sessList[sessList.length - 1]?.session_date || firstDate;
        const jalaliLabel =
          sessList.length > 1
            ? `${sessList[0]?.jalali_date} تا ${sessList[sessList.length - 1]?.jalali_date}`
            : sessList[0]?.jalali_date || toJalaliDate(new Date());

        const finalStatus = publishMode === 'publish' || req.body?.publish === true ? 'on_sale' : 'draft';
        const cover = String(ev.cover_image || ev.poster_image || '').trim();
        const summaryHtml = sanitizeRichHtml(String(ev.summary_html ?? ev.summary ?? ''));
        const descriptionHtml = sanitizeRichHtml(String(ev.description_html ?? ev.description ?? ''));
        const summaryPlain = stripHtmlToPlainText(summaryHtml) || String(ev.summary || '').trim();
        const descriptionPlain = stripHtmlToPlainText(descriptionHtml) || String(ev.description || '').trim();
        const summaryStyleJson = JSON.stringify(sanitizeTextAppearanceStyle(ev.summary_style || {}));
        const descriptionStyleJson = JSON.stringify(sanitizeTextAppearanceStyle(ev.description_style || {}));
        const preShowNoticeHtml = sanitizeRichHtml(String(ev.pre_show_notice_html ?? ''));
        const preShowNoticeStyleJson = JSON.stringify(
          sanitizeTextAppearanceStyle(ev.pre_show_notice_style || {}, { font_size: 13, line_height: 1.8 })
        );

        // Venue Snapshot & Source: saved hall_map fallback if venue_source==='saved', always frozen into event columns + venue_snapshot_json
        const venueHallId = ev.venue_hall_map_id ? Number(ev.venue_hall_map_id) : eventHallMapId;
        const venueMapRow =
          ev.venue_source === 'saved' && venueHallId
            ? eventHallMapRow && Number(eventHallMapRow.id) === venueHallId
              ? eventHallMapRow
              : (db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(venueHallId) as Record<string, any> | undefined)
            : undefined;
        const venueSnapshot = buildVenueSnapshot(
          {
            ...ev,
            venue_source: ev.venue_source === 'manual' ? 'manual' : venueMapRow || eventHallMapId ? 'saved' : 'manual',
            hall_map_id: venueMapRow?.id || eventHallMapId,
          },
          venueMapRow
            ? {
                venue_name: venueMapRow.venue_name || venueMapRow.name,
                complex_name: venueMapRow.complex_name,
                province: venueMapRow.province,
                city: venueMapRow.city,
                district: venueMapRow.district,
                address: venueMapRow.address,
                postal_code: venueMapRow.postal_code,
                venue_phone: venueMapRow.phone,
                venue_description: venueMapRow.venue_description,
                neshan_code: venueMapRow.neshan_code,
                neshan_url: venueMapRow.neshan_url,
                geo_lat: venueMapRow.geo_lat,
                geo_lng: venueMapRow.geo_lng,
              }
            : undefined
        );

        const evInfo = db
          .prepare(
            `INSERT INTO events (
              title, slug, category_id, organizer, director, artists, cover_image, poster_image, gallery_json, promo_video_url,
              summary, description, summary_html, description_html, summary_style_json, description_style_json,
              pre_show_notice_html, pre_show_notice_style_json,
              venue_source, venue_name, complex_name, province, city, district, address, postal_code, venue_phone, venue_description,
              neshan_code, neshan_url, geo_lat, geo_lng, venue_snapshot_json,
              start_date, end_date, jalali_date_label,
              duration_minutes, age_limit, rules, contact_info, total_capacity, base_price_toman,
              has_seat_map, hall_map_id, hall_map_snapshot_json, sale_status, is_featured, seo_title, seo_description
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          )
          .run(
            String(ev.title).trim(),
            cleanSlug,
            Number(ev.category_id),
            String(ev.organizer || '').trim(),
            String(ev.director || '').trim(),
            String(ev.artists || '').trim(),
            cover,
            String(ev.poster_image || cover),
            JSON.stringify(Array.isArray(ev.gallery) ? ev.gallery : []),
            String(ev.promo_video_url || ''),
            summaryPlain,
            descriptionPlain,
            summaryHtml,
            descriptionHtml,
            summaryStyleJson,
            descriptionStyleJson,
            preShowNoticeHtml,
            preShowNoticeStyleJson,
            venueSnapshot.venue_source,
            venueSnapshot.venue_name,
            venueSnapshot.complex_name,
            venueSnapshot.province,
            venueSnapshot.city,
            venueSnapshot.district,
            venueSnapshot.address || venueSnapshot.venue_name,
            venueSnapshot.postal_code,
            venueSnapshot.venue_phone,
            venueSnapshot.venue_description,
            venueSnapshot.neshan_code,
            venueSnapshot.neshan_url,
            venueSnapshot.geo_lat,
            venueSnapshot.geo_lng,
            JSON.stringify(venueSnapshot),
            firstDate,
            lastDate,
            jalaliLabel,
            Number(ev.duration_minutes || 120),
            String(ev.age_limit || 'همه سنین'),
            String(ev.rules ?? '').trim(),
            String(ev.contact_info || venueSnapshot.venue_phone || '021-88901234'),
            totalCap,
            eventPricingRules.base_price_toman,
            hasAnySeated ? 1 : 0,
            eventHallMapId,
            eventSnapshotJson,
            finalStatus,
            `${ev.title} | خرید بلیت از تیکاما`,
            summaryPlain.slice(0, 160)
          );
        const eventId = Number(evInfo.lastInsertRowid);

        // Save event-level pricing rules & permanent seat locks
        db.prepare(
          `INSERT INTO event_pricing_rules (
            event_id, base_price_toman, section_prices_json, row_prices_json, seat_prices_json,
            permanent_locked_seats_json, permanent_lock_reasons_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          eventId,
          eventPricingRules.base_price_toman,
          JSON.stringify(eventPricingRules.section_prices || {}),
          JSON.stringify(eventPricingRules.row_prices || {}),
          JSON.stringify(eventPricingRules.seat_prices || {}),
          JSON.stringify(permanentLockedSeats),
          JSON.stringify(permanentLockReasons)
        );

        if (permanentLockedSeats.length > 0) {
          writeAuditLog(
            req.authUser!.id,
            req.authUser!.full_name,
            'event_permanent_locks_updated',
            'event',
            eventId,
            {
              added: permanentLockedSeats,
              removed: [],
              totalLocked: permanentLockedSeats.length,
              reasons: permanentLockReasons,
              source: 'wizard_commit',
            },
            req.ip
          );
        }

        // Save optional initial announcements
        if (Array.isArray(announcements) && announcements.length > 0) {
          const insAnn = db.prepare(`
            INSERT INTO event_announcements (
              event_id, title, body, text_color, bg_color, font_size, font_weight, icon, border_color, border_width, border_radius, layout_mode, sort_order, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          announcements.forEach((a: any, idx: number) => {
            if (!a?.title) return;
            insAnn.run(
              eventId,
              String(a.title),
              String(a.body || ''),
              String(a.text_color || '#F8FAFC'),
              String(a.bg_color || '#1E1B4B'),
              String(a.font_size || '14px'),
              String(a.font_weight || '600'),
              String(a.icon || 'megaphone'),
              String(a.border_color || '#7C3AED'),
              Number(a.border_width ?? 1),
              Number(a.border_radius ?? 14),
              a.layout_mode === 'inline' ? 'inline' : 'full',
              Number(a.sort_order ?? idx),
              a.is_active === false ? 0 : 1
            );
          });
        }

        // Save optional initial content blocks
        if (Array.isArray(contentBlocks) && contentBlocks.length > 0) {
          const insBlk = db.prepare(`
            INSERT INTO event_content_blocks (
              event_id, title, body, text_color, bg_color, font_family, font_size, font_weight, padding_px, border_color, border_radius, icon, image_url, sort_order, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          contentBlocks.forEach((blk: any, idx: number) => {
            if (!blk?.title) return;
            insBlk.run(
              eventId,
              String(blk.title),
              String(blk.body || ''),
              String(blk.text_color || '#E2E8F0'),
              String(blk.bg_color || '#121524'),
              String(blk.font_family || 'Vazirmatn'),
              String(blk.font_size || '14px'),
              String(blk.font_weight || '400'),
              Number(blk.padding_px ?? 20),
              String(blk.border_color || '#272C44'),
              Number(blk.border_radius ?? 16),
              String(blk.icon || 'file-text'),
              String(blk.image_url || ''),
              Number(blk.sort_order ?? idx),
              blk.is_active === false ? 0 : 1
            );
          });
        }

        // Save optional custom ticket template for event
        if (ticketTemplate && ticketTemplate.enabled !== false) {
          const tplInfo = db
            .prepare(
              `INSERT INTO ticket_templates (
                event_id, name, bg_color, card_color, primary_color, secondary_color, accent_color, text_color,
                font_family, show_poster, show_logo, header_note, footer_note, layout_style, version
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
            )
            .run(
              eventId,
              String(ticketTemplate.name || `قالب اختصاصی ${ev.title}`),
              String(ticketTemplate.bg_color || '#FFFFFF'),
              String(ticketTemplate.card_color || '#F8FAFC'),
              String(ticketTemplate.primary_color || '#7C3AED'),
              String(ticketTemplate.secondary_color || '#0F172A'),
              String(ticketTemplate.accent_color || '#38BDF8'),
              String(ticketTemplate.text_color || '#0F172A'),
              String(ticketTemplate.font_family || 'Vazirmatn'),
              ticketTemplate.show_poster === false ? 0 : 1,
              ticketTemplate.show_logo === false ? 0 : 1,
              String(ticketTemplate.header_note || 'بلیت رسمی و معتبر سامانه تیکاما'),
              String(ticketTemplate.footer_note || 'ارائه این بلیت با کد QR خوانا در گیت ورودی الزامی است.'),
              ['poster_hero', 'classic', 'minimal', 'modern', 'cinema'].includes(ticketTemplate.layout_style) ? ticketTemplate.layout_style : 'poster_hero'
            );
          db.prepare('UPDATE events SET ticket_template_id = ? WHERE id = ?').run(Number(tplInfo.lastInsertRowid), eventId);
        }

        const insSession = db.prepare(`
          INSERT INTO event_sessions (
            event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman,
            sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent,
            sale_starts_at, sale_ends_at, badge_text, badge_color, badge_active, allow_late_rep_sale,
            discount_enabled, discount_percent,
            access_status, rep_access_enabled, online_sale_status, timer_enabled, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const createdSessionIds: number[] = [];
        for (const s of sessList) {
          const isSeated = s.sale_type === 'seated';
          const sessionPrice = isSeated ? eventPricingRules.base_price_toman : Number(s.price_toman || eventPricingRules.base_price_toman || 350000);
          const ctrl = normalizeSessionControls(s);
          const sDiscPct = Math.min(100, Math.max(0, Number(s.discount_percent ?? 0) || 0));
          const sDiscEnabled = s.discount_enabled && sDiscPct > 0 ? 1 : 0;

          const sInfo = insSession.run(
            eventId,
            String(s.title || `سانس ${s.jalali_date} ساعت ${s.start_time}`).trim(),
            String(s.session_date),
            String(s.jalali_date),
            String(s.start_time),
            String(s.end_time || ''),
            isSeated ? activeSeatCount : Number(s.capacity || 60),
            sessionPrice,
            isSeated ? 'seated' : 'capacity',
            isSeated ? eventHallMapId : null,
            isSeated ? eventSnapshotJson : '',
            Number(s.site_commission_percent ?? 5),
            ctrl.sale_starts_at,
            normalizeSaleTimestampTehran(s.sale_ends_at),
            String(s.badge_text || ''),
            String(s.badge_color || 'violet'),
            0,
            s.allow_late_rep_sale ? 1 : 0,
            sDiscEnabled,
            sDiscEnabled ? sDiscPct : 0,
            ctrl.access_status,
            ctrl.rep_access_enabled,
            ctrl.online_sale_status,
            ctrl.timer_enabled,
            ctrl.status
          );
          const sessionId = Number(sInfo.lastInsertRowid);
          createdSessionIds.push(sessionId);
          if (Array.isArray(s.tags)) {
            syncSessionTags(sessionId, s.tags);
          }

          if (isSeated) {
            if (eventSeatsSpec) {
              // Each seated session gets its OWN independent hall_seats records priced by Event Pricing Rules!
              instantiateSessionSeatsFromSnapshot(sessionId, eventSeatsSpec, undefined, [], eventPricingRules);
              const minSeat = db.prepare(`SELECT MIN(price_toman) as p FROM hall_seats WHERE session_id = ? AND status NOT IN ('blocked', 'permanent_locked')`).get(sessionId) as { p: number | null };
              if (minSeat?.p != null) {
                db.prepare('UPDATE event_sessions SET price_toman = ? WHERE id = ?').run(minSeat.p, sessionId);
              }
            } else {
              generateSeatsForSession(sessionId, sessionPrice, 6, 10);
            }
          }
        }

        if (draftId) {
          db.prepare('DELETE FROM event_drafts WHERE id = ?').run(Number(draftId));
        }

        if (ev.show_in_slider) {
          syncEventHeroBanner(eventId, true, String(ev.title || ''));
        }

        writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_wizard_committed', 'event', eventId, { publishMode, sessionCount: sessList.length, hallMapId: eventHallMapId, slug: cleanSlug }, req.ip);
        return { eventId, slug: cleanSlug, sessionIds: createdSessionIds };
      });

      const result = commitTx.immediate();
      res.json({ ok: true, eventId: result.eventId, slug: result.slug, sessionIds: result.sessionIds });
    } catch (err: any) {
      res.status(409).json({ error: err.message?.includes('UNIQUE') ? 'آدرس اختصاصی (Slug) رویداد تکراری است؛ لطفاً آدرس یکتایی انتخاب کنید.' : err.message });
    }
  });

  router.put('/api/admin/events/:id/bestseller-flag', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const exclude = req.body?.exclude_from_bestsellers ? 1 : 0;
    db.prepare('UPDATE events SET exclude_from_bestsellers = ? WHERE id = ?').run(exclude, id);
    res.json({ ok: true });
  });

  // =========================================================================
  // E. FULL SESSIONS MANAGEMENT (EDIT, COPY, SCHEDULE, BADGES, LATE-SALE OVERRIDE)
  // =========================================================================

  router.get('/api/admin/sessions', requireSuperAdmin, (req, res) => {
    const { event_id, search } = req.query;
    let sql = `
      SELECT s.*, e.title as event_title, e.city, hm.name as hall_map_name,
             (SELECT COUNT(*) FROM tickets t WHERE t.session_id = s.id AND t.status IN ('valid', 'used') AND t.deleted_at IS NULL) as issued_tickets_count
      FROM event_sessions s
      JOIN events e ON e.id = s.event_id
      LEFT JOIN hall_maps hm ON hm.id = s.hall_map_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (event_id && event_id !== 'all') {
      sql += ' AND s.event_id = ?';
      params.push(Number(event_id));
    }
    if (search) {
      sql += ' AND (s.title LIKE ? OR s.jalali_date LIKE ? OR s.start_time LIKE ? OR e.title LIKE ?)';
      const q = `%${String(search).trim()}%`;
      params.push(q, q, q, q);
    }
    sql += ' ORDER BY s.session_date DESC, s.start_time ASC LIMIT 200';
    const rows = db.prepare(sql).all(...params) as any[];
    const enriched = attachTagsToSessions(rows.map((s) => ({ ...s, availability: evaluateSessionAvailability(s, req.authUser) })));
    res.json({ sessions: enriched });
  });

  router.put('/api/admin/sessions/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سانس مورد نظر یافت نشد.' });
      return;
    }

    const issuedTicketsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE session_id = ? AND status IN ('valid', 'used')`).get(id) as { c: number }
    ).c;

    // Validate capacity cannot drop below already-issued tickets (purchased + guest)
    if (b.capacity != null && Number(b.capacity) < issuedTicketsCount) {
      res.status(400).json({
        error: `ظرفیت سانس نمی‌تواند کمتر از تعداد بلیت‌های صادرشده (${issuedTicketsCount} بلیت شامل فروش و مهمان) باشد.`,
      });
      return;
    }

    const dateChanged = b.session_date && String(b.session_date) !== String(existing.session_date);
    const timeChanged = b.start_time && String(b.start_time) !== String(existing.start_time);

    // Require explicit admin confirmation when changing date/time of a session with issued tickets
    if (issuedTicketsCount > 0 && (dateChanged || timeChanged) && !b.confirmScheduleChange) {
      res.status(409).json({
        requiresScheduleConfirmation: true,
        issuedTicketsCount,
        oldSchedule: { session_date: existing.session_date, jalali_date: existing.jalali_date, start_time: existing.start_time },
        newSchedule: {
          session_date: b.session_date || existing.session_date,
          jalali_date: b.jalali_date || existing.jalali_date,
          start_time: b.start_time || existing.start_time,
        },
        error: `برای این سانس ${issuedTicketsCount} بلیت (عادی یا مهمان) صادر شده است. تغییر تاریخ یا ساعت اجرا مستقیماً روی بلیت‌های قبلی اثر می‌گذارد و نیاز به تأیید مجدد و اطلاع‌رسانی به دارندگان بلیت دارد.`,
      });
      return;
    }

    const ctrl = normalizeSessionControls(b, existing);

    const nextDiscountPercent =
      b.discount_percent !== undefined
        ? Math.min(100, Math.max(0, Number(b.discount_percent) || 0))
        : Math.min(100, Math.max(0, Number(existing.discount_percent) || 0));
    const nextDiscountEnabled =
      b.discount_enabled !== undefined
        ? (b.discount_enabled && nextDiscountPercent > 0 ? 1 : 0)
        : (Number(existing.discount_enabled || 0) === 1 && nextDiscountPercent > 0 ? 1 : 0);

    const updateTx = db.transaction(() => {
      db.prepare(
        `UPDATE event_sessions SET
          title = COALESCE(?, title),
          session_date = COALESCE(?, session_date),
          jalali_date = COALESCE(?, jalali_date),
          start_time = COALESCE(?, start_time),
          end_time = COALESCE(?, end_time),
          capacity = COALESCE(?, capacity),
          price_toman = COALESCE(?, price_toman),
          site_commission_percent = COALESCE(?, site_commission_percent),
          sale_starts_at = ?,
          sale_ends_at = ?,
          badge_text = COALESCE(?, badge_text),
          badge_color = COALESCE(?, badge_color),
          badge_active = COALESCE(?, badge_active),
          allow_late_rep_sale = COALESCE(?, allow_late_rep_sale),
          discount_enabled = ?,
          discount_percent = ?,
          access_status = ?,
          rep_access_enabled = ?,
          online_sale_status = ?,
          timer_enabled = ?,
          status = ?
         WHERE id = ?`
      ).run(
        b.title ?? null,
        b.session_date ?? null,
        b.jalali_date ?? null,
        b.start_time ?? null,
        b.end_time ?? null,
        b.capacity != null ? Number(b.capacity) : null,
        b.price_toman != null ? Number(b.price_toman) : null,
        b.site_commission_percent != null ? Number(b.site_commission_percent) : null,
        ctrl.sale_starts_at,
        b.sale_ends_at === undefined ? normalizeSaleTimestampTehran(existing.sale_ends_at) : normalizeSaleTimestampTehran(b.sale_ends_at),
        b.badge_text ?? null,
        b.badge_color ?? null,
        b.badge_active !== undefined ? (b.badge_active ? 1 : 0) : null,
        b.allow_late_rep_sale !== undefined ? (b.allow_late_rep_sale ? 1 : 0) : null,
        nextDiscountEnabled,
        nextDiscountEnabled ? nextDiscountPercent : 0,
        ctrl.access_status,
        ctrl.rep_access_enabled,
        ctrl.online_sale_status,
        ctrl.timer_enabled,
        ctrl.status,
        id
      );

      if (Array.isArray(b.tags)) {
        syncSessionTags(id, b.tags);
      }

      // If schedule changed on a session with issued tickets, queue buyer notifications & log explicit schedule change audit
      let notifiedBuyers = 0;
      if (issuedTicketsCount > 0 && (dateChanged || timeChanged)) {
        const evRow = db.prepare('SELECT title FROM events WHERE id = ?').get(existing.event_id) as { title: string } | undefined;
        const buyers = db
          .prepare(`SELECT DISTINCT buyer_mobile FROM tickets WHERE session_id = ? AND status IN ('valid', 'used') AND buyer_mobile != ''`)
          .all(id) as { buyer_mobile: string }[];
        const newJDate = b.jalali_date || existing.jalali_date;
        const newTime = b.start_time || existing.start_time;
        for (const buyer of buyers) {
          setImmediate(() => {
            dispatchRealSmsEvent('session_schedule_changed', buyer.buyer_mobile, {
              event_title: evRow?.title || '',
              old_date: existing.jalali_date,
              old_time: existing.start_time,
              new_date: newJDate,
              new_time: newTime,
            }).catch(() => {});
          });
          notifiedBuyers += 1;
        }
        writeAuditLog(
          req.authUser!.id,
          req.authUser!.full_name,
          'session_schedule_changed_with_tickets',
          'session',
          id,
          {
            issuedTicketsCount,
            notifiedBuyers,
            before: { session_date: existing.session_date, jalali_date: existing.jalali_date, start_time: existing.start_time },
            after: { session_date: b.session_date || existing.session_date, jalali_date: newJDate, start_time: newTime },
          },
          req.ip
        );
      } else {
        writeAuditLog(
          req.authUser!.id,
          req.authUser!.full_name,
          'session_updated',
          'session',
          id,
          {
            access_status: ctrl.access_status,
            rep_access_enabled: ctrl.rep_access_enabled,
            online_sale_status: ctrl.online_sale_status,
            timer_enabled: ctrl.timer_enabled,
            status: ctrl.status,
            capacity: b.capacity,
          },
          req.ip
        );
      }
      return { notifiedBuyers };
    });

    const outcome = updateTx.immediate();
    syncEventArchiveStates(Number(existing.event_id));
    const updatedSession = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(id) as any;
    res.json({
      ok: true,
      ...outcome,
      session: updatedSession
        ? { ...updatedSession, tags: getSessionTags(id), availability: evaluateSessionAvailability(updatedSession, req.authUser) }
        : null,
    });
  });

  router.delete('/api/admin/sessions/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    try {
      const delTx = db.transaction(() => {
        const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(id) as Record<string, any> | undefined;
        if (!session) throw Object.assign(new Error('سانس مورد نظر یافت نشد.'), { statusCode: 404 });

        const issuedTicketsCount = (
          db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE session_id = ?`).get(id) as { c: number }
        ).c;
        const guestTicketsCount = (
          db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE session_id = ? AND is_guest = 1`).get(id) as { c: number }
        ).c;
        if (issuedTicketsCount > 0) {
          const reason =
            guestTicketsCount > 0
              ? `برای این سانس ${issuedTicketsCount} بلیت (شامل ${guestTicketsCount} بلیت نماینده/مهمان) ثبت شده است. حذف مستقیم سانس دارای سابقه بلیت مجاز نیست؛ از گزینه «توقف فروش» یا «لغو سانس» استفاده کنید.`
              : `برای این سانس ${issuedTicketsCount} بلیت صادر شده است. حذف مستقیم سانس دارای بلیت مجاز نیست؛ برای حفظ سوابق مالی و تاریخی، فروش سانس را متوقف کنید.`;
          throw Object.assign(new Error(reason), { statusCode: 409, code: 'HAS_ISSUED_TICKETS', issuedTicketsCount, guestTicketsCount });
        }

        const paidOrders = (
          db.prepare(`SELECT COUNT(*) as c FROM orders WHERE session_id = ? AND status IN ('paid', 'completed', 'refunded')`).get(id) as { c: number }
        ).c;
        if (paidOrders > 0) {
          throw Object.assign(
            new Error(`برای این سانس ${paidOrders} سفارش مالی ثبت‌شده وجود دارد و جهت حفظ تاریخچه مالی قابل حذف نیست.`),
            { statusCode: 409, code: 'HAS_FINANCIAL_ORDERS', paidOrders }
          );
        }

        db.prepare('DELETE FROM hall_seats WHERE session_id = ?').run(id);
        db.prepare('DELETE FROM orders WHERE session_id = ?').run(id);
        db.prepare('DELETE FROM event_sessions WHERE id = ?').run(id);

        writeAuditLog(
          req.authUser!.id,
          req.authUser!.full_name,
          'session_deleted',
          'session',
          id,
          { event_id: session.event_id, title: session.title },
          req.ip
        );
        return { deleted: true };
      });

      const result = delTx.immediate();
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(err.statusCode || 400).json({
        error: err.message || 'خطا در حذف سانس',
        code: err.code,
        issuedTicketsCount: err.issuedTicketsCount,
        guestTicketsCount: err.guestTicketsCount,
      });
    }
  });

  router.post('/api/admin/sessions/:id/copy', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const src = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!src) {
      res.status(404).json({ error: 'سانس یافت نشد.' });
      return;
    }
    const copyTx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO event_sessions (
            event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman,
            sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent,
            sale_starts_at, sale_ends_at, badge_text, badge_color, badge_active, allow_late_rep_sale,
            discount_enabled, discount_percent,
            access_status, rep_access_enabled, online_sale_status, timer_enabled, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          src.event_id,
          `${src.title} (کپی)`,
          src.session_date,
          src.jalali_date,
          src.start_time,
          src.end_time,
          src.capacity,
          src.price_toman,
          src.sale_type,
          src.hall_map_id,
          src.hall_map_snapshot_json,
          src.site_commission_percent,
          src.sale_starts_at,
          src.sale_ends_at,
          src.badge_text,
          src.badge_color,
          src.badge_active,
          src.allow_late_rep_sale || 0,
          Number(src.discount_enabled || 0) === 1 && Number(src.discount_percent || 0) > 0 ? 1 : 0,
          Number(src.discount_enabled || 0) === 1 ? Number(src.discount_percent || 0) : 0,
          src.access_status || 'public',
          src.rep_access_enabled ?? 1,
          src.online_sale_status === 'sold_out' ? 'active' : src.online_sale_status || 'active',
          src.timer_enabled || 0,
          src.status === 'cancelled' || src.status === 'sold_out' ? 'on_sale' : src.status || 'on_sale'
        );
      const newSessionId = Number(info.lastInsertRowid);
      const srcTags = getSessionTags(id);
      if (srcTags.length > 0) {
        syncSessionTags(newSessionId, srcTags);
      }
      if (src.sale_type === 'seated') {
        const evRules = getEventPricingRules(Number(src.event_id), Number(src.price_toman || 0));
        const permSet = new Set(evRules.permanent_locked_seats || []);
        const permReasons = evRules.permanent_lock_reasons || {};
        const srcSeats = db.prepare('SELECT * FROM hall_seats WHERE session_id = ?').all(id) as any[];
        const insSeat = db.prepare(`
          INSERT INTO hall_seats (
            session_id, section_name, section_id, row_id, row_label, seat_number, seat_code,
            price_toman, status, pos_x, pos_y, seat_size, rotation, section_color, is_guest_zone, permanent_lock_reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        let sellableCap = 0;
        for (const st of srcSeats) {
          const isPermLocked = st.status === 'permanent_locked' || permSet.has(st.seat_code);
          const nextStatus = st.status === 'blocked' ? 'blocked' : isPermLocked ? 'permanent_locked' : 'available';
          const reason = isPermLocked ? (permReasons[st.seat_code] || st.permanent_lock_reason || 'قفل دائمی توسط مدیریت') : '';
          if (nextStatus === 'available') sellableCap += 1;
          insSeat.run(
            newSessionId,
            st.section_name,
            st.section_id || '',
            st.row_id || '',
            st.row_label,
            st.seat_number,
            st.seat_code,
            st.price_toman,
            nextStatus,
            st.pos_x,
            st.pos_y,
            st.seat_size || 34,
            st.rotation || 0,
            st.section_color,
            st.is_guest_zone || 0,
            reason
          );
        }
        db.prepare('UPDATE event_sessions SET capacity = ? WHERE id = ?').run(sellableCap, newSessionId);
      }
      return newSessionId;
    });
    const newId = copyTx();
    const copiedSession = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(newId) as any;
    res.json({
      ok: true,
      id: newId,
      session: copiedSession ? { ...copiedSession, tags: getSessionTags(newId) } : null,
    });
  });

  // Independent Unlimited Session Tags CRUD
  router.get('/api/admin/sessions/:id/tags', requireSuperAdmin, (req, res) => {
    const sessionId = Number(req.params.id);
    const exists = db.prepare('SELECT id FROM event_sessions WHERE id = ?').get(sessionId);
    if (!exists) {
      res.status(404).json({ error: 'سانس یافت نشد.' });
      return;
    }
    res.json({ tags: getSessionTags(sessionId) });
  });

  router.post('/api/admin/sessions/:id/tags', requireSuperAdmin, (req, res) => {
    const sessionId = Number(req.params.id);
    const exists = db.prepare('SELECT id FROM event_sessions WHERE id = ?').get(sessionId);
    if (!exists) {
      res.status(404).json({ error: 'سانس یافت نشد.' });
      return;
    }
    const label = String(req.body?.label || '').trim().slice(0, 64);
    if (!label) {
      res.status(400).json({ error: 'عنوان تگ نمی‌تواند خالی باشد.' });
      return;
    }
    const color = normalizeTagColor(req.body?.color);
    const maxSortRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM session_tags WHERE session_id = ?')
      .get(sessionId) as { m: number };
    const sortOrder =
      req.body?.sort_order !== undefined && req.body?.sort_order !== null
        ? Number(req.body.sort_order)
        : Number(maxSortRow?.m ?? -1) + 1;
    const info = db
      .prepare('INSERT INTO session_tags (session_id, label, color, sort_order) VALUES (?, ?, ?, ?)')
      .run(sessionId, label, color, Number.isFinite(sortOrder) ? sortOrder : 0);
    const tag = db.prepare('SELECT * FROM session_tags WHERE id = ?').get(Number(info.lastInsertRowid));
    res.status(201).json({ ok: true, tag, tags: getSessionTags(sessionId) });
  });

  router.put('/api/admin/sessions/:id/tags/:tagId', requireSuperAdmin, (req, res) => {
    const sessionId = Number(req.params.id);
    const tagId = Number(req.params.tagId);
    const existingTag = db
      .prepare('SELECT * FROM session_tags WHERE id = ? AND session_id = ?')
      .get(tagId, sessionId) as Record<string, any> | undefined;
    if (!existingTag) {
      res.status(404).json({ error: 'تگ مورد نظر یافت نشد.' });
      return;
    }
    const nextLabel =
      req.body?.label !== undefined ? String(req.body.label).trim().slice(0, 64) : String(existingTag.label);
    if (!nextLabel) {
      res.status(400).json({ error: 'عنوان تگ نمی‌تواند خالی باشد.' });
      return;
    }
    const nextColor = req.body?.color !== undefined ? normalizeTagColor(req.body.color) : normalizeTagColor(existingTag.color);
    const nextSort =
      req.body?.sort_order !== undefined && Number.isFinite(Number(req.body.sort_order))
        ? Number(req.body.sort_order)
        : Number(existingTag.sort_order || 0);
    db.prepare('UPDATE session_tags SET label = ?, color = ?, sort_order = ? WHERE id = ? AND session_id = ?').run(
      nextLabel,
      nextColor,
      nextSort,
      tagId,
      sessionId
    );
    const tag = db.prepare('SELECT * FROM session_tags WHERE id = ?').get(tagId);
    res.json({ ok: true, tag, tags: getSessionTags(sessionId) });
  });

  router.delete('/api/admin/sessions/:id/tags/:tagId', requireSuperAdmin, (req, res) => {
    const sessionId = Number(req.params.id);
    const tagId = Number(req.params.tagId);
    const info = db.prepare('DELETE FROM session_tags WHERE id = ? AND session_id = ?').run(tagId, sessionId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'تگ مورد نظر یافت نشد.' });
      return;
    }
    res.json({ ok: true, tags: getSessionTags(sessionId) });
  });

  // =========================================================================
  // F. TICKETS MANAGEMENT (ALL, GUEST, USED, UNUSED, CANCELLED)
  // =========================================================================

  router.get('/api/admin/tickets', requireSuperAdmin, (req, res) => {
    const { filter, search } = req.query;
    let sql = `
      SELECT t.*, e.title as event_title, s.title as session_title, s.session_date, s.jalali_date, s.start_time,
             o.order_number, o.ticket_number as order_ticket_number, sr.rep_code
      FROM tickets t
      JOIN events e ON e.id = t.event_id
      JOIN event_sessions s ON s.id = t.session_id
      LEFT JOIN orders o ON o.id = t.order_id
      LEFT JOIN sales_representatives sr ON sr.id = t.issued_by_rep_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (filter === 'guest') sql += ' AND t.is_guest = 1 AND t.deleted_at IS NULL';
    else if (filter === 'used') sql += ` AND t.status = 'used' AND t.deleted_at IS NULL`;
    else if (filter === 'unused') sql += ` AND t.status = 'valid' AND t.deleted_at IS NULL`;
    else if (filter === 'cancelled') sql += ` AND (t.status IN ('cancelled', 'refunded') OR t.deleted_at IS NOT NULL)`;
    else sql += ' AND t.deleted_at IS NULL';

    if (search) {
      const normalized = normalizeDigitsToAscii(String(search).trim());
      sql += ' AND (t.ticket_number LIKE ? OR t.ticket_code LIKE ? OR t.buyer_name LIKE ? OR t.buyer_mobile LIKE ? OR e.title LIKE ?)';
      const q = `%${normalized}%`;
      params.push(q, q, q, q, q);
    }
    sql += ' ORDER BY t.created_at DESC LIMIT 200';
    res.json({ tickets: db.prepare(sql).all(...params) });
  });

  router.post('/api/admin/tickets/:id/cancel', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const tx = db.transaction(() => {
      const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) as any;
      if (!t) throw new Error('بلیت یافت نشد.');
      if (t.status === 'cancelled') throw new Error('بلیت قبلاً لغو شده است.');

      db.prepare(`UPDATE tickets SET status = 'cancelled' WHERE id = ?`).run(id);
      db.prepare(`UPDATE hall_seats SET status = 'available', guest_ticket_id = NULL, issued_by_rep_id = NULL, order_id = NULL WHERE session_id = ? AND (guest_ticket_id = ? OR seat_code = ?)`).run(
        t.session_id,
        id,
        t.seat_label
      );
      if (t.is_guest) {
        db.prepare(`UPDATE event_sessions SET guest_count = MAX(0, guest_count - 1), status = 'on_sale' WHERE id = ?`).run(t.session_id);
      } else {
        db.prepare(`UPDATE event_sessions SET sold_count = MAX(0, sold_count - 1), status = 'on_sale' WHERE id = ?`).run(t.session_id);
      }
      db.prepare(`INSERT INTO capacity_change_history (session_id, delta, reason, actor_user_id) VALUES (?, 1, ?, ?)`).run(
        t.session_id,
        `لغو بلیت ${t.ticket_code}`,
        req.authUser!.id
      );
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'ticket_cancelled', 'ticket', id, { ticket_code: t.ticket_code }, req.ip);
    });
    try {
      tx.immediate();
      res.json({ ok: true });
    } catch (e: any) {
      res.status(409).json({ error: e.message });
    }
  });

  // =========================================================================
  // G. COMMENTS MODERATION (PENDING / APPROVED / REJECTED + VERIFIED BUYER)
  // =========================================================================

  const buildReviewsFilterSql = (opts: { status?: string; eventId?: number | null; search?: string }) => {
    const clauses: string[] = ['1=1'];
    const params: unknown[] = [];

    const allowedStatuses = new Set(['pending', 'approved', 'rejected']);
    if (opts.status && opts.status !== 'all' && allowedStatuses.has(opts.status)) {
      clauses.push('r.status = ?');
      params.push(opts.status);
    }

    if (opts.eventId && Number.isFinite(opts.eventId) && opts.eventId > 0) {
      clauses.push('r.event_id = ?');
      params.push(Math.floor(opts.eventId));
    }

    const q = String(opts.search || '').trim();
    if (q.length > 0) {
      const like = `%${q}%`;
      const numId = /^\d+$/.test(q) ? Number(q) : -1;
      clauses.push(`(
        u.full_name LIKE ?
        OR u.mobile LIKE ?
        OR r.comment LIKE ?
        OR e.title LIKE ?
        OR EXISTS (
          SELECT 1 FROM orders o
          WHERE o.event_id = r.event_id
            AND o.user_id = r.user_id
            AND (o.order_number LIKE ? OR (? > 0 AND o.id = ?))
        )
      )`);
      params.push(like, like, like, like, like, numId, numId);
    }

    return { whereSql: clauses.join(' AND '), params };
  };

  router.get('/api/admin/reviews', requireSuperAdmin, (req, res) => {
    const status = String(req.query.status || 'all').trim();
    const rawEventId = String(req.query.eventId || 'all').trim();
    const eventId = rawEventId !== 'all' && /^\d+$/.test(rawEventId) ? Number(rawEventId) : null;
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
    const offset = (page - 1) * limit;

    const filter = buildReviewsFilterSql({ status, eventId, search });
    const countsFilter = buildReviewsFilterSql({ status: 'all', eventId, search });

    const countRow = db
      .prepare(
        `SELECT COUNT(*) as total
         FROM event_reviews r
         JOIN users u ON u.id = r.user_id
         JOIN events e ON e.id = r.event_id
         WHERE ${filter.whereSql}`
      )
      .get(...filter.params) as { total: number };

    const totalCount = Number(countRow?.total || 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const safePage = Math.min(page, totalPages);
    const safeOffset = (safePage - 1) * limit;

    const reviews = db
      .prepare(
        `SELECT r.*,
                u.full_name as author_name,
                u.mobile as author_mobile,
                e.title as event_title,
                e.slug as event_slug,
                (
                  SELECT o.order_number
                  FROM orders o
                  WHERE o.event_id = r.event_id AND o.user_id = r.user_id
                  ORDER BY CASE WHEN o.status = 'paid' THEN 0 ELSE 1 END, o.id DESC
                  LIMIT 1
                ) as related_order_number,
                (
                  SELECT o.id
                  FROM orders o
                  WHERE o.event_id = r.event_id AND o.user_id = r.user_id
                  ORDER BY CASE WHEN o.status = 'paid' THEN 0 ELSE 1 END, o.id DESC
                  LIMIT 1
                ) as related_order_id
         FROM event_reviews r
         JOIN users u ON u.id = r.user_id
         JOIN events e ON e.id = r.event_id
         WHERE ${filter.whereSql}
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...filter.params, limit, safeOffset);

    const statusRows = db
      .prepare(
        `SELECT r.status, COUNT(*) as cnt
         FROM event_reviews r
         JOIN users u ON u.id = r.user_id
         JOIN events e ON e.id = r.event_id
         WHERE ${countsFilter.whereSql}
         GROUP BY r.status`
      )
      .all(...countsFilter.params) as { status: string; cnt: number }[];

    const statusCounts = { pending: 0, approved: 0, rejected: 0, all: 0 };
    for (const row of statusRows) {
      const c = Number(row.cnt || 0);
      if (row.status === 'pending') statusCounts.pending = c;
      else if (row.status === 'approved') statusCounts.approved = c;
      else if (row.status === 'rejected') statusCounts.rejected = c;
      statusCounts.all += c;
    }

    const loyaltyMap = getUsersLoyaltyMap(reviews.map((r: any) => Number(r.user_id)));
    const enrichedReviews = reviews.map((r: any) => {
      const evMap = computeEventVerifiedBuyerMap(Number(r.event_id), [Number(r.user_id)]);
      const vb = evMap.get(Number(r.user_id));
      const repliesCnt = (
        db.prepare(`SELECT COUNT(*) as c FROM review_replies WHERE review_id = ? AND status != 'deleted'`).get(r.id) as { c: number }
      ).c;
      const pendingRepliesCnt = (
        db.prepare(`SELECT COUNT(*) as c FROM review_replies WHERE review_id = ? AND status = 'pending'`).get(r.id) as { c: number }
      ).c;
      const pendingReportsCnt = (
        db.prepare(`SELECT COUNT(*) as c FROM review_reports WHERE target_type = 'review' AND target_id = ? AND status = 'pending'`).get(r.id) as { c: number }
      ).c;
      return {
        ...r,
        is_verified_buyer: vb?.verified ? 1 : 0,
        related_order_number: vb?.orderNumber || '',
        related_order_id: vb?.orderId || null,
        loyalty_tier: loyaltyMap.get(Number(r.user_id)) || null,
        replies_count: Number(repliesCnt || 0),
        pending_replies_count: Number(pendingRepliesCnt || 0),
        pending_reports_count: Number(pendingReportsCnt || 0),
      };
    });

    res.json({
      reviews: enrichedReviews,
      totalCount,
      page: safePage,
      limit,
      totalPages,
      statusCounts,
    });
  });

  router.put('/api/admin/reviews/batch-moderate', requireSuperAdmin, (req, res) => {
    const body = req.body || {};
    const status = String(body.status || '');
    if (status !== 'approved' && status !== 'rejected') {
      res.status(400).json({ error: 'وضعیت انتخاب‌شده نامعتبر است. فقط approved یا rejected مجاز است.' });
      return;
    }
    const rejectionReason = status === 'rejected' ? String(body.rejection_reason || '').trim().slice(0, 500) : '';
    const adminId = req.authUser!.id;

    let affectedCount = 0;
    let scopeLabel = '';

    try {
      const tx = db.transaction(() => {
        if (Array.isArray(body.reviewIds) && body.reviewIds.length > 0) {
          const validIds = Array.from(
            new Set(
              body.reviewIds
                .map((x: unknown) => Number(x))
                .filter((n: number) => Number.isInteger(n) && n > 0)
            )
          );
          if (validIds.length === 0) {
            throw new Error('INVALID_IDS');
          }
          if (validIds.length > 1000) {
            throw new Error('TOO_MANY_IDS');
          }
          const placeholders = validIds.map(() => '?').join(',');
          const info = db
            .prepare(
              `UPDATE event_reviews
               SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now')
               WHERE id IN (${placeholders})`
            )
            .run(status, rejectionReason, adminId, ...validIds);
          affectedCount = Number(info.changes || 0);
          scopeLabel = 'selected_ids';
        } else if (body.applyToAllFiltered) {
          const rawEventId = body.eventId !== undefined && body.eventId !== null && String(body.eventId) !== 'all'
            ? Number(body.eventId)
            : null;
          const filter = buildReviewsFilterSql({
            status: body.filterStatus ? String(body.filterStatus) : 'all',
            eventId: rawEventId && Number.isInteger(rawEventId) && rawEventId > 0 ? rawEventId : null,
            search: body.filterSearch ? String(body.filterSearch) : '',
          });
          const targetRows = db
            .prepare(
              `SELECT r.id
               FROM event_reviews r
               JOIN users u ON u.id = r.user_id
               JOIN events e ON e.id = r.event_id
               WHERE ${filter.whereSql}`
            )
            .all(...filter.params) as { id: number }[];
          const ids = targetRows.map((row) => row.id);
          if (ids.length > 0) {
            const stmt = db.prepare(
              `UPDATE event_reviews
               SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now')
               WHERE id = ?`
            );
            for (const id of ids) {
              affectedCount += Number(stmt.run(status, rejectionReason, adminId, id).changes || 0);
            }
          }
          scopeLabel = 'filtered_all';
        } else if (body.eventId !== undefined && body.eventId !== null && String(body.eventId) !== 'all') {
          const evId = Number(body.eventId);
          if (!Number.isInteger(evId) || evId <= 0) {
            throw new Error('INVALID_EVENT');
          }
          const info = db
            .prepare(
              `UPDATE event_reviews
               SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now')
               WHERE event_id = ?`
            )
            .run(status, rejectionReason, adminId, evId);
          affectedCount = Number(info.changes || 0);
          scopeLabel = `event_${evId}`;
        } else {
          throw new Error('MISSING_TARGET');
        }
      });

      tx();
    } catch (err: any) {
      if (err?.message === 'INVALID_IDS') {
        res.status(400).json({ error: 'شناسه دیدگاه‌های انتخاب‌شده نامعتبر است.' });
        return;
      }
      if (err?.message === 'TOO_MANY_IDS') {
        res.status(400).json({ error: 'حداکثر ۱۰۰۰ دیدگاه در هر عملیات گروهی مجاز است.' });
        return;
      }
      if (err?.message === 'INVALID_EVENT') {
        res.status(400).json({ error: 'شناسه رویداد نامعتبر است.' });
        return;
      }
      if (err?.message === 'MISSING_TARGET') {
        res.status(400).json({ error: 'هیچ دیدگاه یا رویدادی برای تغییر وضعیت گروهی مشخص نشده است.' });
        return;
      }
      res.status(500).json({ error: 'خطا در اجرای عملیات گروهی روی دیدگاه‌ها.' });
      return;
    }

    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      `reviews_batch_${status}`,
      'review_batch',
      scopeLabel,
      { affectedCount, rejectionReason },
      req.ip
    );
    res.json({ ok: true, affectedCount, status });
  });

  router.put('/api/admin/reviews/:id/moderate', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'شناسه دیدگاه نامعتبر است.' });
      return;
    }
    const rawStatus = String(req.body?.status || '');
    if (rawStatus !== 'approved' && rawStatus !== 'rejected') {
      res.status(400).json({ error: 'وضعیت نامعتبر است.' });
      return;
    }
    const rejectionReason = rawStatus === 'rejected' ? String(req.body?.rejection_reason || '').trim().slice(0, 500) : '';
    const info = db
      .prepare(
        `UPDATE event_reviews
         SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now')
         WHERE id = ?`
      )
      .run(rawStatus, rejectionReason, req.authUser!.id, id);
    if (Number(info.changes || 0) === 0) {
      res.status(404).json({ error: 'دیدگاه موردنظر یافت نشد.' });
      return;
    }
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, `review_${rawStatus}`, 'review', id, { rejectionReason }, req.ip);
    res.json({ ok: true, status: rawStatus });
  });

  router.delete('/api/admin/reviews/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'شناسه دیدگاه نامعتبر است.' });
      return;
    }
    db.prepare('DELETE FROM event_reviews WHERE id = ?').run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'review_deleted', 'review', id, {}, req.ip);
    res.json({ ok: true });
  });

  // =========================================================================
  // H. SALES REPRESENTATIVE PANEL APIs (/salers — 4 SECTIONS, ZERO COMMISSIONS, ZERO LOCKS)
  // =========================================================================

  const getRepAllowedSections = (user: AuthUser): Record<SellerPanelSection, boolean> => ({
    issue: hasSellerSectionAccess(user, 'issue'),
    tickets: hasSellerSectionAccess(user, 'tickets'),
    online_report: hasSellerSectionAccess(user, 'online_report'),
    check_in: hasSellerSectionAccess(user, 'check_in'),
  });

  const ensureRepCanAccessEvent = (user: AuthUser, eventId: number): boolean => {
    if (user.role === 'super_admin') return true;
    if (user.permissions.includes('view_all_events')) return true;
    return user.allowed_event_ids.includes(Number(eventId));
  };

  // List active events + sessions authorized for this Sales Representative
  router.get('/api/rep/events', requireAuth, (req, res) => {
    const user = req.authUser!;
    if (user.role !== 'sales_rep' && user.role !== 'super_admin') {
      res.status(403).json({ error: 'دسترسی غیرمجاز — این بخش اختصاصی نمایندگان فروش است.' });
      return;
    }
    syncEventArchiveStates();
    const allowedSections = getRepAllowedSections(user);
    const hasAllEvents = user.role === 'super_admin' || user.permissions.includes('view_all_events');

    let activeEventsRaw: any[] = [];
    let reportEventsRaw: any[] = [];

    const eventSelectCols = `
      e.id, e.title, e.slug, e.category_id, c.name as category_name,
      e.cover_image, e.poster_image, e.venue_name, e.complex_name, e.province, e.city, e.district,
      e.address, e.postal_code, e.venue_phone, e.neshan_code, e.neshan_url, e.geo_lat, e.geo_lng,
      e.venue_snapshot_json, e.start_date, e.end_date, e.jalali_date_label, e.has_seat_map,
      e.base_price_toman, e.sale_status, e.is_archived
    `;

    const repVisibleEventClause = `
      COALESCE(e.is_archived, 0) = 0
      AND (
        e.sale_status = 'on_sale'
        OR EXISTS (
          SELECT 1 FROM event_sessions s
          WHERE s.event_id = e.id AND s.status != 'cancelled'
            AND (s.access_status = 'reps_only' OR (s.access_status IN ('public', 'draft') AND COALESCE(s.rep_access_enabled, 1) = 1))
        )
      )
    `;

    if (hasAllEvents) {
      activeEventsRaw = db
        .prepare(
          `SELECT ${eventSelectCols}
           FROM events e JOIN categories c ON c.id = e.category_id
           WHERE ${repVisibleEventClause}
           ORDER BY e.id DESC`
        )
        .all();
      reportEventsRaw = db
        .prepare(
          `SELECT ${eventSelectCols}
           FROM events e JOIN categories c ON c.id = e.category_id
           WHERE e.sale_status != 'draft'
           ORDER BY e.id DESC`
        )
        .all();
    } else if (user.allowed_event_ids.length > 0) {
      const ph = user.allowed_event_ids.map(() => '?').join(',');
      activeEventsRaw = db
        .prepare(
          `SELECT ${eventSelectCols}
           FROM events e JOIN categories c ON c.id = e.category_id
           WHERE ${repVisibleEventClause} AND e.id IN (${ph})
           ORDER BY e.id DESC`
        )
        .all(...user.allowed_event_ids);
      reportEventsRaw = db
        .prepare(
          `SELECT ${eventSelectCols}
           FROM events e JOIN categories c ON c.id = e.category_id
           WHERE e.sale_status != 'draft' AND e.id IN (${ph})
           ORDER BY e.id DESC`
        )
        .all(...user.allowed_event_ids);
    }

    const attachSessions = (rows: any[], filterForRepIssue: boolean) =>
      rows
        .map((ev) => {
          const sess = db
            .prepare(
              `SELECT id, event_id, title, session_date, jalali_date, start_time, end_time,
                      capacity, sold_count, COALESCE(guest_count, 0) as guest_count,
                      price_toman, sale_type, site_commission_percent, sale_starts_at, sale_ends_at,
                      allow_late_rep_sale, access_status, rep_access_enabled, online_sale_status, timer_enabled, status
               FROM event_sessions
               WHERE event_id = ?
               ORDER BY session_date ASC, start_time ASC`
            )
            .all(ev.id) as any[];
          const visibleSess = filterForRepIssue
            ? sess.filter((s) => {
                if (user.role === 'super_admin') return true;
                if (s.status === 'cancelled') return false;
                const acc = String(s.access_status || 'public');
                const repOn = Number(s.rep_access_enabled ?? 1) === 1;
                return acc === 'reps_only' || ((acc === 'public' || acc === 'draft') && repOn);
              })
            : sess;
          return {
            ...ev,
            neshan_resolved_url: resolveSafeNeshanUrl(ev),
            sessions: attachTagsToSessions(
              attachSessionFillStats(ev, visibleSess).map((s) => ({ ...s, availability: evaluateSessionAvailability(s, user) }))
            ),
          };
        })
        .filter((ev) => !filterForRepIssue || ev.sessions.length > 0 || ev.sale_status === 'on_sale');

    res.json({
      repCode: user.rep_code,
      allowedSections,
      events: attachSessions(activeEventsRaw, true),
      reportEvents: attachSessions(reportEventsRaw, false),
    });
  });

  // Direct Rep Ticket Issuance (no gateway, no price override, authoritative DB price, atomic BEGIN IMMEDIATE)
  const handleRepIssueTickets = async (req: Request, res: express.Response, requireStrictFields: boolean) => {
    const user = req.authUser!;
    if (!hasSellerSectionAccess(user, 'issue')) {
      res.status(403).json({ error: 'شما مجوز دسترسی به بخش صدور بلیت را ندارید.' });
      return;
    }

    const b = req.body || {};
    const sessionId = Number(b.sessionId ?? b.session_id ?? 0);
    if (!sessionId) {
      res.status(400).json({ error: 'انتخاب سانس الزامی است.' });
      return;
    }

    const unifiedName = String(b.buyerName ?? b.buyer_name ?? b.guestName ?? b.guest_name ?? '').trim();
    const firstName = String(b.buyerFirstName ?? b.buyer_first_name ?? b.firstName ?? '').trim();
    const lastName = String(b.buyerLastName ?? b.buyer_last_name ?? b.lastName ?? '').trim();
    const rawMobile = String(b.buyerMobile ?? b.buyer_mobile ?? b.guestMobile ?? b.guest_mobile ?? b.mobile ?? '').trim();

    let finalBuyerName = (unifiedName || `${firstName} ${lastName}`.trim()).trim();
    let finalBuyerMobile = normalizeIranMobile(rawMobile);

    if (requireStrictFields) {
      if (!finalBuyerName) {
        res.status(400).json({ error: 'نام خریدار الزامی است.' });
        return;
      }
      if (!finalBuyerMobile) {
        res.status(400).json({ error: 'شماره تماس خریدار باید شماره موبایل معتبر ایران (۱۱ رقم با ۰۹) باشد.' });
        return;
      }
    } else {
      finalBuyerName = finalBuyerName || 'مهمان ویژه';
      finalBuyerMobile = finalBuyerMobile || normalizeIranMobile(user.mobile || '') || '09000000000';
    }

    const repId = user.rep_id || null;

    try {
      const issueTx = db.transaction(() => {
        const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(sessionId) as any;
        if (!session) {
          throw Object.assign(new Error('سانس یافت نشد.'), { statusCode: 404 });
        }

        if (!ensureRepCanAccessEvent(user, Number(session.event_id))) {
          throw Object.assign(new Error('شما به این رویداد دسترسی ندارید.'), { statusCode: 403 });
        }

        const avail = evaluateSessionAvailability(session, user);
        if (!avail.can_buy) {
          throw Object.assign(new Error(avail.reason || 'امکان صدور بلیت برای این سانس فعال نیست.'), { statusCode: 409 });
        }

        const isSeated = (session.sale_type || 'seated') === 'seated';
        const issued: any[] = [];
        const tplSnap = getEffectiveTicketTemplate(session.event_id);
        const tplSnapJson = JSON.stringify(tplSnap);
        const repBatchKey = `REPBATCH-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const sharedTicketNumber = generateUnique8DigitTicketNumber(null, repBatchKey);

        const repUsernameSnap = String(user.username || user.full_name || '');
        const insTicket = db.prepare(`
          INSERT INTO tickets (
            ticket_code, ticket_number, rep_batch_key, reservation_code, qr_token, order_id, event_id, session_id, seat_label, section_name,
            row_label, seat_number, sale_type, template_version, template_snapshot_json,
            buyer_name, buyer_mobile, price_toman, is_guest, issued_by_rep_id, rep_username_snapshot, status
          ) VALUES (?, ?, ?, '', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'valid')
        `);
        const logSeatHist = db.prepare(`
          INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note)
          VALUES (?, ?, ?, 'available', 'guest', ?, ?)
        `);

        if (isSeated) {
          const rawSeatIds = Array.isArray(b.seatIds) ? b.seatIds : Array.isArray(b.seat_ids) ? b.seat_ids : [];
          const ids: number[] = Array.from(new Set(rawSeatIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)));
          if (ids.length === 0 || ids.length > 20) {
            throw Object.assign(new Error('حداقل ۱ و حداکثر ۲۰ صندلی انتخاب کنید.'), { statusCode: 400 });
          }

          const ph = ids.map(() => '?').join(',');
          const seats = db
            .prepare(
              `SELECT * FROM hall_seats WHERE session_id = ? AND id IN (${ph})
               ORDER BY row_label ASC, seat_number ASC, id ASC`
            )
            .all(session.id, ...ids) as any[];
          if (seats.length !== ids.length) {
            throw Object.assign(new Error('برخی از صندلی‌های انتخاب‌شده معتبر نیستند.'), { statusCode: 400 });
          }

          const evRules = getEventPricingRules(Number(session.event_id), Number(session.price_toman || 0));
          const permLockedSet = new Set(evRules.permanent_locked_seats || []);

          for (let idx = 0; idx < seats.length; idx += 1) {
            const st = seats[idx];
            if (st.status === 'permanent_locked' || permLockedSet.has(st.seat_code)) {
              throw Object.assign(
                new Error(`صندلی ${st.seat_code} به‌صورت دائمی توسط مدیریت قفل شده و قابل صدور نیست.`),
                { statusCode: 409 }
              );
            }
            if (st.status !== 'available') {
              throw Object.assign(
                new Error(`صندلی ${st.seat_code} دیگر آزاد نیست و هم‌زمان توسط کاربر یا نماینده دیگری ثبت شده است.`),
                { statusCode: 409 }
              );
            }

            // Authoritative DB price strictly from seat or session (client cannot override)
            const authoritativePrice = Math.max(0, Number(st.price_toman || session.price_toman || 0));
            const ticketCode = `REP-${sharedTicketNumber}-${String(idx + 1).padStart(2, '0')}`;
            const qrToken = generateTicketNumberQrToken(sharedTicketNumber, Number(session.event_id), Number(session.id));

            const tInfo = insTicket.run(
              ticketCode,
              sharedTicketNumber,
              repBatchKey,
              qrToken,
              session.event_id,
              session.id,
              st.seat_code,
              st.section_name,
              st.row_label || '',
              st.seat_number > 0 ? String(st.seat_number) : '',
              'seated',
              tplSnap.version,
              tplSnapJson,
              finalBuyerName,
              finalBuyerMobile,
              authoritativePrice,
              repId,
              repUsernameSnap
            );
            const ticketId = Number(tInfo.lastInsertRowid);

            const seatUpd = db
              .prepare(
                `UPDATE hall_seats
                 SET status = 'guest', guest_ticket_id = ?, issued_by_rep_id = ?, rep_username_snapshot = ?
                 WHERE id = ? AND session_id = ? AND status = 'available'`
              )
              .run(ticketId, repId, repUsernameSnap, st.id, session.id);

            if (seatUpd.changes !== 1) {
              throw Object.assign(new Error(`تداخل هم‌زمانی روی صندلی ${st.seat_code}؛ لطفاً نقشه را به‌روزرسانی کنید.`), { statusCode: 409 });
            }

            logSeatHist.run(session.id, st.id, st.seat_code, user.id, `صدور مستقیم بلیت نماینده (${sharedTicketNumber})`);
            issued.push(
              db
                .prepare(
                  `SELECT t.*, e.title as event_title, e.venue_name, e.city, e.address, s.title as session_title, s.session_date, s.jalali_date, s.start_time
                   FROM tickets t
                   JOIN events e ON e.id = t.event_id
                   JOIN event_sessions s ON s.id = t.session_id
                   WHERE t.id = ?`
                )
                .get(ticketId)
            );
          }

          const newGuestCount = Number(session.guest_count || 0) + issued.length;
          const totalUsed = Number(session.sold_count || 0) + newGuestCount;
          db.prepare(
            `UPDATE event_sessions
             SET guest_count = ?, status = CASE WHEN ? >= capacity THEN 'sold_out' ELSE status END
             WHERE id = ?`
          ).run(newGuestCount, totalUsed, session.id);
        } else {
          const qty = Math.max(1, Math.min(20, Number(b.quantity || 1)));
          const authoritativePrice = Math.max(0, Number(session.price_toman || 0));

          const capUpd = db
            .prepare(
              `UPDATE event_sessions
               SET guest_count = COALESCE(guest_count, 0) + ?,
                   status = CASE WHEN (sold_count + COALESCE(guest_count, 0) + ?) >= capacity THEN 'sold_out' ELSE status END
               WHERE id = ? AND (sold_count + COALESCE(guest_count, 0) + ?) <= capacity`
            )
            .run(qty, qty, session.id, qty);

          if (capUpd.changes !== 1) {
            throw Object.assign(
              new Error(`ظرفیت باقی‌مانده (${avail.remaining_capacity}) برای صدور ${qty} بلیت کافی نیست.`),
              { statusCode: 409 }
            );
          }

          const baseGuestOffset = Number(session.guest_count || 0);
          for (let i = 1; i <= qty; i++) {
            const ticketCode = `REP-${sharedTicketNumber}-${String(i).padStart(2, '0')}`;
            const qrToken = generateTicketNumberQrToken(sharedTicketNumber, Number(session.event_id), Number(session.id));
            const tInfo = insTicket.run(
              ticketCode,
              sharedTicketNumber,
              repBatchKey,
              qrToken,
              session.event_id,
              session.id,
              `پذیرش آزاد #${baseGuestOffset + i}`,
              'ورودی آزاد',
              '',
              '',
              'capacity',
              tplSnap.version,
              tplSnapJson,
              finalBuyerName,
              finalBuyerMobile,
              authoritativePrice,
              repId,
              repUsernameSnap
            );
            const ticketId = Number(tInfo.lastInsertRowid);
            issued.push(
              db
                .prepare(
                  `SELECT t.*, e.title as event_title, e.venue_name, e.city, e.address, s.title as session_title, s.session_date, s.jalali_date, s.start_time
                   FROM tickets t
                   JOIN events e ON e.id = t.event_id
                   JOIN event_sessions s ON s.id = t.session_id
                   WHERE t.id = ?`
                )
                .get(ticketId)
            );
          }
        }

        db.prepare(`INSERT INTO capacity_change_history (session_id, delta, reason, actor_user_id) VALUES (?, ?, ?, ?)`).run(
          session.id,
          -issued.length,
          `صدور ${issued.length} بلیت توسط نماینده (${user.full_name} - شماره بلیت: ${sharedTicketNumber})`,
          user.id
        );

        writeAuditLog(
          user.id,
          user.full_name,
          'rep_tickets_issued',
          'session',
          session.id,
          { count: issued.length, repId, ticketNumber: sharedTicketNumber, buyerName: finalBuyerName },
          req.ip
        );

        upsertContactAndLink({
          firstName: (firstName || finalBuyerName) || undefined,
          lastName: lastName || '',
          fullName: finalBuyerName,
          mobile: finalBuyerMobile,
          source: requireStrictFields ? 'rep_sale' : 'guest_ticket',
          consentSource: requireStrictFields ? 'rep_issue' : 'guest_issue',
          eventId: Number(session.event_id),
          sessionId: Number(session.id),
          ticketId: issued[0]?.id ? Number(issued[0].id) : null,
          relationType: requireStrictFields ? 'rep_sale' : 'guest_ticket',
          eventTitleSnapshot: issued[0]?.event_title || '',
          sessionTitleSnapshot: issued[0]?.session_title || session.title || '',
          sessionJalaliSnapshot: issued[0]?.jalali_date || session.jalali_date || '',
          restoreIfDeleted: true,
        });

        return issued;
      });

      const tickets = issueTx.immediate();
      const withQr = await Promise.all(
        tickets.map(async (t: any) => {
          const dp = formatJalaliSessionDate(t.session_date, t.jalali_date);
          return {
            id: t.id,
            ticket_number: t.ticket_number || t.ticket_code,
            ticket_code: t.ticket_code,
            buyer_name: t.buyer_name,
            row_label: t.row_label || '',
            seat_number: t.seat_number || '',
            seat_label: t.seat_label || '',
            section_name: t.section_name || '',
            sale_type: t.sale_type || 'seated',
            event_id: t.event_id,
            session_id: t.session_id,
            event_title: t.event_title,
            session_title: t.session_title,
            session_date: t.session_date,
            jalali_date: t.jalali_date,
            weekday_fa: dp.weekdayFa,
            formatted_date_fa: dp.fullDateFa,
            start_time: t.start_time,
            status: t.status,
            created_at: t.created_at,
            qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 220, margin: 1 }),
          };
        })
      );
      res.json({ ok: true, ticketNumber: withQr[0]?.ticket_number || '', tickets: withQr });
    } catch (err: any) {
      res.status(err?.statusCode || 409).json({ error: err.message || 'خطا در صدور بلیت' });
    }
  };

  router.post('/api/rep/tickets', requireAuth, (req, res) => handleRepIssueTickets(req, res, true));
  router.post('/api/rep/guest-tickets', requireAuth, (req, res) => handleRepIssueTickets(req, res, false));

  // Issued Tickets List (STRICTLY rep's own active issued tickets, NO prices/fees/totals/commissions)
  const handleRepListTickets = (req: Request, res: express.Response) => {
    const user = req.authUser!;
    if (!hasSellerSectionAccess(user, 'tickets')) {
      res.status(403).json({ error: 'شما مجوز دسترسی به بخش بلیت‌های صادرشده را ندارید.' });
      return;
    }

    const rawEventId = req.query.eventId ?? req.query.event_id;
    const rawSessionId = req.query.sessionId ?? req.query.session_id;
    const eventId = rawEventId ? Number(rawEventId) : null;
    const sessionId = rawSessionId ? Number(rawSessionId) : null;
    const search = String(req.query.search || '').trim();

    if (eventId && !ensureRepCanAccessEvent(user, eventId)) {
      res.status(403).json({ error: 'شما به رویداد انتخاب‌شده دسترسی ندارید.' });
      return;
    }

    const isAdmin = user.role === 'super_admin' && !user.rep_id;
    let whereSql = `WHERE t.deleted_at IS NULL AND t.status != 'cancelled' AND t.order_id IS NULL`;
    const params: unknown[] = [];

    if (!isAdmin) {
      if (!user.rep_id) {
        res.status(403).json({ error: 'پروفایل نماینده فروش به این حساب متصل نیست.' });
        return;
      }
      whereSql += ' AND t.issued_by_rep_id = ?';
      params.push(user.rep_id);
    } else {
      whereSql += ' AND t.issued_by_rep_id IS NOT NULL';
    }

    if (eventId) {
      whereSql += ' AND t.event_id = ?';
      params.push(eventId);
    }
    if (sessionId) {
      whereSql += ' AND t.session_id = ?';
      params.push(sessionId);
    }
    if (search) {
      const normalizedSearch = normalizeDigitsToAscii(search);
      const q = `%${normalizedSearch}%`;
      whereSql += ' AND (t.ticket_number LIKE ? OR t.ticket_code LIKE ? OR t.buyer_name LIKE ? OR t.seat_label LIKE ?)';
      params.push(q, q, q, q);
    }

    // Strictly select ONLY non-financial display fields (zero price_toman, zero totals, zero commissions)
    const rows = (
      db
        .prepare(
          `SELECT t.id, t.order_id, t.rep_batch_key, t.ticket_number, t.ticket_code, t.qr_token, t.buyer_name,
                  t.row_label, t.seat_number, t.seat_label, t.section_name, t.sale_type, t.event_id, t.session_id,
                  t.is_guest, e.title as event_title, e.venue_name, e.complex_name, e.province, e.city, e.district,
                  e.address, e.venue_phone, e.cover_image, e.poster_image, e.pre_show_notice_html,
                  e.pre_show_notice_style_json, s.title as session_title, s.session_date, s.jalali_date, s.start_time,
                  t.status, t.created_at
           FROM tickets t
           JOIN events e ON e.id = t.event_id
           JOIN event_sessions s ON s.id = t.session_id
           ${whereSql}
           ORDER BY t.id DESC
           LIMIT 200`
        )
        .all(...params) as any[]
    ).map((r) => {
      const dp = formatJalaliSessionDate(r.session_date, r.jalali_date);
      return {
        ...r,
        ticket_number: r.ticket_number || r.ticket_code,
        weekday_fa: dp.weekdayFa,
        formatted_date_fa: dp.fullDateFa,
      };
    });

    let countSql = `SELECT COUNT(*) as c FROM tickets t ${whereSql}`;
    const totalCount = (db.prepare(countSql).get(...params) as { c: number })?.c || 0;

    res.json({
      tickets: rows,
      totalInSession: totalCount,
    });
  };

  router.get('/api/rep/tickets', requireAuth, handleRepListTickets);
  router.get('/api/rep/guest-tickets', requireAuth, handleRepListTickets);

  // Soft Delete Rep Issued Ticket (ownership + non-used + non-online + release seat + restore capacity + full audit log)
  router.delete('/api/rep/tickets/:id', requireAuth, (req, res) => {
    const user = req.authUser!;
    if (!hasSellerSectionAccess(user, 'tickets')) {
      res.status(403).json({ error: 'شما مجوز حذف بلیت در پنل نماینده را ندارید.' });
      return;
    }

    const ticketId = Number(req.params.id);
    const reason = String(req.body?.reason || req.query.reason || 'حذف توسط نماینده فروش').trim();

    try {
      const delTx = db.transaction(() => {
        const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(ticketId) as any;
        if (!ticket) {
          throw Object.assign(new Error('بلیت مورد نظر یافت نشد.'), { statusCode: 404 });
        }

        if (user.role !== 'super_admin' && Number(ticket.issued_by_rep_id || 0) !== Number(user.rep_id || -1)) {
          throw Object.assign(new Error('شما مجاز به حذف بلیت صادرشده توسط نماینده دیگر نیستید.'), { statusCode: 403 });
        }

        if (ticket.deleted_at || ticket.status === 'cancelled') {
          throw Object.assign(new Error('این بلیت قبلاً حذف یا لغو شده است.'), { statusCode: 409 });
        }

        if (ticket.order_id != null || Number(ticket.is_guest || 0) === 0) {
          throw Object.assign(new Error('بلیت‌های خریداری‌شده از درگاه آنلاین قابل حذف از پنل نماینده نیستند.'), { statusCode: 403 });
        }

        if (ticket.status === 'used') {
          throw Object.assign(new Error('این بلیت قبلاً در گیت ورودی اسکن و استفاده شده و امکان حذف آن وجود ندارد.'), { statusCode: 409 });
        }

        db.prepare(
          `UPDATE tickets
           SET deleted_at = datetime('now'),
               deleted_by_user_id = ?,
               deleted_by_rep_id = ?,
               delete_reason = ?,
               status = 'cancelled'
           WHERE id = ? AND deleted_at IS NULL`
        ).run(user.id, user.rep_id || null, reason, ticketId);

        let seatIdReleased: number | null = null;
        const seatRow = db
          .prepare(`SELECT id, seat_code, status FROM hall_seats WHERE session_id = ? AND guest_ticket_id = ?`)
          .get(ticket.session_id, ticketId) as { id: number; seat_code: string; status: string } | undefined;

        if (seatRow) {
          seatIdReleased = seatRow.id;
          db.prepare(
            `UPDATE hall_seats
             SET status = 'available', guest_ticket_id = NULL, issued_by_rep_id = NULL
             WHERE id = ? AND status = 'guest'`
          ).run(seatRow.id);

          db.prepare(
            `INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note)
             VALUES (?, ?, ?, 'guest', 'available', ?, ?)`
          ).run(ticket.session_id, seatRow.id, seatRow.seat_code, user.id, `آزادسازی خودکار در پی حذف بلیت (${ticket.ticket_code})`);
        }

        db.prepare(
          `UPDATE event_sessions
           SET guest_count = MAX(0, COALESCE(guest_count, 0) - 1),
               status = CASE WHEN status = 'sold_out' THEN 'on_sale' ELSE status END
           WHERE id = ?`
        ).run(ticket.session_id);

        db.prepare(`INSERT INTO capacity_change_history (session_id, delta, reason, actor_user_id) VALUES (?, 1, ?, ?)`).run(
          ticket.session_id,
          `بازگرداندن ظرفیت پس از حذف بلیت نماینده (${ticket.ticket_code})`,
          user.id
        );

        db.prepare(
          `INSERT INTO ticket_deletion_logs (
            ticket_id, ticket_code, rep_id, rep_username_snapshot, deleted_by_user_id, event_id, session_id,
            row_label, seat_number, seat_label, buyer_name, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          ticketId,
          ticket.ticket_code,
          ticket.issued_by_rep_id || user.rep_id || null,
          String(ticket.rep_username_snapshot || user.username || user.full_name || ''),
          user.id,
          ticket.event_id,
          ticket.session_id,
          ticket.row_label || '',
          ticket.seat_number || '',
          ticket.seat_label || '',
          ticket.buyer_name || '',
          reason
        );

        writeAuditLog(
          user.id,
          user.full_name,
          'rep_ticket_deleted',
          'ticket',
          ticketId,
          { ticket_code: ticket.ticket_code, session_id: ticket.session_id, seat_label: ticket.seat_label, reason },
          req.ip
        );

        return { ticketId, ticketCode: ticket.ticket_code, seatReleased: Boolean(seatIdReleased) };
      });

      const outcome = delTx.immediate();
      res.json({ ok: true, message: 'بلیت با موفقیت حذف شد', ...outcome });
    } catch (err: any) {
      res.status(err?.statusCode || 409).json({ error: err.message || 'خطا در حذف بلیت' });
    }
  });

  // Read-only Online Sales Report (STRICTLY paid online_gateway orders, excludes rep-issued/guest/offline, preserves historical site_fee_toman)
  router.get('/api/rep/online-report', requireAuth, (req, res) => {
    const user = req.authUser!;
    if (!hasSellerSectionAccess(user, 'online_report')) {
      res.status(403).json({ error: 'شما مجوز دسترسی به گزارش فروش اینترنتی را ندارید.' });
      return;
    }

    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    const sessionId = req.query.sessionId ? Number(req.query.sessionId) : null;
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const mode = req.query.mode === 'session' ? 'session' : 'overall';

    if (eventId && !ensureRepCanAccessEvent(user, eventId)) {
      res.status(403).json({ error: 'شما به گزارش مالی این رویداد دسترسی ندارید.' });
      return;
    }

    const hasAllEvents = user.role === 'super_admin' || user.permissions.includes('view_all_events');
    if (!hasAllEvents && user.allowed_event_ids.length === 0) {
      res.json({
        mode,
        summary: { online_tickets_count: 0, total_online_sales_toman: 0, total_site_fee_toman: 0, net_final_toman: 0 },
        eventsSummary: [],
        sessionsBreakdown: [],
      });
      return;
    }

    let whereSql = `
      WHERE o.channel = 'online'
        AND o.payment_method = 'online_gateway'
        AND o.status IN ('paid', 'completed')
        AND COALESCE(o.is_guest, 0) = 0
    `;
    const params: unknown[] = [];

    if (!hasAllEvents) {
      const ph = user.allowed_event_ids.map(() => '?').join(',');
      whereSql += ` AND o.event_id IN (${ph})`;
      params.push(...user.allowed_event_ids);
    }

    if (eventId) {
      whereSql += ' AND o.event_id = ?';
      params.push(eventId);
    }
    if (sessionId) {
      whereSql += ' AND o.session_id = ?';
      params.push(sessionId);
    }
    if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      whereSql += ` AND date(COALESCE(o.paid_at, o.created_at)) >= ?`;
      params.push(fromDate);
    }
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      whereSql += ` AND date(COALESCE(o.paid_at, o.created_at)) <= ?`;
      params.push(toDate);
    }

    const eventsSummary = db
      .prepare(
        `SELECT e.id as event_id,
                e.title as event_title,
                ROUND(AVG(CASE WHEN COALESCE(o.site_fee_percent, 0) > 0 THEN o.site_fee_percent ELSE COALESCE(s.site_commission_percent, 5) END), 2) as site_fee_percent,
                COALESCE(SUM(o.ticket_count), 0) as online_tickets_count,
                COALESCE(SUM(o.total_toman), 0) as total_online_sales_toman,
                COALESCE(SUM(o.site_fee_toman), 0) as total_site_fee_toman,
                COALESCE(SUM(o.total_toman - o.site_fee_toman), 0) as net_final_toman,
                COUNT(o.id) as orders_count
         FROM orders o
         JOIN events e ON e.id = o.event_id
         JOIN event_sessions s ON s.id = o.session_id
         ${whereSql}
         GROUP BY e.id
         ORDER BY total_online_sales_toman DESC, e.id DESC`
      )
      .all(...params) as any[];

    const sessionsBreakdown = db
      .prepare(
        `SELECT s.id as session_id,
                s.event_id,
                e.title as event_title,
                s.title as session_title,
                s.jalali_date,
                s.start_time,
                ROUND(AVG(CASE WHEN COALESCE(o.site_fee_percent, 0) > 0 THEN o.site_fee_percent ELSE COALESCE(s.site_commission_percent, 5) END), 2) as site_fee_percent,
                COALESCE(SUM(o.ticket_count), 0) as online_tickets_count,
                COALESCE(SUM(o.total_toman), 0) as total_online_sales_toman,
                COALESCE(SUM(o.site_fee_toman), 0) as total_site_fee_toman,
                COALESCE(SUM(o.total_toman - o.site_fee_toman), 0) as net_final_toman,
                COUNT(o.id) as orders_count
         FROM orders o
         JOIN events e ON e.id = o.event_id
         JOIN event_sessions s ON s.id = o.session_id
         ${whereSql}
         GROUP BY s.id
         ORDER BY s.session_date ASC, s.start_time ASC`
      )
      .all(...params) as any[];

    const summary = eventsSummary.reduce(
      (acc, row) => {
        acc.online_tickets_count += Number(row.online_tickets_count || 0);
        acc.total_online_sales_toman += Number(row.total_online_sales_toman || 0);
        acc.total_site_fee_toman += Number(row.total_site_fee_toman || 0);
        acc.net_final_toman += Number(row.net_final_toman || 0);
        return acc;
      },
      { online_tickets_count: 0, total_online_sales_toman: 0, total_site_fee_toman: 0, net_final_toman: 0 }
    );

    res.json({
      mode,
      summary,
      eventsSummary,
      sessionsBreakdown,
    });
  });

  // =========================================================================
  // J. MEDIA LIBRARY & GLOBAL SITE SETTINGS
  // =========================================================================

  router.get('/api/admin/media', requireSuperAdmin, (_req, res) => {
    res.json({ items: db.prepare('SELECT * FROM media_library ORDER BY id DESC').all() });
  });

  router.post('/api/admin/media/upload', requireSuperAdmin, upload.single('file'), (req: Request, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'فایلی ارسال نشده است.' });
      return;
    }
    const url = `/uploads/${req.file.filename}`;
    const title = String(req.body?.title || req.file.originalname || 'تصویر آپلودشده').trim();
    const info = db
      .prepare(`INSERT INTO media_library (title, url, mime_type, size_bytes) VALUES (?, ?, ?, ?)`)
      .run(title, url, req.file.mimetype, req.file.size);
    res.json({ ok: true, item: db.prepare('SELECT * FROM media_library WHERE id = ?').get(Number(info.lastInsertRowid)) });
  });

  router.delete('/api/admin/media/:id', requireSuperAdmin, (req, res) => {
    db.prepare('DELETE FROM media_library WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  router.get('/api/admin/settings', requireSuperAdmin, (_req, res) => {
    res.json({ settings: getSystemSettingsMap() });
  });

  const ALLOWED_SETTINGS = new Set([
    'seat_color_available',
    'seat_color_sold',
    'seat_color_guest',
    'cutoff_minutes',
    'pre_payment_warning_text',
    'default_site_fee_percent',
    'timezone',
    'bestsellers_enabled',
    'bestsellers_title',
    'bestsellers_limit',
    'bestsellers_mode',
    'bestsellers_show_image',
    'bestsellers_show_count',
    'showcase_tab_all',
    'showcase_tab_featured',
    'showcase_tab_popular',
    'showcase_tab_special',
    'enamad_enabled',
    'enamad_code',
  ]);

  router.put('/api/admin/settings', requireSuperAdmin, (req, res) => {
    const incoming = req.body || {};
    const toWrite: [string, string][] = [];
    for (const [k, v] of Object.entries(incoming)) {
      if (!ALLOWED_SETTINGS.has(k)) continue;
      if (k === 'enamad_code') {
        const check = validateEnamadSnippet(String(v ?? ''));
        if (!check.ok) {
          res.status(400).json({ error: check.error || 'کد اینماد نامعتبر یا غیرایمن است.' });
          return;
        }
        toWrite.push([k, check.value]);
      } else if (k === 'enamad_enabled') {
        toWrite.push([k, String(v) === '1' || v === true ? '1' : '0']);
      } else {
        toWrite.push([k, String(v ?? '')]);
      }
    }
    const upsert = db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES (?, ?, datetime('now'))`);
    const tx = db.transaction(() => {
      for (const [k, val] of toWrite) {
        upsert.run(k, val);
      }
    });
    tx();
    const auditMeta = { ...incoming };
    if (typeof auditMeta.enamad_code === 'string') {
      auditMeta.enamad_code = `[length:${auditMeta.enamad_code.length}]`;
    }
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'site_settings_updated', 'system_config', 'settings', auditMeta, req.ip);
    res.json({ ok: true, settings: getSystemSettingsMap() });
  });

  // Also expose all permissions & groups cleanly for RBAC panel
  router.get('/api/admin/permissions-overview', requireSuperAdmin, (_req, res) => {
    const groups = db.prepare('SELECT * FROM permission_groups ORDER BY id ASC').all();
    res.json({ groups });
  });

  router.put('/api/admin/permission-groups/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { name, description, permissions } = req.body || {};
    db.prepare(`UPDATE permission_groups SET name = COALESCE(?, name), description = COALESCE(?, description), permissions_json = COALESCE(?, permissions_json) WHERE id = ?`).run(
      name ?? null,
      description ?? null,
      Array.isArray(permissions) ? JSON.stringify(permissions) : null,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'permission_group_updated', 'permission_group', id, { name }, req.ip);
    res.json({ ok: true });
  });

  // =========================================================================
  // K. EVENT-LEVEL PRICING ENGINE & LOCKS (INDEPENDENT OF SESSIONS)
  // =========================================================================

  router.get('/api/admin/events/:id/pricing', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as any;
    if (!ev) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const rules = getEventPricingRules(eventId, Number(ev.base_price_toman || 0));
    let snapshot: any = null;
    if (ev.hall_map_snapshot_json) {
      try { snapshot = JSON.parse(ev.hall_map_snapshot_json); } catch { snapshot = null; }
    }
    const masterHm = ev.hall_map_id
      ? (db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(ev.hall_map_id) as any)
      : null;

    if (!snapshot && masterHm) {
      const mStage = normalizeStageGeometry(masterHm, Number(masterHm.canvas_width || 960));
      snapshot = {
        hall_map_id: masterHm.id,
        hall_map_name: masterHm.name,
        stage_label: masterHm.stage_label,
        ...mStage,
        canvas_width: masterHm.canvas_width,
        canvas_height: masterHm.canvas_height,
        sections: JSON.parse(masterHm.sections_json || '[]'),
        rows: JSON.parse(masterHm.rows_json || '[]'),
        aisles: JSON.parse(masterHm.aisles_json || '[]'),
        seats: extractRealSeatsFromHallMap(masterHm),
      };
    }

    // Build a HallMapRecord-compatible object strictly from this event's snapshot (isolated from future master edits!)
    const snapCw = Number(snapshot?.canvas_width || 960);
    const snapStage = snapshot ? normalizeStageGeometry(snapshot, snapCw) : null;
    const hallMap = snapshot
      ? {
          id: snapshot.hall_map_id || ev.hall_map_id || 0,
          name: snapshot.hall_map_name || masterHm?.name || 'نقشه سالن رویداد',
          venue_name: ev.venue_name || masterHm?.venue_name || '',
          city: ev.city || masterHm?.city || '',
          description: masterHm?.description || '',
          stage_label: snapshot.stage_label || 'صحنه اجرا / STAGE',
          ...(snapStage || {}),
          canvas_width: snapCw,
          canvas_height: Number(snapshot.canvas_height || 620),
          sections_json: JSON.stringify(snapshot.sections || []),
          rows_json: JSON.stringify(snapshot.rows || []),
          seats_json: JSON.stringify(snapshot.seats || []),
          aisles_json: JSON.stringify(snapshot.aisles || []),
          disabled_seats_json: '[]',
          total_capacity: Array.isArray(snapshot.seats)
            ? snapshot.seats.filter((s: any) => !s.disabled && s.is_active !== false).length
            : 0,
          version: Number(snapshot.hall_map_version || masterHm?.version || 1),
          is_active: 1,
        }
      : masterHm || null;

    const sessions = db
      .prepare(
        `SELECT s.id, s.title, s.jalali_date, s.start_time, s.sale_type, s.price_toman, s.status, s.pricing_locked, s.capacity, s.sold_count,
                (SELECT COUNT(*) FROM hall_seats hs WHERE hs.session_id = s.id AND hs.status = 'permanent_locked') as permanent_locked_count
         FROM event_sessions s
         WHERE s.event_id = ?
         ORDER BY s.session_date ASC, s.start_time ASC`
      )
      .all(eventId);

    const permanentLockLogs = db
      .prepare(
        `SELECT id, actor_name, action, details_json, created_at
         FROM audit_logs
         WHERE action = 'event_permanent_locks_updated' AND entity_id = ?
         ORDER BY id DESC LIMIT 20`
      )
      .all(String(eventId));

    res.json({
      event: {
        id: ev.id,
        title: ev.title,
        pricing_locked: Boolean(ev.pricing_locked),
        base_price_toman: Number(ev.base_price_toman || 0),
        hall_map_id: ev.hall_map_id || null,
      },
      pricing: rules,
      hallMap,
      sessions,
      permanentLockLogs,
      // Backward-compatible keys
      eventId,
      eventTitle: ev.title,
      pricingLocked: Boolean(ev.pricing_locked),
      hallMapId: ev.hall_map_id || null,
      snapshot,
      rules,
    });
  });

  router.put('/api/admin/events/:id/pricing', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as any;
    if (!ev) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    if (ev.pricing_locked) {
      res.status(409).json({ error: 'قیمت‌گذاری این رویداد قفل شده است. ابتدا قفل قیمت‌گذاری را باز کنید.' });
      return;
    }
    const existingRules = getEventPricingRules(eventId, Number(ev.base_price_toman || 0));
    const {
      base_price_toman,
      section_prices,
      row_prices,
      seat_prices,
      permanent_locked_seats,
      permanent_lock_reasons,
      applyToFutureSessions = true,
    } = req.body || {};

    const nextPermSeats = Array.isArray(permanent_locked_seats)
      ? Array.from(new Set(permanent_locked_seats.map((c: unknown) => String(c || '').trim()).filter(Boolean)))
      : existingRules.permanent_locked_seats || [];
    const nextPermReasons =
      permanent_lock_reasons && typeof permanent_lock_reasons === 'object'
        ? permanent_lock_reasons
        : existingRules.permanent_lock_reasons || {};

    const rules: EventPricingRules = {
      base_price_toman: Math.max(0, Math.round(Number(base_price_toman ?? ev.base_price_toman ?? 0))),
      section_prices: section_prices && typeof section_prices === 'object' ? section_prices : {},
      row_prices: row_prices && typeof row_prices === 'object' ? row_prices : {},
      seat_prices: seat_prices && typeof seat_prices === 'object' ? seat_prices : {},
      permanent_locked_seats: nextPermSeats,
      permanent_lock_reasons: nextPermReasons,
    };

    try {
      db.prepare(
        `INSERT INTO event_pricing_rules (event_id, base_price_toman, section_prices_json, row_prices_json, seat_prices_json, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(event_id) DO UPDATE SET
           base_price_toman = excluded.base_price_toman,
           section_prices_json = excluded.section_prices_json,
           row_prices_json = excluded.row_prices_json,
           seat_prices_json = excluded.seat_prices_json,
           updated_at = datetime('now')`
      ).run(
        eventId,
        rules.base_price_toman,
        JSON.stringify(rules.section_prices),
        JSON.stringify(rules.row_prices),
        JSON.stringify(rules.seat_prices)
      );

      db.prepare('UPDATE events SET base_price_toman = ? WHERE id = ?').run(rules.base_price_toman, eventId);

      let permanentLockResult: ReturnType<typeof syncPermanentSeatLocksForEvent> | null = null;
      if (Array.isArray(permanent_locked_seats)) {
        permanentLockResult = syncPermanentSeatLocksForEvent(
          eventId,
          nextPermSeats,
          nextPermReasons,
          req.authUser!.id,
          req.authUser!.full_name,
          req.ip
        );
      }

      let updatedSeats = 0;
      let updatedSessions = 0;
      if (applyToFutureSessions) {
        const synced = syncFutureSessionPricesForEvent(eventId, rules);
        updatedSeats = synced.updatedSeats;
        updatedSessions = synced.updatedSessions;
      }

      writeAuditLog(
        req.authUser!.id,
        req.authUser!.full_name,
        'event_pricing_updated',
        'event',
        eventId,
        { updatedSeats, updatedSessions, applyToFutureSessions, permanentLockedCount: nextPermSeats.length },
        req.ip
      );

      res.json({
        ok: true,
        rules: getEventPricingRules(eventId, rules.base_price_toman),
        updatedSeats,
        updatedSessions,
        permanentLockResult,
      });
    } catch (err: any) {
      res.status(409).json({ error: err.message || 'خطا در ذخیره قیمت‌گذاری و قفل‌های دائمی رویداد.' });
    }
  });

  // Dedicated Super Admin endpoint for event-scoped Permanent Seat Locks (works even if pricing is locked)
  router.put('/api/admin/events/:id/permanent-locks', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db.prepare('SELECT id, title, base_price_toman FROM events WHERE id = ?').get(eventId) as any;
    if (!ev) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const lockedSeats = Array.isArray(req.body?.permanent_locked_seats) ? req.body.permanent_locked_seats : [];
    const lockReasons =
      req.body?.permanent_lock_reasons && typeof req.body.permanent_lock_reasons === 'object'
        ? req.body.permanent_lock_reasons
        : {};

    try {
      const result = syncPermanentSeatLocksForEvent(
        eventId,
        lockedSeats,
        lockReasons,
        req.authUser!.id,
        req.authUser!.full_name,
        req.ip
      );
      const updatedRules = getEventPricingRules(eventId, Number(ev.base_price_toman || 0));
      res.json({ ok: true, rules: updatedRules, ...result });
    } catch (err: any) {
      res.status(409).json({ error: err.message || 'خطا در به‌روزرسانی قفل دائمی صندلی‌ها.' });
    }
  });

  router.put('/api/admin/events/:id/pricing-lock', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const locked = req.body?.locked ? 1 : 0;
    db.prepare('UPDATE events SET pricing_locked = ? WHERE id = ?').run(locked, eventId);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, locked ? 'event_pricing_locked' : 'event_pricing_unlocked', 'event', eventId, { locked }, req.ip);
    res.json({ ok: true, pricingLocked: Boolean(locked) });
  });

  router.put('/api/admin/sessions/:id/pricing-lock', requireSuperAdmin, (req, res) => {
    const sessionId = Number(req.params.id);
    const locked = req.body?.locked ? 1 : 0;
    db.prepare('UPDATE event_sessions SET pricing_locked = ? WHERE id = ?').run(locked, sessionId);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, locked ? 'session_pricing_locked' : 'session_pricing_unlocked', 'session', sessionId, { locked }, req.ip);
    res.json({ ok: true, pricingLocked: Boolean(locked) });
  });

  // =========================================================================
  // L. PER-EVENT ANNOUNCEMENTS (ABOVE SESSIONS) & CONTENT BLOCKS (BELOW SESSIONS)
  // =========================================================================

  router.get('/api/admin/events/:id/page-content', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const announcements = db.prepare('SELECT * FROM event_announcements WHERE event_id = ? ORDER BY sort_order ASC, id ASC').all(eventId);
    const contentBlocks = db.prepare('SELECT * FROM event_content_blocks WHERE event_id = ? ORDER BY sort_order ASC, id ASC').all(eventId);
    res.json({ announcements, contentBlocks });
  });

  router.put('/api/admin/events/:id/announcements', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const rawItems = req.body?.items ?? req.body?.announcements;
    const items: any[] = Array.isArray(rawItems) ? rawItems : [];
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM event_announcements WHERE event_id = ?').run(eventId);
      const ins = db.prepare(`
        INSERT INTO event_announcements (
          event_id, title, body, text_color, bg_color, font_size, font_weight, icon, border_color, border_width, border_radius, layout_mode, sort_order, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      items.forEach((a, idx) => {
        if (!a?.title || !String(a.title).trim()) return;
        ins.run(
          eventId,
          String(a.title).trim(),
          String(a.body || ''),
          String(a.text_color || '#F8FAFC'),
          String(a.bg_color || '#1E1B4B'),
          String(a.font_size || '14px'),
          String(a.font_weight || '600'),
          String(a.icon || 'megaphone'),
          String(a.border_color || '#7C3AED'),
          Math.max(0, Math.min(6, Number(a.border_width ?? 1))),
          Math.max(0, Math.min(32, Number(a.border_radius ?? 14))),
          a.layout_mode === 'inline' ? 'inline' : 'full',
          idx,
          a.is_active === false || a.is_active === 0 ? 0 : 1
        );
      });
    });
    tx();
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_announcements_saved', 'event', eventId, { count: items.length }, req.ip);
    res.json({ ok: true, announcements: db.prepare('SELECT * FROM event_announcements WHERE event_id = ? ORDER BY sort_order ASC, id ASC').all(eventId) });
  });

  router.put('/api/admin/events/:id/content-blocks', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const rawItems = req.body?.items ?? req.body?.blocks ?? req.body?.contentBlocks;
    const items: any[] = Array.isArray(rawItems) ? rawItems : [];
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM event_content_blocks WHERE event_id = ?').run(eventId);
      const ins = db.prepare(`
        INSERT INTO event_content_blocks (
          event_id, title, body, text_color, bg_color, font_family, font_size, font_weight, padding_px, border_color, border_radius, icon, image_url, sort_order, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      items.forEach((blk, idx) => {
        if (!blk?.title || !String(blk.title).trim()) return;
        ins.run(
          eventId,
          String(blk.title).trim(),
          String(blk.body || ''),
          String(blk.text_color || '#E2E8F0'),
          String(blk.bg_color || '#121524'),
          String(blk.font_family || 'Vazirmatn'),
          String(blk.font_size || '14px'),
          String(blk.font_weight || '400'),
          Math.max(8, Math.min(48, Number(blk.padding_px ?? 20))),
          String(blk.border_color || '#272C44'),
          Math.max(0, Math.min(32, Number(blk.border_radius ?? 16))),
          String(blk.icon || 'file-text'),
          String(blk.image_url || ''),
          idx,
          blk.is_active === false || blk.is_active === 0 ? 0 : 1
        );
      });
    });
    tx();
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_content_blocks_saved', 'event', eventId, { count: items.length }, req.ip);
    res.json({ ok: true, contentBlocks: db.prepare('SELECT * FROM event_content_blocks WHERE event_id = ? ORDER BY sort_order ASC, id ASC').all(eventId) });
  });

  // =========================================================================
  // M. DYNAMIC HERO BANNERS SLIDER (TOP OF HOMEPAGE)
  // =========================================================================

  const clampFocal = (val: unknown, fallback = 50): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, Math.round(n)));
  };

  const serializeHeroBanner = (row: any) =>
    row
      ? {
          ...row,
          event_id: row.event_id ? Number(row.event_id) : null,
          desktop_image: row.desktop_image_url || '',
          mobile_image: row.mobile_image_url || '',
          link_url: row.target_url || '',
          cta_label: row.button_text || '',
          focal_x: clampFocal(row.focal_x, 50),
          focal_y: clampFocal(row.focal_y, 50),
          mobile_focal_x: clampFocal(row.mobile_focal_x, clampFocal(row.focal_x, 50)),
          mobile_focal_y: clampFocal(row.mobile_focal_y, clampFocal(row.focal_y, 50)),
        }
      : null;

  router.get('/api/banners/active', (_req, res) => {
    const nowIso = new Date().toISOString();
    const all = db
      .prepare(
        `SELECT hb.*, e.title as event_title, e.slug as event_slug
         FROM hero_banners hb
         LEFT JOIN events e ON e.id = hb.event_id
         WHERE hb.is_active = 1
         ORDER BY hb.sort_order ASC, hb.id DESC`
      )
      .all() as any[];
    const active = all
      .filter((b) => {
        if (b.starts_at) {
          const sMs = Date.parse(b.starts_at);
          if (!Number.isNaN(sMs) && Date.now() < sMs) return false;
        }
        if (b.ends_at) {
          const eMs = Date.parse(b.ends_at);
          if (!Number.isNaN(eMs) && Date.now() > eMs) return false;
        }
        return true;
      })
      .map(serializeHeroBanner);
    res.json({ banners: active, serverNowIso: nowIso });
  });

  router.get('/api/admin/banners', requireSuperAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT hb.*, e.title as event_title, e.slug as event_slug
         FROM hero_banners hb
         LEFT JOIN events e ON e.id = hb.event_id
         ORDER BY hb.sort_order ASC, hb.id DESC`
      )
      .all();
    res.json({ banners: rows.map(serializeHeroBanner) });
  });

  router.post('/api/admin/banners', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    const desktopImg = String(b.desktop_image_url ?? b.desktop_image ?? '').trim();
    const mobileImg = String(b.mobile_image_url ?? b.mobile_image ?? '').trim();
    const linkUrl = String(b.target_url ?? b.link_url ?? '').trim();
    const ctaText = String(b.button_text ?? b.cta_label ?? '').trim();
    const linkedEventId = b.event_id ? Number(b.event_id) : null;
    const focalX = clampFocal(b.focal_x, 50);
    const focalY = clampFocal(b.focal_y, 50);
    const mobileFocalX = clampFocal(b.mobile_focal_x, focalX);
    const mobileFocalY = clampFocal(b.mobile_focal_y, focalY);

    if (!desktopImg && !mobileImg) {
      res.status(400).json({ error: 'حداقل یک تصویر برای بنر (دسکتاپ یا موبایل) الزامی است.' });
      return;
    }
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM hero_banners').get() as { m: number }).m;
    const info = db
      .prepare(
        `INSERT INTO hero_banners (
          event_id, title, subtitle, button_text, target_url, desktop_image_url, mobile_image_url,
          display_duration_ms, focal_x, focal_y, mobile_focal_x, mobile_focal_y,
          starts_at, ends_at, sort_order, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        linkedEventId,
        String(b.title || '').trim(),
        String(b.subtitle || '').trim(),
        ctaText,
        linkUrl,
        desktopImg || mobileImg,
        mobileImg || desktopImg,
        Math.max(1500, Math.min(30000, Number(b.display_duration_ms || 5000))),
        focalX,
        focalY,
        mobileFocalX,
        mobileFocalY,
        b.starts_at || null,
        b.ends_at || null,
        b.sort_order != null ? Number(b.sort_order) : maxOrder + 1,
        b.is_active === false || b.is_active === 0 ? 0 : 1
      );
    const id = Number(info.lastInsertRowid);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hero_banner_created', 'hero_banner', id, { title: b.title || '' }, req.ip);
    res.json({ ok: true, id, banner: serializeHeroBanner(db.prepare('SELECT * FROM hero_banners WHERE id = ?').get(id)) });
  });

  router.put('/api/admin/banners/reorder', requireSuperAdmin, (req, res) => {
    const orderedIds: number[] = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    const upd = db.prepare('UPDATE hero_banners SET sort_order = ? WHERE id = ?');
    const tx = db.transaction(() => {
      orderedIds.forEach((id, idx) => upd.run(idx, id));
    });
    tx();
    res.json({ ok: true });
  });

  router.put('/api/admin/banners/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM hero_banners WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'بنر مورد نظر یافت نشد.' });
      return;
    }
    const b = req.body || {};
    const desktopImg = b.desktop_image_url !== undefined ? b.desktop_image_url : b.desktop_image;
    const mobileImg = b.mobile_image_url !== undefined ? b.mobile_image_url : b.mobile_image;
    const linkUrl = b.target_url !== undefined ? b.target_url : b.link_url;
    const ctaText = b.button_text !== undefined ? b.button_text : b.cta_label;
    const focalX = b.focal_x !== undefined ? clampFocal(b.focal_x, 50) : null;
    const focalY = b.focal_y !== undefined ? clampFocal(b.focal_y, 50) : null;
    const mobileFocalX = b.mobile_focal_x !== undefined ? clampFocal(b.mobile_focal_x, 50) : null;
    const mobileFocalY = b.mobile_focal_y !== undefined ? clampFocal(b.mobile_focal_y, 50) : null;

    db.prepare(
      `UPDATE hero_banners SET
        title = COALESCE(?, title),
        subtitle = COALESCE(?, subtitle),
        button_text = COALESCE(?, button_text),
        target_url = COALESCE(?, target_url),
        desktop_image_url = COALESCE(?, desktop_image_url),
        mobile_image_url = COALESCE(?, mobile_image_url),
        display_duration_ms = COALESCE(?, display_duration_ms),
        focal_x = COALESCE(?, focal_x),
        focal_y = COALESCE(?, focal_y),
        mobile_focal_x = COALESCE(?, mobile_focal_x),
        mobile_focal_y = COALESCE(?, mobile_focal_y),
        starts_at = ?,
        ends_at = ?,
        sort_order = COALESCE(?, sort_order),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      b.title ?? null,
      b.subtitle ?? null,
      ctaText ?? null,
      linkUrl ?? null,
      desktopImg ?? null,
      mobileImg ?? null,
      b.display_duration_ms != null ? Math.max(1500, Math.min(30000, Number(b.display_duration_ms))) : null,
      focalX,
      focalY,
      mobileFocalX,
      mobileFocalY,
      b.starts_at !== undefined ? b.starts_at || null : existing.starts_at,
      b.ends_at !== undefined ? b.ends_at || null : existing.ends_at,
      b.sort_order != null ? Number(b.sort_order) : null,
      b.is_active != null ? (b.is_active ? 1 : 0) : null,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hero_banner_updated', 'hero_banner', id, { title: b.title || existing.title }, req.ip);
    res.json({ ok: true, banner: serializeHeroBanner(db.prepare('SELECT * FROM hero_banners WHERE id = ?').get(id)) });
  });

  router.delete('/api/admin/banners/:id', requireSuperAdmin, (req, res) => {
    db.prepare('DELETE FROM hero_banners WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // =========================================================================
  // N. CUSTOM EVENT TICKET TEMPLATES & REAL PERSIAN VECTOR PDF EXPORTS
  // =========================================================================

  router.get('/api/admin/ticket-templates', requireSuperAdmin, (_req, res) => {
    const templates = db
      .prepare(
        `SELECT tt.*, e.title as event_title, e.poster_image, e.cover_image
         FROM ticket_templates tt
         LEFT JOIN events e ON e.id = tt.event_id
         ORDER BY tt.event_id IS NOT NULL ASC, tt.updated_at DESC`
      )
      .all();
    res.json({ templates });
  });

  router.get('/api/admin/events/:id/ticket-template', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    const ev = db
      .prepare('SELECT id, title, poster_image, cover_image, venue_name, city, address, pre_show_notice_html, pre_show_notice_style_json FROM events WHERE id = ?')
      .get(eventId) as any;
    if (!ev) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM ticket_templates WHERE event_id = ?').get(eventId);
    const effective = getEffectiveTicketTemplate(eventId);
    res.json({ event: ev, isCustom: Boolean(existing), template: existing || effective });
  });

  // Admin Sample PDF Preview for a Specific Event (tests poster, address, notice, and poster-harmonized colors!)
  router.get('/api/admin/events/:id/ticket-preview.pdf', requireSuperAdmin, async (req, res) => {
    try {
      const eventId = Number(req.params.id);
      const ev = db
        .prepare(
          `SELECT e.*, c.name as category_name, c.slug as category_slug
           FROM events e
           LEFT JOIN categories c ON c.id = e.category_id
           WHERE e.id = ?`
        )
        .get(eventId) as any;
      if (!ev) {
        res.status(404).json({ error: 'رویداد یافت نشد.' });
        return;
      }
      const firstSession = db
        .prepare('SELECT * FROM event_sessions WHERE event_id = ? ORDER BY session_date ASC, start_time ASC LIMIT 1')
        .get(eventId) as any;
      const tpl = getEffectiveTicketTemplate(eventId);
      const sampleNumber = '48291053';
      const isSeatedPreview = firstSession
        ? firstSession.sale_type === 'seated'
        : Number(ev.has_seat_map || 0) === 1;
      const samplePayload: PdfTicketPayload = {
        id: 0,
        ticket_number: sampleNumber,
        ticket_code: sampleNumber,
        qr_token: generateTicketNumberQrToken(sampleNumber, eventId, Number(firstSession?.id || 0)),
        event_id: eventId,
        event_title: ev.title,
        category_name: ev.category_name || '',
        category_slug: ev.category_slug || '',
        event_has_seat_map: Number(ev.has_seat_map || 0),
        poster_image: ev.poster_image || ev.cover_image || '',
        cover_image: ev.cover_image || ev.poster_image || '',
        venue_name: ev.venue_name || 'سالن اصلی اجرا',
        complex_name: ev.complex_name || '',
        province: ev.province || '',
        district: ev.district || '',
        venue_address: ev.address || '',
        venue_phone: ev.venue_phone || '',
        city: ev.city || '',
        pre_show_notice_html: ev.pre_show_notice_html || '',
        pre_show_notice_style_json: ev.pre_show_notice_style_json || '{}',
        session_title: firstSession?.title || 'سانس نمونه اجرا',
        session_date: firstSession?.session_date || '',
        jalali_date: firstSession?.jalali_date || toJalaliDate(new Date()),
        start_time: firstSession?.start_time || '20:30',
        seat_label: isSeatedPreview ? 'ردیف B - صندلی ۱۴' : 'پذیرش آزاد',
        section_name: isSeatedPreview ? 'همکف اصلی' : 'ورودی آزاد',
        row_label: isSeatedPreview ? 'B' : '',
        seat_number: isSeatedPreview ? '14' : '',
        sale_type: isSeatedPreview ? 'seated' : 'capacity',
        buyer_name: 'خریدار نمونه تیکاما',
        buyer_mobile: '09120000000',
        price_toman: Number(firstSession?.price_toman || ev.base_price_toman || 450000),
        is_guest: 0,
        status: 'valid',
        template_version: tpl.version || 1,
        template_snapshot_json: JSON.stringify(tpl),
      };
      const pdfBuf = await buildTicketsPdfBuffer([samplePayload]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="TIKAMA-Preview-Event-${eventId}.pdf"`);
      res.send(pdfBuf);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تولید پیش‌نمایش PDF بلیت.' });
    }
  });

  router.put('/api/admin/ticket-templates', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    const eventId = b.event_id ? Number(b.event_id) : null;
    const layoutStyle = ['poster_hero', 'classic', 'minimal', 'modern', 'cinema'].includes(b.layout_style) ? b.layout_style : 'poster_hero';

    const existing = eventId
      ? (db.prepare('SELECT id, version FROM ticket_templates WHERE event_id = ?').get(eventId) as { id: number; version: number } | undefined)
      : (db.prepare('SELECT id, version FROM ticket_templates WHERE event_id IS NULL').get() as { id: number; version: number } | undefined);

    let tplId: number;
    if (existing) {
      db.prepare(
        `UPDATE ticket_templates SET
          name = ?, bg_color = ?, card_color = ?, primary_color = ?, secondary_color = ?, accent_color = ?, text_color = ?,
          font_family = ?, show_poster = ?, show_logo = ?, header_note = ?, footer_note = ?,
          layout_style = ?, version = version + 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        String(b.name || 'قالب اختصاصی تیکاما'),
        String(b.bg_color || '#FFFFFF'),
        String(b.card_color || '#F8FAFC'),
        String(b.primary_color || '#7C3AED'),
        String(b.secondary_color || '#0F172A'),
        String(b.accent_color || '#38BDF8'),
        String(b.text_color || '#0F172A'),
        String(b.font_family || 'Vazirmatn'),
        b.show_poster === false || b.show_poster === 0 ? 0 : 1,
        b.show_logo === false || b.show_logo === 0 ? 0 : 1,
        String(b.header_note || 'بلیت رسمی و معتبر سامانه تیکاما'),
        String(b.footer_note || 'ارائه این بلیت با کد QR خوانا در گیت ورودی الزامی است.'),
        layoutStyle,
        existing.id
      );
      tplId = existing.id;
    } else {
      const info = db
        .prepare(
          `INSERT INTO ticket_templates (
            event_id, name, bg_color, card_color, primary_color, secondary_color, accent_color, text_color,
            font_family, show_poster, show_logo, header_note, footer_note, layout_style, version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          eventId,
          String(b.name || 'قالب اختصاصی رویداد'),
          String(b.bg_color || '#FFFFFF'),
          String(b.card_color || '#F8FAFC'),
          String(b.primary_color || '#7C3AED'),
          String(b.secondary_color || '#0F172A'),
          String(b.accent_color || '#38BDF8'),
          String(b.text_color || '#0F172A'),
          String(b.font_family || 'Vazirmatn'),
          b.show_poster === false || b.show_poster === 0 ? 0 : 1,
          b.show_logo === false || b.show_logo === 0 ? 0 : 1,
          String(b.header_note || 'بلیت رسمی و معتبر سامانه تیکاما'),
          String(b.footer_note || 'ارائه این بلیت با کد QR خوانا در گیت ورودی الزامی است.'),
          layoutStyle
        );
      tplId = Number(info.lastInsertRowid);
    }

    if (eventId) {
      db.prepare('UPDATE events SET ticket_template_id = ? WHERE id = ?').run(tplId, eventId);
    }
    const saved = db.prepare('SELECT * FROM ticket_templates WHERE id = ?').get(tplId) as any;
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'ticket_template_saved', 'ticket_template', tplId, { eventId }, req.ip);
    res.json({ ok: true, version: saved?.version || 1, template: saved });
  });

  const PDF_TICKET_SELECT = `
    SELECT t.*, e.title as event_title, e.poster_image, e.cover_image,
           e.has_seat_map as event_has_seat_map,
           c.name as category_name, c.slug as category_slug,
           e.venue_name, e.complex_name, e.province, e.district, e.address as venue_address, e.city, e.venue_phone,
           e.pre_show_notice_html, e.pre_show_notice_style_json,
           s.title as session_title, s.session_date, s.jalali_date, s.start_time, COALESCE(s.sale_type, t.sale_type) as sale_type,
           o.order_number, o.ticket_number as order_ticket_number, o.status as order_status,
           o.user_id as order_user_id, o.rep_id as order_rep_id, o.buyer_mobile as order_mobile
    FROM tickets t
    JOIN events e ON e.id = t.event_id
    LEFT JOIN categories c ON c.id = e.category_id
    JOIN event_sessions s ON s.id = t.session_id
    LEFT JOIN orders o ON o.id = t.order_id
  `;
  const PDF_TICKET_ORDER = `ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`;

  const canUserDownloadTicketRow = (row: any, user: AuthUser): boolean => {
    if (!row) return false;
    if (user.role === 'super_admin') return true;
    if (row.deleted_at || row.status === 'cancelled') return false;
    if (row.order_id && !['paid', 'completed'].includes(String(row.order_status || ''))) return false;
    if (user.role === 'sales_rep' && user.rep_id) {
      if (!hasSellerSectionAccess(user, 'tickets') && !hasSellerSectionAccess(user, 'issue')) {
        return false;
      }
      return Number(row.issued_by_rep_id) === Number(user.rep_id) || Number(row.order_rep_id) === Number(user.rep_id);
    }
    return (
      row.user_id === user.id ||
      row.order_user_id === user.id ||
      row.buyer_mobile === user.mobile ||
      row.order_mobile === user.mobile
    );
  };

  // Helper to fetch full PdfTicketPayload row with strict authorization & soft-delete checks
  const loadAuthorizedTicketRow = (ticketId: number, user: AuthUser): PdfTicketPayload | null => {
    const row = db.prepare(`${PDF_TICKET_SELECT} WHERE t.id = ?`).get(ticketId) as any;
    if (!canUserDownloadTicketRow(row, user)) return null;
    return {
      ...row,
      ticket_number: row.ticket_number || row.order_ticket_number || '',
    };
  };

  // Ticket PDF Download: if ticket belongs to a multi-seat order or shared 8-digit ticket number,
  // ALWAYS serves the single unified multi-page PDF of all active tickets in that order/group!
  router.get('/api/tickets/:id/pdf', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const ticket = loadAuthorizedTicketRow(Number(req.params.id), user) as any;
      if (!ticket) {
        res.status(403).json({ error: 'بلیت یافت نشد یا شما مجاز به دریافت PDF آن نیستید.' });
        return;
      }

      let groupRows: PdfTicketPayload[] = [ticket];
      if (ticket.order_id) {
        const orderRows = db
          .prepare(`${PDF_TICKET_SELECT} WHERE t.order_id = ? AND t.deleted_at IS NULL ${PDF_TICKET_ORDER}`)
          .all(ticket.order_id) as any[];
        const authorizedRows = orderRows
          .filter((r) => canUserDownloadTicketRow(r, user))
          .map((r) => ({ ...r, ticket_number: r.ticket_number || r.order_ticket_number || '' }));
        if (authorizedRows.length > 0) groupRows = authorizedRows;
      } else if (ticket.ticket_number && /^\d{8}$/.test(String(ticket.ticket_number))) {
        const sharedRows = db
          .prepare(`${PDF_TICKET_SELECT} WHERE t.ticket_number = ? AND t.deleted_at IS NULL ${PDF_TICKET_ORDER}`)
          .all(String(ticket.ticket_number)) as any[];
        const authorizedRows = sharedRows
          .filter((r) => canUserDownloadTicketRow(r, user))
          .map((r) => ({ ...r, ticket_number: r.ticket_number || r.order_ticket_number || '' }));
        if (authorizedRows.length > 0) groupRows = authorizedRows;
      }

      const fileCode = groupRows[0]?.ticket_number || groupRows[0]?.ticket_code || String(ticket.id);
      const pdfBuf = await buildTicketsPdfBuffer(groupRows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="TIKAMA-${fileCode}.pdf"`);
      res.send(pdfBuf);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تولید فایل PDF بلیت.' });
    }
  });

  // Single Unified Multi-Page PDF Download by Shared 8-Digit Ticket Number (works for both Online Orders and Rep Batches)
  router.get('/api/tickets/by-number/:ticketNumber/pdf', requireAuth, async (req, res) => {
    try {
      const cleanNum = normalizeDigitsToAscii(String(req.params.ticketNumber || '')).trim();
      if (!/^\d{8}$/.test(cleanNum)) {
        res.status(400).json({ error: 'شماره بلیت ۸ رقمی معتبر نیست.' });
        return;
      }
      const user = req.authUser!;
      const rows = db
        .prepare(`${PDF_TICKET_SELECT} WHERE t.ticket_number = ? AND t.deleted_at IS NULL ${PDF_TICKET_ORDER}`)
        .all(cleanNum) as any[];

      if (rows.length === 0) {
        res.status(404).json({ error: 'بلیتی با این شماره یافت نشد.' });
        return;
      }
      const authorized = rows
        .filter((r) => canUserDownloadTicketRow(r, user))
        .map((r) => ({ ...r, ticket_number: r.ticket_number || r.order_ticket_number || cleanNum }));

      if (authorized.length === 0) {
        res.status(403).json({ error: 'شما مجاز به دریافت فایل PDF این بلیت نیستید.' });
        return;
      }

      const pdfBuf = await buildTicketsPdfBuffer(authorized);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="TIKAMA-${cleanNum}.pdf"`);
      res.send(pdfBuf);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تولید فایل PDF بلیت.' });
    }
  });

  // Single Multi-Page PDF Download for an Entire Order (strictly 1 unified PDF file with N pages for N seats)
  router.get('/api/orders/:orderNumber/tickets.pdf', requireAuth, async (req, res) => {
    try {
      const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(String(req.params.orderNumber)) as any;
      if (!order) {
        res.status(404).json({ error: 'سفارش یافت نشد.' });
        return;
      }
      const user = req.authUser!;
      const allowed =
        user.role === 'super_admin' ||
        order.user_id === user.id ||
        order.buyer_mobile === user.mobile ||
        (user.role === 'sales_rep' && user.rep_id && order.rep_id === user.rep_id);
      if (!allowed) {
        res.status(403).json({ error: 'شما مجاز به دریافت فایل PDF این سفارش نیستید.' });
        return;
      }
      if (user.role !== 'super_admin' && !['paid', 'completed'].includes(String(order.status || ''))) {
        res.status(409).json({ error: 'پرداخت این سفارش نهایی نشده یا لغو شده است.' });
        return;
      }

      const rows = (
        db
          .prepare(`${PDF_TICKET_SELECT} WHERE t.order_id = ? AND t.deleted_at IS NULL ${PDF_TICKET_ORDER}`)
          .all(order.id) as any[]
      ).map((r) => ({
        ...r,
        ticket_number: r.ticket_number || order.ticket_number || '',
      })) as PdfTicketPayload[];

      if (rows.length === 0) {
        res.status(404).json({ error: 'بلیتی برای این سفارش صادر نشده است.' });
        return;
      }

      if (!order.pdf_generated_at) {
        db.prepare(`UPDATE orders SET pdf_generated_at = datetime('now') WHERE id = ?`).run(order.id);
      }

      const fileCode = order.ticket_number || rows[0]?.ticket_number || order.order_number;
      const pdfBuf = await buildTicketsPdfBuffer(rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="TIKAMA-${fileCode}.pdf"`);
      res.send(pdfBuf);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تولید فایل PDF سفارش.' });
    }
  });

  // Multi-Ticket Batch PDF Download (arbitrary authorized ticket IDs in ONE PDF!)
  router.post('/api/tickets/batch-pdf', requireAuth, async (req, res) => {
    try {
      const rawIds = req.body?.ticketIds ?? req.body?.ticket_ids;
      const ids: number[] = Array.isArray(rawIds) ? rawIds.map(Number).filter((n: number) => n > 0) : [];
      if (ids.length === 0 || ids.length > 50) {
        res.status(400).json({ error: 'حداقل ۱ و حداکثر ۵۰ بلیت باید انتخاب شوند.' });
        return;
      }
      const authorized: PdfTicketPayload[] = [];
      for (const id of ids) {
        const t = loadAuthorizedTicketRow(id, req.authUser!);
        if (t) authorized.push(t);
      }
      if (authorized.length === 0) {
        res.status(403).json({ error: 'دسترسی به هیچ‌یک از بلیت‌های انتخاب‌شده مجاز نیست.' });
        return;
      }
      const pdfBuf = await buildTicketsPdfBuffer(authorized);
      const firstCode = authorized[0]?.ticket_number || `Batch-${authorized.length}`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="TIKAMA-${firstCode}.pdf"`);
      res.send(pdfBuf);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در تولید فایل PDF گروهی.' });
    }
  });

  // Send Ticket PDF Notification to Buyer
  router.post('/api/tickets/:id/send-pdf', requireAuth, async (req, res) => {
    const ticket = loadAuthorizedTicketRow(Number(req.params.id), req.authUser!);
    if (!ticket) {
      res.status(403).json({ error: 'دسترسی غیرمجاز به این بلیت.' });
      return;
    }
    const mobile = String(req.body?.mobile || ticket.buyer_mobile || '').trim();
    const displayNum = ticket.ticket_number || ticket.ticket_code;
    const smsRes = await dispatchRealSmsEvent(
      'ticket_pdf_dispatch',
      mobile,
      {
        order_number: ticket.order_number || displayNum,
        ticket_code: displayNum,
        event_title: ticket.event_title,
        pdf_url: `/api/tickets/${ticket.id}/pdf`,
      },
      { forceActive: true }
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'ticket_pdf_sent', 'ticket', ticket.id, { mobile, ticketNumber: displayNum, smsStatus: smsRes.status }, req.ip);
    res.json({
      ok: smsRes.ok,
      liveSent: smsRes.liveSent,
      status: smsRes.status,
      message: smsRes.liveSent
        ? `لینک دریافت فایل PDF بلیت به شماره ${mobile} با موفقیت ارسال شد.`
        : `پیام لینک دریافت فایل PDF برای شماره ${mobile} در صف سامانه ثبت شد.`,
    });
  });

  // =========================================================================
  // O. SAFE DEMO DATA CLEANUP (PRESERVES ALL REAL RECORDS)
  // =========================================================================

  router.post('/api/admin/system/purge-demo-data', requireSuperAdmin, async (req, res) => {
    try {
      const backupDir = path.join(process.cwd(), 'backups');
      const fsMod = await import('fs');
      fsMod.mkdirSync(backupDir, { recursive: true });
      const backupFile = `pre-demo-purge-${Date.now()}.sqlite`;
      await db.backup(path.join(backupDir, backupFile));
      const report = purgeConfirmedDemoData();
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'demo_data_purged', 'system', 'cleanup', { ...report, backupFile }, req.ip);
      res.json({ ok: true, backupFile, report });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در پاک‌سازی داده‌های آزمایشی.' });
    }
  });

  router.get('/api/admin/system/download-cpanel-zip', requireSuperAdmin, async (req, res) => {
    try {
      const fsMod = await import('fs');
      if (!fsMod.existsSync(INSTALLER_ZIP_PATH)) {
        await buildCpanelInstallerZip();
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="TIKAMA-INSTALLER.zip"');
      res.sendFile(INSTALLER_ZIP_PATH);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در دانلود بسته نصاب.' });
    }
  });

  router.get('/api/admin/system/download-update-zip', requireSuperAdmin, async (req, res) => {
    try {
      const updateZipPath = path.resolve(process.cwd(), 'release', 'TIKAMA-UPDATE.zip');
      if (!fs.existsSync(updateZipPath)) {
        res.status(404).json({ error: 'بسته به‌روزرسانی TIKAMA-UPDATE.zip هنوز ساخته نشده است.' });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="TIKAMA-UPDATE.zip"');
      res.sendFile(updateZipPath);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خطا در دانلود بسته به‌روزرسانی.' });
    }
  });

  // =========================================================================
  // P. PUBLISHED EVENT EDITING, SAFE ARCHIVAL & TICKET-GUARDED DELETION
  // =========================================================================

  router.get('/api/admin/events/check-slug', requireSuperAdmin, (req, res) => {
    const raw = String(req.query.slug || '').trim();
    const excludeId = req.query.excludeEventId ? Number(req.query.excludeEventId) : null;
    const normalized = normalizeCustomSlug(raw);
    if (!raw) {
      res.json({ valid: true, available: true, normalized: '', url_preview: '/shows/' });
      return;
    }
    const err = validateCustomSlug(normalized);
    if (err || !normalized) {
      res.json({
        valid: false,
        available: false,
        normalized,
        error: err || 'آدرس اختصاصی معتبر نیست.',
        url_preview: `/shows/${normalized}`,
      });
      return;
    }
    const taken = isEventSlugTaken(normalized, excludeId);
    res.json({
      valid: true,
      available: !taken,
      normalized,
      error: taken ? 'این آدرس قبلاً برای رویداد دیگری استفاده شده است.' : null,
      url_preview: `/shows/${normalized}`,
    });
  });

  router.get('/api/admin/events/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const event = db
      .prepare(
        `SELECT e.*, c.name as category_name,
                (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.deleted_at IS NULL) as issued_tickets_count,
                (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.is_guest = 1 AND t.deleted_at IS NULL) as guest_tickets_count
         FROM events e
         JOIN categories c ON c.id = e.category_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, any> | undefined;
    if (!event) {
      res.status(404).json({ error: 'رویداد مورد نظر یافت نشد.' });
      return;
    }
    const linkedBanner = db.prepare('SELECT id, is_active, title, target_url FROM hero_banners WHERE event_id = ? ORDER BY id ASC LIMIT 1').get(id) as any;
    const sessionsRaw = db
      .prepare(
        `SELECT s.*,
                (SELECT COUNT(*) FROM tickets t WHERE t.session_id = s.id AND t.deleted_at IS NULL) as issued_tickets_count
         FROM event_sessions s
         WHERE s.event_id = ?
         ORDER BY s.session_date ASC, s.start_time ASC`
      )
      .all(id) as any[];
    res.json({
      event: {
        ...event,
        show_in_slider: Boolean(linkedBanner && Number(linkedBanner.is_active) === 1),
        linked_banner: linkedBanner || null,
      },
      sessions: attachTagsToSessions(sessionsRaw),
    });
  });

  router.put('/api/admin/events/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const b = req.body || {};

    let nextSlug = String(existing.slug || '');
    if (b.slug !== undefined) {
      const rawSlug = String(b.slug || '').trim();
      if (rawSlug !== '') {
        const normalizedSlug = normalizeCustomSlug(rawSlug);
        const slugErr = validateCustomSlug(normalizedSlug);
        if (slugErr || !normalizedSlug) {
          res.status(400).json({ error: slugErr || 'آدرس اختصاصی رویداد معتبر نیست.' });
          return;
        }
        if (normalizedSlug !== existing.slug && isEventSlugTaken(normalizedSlug, id)) {
          res.status(409).json({ error: 'این آدرس اختصاصی قبلاً برای رویداد دیگری ثبت شده است.' });
          return;
        }
        nextSlug = normalizedSlug;
      }
    }

    const summaryHtml =
      b.summary_html !== undefined
        ? sanitizeRichHtml(b.summary_html)
        : existing.summary_html || '';
    const descriptionHtml =
      b.description_html !== undefined
        ? sanitizeRichHtml(b.description_html)
        : existing.description_html || '';

    const summaryPlain =
      b.summary_html !== undefined
        ? stripHtmlToPlainText(summaryHtml)
        : b.summary !== undefined
          ? String(b.summary).trim()
          : existing.summary;
    const descriptionPlain =
      b.description_html !== undefined
        ? stripHtmlToPlainText(descriptionHtml)
        : b.description !== undefined
          ? String(b.description).trim()
          : existing.description;

    const summaryStyleObj =
      b.summary_style !== undefined
        ? sanitizeTextAppearanceStyle(b.summary_style, { font_size: 15, line_height: 1.85 })
        : null;
    const descriptionStyleObj =
      b.description_style !== undefined
        ? sanitizeTextAppearanceStyle(b.description_style, { font_size: 15, line_height: 1.95 })
        : null;
    const preShowNoticeHtml =
      b.pre_show_notice_html !== undefined
        ? sanitizeRichHtml(b.pre_show_notice_html)
        : existing.pre_show_notice_html || '';
    const preShowNoticeStyleObj =
      b.pre_show_notice_style !== undefined
        ? sanitizeTextAppearanceStyle(b.pre_show_notice_style, { font_size: 13, line_height: 1.8 })
        : null;

    const allowedStatuses = ['draft', 'on_sale', 'paused', 'sold_out', 'ended'];
    const nextStatus = b.sale_status && allowedStatuses.includes(b.sale_status) ? b.sale_status : existing.sale_status;

    const coverImg = b.cover_image !== undefined ? String(b.cover_image).trim() : existing.cover_image;
    const posterImg = b.poster_image !== undefined ? String(b.poster_image).trim() : existing.poster_image;
    const galleryJson =
      b.gallery !== undefined
        ? JSON.stringify(Array.isArray(b.gallery) ? b.gallery.filter((x: unknown) => typeof x === 'string' && x.trim()) : [])
        : b.gallery_json !== undefined
          ? String(b.gallery_json)
          : existing.gallery_json;

    const issuedTicketsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE event_id = ? AND deleted_at IS NULL AND status IN ('valid', 'used')`).get(id) as { c: number }
    ).c;

    // Resolve hall map change if explicitly updated
    let nextHallMapId: number | null = existing.hall_map_id ? Number(existing.hall_map_id) : null;
    let nextHasSeatMap: number = Number(existing.has_seat_map || 0);
    let nextHallSnapshotJson = String(existing.hall_map_snapshot_json || '');
    let nextHallMapRow: Record<string, any> | undefined;
    const hallMapExplicitlyUpdated = b.hall_map_id !== undefined || b.has_seat_map !== undefined;

    if (hallMapExplicitlyUpdated) {
      if (b.has_seat_map === false || b.has_seat_map === 0) {
        nextHasSeatMap = 0;
        nextHallMapId = b.hall_map_id === null ? null : nextHallMapId;
      } else {
        const candidateMapId = b.hall_map_id !== undefined ? (b.hall_map_id ? Number(b.hall_map_id) : null) : nextHallMapId;
        nextHallMapId = candidateMapId;
        if (candidateMapId) {
          nextHallMapRow = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(candidateMapId) as Record<string, any> | undefined;
          if (nextHallMapRow) {
            const seatsSpec = extractRealSeatsFromHallMap(nextHallMapRow);
            const nextStageGeo = normalizeStageGeometry(nextHallMapRow, Number(nextHallMapRow.canvas_width || 960));
            nextHallSnapshotJson = JSON.stringify({
              hall_map_id: nextHallMapRow.id,
              hall_map_name: nextHallMapRow.name,
              hall_map_version: nextHallMapRow.version,
              stage_label: nextHallMapRow.stage_label,
              ...nextStageGeo,
              canvas_width: nextHallMapRow.canvas_width,
              canvas_height: nextHallMapRow.canvas_height,
              sections: JSON.parse(nextHallMapRow.sections_json || '[]'),
              rows: JSON.parse(nextHallMapRow.rows_json || '[]'),
              aisles: JSON.parse(nextHallMapRow.aisles_json || '[]'),
              seats: seatsSpec,
            });
            nextHasSeatMap = 1;
          }
        } else if (b.has_seat_map) {
          nextHasSeatMap = 1;
        }
      }
    }

    // Resolve updated venue snapshot (saved venue lookup if requested, or direct manual edits)
    let venueFallback: Record<string, any> = existing;
    if (b.venue_source === 'saved' && b.venue_hall_map_id) {
      const hm = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(Number(b.venue_hall_map_id)) as Record<string, any> | undefined;
      if (hm) {
        venueFallback = {
          ...existing,
          venue_source: 'saved',
          hall_map_id: hm.id,
          venue_name: hm.venue_name || hm.name,
          complex_name: hm.complex_name || '',
          province: hm.province || '',
          city: hm.city || existing.city,
          district: hm.district || '',
          address: hm.address || '',
          postal_code: hm.postal_code || '',
          venue_phone: hm.phone || '',
          venue_description: hm.venue_description || '',
          neshan_code: hm.neshan_code || '',
          neshan_url: hm.neshan_url || '',
          geo_lat: hm.geo_lat ?? null,
          geo_lng: hm.geo_lng ?? null,
        };
      }
    }

    const nextSnapshot = buildVenueSnapshot(
      {
        venue_source: b.venue_source ?? existing.venue_source ?? 'saved',
        hall_map_id: b.venue_hall_map_id ?? b.hall_map_id ?? nextHallMapId,
        venue_name: b.venue_name !== undefined ? b.venue_name : venueFallback.venue_name,
        complex_name: b.complex_name !== undefined ? b.complex_name : venueFallback.complex_name,
        province: b.province !== undefined ? b.province : venueFallback.province,
        city: b.city !== undefined ? b.city : venueFallback.city,
        district: b.district !== undefined ? b.district : venueFallback.district,
        address: b.address !== undefined ? b.address : venueFallback.address,
        postal_code: b.postal_code !== undefined ? b.postal_code : venueFallback.postal_code,
        venue_phone: b.venue_phone !== undefined ? b.venue_phone : venueFallback.venue_phone,
        venue_description: b.venue_description !== undefined ? b.venue_description : venueFallback.venue_description,
        neshan_code: b.neshan_code !== undefined ? b.neshan_code : venueFallback.neshan_code,
        neshan_url: b.neshan_url !== undefined ? b.neshan_url : venueFallback.neshan_url,
        geo_lat: b.geo_lat !== undefined ? b.geo_lat : venueFallback.geo_lat,
        geo_lng: b.geo_lng !== undefined ? b.geo_lng : venueFallback.geo_lng,
      },
      venueFallback
    );

    const venueCoreChanged =
      nextSnapshot.venue_name !== String(existing.venue_name || '') ||
      nextSnapshot.city !== String(existing.city || '') ||
      nextSnapshot.address !== String(existing.address || '') ||
      nextSnapshot.complex_name !== String(existing.complex_name || '');

    if (issuedTicketsCount > 0 && venueCoreChanged && !b.confirmVenueChange) {
      res.status(409).json({
        requiresVenueConfirmation: true,
        issuedTicketsCount,
        error: `برای این رویداد ${issuedTicketsCount} بلیت صادر شده است. تغییر اطلاعات محل اجرا مستقیماً روی نمایش نشانی بلیت‌ها اثر می‌گذارد و نیاز به تأیید مدیر دارد.`,
      });
      return;
    }

    const prevSlug = String(existing.slug || '');
    const prevTitle = String(existing.title || '');

    // IMPORTANT: Preserves existing organizer/director/artists DB columns untouched & NEVER modifies past orders or master hall_maps!
    db.prepare(
      `UPDATE events SET
        title = ?,
        slug = ?,
        category_id = ?,
        cover_image = ?,
        poster_image = ?,
        gallery_json = ?,
        promo_video_url = ?,
        summary = ?,
        summary_html = ?,
        summary_style_json = ?,
        description = ?,
        description_html = ?,
        description_style_json = ?,
        pre_show_notice_html = ?,
        pre_show_notice_style_json = ?,
        venue_source = ?,
        venue_name = ?,
        complex_name = ?,
        province = ?,
        city = ?,
        district = ?,
        address = ?,
        postal_code = ?,
        venue_phone = ?,
        venue_description = ?,
        neshan_code = ?,
        neshan_url = ?,
        geo_lat = ?,
        geo_lng = ?,
        venue_snapshot_json = ?,
        duration_minutes = ?,
        age_limit = ?,
        rules = ?,
        contact_info = ?,
        sale_status = ?,
        is_archived = ?,
        is_featured = ?,
        is_recommended = ?,
        is_special_offer = ?,
        has_seat_map = ?,
        hall_map_id = ?,
        hall_map_snapshot_json = ?,
        seo_title = ?,
        seo_description = ?
       WHERE id = ?`
    ).run(
      b.title ? String(b.title).trim() : existing.title,
      nextSlug,
      b.category_id ? Number(b.category_id) : existing.category_id,
      coverImg || posterImg,
      posterImg || coverImg,
      galleryJson,
      b.promo_video_url !== undefined ? String(b.promo_video_url).trim() : existing.promo_video_url,
      summaryPlain,
      summaryHtml,
      summaryStyleObj ? JSON.stringify(summaryStyleObj) : existing.summary_style_json || '{}',
      descriptionPlain,
      descriptionHtml,
      descriptionStyleObj ? JSON.stringify(descriptionStyleObj) : existing.description_style_json || '{}',
      preShowNoticeHtml,
      preShowNoticeStyleObj ? JSON.stringify(preShowNoticeStyleObj) : existing.pre_show_notice_style_json || '{}',
      nextSnapshot.venue_source,
      nextSnapshot.venue_name,
      nextSnapshot.complex_name,
      nextSnapshot.province,
      nextSnapshot.city,
      nextSnapshot.district,
      nextSnapshot.address,
      nextSnapshot.postal_code,
      nextSnapshot.venue_phone,
      nextSnapshot.venue_description,
      nextSnapshot.neshan_code,
      nextSnapshot.neshan_url,
      nextSnapshot.geo_lat,
      nextSnapshot.geo_lng,
      JSON.stringify(nextSnapshot),
      b.duration_minutes != null ? Number(b.duration_minutes) : existing.duration_minutes,
      b.age_limit !== undefined ? String(b.age_limit).trim() : existing.age_limit,
      b.rules !== undefined ? String(b.rules).trim() : existing.rules,
      b.contact_info !== undefined ? String(b.contact_info).trim() : existing.contact_info,
      nextStatus,
      b.is_archived !== undefined ? (b.is_archived ? 1 : 0) : existing.is_archived || 0,
      b.is_featured !== undefined ? (b.is_featured ? 1 : 0) : existing.is_featured,
      b.is_recommended !== undefined ? (b.is_recommended ? 1 : 0) : existing.is_recommended || 0,
      b.is_special_offer !== undefined ? (b.is_special_offer ? 1 : 0) : existing.is_special_offer,
      nextHasSeatMap,
      nextHallMapId,
      nextHallSnapshotJson,
      b.seo_title !== undefined ? String(b.seo_title).trim() : existing.seo_title,
      b.seo_description !== undefined ? String(b.seo_description).trim() : existing.seo_description,
      id
    );

    if (prevSlug && nextSlug && prevSlug !== nextSlug) {
      recordEventSlugRedirect(id, prevSlug, nextSlug);
    }

    // Safely hydrate/sync seated sessions with 0 sold/guest tickets if hall map or seated mode was explicitly updated
    if (hallMapExplicitlyUpdated && nextHasSeatMap && nextHallMapRow) {
      const evRules = getEventPricingRules(id, Number(existing.base_price_toman || 0));
      const seatsSpec = extractRealSeatsFromHallMap(nextHallMapRow);
      const sessRows = db.prepare('SELECT id, sale_type, price_toman FROM event_sessions WHERE event_id = ?').all(id) as any[];
      for (const sr of sessRows) {
        const hasTickets = (
          db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE session_id = ? AND deleted_at IS NULL`).get(sr.id) as { c: number }
        ).c;
        if (hasTickets === 0) {
          db.prepare('DELETE FROM hall_seats WHERE session_id = ?').run(sr.id);
          db.prepare('UPDATE event_sessions SET sale_type = ?, hall_map_id = ?, hall_map_snapshot_json = ?, capacity = ? WHERE id = ?').run(
            'seated',
            nextHallMapId,
            nextHallSnapshotJson,
            seatsSpec.length || 60,
            sr.id
          );
          if (seatsSpec.length > 0) {
            instantiateSessionSeatsFromSnapshot(sr.id, seatsSpec, undefined, [], {
              ...evRules,
              base_price_toman: Number(sr.price_toman || evRules.base_price_toman || 0),
            });
          }
        }
      }
    }

    const sliderChoice = typeof b.show_in_slider === 'boolean' ? b.show_in_slider : null;
    syncEventHeroBanner(id, sliderChoice, prevTitle);

    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      venueCoreChanged ? 'event_updated_with_venue' : 'event_updated',
      'event',
      id,
      { title: b.title || existing.title, slug: nextSlug, sale_status: nextStatus, is_archived: b.is_archived, venueChanged: venueCoreChanged },
      req.ip
    );

    const updatedEv = db.prepare('SELECT * FROM events WHERE id = ?').get(id) as Record<string, any>;
    const updatedBanner = db.prepare('SELECT id, is_active FROM hero_banners WHERE event_id = ? ORDER BY id ASC LIMIT 1').get(id) as any;
    res.json({
      ok: true,
      event: {
        ...updatedEv,
        show_in_slider: Boolean(updatedBanner && Number(updatedBanner.is_active) === 1),
      },
    });
  });

  router.put('/api/admin/events/:id/archive', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const rawFlag = req.body?.is_archived !== undefined ? req.body.is_archived : req.body?.archived;
    const archive = rawFlag !== false && rawFlag !== 0 && rawFlag !== '0' ? 1 : 0;
    const existing = db.prepare('SELECT id, title, sale_status FROM events WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const nextStatus = archive ? 'ended' : existing.sale_status === 'ended' || existing.sale_status === 'paused' ? 'on_sale' : existing.sale_status;
    const nextOverride = archive ? 'archived' : 'active';
    const nextArchivedAt = archive ? new Date().toISOString() : '';
    db.prepare(`UPDATE events SET is_archived = ?, archive_override = ?, archived_at = ?, sale_status = ? WHERE id = ?`).run(
      archive,
      nextOverride,
      nextArchivedAt,
      nextStatus,
      id
    );
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      archive ? 'event_archived' : 'event_unarchived',
      'event',
      id,
      { title: existing.title, is_archived: archive, archive_override: nextOverride },
      req.ip
    );
    res.json({ ok: true, is_archived: archive, archive_override: nextOverride, sale_status: nextStatus });
  });

  router.delete('/api/admin/events/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    try {
      const delTx = db.transaction(() => {
        const ev = db.prepare('SELECT id, title, slug FROM events WHERE id = ?').get(id) as { id: number; title: string; slug: string } | undefined;
        if (!ev) throw Object.assign(new Error('رویداد مورد نظر یافت نشد.'), { statusCode: 404 });

        const issuedTicketsCount = (
          db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE event_id = ?`).get(id) as { c: number }
        ).c;
        const guestTicketsCount = (
          db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE event_id = ? AND is_guest = 1`).get(id) as { c: number }
        ).c;

        if (issuedTicketsCount > 0) {
          const reason =
            guestTicketsCount > 0
              ? `برای این رویداد ${issuedTicketsCount} بلیت (شامل ${guestTicketsCount} بلیت نماینده/مهمان) ثبت شده است. حذف کامل رویداد دارای سابقه بلیت مجاز نیست؛ از «توقف فروش» یا «آرشیو کردن» استفاده کنید.`
              : `برای این رویداد ${issuedTicketsCount} بلیت صادر شده است. جهت حفظ سوابق مالی و بلیت‌های خریداران، حذف مستقیم مجاز نیست؛ می‌توانید رویداد را متوقف یا آرشیو کنید.`;
          throw Object.assign(new Error(reason), { statusCode: 409, code: 'HAS_ISSUED_TICKETS', issuedTicketsCount, guestTicketsCount });
        }

        const paidOrdersCount = (
          db.prepare(`SELECT COUNT(*) as c FROM orders WHERE event_id = ? AND status IN ('paid', 'completed', 'refunded')`).get(id) as { c: number }
        ).c;
        if (paidOrdersCount > 0) {
          throw Object.assign(
            new Error(`برای این رویداد ${paidOrdersCount} سفارش مالی ثبت شده است. حذف مستقیم مجاز نیست؛ از گزینه «آرشیو کردن» استفاده کنید.`),
            { statusCode: 409, code: 'HAS_FINANCIAL_ORDERS', paidOrdersCount }
          );
        }

        db.prepare('DELETE FROM orders WHERE event_id = ?').run(id);
        db.prepare('DELETE FROM hall_seats WHERE session_id IN (SELECT id FROM event_sessions WHERE event_id = ?)').run(id);
        db.prepare('DELETE FROM event_sessions WHERE event_id = ?').run(id);
        db.prepare('DELETE FROM events WHERE id = ?').run(id);

        writeAuditLog(
          req.authUser!.id,
          req.authUser!.full_name,
          'event_deleted',
          'event',
          id,
          { title: ev.title, slug: ev.slug },
          req.ip
        );
        return { deleted: true };
      });

      const result = delTx.immediate();
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(err.statusCode || 400).json({
        error: err.message || 'خطا در حذف رویداد',
        code: err.code,
        issuedTicketsCount: err.issuedTicketsCount,
        guestTicketsCount: err.guestTicketsCount,
      });
    }
  });

  // =========================================================================
  // Q. HOMEPAGE INTRO & SEARCH BAR MANAGER
  // =========================================================================

  router.get('/api/homepage-intro', (_req, res) => {
    const intro = db.prepare('SELECT * FROM homepage_intro_settings WHERE id = 1').get();
    res.json({ intro });
  });

  router.get('/api/admin/homepage-intro', requireSuperAdmin, (_req, res) => {
    const intro = db.prepare('SELECT * FROM homepage_intro_settings WHERE id = 1').get();
    res.json({ intro });
  });

  router.put('/api/admin/homepage-intro', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    const existing = db.prepare('SELECT * FROM homepage_intro_settings WHERE id = 1').get() as Record<string, any>;
    const allowedAligns = ['right', 'center', 'left'];
    const align = allowedAligns.includes(b.text_align) ? b.text_align : existing?.text_align || 'right';

    const parsedPadding = b.padding_y !== undefined ? Number(b.padding_y) : Number(existing.padding_y ?? 36);
    const parsedMinHeight = b.min_height !== undefined ? Number(b.min_height) : Number(existing.min_height ?? 0);

    db.prepare(
      `UPDATE homepage_intro_settings SET
        is_active = ?,
        use_adaptive_theme = ?,
        title = ?,
        description = ?,
        title_color = ?,
        text_color = ?,
        title_size = ?,
        text_size = ?,
        font_family = ?,
        text_align = ?,
        bg_color = ?,
        bg_image_url = ?,
        padding_y = ?,
        min_height = ?,
        search_enabled = ?,
        search_placeholder = ?,
        search_bg_color = ?,
        search_text_color = ?,
        search_font_size = ?,
        search_button_text = ?,
        search_button_bg = ?,
        search_button_text_color = ?,
        search_radius = ?,
        updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
      b.use_adaptive_theme !== undefined ? (b.use_adaptive_theme ? 1 : 0) : (existing.use_adaptive_theme ?? 1),
      b.title !== undefined ? String(b.title).trim() : existing.title,
      b.description !== undefined ? String(b.description).trim() : existing.description,
      b.title_color !== undefined ? String(b.title_color).trim() : existing.title_color,
      b.text_color !== undefined ? String(b.text_color).trim() : existing.text_color,
      Math.max(16, Math.min(64, Number(b.title_size ?? existing.title_size) || 30)),
      Math.max(11, Math.min(28, Number(b.text_size ?? existing.text_size) || 14)),
      b.font_family !== undefined ? String(b.font_family).trim() || 'Vazirmatn' : existing.font_family,
      align,
      b.bg_color !== undefined ? String(b.bg_color).trim() : existing.bg_color,
      b.bg_image_url !== undefined ? String(b.bg_image_url).trim() : existing.bg_image_url,
      Math.max(0, Math.min(160, Number.isFinite(parsedPadding) ? parsedPadding : 36)),
      Math.max(0, Math.min(640, Number.isFinite(parsedMinHeight) ? parsedMinHeight : 0)),
      b.search_enabled !== undefined ? (b.search_enabled ? 1 : 0) : existing.search_enabled,
      b.search_placeholder !== undefined ? String(b.search_placeholder) : existing.search_placeholder,
      b.search_bg_color !== undefined ? String(b.search_bg_color).trim() : existing.search_bg_color,
      b.search_text_color !== undefined ? String(b.search_text_color).trim() : existing.search_text_color,
      Math.max(11, Math.min(22, Number(b.search_font_size ?? existing.search_font_size) || 14)),
      b.search_button_text !== undefined ? String(b.search_button_text).trim() : existing.search_button_text,
      b.search_button_bg !== undefined ? String(b.search_button_bg).trim() : existing.search_button_bg,
      b.search_button_text_color !== undefined ? String(b.search_button_text_color).trim() : existing.search_button_text_color,
      Math.max(0, Math.min(32, Number(b.search_radius ?? existing.search_radius) || 12))
    );

    const updated = db.prepare('SELECT * FROM homepage_intro_settings WHERE id = 1').get();
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      'homepage_intro_updated',
      'homepage_intro',
      1,
      { is_active: (updated as any).is_active, search_enabled: (updated as any).search_enabled },
      req.ip
    );
    res.json({ ok: true, intro: updated });
  });

  // =========================================================================
  // R. STATIC PAGES CMS, VERSIONING (TERMS & PAGES) & FAQ MANAGER
  // =========================================================================

  router.get('/api/admin/cms/pages', requireSuperAdmin, (_req, res) => {
    const pages = db
      .prepare(
        `SELECT p.*,
                (SELECT COUNT(*) FROM cms_page_versions v WHERE v.page_id = p.id) as versions_count
         FROM cms_pages p
         ORDER BY CASE p.slug WHEN 'faq' THEN 1 WHEN 'contact' THEN 2 WHEN 'terms' THEN 3 WHEN 'about' THEN 4 ELSE 5 END, p.id ASC`
      )
      .all();
    res.json({ pages });
  });

  router.get('/api/admin/cms/pages/:slug', requireSuperAdmin, (req, res) => {
    const slug = String(req.params.slug).trim();
    const page = db.prepare('SELECT * FROM cms_pages WHERE slug = ?').get(slug) as Record<string, any> | undefined;
    if (!page) {
      res.status(404).json({ error: 'صفحه مورد نظر یافت نشد.' });
      return;
    }
    const versions = db
      .prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC')
      .all(page.id);
    const faqItems =
      slug === 'faq'
        ? db.prepare('SELECT * FROM faq_items ORDER BY sort_order ASC, id ASC').all()
        : [];
    res.json({ page: { ...page, versions, faqItems } });
  });

  router.put('/api/admin/cms/pages/:slug/draft', requireSuperAdmin, (req, res) => {
    const slug = String(req.params.slug).trim();
    const page = db.prepare('SELECT * FROM cms_pages WHERE slug = ?').get(slug) as Record<string, any> | undefined;
    if (!page) {
      res.status(404).json({ error: 'صفحه یافت نشد.' });
      return;
    }
    const b = req.body || {};
    const draftTitle = b.title !== undefined ? String(b.title).trim() : page.draft_title || page.title;
    const draftContent = b.content !== undefined ? sanitizeRichHtml(b.content) : page.draft_content || page.content;
    const contentStyle = b.content_style
      ? JSON.stringify(sanitizeTextAppearanceStyle(b.content_style))
      : page.content_style_json || '{}';
    const contactInfoJson =
      b.contact_info !== undefined ? JSON.stringify(b.contact_info) : page.contact_info_json || '{}';
    const aboutSectionsJson =
      b.about_sections !== undefined ? JSON.stringify(b.about_sections) : page.about_sections_json || '{}';

    db.prepare(
      `UPDATE cms_pages SET
        draft_title = ?,
        draft_content = ?,
        content_style_json = ?,
        contact_info_json = ?,
        about_sections_json = ?,
        seo_title = COALESCE(?, seo_title),
        seo_description = COALESCE(?, seo_description),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      draftTitle,
      draftContent,
      contentStyle,
      contactInfoJson,
      aboutSectionsJson,
      b.seo_title ?? null,
      b.seo_description ?? null,
      page.id
    );

    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'cms_page_draft_saved', 'cms_page', slug, { title: draftTitle }, req.ip);
    res.json({ ok: true, page: db.prepare('SELECT * FROM cms_pages WHERE id = ?').get(page.id) });
  });

  router.post('/api/admin/cms/pages/:slug/publish', requireSuperAdmin, (req, res) => {
    const slug = String(req.params.slug).trim();
    const page = db.prepare('SELECT * FROM cms_pages WHERE slug = ?').get(slug) as Record<string, any> | undefined;
    if (!page) {
      res.status(404).json({ error: 'صفحه یافت نشد.' });
      return;
    }
    const b = req.body || {};
    const finalTitle = String(b.title ?? page.draft_title ?? page.title).trim() || page.title;
    const finalContent = sanitizeRichHtml(b.content !== undefined ? b.content : page.draft_content || page.content);
    const contentStyleJson = b.content_style
      ? JSON.stringify(sanitizeTextAppearanceStyle(b.content_style))
      : page.content_style_json || '{}';
    const contactInfoJson =
      b.contact_info !== undefined ? JSON.stringify(b.contact_info) : page.contact_info_json || '{}';
    const aboutSectionsJson =
      b.about_sections !== undefined ? JSON.stringify(b.about_sections) : page.about_sections_json || '{}';
    const changeNote = String(b.change_note || '').trim();

    const publishTx = db.transaction(() => {
      const maxVerRow = db.prepare('SELECT COALESCE(MAX(version_number), 0) as m FROM cms_page_versions WHERE page_id = ?').get(page.id) as { m: number };
      const nextVersion = maxVerRow.m + 1;

      // Mark previous published versions as archived (preserving full history!)
      db.prepare(`UPDATE cms_page_versions SET status = 'archived' WHERE page_id = ? AND status = 'published'`).run(page.id);

      const metaJson = JSON.stringify({
        content_style_json: contentStyleJson,
        contact_info_json: contactInfoJson,
        about_sections_json: aboutSectionsJson,
        seo_title: b.seo_title ?? page.seo_title ?? '',
        seo_description: b.seo_description ?? page.seo_description ?? '',
      });

      const vInfo = db
        .prepare(
          `INSERT INTO cms_page_versions (
            page_id, page_slug, version_number, title, content, meta_json, status, change_note,
            created_by_user_id, created_by_name, published_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, datetime('now'))`
        )
        .run(
          page.id,
          slug,
          nextVersion,
          finalTitle,
          finalContent,
          metaJson,
          changeNote || `انتشار نسخه ${nextVersion}`,
          req.authUser!.id,
          req.authUser!.full_name
        );

      db.prepare(
        `UPDATE cms_pages SET
          title = ?,
          content = ?,
          draft_title = ?,
          draft_content = ?,
          content_style_json = ?,
          contact_info_json = ?,
          about_sections_json = ?,
          seo_title = COALESCE(?, seo_title),
          seo_description = COALESCE(?, seo_description),
          is_published = 1,
          current_version = ?,
          published_at = datetime('now'),
          published_by_user_id = ?,
          published_by_name = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        finalTitle,
        finalContent,
        finalTitle,
        finalContent,
        contentStyleJson,
        contactInfoJson,
        aboutSectionsJson,
        b.seo_title ?? null,
        b.seo_description ?? null,
        nextVersion,
        req.authUser!.id,
        req.authUser!.full_name,
        page.id
      );

      writeAuditLog(
        req.authUser!.id,
        req.authUser!.full_name,
        'cms_page_published',
        'cms_page',
        slug,
        { version: nextVersion, title: finalTitle, changeNote },
        req.ip
      );

      return { versionId: Number(vInfo.lastInsertRowid), versionNumber: nextVersion };
    });

    const out = publishTx.immediate();
    const updatedPage = db.prepare('SELECT * FROM cms_pages WHERE id = ?').get(page.id) as Record<string, any>;
    const versions = db.prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC').all(page.id);
    res.json({ ok: true, ...out, page: { ...updatedPage, versions } });
  });

  router.post('/api/admin/cms/pages/:slug/unpublish', requireSuperAdmin, (req, res) => {
    const slug = String(req.params.slug).trim();
    const page = db.prepare('SELECT id, title FROM cms_pages WHERE slug = ?').get(slug) as { id: number; title: string } | undefined;
    if (!page) {
      res.status(404).json({ error: 'صفحه یافت نشد.' });
      return;
    }
    db.prepare(`UPDATE cms_pages SET is_published = 0, updated_at = datetime('now') WHERE id = ?`).run(page.id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'cms_page_unpublished', 'cms_page', slug, { title: page.title }, req.ip);
    res.json({ ok: true, page: db.prepare('SELECT * FROM cms_pages WHERE id = ?').get(page.id) });
  });

  router.post('/api/admin/cms/pages/:slug/revert/:versionId', requireSuperAdmin, (req, res) => {
    const slug = String(req.params.slug).trim();
    const versionId = Number(req.params.versionId);
    const page = db.prepare('SELECT * FROM cms_pages WHERE slug = ?').get(slug) as Record<string, any> | undefined;
    const targetVer = db.prepare('SELECT * FROM cms_page_versions WHERE id = ? AND page_slug = ?').get(versionId, slug) as Record<string, any> | undefined;
    if (!page || !targetVer) {
      res.status(404).json({ error: 'نسخه مورد نظر یافت نشد.' });
      return;
    }

    const revertTx = db.transaction(() => {
      let meta: any = {};
      try {
        meta = JSON.parse(targetVer.meta_json || '{}');
      } catch {
        meta = {};
      }
      const maxVerRow = db.prepare('SELECT COALESCE(MAX(version_number), 0) as m FROM cms_page_versions WHERE page_id = ?').get(page.id) as { m: number };
      const nextVersion = maxVerRow.m + 1;

      db.prepare(`UPDATE cms_page_versions SET status = 'archived' WHERE page_id = ? AND status = 'published'`).run(page.id);
      db.prepare(
        `INSERT INTO cms_page_versions (
          page_id, page_slug, version_number, title, content, meta_json, status, change_note,
          created_by_user_id, created_by_name, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, datetime('now'))`
      ).run(
        page.id,
        slug,
        nextVersion,
        targetVer.title,
        targetVer.content,
        targetVer.meta_json || '{}',
        `بازگشت به نسخه ${targetVer.version_number}`,
        req.authUser!.id,
        req.authUser!.full_name
      );

      db.prepare(
        `UPDATE cms_pages SET
          title = ?,
          content = ?,
          draft_title = ?,
          draft_content = ?,
          content_style_json = COALESCE(?, content_style_json),
          contact_info_json = COALESCE(?, contact_info_json),
          about_sections_json = COALESCE(?, about_sections_json),
          is_published = 1,
          current_version = ?,
          published_at = datetime('now'),
          published_by_user_id = ?,
          published_by_name = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        targetVer.title,
        targetVer.content,
        targetVer.title,
        targetVer.content,
        meta.content_style_json ?? null,
        meta.contact_info_json ?? null,
        meta.about_sections_json ?? null,
        nextVersion,
        req.authUser!.id,
        req.authUser!.full_name,
        page.id
      );

      writeAuditLog(
        req.authUser!.id,
        req.authUser!.full_name,
        'cms_page_reverted',
        'cms_page',
        slug,
        { revertedFromVersion: targetVer.version_number, newVersion: nextVersion },
        req.ip
      );
      return nextVersion;
    });

    const newVersion = revertTx.immediate();
    const updatedPage = db.prepare('SELECT * FROM cms_pages WHERE id = ?').get(page.id) as Record<string, any>;
    const versions = db.prepare('SELECT * FROM cms_page_versions WHERE page_id = ? ORDER BY version_number DESC, id DESC').all(page.id);
    res.json({ ok: true, newVersion, page: { ...updatedPage, versions } });
  });

  // Structured FAQ Items CRUD
  router.get('/api/admin/faq', requireSuperAdmin, (_req, res) => {
    res.json({ items: db.prepare('SELECT * FROM faq_items ORDER BY sort_order ASC, id ASC').all() });
  });

  router.post('/api/admin/faq', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    const question = String(b.question || '').trim();
    const answerHtml = sanitizeRichHtml(b.answer_html ?? b.answer ?? '');
    if (!question || !answerHtml) {
      res.status(400).json({ error: 'متن سوال و پاسخ هر دو الزامی هستند.' });
      return;
    }
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM faq_items').get() as { m: number }).m;
    const info = db
      .prepare('INSERT INTO faq_items (question, answer_html, sort_order, is_active) VALUES (?, ?, ?, ?)')
      .run(question, answerHtml, b.sort_order != null ? Number(b.sort_order) : maxOrder + 1, b.is_active === false || b.is_active === 0 ? 0 : 1);
    const id = Number(info.lastInsertRowid);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'faq_item_created', 'faq_item', id, { question }, req.ip);
    res.json({ ok: true, id, item: db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) });
  });

  router.put('/api/admin/faq/reorder', requireSuperAdmin, (req, res) => {
    const ids: number[] = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    const upd = db.prepare('UPDATE faq_items SET sort_order = ?, updated_at = datetime(\'now\') WHERE id = ?');
    const tx = db.transaction(() => {
      ids.forEach((id, idx) => upd.run(idx, id));
    });
    tx();
    res.json({ ok: true });
  });

  router.put('/api/admin/faq/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'سوال مورد نظر یافت نشد.' });
      return;
    }
    const b = req.body || {};
    const question = b.question !== undefined ? String(b.question).trim() : existing.question;
    const answerHtml = b.answer_html !== undefined ? sanitizeRichHtml(b.answer_html) : b.answer !== undefined ? sanitizeRichHtml(b.answer) : existing.answer_html;
    const isActive = b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active;
    const sortOrder = b.sort_order !== undefined ? Number(b.sort_order) : existing.sort_order;
    db.prepare(`UPDATE faq_items SET question = ?, answer_html = ?, sort_order = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
      question,
      answerHtml,
      sortOrder,
      isActive,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'faq_item_updated', 'faq_item', id, { question, isActive }, req.ip);
    res.json({ ok: true, item: db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) });
  });

  router.delete('/api/admin/faq/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM faq_items WHERE id = ?').run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'faq_item_deleted', 'faq_item', id, {}, req.ip);
    res.json({ ok: true });
  });

  // =========================================================================
  // PHASE 5: REAL LIVE SEARCH, FULL ARCHIVE API & MANUAL ARCHIVE OVERRIDE
  // =========================================================================

  // Live homepage search connected to real DB (searches title, venue, city, category)
  router.get('/api/events/search', (req, res) => {
    syncEventArchiveStates();
    const rawQ = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all').trim();
    const city = String(req.query.city || 'all').trim();
    const includeArchived = req.query.includeArchived === '1' || req.query.includeArchived === 'true';
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 24)));

    let sql = `
      SELECT e.*, c.name as category_name, c.slug as category_slug,
             (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id AND s.status = 'on_sale') as active_sessions_count,
             (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) as last_session_jalali
      FROM events e
      JOIN categories c ON c.id = e.category_id
      WHERE e.sale_status != 'draft'
    `;
    const params: unknown[] = [];

    if (!includeArchived) {
      sql += ' AND COALESCE(e.is_archived, 0) = 0';
    }
    if (category && category !== 'all') {
      sql += ' AND c.slug = ?';
      params.push(category);
    }
    if (city && city !== 'all') {
      sql += ' AND e.city = ?';
      params.push(city);
    }
    if (rawQ) {
      const like = `%${rawQ}%`;
      sql += ' AND (e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR c.name LIKE ? OR c.slug LIKE ? OR e.summary LIKE ?)';
      params.push(like, like, like, like, like, like);
    }

    sql += ' ORDER BY e.is_featured DESC, e.is_bestseller DESC, e.id DESC LIMIT ?';
    params.push(limit);

    const nowMs = Date.now();
    const rawItems = db.prepare(sql).all(...params) as any[];
    const sessForSearch = db.prepare(
      `SELECT session_date, start_time, jalali_date, status, COALESCE(online_sale_status, 'active') as online_sale_status
       FROM event_sessions
       WHERE event_id = ? AND COALESCE(access_status, 'public') = 'public' AND status != 'cancelled'
       ORDER BY session_date ASC, start_time ASC`
    );
    const items = rawItems.map((it) => {
      const futureSess = (sessForSearch.all(it.id) as any[]).filter((s) => !isSessionStartedTehran(s, nowMs));
      const activeCount = futureSess.filter((s) => s.online_sale_status !== 'disabled').length;
      const lastFuture = futureSess.length > 0 ? futureSess[futureSess.length - 1] : null;
      return {
        ...it,
        active_sessions_count: activeCount,
        last_session_jalali: includeArchived ? it.last_session_jalali : (lastFuture?.jalali_date || ''),
      };
    });
    res.json({
      query: rawQ,
      total: items.length,
      server_now_iso: new Date(nowMs).toISOString(),
      server_now_ms: nowMs,
      items,
    });
  });

  // Full Archive API (/archive) — strictly completed/archived published events with search, filters, sort & pagination
  router.get('/api/events/archive', (req, res) => {
    syncEventArchiveStates();
    const rawQ = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all').trim();
    const city = String(req.query.city || 'all').trim();
    const sort = String(req.query.sort || 'newest_ended').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;

    let whereSql = `WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 1`;
    const params: unknown[] = [];

    if (category && category !== 'all') {
      whereSql += ' AND c.slug = ?';
      params.push(category);
    }
    if (city && city !== 'all') {
      whereSql += ' AND e.city = ?';
      params.push(city);
    }
    if (rawQ) {
      const like = `%${rawQ}%`;
      whereSql += ' AND (e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR c.name LIKE ?)';
      params.push(like, like, like, like);
    }

    const totalRow = db
      .prepare(`SELECT COUNT(*) as c FROM events e JOIN categories c ON c.id = e.category_id ${whereSql}`)
      .get(...params) as { c: number };
    const total = Number(totalRow?.c || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    let orderBy = `ORDER BY COALESCE(NULLIF(e.archived_at, ''), e.end_date, e.created_at) DESC, e.id DESC`;
    if (sort === 'oldest_ended') {
      orderBy = `ORDER BY COALESCE(NULLIF(e.archived_at, ''), e.end_date, e.created_at) ASC, e.id ASC`;
    } else if (sort === 'title_asc') {
      orderBy = `ORDER BY e.title ASC, e.id DESC`;
    }

    const items = db
      .prepare(
        `SELECT e.*, c.name as category_name, c.slug as category_slug,
                (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) as last_session_jalali,
                (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id) as sessions_count
         FROM events e
         JOIN categories c ON c.id = e.category_id
         ${whereSql}
         ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    const archiveCategories = db
      .prepare(
        `SELECT c.id, c.name, c.slug, COUNT(e.id) as count
         FROM events e
         JOIN categories c ON c.id = e.category_id
         WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 1
         GROUP BY c.id, c.name, c.slug
         ORDER BY count DESC, c.sort_order ASC`
      )
      .all();

    const archiveCities = db
      .prepare(
        `SELECT e.city, COUNT(e.id) as count
         FROM events e
         WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 1 AND COALESCE(e.city, '') != ''
         GROUP BY e.city
         ORDER BY count DESC`
      )
      .all();

    res.json({
      items,
      total,
      page,
      limit,
      totalPages,
      categories: archiveCategories,
      cities: archiveCities,
    });
  });

  // Super Admin Manual Archive Override (auto | archived | active)
  router.put('/api/admin/events/:id/archive-override', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const ev = db.prepare('SELECT id, title, sale_status, is_archived, archive_override FROM events WHERE id = ?').get(id) as any;
    if (!ev) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    const mode = String(req.body?.archive_override || '').trim();
    if (!['auto', 'archived', 'active'].includes(mode)) {
      res.status(400).json({ error: 'حالت آرشیو باید یکی از مقادیر auto، archived یا active باشد.' });
      return;
    }

    db.prepare(`UPDATE events SET archive_override = ? WHERE id = ?`).run(mode, id);
    syncEventArchiveStates(id);
    const updated = db.prepare('SELECT id, title, sale_status, is_archived, archive_override, archived_at FROM events WHERE id = ?').get(id);
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      'event_archive_override_changed',
      'event',
      id,
      { from: ev.archive_override || 'auto', to: mode, resultingArchived: (updated as any)?.is_archived },
      req.ip
    );
    res.json({ ok: true, event: updated });
  });

  // =========================================================================
  // R. MULTI-ROLE SUPPORT & TICKET SYSTEM (CUSTOMER, SALES REP, SUPER ADMIN)
  // =========================================================================

  const SUPPORT_ALLOWED_STATUSES = new Set(['new', 'in_progress', 'waiting_user', 'answered', 'closed']);
  const SUPPORT_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
  const SUPPORT_ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);

  const supportUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        if (!fs.existsSync(PRIVATE_SUPPORT_UPLOADS_DIR)) {
          fs.mkdirSync(PRIVATE_SUPPORT_UPLOADS_DIR, { recursive: true });
        }
        cb(null, PRIVATE_SUPPORT_UPLOADS_DIR);
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = SUPPORT_ALLOWED_EXTS.has(ext) ? ext : '.bin';
        cb(null, `sup_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${safeExt}`);
      },
    }),
    limits: { fileSize: 5 * 1024 * 1024 }, // Strict 5MB limit
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (SUPPORT_ALLOWED_EXTS.has(ext) && SUPPORT_ALLOWED_MIMES.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('فرمت فایل پیوست مجاز نیست. فرمت‌های مجاز: JPG، PNG، WebP و PDF (حداکثر ۵ مگابایت)'));
      }
    },
  });

  const handleSupportUploadMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('multipart/form-data')) {
      next();
      return;
    }
    supportUpload.single('attachment')(req, res, (err: any) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'حجم فایل پیوست نباید بیشتر از ۵ مگابایت باشد.' });
          return;
        }
        res.status(400).json({ error: err.message || 'خطا در آپلود فایل پیوست.' });
        return;
      }
      next();
    });
  };

  function maybeLogSupportReplySms(recipientMobile: string | null | undefined, ticketCode: string, subject: string) {
    const normalized = normalizeIranMobile(String(recipientMobile || ''));
    if (!normalized) return;
    setImmediate(() => {
      dispatchRealSmsEvent(
        'support_ticket_reply',
        normalized,
        { ticket_code: ticketCode, subject },
        { forceActive: true }
      ).catch(() => {});
    });
  }

  function loadSupportTicketDetail(ticketId: number) {
    const ticket = db
      .prepare(
        `SELECT st.*,
                u.full_name as user_full_name, u.username as user_username, u.mobile as user_mobile, u.role as user_role,
                au.full_name as assigned_admin_name,
                sr.rep_code as rep_code
         FROM support_tickets st
         LEFT JOIN users u ON u.id = st.user_id
         LEFT JOIN users au ON au.id = st.assigned_admin_id
         LEFT JOIN sales_representatives sr ON sr.id = st.rep_id
         WHERE st.id = ?`
      )
      .get(ticketId) as Record<string, any> | undefined;

    if (!ticket) return null;

    const rawMessages = db
      .prepare(`SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC, id ASC`)
      .all(ticketId) as Record<string, any>[];

    const rawAttachments = db
      .prepare(
        `SELECT id, ticket_id, message_id, original_name as original_filename, mime_type, size_bytes, uploaded_by_user_id, created_at
         FROM support_attachments
         WHERE ticket_id = ?
         ORDER BY id ASC`
      )
      .all(ticketId) as Record<string, any>[];

    const attachmentsByMessage = new Map<number, Record<string, any>[]>();
    for (const att of rawAttachments) {
      const mid = Number(att.message_id || 0);
      const list = attachmentsByMessage.get(mid) || [];
      list.push(att);
      attachmentsByMessage.set(mid, list);
    }

    const messages = rawMessages.map((m) => ({
      ...m,
      attachments: attachmentsByMessage.get(Number(m.id)) || [],
    }));

    const statusHistory = db
      .prepare(
        `SELECT id, ticket_id, from_status as old_status, to_status as new_status,
                changed_by_user_id, changed_by_name, note, created_at
         FROM support_status_history
         WHERE ticket_id = ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(ticketId);

    return { ticket, messages, statusHistory };
  }

  router.get('/api/support/unread-count', requireAuth, (req, res) => {
    const u = req.authUser!;
    if (u.role === 'super_admin') {
      const row = db
        .prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'`)
        .get() as { c: number };
      res.json({ unreadCount: Number(row?.c || 0) });
      return;
    }
    const row = db
      .prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE user_id = ? AND unread_by_user = 1`)
      .get(u.id) as { c: number };
    res.json({ unreadCount: Number(row?.c || 0) });
  });

  // Customer & Sales Rep: strictly own tickets only (cross-rep & cross-user isolation enforced)
  router.get('/api/support/tickets', requireAuth, (req, res) => {
    const u = req.authUser!;
    const statusFilter = String(req.query.status || '').trim();
    let sql = `
      SELECT st.*,
             (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) as messages_count,
             (SELECT COUNT(*) FROM support_attachments sa WHERE sa.ticket_id = st.id) as attachments_count
      FROM support_tickets st
      WHERE st.user_id = ?
    `;
    const params: unknown[] = [u.id];
    if (statusFilter && SUPPORT_ALLOWED_STATUSES.has(statusFilter)) {
      sql += ` AND st.status = ?`;
      params.push(statusFilter);
    }
    sql += ` ORDER BY COALESCE(st.last_message_at, st.created_at) DESC, st.id DESC`;
    const tickets = db.prepare(sql).all(...params);
    const unreadRow = db
      .prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE user_id = ? AND unread_by_user = 1`)
      .get(u.id) as { c: number };
    res.json({ tickets, unreadCount: Number(unreadRow?.c || 0) });
  });

  router.post('/api/support/tickets', requireAuth, handleSupportUploadMiddleware, (req, res) => {
    const u = req.authUser!;
    const b = req.body || {};
    const subject = String(b.subject || '').trim();
    const message = String(b.message || '').trim();
    const category = String(b.category || 'general').trim() || 'general';
    const topic = String(b.topic || '').trim();

    if (!subject || subject.length < 3) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'عنوان تیکت الزامی است (حداقل ۳ کاراکتر).' });
      return;
    }
    if (!message || message.length < 3) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'متن پیام پشتیبانی الزامی است.' });
      return;
    }

    const ticketCode = generateUniqueSupportTicketCode();
    const senderRole = u.role === 'sales_rep' ? 'sales_rep' : u.role === 'super_admin' ? 'super_admin' : 'customer';
    const senderName = u.role === 'sales_rep' ? (u.username || u.full_name) : (u.full_name || u.mobile || 'کاربر');

    const createdId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO support_tickets (
            ticket_code, user_id, sender_role, rep_id, category, topic, subject, message,
            status, unread_by_admin, unread_by_user, last_message_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', 1, 0, datetime('now'), datetime('now'))`
        )
        .run(ticketCode, u.id, senderRole, u.rep_id || null, category, topic, subject, message);

      const ticketId = Number(info.lastInsertRowid);
      const msgInfo = db
        .prepare(
          `INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(ticketId, u.id, senderRole, senderName, message);
      const messageId = Number(msgInfo.lastInsertRowid);

      if (req.file) {
        db.prepare(
          `INSERT INTO support_attachments (ticket_id, message_id, original_name, stored_filename, mime_type, size_bytes, uploaded_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          ticketId,
          messageId,
          path.basename(req.file.originalname || req.file.filename),
          req.file.filename,
          req.file.mimetype,
          req.file.size,
          u.id
        );
      }

      db.prepare(
        `INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note)
         VALUES (?, '', 'new', ?, ?, 'ایجاد تیکت توسط کاربر')`
      ).run(ticketId, u.id, senderName);

      return ticketId;
    })();

    writeAuditLog(u.id, senderName, 'support_ticket_created', 'support_ticket', createdId, { ticketCode, senderRole, category }, req.ip);
    const detail = loadSupportTicketDetail(createdId);
    res.json({ ok: true, id: createdId, ticket_code: ticketCode, ...detail });
  });

  router.get('/api/support/tickets/:id', requireAuth, (req, res) => {
    const u = req.authUser!;
    const ticketId = Number(req.params.id);
    const base = db.prepare(`SELECT id, user_id FROM support_tickets WHERE id = ?`).get(ticketId) as { id: number; user_id: number } | undefined;
    if (!base) {
      res.status(404).json({ error: 'تیکت مورد نظر یافت نشد.' });
      return;
    }
    if (u.role !== 'super_admin' && base.user_id !== u.id) {
      res.status(403).json({ error: 'شما مجاز به مشاهده این تیکت نیستید.' });
      return;
    }

    if (u.role === 'super_admin') {
      db.prepare(`UPDATE support_tickets SET unread_by_admin = 0 WHERE id = ?`).run(ticketId);
    } else {
      db.prepare(`UPDATE support_tickets SET unread_by_user = 0 WHERE id = ?`).run(ticketId);
    }

    const detail = loadSupportTicketDetail(ticketId);
    res.json(detail);
  });

  router.post('/api/support/tickets/:id/messages', requireAuth, handleSupportUploadMiddleware, (req, res) => {
    const u = req.authUser!;
    const ticketId = Number(req.params.id);
    const ticket = db
      .prepare(
        `SELECT st.*, u.mobile as owner_mobile
         FROM support_tickets st
         LEFT JOIN users u ON u.id = st.user_id
         WHERE st.id = ?`
      )
      .get(ticketId) as Record<string, any> | undefined;

    if (!ticket) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(404).json({ error: 'تیکت مورد نظر یافت نشد.' });
      return;
    }

    const isAdmin = u.role === 'super_admin';
    if (!isAdmin && ticket.user_id !== u.id) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(403).json({ error: 'شما مجاز به ارسال پاسخ در این تیکت نیستید.' });
      return;
    }

    if (!isAdmin && ticket.status === 'closed') {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'این تیکت بسته شده است و امکان ارسال پاسخ جدید وجود ندارد.' });
      return;
    }

    const body = String(req.body?.body || req.body?.message || '').trim();
    if (!body && !req.file) {
      res.status(400).json({ error: 'لطفاً متن پاسخ یا فایل پیوست را وارد کنید.' });
      return;
    }

    const requestedStatus = isAdmin && req.body?.status && SUPPORT_ALLOWED_STATUSES.has(String(req.body.status))
      ? String(req.body.status)
      : null;

    const senderRole = isAdmin ? 'super_admin' : u.role === 'sales_rep' ? 'sales_rep' : 'customer';
    const senderName = isAdmin
      ? u.full_name || 'پشتیبانی تیکاما'
      : u.role === 'sales_rep'
        ? u.username || u.full_name
        : u.full_name || u.mobile || 'کاربر';

    const nextStatus = isAdmin
      ? requestedStatus || 'answered'
      : ticket.status === 'new'
        ? 'new'
        : 'in_progress';

    db.transaction(() => {
      const msgInfo = db
        .prepare(
          `INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(ticketId, u.id, senderRole, senderName, body || '(فایل پیوست ارسال شد)');
      const messageId = Number(msgInfo.lastInsertRowid);

      if (req.file) {
        db.prepare(
          `INSERT INTO support_attachments (ticket_id, message_id, original_name, stored_filename, mime_type, size_bytes, uploaded_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          ticketId,
          messageId,
          path.basename(req.file.originalname || req.file.filename),
          req.file.filename,
          req.file.mimetype,
          req.file.size,
          u.id
        );
      }

      if (isAdmin) {
        db.prepare(
          `UPDATE support_tickets
           SET status = ?,
               admin_reply = ?,
               unread_by_user = 1,
               unread_by_admin = 0,
               closed_at = CASE WHEN ? = 'closed' THEN datetime('now') ELSE NULL END,
               last_message_at = datetime('now'),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(nextStatus, body || ticket.admin_reply || '', nextStatus, ticketId);
      } else {
        db.prepare(
          `UPDATE support_tickets
           SET status = ?,
               unread_by_admin = 1,
               unread_by_user = 0,
               last_message_at = datetime('now'),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(nextStatus, ticketId);
      }

      if (ticket.status !== nextStatus) {
        db.prepare(
          `INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(ticketId, ticket.status, nextStatus, u.id, senderName, isAdmin ? 'پاسخ مدیر پشتیبانی' : 'پاسخ کاربر');
      }
    })();

    if (isAdmin) {
      maybeLogSupportReplySms(ticket.owner_mobile, ticket.ticket_code || `#${ticketId}`, ticket.subject);
    }

    writeAuditLog(u.id, senderName, 'support_message_sent', 'support_ticket', ticketId, { senderRole, nextStatus }, req.ip);
    const detail = loadSupportTicketDetail(ticketId);
    res.json({ ok: true, ...detail });
  });

  // Private RBAC-protected attachment download (strictly confined inside PRIVATE_SUPPORT_UPLOADS_DIR)
  router.get('/api/support/attachments/:id', requireAuth, (req, res) => {
    const u = req.authUser!;
    const attId = Number(req.params.id);
    const att = db
      .prepare(
        `SELECT sa.*, st.user_id as ticket_owner_id
         FROM support_attachments sa
         JOIN support_tickets st ON st.id = sa.ticket_id
         WHERE sa.id = ?`
      )
      .get(attId) as Record<string, any> | undefined;

    if (!att) {
      res.status(404).json({ error: 'فایل پیوست یافت نشد.' });
      return;
    }
    if (u.role !== 'super_admin' && att.ticket_owner_id !== u.id) {
      res.status(403).json({ error: 'شما مجاز به دریافت این فایل پیوست نیستید.' });
      return;
    }

    const baseDir = path.resolve(PRIVATE_SUPPORT_UPLOADS_DIR);
    const resolvedPath = path.resolve(baseDir, path.basename(String(att.stored_filename || '')));
    if (!resolvedPath.startsWith(baseDir + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'فایل پیوست روی سرور یافت نشد.' });
      return;
    }

    const safeDisplayName = String(att.original_name || att.original_filename || 'attachment').replace(/[\r\n"\\]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', att.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeDisplayName)}`);
    res.sendFile(resolvedPath);
  });

  // Super Admin Support Management: list, filter, search, status update, assign, close/reopen
  router.get('/api/admin/support/tickets', requireSuperAdmin, (req, res) => {
    const status = String(req.query.status || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const senderRole = String(req.query.sender_role || 'all').trim();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const search = String(req.query.search || '').trim();

    let sql = `
      SELECT st.*,
             u.full_name as user_full_name, u.username as user_username, u.mobile as user_mobile,
             au.full_name as assigned_admin_name,
             sr.rep_code as rep_code,
             (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) as messages_count,
             (SELECT COUNT(*) FROM support_attachments sa WHERE sa.ticket_id = st.id) as attachments_count
      FROM support_tickets st
      LEFT JOIN users u ON u.id = st.user_id
      LEFT JOIN users au ON au.id = st.assigned_admin_id
      LEFT JOIN sales_representatives sr ON sr.id = st.rep_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (status && status !== 'all' && SUPPORT_ALLOWED_STATUSES.has(status)) {
      sql += ` AND st.status = ?`;
      params.push(status);
    }
    if (category && category !== 'all') {
      sql += ` AND st.category = ?`;
      params.push(category);
    }
    if (senderRole && senderRole !== 'all') {
      sql += ` AND st.sender_role = ?`;
      params.push(senderRole);
    }
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      sql += ` AND date(st.created_at) >= date(?)`;
      params.push(dateFrom);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      sql += ` AND date(st.created_at) <= date(?)`;
      params.push(dateTo);
    }
    if (search) {
      const q = `%${search}%`;
      sql += ` AND (st.ticket_code LIKE ? OR st.subject LIKE ? OR st.message LIKE ? OR COALESCE(u.full_name, '') LIKE ? OR COALESCE(u.username, '') LIKE ? OR COALESCE(u.mobile, '') LIKE ?)`;
      params.push(q, q, q, q, q, q);
    }
    sql += ` ORDER BY st.unread_by_admin DESC, COALESCE(st.last_message_at, st.created_at) DESC, st.id DESC LIMIT 300`;

    const tickets = db.prepare(sql).all(...params);
    const countsRaw = db
      .prepare(`SELECT status, COUNT(*) as c FROM support_tickets GROUP BY status`)
      .all() as { status: string; c: number }[];
    const counts: Record<string, number> = { all: 0, new: 0, in_progress: 0, waiting_user: 0, answered: 0, closed: 0 };
    for (const r of countsRaw) {
      counts[r.status] = Number(r.c || 0);
      counts.all += Number(r.c || 0);
    }
    const unreadRow = db
      .prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'`)
      .get() as { c: number };
    const admins = db
      .prepare(`SELECT id, full_name, username FROM users WHERE role = 'super_admin' AND is_active = 1 ORDER BY id ASC`)
      .all();

    res.json({
      tickets,
      counts,
      unreadCount: Number(unreadRow?.c || 0),
      admins,
    });
  });

  router.put('/api/admin/support/tickets/:id', requireSuperAdmin, (req, res) => {
    const ticketId = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(ticketId) as Record<string, any> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'تیکت مورد نظر یافت نشد.' });
      return;
    }

    const b = req.body || {};
    const nextStatus = b.status !== undefined ? String(b.status).trim() : existing.status;
    if (!SUPPORT_ALLOWED_STATUSES.has(nextStatus)) {
      res.status(400).json({ error: 'وضعیت انتخاب‌شده برای تیکت معتبر نیست.' });
      return;
    }

    const nextAssigned = b.assigned_admin_id !== undefined
      ? (b.assigned_admin_id ? Number(b.assigned_admin_id) : null)
      : existing.assigned_admin_id;
    const note = String(b.note || '').trim();

    db.transaction(() => {
      db.prepare(
        `UPDATE support_tickets
         SET status = ?,
             assigned_admin_id = ?,
             closed_at = CASE WHEN ? = 'closed' THEN COALESCE(closed_at, datetime('now')) ELSE NULL END,
             unread_by_admin = 0,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextStatus, nextAssigned, nextStatus, ticketId);

      if (existing.status !== nextStatus) {
        db.prepare(
          `INSERT INTO support_status_history (ticket_id, from_status, to_status, changed_by_user_id, changed_by_name, note)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          ticketId,
          existing.status,
          nextStatus,
          req.authUser!.id,
          req.authUser!.full_name || 'مدیر کل',
          note || (nextStatus === 'closed' ? 'بستن تیکت توسط مدیر' : existing.status === 'closed' ? 'بازگشایی تیکت توسط مدیر' : 'تغییر وضعیت تیکت')
        );
      }
    })();

    writeAuditLog(
      req.authUser!.id,
      req.authUser!.full_name,
      'support_ticket_updated',
      'support_ticket',
      ticketId,
      { from: existing.status, to: nextStatus, assigned_admin_id: nextAssigned },
      req.ip
    );

    const detail = loadSupportTicketDetail(ticketId);
    res.json({ ok: true, ...detail });
  });

  return router;
}
