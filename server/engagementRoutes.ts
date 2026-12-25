import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { checkRateLimit, requireAuth, requireSuperAdmin } from './auth.ts';
import { db, writeAuditLog } from './db.ts';
import {
  adjustLoyaltyPointsManual,
  computeEventVerifiedBuyerMap,
  dispatchPushNotification,
  getEventGalleryImages,
  getLoyaltyConfig,
  getRecommendationStats,
  getSmartRecommendations,
  getSysConfig,
  getUserLoyaltyProfile,
  getUserNotificationPreferences,
  getUsersLoyaltyMap,
  getVapidStatus,
  listLoyaltyTiers,
  safeDeleteUploadIfLocal,
  sanitizePlainText,
  setSysConfig,
  syncEventGalleryJson,
  trackEventView,
  trackRecommendationAction,
  validateSafeUploadedImageFile,
} from './engagementService.ts';

function buildVisitorKey(req: express.Request): string {
  const fromHeader = String(req.headers['x-tikama-visitor'] || '').trim();
  if (/^[a-zA-Z0-9_-]{8,80}$/.test(fromHeader)) return fromHeader;
  const fromQuery = String(req.query.visitor_key || '').trim();
  if (/^[a-zA-Z0-9_-]{8,80}$/.test(fromQuery)) return fromQuery;
  const ip = String(req.ip || '');
  const ua = String(req.headers['user-agent'] || '');
  return crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 24);
}

