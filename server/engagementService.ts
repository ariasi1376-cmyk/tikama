import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db } from './db.ts';

// ---------------------------------------------------------------------------
// Shared Helpers (Tehran time & Safe Plain Text)
// ---------------------------------------------------------------------------

function normalizeDigitsLocal(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function isSessionStartedTehranLocal(
  session: { session_date?: string | null; start_time?: string | null },
  nowMs: number = Date.now()
): boolean {
  const dRaw = normalizeDigitsLocal(String(session.session_date || '')).replace(/\//g, '-');
  const tRaw = normalizeDigitsLocal(String(session.start_time || ''));
  const dMatch = dRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const tMatch = tRaw.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!dMatch || !tMatch) return false;
  const yyyy = dMatch[1];
  const mm = dMatch[2].padStart(2, '0');
  const dd = dMatch[3].padStart(2, '0');
  const hh = tMatch[1].padStart(2, '0');
  const mi = tMatch[2].padStart(2, '0');
  const ss = (tMatch[3] || '00').padStart(2, '0');
  const parsed = new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`);
  if (Number.isNaN(parsed.getTime())) return false;
  return nowMs >= parsed.getTime();
}

export function sanitizePlainText(input: unknown, maxLen = 1500): string {
  return String(input || '')
    .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'))
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, maxLen);
}

export function detectImageMagic(buf: Buffer): { mime: string; ext: string } | null {
  if (!buf || buf.length < 12) return null;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return { mime: 'image/png', ext: '.png' };
  }
  // WebP
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mime: 'image/gif', ext: '.gif' };
  }
  return null;
}

export function validateSafeUploadedImageFile(filePath: string): { ok: boolean; mime: string; ext: string; error?: string } {
  try {
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    const magic = detectImageMagic(head.subarray(0, bytesRead));
    if (!magic) {
      return { ok: false, mime: '', ext: '', error: 'فرمت واقعی فایل تصویر معتبر نیست. فقط JPG، PNG، WebP و GIF مجاز هستند.' };
    }
    return { ok: true, mime: magic.mime, ext: magic.ext };
  } catch {
    return { ok: false, mime: '', ext: '', error: 'خواندن فایل آپلودشده ناموفق بود.' };
  }
}

export function getSysConfig(key: string, fallback = ''): string {
  const row = db.prepare(`SELECT value FROM system_config WHERE key = ?`).get(key) as { value: string } | undefined;
  return row && row.value !== undefined && row.value !== null ? String(row.value) : fallback;
}

export function setSysConfig(key: string, value: string): void {
  db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES (?, ?, datetime('now'))`).run(key, String(value));
}

// ---------------------------------------------------------------------------
// 1. LOYALTY CLUB (Backend-Authoritative, Idempotent, Transactional)
// ---------------------------------------------------------------------------

export interface LoyaltyConfig {
  enabled: boolean;
  toman_per_point: number;
  points_per_unit: number;
  min_order_toman: number;
  allow_tier_discount: boolean;
}

export interface LoyaltyTier {
  id: number;
  slug: string;
  name_fa: string;
  min_points: number;
  discount_percent: number;
  badge_color: string;
  perks: string[];
  perks_json: string;
  sort_order: number;
  is_active: number;
}

export function getLoyaltyConfig(): LoyaltyConfig {
  return {
    enabled: getSysConfig('loyalty_enabled', '1') === '1',
    toman_per_point: Math.max(100, Number(getSysConfig('loyalty_toman_per_point', '10000')) || 10000),
    points_per_unit: Math.max(0.1, Number(getSysConfig('loyalty_points_per_unit', '1')) || 1),
    min_order_toman: Math.max(0, Number(getSysConfig('loyalty_min_order_toman', '0')) || 0),
    allow_tier_discount: getSysConfig('loyalty_allow_tier_discount', '1') === '1',
  };
}

export function listLoyaltyTiers(includeInactive = false): LoyaltyTier[] {
  const rows = db
    .prepare(
      `SELECT * FROM loyalty_tiers ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY min_points ASC, sort_order ASC, id ASC`
    )
    .all() as any[];
  return rows.map((r) => {
    let perks: string[] = [];
    try {
      const p = JSON.parse(String(r.perks_json || '[]'));
      if (Array.isArray(p)) perks = p.map((x) => String(x || '').trim()).filter(Boolean);
    } catch {
      perks = [];
    }
    return {
      ...r,
      min_points: Number(r.min_points || 0),
      discount_percent: Number(r.discount_percent || 0),
      sort_order: Number(r.sort_order || 0),
      is_active: Number(r.is_active || 0),
      perks,
    };
  });
}

function resolveTierForPoints(points: number, tiers: LoyaltyTier[]): LoyaltyTier | null {
  const active = tiers.filter((t) => t.is_active === 1).sort((a, b) => a.min_points - b.min_points);
  if (active.length === 0) return null;
  let chosen = active[0];
  for (const t of active) {
    if (points >= t.min_points) chosen = t;
  }
  return chosen;
}

export function ensureLoyaltyAccount(userId: number): {
  user_id: number;
  points_balance: number;
  lifetime_points_earned: number;
  lifetime_points_spent: number;
  current_tier_id: number | null;
} {
  let acct = db.prepare(`SELECT * FROM loyalty_accounts WHERE user_id = ?`).get(userId) as any;
  if (!acct) {
    const tiers = listLoyaltyTiers(false);
    const defaultTier = resolveTierForPoints(0, tiers);
    db.prepare(
      `INSERT OR IGNORE INTO loyalty_accounts (user_id, points_balance, lifetime_points_earned, lifetime_points_spent, current_tier_id, tier_updated_at)
       VALUES (?, 0, 0, 0, ?, datetime('now'))`
    ).run(userId, defaultTier ? defaultTier.id : null);
    acct = db.prepare(`SELECT * FROM loyalty_accounts WHERE user_id = ?`).get(userId) as any;
  }
  return {
    user_id: Number(acct.user_id),
    points_balance: Number(acct.points_balance || 0),
    lifetime_points_earned: Number(acct.lifetime_points_earned || 0),
    lifetime_points_spent: Number(acct.lifetime_points_spent || 0),
    current_tier_id: acct.current_tier_id ? Number(acct.current_tier_id) : null,
  };
}

