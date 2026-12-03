import crypto from 'crypto';
import express from 'express';
import type { Request } from 'express';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import { type AuthUser, requireAuth, requireSuperAdmin } from './auth.ts';
import {
  buildSeatsFromHallMapLayout,
  db,
  generateSeatsForSession,
  getSystemSettingsMap,
  type HallMapSectionSpec,
  instantiateSessionSeatsFromSnapshot,
  toJalaliDate,
  writeAuditLog,
} from './db.ts';

// Helper: parse session date + HH:mm in Asia/Tehran (+03:30) to epoch ms
export function parseTehranDateTimeMs(dateYmd: string, timeHHmm: string): number | null {
  if (!dateYmd || !timeHHmm) return null;
  // Convert Persian digits if any
  const normalizeDigits = (s: string) =>
    s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).trim();
  const dStr = normalizeDigits(dateYmd);
  const tStr = normalizeDigits(timeHHmm);
  const cleanTime = tStr.length === 5 ? `${tStr}:00` : tStr;
  const parsed = new Date(`${dStr}T${cleanTime}+03:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

// Release expired temporary seat holds AND expired rep seat locks atomically
export function syncExpiredHoldsAndLocks() {
  db.prepare(`
    UPDATE hall_seats
    SET status = 'available', held_by_session = NULL, held_until = NULL
    WHERE status = 'held' AND held_until IS NOT NULL AND held_until < datetime('now')
  `).run();

  const expiredLocks = db
    .prepare(`SELECT id, session_id, seat_id, seat_code FROM seat_locks WHERE status = 'active' AND expires_at < datetime('now')`)
    .all() as { id: number; session_id: number; seat_id: number; seat_code: string }[];

  if (expiredLocks.length > 0) {
    const expireTx = db.transaction(() => {
      const updLock = db.prepare(`UPDATE seat_locks SET status = 'expired' WHERE id = ?`);
      const updSeat = db.prepare(`
        UPDATE hall_seats
        SET status = 'available', lock_id = NULL, issued_by_rep_id = NULL
        WHERE id = ? AND status = 'locked' AND lock_id = ?
      `);
      const logHist = db.prepare(`
        INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, note)
        VALUES (?, ?, ?, 'locked', 'available', 'انقضای خودکار قفل صندلی')
      `);
      for (const lk of expiredLocks) {
        updLock.run(lk.id);
        updSeat.run(lk.seat_id, lk.id);
        logHist.run(lk.session_id, lk.seat_id, lk.seat_code);
      }
    });
    expireTx();
  }
}

export interface SessionAvailabilityInfo {
  effective_status: 'on_sale' | 'scheduled' | 'sold_out' | 'sales_closed_cutoff' | 'sales_closed' | 'paused' | 'cancelled';
  can_buy: boolean;
  reason: string;
  remaining_capacity: number;
  seconds_until_sale: number;
  cutoff_at_iso: string | null;
  server_now_iso: string;
}

// Single authoritative server-side evaluator for capacity, 20-min cutoff, and scheduled sales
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
    status: string;
  },
  caller?: AuthUser | null
): SessionAvailabilityInfo {
  syncExpiredHoldsAndLocks();
  const settings = getSystemSettingsMap();
  const cutoffMinutes = Math.max(0, Number(settings.cutoff_minutes ?? 20));
  const nowMs = Date.now();
  const serverNowIso = new Date(nowMs).toISOString();

  // Calculate true remaining capacity from DB
  let remaining = 0;
  if ((session.sale_type || 'seated') === 'seated') {
    const row = db
      .prepare(`SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ? AND status = 'available'`)
      .get(session.id) as { c: number };
    const totalSeats = (db.prepare(`SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ?`).get(session.id) as { c: number }).c;
    remaining = totalSeats > 0 ? row.c : Math.max(0, session.capacity - session.sold_count - (session.guest_count || 0));
  } else {
    remaining = Math.max(0, session.capacity - session.sold_count - (session.guest_count || 0));
  }

  const startMs = parseTehranDateTimeMs(session.session_date, session.start_time);
  const cutoffMs = startMs ? startMs - cutoffMinutes * 60 * 1000 : null;
  const cutoffAtIso = cutoffMs ? new Date(cutoffMs).toISOString() : null;

  if (session.status === 'cancelled') {
    return { effective_status: 'cancelled', can_buy: false, reason: 'این سانس لغو شده است.', remaining_capacity: 0, seconds_until_sale: 0, cutoff_at_iso: cutoffAtIso, server_now_iso: serverNowIso };
  }
  if (session.status === 'paused') {
    return { effective_status: 'paused', can_buy: false, reason: 'فروش این سانس موقتاً متوقف شده است.', remaining_capacity: remaining, seconds_until_sale: 0, cutoff_at_iso: cutoffAtIso, server_now_iso: serverNowIso };
  }

  // Scheduled future sale start
  if (session.sale_starts_at) {
    const saleStartMs = new Date(session.sale_starts_at).getTime();
    if (!Number.isNaN(saleStartMs) && nowMs < saleStartMs) {
      return {
        effective_status: 'scheduled',
        can_buy: false,
        reason: 'فروش این سانس هنوز آغاز نشده است.',
        remaining_capacity: remaining,
        seconds_until_sale: Math.max(1, Math.ceil((saleStartMs - nowMs) / 1000)),
        cutoff_at_iso: cutoffAtIso,
        server_now_iso: serverNowIso,
      };
    }
  }

  // Explicit sale_ends_at check
  if (session.sale_ends_at) {
    const saleEndMs = new Date(session.sale_ends_at).getTime();
    if (!Number.isNaN(saleEndMs) && nowMs >= saleEndMs) {
      return {
        effective_status: 'sales_closed',
        can_buy: false,
        reason: 'مهلت خرید این سانس به پایان رسیده است.',
        remaining_capacity: remaining,
        seconds_until_sale: 0,
        cutoff_at_iso: cutoffAtIso,
        server_now_iso: serverNowIso,
      };
    }
  }

  // 20-minute automatic cutoff before session start
  if (cutoffMs && nowMs >= cutoffMs) {
    const exempt =
      caller?.role === 'super_admin' ||
      (caller?.role === 'sales_rep' && Boolean(session.allow_late_rep_sale));
    if (!exempt) {
      return {
        effective_status: 'sales_closed_cutoff',
        can_buy: false,
        reason: 'مهلت خرید این سانس به پایان رسیده است.',
        remaining_capacity: remaining,
        seconds_until_sale: 0,
        cutoff_at_iso: cutoffAtIso,
        server_now_iso: serverNowIso,
      };
    }
  }

  // Capacity check (auto sold_out)
  if (remaining <= 0) {
    if (session.status === 'on_sale') {
      db.prepare(`UPDATE event_sessions SET status = 'sold_out' WHERE id = ?`).run(session.id);
    }
    return {
      effective_status: 'sold_out',
      can_buy: false,
      reason: 'ظرفیت تکمیل',
      remaining_capacity: 0,
      seconds_until_sale: 0,
      cutoff_at_iso: cutoffAtIso,
      server_now_iso: serverNowIso,
    };
  }

  // Reopen automatically if seats became available again
  if (session.status === 'sold_out' && remaining > 0) {
    db.prepare(`UPDATE event_sessions SET status = 'on_sale' WHERE id = ?`).run(session.id);
  }

  return {
    effective_status: 'on_sale',
    can_buy: true,
    reason: '',
    remaining_capacity: remaining,
    seconds_until_sale: 0,
    cutoff_at_iso: cutoffAtIso,
    server_now_iso: serverNowIso,
  };
}

// Enforce strict cross-rep privacy on guest seats & locked seats
export function sanitizeSeatsForCaller(sessionId: number, caller?: AuthUser | null) {
  syncExpiredHoldsAndLocks();
  const rows = db
    .prepare(
      `SELECT hs.*,
              t.buyer_name as guest_buyer_name,
              t.ticket_code as guest_ticket_code,
              sl.expires_at as lock_expires_at,
              sl.note as lock_note,
              sr.rep_code as owner_rep_code,
              u.full_name as owner_rep_name
       FROM hall_seats hs
       LEFT JOIN tickets t ON t.id = hs.guest_ticket_id
       LEFT JOIN seat_locks sl ON sl.id = hs.lock_id AND sl.status = 'active'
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

    if (s.status === 'guest') {
      if (isSuperAdmin || isOwnerRep) {
        return {
          ...s,
          display_status: 'guest',
          is_mine: isOwnerRep,
        };
      }
      // Mask another rep's guest seat details completely while keeping seat unselectable
      return {
        id: s.id,
        session_id: s.session_id,
        section_name: s.section_name,
        row_label: s.row_label,
        seat_number: s.seat_number,
        seat_code: s.seat_code,
        price_toman: s.price_toman,
        pos_x: s.pos_x,
        pos_y: s.pos_y,
        section_color: s.section_color,
        status: 'sold',
        display_status: 'sold',
        is_mine: false,
      };
    }

    if (s.status === 'locked') {
      if (isSuperAdmin || isOwnerRep) {
        return {
          ...s,
          display_status: 'locked',
          is_mine: isOwnerRep,
          can_unlock: true,
        };
      }
      // Mask another rep's lock details completely while blocking purchase/unlock
      return {
        id: s.id,
        session_id: s.session_id,
        section_name: s.section_name,
        row_label: s.row_label,
        seat_number: s.seat_number,
        seat_code: s.seat_code,
        price_toman: s.price_toman,
        pos_x: s.pos_x,
        pos_y: s.pos_y,
        section_color: s.section_color,
        status: 'sold',
        display_status: 'sold',
        is_mine: false,
        can_unlock: false,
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

export function createExtensionsRouter(upload: multer.Multer) {
  const router = express.Router();

  // =========================================================================
  // A. PUBLIC SETTINGS & TOP-10 ONLINE BESTSELLERS
  // =========================================================================

  router.get('/api/settings/public', (_req, res) => {
    const cfg = getSystemSettingsMap();
    res.json({
      serverNowIso: new Date().toISOString(),
      seatColors: {
        available: cfg.seat_color_available || '#10B981',
        sold: cfg.seat_color_sold || '#EF4444',
        guest: cfg.seat_color_guest || '#8B5CF6',
        locked: cfg.seat_color_locked || '#F97316',
        held: cfg.seat_color_held || '#EAB308',
      },
      cutoffMinutes: Number(cfg.cutoff_minutes ?? 20),
      maxRepLockMinutes: Number(cfg.max_rep_lock_minutes ?? 120),
      bestsellersConfig: {
        enabled: cfg.bestsellers_enabled !== '0',
        title: cfg.bestsellers_title || 'بیشترین استقبال (پرفروش‌ترین‌های اینترنتی)',
        limit: Math.min(10, Math.max(1, Number(cfg.bestsellers_limit || 10))),
        mode: cfg.bestsellers_mode === 'sessions' ? 'sessions' : 'events',
        showImage: cfg.bestsellers_show_image !== '0',
        showCount: cfg.bestsellers_show_count !== '0',
      },
    });
  });

  // Strict Online-Only Verified Bestsellers Ranking (excludes guest, box_office, rep offline, unpaid, refunded, locks)
  router.get('/api/bestsellers', (_req, res) => {
    const cfg = getSystemSettingsMap();
    const enabled = cfg.bestsellers_enabled !== '0';
    const limit = Math.min(10, Math.max(1, Number(cfg.bestsellers_limit || 10)));
    const mode = cfg.bestsellers_mode === 'sessions' ? 'sessions' : 'events';

    if (!enabled) {
      res.json({ enabled: false, mode, items: [] });
      return;
    }

    if (mode === 'sessions') {
      const items = db
        .prepare(
          `SELECT s.id as session_id, s.title as session_title, s.jalali_date, s.start_time,
                  e.id as event_id, e.title as event_title, e.slug as event_slug, e.cover_image, e.city, e.venue_name,
                  SUM(o.ticket_count) as online_tickets_sold
           FROM orders o
           JOIN event_sessions s ON s.id = o.session_id
           JOIN events e ON e.id = o.event_id
           WHERE o.channel = 'online'
             AND o.payment_method = 'online_gateway'
             AND o.status IN ('paid', 'completed')
             AND o.is_guest = 0
             AND e.exclude_from_bestsellers = 0
             AND e.sale_status != 'draft'
           GROUP BY s.id
           HAVING online_tickets_sold > 0
           ORDER BY online_tickets_sold DESC
           LIMIT ?`
        )
        .all(limit);

      res.json({
        enabled: true,
        mode,
        title: cfg.bestsellers_title || 'پرفروش‌ترین سانس‌ها',
        showImage: cfg.bestsellers_show_image !== '0',
        showCount: cfg.bestsellers_show_count !== '0',
        items,
      });
      return;
    }

    const items = db
      .prepare(
        `SELECT e.id as event_id, e.title as event_title, e.slug as event_slug, e.cover_image, e.city, e.venue_name, e.jalali_date_label,
                SUM(o.ticket_count) as online_tickets_sold,
                (SELECT s.jalali_date || ' · ' || s.start_time FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date ASC LIMIT 1) as next_session_label
         FROM orders o
         JOIN events e ON e.id = o.event_id
         WHERE o.channel = 'online'
           AND o.payment_method = 'online_gateway'
           AND o.status IN ('paid', 'completed')
           AND o.is_guest = 0
           AND e.exclude_from_bestsellers = 0
           AND e.sale_status != 'draft'
         GROUP BY e.id
         HAVING online_tickets_sold > 0
         ORDER BY online_tickets_sold DESC
         LIMIT ?`
      )
      .all(limit);

    res.json({
      enabled: true,
      mode,
      title: cfg.bestsellers_title || 'پرفروش‌ترین رویدادها',
      showImage: cfg.bestsellers_show_image !== '0',
      showCount: cfg.bestsellers_show_count !== '0',
      items,
    });
  });

  // =========================================================================
  // B. SUPER ADMIN DASHBOARD V2 (ALL 15 KPIs + DAILY/WEEKLY/MONTHLY/YEARLY CHARTS)
  // =========================================================================

  router.get('/api/admin/dashboard-v2', requireSuperAdmin, (req, res) => {
    syncExpiredHoldsAndLocks();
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
      db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE is_guest = 1 AND status != 'cancelled'`).get() as { c: number }
    ).c;
    const activeEvents = (db.prepare(`SELECT COUNT(*) as c FROM events WHERE sale_status = 'on_sale'`).get() as { c: number }).c;
    const activeSessions = (db.prepare(`SELECT COUNT(*) as c FROM event_sessions WHERE status = 'on_sale'`).get() as { c: number }).c;
    const usersCount = (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c;
    const repsCount = (db.prepare(`SELECT COUNT(*) as c FROM sales_representatives WHERE is_active = 1`).get() as { c: number }).c;
    const remainingCapacity = (
      db
        .prepare(`SELECT COALESCE(SUM(MAX(0, capacity - sold_count - guest_count)), 0) as c FROM event_sessions WHERE status IN ('on_sale','scheduled')`)
        .get() as { c: number }
    ).c;

    let groupExpr = `date(created_at)`;
    if (period === 'weekly') groupExpr = `strftime('%Y-W%W', created_at)`;
    else if (period === 'monthly') groupExpr = `strftime('%Y-%m', created_at)`;
    else if (period === 'yearly') groupExpr = `strftime('%Y', created_at)`;

    const chartRows = db
      .prepare(
        `SELECT ${groupExpr} as bucket,
                COUNT(*) as orders,
                COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN total_toman ELSE 0 END), 0) as revenue,
                COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND is_guest = 0 THEN ticket_count ELSE 0 END), 0) as tickets
         FROM orders
         GROUP BY ${groupExpr}
         ORDER BY bucket ASC LIMIT 30`
      )
      .all() as { bucket: string; orders: number; revenue: number; tickets: number }[];

    const chart = chartRows.map((r) => ({
      ...r,
      label: period === 'daily' ? toJalaliDate(r.bucket) : r.bucket,
    }));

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
        remaining_capacity: remainingCapacity,
      },
      chart,
      salesByChannel,
    });
  });

  // =========================================================================
  // C. INDEPENDENT HALL MAPS MODULE (VISUAL SEAT MAP DESIGNER)
  // =========================================================================

  router.get('/api/admin/hall-maps', requireSuperAdmin, (_req, res) => {
    const maps = db.prepare(`SELECT * FROM hall_maps ORDER BY updated_at DESC, id DESC`).all();
    res.json({ maps });
  });

  router.post('/api/admin/hall-maps', requireSuperAdmin, (req, res) => {
    const b = req.body || {};
    if (!b.name) {
      res.status(400).json({ error: 'نام نقشه سالن الزامی است.' });
      return;
    }
    const sections: HallMapSectionSpec[] = Array.isArray(b.sections) ? b.sections : [];
    const disabledSeats: string[] = Array.isArray(b.disabled_seats) ? b.disabled_seats : [];
    const generated = buildSeatsFromHallMapLayout(sections, disabledSeats);
    const activeTotal = generated.filter((s) => !s.disabled).length;

    const info = db
      .prepare(
        `INSERT INTO hall_maps (name, venue_name, city, canvas_width, canvas_height, stage_label, sections_json, disabled_seats_json, custom_seats_json, total_seats, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        String(b.name).trim(),
        String(b.venue_name || b.name).trim(),
        String(b.city || 'تهران').trim(),
        Number(b.canvas_width || 800),
        Number(b.canvas_height || 520),
        String(b.stage_label || 'صحنه اجرا / STAGE'),
        JSON.stringify(sections),
        JSON.stringify(disabledSeats),
        JSON.stringify(Array.isArray(b.custom_seats) ? b.custom_seats : []),
        activeTotal
      );

    const id = Number(info.lastInsertRowid);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hall_map_created', 'hall_map', id, { name: b.name, total_seats: activeTotal }, req.ip);
    res.json({ ok: true, id, map: db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) });
  });

  router.put('/api/admin/hall-maps/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
    const sections: HallMapSectionSpec[] = Array.isArray(b.sections) ? b.sections : [];
    const disabledSeats: string[] = Array.isArray(b.disabled_seats) ? b.disabled_seats : [];
    const generated = buildSeatsFromHallMapLayout(sections, disabledSeats);
    const activeTotal = generated.filter((s) => !s.disabled).length;

    // Updating master hall_map increments version and NEVER mutates already-instantiated event_sessions snapshots!
    db.prepare(
      `UPDATE hall_maps SET
        name = COALESCE(?, name),
        venue_name = COALESCE(?, venue_name),
        city = COALESCE(?, city),
        canvas_width = COALESCE(?, canvas_width),
        canvas_height = COALESCE(?, canvas_height),
        stage_label = COALESCE(?, stage_label),
        sections_json = ?,
        disabled_seats_json = ?,
        custom_seats_json = ?,
        total_seats = ?,
        version = version + 1,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      b.name || null,
      b.venue_name || null,
      b.city || null,
      b.canvas_width ? Number(b.canvas_width) : null,
      b.canvas_height ? Number(b.canvas_height) : null,
      b.stage_label || null,
      JSON.stringify(sections),
      JSON.stringify(disabledSeats),
      JSON.stringify(Array.isArray(b.custom_seats) ? b.custom_seats : []),
      activeTotal,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'hall_map_updated', 'hall_map', id, { total_seats: activeTotal }, req.ip);
    res.json({ ok: true, map: db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) });
  });

  router.post('/api/admin/hall-maps/:id/clone', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const src = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!src) {
      res.status(404).json({ error: 'نقشه سالن یافت نشد.' });
      return;
    }
    const newName = String(req.body?.name || `${src.name} (نسخه ${Number(src.version) + 1})`);
    const info = db
      .prepare(
        `INSERT INTO hall_maps (name, venue_name, city, canvas_width, canvas_height, stage_label, sections_json, disabled_seats_json, custom_seats_json, total_seats, version, parent_map_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        newName,
        src.venue_name,
        src.city,
        src.canvas_width,
        src.canvas_height,
        src.stage_label,
        src.sections_json,
        src.disabled_seats_json,
        src.custom_seats_json,
        src.total_seats,
        Number(src.version) + 1,
        src.id
      );
    res.json({ ok: true, id: Number(info.lastInsertRowid), map: db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(Number(info.lastInsertRowid)) });
  });

  router.delete('/api/admin/hall-maps/:id', requireSuperAdmin, (req, res) => {
    db.prepare('DELETE FROM hall_maps WHERE id = ?').run(Number(req.params.id));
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

  router.post('/api/admin/event-drafts/save', requireSuperAdmin, (req, res) => {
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
  });

  router.post('/api/admin/events/wizard-commit', requireSuperAdmin, (req, res) => {
    const { draftId, event: ev, sessions, publishMode } = req.body || {};
    if (!ev?.title || !ev?.category_id || !ev?.venue_name || !ev?.city) {
      res.status(400).json({ error: 'اطلاعات پایه مرحله اول (عنوان، دسته‌بندی، سالن و شهر) کامل نیست.' });
      return;
    }
    const sessList: any[] = Array.isArray(sessions) ? sessions : [];
    if (sessList.length === 0) {
      res.status(400).json({ error: 'حداقل یک سانس باید در مرحله دوم تعریف شود.' });
      return;
    }

    try {
      const commitTx = db.transaction(() => {
        const cleanSlug = (ev.slug || `event-${Date.now()}`)
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '-')
          .replace(/-+/g, '-');
        const hasAnySeated = sessList.some((s) => s.sale_type === 'seated');
        const totalCap = sessList.reduce((acc, s) => acc + Number(s.capacity || 60), 0);
        const minPrice = Math.min(...sessList.map((s) => Number(s.price_toman || 0)));
        const firstDate = sessList[0]?.session_date || new Date().toISOString().slice(0, 10);
        const lastDate = sessList[sessList.length - 1]?.session_date || firstDate;
        const jalaliLabel =
          sessList.length > 1
            ? `${sessList[0]?.jalali_date} تا ${sessList[sessList.length - 1]?.jalali_date}`
            : sessList[0]?.jalali_date || toJalaliDate(new Date());

        const finalStatus = publishMode === 'publish' ? 'on_sale' : 'draft';
        const cover = ev.cover_image || '/src/assets/images/hero_concert_stage_1796331385306.jpg';

        const evInfo = db
          .prepare(
            `INSERT INTO events (
              title, slug, category_id, organizer, director, artists, cover_image, poster_image, gallery_json, promo_video_url,
              summary, description, venue_name, city, address, start_date, end_date, jalali_date_label,
              duration_minutes, age_limit, rules, contact_info, total_capacity, base_price_toman,
              has_seat_map, sale_status, is_featured, seo_title, seo_description
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          )
          .run(
            String(ev.title).trim(),
            cleanSlug,
            Number(ev.category_id),
            String(ev.organizer || 'تیکاما').trim(),
            String(ev.director || '').trim(),
            String(ev.artists || '').trim(),
            cover,
            String(ev.poster_image || ''),
            JSON.stringify(Array.isArray(ev.gallery) ? ev.gallery : []),
            String(ev.promo_video_url || ''),
            String(ev.summary || ''),
            String(ev.description || ev.summary || ''),
            String(ev.venue_name).trim(),
            String(ev.city).trim(),
            String(ev.address || ev.venue_name).trim(),
            firstDate,
            lastDate,
            jalaliLabel,
            Number(ev.duration_minutes || 120),
            String(ev.age_limit || 'همه سنین'),
            String(ev.rules || '۳۰ دقیقه قبل از شروع در سالن حضور داشته باشید.'),
            String(ev.contact_info || '021-88901234'),
            totalCap,
            minPrice || 350000,
            hasAnySeated ? 1 : 0,
            finalStatus,
            `${ev.title} | خرید بلیت از تیکاما`,
            ev.summary || ''
          );
        const eventId = Number(evInfo.lastInsertRowid);

        const insSession = db.prepare(`
          INSERT INTO event_sessions (
            event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman,
            sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent,
            sale_starts_at, sale_ends_at, badge_text, badge_color, badge_active, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const s of sessList) {
          const isSeated = s.sale_type === 'seated';
          let snapshotJson = '';
          let hallMapId: number | null = null;
          let seatsSpec = null;

          if (isSeated && s.hall_map_id) {
            const hm = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(Number(s.hall_map_id)) as Record<string, any> | undefined;
            if (hm) {
              hallMapId = hm.id;
              const sections: HallMapSectionSpec[] = JSON.parse(hm.sections_json || '[]');
              const disabled: string[] = Array.from(
                new Set([...(JSON.parse(hm.disabled_seats_json || '[]') as string[]), ...(Array.isArray(s.disabled_seats) ? s.disabled_seats : [])])
              );
              seatsSpec = buildSeatsFromHallMapLayout(sections, disabled);
              snapshotJson = JSON.stringify({
                hall_map_id: hm.id,
                hall_map_name: hm.name,
                hall_map_version: hm.version,
                stage_label: hm.stage_label,
                canvas_width: hm.canvas_width,
                canvas_height: hm.canvas_height,
                price_overrides: s.price_overrides || {},
                seats: seatsSpec,
              });
            }
          }

          const sInfo = insSession.run(
            eventId,
            String(s.title || `سانس ${s.jalali_date} ساعت ${s.start_time}`),
            String(s.session_date),
            String(s.jalali_date),
            String(s.start_time),
            String(s.end_time || ''),
            Number(s.capacity || 60),
            Number(s.price_toman || 350000),
            isSeated ? 'seated' : 'capacity',
            hallMapId,
            snapshotJson,
            Number(s.site_commission_percent ?? 5),
            s.sale_starts_at || null,
            s.sale_ends_at || null,
            String(s.badge_text || ''),
            String(s.badge_color || 'violet'),
            s.badge_text && s.badge_active !== false ? 1 : 0,
            s.status || 'on_sale'
          );
          const sessionId = Number(sInfo.lastInsertRowid);

          if (isSeated) {
            if (seatsSpec) {
              instantiateSessionSeatsFromSnapshot(sessionId, seatsSpec, s.price_overrides || {}, s.disabled_seats || []);
            } else {
              generateSeatsForSession(sessionId, Number(s.price_toman || 350000), 6, 10);
            }
          }
        }

        if (draftId) {
          db.prepare('DELETE FROM event_drafts WHERE id = ?').run(Number(draftId));
        }

        writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_wizard_committed', 'event', eventId, { publishMode, sessionCount: sessList.length }, req.ip);
        return eventId;
      });

      const eventId = commitTx.immediate();
      res.json({ ok: true, eventId });
    } catch (err: any) {
      res.status(409).json({ error: err.message?.includes('UNIQUE') ? 'Slug رویداد تکراری است؛ لطفاً Slug یکتایی انتخاب کنید.' : err.message });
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
    syncExpiredHoldsAndLocks();
    const { event_id, search } = req.query;
    let sql = `
      SELECT s.*, e.title as event_title, e.city, hm.name as hall_map_name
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
      sql += ' AND (s.title LIKE ? OR e.title LIKE ?)';
      const q = `%${String(search).trim()}%`;
      params.push(q, q);
    }
    sql += ' ORDER BY s.session_date DESC, s.start_time ASC LIMIT 200';
    const rows = db.prepare(sql).all(...params) as any[];
    const enriched = rows.map((s) => ({ ...s, availability: evaluateSessionAvailability(s, req.authUser) }));
    res.json({ sessions: enriched });
  });

  router.put('/api/admin/sessions/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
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
        status = COALESCE(?, status)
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
      b.sale_starts_at === undefined ? null : b.sale_starts_at || null,
      b.sale_ends_at === undefined ? null : b.sale_ends_at || null,
      b.badge_text ?? null,
      b.badge_color ?? null,
      b.badge_active !== undefined ? (b.badge_active ? 1 : 0) : null,
      b.allow_late_rep_sale !== undefined ? (b.allow_late_rep_sale ? 1 : 0) : null,
      b.status ?? null,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'session_updated', 'session', id, b, req.ip);
    res.json({ ok: true });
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
            sale_starts_at, sale_ends_at, badge_text, badge_color, badge_active, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_sale')`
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
          src.badge_active
        );
      const newSessionId = Number(info.lastInsertRowid);
      if (src.sale_type === 'seated') {
        const srcSeats = db.prepare('SELECT * FROM hall_seats WHERE session_id = ?').all(id) as any[];
        const insSeat = db.prepare(`
          INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const st of srcSeats) {
          insSeat.run(newSessionId, st.section_name, st.row_label, st.seat_number, st.seat_code, st.price_toman, st.status === 'blocked' ? 'blocked' : 'available', st.pos_x, st.pos_y, st.section_color, st.is_guest_zone);
        }
      }
      return newSessionId;
    });
    const newId = copyTx();
    res.json({ ok: true, id: newId });
  });

  // =========================================================================
  // F. TICKETS MANAGEMENT (ALL, GUEST, USED, UNUSED, CANCELLED)
  // =========================================================================

  router.get('/api/admin/tickets', requireSuperAdmin, (req, res) => {
    const { filter, search } = req.query;
    let sql = `
      SELECT t.*, e.title as event_title, s.title as session_title, s.jalali_date, s.start_time,
             o.order_number, sr.rep_code
      FROM tickets t
      JOIN events e ON e.id = t.event_id
      JOIN event_sessions s ON s.id = t.session_id
      LEFT JOIN orders o ON o.id = t.order_id
      LEFT JOIN sales_representatives sr ON sr.id = t.issued_by_rep_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (filter === 'guest') sql += ' AND t.is_guest = 1';
    else if (filter === 'used') sql += ` AND t.status = 'used'`;
    else if (filter === 'unused') sql += ` AND t.status = 'valid'`;
    else if (filter === 'cancelled') sql += ` AND t.status IN ('cancelled', 'refunded')`;

    if (search) {
      sql += ' AND (t.ticket_code LIKE ? OR t.buyer_name LIKE ? OR t.buyer_mobile LIKE ? OR e.title LIKE ?)';
      const q = `%${String(search).trim()}%`;
      params.push(q, q, q, q);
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

  router.get('/api/admin/reviews', requireSuperAdmin, (req, res) => {
    const status = String(req.query.status || 'all');
    let sql = `
      SELECT r.*, u.full_name as author_name, u.mobile as author_mobile, e.title as event_title
      FROM event_reviews r
      JOIN users u ON u.id = r.user_id
      JOIN events e ON e.id = r.event_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (status !== 'all') {
      sql += ' AND r.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY r.created_at DESC LIMIT 200';
    res.json({ reviews: db.prepare(sql).all(...params) });
  });

  router.put('/api/admin/reviews/:id/moderate', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'approved' ? 'approved' : 'rejected';
    const rejectionReason = String(req.body?.rejection_reason || '').trim();
    db.prepare(`
      UPDATE event_reviews
      SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now')
      WHERE id = ?
    `).run(status, rejectionReason, req.authUser!.id, id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, `review_${status}`, 'review', id, { rejectionReason }, req.ip);
    res.json({ ok: true });
  });

  router.delete('/api/admin/reviews/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM event_reviews WHERE id = ?').run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'review_deleted', 'review', id, {}, req.ip);
    res.json({ ok: true });
  });

  // =========================================================================
  // H. REP GUEST TICKET ISSUANCE (ZERO PAYMENT, REAL QR, OCCUPIES CAPACITY)
  // =========================================================================

  router.get('/api/rep/guest-tickets', requireAuth, async (req, res) => {
    if (req.authUser!.role !== 'sales_rep' && req.authUser!.role !== 'super_admin') {
      res.status(403).json({ error: 'دسترسی غیرمجاز.' });
      return;
    }
    const repId = req.authUser!.rep_id;
    const isAdmin = req.authUser!.role === 'super_admin';
    const rows = db
      .prepare(
        `SELECT t.*, e.title as event_title, e.venue_name, s.title as session_title, s.jalali_date, s.start_time
         FROM tickets t
         JOIN events e ON e.id = t.event_id
         JOIN event_sessions s ON s.id = t.session_id
         WHERE t.is_guest = 1 ${isAdmin ? '' : 'AND t.issued_by_rep_id = ?'}
         ORDER BY t.created_at DESC LIMIT 80`
      )
      .all(...(isAdmin ? [] : [repId])) as any[];

    const tickets = await Promise.all(
      rows.map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 200, margin: 1 }),
      }))
    );
    res.json({ tickets });
  });

  router.post('/api/rep/guest-tickets', requireAuth, async (req, res) => {
    const user = req.authUser!;
    const isAdmin = user.role === 'super_admin';
    if (!isAdmin && (user.role !== 'sales_rep' || (!user.permissions.includes('issue_guest_ticket') && !user.permissions.includes('issue_ticket')))) {
      res.status(403).json({ error: 'شما مجوز صدور بلیت مهمان را ندارید.' });
      return;
    }
    // Extract rep_id strictly from authenticated server session (never trust body)
    const repId = user.rep_id || null;
    const { sessionId, seatIds, quantity, guestName, guestMobile } = req.body || {};
    if (!sessionId) {
      res.status(400).json({ error: 'انتخاب سانس الزامی است.' });
      return;
    }

    try {
      const issueTx = db.transaction(() => {
        syncExpiredHoldsAndLocks();
        const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(Number(sessionId)) as any;
        if (!session) throw new Error('سانس یافت نشد.');

        const avail = evaluateSessionAvailability(session, user);
        if (avail.effective_status === 'cancelled' || avail.effective_status === 'paused') {
          throw new Error(avail.reason);
        }

        // Enforce allowed events for sales_rep
        if (!isAdmin && !user.permissions.includes('view_all_events') && !user.allowed_event_ids.includes(session.event_id)) {
          throw new Error('شما به این رویداد دسترسی ندارید.');
        }

        const isSeated = (session.sale_type || 'seated') === 'seated';
        const finalGuestName = String(guestName || 'مهمان ویژه').trim();
        const finalGuestMobile = String(guestMobile || user.mobile || '09000000000').trim();
        const issued: any[] = [];

        const insTicket = db.prepare(`
          INSERT INTO tickets (
            ticket_code, qr_token, order_id, event_id, session_id, seat_label, section_name,
            buyer_name, buyer_mobile, price_toman, is_guest, issued_by_rep_id, status
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, 1, ?, 'valid')
        `);
        const logSeatHist = db.prepare(`
          INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note)
          VALUES (?, ?, ?, ?, 'guest', ?, ?)
        `);

        if (isSeated) {
          const ids: number[] = Array.isArray(seatIds) ? seatIds.map(Number) : [];
          if (ids.length === 0 || ids.length > 20) throw new Error('حداقل ۱ و حداکثر ۲۰ صندلی انتخاب کنید.');
          const ph = ids.map(() => '?').join(',');
          const seats = db.prepare(`SELECT * FROM hall_seats WHERE session_id = ? AND id IN (${ph})`).all(session.id, ...ids) as any[];
          if (seats.length !== ids.length) throw new Error('صندلی‌های انتخاب‌شده معتبر نیستند.');

          for (const st of seats) {
            // Allow issuing guest ticket on available seat OR on a seat locked by THIS SAME rep!
            const isLockedByMe = st.status === 'locked' && repId && st.issued_by_rep_id === repId;
            if (st.status !== 'available' && !isLockedByMe) {
              throw new Error(`صندلی ${st.seat_code} آزاد نیست و امکان صدور بلیت مهمان برای آن وجود ندارد.`);
            }
            if (isLockedByMe && st.lock_id) {
              db.prepare(`UPDATE seat_locks SET status = 'released', released_at = datetime('now'), released_by_user_id = ? WHERE id = ?`).run(user.id, st.lock_id);
            }
            const ticketCode = `GST-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomInt(100, 999)}`;
            const qrToken = `TIKAMA:GUEST:${ticketCode}:${crypto.randomBytes(8).toString('hex')}`;
            const tInfo = insTicket.run(ticketCode, qrToken, session.event_id, session.id, st.seat_code, st.section_name, finalGuestName, finalGuestMobile, repId);
            const ticketId = Number(tInfo.lastInsertRowid);

            db.prepare(`UPDATE hall_seats SET status = 'guest', guest_ticket_id = ?, issued_by_rep_id = ?, lock_id = NULL, held_by_session = NULL, held_until = NULL WHERE id = ?`).run(
              ticketId,
              repId,
              st.id
            );
            logSeatHist.run(session.id, st.id, st.seat_code, st.status, user.id, `صدور بلیت مهمان (${ticketCode})`);
            issued.push(db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId));
          }
        } else {
          const qty = Math.max(1, Math.min(20, Number(quantity || 1)));
          if (avail.remaining_capacity < qty) {
            throw new Error(`ظرفیت باقی‌مانده (${avail.remaining_capacity}) برای صدور ${qty} بلیت مهمان کافی نیست.`);
          }
          for (let i = 1; i <= qty; i++) {
            const ticketCode = `GST-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomInt(100, 999)}`;
            const qrToken = `TIKAMA:GUEST:${ticketCode}:${crypto.randomBytes(8).toString('hex')}`;
            const tInfo = insTicket.run(ticketCode, qrToken, session.event_id, session.id, `مهمان #${(session.guest_count || 0) + i}`, 'بلیت مهمان (ظرفیت آزاد)', finalGuestName, finalGuestMobile, repId);
            issued.push(db.prepare('SELECT * FROM tickets WHERE id = ?').get(Number(tInfo.lastInsertRowid)));
          }
        }

        const newGuestCount = (session.guest_count || 0) + issued.length;
        const totalUsed = session.sold_count + newGuestCount;
        db.prepare(`UPDATE event_sessions SET guest_count = ?, status = CASE WHEN ? >= capacity THEN 'sold_out' ELSE status END WHERE id = ?`).run(
          newGuestCount,
          totalUsed,
          session.id
        );
        db.prepare(`INSERT INTO capacity_change_history (session_id, delta, reason, actor_user_id) VALUES (?, ?, ?, ?)`).run(
          session.id,
          -issued.length,
          `صدور ${issued.length} بلیت مهمان توسط ${user.full_name}`,
          user.id
        );

        writeAuditLog(user.id, user.full_name, 'guest_tickets_issued', 'session', session.id, { count: issued.length, repId, guestName: finalGuestName }, req.ip);
        return issued;
      });

      const tickets = issueTx.immediate();
      const withQr = await Promise.all(
        tickets.map(async (t: any) => ({
          ...t,
          qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 220, margin: 1 }),
        }))
      );
      res.json({ ok: true, tickets: withQr });
    } catch (err: any) {
      res.status(409).json({ error: err.message });
    }
  });

  // =========================================================================
  // I. REP SEAT LOCKING (NO TICKET, NO QR, NO REVENUE, STRICT OWNERSHIP)
  // =========================================================================

  router.get('/api/rep/seat-locks', requireAuth, (req, res) => {
    syncExpiredHoldsAndLocks();
    if (req.authUser!.role !== 'sales_rep' || !req.authUser!.rep_id) {
      res.status(403).json({ error: 'این بخش اختصاصی نمایندگان فروش است.' });
      return;
    }
    const locks = db
      .prepare(
        `SELECT sl.*, e.title as event_title, s.title as session_title, s.jalali_date, s.start_time
         FROM seat_locks sl
         JOIN events e ON e.id = sl.event_id
         JOIN event_sessions s ON s.id = sl.session_id
         WHERE sl.rep_id = ?
         ORDER BY sl.created_at DESC LIMIT 80`
      )
      .all(req.authUser!.rep_id);
    res.json({ locks });
  });

  router.post('/api/rep/seat-locks', requireAuth, (req, res) => {
    const user = req.authUser!;
    if (user.role !== 'sales_rep' || !user.rep_id) {
      res.status(403).json({ error: 'فقط نمایندگان فروش فعال می‌توانند صندلی را قفل نمایند.' });
      return;
    }
    if (!user.permissions.includes('lock_seats') && !user.permissions.includes('sell_ticket')) {
      res.status(403).json({ error: 'شما مجوز قفل کردن صندلی را ندارید.' });
      return;
    }

    const { sessionId, seatIds, durationMinutes, note } = req.body || {};
    const cfg = getSystemSettingsMap();
    const maxMin = Math.max(5, Number(cfg.max_rep_lock_minutes || 120));
    const reqMin = Math.max(5, Math.min(maxMin, Number(durationMinutes || 30)));
    const ids: number[] = Array.isArray(seatIds) ? seatIds.map(Number) : [];

    if (!sessionId || ids.length === 0 || ids.length > 20) {
      res.status(400).json({ error: 'سانس و حداقل ۱ تا ۲۰ صندلی باید انتخاب شوند.' });
      return;
    }

    try {
      const lockTx = db.transaction(() => {
        syncExpiredHoldsAndLocks();
        const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(Number(sessionId)) as any;
        if (!session) throw new Error('سانس یافت نشد.');
        if (!user.permissions.includes('view_all_events') && !user.allowed_event_ids.includes(session.event_id)) {
          throw new Error('شما به این رویداد دسترسی ندارید.');
        }

        const ph = ids.map(() => '?').join(',');
        const seats = db.prepare(`SELECT * FROM hall_seats WHERE session_id = ? AND id IN (${ph})`).all(session.id, ...ids) as any[];
        if (seats.length !== ids.length) throw new Error('صندلی‌های انتخاب‌شده معتبر نیستند.');

        const insLock = db.prepare(`
          INSERT INTO seat_locks (event_id, session_id, seat_id, seat_code, rep_id, created_by_user_id, duration_minutes, expires_at, status, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' minutes'), 'active', ?)
        `);
        const updSeat = db.prepare(`UPDATE hall_seats SET status = 'locked', lock_id = ?, issued_by_rep_id = ? WHERE id = ?`);
        const logHist = db.prepare(`
          INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note)
          VALUES (?, ?, ?, 'available', 'locked', ?, ?)
        `);

        const createdLocks: any[] = [];
        for (const st of seats) {
          if (st.status !== 'available') {
            throw new Error(`صندلی ${st.seat_code} آزاد نیست و قابل قفل کردن نمی‌باشد.`);
          }
          const info = insLock.run(session.event_id, session.id, st.id, st.seat_code, user.rep_id, user.id, reqMin, reqMin, String(note || ''));
          const lockId = Number(info.lastInsertRowid);
          updSeat.run(lockId, user.rep_id, st.id);
          logHist.run(session.id, st.id, st.seat_code, user.id, `قفل صندلی توسط نماینده به مدت ${reqMin} دقیقه`);
          createdLocks.push(db.prepare('SELECT * FROM seat_locks WHERE id = ?').get(lockId));
        }

        writeAuditLog(user.id, user.full_name, 'rep_seats_locked', 'session', session.id, { seatCount: createdLocks.length, durationMinutes: reqMin }, req.ip);
        return createdLocks;
      });

      const locks = lockTx.immediate();
      res.json({ ok: true, locks });
    } catch (err: any) {
      res.status(409).json({ error: err.message });
    }
  });

  // Rep can ONLY release their OWN lock (403 on other rep's lock!)
  router.post('/api/rep/seat-locks/:id/release', requireAuth, (req, res) => {
    const user = req.authUser!;
    const lockId = Number(req.params.id);
    const lock = db.prepare('SELECT * FROM seat_locks WHERE id = ?').get(lockId) as any;
    if (!lock) {
      res.status(404).json({ error: 'قفل مورد نظر یافت نشد.' });
      return;
    }
    if (user.role !== 'super_admin' && lock.rep_id !== user.rep_id) {
      res.status(403).json({ error: 'شما مجاز به آزاد کردن قفل صندلی نماینده دیگر نیستید.' });
      return;
    }
    if (lock.status !== 'active') {
      res.status(400).json({ error: 'این قفل دیگر فعال نیست.' });
      return;
    }

    const releaseTx = db.transaction(() => {
      db.prepare(`UPDATE seat_locks SET status = 'released', released_at = datetime('now'), released_by_user_id = ? WHERE id = ?`).run(user.id, lockId);
      db.prepare(`UPDATE hall_seats SET status = 'available', lock_id = NULL, issued_by_rep_id = NULL WHERE id = ? AND status = 'locked' AND lock_id = ?`).run(lock.seat_id, lockId);
      db.prepare(`UPDATE event_sessions SET status = 'on_sale' WHERE id = ? AND status = 'sold_out'`).run(lock.session_id);
      db.prepare(`INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note) VALUES (?, ?, ?, 'locked', 'available', ?, 'آزادسازی قفل صندلی')`).run(
        lock.session_id,
        lock.seat_id,
        lock.seat_code,
        user.id
      );
      writeAuditLog(user.id, user.full_name, 'seat_lock_released', 'seat_lock', lockId, { seat_code: lock.seat_code }, req.ip);
    });
    releaseTx.immediate();
    res.json({ ok: true });
  });

  // Super Admin Seat Locks Manager (view all active/expired/released & release any)
  router.get('/api/admin/seat-locks', requireSuperAdmin, (req, res) => {
    syncExpiredHoldsAndLocks();
    const status = String(req.query.status || 'all');
    let sql = `
      SELECT sl.*, e.title as event_title, s.title as session_title, s.jalali_date, s.start_time,
             sr.rep_code, u.full_name as rep_name
      FROM seat_locks sl
      JOIN events e ON e.id = sl.event_id
      JOIN event_sessions s ON s.id = sl.session_id
      JOIN sales_representatives sr ON sr.id = sl.rep_id
      JOIN users u ON u.id = sr.user_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (status !== 'all') {
      sql += ' AND sl.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY sl.created_at DESC LIMIT 200';
    res.json({ locks: db.prepare(sql).all(...params) });
  });

  router.post('/api/admin/seat-locks/:id/release', requireSuperAdmin, (req, res) => {
    const lockId = Number(req.params.id);
    const lock = db.prepare('SELECT * FROM seat_locks WHERE id = ?').get(lockId) as any;
    if (!lock) {
      res.status(404).json({ error: 'قفل یافت نشد.' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare(`UPDATE seat_locks SET status = 'released', released_at = datetime('now'), released_by_user_id = ? WHERE id = ?`).run(req.authUser!.id, lockId);
      db.prepare(`UPDATE hall_seats SET status = 'available', lock_id = NULL, issued_by_rep_id = NULL WHERE id = ? AND status = 'locked'`).run(lock.seat_id);
      db.prepare(`UPDATE event_sessions SET status = 'on_sale' WHERE id = ? AND status = 'sold_out'`).run(lock.session_id);
      db.prepare(`INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note) VALUES (?, ?, ?, 'locked', 'available', ?, 'آزادسازی اجباری توسط سوپر ادمین')`).run(
        lock.session_id,
        lock.seat_id,
        lock.seat_code,
        req.authUser!.id
      );
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'admin_seat_lock_released', 'seat_lock', lockId, { seat_code: lock.seat_code }, req.ip);
    });
    tx.immediate();
    res.json({ ok: true });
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
    'seat_color_locked',
    'seat_color_held',
    'max_rep_lock_minutes',
    'cutoff_minutes',
    'default_site_fee_percent',
    'timezone',
    'bestsellers_enabled',
    'bestsellers_title',
    'bestsellers_limit',
    'bestsellers_mode',
    'bestsellers_show_image',
    'bestsellers_show_count',
  ]);

  router.put('/api/admin/settings', requireSuperAdmin, (req, res) => {
    const incoming = req.body || {};
    const upsert = db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES (?, ?, datetime('now'))`);
    const tx = db.transaction(() => {
      for (const [k, v] of Object.entries(incoming)) {
        if (ALLOWED_SETTINGS.has(k)) {
          upsert.run(k, String(v));
        }
      }
    });
    tx();
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'site_settings_updated', 'system_config', 'settings', incoming, req.ip);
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

  return router;
}