export function createEngagementRouter(uploadsDir: string) {
  const router = express.Router();

  const galleryUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        cb(null, uploadsDir);
      },
      filename: (_req, file, cb) => {
        const extRaw = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extRaw) ? extRaw : '.jpg';
        cb(null, `gallery-${crypto.randomUUID()}${safeExt}`);
      },
    }),
    limits: { fileSize: 6 * 1024 * 1024, files: 12 },
    fileFilter: (_req, file, cb) => {
      const okMime = /^image\/(jpeg|jpg|png|webp|gif)$/i.test(String(file.mimetype || ''));
      if (!okMime) {
        cb(new Error('فقط تصاویر JPG، PNG، WebP و GIF مجاز هستند.'));
        return;
      }
      cb(null, true);
    },
  });

  // =========================================================================
  // 1. LOYALTY CLUB (Customer + Admin)
  // =========================================================================

  router.get('/api/customer/loyalty', requireAuth, (req, res) => {
    try {
      const profile = getUserLoyaltyProfile(req.authUser!.id);
      res.json(profile);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'خطا در دریافت اطلاعات باشگاه مشتریان.' });
    }
  });

  router.get('/api/admin/loyalty/config', requireSuperAdmin, (_req, res) => {
    res.json({
      config: getLoyaltyConfig(),
      tiers: listLoyaltyTiers(true),
    });
  });

  router.put('/api/admin/loyalty/config', requireSuperAdmin, (req, res) => {
    const body = req.body || {};
    const enabled = body.enabled === false || body.enabled === 0 || body.enabled === '0' ? '0' : '1';
    const tomanPerPoint = Math.max(100, Math.min(100_000_000, Math.round(Number(body.toman_per_point || 10000))));
    const pointsPerUnit = Math.max(0.1, Math.min(1000, Number(body.points_per_unit || 1)));
    const minOrderToman = Math.max(0, Math.min(100_000_000, Math.round(Number(body.min_order_toman || 0))));
    const allowTierDiscount = body.allow_tier_discount === false || body.allow_tier_discount === 0 || body.allow_tier_discount === '0' ? '0' : '1';

    setSysConfig('loyalty_enabled', enabled);
    setSysConfig('loyalty_toman_per_point', String(tomanPerPoint));
    setSysConfig('loyalty_points_per_unit', String(pointsPerUnit));
    setSysConfig('loyalty_min_order_toman', String(minOrderToman));
    setSysConfig('loyalty_allow_tier_discount', allowTierDiscount);

    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'loyalty_config_updated', 'system_config', 'loyalty', {
      enabled,
      tomanPerPoint,
      pointsPerUnit,
      minOrderToman,
      allowTierDiscount,
    }, req.ip);

    res.json({ ok: true, config: getLoyaltyConfig() });
  });

  router.get('/api/admin/loyalty/tiers', requireSuperAdmin, (_req, res) => {
    res.json({ tiers: listLoyaltyTiers(true) });
  });

  router.post('/api/admin/loyalty/tiers', requireSuperAdmin, (req, res) => {
    const body = req.body || {};
    const nameFa = sanitizePlainText(body.name_fa, 60);
    const slugRaw = String(body.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const slug = slugRaw || `tier-${Date.now()}`;
    const minPoints = Math.max(0, Math.trunc(Number(body.min_points || 0)));
    const discountPercent = Math.max(0, Math.min(100, Number(body.discount_percent || 0)));
    const badgeColor = /^#[0-9a-fA-F]{6}$/.test(String(body.badge_color || '').trim()) ? String(body.badge_color).trim() : '#3B6BFF';
    const perks = Array.isArray(body.perks)
      ? body.perks.map((p: unknown) => sanitizePlainText(p, 160)).filter(Boolean).slice(0, 12)
      : String(body.perks_text || '')
          .split('\n')
          .map((p) => sanitizePlainText(p, 160))
          .filter(Boolean)
          .slice(0, 12);
    const sortOrder = Math.trunc(Number(body.sort_order || 0));
    const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;

    if (!nameFa) {
      res.status(400).json({ error: 'نام سطح باشگاه مشتریان الزامی است.' });
      return;
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO loyalty_tiers (slug, name_fa, min_points, discount_percent, badge_color, perks_json, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(slug, nameFa, minPoints, discountPercent, badgeColor, JSON.stringify(perks), sortOrder, isActive);
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'loyalty_tier_created', 'loyalty_tier', Number(info.lastInsertRowid), { slug, nameFa, minPoints }, req.ip);
      res.json({ ok: true, id: Number(info.lastInsertRowid), tiers: listLoyaltyTiers(true) });
    } catch (err: any) {
      res.status(400).json({ error: String(err?.message || '').includes('UNIQUE') ? 'این شناسه سطح قبلاً ثبت شده است.' : 'خطا در ایجاد سطح جدید.' });
    }
  });

  router.put('/api/admin/loyalty/tiers/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'شناسه سطح نامعتبر است.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM loyalty_tiers WHERE id = ?`).get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'سطح موردنظر یافت نشد.' });
      return;
    }
    const body = req.body || {};
    const nameFa = body.name_fa !== undefined ? sanitizePlainText(body.name_fa, 60) : existing.name_fa;
    const minPoints = body.min_points !== undefined ? Math.max(0, Math.trunc(Number(body.min_points))) : Number(existing.min_points);
    const discountPercent = body.discount_percent !== undefined ? Math.max(0, Math.min(100, Number(body.discount_percent))) : Number(existing.discount_percent);
    const badgeColor =
      body.badge_color !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(body.badge_color).trim())
        ? String(body.badge_color).trim()
        : existing.badge_color;
    let perksJson = existing.perks_json;
    if (Array.isArray(body.perks)) {
      perksJson = JSON.stringify(body.perks.map((p: unknown) => sanitizePlainText(p, 160)).filter(Boolean).slice(0, 12));
    } else if (typeof body.perks_text === 'string') {
      perksJson = JSON.stringify(
        body.perks_text
          .split('\n')
          .map((p: string) => sanitizePlainText(p, 160))
          .filter(Boolean)
          .slice(0, 12)
      );
    }
    const sortOrder = body.sort_order !== undefined ? Math.trunc(Number(body.sort_order)) : Number(existing.sort_order);
    const isActive = body.is_active !== undefined ? (body.is_active === false || body.is_active === 0 ? 0 : 1) : Number(existing.is_active);

    if (!nameFa) {
      res.status(400).json({ error: 'نام سطح الزامی است.' });
      return;
    }

    db.prepare(
      `UPDATE loyalty_tiers
       SET name_fa = ?, min_points = ?, discount_percent = ?, badge_color = ?, perks_json = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nameFa, minPoints, discountPercent, badgeColor, perksJson, sortOrder, isActive, id);

    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'loyalty_tier_updated', 'loyalty_tier', id, { nameFa, minPoints, discountPercent }, req.ip);
    res.json({ ok: true, tiers: listLoyaltyTiers(true) });
  });

  router.delete('/api/admin/loyalty/tiers/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'شناسه سطح نامعتبر است.' });
      return;
    }
    const cnt = (db.prepare(`SELECT COUNT(*) as c FROM loyalty_tiers`).get() as { c: number }).c;
    if (cnt <= 1) {
      res.status(400).json({ error: 'حداقل یک سطح باشگاه مشتریان باید فعال باقی بماند.' });
      return;
    }
    db.prepare(`DELETE FROM loyalty_tiers WHERE id = ?`).run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'loyalty_tier_deleted', 'loyalty_tier', id, {}, req.ip);
    res.json({ ok: true, tiers: listLoyaltyTiers(true) });
  });

  router.get('/api/admin/loyalty/members', requireSuperAdmin, (req, res) => {
    const search = String(req.query.search || '').trim();
    const params: any[] = [];
    let whereSql = `u.role IN ('customer', 'super_admin', 'sales_rep', 'scanner')`;
    if (search) {
      whereSql += ` AND (u.full_name LIKE ? OR u.mobile LIKE ? OR COALESCE(u.email, '') LIKE ?)`;
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    const users = db
      .prepare(
        `SELECT u.id, u.full_name, u.mobile, u.email, u.role, u.created_at,
                COALESCE(la.points_balance, 0) as points_balance,
                COALESCE(la.lifetime_points_earned, 0) as lifetime_points_earned,
                COALESCE(la.lifetime_points_spent, 0) as lifetime_points_spent,
                lt.name_fa as tier_name_fa, lt.slug as tier_slug, lt.badge_color as tier_color, lt.discount_percent as tier_discount_percent,
                (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid', 'completed') AND COALESCE(o.is_guest, 0) = 0) as paid_orders_count,
                (SELECT COALESCE(SUM(o.total_toman), 0) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid', 'completed') AND COALESCE(o.is_guest, 0) = 0) as total_spent_toman
         FROM users u
         LEFT JOIN loyalty_accounts la ON la.user_id = u.id
         LEFT JOIN loyalty_tiers lt ON lt.id = la.current_tier_id
         WHERE ${whereSql}
         ORDER BY COALESCE(la.points_balance, 0) DESC, u.id DESC
         LIMIT 200`
      )
      .all(...params) as any[];

    const loyaltyMap = getUsersLoyaltyMap(users.map((u) => Number(u.id)));
    const enriched = users.map((u) => {
      const lm = loyaltyMap.get(Number(u.id));
      return {
        ...u,
        tier_name_fa: u.tier_name_fa || lm?.tier_name_fa || 'برنزی',
        tier_slug: u.tier_slug || lm?.tier_slug || 'bronze',
        tier_color: u.tier_color || lm?.badge_color || '#B87333',
        tier_discount_percent: u.tier_discount_percent ?? lm?.discount_percent ?? 0,
      };
    });

    const statsRow = db
      .prepare(
        `SELECT COUNT(*) as accounts_count,
                COALESCE(SUM(points_balance), 0) as total_active_points,
                COALESCE(SUM(lifetime_points_earned), 0) as total_earned_points
         FROM loyalty_accounts`
      )
      .get() as any;

    res.json({ members: enriched, stats: statsRow });
  });

  router.get('/api/admin/loyalty/members/:userId', requireSuperAdmin, (req, res) => {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
      return;
    }
    const user = db.prepare(`SELECT id, full_name, mobile, email, role FROM users WHERE id = ?`).get(userId);
    if (!user) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    res.json({ user, ...getUserLoyaltyProfile(userId) });
  });

  router.post('/api/admin/loyalty/adjust', requireSuperAdmin, (req, res) => {
    const userId = Number(req.body?.user_id);
    const pointsDelta = Number(req.body?.points_delta);
    const description = String(req.body?.description || '').trim();
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
      return;
    }
    try {
      const result = adjustLoyaltyPointsManual(userId, pointsDelta, description, req.authUser!.id);
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'loyalty_points_adjusted', 'user', userId, { pointsDelta, description, balanceAfter: result.balanceAfter }, req.ip);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'خطا در تعدیل امتیاز.' });
    }
  });

  // =========================================================================
  // 2. SMART EVENT RECOMMENDATIONS (DB-Only, Zero External AI, Zero PII)
  // =========================================================================

  router.get('/api/recommendations', (req, res) => {
    const rawExclude = Number(req.query.eventId || req.query.excludeEventId || 0);
    const context = req.query.context === 'similar' ? 'similar' : 'home';
    const limit = Math.min(12, Math.max(1, Number(req.query.limit || 4)));
    const visitorKey = buildVisitorKey(req);
    const data = getSmartRecommendations({
      userId: req.authUser?.id || null,
      visitorKey,
      excludeEventId: rawExclude > 0 ? rawExclude : null,
      context,
      limit,
    });
    res.json(data);
  });

  router.post('/api/events/:id/view', (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'شناسه رویداد نامعتبر است.' });
      return;
    }
    const visitorKey = buildVisitorKey(req);
    if (!checkRateLimit(`ev_view:${req.authUser?.id || visitorKey}`, 60, 60_000)) {
      res.json({ ok: true });
      return;
    }
    const exists = db.prepare(`SELECT id FROM events WHERE id = ?`).get(eventId);
    if (!exists) {
      res.status(404).json({ error: 'رویداد یافت نشد.' });
      return;
    }
    trackEventView(eventId, req.authUser?.id || null, visitorKey, String(req.body?.source || 'direct'));
    res.json({ ok: true });
  });

  router.post('/api/recommendations/track', (req, res) => {
    const eventId = Number(req.body?.event_id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'شناسه رویداد نامعتبر است.' });
      return;
    }
    const visitorKey = buildVisitorKey(req);
    if (!checkRateLimit(`rec_track:${req.authUser?.id || visitorKey}`, 120, 60_000)) {
      res.json({ ok: true });
      return;
    }
    const context = req.body?.context === 'similar' ? 'similar' : 'home';
    const action = req.body?.action === 'click' ? 'click' : 'impression';
    trackRecommendationAction(eventId, req.authUser?.id || null, visitorKey, context, action);
    res.json({ ok: true });
  });

  router.get('/api/admin/recommendations/stats', requireSuperAdmin, (_req, res) => {
    res.json(getRecommendationStats());
  });

  router.put('/api/admin/recommendations/config', requireSuperAdmin, (req, res) => {
    const enabled = req.body?.enabled === false || req.body?.enabled === 0 ? '0' : '1';
    setSysConfig('recs_enabled', enabled);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'recs_config_updated', 'system_config', 'recs', { enabled }, req.ip);
    res.json({ ok: true, enabled: enabled === '1' });
  });

  // =========================================================================
  // 3. UPGRADED REVIEWS: REPLIES (max depth 2), REPORTS & ADMIN MODERATION
  // =========================================================================

  router.post('/api/reviews/:reviewId/replies', requireAuth, (req, res) => {
    const reviewId = Number(req.params.reviewId);
    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      res.status(400).json({ error: 'شناسه دیدگاه نامعتبر است.' });
      return;
    }
    if (!checkRateLimit(`reply:${req.authUser!.id}`, 20, 60_000)) {
      res.status(429).json({ error: 'تعداد پاسخ‌های ارسالی زیاد است. لطفاً کمی بعد تلاش کنید.' });
      return;
    }
    const review = db.prepare(`SELECT id, event_id, status FROM event_reviews WHERE id = ?`).get(reviewId) as
      | { id: number; event_id: number; status: string }
      | undefined;
    if (!review || review.status !== 'approved') {
      res.status(404).json({ error: 'دیدگاه موردنظر یافت نشد یا هنوز منتشر نشده است.' });
      return;
    }
    const bodyText = sanitizePlainText(req.body?.body, 1200);
    if (bodyText.length < 2) {
      res.status(400).json({ error: 'متن پاسخ باید حداقل ۲ کاراکتر باشد.' });
      return;
    }

    let parentReplyId: number | null = null;
    let depth = 1;
    if (req.body?.parent_reply_id) {
      const pid = Number(req.body.parent_reply_id);
      const parentRow = db
        .prepare(`SELECT id, review_id, depth FROM review_replies WHERE id = ? AND review_id = ? AND status = 'approved'`)
        .get(pid, reviewId) as { id: number; review_id: number; depth: number } | undefined;
      if (!parentRow) {
        res.status(404).json({ error: 'پاسخ والد یافت نشد.' });
        return;
      }
      parentReplyId = parentRow.id;
      depth = Math.min(2, Number(parentRow.depth || 1) + 1);
    }

    const isAdmin = req.authUser!.role === 'super_admin';
    const autoApprove = isAdmin || getSysConfig('reviews_auto_approve_replies', '0') === '1';
    const initialStatus = autoApprove ? 'approved' : 'pending';
    const authorName = isAdmin ? 'پشتیبانی / مدیریت تیکاما' : sanitizePlainText(req.authUser!.full_name || 'کاربر تیکاما', 80);

    const info = db
      .prepare(
        `INSERT INTO review_replies (review_id, parent_reply_id, depth, user_id, author_name, body, is_admin_reply, status, moderated_by_user_id, moderated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${autoApprove ? "datetime('now')" : 'NULL'})`
      )
      .run(
        reviewId,
        parentReplyId,
        depth,
        req.authUser!.id,
        authorName,
        bodyText,
        isAdmin ? 1 : 0,
        initialStatus,
        isAdmin ? req.authUser!.id : null
      );

    res.json({
      ok: true,
      id: Number(info.lastInsertRowid),
      status: initialStatus,
      pendingModeration: initialStatus === 'pending',
      message: initialStatus === 'approved' ? 'پاسخ شما با موفقیت منتشر شد.' : 'پاسخ شما ثبت شد و پس از تأیید مدیریت نمایش داده می‌شود.',
    });
  });

  router.post('/api/reviews/report', requireAuth, (req, res) => {
    const targetType = req.body?.target_type === 'reply' ? 'reply' : 'review';
    const targetId = Number(req.body?.target_id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'شناسه مورد گزارش نامعتبر است.' });
      return;
    }
    const reason = sanitizePlainText(req.body?.reason || 'محتوای نامناسب', 100);
    const details = sanitizePlainText(req.body?.details || '', 500);

    const exists =
      targetType === 'review'
        ? db.prepare(`SELECT id FROM event_reviews WHERE id = ?`).get(targetId)
        : db.prepare(`SELECT id FROM review_replies WHERE id = ?`).get(targetId);
    if (!exists) {
      res.status(404).json({ error: 'مورد انتخاب‌شده یافت نشد.' });
      return;
    }

    try {
      db.prepare(
        `INSERT INTO review_reports (target_type, target_id, reporter_user_id, reason, details, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`
      ).run(targetType, targetId, req.authUser!.id, reason, details);
      res.json({ ok: true, message: 'گزارش شما با موفقیت ثبت شد و توسط مدیریت بررسی خواهد شد.' });
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE')) {
        res.status(409).json({ error: 'شما قبلاً این مورد را گزارش کرده‌اید.' });
        return;
      }
      res.status(500).json({ error: 'خطا در ثبت گزارش.' });
    }
  });

  // Admin: enriched replies + official admin reply + reports queue
  router.get('/api/admin/reviews/:reviewId/details', requireSuperAdmin, (req, res) => {
    const reviewId = Number(req.params.reviewId);
    const review = db
      .prepare(
        `SELECT r.*, u.full_name as author_name, u.mobile as author_mobile, e.title as event_title
         FROM event_reviews r
         JOIN users u ON u.id = r.user_id
         JOIN events e ON e.id = r.event_id
         WHERE r.id = ?`
      )
      .get(reviewId) as any;
    if (!review) {
      res.status(404).json({ error: 'دیدگاه یافت نشد.' });
      return;
    }
    const replies = db
      .prepare(
        `SELECT rr.*, u.full_name as user_full_name, u.mobile as user_mobile
         FROM review_replies rr
         LEFT JOIN users u ON u.id = rr.user_id
         WHERE rr.review_id = ?
         ORDER BY rr.created_at ASC, rr.id ASC`
      )
      .all(reviewId) as any[];

    const userIds = [Number(review.user_id), ...replies.map((rp) => Number(rp.user_id))].filter((n) => n > 0);
    const loyaltyMap = getUsersLoyaltyMap(userIds);
    const verifiedMap = computeEventVerifiedBuyerMap(Number(review.event_id), userIds);

    res.json({
      review: {
        ...review,
        loyalty_tier: loyaltyMap.get(Number(review.user_id)) || null,
        verified_buyer_live: Boolean(verifiedMap.get(Number(review.user_id))?.verified),
        verified_order_number: verifiedMap.get(Number(review.user_id))?.orderNumber || '',
      },
      replies: replies.map((rp) => ({
        ...rp,
        loyalty_tier: rp.is_admin_reply ? null : loyaltyMap.get(Number(rp.user_id)) || null,
        verified_buyer_live: Boolean(!rp.is_admin_reply && verifiedMap.get(Number(rp.user_id))?.verified),
      })),
    });
  });

  router.post('/api/admin/reviews/:reviewId/reply', requireSuperAdmin, (req, res) => {
    const reviewId = Number(req.params.reviewId);
    const bodyText = sanitizePlainText(req.body?.body, 1500);
    const parentReplyId = req.body?.parent_reply_id ? Number(req.body.parent_reply_id) : null;
    if (!bodyText || bodyText.length < 2) {
      res.status(400).json({ error: 'متن پاسخ مدیریت باید حداقل ۲ کاراکتر باشد.' });
      return;
    }
    const review = db.prepare(`SELECT id, event_id FROM event_reviews WHERE id = ?`).get(reviewId) as any;
    if (!review) {
      res.status(404).json({ error: 'دیدگاه یافت نشد.' });
      return;
    }
    let depth = 1;
    if (parentReplyId) {
      const parentRow = db.prepare(`SELECT id, depth FROM review_replies WHERE id = ? AND review_id = ?`).get(parentReplyId, reviewId) as any;
      if (parentRow) depth = Math.min(2, Number(parentRow.depth || 1) + 1);
    }
    const info = db
      .prepare(
        `INSERT INTO review_replies (review_id, parent_reply_id, depth, user_id, author_name, body, is_admin_reply, status, moderated_by_user_id, moderated_at)
         VALUES (?, ?, ?, ?, 'پشتیبانی / مدیریت تیکاما', ?, 1, 'approved', ?, datetime('now'))`
      )
      .run(reviewId, parentReplyId, depth, req.authUser!.id, bodyText, req.authUser!.id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'review_admin_replied', 'review', reviewId, { replyId: Number(info.lastInsertRowid) }, req.ip);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  });

  router.get('/api/admin/review-replies', requireSuperAdmin, (req, res) => {
    const status = String(req.query.status || 'all');
    const params: any[] = [];
    let whereSql = `rr.status != 'deleted'`;
    if (['pending', 'approved', 'rejected'].includes(status)) {
      whereSql = `rr.status = ?`;
      params.push(status);
    }
    const rows = db
      .prepare(
        `SELECT rr.*, r.event_id, r.comment as parent_review_comment, e.title as event_title,
                u.full_name as user_full_name, u.mobile as user_mobile,
                (SELECT COUNT(*) FROM review_reports rep WHERE rep.target_type = 'reply' AND rep.target_id = rr.id AND rep.status = 'pending') as pending_reports_count
         FROM review_replies rr
         JOIN event_reviews r ON r.id = rr.review_id
         JOIN events e ON e.id = r.event_id
         LEFT JOIN users u ON u.id = rr.user_id
         WHERE ${whereSql}
         ORDER BY rr.created_at DESC, rr.id DESC
         LIMIT 200`
      )
      .all(...params) as any[];
    const loyaltyMap = getUsersLoyaltyMap(rows.map((x) => Number(x.user_id)));
    const enriched = rows.map((row) => ({
      ...row,
      loyalty_tier: row.is_admin_reply ? null : loyaltyMap.get(Number(row.user_id)) || null,
    }));
    res.json({ replies: enriched });
  });

  router.put('/api/admin/review-replies/:id/moderate', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body?.status || '');
    if (!['approved', 'rejected', 'deleted'].includes(status)) {
      res.status(400).json({ error: 'وضعیت نامعتبر است.' });
      return;
    }
    const reason = status === 'rejected' ? sanitizePlainText(req.body?.rejection_reason || '', 400) : '';
    const info = db
      .prepare(
        `UPDATE review_replies SET status = ?, rejection_reason = ?, moderated_by_user_id = ?, moderated_at = datetime('now') WHERE id = ?`
      )
      .run(status, reason, req.authUser!.id, id);
    if (!info.changes) {
      res.status(404).json({ error: 'پاسخ یافت نشد.' });
      return;
    }
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, `review_reply_${status}`, 'review_reply', id, { reason }, req.ip);
    res.json({ ok: true, status });
  });

  router.delete('/api/admin/review-replies/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM review_replies WHERE id = ?`).run(id);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'review_reply_deleted', 'review_reply', id, {}, req.ip);
    res.json({ ok: true });
  });

  router.get('/api/admin/review-reports', requireSuperAdmin, (_req, res) => {
    const reports = db
      .prepare(
        `SELECT rep.*, u.full_name as reporter_name, u.mobile as reporter_mobile
         FROM review_reports rep
         LEFT JOIN users u ON u.id = rep.reporter_user_id
         ORDER BY CASE WHEN rep.status = 'pending' THEN 0 ELSE 1 END, rep.created_at DESC
         LIMIT 200`
      )
      .all() as any[];

    const enriched = reports.map((rep) => {
      let targetText = '';
      let targetAuthor = '';
      let eventTitle = '';
      if (rep.target_type === 'review') {
        const rv = db
          .prepare(`SELECT r.comment, u.full_name, e.title FROM event_reviews r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN events e ON e.id = r.event_id WHERE r.id = ?`)
          .get(rep.target_id) as any;
        if (rv) {
          targetText = String(rv.comment || '');
          targetAuthor = String(rv.full_name || '');
          eventTitle = String(rv.title || '');
        }
      } else {
        const rr = db
          .prepare(
            `SELECT rr.body, rr.author_name, e.title
             FROM review_replies rr
             JOIN event_reviews r ON r.id = rr.review_id
             LEFT JOIN events e ON e.id = r.event_id
             WHERE rr.id = ?`
          )
          .get(rep.target_id) as any;
        if (rr) {
          targetText = String(rr.body || '');
          targetAuthor = String(rr.author_name || '');
          eventTitle = String(rr.title || '');
        }
      }
      return { ...rep, target_text: targetText, target_author: targetAuthor, event_title: eventTitle };
    });

    res.json({ reports: enriched });
  });

  router.put('/api/admin/review-reports/:id/resolve', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    db.prepare(`UPDATE review_reports SET status = ?, resolved_by_user_id = ?, resolved_at = datetime('now') WHERE id = ?`).run(
      status,
      req.authUser!.id,
      id
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, `review_report_${status}`, 'review_report', id, {}, req.ip);
    res.json({ ok: true, status });
  });

  router.put('/api/admin/reviews/reply-settings', requireSuperAdmin, (req, res) => {
    const auto = req.body?.auto_approve_replies ? '1' : '0';
    setSysConfig('reviews_auto_approve_replies', auto);
    res.json({ ok: true, auto_approve_replies: auto === '1' });
  });

  // =========================================================================
  // 4. DEDICATED PER-EVENT GALLERY (Strictly Scoped by event_id)
  // =========================================================================

  router.get('/api/events/:eventId/gallery', (req, res) => {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.json({ images: [] });
      return;
    }
    res.json({ images: getEventGalleryImages(eventId) });
  });

  router.get('/api/admin/events/:eventId/gallery', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'شناسه رویداد نامعتبر است.' });
      return;
    }
    res.json({ images: getEventGalleryImages(eventId) });
  });

  router.post('/api/admin/events/:eventId/gallery', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: 'شناسه رویداد نامعتبر است.' });
      return;
    }
    const ev = db.prepare(`SELECT id, title FROM events WHERE id = ?`).get(eventId) as { id: number; title: string } | undefined;
    if (!ev) {
      res.status(404).json({ error: 'رویداد موردنظر یافت نشد.' });
      return;
    }

    galleryUpload.array('images', 12)(req, res, (uploadErr: any) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr?.message || 'خطا در آپلود تصاویر گالری.' });
        return;
      }
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        res.status(400).json({ error: 'حداقل یک تصویر انتخاب کنید.' });
        return;
      }

      const maxRow = db
        .prepare(`SELECT COALESCE(MAX(sort_order), -1) as m FROM event_gallery_images WHERE event_id = ?`)
        .get(eventId) as { m: number };
      let nextOrder = Number(maxRow?.m ?? -1) + 1;
      const caption = sanitizePlainText(req.body?.caption || '', 200);
      const inserted: any[] = [];
      const rejected: string[] = [];

      for (const f of files) {
        const check = validateSafeUploadedImageFile(f.path);
        if (!check.ok) {
          try {
            fs.unlinkSync(f.path);
          } catch {
            // ignore
          }
          rejected.push(f.originalname || 'file');
          continue;
        }
        const imageUrl = `/uploads/${f.filename}`;
        const altText = sanitizePlainText(req.body?.alt_text || `${ev.title} — تصویر ${nextOrder + 1}`, 200);
        const info = db
          .prepare(
            `INSERT INTO event_gallery_images (event_id, image_url, caption, alt_text, sort_order, file_size_bytes, mime_type)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(eventId, imageUrl, caption, altText, nextOrder, Number(f.size || 0), check.mime);
        inserted.push({ id: Number(info.lastInsertRowid), image_url: imageUrl, sort_order: nextOrder });
        nextOrder += 1;
      }

      if (inserted.length === 0) {
        res.status(400).json({ error: 'هیچ تصویر معتبری شناسایی نشد. فقط JPG، PNG، WebP و GIF مجاز هستند.' });
        return;
      }

      syncEventGalleryJson(eventId);
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_gallery_uploaded', 'event', eventId, { count: inserted.length, rejected: rejected.length }, req.ip);
      res.json({ ok: true, images: getEventGalleryImages(eventId), uploadedCount: inserted.length, rejected });
    });
  });

  router.put('/api/admin/events/:eventId/gallery/reorder', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.eventId);
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    if (!Number.isInteger(eventId) || eventId <= 0 || orderedIds.length === 0) {
      res.status(400).json({ error: 'لیست مرتب‌سازی نامعتبر است.' });
      return;
    }
    const upd = db.prepare(`UPDATE event_gallery_images SET sort_order = ?, updated_at = datetime('now') WHERE id = ? AND event_id = ?`);
    const tx = db.transaction(() => {
      orderedIds.forEach((imgId: number, idx: number) => upd.run(idx, imgId, eventId));
    });
    tx.immediate();
    syncEventGalleryJson(eventId);
    res.json({ ok: true, images: getEventGalleryImages(eventId) });
  });

  router.put('/api/admin/events/:eventId/gallery/:imageId', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.eventId);
    const imageId = Number(req.params.imageId);
    const existing = db.prepare(`SELECT * FROM event_gallery_images WHERE id = ? AND event_id = ?`).get(imageId, eventId) as any;
    if (!existing) {
      res.status(404).json({ error: 'تصویر موردنظر در گالری این رویداد یافت نشد.' });
      return;
    }
    const caption = req.body?.caption !== undefined ? sanitizePlainText(req.body.caption, 200) : existing.caption;
    const altText = req.body?.alt_text !== undefined ? sanitizePlainText(req.body.alt_text, 200) : existing.alt_text;
    db.prepare(`UPDATE event_gallery_images SET caption = ?, alt_text = ?, updated_at = datetime('now') WHERE id = ? AND event_id = ?`).run(
      caption,
      altText,
      imageId,
      eventId
    );
    res.json({ ok: true, images: getEventGalleryImages(eventId) });
  });

  router.delete('/api/admin/events/:eventId/gallery/:imageId', requireSuperAdmin, (req, res) => {
    const eventId = Number(req.params.eventId);
    const imageId = Number(req.params.imageId);
    const existing = db.prepare(`SELECT * FROM event_gallery_images WHERE id = ? AND event_id = ?`).get(imageId, eventId) as any;
    if (!existing) {
      res.status(404).json({ error: 'تصویر موردنظر در گالری این رویداد یافت نشد.' });
      return;
    }
    db.prepare(`DELETE FROM event_gallery_images WHERE id = ? AND event_id = ?`).run(imageId, eventId);
    // Delete local file only if no other event/table references the exact URL
    const otherRef = db.prepare(`SELECT 1 FROM event_gallery_images WHERE image_url = ? LIMIT 1`).get(existing.image_url);
    if (!otherRef) {
      safeDeleteUploadIfLocal(String(existing.image_url || ''), uploadsDir);
    }
    syncEventGalleryJson(eventId);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_gallery_deleted', 'event', eventId, { imageId }, req.ip);
    res.json({ ok: true, images: getEventGalleryImages(eventId) });
  });

  // =========================================================================
  // 5. PUSH NOTIFICATIONS & PREFERENCES (Zero Secret Keys Exposed)
  // =========================================================================

  router.get('/api/push/config', (_req, res) => {
    res.json(getVapidStatus());
  });

  router.post('/api/push/subscribe', requireAuth, (req, res) => {
    const sub = req.body?.subscription || req.body || {};
    const endpoint = String(sub.endpoint || '').trim();
    const p256dh = String(sub.keys?.p256dh || sub.p256dh || '').trim();
    const auth = String(sub.keys?.auth || sub.auth || '').trim();
    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      res.status(400).json({ error: 'اطلاعات اشتراک اعلان مرورگر نامعتبر است.' });
      return;
    }
    const platform = sanitizePlainText(req.body?.platform || 'web', 40);
    const ua = sanitizePlainText(req.headers['user-agent'] || '', 240);
    db.prepare(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, platform, is_active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         platform = excluded.platform,
         is_active = 1,
         updated_at = datetime('now')`
    ).run(req.authUser!.id, endpoint, p256dh, auth, ua, platform);
    res.json({ ok: true });
  });

  router.delete('/api/push/unsubscribe', requireAuth, (req, res) => {
    const endpoint = String(req.body?.endpoint || '').trim();
    if (endpoint) {
      db.prepare(`UPDATE push_subscriptions SET is_active = 0, updated_at = datetime('now') WHERE endpoint = ? AND user_id = ?`).run(
        endpoint,
        req.authUser!.id
      );
    } else {
      db.prepare(`UPDATE push_subscriptions SET is_active = 0, updated_at = datetime('now') WHERE user_id = ?`).run(req.authUser!.id);
    }
    res.json({ ok: true });
  });

  router.get('/api/customer/notification-preferences', requireAuth, (req, res) => {
    const prefs = getUserNotificationPreferences(req.authUser!.id);
    const subCount = (
      db.prepare(`SELECT COUNT(*) as c FROM push_subscriptions WHERE user_id = ? AND is_active = 1`).get(req.authUser!.id) as { c: number }
    ).c;
    res.json({ preferences: prefs, activeSubscriptions: Number(subCount || 0), pushConfig: getVapidStatus() });
  });

  router.put('/api/customer/notification-preferences', requireAuth, (req, res) => {
    const b = req.body || {};
    const toInt = (v: unknown) => (v === false || v === 0 || v === '0' ? 0 : 1);
    db.prepare(
      `INSERT INTO user_notification_preferences (user_id, notify_new_events, notify_session_changes, notify_show_reminders, notify_discounts, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         notify_new_events = excluded.notify_new_events,
         notify_session_changes = excluded.notify_session_changes,
         notify_show_reminders = excluded.notify_show_reminders,
         notify_discounts = excluded.notify_discounts,
         updated_at = datetime('now')`
    ).run(
      req.authUser!.id,
      toInt(b.notify_new_events),
      toInt(b.notify_session_changes),
      toInt(b.notify_show_reminders),
      toInt(b.notify_discounts)
    );
    res.json({ ok: true, preferences: getUserNotificationPreferences(req.authUser!.id) });
  });

  router.get('/api/customer/notifications', requireAuth, (req, res) => {
    const notifications = db
      .prepare(`SELECT * FROM user_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60`)
      .all(req.authUser!.id);
    const unreadCount = (
      db.prepare(`SELECT COUNT(*) as c FROM user_notifications WHERE user_id = ? AND is_read = 0`).get(req.authUser!.id) as { c: number }
    ).c;
    res.json({ notifications, unreadCount: Number(unreadCount || 0) });
  });

  router.post('/api/customer/notifications/:id/read', requireAuth, (req, res) => {
    const id = req.params.id;
    if (id === 'all') {
      db.prepare(`UPDATE user_notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.id);
    } else {
      db.prepare(`UPDATE user_notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(Number(id), req.authUser!.id);
    }
    res.json({ ok: true });
  });

  router.get('/api/admin/push/overview', requireSuperAdmin, (_req, res) => {
    const subs = db.prepare(`SELECT COUNT(*) as active_subs, COUNT(DISTINCT user_id) as unique_users FROM push_subscriptions WHERE is_active = 1`).get() as any;
    const history = db
      .prepare(
        `SELECT pn.*, e.title as event_title, u.full_name as creator_name
         FROM push_notifications pn
         LEFT JOIN events e ON e.id = pn.event_id
         LEFT JOIN users u ON u.id = pn.created_by_user_id
         ORDER BY pn.id DESC LIMIT 50`
      )
      .all();
    res.json({
      vapid: getVapidStatus(),
      activeSubscriptions: Number(subs?.active_subs || 0),
      subscribedUsers: Number(subs?.unique_users || 0),
      tiers: listLoyaltyTiers(false),
      history,
    });
  });

  router.post('/api/admin/push/send', requireSuperAdmin, (req, res) => {
    try {
      const b = req.body || {};
      const allowedCategories = ['new_events', 'session_changes', 'show_reminders', 'discounts', 'loyalty', 'system'];
      const allowedAudiences = ['all', 'event_buyers', 'tier', 'single_user'];
      const result = dispatchPushNotification({
        title: String(b.title || ''),
        body: String(b.body || ''),
        target_url: String(b.target_url || '/'),
        category: allowedCategories.includes(b.category) ? b.category : 'new_events',
        audience: allowedAudiences.includes(b.audience) ? b.audience : 'all',
        event_id: b.event_id ? Number(b.event_id) : null,
        target_tier_slug: String(b.target_tier_slug || ''),
        target_user_id: b.target_user_id ? Number(b.target_user_id) : null,
        created_by_user_id: req.authUser!.id,
      });
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'push_notification_sent', 'push_notification', result.id, result, req.ip);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'خطا در ثبت و ارسال اعلان.' });
    }
  });

  return router;
}