function recomputeAndRecordTier(userId: number, currentBalance: number, reason: string): { changed: boolean; newTier: LoyaltyTier | null; oldTierId: number | null } {
  const acct = ensureLoyaltyAccount(userId);
  const tiers = listLoyaltyTiers(false);
  const newTier = resolveTierForPoints(Math.max(0, currentBalance), tiers);
  const oldTierId = acct.current_tier_id;
  const newTierId = newTier ? newTier.id : null;

  if (oldTierId !== newTierId) {
    db.prepare(`UPDATE loyalty_accounts SET current_tier_id = ?, tier_updated_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?`).run(
      newTierId,
      userId
    );
    db.prepare(
      `INSERT INTO loyalty_tier_history (user_id, from_tier_id, to_tier_id, points_at_change, reason)
       VALUES (?, ?, ?, ?, ?)`
    ).run(userId, oldTierId, newTierId, Math.max(0, currentBalance), reason);

    if (newTier && oldTierId !== null) {
      const oldTier = tiers.find((t) => t.id === oldTierId);
      const isUpgrade = !oldTier || newTier.min_points > oldTier.min_points;
      if (isUpgrade) {
        try {
          db.prepare(
            `INSERT INTO user_notifications (user_id, notification_id, title, body, target_url, category, is_read)
             VALUES (?, NULL, ?, ?, '/account?tab=loyalty', 'loyalty', 0)`
          ).run(
            userId,
            `ارتقا به سطح ${newTier.name_fa} در باشگاه مشتریان`,
            `تبریک! امتیاز شما به ${currentBalance} رسید و سطح باشگاه مشتریان شما به «${newTier.name_fa}» ارتقا یافت.`
          );
        } catch {
          // non-fatal notification failure
        }
      }
    }
    return { changed: true, newTier, oldTierId };
  }
  return { changed: false, newTier, oldTierId };
}

export function awardLoyaltyPointsForOrder(orderId: number, actorUserId: number | null = null): {
  awarded: boolean;
  points: number;
  reason?: string;
} {
  const cfg = getLoyaltyConfig();
  if (!cfg.enabled) return { awarded: false, points: 0, reason: 'loyalty_disabled' };

  const order = db
    .prepare(`SELECT id, user_id, order_number, total_toman, status, is_guest FROM orders WHERE id = ?`)
    .get(orderId) as
    | { id: number; user_id: number | null; order_number: string; total_toman: number; status: string; is_guest: number }
    | undefined;

  if (!order) return { awarded: false, points: 0, reason: 'order_not_found' };
  if (!order.user_id || Number(order.is_guest || 0) === 1) return { awarded: false, points: 0, reason: 'guest_order' };
  if (order.status !== 'paid' && order.status !== 'completed') return { awarded: false, points: 0, reason: 'order_not_paid' };

  const amount = Math.max(0, Number(order.total_toman || 0));
  if (amount <= 0 || amount < cfg.min_order_toman) return { awarded: false, points: 0, reason: 'below_min_amount' };

  const idempotencyKey = `earn:order:${order.id}`;
  const existing = db.prepare(`SELECT id FROM loyalty_transactions WHERE idempotency_key = ?`).get(idempotencyKey);
  if (existing) return { awarded: false, points: 0, reason: 'already_awarded' };

  const points = Math.floor((amount / cfg.toman_per_point) * cfg.points_per_unit);
  if (points <= 0) return { awarded: false, points: 0, reason: 'zero_points' };

  const run = () => {
    const acct = ensureLoyaltyAccount(order.user_id!);
    const nextBalance = acct.points_balance + points;
    const nextLifetimeEarned = acct.lifetime_points_earned + points;

    db.prepare(
      `INSERT INTO loyalty_transactions (
        user_id, order_id, tx_type, points_delta, balance_after, amount_toman_basis, description, idempotency_key, actor_user_id
      ) VALUES (?, ?, 'earn', ?, ?, ?, ?, ?, ?)`
    ).run(
      order.user_id!,
      order.id,
      points,
      nextBalance,
      amount,
      `کسب امتیاز از خرید موفق سفارش ${order.order_number}`,
      idempotencyKey,
      actorUserId
    );

    db.prepare(
      `UPDATE loyalty_accounts
       SET points_balance = ?, lifetime_points_earned = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(nextBalance, nextLifetimeEarned, order.user_id!);

    recomputeAndRecordTier(order.user_id!, nextBalance, `کسب ${points} امتیاز از سفارش ${order.order_number}`);
  };

  try {
    run();
    return { awarded: true, points };
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return { awarded: false, points: 0, reason: 'already_awarded' };
    }
    throw err;
  }
}

export function reverseLoyaltyPointsForOrder(
  orderId: number,
  reason = 'بازگشت امتیاز به‌دلیل استرداد یا لغو سفارش',
  actorUserId: number | null = null
): { reversed: boolean; pointsDelta: number; reason?: string } {
  const earned = db
    .prepare(
      `SELECT user_id, points_delta, amount_toman_basis FROM loyalty_transactions
       WHERE order_id = ? AND tx_type = 'earn'
       ORDER BY id DESC LIMIT 1`
    )
    .get(orderId) as { user_id: number; points_delta: number; amount_toman_basis: number } | undefined;

  if (!earned || Number(earned.points_delta) <= 0) {
    return { reversed: false, pointsDelta: 0, reason: 'no_earned_points' };
  }

  const idempotencyKey = `refund:order:${orderId}`;
  const existing = db.prepare(`SELECT id FROM loyalty_transactions WHERE idempotency_key = ?`).get(idempotencyKey);
  if (existing) return { reversed: false, pointsDelta: 0, reason: 'already_reversed' };

  const orderRow = db.prepare(`SELECT order_number FROM orders WHERE id = ?`).get(orderId) as { order_number: string } | undefined;
  const acct = ensureLoyaltyAccount(earned.user_id);
  const delta = -Math.abs(Number(earned.points_delta));
  const nextBalance = Math.max(0, acct.points_balance + delta);

  try {
    db.prepare(
      `INSERT INTO loyalty_transactions (
        user_id, order_id, tx_type, points_delta, balance_after, amount_toman_basis, description, idempotency_key, actor_user_id
      ) VALUES (?, ?, 'refund_reversal', ?, ?, ?, ?, ?, ?)`
    ).run(
      earned.user_id,
      orderId,
      delta,
      nextBalance,
      earned.amount_toman_basis || 0,
      `${reason}${orderRow?.order_number ? ` (سفارش ${orderRow.order_number})` : ''}`,
      idempotencyKey,
      actorUserId
    );

    db.prepare(
      `UPDATE loyalty_accounts
       SET points_balance = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(nextBalance, earned.user_id);

    recomputeAndRecordTier(earned.user_id, nextBalance, `تعدیل سطح به‌دلیل استرداد/لغو سفارش ${orderRow?.order_number || orderId}`);
    return { reversed: true, pointsDelta: delta };
  } catch (err: any) {
    if (String(err?.message || '').includes('UNIQUE')) {
      return { reversed: false, pointsDelta: 0, reason: 'already_reversed' };
    }
    throw err;
  }
}

export function adjustLoyaltyPointsManual(
  userId: number,
  pointsDelta: number,
  description: string,
  actorUserId: number
): { ok: boolean; balanceAfter: number; tier: LoyaltyTier | null } {
  const cleanDelta = Math.trunc(Number(pointsDelta));
  if (!Number.isFinite(cleanDelta) || cleanDelta === 0) {
    throw new Error('مقدار تغییر امتیاز باید یک عدد صحیح غیرصفر باشد.');
  }
  const cleanDesc = sanitizePlainText(description || 'تعدیل دستی امتیاز توسط مدیر', 400);
  const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(userId);
  if (!user) throw new Error('کاربر موردنظر یافت نشد.');

  const tx = db.transaction(() => {
    const acct = ensureLoyaltyAccount(userId);
    const nextBalance = Math.max(0, acct.points_balance + cleanDelta);
    const actualDelta = nextBalance - acct.points_balance;
    const nextLifetimeEarned = actualDelta > 0 ? acct.lifetime_points_earned + actualDelta : acct.lifetime_points_earned;
    const nextLifetimeSpent = actualDelta < 0 ? acct.lifetime_points_spent + Math.abs(actualDelta) : acct.lifetime_points_spent;
    const idempotencyKey = `admin:${userId}:${Date.now()}:${crypto.randomBytes(6).toString('hex')}`;

    db.prepare(
      `INSERT INTO loyalty_transactions (
        user_id, order_id, tx_type, points_delta, balance_after, amount_toman_basis, description, idempotency_key, actor_user_id
      ) VALUES (?, NULL, 'admin_adjust', ?, ?, 0, ?, ?, ?)`
    ).run(userId, actualDelta, nextBalance, cleanDesc, idempotencyKey, actorUserId);

    db.prepare(
      `UPDATE loyalty_accounts
       SET points_balance = ?, lifetime_points_earned = ?, lifetime_points_spent = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(nextBalance, nextLifetimeEarned, nextLifetimeSpent, userId);

    const { newTier } = recomputeAndRecordTier(userId, nextBalance, cleanDesc);
    return { ok: true, balanceAfter: nextBalance, tier: newTier };
  });

  return tx.immediate();
}

export function getUsersLoyaltyMap(userIds: number[]): Map<number, {
  points_balance: number;
  tier_slug: string;
  tier_name_fa: string;
  badge_color: string;
  discount_percent: number;
}> {
  const map = new Map<number, {
    points_balance: number;
    tier_slug: string;
    tier_name_fa: string;
    badge_color: string;
    discount_percent: number;
  }>();
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  const tiers = listLoyaltyTiers(false);
  const defaultTier = resolveTierForPoints(0, tiers) || {
    slug: 'bronze',
    name_fa: 'برنزی',
    badge_color: '#B87333',
    discount_percent: 0,
  };
  if (uniqueIds.length === 0) return map;

  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT la.user_id, la.points_balance, lt.slug, lt.name_fa, lt.badge_color, lt.discount_percent
       FROM loyalty_accounts la
       LEFT JOIN loyalty_tiers lt ON lt.id = la.current_tier_id
       WHERE la.user_id IN (${placeholders})`
    )
    .all(...uniqueIds) as any[];

  const byUser = new Map<number, any>();
  for (const r of rows) byUser.set(Number(r.user_id), r);

  for (const uid of uniqueIds) {
    const r = byUser.get(uid);
    if (r && r.name_fa) {
      map.set(uid, {
        points_balance: Number(r.points_balance || 0),
        tier_slug: String(r.slug || defaultTier.slug),
        tier_name_fa: String(r.name_fa),
        badge_color: String(r.badge_color || defaultTier.badge_color),
        discount_percent: Number(r.discount_percent || 0),
      });
    } else {
      const bal = r ? Number(r.points_balance || 0) : 0;
      const resolved = resolveTierForPoints(bal, tiers) || defaultTier;
      map.set(uid, {
        points_balance: bal,
        tier_slug: String(resolved.slug),
        tier_name_fa: String(resolved.name_fa),
        badge_color: String(resolved.badge_color),
        discount_percent: Number(resolved.discount_percent || 0),
      });
    }
  }
  return map;
}

export function getUserLoyaltyProfile(userId: number) {
  const cfg = getLoyaltyConfig();
  const acct = ensureLoyaltyAccount(userId);
  const tiers = listLoyaltyTiers(false);
  const currentTier = resolveTierForPoints(acct.points_balance, tiers);
  if (currentTier && acct.current_tier_id !== currentTier.id) {
    recomputeAndRecordTier(userId, acct.points_balance, 'همگام‌سازی سطح کاربری');
  }
  const nextTier = tiers.find((t) => t.min_points > acct.points_balance) || null;
  const progressBase = currentTier ? currentTier.min_points : 0;
  const progressPercent = nextTier
    ? Math.max(0, Math.min(100, Math.round(((acct.points_balance - progressBase) / Math.max(1, nextTier.min_points - progressBase)) * 100)))
    : 100;

  const transactions = db
    .prepare(
      `SELECT lt.id, lt.order_id, lt.tx_type, lt.points_delta, lt.balance_after, lt.amount_toman_basis,
              lt.description, lt.created_at, o.order_number
       FROM loyalty_transactions lt
       LEFT JOIN orders o ON o.id = lt.order_id
       WHERE lt.user_id = ?
       ORDER BY lt.id DESC LIMIT 100`
    )
    .all(userId);

  const tierHistory = db
    .prepare(
      `SELECT h.id, h.points_at_change, h.reason, h.created_at,
              ft.name_fa as from_tier_name, tt.name_fa as to_tier_name, tt.badge_color as to_tier_color
       FROM loyalty_tier_history h
       LEFT JOIN loyalty_tiers ft ON ft.id = h.from_tier_id
       LEFT JOIN loyalty_tiers tt ON tt.id = h.to_tier_id
       WHERE h.user_id = ?
       ORDER BY h.id DESC LIMIT 50`
    )
    .all(userId);

  const paidOrdersStats = db
    .prepare(
      `SELECT COUNT(*) as count, COALESCE(SUM(total_toman), 0) as total_spent
       FROM orders
       WHERE user_id = ? AND status IN ('paid', 'completed') AND COALESCE(is_guest, 0) = 0`
    )
    .get(userId) as { count: number; total_spent: number };

  return {
    config: cfg,
    account: acct,
    currentTier,
    nextTier,
    pointsToNextTier: nextTier ? Math.max(0, nextTier.min_points - acct.points_balance) : 0,
    progressPercent,
    tiers,
    transactions,
    tierHistory,
    paidOrdersCount: Number(paidOrdersStats?.count || 0),
    totalSpentToman: Number(paidOrdersStats?.total_spent || 0),
  };
}

// ---------------------------------------------------------------------------
// 2. REVIEWS DUAL BADGES & HIERARCHICAL REPLIES (Unforgeable Backend Check)
// ---------------------------------------------------------------------------

/**
 * Strictly returns the set of user_ids who have at least one REAL paid, completed,
 * non-cancelled, non-refunded, non-deleted order/ticket for THAT EXACT event_id.
 */
export function computeEventVerifiedBuyerMap(
  eventId: number,
  userIds: number[]
): Map<number, { verified: boolean; orderNumber: string; orderId: number | null }> {
  const result = new Map<number, { verified: boolean; orderNumber: string; orderId: number | null }>();
  const uniqueIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0 || !Number.isInteger(eventId) || eventId <= 0) return result;

  const placeholders = uniqueIds.map(() => '?').join(',');
  // Check orders table + non-deleted valid/used tickets for exact event_id
  const rows = db
    .prepare(
      `SELECT o.user_id, o.id as order_id, o.order_number
       FROM orders o
       WHERE o.event_id = ?
         AND o.user_id IN (${placeholders})
         AND o.status IN ('paid', 'completed')
         AND COALESCE(o.is_guest, 0) = 0
         AND NOT EXISTS (
           SELECT 1 FROM tickets t_del
           WHERE t_del.order_id = o.id
           GROUP BY t_del.order_id
           HAVING COUNT(*) > 0 AND SUM(CASE WHEN t_del.deleted_at IS NULL AND t_del.status IN ('valid', 'used') THEN 1 ELSE 0 END) = 0
         )
       ORDER BY o.id DESC`
    )
    .all(eventId, ...uniqueIds) as { user_id: number; order_id: number; order_number: string }[];

  for (const r of rows) {
    const uid = Number(r.user_id);
    if (!result.has(uid)) {
      result.set(uid, { verified: true, orderNumber: String(r.order_number || ''), orderId: Number(r.order_id) });
    }
  }

  // Also check tickets directly assigned to user_id (e.g. non-guest paid order linked via user_id)
  const missingIds = uniqueIds.filter((uid) => !result.has(uid));
  if (missingIds.length > 0) {
    const mp = missingIds.map(() => '?').join(',');
    const ticketRows = db
      .prepare(
        `SELECT t.user_id, o.id as order_id, o.order_number
         FROM tickets t
         JOIN orders o ON o.id = t.order_id
         WHERE t.event_id = ?
           AND t.user_id IN (${mp})
           AND t.deleted_at IS NULL
           AND t.status IN ('valid', 'used')
           AND o.event_id = ?
           AND o.status IN ('paid', 'completed')
           AND COALESCE(o.is_guest, 0) = 0
         ORDER BY t.id DESC`
      )
      .all(eventId, ...missingIds, eventId) as { user_id: number; order_id: number; order_number: string }[];
    for (const r of ticketRows) {
      const uid = Number(r.user_id);
      if (!result.has(uid)) {
        result.set(uid, { verified: true, orderNumber: String(r.order_number || ''), orderId: Number(r.order_id) });
      }
    }
  }

  return result;
}

export function enrichReviewsForPublic(eventId: number, rawReviews: any[]) {
  if (!rawReviews || rawReviews.length === 0) return [];
  const reviewIds = rawReviews.map((r) => Number(r.id)).filter((n) => n > 0);
  const placeholders = reviewIds.map(() => '?').join(',');
  const repliesRaw =
    reviewIds.length > 0
      ? (db
          .prepare(
            `SELECT rr.id, rr.review_id, rr.parent_reply_id, rr.depth, rr.user_id,
                    COALESCE(NULLIF(rr.author_name, ''), u.full_name, 'کاربر تیکاما') as author_name,
                    rr.body, rr.is_admin_reply, rr.status, rr.created_at
             FROM review_replies rr
             LEFT JOIN users u ON u.id = rr.user_id
             WHERE rr.review_id IN (${placeholders}) AND rr.status = 'approved'
             ORDER BY rr.created_at ASC, rr.id ASC`
          )
          .all(...reviewIds) as any[])
      : [];

  const allUserIds = [
    ...rawReviews.map((r) => Number(r.user_id)),
    ...repliesRaw.map((rp) => Number(rp.user_id)),
  ].filter((n) => n > 0);

  const loyaltyMap = getUsersLoyaltyMap(allUserIds);
  const verifiedMap = computeEventVerifiedBuyerMap(eventId, allUserIds);

  const repliesByReview = new Map<number, any[]>();
  for (const rp of repliesRaw) {
    const uid = Number(rp.user_id);
    const tier = loyaltyMap.get(uid) || null;
    const vb = verifiedMap.get(uid);
    const item = {
      id: Number(rp.id),
      review_id: Number(rp.review_id),
      parent_reply_id: rp.parent_reply_id ? Number(rp.parent_reply_id) : null,
      depth: Number(rp.depth || 1),
      author_name: rp.is_admin_reply ? 'پشتیبانی / مدیریت تیکاما' : String(rp.author_name || 'کاربر تیکاما'),
      body: String(rp.body || ''),
      is_admin_reply: Boolean(rp.is_admin_reply),
      is_verified_buyer: Boolean(!rp.is_admin_reply && vb?.verified),
      loyalty_tier: rp.is_admin_reply ? null : tier,
      created_at: rp.created_at,
    };
    const arr = repliesByReview.get(Number(rp.review_id)) || [];
    arr.push(item);
    repliesByReview.set(Number(rp.review_id), arr);
  }

  // Never expose user mobile/email/order_id publicly
  return rawReviews.map((r) => {
    const uid = Number(r.user_id);
    const vb = verifiedMap.get(uid);
    const tier = loyaltyMap.get(uid) || null;
    return {
      id: Number(r.id),
      event_id: Number(r.event_id),
      author_name: String(r.author_name || 'کاربر تیکاما'),
      rating: Number(r.rating || 5),
      comment: String(r.comment || ''),
      status: String(r.status || 'approved'),
      is_verified_buyer: Boolean(vb?.verified),
      loyalty_tier: tier,
      replies: repliesByReview.get(Number(r.id)) || [],
      created_at: r.created_at,
    };
  });
}

// ---------------------------------------------------------------------------
// 3. SMART EVENT RECOMMENDATIONS (DB-Only, Zero External AI, Zero PII)
// ---------------------------------------------------------------------------

export function trackEventView(eventId: number, userId: number | null, visitorKey: string, source = 'direct'): void {
  if (!Number.isInteger(eventId) || eventId <= 0) return;
  const cleanVisitor = sanitizePlainText(visitorKey, 80);
  const cleanSource = ['storefront', 'recommendation', 'direct', 'search', 'similar'].includes(source) ? source : 'direct';
  // Prevent spam duplicates within 2 minutes from same user/visitor + event
  const recent = userId
    ? db.prepare(`SELECT 1 FROM event_views WHERE event_id = ? AND user_id = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1`).get(eventId, userId)
    : cleanVisitor
      ? db.prepare(`SELECT 1 FROM event_views WHERE event_id = ? AND visitor_key = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1`).get(eventId, cleanVisitor)
      : null;
  if (recent) return;
  db.prepare(`INSERT INTO event_views (event_id, user_id, visitor_key, source) VALUES (?, ?, ?, ?)`).run(eventId, userId, cleanVisitor, cleanSource);
}

export function trackRecommendationAction(
  eventId: number,
  userId: number | null,
  visitorKey: string,
  context: 'home' | 'similar',
  action: 'impression' | 'click'
): void {
  if (!Number.isInteger(eventId) || eventId <= 0) return;
  const cleanVisitor = sanitizePlainText(visitorKey, 80);
  db.prepare(
    `INSERT INTO recommendation_events (user_id, visitor_key, event_id, context, action) VALUES (?, ?, ?, ?, ?)`
  ).run(userId, cleanVisitor, eventId, context === 'similar' ? 'similar' : 'home', action === 'click' ? 'click' : 'impression');
}

function normalizePersonToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\u064a/g, '\u06cc') // ي -> ی
    .replace(/\u0643/g, '\u06a9') // ك -> ک
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ');
}

function extractPeopleTokens(raw: string): string[] {
  const txt = String(raw || '').trim();
  if (!txt) return [];
  const parts = txt
    .split(/[,،;\n|/]+|\s+و\s+/g)
    .map((p) => normalizePersonToken(p))
    .filter((p) => p.length >= 2);
  return Array.from(new Set(parts));
}

export function getSmartRecommendations(opts: {
  userId?: number | null;
  visitorKey?: string;
  excludeEventId?: number | null;
  context?: 'home' | 'similar';
  limit?: number;
}) {
  if (getSysConfig('recs_enabled', '1') !== '1') {
    return { enabled: false, personalized: false, items: [] as any[] };
  }
  const nowMs = Date.now();
  const limit = Math.min(12, Math.max(1, Number(opts.limit || 4)));
  const userId = opts.userId && Number.isInteger(opts.userId) && opts.userId > 0 ? opts.userId : null;
  const excludeEventId = opts.excludeEventId && Number.isInteger(opts.excludeEventId) ? opts.excludeEventId : null;
  const context = opts.context === 'similar' ? 'similar' : 'home';

  // Homepage «پیشنهاد تیکاما برای شما» is strictly visible only for authenticated users
  if (context === 'home' && !userId) {
    return { enabled: true, personalized: false, requiresAuth: true, items: [] as any[] };
  }

  // Fetch all public active, non-archived candidate events (including director & artists for similarity)
  const candidates = db
    .prepare(
      `SELECT e.id, e.title, e.slug, e.category_id, e.director, e.artists,
              e.cover_image, e.poster_image, e.venue_name, e.city,
              e.sale_status, e.is_featured, e.is_bestseller, e.is_recommended, e.is_special_offer, e.base_price_toman,
              c.name as category_name, c.slug as category_slug,
              (SELECT COUNT(*) FROM event_views ev WHERE ev.event_id = e.id AND ev.created_at >= datetime('now', '-30 days')) as view_count_30d,
              (SELECT COALESCE(SUM(o.ticket_count), 0) FROM orders o WHERE o.event_id = e.id AND o.status IN ('paid', 'completed') AND COALESCE(o.is_guest, 0) = 0) as paid_tickets
       FROM events e
       JOIN categories c ON c.id = e.category_id
       WHERE e.sale_status IN ('on_sale')
         AND COALESCE(e.is_archived, 0) = 0
         ${excludeEventId ? 'AND e.id != ?' : ''}`
    )
    .all(...(excludeEventId ? [excludeEventId] : [])) as any[];

  if (candidates.length === 0) {
    return { enabled: true, personalized: false, items: [] as any[] };
  }

  // Strictly filter out events that have NO upcoming future non-sold-out public session
  const sessionsStmt = db.prepare(
    `SELECT id, session_date, start_time, capacity, sold_count, guest_count, status, access_status, price_toman
     FROM event_sessions
     WHERE event_id = ? AND access_status = 'public' AND status IN ('on_sale', 'scheduled')`
  );

  const eligibleCandidates: any[] = [];
  for (const ev of candidates) {
    const sessList = sessionsStmt.all(ev.id) as any[];
    const validUpcoming = sessList.filter((s) => {
      if (isSessionStartedTehranLocal(s, nowMs)) return false;
      const cap = Number(s.capacity || 0);
      const occupied = Number(s.sold_count || 0) + Number(s.guest_count || 0);
      if (cap > 0 && occupied >= cap) return false;
      return true;
    });
    if (validUpcoming.length === 0) continue;
    const minPrice = validUpcoming.reduce((min, s) => {
      const p = Number(s.price_toman || ev.base_price_toman || 0);
      return p > 0 && (min === 0 || p < min) ? p : min;
    }, 0);
    eligibleCandidates.push({
      ...ev,
      upcoming_sessions_count: validUpcoming.length,
      min_price_toman: minPrice,
    });
  }

  if (eligibleCandidates.length === 0) {
    return { enabled: true, personalized: false, items: [] as any[] };
  }

  // Build interest weights strictly from DB signals (no external AI APIs, zero PII returned)
  const categoryWeights = new Map<number, number>();
  const directorWeights = new Map<string, number>();
  const artistWeights = new Map<string, number>();
  const purchasedEventIds = new Set<number>();
  const favoritedEventIds = new Set<number>();
  let personalized = false;

  const addPeopleWeights = (dirRaw: string, artRaw: string, dirWeight: number, artWeight: number) => {
    for (const d of extractPeopleTokens(dirRaw)) {
      directorWeights.set(d, (directorWeights.get(d) || 0) + dirWeight);
    }
    for (const a of extractPeopleTokens(artRaw)) {
      artistWeights.set(a, (artistWeights.get(a) || 0) + artWeight);
    }
  };

  // Similar event boost if context === 'similar'
  if (context === 'similar' && excludeEventId) {
    const baseEv = db
      .prepare(`SELECT category_id, director, artists FROM events WHERE id = ?`)
      .get(excludeEventId) as { category_id: number; director?: string; artists?: string } | undefined;
    if (baseEv) {
      categoryWeights.set(Number(baseEv.category_id), (categoryWeights.get(Number(baseEv.category_id)) || 0) + 12);
      addPeopleWeights(baseEv.director || '', baseEv.artists || '', 16, 12);
    }
  }

  if (userId) {
    // 1. Primary signal: REAL paid non-guest non-cancelled non-refunded purchases
    const orderRows = db
      .prepare(
        `SELECT DISTINCT o.event_id, e.category_id, e.director, e.artists
         FROM orders o JOIN events e ON e.id = o.event_id
         WHERE o.user_id = ? AND o.status IN ('paid', 'completed') AND COALESCE(o.is_guest, 0) = 0`
      )
      .all(userId) as { event_id: number; category_id: number; director?: string; artists?: string }[];

    if (orderRows.length > 0) personalized = true;
    for (const o of orderRows) {
      purchasedEventIds.add(Number(o.event_id));
      categoryWeights.set(Number(o.category_id), (categoryWeights.get(Number(o.category_id)) || 0) + 10);
      addPeopleWeights(o.director || '', o.artists || '', 16, 12);
    }

    // 2. Secondary signal: user's own favorites
    const favRows = db
      .prepare(`SELECT uf.event_id, e.category_id, e.director, e.artists FROM user_favorites uf JOIN events e ON e.id = uf.event_id WHERE uf.user_id = ?`)
      .all(userId) as { event_id: number; category_id: number; director?: string; artists?: string }[];
    for (const f of favRows) {
      favoritedEventIds.add(Number(f.event_id));
      if (!personalized) personalized = true;
      categoryWeights.set(Number(f.category_id), (categoryWeights.get(Number(f.category_id)) || 0) + 4);
      addPeopleWeights(f.director || '', f.artists || '', 4, 3);
    }
  }

  const scored = eligibleCandidates.map((ev) => {
    const catW = categoryWeights.get(Number(ev.category_id)) || 0;
    const dirMatchScore = extractPeopleTokens(ev.director || '').reduce(
      (sum, d) => sum + (directorWeights.get(d) || 0),
      0
    );
    const artMatchRaw = extractPeopleTokens(ev.artists || '').reduce(
      (sum, a) => sum + (artistWeights.get(a) || 0),
      0
    );
    const artMatchScore = Math.min(36, artMatchRaw);

    let score = catW + dirMatchScore + artMatchScore;
    if (ev.is_recommended) score += 3;
    if (ev.is_featured) score += 2;
    if (ev.is_bestseller) score += 2;
    if (ev.is_special_offer) score += 1;
    score += Math.min(4, Math.log1p(Number(ev.paid_tickets || 0)) * 1.1);
    score += Math.min(2, Math.log1p(Number(ev.view_count_30d || 0)) * 0.6);

    // Strongly deprioritize events the user already purchased (home feed)
    const alreadyBought = purchasedEventIds.has(Number(ev.id));
    if (context === 'home' && alreadyBought) score -= 25;

    let reasonLabel = 'پیشنهاد فعال تیکاما';
    if (context === 'similar') {
      if (dirMatchScore >= 16) reasonLabel = 'از همان کارگردان';
      else if (artMatchScore >= 12) reasonLabel = 'با حضور هنرمندان مشابه';
      else reasonLabel = 'مشابه این رویداد';
    } else if (alreadyBought) {
      reasonLabel = 'قبلاً خریداری کرده‌اید';
    } else if (dirMatchScore >= 16) {
      reasonLabel = 'بر اساس کارگردان خریدهای قبلی شما';
    } else if (artMatchScore >= 12) {
      reasonLabel = 'با حضور بازیگران/هنرمندان خریدهای قبلی شما';
    } else if (catW >= 10) {
      reasonLabel = 'مطابق ژانر خریدهای قبلی شما';
    } else if (Number(ev.paid_tickets || 0) > 0) {
      reasonLabel = 'پرمخاطب و فعال';
    }

    return {
      id: Number(ev.id),
      title: String(ev.title),
      slug: String(ev.slug),
      cover_image: String(ev.cover_image || ''),
      poster_image: String(ev.poster_image || ''),
      venue_name: String(ev.venue_name || ''),
      city: String(ev.city || ''),
      category_name: String(ev.category_name || ''),
      category_slug: String(ev.category_slug || ''),
      sale_status: String(ev.sale_status || 'on_sale'),
      min_price_toman: Number(ev.min_price_toman || 0),
      upcoming_sessions_count: Number(ev.upcoming_sessions_count || 0),
      is_favorited: favoritedEventIds.has(Number(ev.id)),
      reason_label: reasonLabel,
      _bought: context === 'home' && alreadyBought ? 1 : 0,
      _score: score,
    };
  });

  scored.sort((a, b) => a._bought - b._bought || b._score - a._score || b.id - a.id);
  const items = scored.slice(0, limit).map(({ _score, _bought, ...rest }) => rest);

  return { enabled: true, personalized, requiresAuth: false, items };
}

export function getRecommendationStats() {
  const summary = db
    .prepare(
      `SELECT
         SUM(CASE WHEN action = 'impression' THEN 1 ELSE 0 END) as impressions,
         SUM(CASE WHEN action = 'click' THEN 1 ELSE 0 END) as clicks
       FROM recommendation_events
       WHERE created_at >= datetime('now', '-30 days')`
    )
    .get() as { impressions: number | null; clicks: number | null };

  const viewsRow = db
    .prepare(`SELECT COUNT(*) as total_views FROM event_views WHERE created_at >= datetime('now', '-30 days')`)
    .get() as { total_views: number };

  const favRow = db.prepare(`SELECT COUNT(*) as total_favorites FROM user_favorites`).get() as { total_favorites: number };

  const byEvent = db
    .prepare(
      `SELECT e.id, e.title, e.slug, c.name as category_name,
              SUM(CASE WHEN re.action = 'impression' THEN 1 ELSE 0 END) as impressions,
              SUM(CASE WHEN re.action = 'click' THEN 1 ELSE 0 END) as clicks,
              (SELECT COUNT(*) FROM event_views ev WHERE ev.event_id = e.id AND ev.created_at >= datetime('now', '-30 days')) as views_30d,
              (SELECT COUNT(*) FROM user_favorites uf WHERE uf.event_id = e.id) as favorites_count
       FROM events e
       JOIN categories c ON c.id = e.category_id
       LEFT JOIN recommendation_events re ON re.event_id = e.id AND re.created_at >= datetime('now', '-30 days')
       WHERE COALESCE(e.is_archived, 0) = 0
       GROUP BY e.id
       ORDER BY clicks DESC, impressions DESC, views_30d DESC
       LIMIT 20`
    )
    .all() as any[];

  const imps = Number(summary?.impressions || 0);
  const clicks = Number(summary?.clicks || 0);
  return {
    enabled: getSysConfig('recs_enabled', '1') === '1',
    impressions_30d: imps,
    clicks_30d: clicks,
    ctr_percent: imps > 0 ? Math.round((clicks / imps) * 1000) / 10 : 0,
    total_views_30d: Number(viewsRow?.total_views || 0),
    total_favorites: Number(favRow?.total_favorites || 0),
    byEvent: byEvent.map((r) => {
      const i = Number(r.impressions || 0);
      const cl = Number(r.clicks || 0);
      return {
        ...r,
        impressions: i,
        clicks: cl,
        ctr_percent: i > 0 ? Math.round((cl / i) * 1000) / 10 : 0,
        views_30d: Number(r.views_30d || 0),
        favorites_count: Number(r.favorites_count || 0),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// 4. DEDICATED PER-EVENT GALLERY
// ---------------------------------------------------------------------------

export function getEventGalleryImages(eventId: number) {
  if (!Number.isInteger(eventId) || eventId <= 0) return [];
  return db
    .prepare(
      `SELECT id, event_id, image_url, caption, alt_text, sort_order, file_size_bytes, mime_type, created_at, updated_at
       FROM event_gallery_images
       WHERE event_id = ?
       ORDER BY sort_order ASC, id ASC`
    )
    .all(eventId) as {
    id: number;
    event_id: number;
    image_url: string;
    caption: string;
    alt_text: string;
    sort_order: number;
    file_size_bytes: number;
    mime_type: string;
    created_at: string;
    updated_at: string;
  }[];
}

export function syncEventGalleryJson(eventId: number): string[] {
  const imgs = getEventGalleryImages(eventId);
  const urls = imgs.map((i) => i.image_url);
  db.prepare(`UPDATE events SET gallery_json = ? WHERE id = ?`).run(JSON.stringify(urls), eventId);
  return urls;
}

// ---------------------------------------------------------------------------
// 5. PUSH NOTIFICATIONS & PREFERENCES (VAPID env vars only — NEVER leaked)
// ---------------------------------------------------------------------------

export function getVapidStatus() {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || '').trim();
  const configured = Boolean(publicKey && privateKey);
  return {
    configured,
    publicKey: configured ? publicKey : '',
    hasSubject: Boolean(subject),
    mode: configured ? 'web_push' : 'in_app',
  };
}

export function getUserNotificationPreferences(userId: number) {
  let row = db.prepare(`SELECT * FROM user_notification_preferences WHERE user_id = ?`).get(userId) as any;
  if (!row) {
    db.prepare(`INSERT OR IGNORE INTO user_notification_preferences (user_id) VALUES (?)`).run(userId);
    row = db.prepare(`SELECT * FROM user_notification_preferences WHERE user_id = ?`).get(userId) as any;
  }
  return {
    notify_new_events: Boolean(Number(row?.notify_new_events ?? 1)),
    notify_session_changes: Boolean(Number(row?.notify_session_changes ?? 1)),
    notify_show_reminders: Boolean(Number(row?.notify_show_reminders ?? 1)),
    notify_discounts: Boolean(Number(row?.notify_discounts ?? 1)),
  };
}

export function dispatchPushNotification(input: {
  title: string;
  body: string;
  target_url?: string;
  category: 'new_events' | 'session_changes' | 'show_reminders' | 'discounts' | 'loyalty' | 'system';
  audience: 'all' | 'event_buyers' | 'tier' | 'single_user';
  event_id?: number | null;
  target_tier_slug?: string;
  target_user_id?: number | null;
  created_by_user_id: number;
}) {
  const cleanTitle = sanitizePlainText(input.title, 120);
  const cleanBody = sanitizePlainText(input.body, 500);
  if (!cleanTitle || !cleanBody) throw new Error('عنوان و متن اعلان الزامی است.');

  const rawUrl = String(input.target_url || '/').trim();
  const safeUrl = rawUrl.startsWith('/') || /^https?:\/\//i.test(rawUrl) ? rawUrl.slice(0, 300) : '/';

  const prefColMap: Record<string, string | null> = {
    new_events: 'notify_new_events',
    session_changes: 'notify_session_changes',
    show_reminders: 'notify_show_reminders',
    discounts: 'notify_discounts',
    loyalty: null,
    system: null,
  };
  const prefCol = prefColMap[input.category] || null;

  let targetUsers: { id: number }[] = [];
  if (input.audience === 'single_user' && input.target_user_id) {
    targetUsers = db.prepare(`SELECT id FROM users WHERE id = ? AND is_active = 1`).all(Number(input.target_user_id)) as { id: number }[];
  } else if (input.audience === 'event_buyers' && input.event_id) {
    targetUsers = db
      .prepare(
        `SELECT DISTINCT o.user_id as id
         FROM orders o
         WHERE o.event_id = ? AND o.user_id IS NOT NULL AND o.status IN ('paid', 'completed') AND COALESCE(o.is_guest, 0) = 0`
      )
      .all(Number(input.event_id)) as { id: number }[];
  } else if (input.audience === 'tier' && input.target_tier_slug) {
    targetUsers = db
      .prepare(
        `SELECT la.user_id as id
         FROM loyalty_accounts la
         JOIN loyalty_tiers lt ON lt.id = la.current_tier_id
         WHERE lt.slug = ?`
      )
      .all(String(input.target_tier_slug)) as { id: number }[];
  } else {
    targetUsers = db.prepare(`SELECT id FROM users WHERE is_active = 1`).all() as { id: number }[];
  }

  // Filter by opt-in user notification preferences
  const eligibleUserIds: number[] = [];
  for (const u of targetUsers) {
    const uid = Number(u.id);
    if (!prefCol) {
      eligibleUserIds.push(uid);
      continue;
    }
    const pref = getUserNotificationPreferences(uid) as Record<string, boolean>;
    if (pref[prefCol] !== false) eligibleUserIds.push(uid);
  }

  const vapid = getVapidStatus();
  const deliveryMode = vapid.configured ? 'queued' : 'in_app';

  const tx = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT INTO push_notifications (
          title, body, target_url, category, audience, event_id, target_tier_slug, target_user_id,
          sent_count, failed_count, delivery_mode, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        cleanTitle,
        cleanBody,
        safeUrl,
        input.category,
        input.audience,
        input.event_id || null,
        String(input.target_tier_slug || ''),
        input.target_user_id || null,
        eligibleUserIds.length,
        deliveryMode,
        input.created_by_user_id
      );
    const notifId = Number(res.lastInsertRowid);
    const insUserNotif = db.prepare(
      `INSERT OR IGNORE INTO user_notifications (user_id, notification_id, title, body, target_url, category, is_read)
       VALUES (?, ?, ?, ?, ?, ?, 0)`
    );
    for (const uid of eligibleUserIds) {
      insUserNotif.run(uid, notifId, cleanTitle, cleanBody, safeUrl, input.category);
    }
    return { id: notifId, sentCount: eligibleUserIds.length, deliveryMode, vapidConfigured: vapid.configured };
  });

  return tx.immediate();
}

export function safeDeleteUploadIfLocal(imageUrl: string, uploadsDir: string): void {
  const trimmed = String(imageUrl || '').trim();
  if (!trimmed.startsWith('/uploads/')) return;
  const filename = path.basename(trimmed.slice('/uploads/'.length));
  if (!filename || filename.includes('..')) return;
  const base = path.resolve(uploadsDir);
  const full = path.resolve(base, filename);
  if (full.startsWith(base + path.sep) && fs.existsSync(full)) {
    try {
      fs.unlinkSync(full);
    } catch {
      // ignore unlink error
    }
  }
}
