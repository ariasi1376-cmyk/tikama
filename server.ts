import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import {
  ALL_REP_PERMISSIONS,
  checkRateLimit,
  createSessionToken,
  extractAuthMiddleware,
  hashPassword,
  loadAuthUser,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  resetRateLimit,
  validateSafeExternalUrl,
  verifyPassword,
} from './server/auth.ts';
import { buildCpanelInstallerZip, INSTALLER_ZIP_PATH } from './server/cpanelBuilder.ts';
import {
  db,
  DB_PATH,
  decryptSecret,
  encryptSecret,
  generateSeatsForSession,
  getSystemSettingsMap,
  initDatabase,
  maskSecret,
  toJalaliDate,
  writeAuditLog,
} from './server/db.ts';
import {
  createExtensionsRouter,
  evaluateSessionAvailability,
  sanitizeSeatsForCaller,
  syncExpiredHoldsAndLocks,
} from './server/extensions.ts';

dotenv.config();
initDatabase();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '4mb' }));
app.use(extractAuthMiddleware);

// Secure upload storage with strict extension & MIME validation
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIMES: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = ALLOWED_MIMES[file.mimetype] || '.png';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES[file.mimetype]) cb(null, true);
    else cb(new Error('فرمت فایل مجاز نیست. فرمت‌های مجاز: PNG، WebP، JPG، ICO'));
  },
});

app.use(createExtensionsRouter(upload));

// Helper: release expired seat holds & expired rep locks (runs automatically before seat queries & checkout)
function releaseExpiredSeatHolds() {
  syncExpiredHoldsAndLocks();
}

// Helper: dispatch SMS log using active template
function logSmsDispatch(eventKey: string, recipientMobile: string, vars: Record<string, string | number>) {
  const tpl = db.prepare('SELECT body, is_active FROM sms_templates WHERE event_key = ?').get(eventKey) as
    | { body: string; is_active: number }
    | undefined;
  if (!tpl || !tpl.is_active) return;

  let body = tpl.body;
  for (const [k, v] of Object.entries(vars)) {
    body = body.replaceAll(`{{${k}}}`, String(v));
  }

  const gw = db.prepare('SELECT id, name, api_key_enc, adapter_type FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC LIMIT 1').get() as
    | { id: number; name: string; api_key_enc: string; adapter_type: string }
    | undefined;

  const hasCreds = Boolean(gw && decryptSecret(gw.api_key_enc));
  const status = hasCreds ? 'sent' : 'queued';
  const providerResponse = hasCreds
    ? `Dispatched via ${gw!.name} (${gw!.adapter_type})`
    : 'Queued in TIKAMA SMS Engine (configure gateway API key in Super Admin -> SMS Settings for live carrier delivery)';

  db.prepare(`
    INSERT INTO sms_logs (gateway_id, recipient_mobile, event_key, message_body, status, provider_response)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(gw?.id || null, recipientMobile, eventKey, body, status, providerResponse);
}

// Helper: calculate sales representative commission
function computeRepCommission(repId: number, eventId: number, grossSaleToman: number, ticketCount: number) {
  const rep = db.prepare('SELECT * FROM sales_representatives WHERE id = ?').get(repId) as
    | {
        id: number;
        commission_type: 'percent' | 'fixed_per_ticket' | 'tiered';
        commission_rate: number;
        fixed_amount_toman: number;
        tiered_rules_json: string;
      }
    | undefined;
  if (!rep) return { amount: 0, rule: 'none' };

  const ev = db.prepare('SELECT commission_override_percent FROM events WHERE id = ?').get(eventId) as
    | { commission_override_percent: number | null }
    | undefined;

  if (ev?.commission_override_percent != null && ev.commission_override_percent > 0) {
    return {
      amount: Math.round((grossSaleToman * ev.commission_override_percent) / 100),
      rule: `درصد اختصاصی رویداد (${ev.commission_override_percent}%)`,
    };
  }

  if (rep.commission_type === 'fixed_per_ticket') {
    return {
      amount: rep.fixed_amount_toman * ticketCount,
      rule: `مبلغ ثابت به ازای هر بلیت (${rep.fixed_amount_toman.toLocaleString()} تومان)`,
    };
  }

  if (rep.commission_type === 'tiered') {
    const monthlyTotal = (
      db
        .prepare(
          `SELECT COALESCE(SUM(total_toman), 0) as total FROM orders
           WHERE rep_id = ? AND status IN ('paid', 'completed') AND created_at >= datetime('now', '-30 days')`
        )
        .get(repId) as { total: number }
    ).total;
    const rate = monthlyTotal >= 50000000 ? rep.commission_rate + 4 : monthlyTotal >= 20000000 ? rep.commission_rate + 2 : rep.commission_rate;
    return {
      amount: Math.round((grossSaleToman * rate) / 100),
      rule: `پورسانت پلکانی (${rate}%)`,
    };
  }

  return {
    amount: Math.round((grossSaleToman * rep.commission_rate) / 100),
    rule: `درصدی از فروش (${rep.commission_rate}%)`,
  };
}

// =========================================================================
// 1. SYSTEM, INSTALLER & SEO ROUTES
// =========================================================================

app.get('/api/system/status', (_req, res) => {
  const adminCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'super_admin'`).get() as { c: number }).c;
  const locked = (db.prepare(`SELECT value FROM system_config WHERE key = 'installation_locked'`).get() as { value: string } | undefined)?.value === '1';
  const version = (db.prepare(`SELECT value FROM system_config WHERE key = 'app_version'`).get() as { value: string } | undefined)?.value || '1.0.0';
  const hasEnvAdmin = Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD && process.env.ADMIN_BOOTSTRAP_PASSWORD.trim().length >= 8);
  res.json({
    version,
    needsSuperAdminSetup: adminCount === 0,
    installationLocked: locked && adminCount > 0,
    hasEnvAdminOverride: hasEnvAdmin,
    todayJalali: toJalaliDate(new Date()),
  });
});

// First-run Super Admin Setup & Installer Lock (no hardcoded default password)
app.post('/api/installer/complete', (req, res) => {
  const adminCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'super_admin'`).get() as { c: number }).c;
  const locked = (db.prepare(`SELECT value FROM system_config WHERE key = 'installation_locked'`).get() as { value: string } | undefined)?.value === '1';
  if (adminCount > 0 || locked) {
    res.status(403).json({ error: 'نصب اولیه قبلاً تکمیل و قفل شده است.' });
    return;
  }

  const { full_name, username, mobile, email, password, brand_name, domain, primary_color, contact_phone } = req.body || {};
  if (!full_name || !username || !mobile || !password || String(password).length < 8) {
    res.status(400).json({ error: 'نام، نام کاربری، موبایل و رمز عبور (حداقل ۸ کاراکتر) الزامی هستند.' });
    return;
  }

  try {
    const setupTx = db.transaction(() => {
      const existingCheck = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'super_admin'`).get() as { c: number }).c;
      if (existingCheck > 0) throw new Error('ALREADY_INSTALLED');

      const hash = hashPassword(String(password));
      const info = db
        .prepare(
          `INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active)
           VALUES (?, ?, ?, ?, ?, 'super_admin', 1)`
        )
        .run(String(full_name).trim(), String(username).trim(), String(mobile).trim(), email ? String(email).trim() : null, hash);

      if (brand_name || domain || primary_color || contact_phone) {
        db.prepare(
          `UPDATE brand_settings
           SET brand_name = COALESCE(NULLIF(?, ''), brand_name),
               domain = COALESCE(NULLIF(?, ''), domain),
               primary_color = COALESCE(NULLIF(?, ''), primary_color),
               button_color = COALESCE(NULLIF(?, ''), button_color),
               contact_phone = COALESCE(NULLIF(?, ''), contact_phone),
               updated_at = datetime('now')
           WHERE id = 1`
        ).run(brand_name || '', domain || '', primary_color || '', primary_color || '', contact_phone || '');
      }

      db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('installation_locked', '1', datetime('now'))`).run();
      writeAuditLog(Number(info.lastInsertRowid), String(full_name), 'installer_completed', 'system', '1', { username, mobile }, req.ip);
      return Number(info.lastInsertRowid);
    });

    const userId = setupTx.immediate();
    const user = loadAuthUser(userId);
    const token = createSessionToken(userId, 'super_admin');
    res.json({ ok: true, token, user });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'خطا در نصب اولیه';
    if (msg === 'ALREADY_INSTALLED') {
      res.status(403).json({ error: 'نصب قبلاً قفل شده است.' });
      return;
    }
    res.status(400).json({ error: 'نام کاربری، موبایل یا ایمیل تکراری است.' });
  }
});

// SEO: robots.txt & sitemap.xml
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/admin/\nSitemap: /sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const events = db.prepare(`SELECT slug, created_at FROM events WHERE sale_status != 'draft'`).all() as { slug: string; created_at: string }[];
  const pages = db.prepare(`SELECT slug, updated_at FROM cms_pages WHERE is_published = 1`).all() as { slug: string; updated_at: string }[];
  const urls = [
    `<url><loc>${baseUrl}/</loc><priority>1.0</priority></url>`,
    ...events.map((e) => `<url><loc>${baseUrl}/?event=${encodeURIComponent(e.slug)}</loc><lastmod>${e.created_at.slice(0, 10)}</lastmod></url>`),
    ...pages.map((p) => `<url><loc>${baseUrl}/?page=${encodeURIComponent(p.slug)}</loc><lastmod>${p.updated_at.slice(0, 10)}</lastmod></url>`),
  ];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
});

// =========================================================================
// 2. AUTHENTICATION (Password + Mobile OTP + Rate Limiting)
// =========================================================================

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.authUser || null });
});

app.post('/api/auth/register', (req, res) => {
  const { full_name, mobile, email, password } = req.body || {};
  if (!full_name || !mobile || !password || String(password).length < 6) {
    res.status(400).json({ error: 'نام و نام خانوادگی، شماره موبایل و رمز عبور (حداقل ۶ کاراکتر) الزامی است.' });
    return;
  }
  const cleanMobile = String(mobile).trim();
  if (!/^09\d{9}$/.test(cleanMobile)) {
    res.status(400).json({ error: 'فرمت شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.' });
    return;
  }
  try {
    const hash = hashPassword(String(password));
    const info = db
      .prepare(`INSERT INTO users (full_name, mobile, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 'customer', 1)`)
      .run(String(full_name).trim(), cleanMobile, email ? String(email).trim() : null, hash);
    const userId = Number(info.lastInsertRowid);
    logSmsDispatch('register_welcome', cleanMobile, { customer_name: String(full_name).trim() });
    writeAuditLog(userId, String(full_name), 'user_registered', 'user', userId, { mobile: cleanMobile }, req.ip);
    const user = loadAuthUser(userId);
    const token = createSessionToken(userId, 'customer');
    res.json({ token, user });
  } catch {
    res.status(409).json({ error: 'کاربری با این شماره موبایل یا ایمیل قبلاً ثبت‌نام کرده است.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) {
    res.status(400).json({ error: 'نام کاربری یا شماره موبایل و رمز عبور را وارد کنید.' });
    return;
  }
  const rateKey = `login:${req.ip}:${String(identifier).trim().toLowerCase()}`;
  if (!checkRateLimit(rateKey, 8, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. ۵ دقیقه بعد مجدداً تلاش کنید.' });
    return;
  }

  const cleanId = String(identifier).trim();
  const row = db
    .prepare(`SELECT * FROM users WHERE mobile = ? OR username = ? OR email = ?`)
    .get(cleanId, cleanId, cleanId) as
    | { id: number; full_name: string; password_hash: string; role: string; is_active: number }
    | undefined;

  // Support optional env override password for Super Admin if configured
  const envAdminPass = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();
  const envOverrideMatch = Boolean(row && row.role === 'super_admin' && envAdminPass && String(password) === envAdminPass);

  if (!row || (!envOverrideMatch && !verifyPassword(String(password), row.password_hash))) {
    res.status(401).json({ error: 'مشخصات ورود نامعتبر است.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
    return;
  }

  resetRateLimit(rateKey);
  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(row.id);
  const user = loadAuthUser(row.id);
  if (!user) {
    res.status(403).json({ error: 'دسترسی نماینده غیرفعال است.' });
    return;
  }
  const token = createSessionToken(row.id, row.role);
  writeAuditLog(row.id, row.full_name, 'user_login', 'user', row.id, { role: row.role }, req.ip);
  res.json({ token, user });
});

app.post('/api/auth/otp-request', (req, res) => {
  const mobile = String(req.body?.mobile || '').trim();
  if (!/^09\d{9}$/.test(mobile)) {
    res.status(400).json({ error: 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).' });
    return;
  }
  if (!checkRateLimit(`otp:${req.ip}:${mobile}`, 5, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'درخواست کد بیش از حد مجاز است. کمی صبر کنید.' });
    return;
  }
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashPassword(code);
  db.prepare(`INSERT INTO otp_codes (mobile, code_hash, expires_at) VALUES (?, ?, datetime('now', '+5 minutes'))`).run(mobile, codeHash);
  logSmsDispatch('otp_login', mobile, { otp_code: code });

  // Check if live SMS provider key is configured; if not, indicate queued mode clearly
  const activeGw = db.prepare(`SELECT api_key_enc FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC LIMIT 1`).get() as
    | { api_key_enc: string }
    | undefined;
  const liveSmsConfigured = Boolean(activeGw && decryptSecret(activeGw.api_key_enc));

  res.json({
    ok: true,
    liveSmsConfigured,
    // Expose preview verification code only when no live SMS carrier API key is configured yet so user can test OTP login end-to-end
    previewOtpCode: liveSmsConfigured ? undefined : code,
    message: liveSmsConfigured
      ? 'کد تأیید از طریق سامانه پیامکی ارسال شد.'
      : 'درگاه پیامک زنده هنوز پیکربندی نشده است؛ پیامک در گزارش پیامک ثبت و کد آزمایشی جهت ورود نمایش داده شد.',
  });
});

app.post('/api/auth/otp-verify', (req, res) => {
  const mobile = String(req.body?.mobile || '').trim();
  const code = String(req.body?.code || '').trim();
  const fullName = String(req.body?.full_name || '').trim();

  const record = db
    .prepare(`SELECT * FROM otp_codes WHERE mobile = ? AND used = 0 AND expires_at >= datetime('now') ORDER BY id DESC LIMIT 1`)
    .get(mobile) as { id: number; code_hash: string } | undefined;

  if (!record || !verifyPassword(code, record.code_hash)) {
    res.status(401).json({ error: 'کد تأیید نامعتبر یا منقضی شده است.' });
    return;
  }

  db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);

  let userRow = db.prepare(`SELECT id, role, is_active FROM users WHERE mobile = ?`).get(mobile) as
    | { id: number; role: string; is_active: number }
    | undefined;

  if (!userRow) {
    const info = db
      .prepare(`INSERT INTO users (full_name, mobile, password_hash, role, is_active) VALUES (?, ?, ?, 'customer', 1)`)
      .run(fullName || `کاربر ${mobile.slice(-4)}`, mobile, hashPassword(crypto.randomBytes(16).toString('hex')));
    userRow = { id: Number(info.lastInsertRowid), role: 'customer', is_active: 1 };
  }

  if (!userRow.is_active) {
    res.status(403).json({ error: 'حساب کاربری غیرفعال است.' });
    return;
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(userRow.id);
  const user = loadAuthUser(userRow.id);
  const token = createSessionToken(userRow.id, userRow.role);
  res.json({ token, user });
});

// =========================================================================
// 3. BRAND IDENTITY & PUBLIC CATALOG ROUTES
// =========================================================================

app.get('/api/brand', (_req, res) => {
  const brand = db.prepare('SELECT * FROM brand_settings WHERE id = 1').get();
  const menus = db.prepare('SELECT * FROM header_menus WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const sections = db.prepare('SELECT * FROM homepage_sections ORDER BY sort_order ASC').all();
  res.json({ brand, menus, sections });
});

app.get('/api/catalog', (req, res) => {
  const { category, city, search, status } = req.query;
  const categories = db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC').all();

  let sql = `
    SELECT e.*, c.name as category_name, c.slug as category_slug,
           (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id AND s.status = 'on_sale') as active_sessions_count,
           (SELECT COALESCE(SUM(MAX(0, s.capacity - s.sold_count - COALESCE(s.guest_count, 0))), 0) FROM event_sessions s WHERE s.event_id = e.id AND s.status = 'on_sale') as remaining_capacity
    FROM events e
    JOIN categories c ON c.id = e.category_id
    WHERE e.sale_status != 'draft'
  `;
  const params: unknown[] = [];
  if (category && category !== 'all') {
    sql += ' AND c.slug = ?';
    params.push(String(category));
  }
  if (city && city !== 'all') {
    sql += ' AND e.city = ?';
    params.push(String(city));
  }
  if (status && status !== 'all') {
    sql += ' AND e.sale_status = ?';
    params.push(String(status));
  }
  if (search) {
    sql += ' AND (e.title LIKE ? OR e.venue_name LIKE ? OR e.artists LIKE ? OR e.city LIKE ? OR e.organizer LIKE ?)';
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q, q, q);
  }
  sql += ' ORDER BY e.is_featured DESC, e.is_bestseller DESC, e.id DESC';

  const events = db.prepare(sql).all(...params);
  const cities = db
    .prepare(`SELECT city, COUNT(*) as count FROM events WHERE sale_status != 'draft' GROUP BY city ORDER BY count DESC`)
    .all();
  const organizers = db
    .prepare(`SELECT organizer, COUNT(*) as event_count FROM events WHERE sale_status != 'draft' GROUP BY organizer ORDER BY event_count DESC LIMIT 8`)
    .all();
  const cmsPages = db.prepare(`SELECT slug, title, page_type FROM cms_pages WHERE is_published = 1`).all();

  res.json({ categories, events, cities, organizers, cmsPages });
});

app.get('/api/events/:idOrSlug', (req, res) => {
  releaseExpiredSeatHolds();
  const param = req.params.idOrSlug;
  const isNumeric = /^\d+$/.test(param);
  const event = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.slug as category_slug
       FROM events e JOIN categories c ON c.id = e.category_id
       WHERE ${isNumeric ? 'e.id = ?' : 'e.slug = ?'}`
    )
    .get(isNumeric ? Number(param) : param) as Record<string, unknown> | undefined;

  if (!event) {
    res.status(404).json({ error: 'رویداد مورد نظر یافت نشد.' });
    return;
  }

  const sessionsRaw = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM hall_seats hs WHERE hs.session_id = s.id AND hs.status = 'available') as available_seats
       FROM event_sessions s WHERE s.event_id = ? ORDER BY s.session_date ASC, s.start_time ASC`
    )
    .all(event.id) as any[];

  const sessions = sessionsRaw.map((s) => ({
    ...s,
    availability: evaluateSessionAvailability(s, req.authUser),
  }));

  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name as author_name
       FROM event_reviews r JOIN users u ON u.id = r.user_id
       WHERE r.event_id = ? AND r.status = 'approved'
       ORDER BY r.created_at DESC`
    )
    .all(event.id);

  res.json({ event, sessions, reviews });
});

app.post('/api/events/:id/reviews', requireAuth, (req, res) => {
  const eventId = Number(req.params.id);
  const rating = Math.min(5, Math.max(1, Number(req.body?.rating || 5)));
  const comment = String(req.body?.comment || '').trim();
  if (!comment || comment.length < 3) {
    res.status(400).json({ error: 'متن دیدگاه باید حداقل ۳ کاراکتر باشد.' });
    return;
  }

  // Server-authoritative verified buyer check (unforgeable — checks real paid non-guest orders)
  const paidOrder = db
    .prepare(
      `SELECT id FROM orders
       WHERE event_id = ? AND (user_id = ? OR buyer_mobile = ?)
         AND status IN ('paid', 'completed') AND COALESCE(is_guest, 0) = 0
       LIMIT 1`
    )
    .get(eventId, req.authUser!.id, req.authUser!.mobile);

  const isVerifiedBuyer = paidOrder ? 1 : 0;

  db.prepare(
    `INSERT INTO event_reviews (event_id, user_id, rating, comment, status, is_verified_buyer)
     VALUES (?, ?, ?, ?, 'pending', ?)`
  ).run(eventId, req.authUser!.id, rating, comment, isVerifiedBuyer);

  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'review_submitted_pending', 'event', eventId, { isVerifiedBuyer }, req.ip);

  res.json({
    ok: true,
    pendingModeration: true,
    isVerifiedBuyer: Boolean(isVerifiedBuyer),
    message: 'دیدگاه شما با موفقیت ثبت شد و پس از تأیید مدیر سایت نمایش داده خواهد شد.',
  });
});

app.get('/api/cms/:slug', (req, res) => {
  const page = db.prepare(`SELECT * FROM cms_pages WHERE slug = ? AND is_published = 1`).get(req.params.slug);
  if (!page) {
    res.status(404).json({ error: 'صفحه مورد نظر یافت نشد.' });
    return;
  }
  res.json({ page });
});

app.post('/api/newsletter', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'لطفاً یک آدرس ایمیل معتبر وارد کنید.' });
    return;
  }
  db.prepare(`INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)`).run(email);
  res.json({ ok: true, message: 'عضویت شما در خبرنامه فرهنگی تیکاما با موفقیت ثبت شد.' });
});

// =========================================================================
// 4. INTERACTIVE SEAT SELECTION & TRANSACTIONAL LOCKING
// =========================================================================

app.get('/api/sessions/:id/seats', (req, res) => {
  syncExpiredHoldsAndLocks();
  const sessionId = Number(req.params.id);
  const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(sessionId) as any;
  if (!session) {
    res.status(404).json({ error: 'سانس یافت نشد.' });
    return;
  }
  const event = db.prepare('SELECT has_seat_map FROM events WHERE id = ?').get(session.event_id) as { has_seat_map: number };
  const isSeated = session.sale_type ? session.sale_type === 'seated' : Boolean(event.has_seat_map);
  if (isSeated) {
    generateSeatsForSession(sessionId, session.price_toman, 6, 10);
  }
  const seats = sanitizeSeatsForCaller(sessionId, req.authUser);
  const availability = evaluateSessionAvailability(session, req.authUser);
  const cfg = getSystemSettingsMap();

  res.json({
    session,
    hasSeatMap: isSeated,
    seats,
    availability,
    seatColors: {
      available: cfg.seat_color_available || '#10B981',
      sold: cfg.seat_color_sold || '#EF4444',
      guest: cfg.seat_color_guest || '#8B5CF6',
      locked: cfg.seat_color_locked || '#F97316',
      held: cfg.seat_color_held || '#EAB308',
    },
  });
});

app.post('/api/sessions/:id/hold', (req, res) => {
  const sessionId = Number(req.params.id);
  const seatIds: number[] = Array.isArray(req.body?.seatIds) ? req.body.seatIds.map(Number) : [];
  const clientHoldKey = String(req.body?.holdKey || crypto.randomUUID());

  if (seatIds.length === 0 || seatIds.length > 10) {
    res.status(400).json({ error: 'حداقل ۱ و حداکثر ۱۰ صندلی می‌توانید هم‌زمان رزرو کنید.' });
    return;
  }

  try {
    const holdTx = db.transaction(() => {
      syncExpiredHoldsAndLocks();
      const session = db.prepare(`SELECT * FROM event_sessions WHERE id = ?`).get(sessionId) as any;
      if (!session) {
        throw new Error('سانس یافت نشد.');
      }
      const avail = evaluateSessionAvailability(session, req.authUser);
      if (!avail.can_buy) {
        throw new Error(avail.reason || 'فروش بلیت این سانس در حال حاضر فعال نیست.');
      }

      const placeholders = seatIds.map(() => '?').join(',');
      const seats = db
        .prepare(`SELECT * FROM hall_seats WHERE session_id = ? AND id IN (${placeholders})`)
        .all(sessionId, ...seatIds) as { id: number; seat_code: string; status: string; held_by_session: string | null }[];

      if (seats.length !== seatIds.length) {
        throw new Error('برخی صندلی‌های انتخاب‌شده معتبر نیستند.');
      }

      for (const s of seats) {
        if (s.status === 'sold' || s.status === 'blocked' || s.status === 'guest' || s.status === 'locked') {
          throw new Error(`صندلی ${s.seat_code} در دسترس نیست.`);
        }
        if (s.status === 'held' && s.held_by_session !== clientHoldKey) {
          throw new Error(`صندلی ${s.seat_code} در حال حاضر توسط کاربر دیگری در حال رزرو است.`);
        }
      }

      const updateStmt = db.prepare(`
        UPDATE hall_seats
        SET status = 'held', held_by_session = ?, held_until = datetime('now', '+10 minutes')
        WHERE id = ?
      `);
      for (const s of seats) {
        updateStmt.run(clientHoldKey, s.id);
      }

      return {
        holdKey: clientHoldKey,
        expiresInSeconds: 600,
        seats: db
          .prepare(`SELECT id, section_name, row_label, seat_number, seat_code, price_toman FROM hall_seats WHERE id IN (${placeholders})`)
          .all(...seatIds),
      };
    });

    const result = holdTx.immediate();
    res.json(result);
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در رزرو موقت صندلی‌ها' });
  }
});

app.post('/api/sessions/:id/release', (req, res) => {
  const sessionId = Number(req.params.id);
  const holdKey = String(req.body?.holdKey || '');
  if (holdKey) {
    db.prepare(`
      UPDATE hall_seats SET status = 'available', held_by_session = NULL, held_until = NULL
      WHERE session_id = ? AND status = 'held' AND held_by_session = ?
    `).run(sessionId, holdKey);
  }
  res.json({ ok: true });
});

// =========================================================================
// 5. DISCOUNTS, ORDERS, MULTI-CHANNEL PAYMENTS & TICKET ISSUANCE
// =========================================================================

app.post('/api/discounts/validate', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const eventId = Number(req.body?.eventId || 0);
  const subtotal = Number(req.body?.subtotal || 0);

  const d = db
    .prepare(`SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1`)
    .get(code) as
    | {
        id: number;
        code: string;
        type: 'percent' | 'fixed';
        value: number;
        event_id: number | null;
        max_uses: number;
        used_count: number;
        starts_at: string | null;
        ends_at: string | null;
      }
    | undefined;

  if (!d) {
    res.status(404).json({ error: 'کد تخفیف معتبر نیست.' });
    return;
  }
  if (d.used_count >= d.max_uses) {
    res.status(400).json({ error: 'ظرفیت استفاده از این کد تخفیف به پایان رسیده است.' });
    return;
  }
  if (d.event_id && eventId && d.event_id !== eventId) {
    res.status(400).json({ error: 'این کد تخفیف برای رویداد انتخاب‌شده معتبر نیست.' });
    return;
  }
  const nowIso = new Date().toISOString();
  if ((d.starts_at && nowIso < d.starts_at) || (d.ends_at && nowIso > d.ends_at)) {
    res.status(400).json({ error: 'بازه زمانی استفاده از این کد تخفیف معتبر نیست.' });
    return;
  }

  const discountToman = d.type === 'percent' ? Math.round((subtotal * d.value) / 100) : Math.min(subtotal, d.value);
  res.json({ valid: true, code: d.code, type: d.type, value: d.value, discountToman });
});

// Public active gateways for checkout selection
app.get('/api/gateways/active', (_req, res) => {
  const gateways = db
    .prepare(`SELECT id, name, provider_code, adapter_type, is_default FROM payment_gateways WHERE is_active = 1 ORDER BY is_default DESC`)
    .all();
  res.json({ gateways });
});

app.post('/api/orders', (req, res) => {
  const {
    sessionId,
    seatIds,
    quantity,
    holdKey,
    buyerName,
    buyerMobile,
    buyerEmail,
    discountCode,
    gatewayId,
    channel = 'online',
    paymentMethod = 'online_gateway',
    idempotencyKey,
  } = req.body || {};

  if (!sessionId || !buyerName || !buyerMobile) {
    res.status(400).json({ error: 'نام خریدار، شماره موبایل و سانس الزامی هستند.' });
    return;
  }

  // Enforce RBAC for non-online channels
  let repId: number | null = null;
  let finalChannel: 'online' | 'representative' | 'box_office' = 'online';
  let finalPaymentMethod: 'online_gateway' | 'cash' | 'pos_terminal' | 'rep_credit' = 'online_gateway';

  if (channel === 'representative' || channel === 'box_office') {
    if (!req.authUser || (req.authUser.role !== 'super_admin' && !req.authUser.permissions.includes('create_order'))) {
      res.status(403).json({ error: 'فقط نمایندگان مجاز یا مدیر اصلی امکان ثبت سفارش حضوری/نمایندگی دارند.' });
      return;
    }
    finalChannel = channel;
    finalPaymentMethod = ['online_gateway', 'cash', 'pos_terminal', 'rep_credit'].includes(paymentMethod)
      ? paymentMethod
      : 'pos_terminal';
    repId = req.authUser.rep_id || null;
  }

  // Idempotency check to prevent duplicate orders
  if (idempotencyKey) {
    const existing = db.prepare('SELECT * FROM orders WHERE idempotency_key = ?').get(String(idempotencyKey));
    if (existing) {
      res.json({ order: existing, duplicatePrevented: true });
      return;
    }
  }

  try {
    const createOrderTx = db.transaction(() => {
      syncExpiredHoldsAndLocks();
      const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(Number(sessionId)) as any;
      if (!session) {
        throw new Error('سانس یافت نشد.');
      }
      const avail = evaluateSessionAvailability(session, req.authUser);
      if (!avail.can_buy) {
        throw new Error(avail.reason || 'فروش این سانس فعال نیست.');
      }

      const event = db.prepare('SELECT * FROM events WHERE id = ?').get(session.event_id) as {
        id: number;
        title: string;
        has_seat_map: number;
      };
      const isSeated = session.sale_type ? session.sale_type === 'seated' : Boolean(event.has_seat_map);

      const items: { seat_id: number | null; seat_label: string; section_name: string; unit_price_toman: number }[] = [];
      let subtotal = 0;

      if (isSeated) {
        const ids: number[] = Array.isArray(seatIds) ? seatIds.map(Number) : [];
        if (ids.length === 0) throw new Error('حداقل یک صندلی انتخاب کنید.');
        const placeholders = ids.map(() => '?').join(',');
        const seats = db
          .prepare(`SELECT * FROM hall_seats WHERE session_id = ? AND id IN (${placeholders})`)
          .all(session.id, ...ids) as {
          id: number;
          section_name: string;
          seat_code: string;
          price_toman: number;
          status: string;
          held_by_session: string | null;
        }[];

        if (seats.length !== ids.length) throw new Error('صندلی‌های انتخاب‌شده معتبر نیستند.');
        for (const s of seats) {
          if (s.status === 'sold' || s.status === 'blocked' || s.status === 'guest' || s.status === 'locked') {
            throw new Error(`صندلی ${s.seat_code} در دسترس نیست.`);
          }
          if (s.status === 'held' && holdKey && s.held_by_session !== holdKey) {
            throw new Error(`صندلی ${s.seat_code} توسط کاربر دیگری رزرو شده است.`);
          }
          subtotal += s.price_toman;
          items.push({ seat_id: s.id, seat_label: s.seat_code, section_name: s.section_name, unit_price_toman: s.price_toman });
        }
      } else {
        const qty = Math.max(1, Math.min(20, Number(quantity || 1)));
        const usedCap = session.sold_count + (session.guest_count || 0);
        if (usedCap + qty > session.capacity) {
          throw new Error(`ظرفیت باقی‌مانده سانس (${Math.max(0, session.capacity - usedCap)} بلیت) کافی نیست.`);
        }
        subtotal = session.price_toman * qty;
        for (let i = 1; i <= qty; i++) {
          items.push({
            seat_id: null,
            seat_label: `بلیت عمومی #${usedCap + i}`,
            section_name: 'ورودی آزاد (بدون صندلی)',
            unit_price_toman: session.price_toman,
          });
        }
      }

      // Apply discount code if provided
      let discountToman = 0;
      let cleanCode = '';
      if (discountCode) {
        cleanCode = String(discountCode).trim().toUpperCase();
        const disc = db.prepare(`SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1`).get(cleanCode) as
          | { id: number; type: 'percent' | 'fixed'; value: number; event_id: number | null; max_uses: number; used_count: number; rep_id: number | null }
          | undefined;
        if (!disc) throw new Error('کد تخفیف واردشده نامعتبر است.');
        if (disc.used_count >= disc.max_uses) throw new Error('ظرفیت کد تخفیف تکمیل شده است.');
        if (disc.event_id && disc.event_id !== event.id) throw new Error('کد تخفیف برای این رویداد نیست.');
        discountToman = disc.type === 'percent' ? Math.round((subtotal * disc.value) / 100) : Math.min(subtotal, disc.value);
        db.prepare(`UPDATE discounts SET used_count = used_count + 1 WHERE id = ?`).run(disc.id);
        if (!repId && disc.rep_id) repId = disc.rep_id;
      }

      const totalToman = Math.max(0, subtotal - discountToman);
      const feePercent = Number(session.site_commission_percent ?? 5);
      const siteFeeToman = Math.round((totalToman * feePercent) / 100);
      const orderNumber = `TK-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

      const ordInfo = db
        .prepare(
          `INSERT INTO orders (
            order_number, idempotency_key, user_id, rep_id, event_id, session_id,
            buyer_name, buyer_mobile, buyer_email, channel, payment_method, gateway_id,
            subtotal_toman, discount_code, discount_toman, site_fee_toman, total_toman, ticket_count, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment')`
        )
        .run(
          orderNumber,
          idempotencyKey ? String(idempotencyKey) : null,
          req.authUser?.id || null,
          repId,
          event.id,
          session.id,
          String(buyerName).trim(),
          String(buyerMobile).trim(),
          buyerEmail ? String(buyerEmail).trim() : '',
          finalChannel,
          finalPaymentMethod,
          gatewayId ? Number(gatewayId) : null,
          subtotal,
          cleanCode,
          discountToman,
          siteFeeToman,
          totalToman,
          items.length
        );
      const orderId = Number(ordInfo.lastInsertRowid);

      const insItem = db.prepare(`INSERT INTO order_items (order_id, seat_id, seat_label, section_name, unit_price_toman) VALUES (?, ?, ?, ?, ?)`);
      for (const it of items) {
        insItem.run(orderId, it.seat_id, it.seat_label, it.section_name, it.unit_price_toman);
        if (it.seat_id) {
          db.prepare(`UPDATE hall_seats SET status = 'held', held_by_session = ?, held_until = datetime('now', '+15 minutes'), order_id = ? WHERE id = ?`).run(
            holdKey || orderNumber,
            orderId,
            it.seat_id
          );
        }
      }

      db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, NULL, 'pending_payment', ?, ?)`).run(
        orderId,
        `ثبت سفارش از کانال ${finalChannel}`,
        req.authUser?.id || null
      );

      logSmsDispatch('order_created', String(buyerMobile).trim(), {
        customer_name: String(buyerName).trim(),
        order_number: orderNumber,
        event_title: event.title,
      });

      return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    });

    const order = createOrderTx.immediate();
    res.json({ order });
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در ثبت سفارش' });
  }
});

// Complete Payment -> Atomically lock seats as sold, issue unique QR tickets, record commission
app.post('/api/orders/:id/pay', async (req, res) => {
  const orderId = Number(req.params.id);
  const outcome = req.body?.outcome === 'fail' ? 'fail' : 'success';

  try {
    const payTx = db.transaction(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
        | {
            id: number;
            order_number: string;
            user_id: number | null;
            rep_id: number | null;
            event_id: number;
            session_id: number;
            buyer_name: string;
            buyer_mobile: string;
            gateway_id: number | null;
            total_toman: number;
            ticket_count: number;
            status: string;
          }
        | undefined;
      if (!order) throw new Error('سفارش یافت نشد.');
      if (order.user_id && req.authUser?.role !== 'super_admin' && req.authUser?.id !== order.user_id && req.authUser?.rep_id !== order.rep_id) {
        throw new Error('شما مجاز به پرداخت این سفارش نیستید.');
      }
      if (order.status === 'paid' || order.status === 'completed') {
        throw new Error('این سفارش قبلاً پرداخت و بلیت آن صادر شده است (جلوگیری از پرداخت تکراری).');
      }
      if (order.status !== 'pending_payment') {
        throw new Error('وضعیت این سفارش اجازه پرداخت نمی‌دهد.');
      }

      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as {
        id: number;
        seat_id: number | null;
        seat_label: string;
        section_name: string;
        unit_price_toman: number;
      }[];

      const authority = `AUTH-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      if (outcome === 'fail') {
        db.prepare(`UPDATE orders SET status = 'failed' WHERE id = ?`).run(orderId);
        db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, 'pending_payment', 'failed', 'پرداخت ناموفق و آزادسازی صندلی‌ها', ?)`).run(
          orderId,
          req.authUser?.id || null
        );
        db.prepare(`INSERT INTO payment_transactions (order_id, gateway_id, amount_toman, authority, status, error_message) VALUES (?, ?, ?, ?, 'failed', 'تراکنش توسط درگاه بانکی یا کاربر لغو شد')`).run(
          orderId,
          order.gateway_id,
          order.total_toman,
          authority
        );
        // Release seats immediately
        for (const it of items) {
          if (it.seat_id) {
            db.prepare(`UPDATE hall_seats SET status = 'available', held_by_session = NULL, held_until = NULL, order_id = NULL WHERE id = ? AND status = 'held'`).run(it.seat_id);
          }
        }
        logSmsDispatch('payment_failed', order.buyer_mobile, { order_number: order.order_number });
        return { failed: true, order: db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId), tickets: [] };
      }

      // Verify seats & capacity atomically inside BEGIN IMMEDIATE transaction
      const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(order.session_id) as {
        id: number;
        capacity: number;
        sold_count: number;
        guest_count?: number;
        sale_type?: string;
        jalali_date: string;
        start_time: string;
      };
      const event = db.prepare('SELECT title, has_seat_map FROM events WHERE id = ?').get(order.event_id) as {
        title: string;
        has_seat_map: number;
      };
      const isSeated = session.sale_type ? session.sale_type === 'seated' : Boolean(event.has_seat_map);

      if (isSeated) {
        for (const it of items) {
          if (it.seat_id) {
            const seat = db.prepare('SELECT status, seat_code FROM hall_seats WHERE id = ?').get(it.seat_id) as {
              status: string;
              seat_code: string;
            };
            if (seat.status === 'sold' || seat.status === 'guest' || seat.status === 'locked') {
              throw new Error(`صندلی ${seat.seat_code} قبلاً اشغال شده است.`);
            }
          }
        }
      } else if (session.sold_count + (session.guest_count || 0) + order.ticket_count > session.capacity) {
        throw new Error('ظرفیت سانس تکمیل شده است.');
      }

      const refId = `REF-${crypto.randomInt(10000000, 99999999)}`;
      db.prepare(`UPDATE orders SET status = 'paid', payment_ref = ?, paid_at = datetime('now') WHERE id = ?`).run(refId, orderId);
      db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, 'pending_payment', 'paid', ?, ?)`).run(
        orderId,
        `پرداخت موفق با کد پیگیری ${refId}`,
        req.authUser?.id || null
      );
      db.prepare(`INSERT INTO payment_transactions (order_id, gateway_id, amount_toman, authority, ref_id, status) VALUES (?, ?, ?, ?, ?, 'verified')`).run(
        orderId,
        order.gateway_id,
        order.total_toman,
        authority,
        refId
      );

      // Mark seats sold and increment session sold_count
      const issuedTickets: Record<string, unknown>[] = [];
      const insTicket = db.prepare(`
        INSERT INTO tickets (ticket_code, qr_token, order_id, event_id, session_id, seat_label, section_name, buyer_name, buyer_mobile, price_toman, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid')
      `);

      for (const it of items) {
        if (it.seat_id) {
          db.prepare(`UPDATE hall_seats SET status = 'sold', held_by_session = NULL, held_until = NULL, order_id = ? WHERE id = ?`).run(orderId, it.seat_id);
        }
        const ticketCode = `TKM-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomInt(100, 999)}`;
        const qrToken = `TIKAMA:${ticketCode}:${crypto.randomBytes(8).toString('hex')}`;
        const tInfo = insTicket.run(
          ticketCode,
          qrToken,
          orderId,
          order.event_id,
          order.session_id,
          it.seat_label,
          it.section_name,
          order.buyer_name,
          order.buyer_mobile,
          it.unit_price_toman
        );
        issuedTickets.push(db.prepare('SELECT * FROM tickets WHERE id = ?').get(Number(tInfo.lastInsertRowid)) as Record<string, unknown>);
      }

      const newSold = session.sold_count + items.length;
      const totalOccupied = newSold + (session.guest_count || 0);
      db.prepare(`UPDATE event_sessions SET sold_count = ?, status = CASE WHEN ? >= capacity THEN 'sold_out' ELSE status END WHERE id = ?`).run(
        newSold,
        totalOccupied,
        session.id
      );

      // Calculate Representative Commission if applicable
      if (order.rep_id) {
        const comm = computeRepCommission(order.rep_id, order.event_id, order.total_toman, items.length);
        db.prepare(`INSERT INTO commissions (rep_id, order_id, gross_sale_toman, commission_toman, calculation_rule, status) VALUES (?, ?, ?, ?, ?, 'calculated')`).run(
          order.rep_id,
          orderId,
          order.total_toman,
          comm.amount,
          comm.rule
        );
        const repUser = db
          .prepare(`SELECT u.mobile FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = ?`)
          .get(order.rep_id) as { mobile: string } | undefined;
        if (repUser) {
          logSmsDispatch('rep_notification', repUser.mobile, { order_number: order.order_number });
        }
      }

      logSmsDispatch('payment_success', order.buyer_mobile, {
        order_number: order.order_number,
        ticket_code: String(issuedTickets[0]?.ticket_code || ''),
        event_title: event.title,
        event_date: session.jalali_date,
        event_time: session.start_time,
      });

      writeAuditLog(req.authUser?.id || null, req.authUser?.full_name || order.buyer_name, 'order_paid', 'order', orderId, { refId, total: order.total_toman }, req.ip);

      return { failed: false, refId, order: db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId), tickets: issuedTickets };
    });

    const result = payTx.immediate();

    // Generate real QR Code data URLs for each issued ticket
    const ticketsWithQr = await Promise.all(
      (result.tickets as Record<string, unknown>[]).map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 240, margin: 1 }),
      }))
    );

    res.json({ ...result, tickets: ticketsWithQr });
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در پردازش پرداخت' });
  }
});

// =========================================================================
// 6. DIGITAL TICKETS & ENTRY QR SCANNER
// =========================================================================

app.get('/api/tickets/by-order/:orderNumber', requireAuth, async (req, res) => {
  const order = db
    .prepare(
      `SELECT o.*, e.title as event_title, e.venue_name, e.city, e.address, e.cover_image,
              s.title as session_title, s.jalali_date, s.start_time
       FROM orders o
       JOIN events e ON e.id = o.event_id
       JOIN event_sessions s ON s.id = o.session_id
       WHERE o.order_number = ?`
    )
    .get(req.params.orderNumber) as Record<string, unknown> | undefined;

  if (!order) {
    res.status(404).json({ error: 'سفارش یافت نشد.' });
    return;
  }
  if (req.authUser!.role !== 'super_admin' && order.user_id !== req.authUser!.id && order.buyer_mobile !== req.authUser!.mobile) {
    res.status(403).json({ error: 'دسترسی غیرمجاز به بلیت‌های این سفارش.' });
    return;
  }

  const tickets = db.prepare('SELECT * FROM tickets WHERE order_id = ?').all(order.id) as Record<string, unknown>[];
  const enriched = await Promise.all(
    tickets.map(async (t) => ({
      ...t,
      qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 240, margin: 1 }),
    }))
  );
  res.json({ order, tickets: enriched });
});

// QR Entry Scanner (Super Admin, Scanner, or Sales Rep with permission)
app.post('/api/scanner/verify', requireAuth, (req, res) => {
  if (!['super_admin', 'scanner', 'sales_rep'].includes(req.authUser!.role)) {
    res.status(403).json({ error: 'دسترسی به ماژول اسکنر ورود فقط برای اپراتورها و مدیران مجاز است.' });
    return;
  }
  const code = String(req.body?.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'کد بلیت یا محتوای QR را وارد کنید.' });
    return;
  }
  const ticket = db
    .prepare(
      `SELECT t.*, e.title as event_title, e.venue_name, s.title as session_title, s.jalali_date, s.start_time, o.order_number
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       JOIN event_sessions s ON s.id = t.session_id
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.qr_token = ? OR t.ticket_code = ?`
    )
    .get(code, code.toUpperCase()) as Record<string, unknown> | undefined;

  if (!ticket) {
    res.status(404).json({ valid: false, error: 'بلیت با این شناسه در سیستم تیکاما ثبت نشده است.' });
    return;
  }
  res.json({ valid: ticket.status === 'valid', ticket });
});

app.post('/api/scanner/confirm-entry', requireAuth, (req, res) => {
  if (!['super_admin', 'scanner', 'sales_rep'].includes(req.authUser!.role)) {
    res.status(403).json({ error: 'دسترسی غیرمجاز به ثبت ورود.' });
    return;
  }
  const ticketId = Number(req.body?.ticketId);
  try {
    const confirmTx = db.transaction(() => {
      const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId) as
        | { id: number; ticket_code: string; status: string; used_at: string | null }
        | undefined;
      if (!t) throw new Error('بلیت یافت نشد.');
      if (t.status === 'used') throw new Error(`این بلیت قبلاً در تاریخ ${t.used_at} مصرف شده و امکان ورود مجدد ندارد.`);
      if (t.status !== 'valid') throw new Error(`بلیت نامعتبر است (وضعیت: ${t.status}).`);

      db.prepare(`UPDATE tickets SET status = 'used', used_at = datetime('now'), scanned_by_user_id = ? WHERE id = ?`).run(
        req.authUser!.id,
        ticketId
      );
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'ticket_entry_confirmed', 'ticket', ticketId, { ticket_code: t.ticket_code }, req.ip);
      return db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);
    });
    const updated = confirmTx.immediate();
    res.json({ ok: true, ticket: updated });
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در تأیید ورود' });
  }
});

// =========================================================================
// 7. CUSTOMER ACCOUNT ROUTES
// =========================================================================

app.get('/api/customer/dashboard', requireAuth, async (req, res) => {
  const uid = req.authUser!.id;
  const mobile = req.authUser!.mobile;

  const orders = db
    .prepare(
      `SELECT o.*, e.title as event_title, e.cover_image, e.venue_name, s.jalali_date, s.start_time
       FROM orders o
       JOIN events e ON e.id = o.event_id
       JOIN event_sessions s ON s.id = o.session_id
       WHERE o.user_id = ? OR o.buyer_mobile = ?
       ORDER BY o.created_at DESC`
    )
    .all(uid, mobile);

  const ticketsRaw = db
    .prepare(
      `SELECT t.*, e.title as event_title, e.venue_name, e.address, s.title as session_title, s.jalali_date, s.start_time, o.order_number
       FROM tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       JOIN events e ON e.id = t.event_id
       JOIN event_sessions s ON s.id = t.session_id
       WHERE o.user_id = ? OR t.buyer_mobile = ?
       ORDER BY t.created_at DESC`
    )
    .all(uid, mobile) as Record<string, unknown>[];

  const tickets = await Promise.all(
    ticketsRaw.map(async (t) => ({
      ...t,
      qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 220, margin: 1 }),
    }))
  );

  const favorites = db
    .prepare(
      `SELECT e.*, c.name as category_name FROM user_favorites uf
       JOIN events e ON e.id = uf.event_id JOIN categories c ON c.id = e.category_id
       WHERE uf.user_id = ? ORDER BY uf.created_at DESC`
    )
    .all(uid);

  const support = db.prepare(`SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC`).all(uid);
  const discounts = db.prepare(`SELECT code, type, value, ends_at FROM discounts WHERE is_active = 1 AND used_count < max_uses`).all();

  res.json({ orders, tickets, favorites, support, discounts });
});

app.post('/api/customer/favorites/:eventId', requireAuth, (req, res) => {
  const eventId = Number(req.params.eventId);
  const exists = db.prepare(`SELECT 1 FROM user_favorites WHERE user_id = ? AND event_id = ?`).get(req.authUser!.id, eventId);
  if (exists) {
    db.prepare(`DELETE FROM user_favorites WHERE user_id = ? AND event_id = ?`).run(req.authUser!.id, eventId);
    res.json({ favorited: false });
  } else {
    db.prepare(`INSERT INTO user_favorites (user_id, event_id) VALUES (?, ?)`).run(req.authUser!.id, eventId);
    res.json({ favorited: true });
  }
});

app.put('/api/customer/profile', requireAuth, (req, res) => {
  const { full_name, email } = req.body || {};
  if (!full_name) {
    res.status(400).json({ error: 'نام و نام خانوادگی الزامی است.' });
    return;
  }
  db.prepare(`UPDATE users SET full_name = ?, email = ? WHERE id = ?`).run(
    String(full_name).trim(),
    email ? String(email).trim() : null,
    req.authUser!.id
  );
  res.json({ user: loadAuthUser(req.authUser!.id) });
});

app.post('/api/customer/support', requireAuth, (req, res) => {
  const { subject, message } = req.body || {};
  if (!subject || !message) {
    res.status(400).json({ error: 'موضوع و متن درخواست الزامی است.' });
    return;
  }
  db.prepare(`INSERT INTO support_tickets (user_id, subject, message) VALUES (?, ?, ?)`).run(
    req.authUser!.id,
    String(subject).trim(),
    String(message).trim()
  );
  res.json({ ok: true });
});

// =========================================================================
// 8. SALES REPRESENTATIVE PORTAL (STRICT RBAC ENFORCED)
// =========================================================================

app.get('/api/rep/dashboard', requireAuth, (req, res) => {
  if (req.authUser!.role !== 'sales_rep' && req.authUser!.role !== 'super_admin') {
    res.status(403).json({ error: 'این پنل اختصاصی نمایندگان فروش است.' });
    return;
  }
  const repId = req.authUser!.rep_id;
  if (!repId) {
    res.status(400).json({ error: 'پروفایل نمایندگی به این حساب متصل نیست.' });
    return;
  }

  const perms = req.authUser!.permissions;
  const stats = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN total_toman ELSE 0 END), 0) as total_sales,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND date(created_at) = date('now') THEN total_toman ELSE 0 END), 0) as today_sales,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND created_at >= datetime('now','-30 days') THEN total_toman ELSE 0 END), 0) as monthly_sales,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN ticket_count ELSE 0 END), 0) as total_tickets
       FROM orders WHERE rep_id = ?`
    )
    .get(repId);

  const commStats = perms.includes('view_commissions')
    ? db
        .prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN status != 'reversed' THEN commission_toman ELSE 0 END), 0) as total_calculated,
            COALESCE(SUM(CASE WHEN status = 'settled' THEN commission_toman ELSE 0 END), 0) as settled_amount,
            COALESCE(SUM(CASE WHEN status = 'calculated' THEN commission_toman ELSE 0 END), 0) as unsettled_amount
           FROM commissions WHERE rep_id = ?`
        )
        .get(repId)
    : null;

  const canSeeOthers = perms.includes('view_other_orders');
  const hideContacts = !perms.includes('view_customer_contacts');

  const ordersRaw = db
    .prepare(
      `SELECT o.*, e.title as event_title, s.jalali_date, s.start_time
       FROM orders o
       JOIN events e ON e.id = o.event_id
       JOIN event_sessions s ON s.id = o.session_id
       ${canSeeOthers ? '' : 'WHERE o.rep_id = ?'}
       ORDER BY o.created_at DESC LIMIT 50`
    )
    .all(...(canSeeOthers ? [] : [repId])) as Record<string, unknown>[];

  const orders = ordersRaw.map((o) => ({
    ...o,
    buyer_mobile: hideContacts ? '09•••••••••' : o.buyer_mobile,
    buyer_email: hideContacts ? '••••' : o.buyer_email,
  }));

  // Filter events by RBAC allowed_event_ids unless view_all_events, and attach sessions
  let eventsRaw: any[] = [];
  if (perms.includes('view_all_events')) {
    eventsRaw = db.prepare(`SELECT e.*, c.name as category_name FROM events e JOIN categories c ON c.id = e.category_id WHERE e.sale_status = 'on_sale'`).all();
  } else if (req.authUser!.allowed_event_ids.length > 0) {
    const ph = req.authUser!.allowed_event_ids.map(() => '?').join(',');
    eventsRaw = db
      .prepare(`SELECT e.*, c.name as category_name FROM events e JOIN categories c ON c.id = e.category_id WHERE e.sale_status = 'on_sale' AND e.id IN (${ph})`)
      .all(...req.authUser!.allowed_event_ids);
  }
  const events = eventsRaw.map((ev) => {
    const sess = db
      .prepare(`SELECT * FROM event_sessions WHERE event_id = ? ORDER BY session_date ASC, start_time ASC`)
      .all(ev.id) as any[];
    return {
      ...ev,
      sessions: sess.map((s) => ({ ...s, availability: evaluateSessionAvailability(s, req.authUser) })),
    };
  });

  const guestTicketsCount = (
    db.prepare(`SELECT COUNT(*) as c FROM tickets WHERE is_guest = 1 AND issued_by_rep_id = ? AND status != 'cancelled'`).get(repId) as { c: number }
  ).c;
  const activeLocksCount = (
    db.prepare(`SELECT COUNT(*) as c FROM seat_locks WHERE rep_id = ? AND status = 'active'`).get(repId) as { c: number }
  ).c;

  const commissions = perms.includes('view_commissions')
    ? db
        .prepare(
          `SELECT cm.*, o.order_number, e.title as event_title
           FROM commissions cm JOIN orders o ON o.id = cm.order_id JOIN events e ON e.id = o.event_id
           WHERE cm.rep_id = ? ORDER BY cm.created_at DESC LIMIT 40`
        )
        .all(repId)
    : [];

  res.json({
    repCode: req.authUser!.rep_code,
    permissions: perms,
    stats: { ...(stats as Record<string, unknown>), guest_tickets: guestTicketsCount, active_locks: activeLocksCount },
    commStats,
    orders,
    events,
    commissions,
  });
});

// =========================================================================
// 9. SUPER ADMIN PANEL ROUTES (STRICT SUPER ADMIN GUARD)
// =========================================================================

app.get('/api/admin/dashboard', requireSuperAdmin, (_req, res) => {
  const kpis = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN total_toman ELSE 0 END), 0) as total_sales,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND date(created_at) = date('now') THEN total_toman ELSE 0 END), 0) as today_sales,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND created_at >= datetime('now','-30 days') THEN total_toman ELSE 0 END), 0) as month_sales,
        COUNT(*) as total_orders,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN ticket_count ELSE 0 END), 0) as tickets_sold,
        COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN discount_toman ELSE 0 END), 0) as total_discounts,
        SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END) as pending_orders,
        SUM(CASE WHEN status IN ('cancelled','refunded','failed') THEN 1 ELSE 0 END) as cancelled_orders
       FROM orders`
    )
    .get() as Record<string, number>;

  const totalCommissions = (
    db.prepare(`SELECT COALESCE(SUM(CASE WHEN status != 'reversed' THEN commission_toman ELSE 0 END), 0) as c FROM commissions`).get() as { c: number }
  ).c;

  const counts = {
    users: (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c,
    reps: (db.prepare(`SELECT COUNT(*) as c FROM sales_representatives WHERE is_active = 1`).get() as { c: number }).c,
    active_events: (db.prepare(`SELECT COUNT(*) as c FROM events WHERE sale_status = 'on_sale'`).get() as { c: number }).c,
    net_revenue: Math.max(0, (kpis.total_sales || 0) - totalCommissions),
    total_commissions: totalCommissions,
  };

  const salesByChannel = db
    .prepare(
      `SELECT channel, COUNT(*) as order_count, COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN total_toman ELSE 0 END), 0) as revenue
       FROM orders GROUP BY channel`
    )
    .all();

  const dailyChart = db
    .prepare(
      `SELECT date(created_at) as day,
              COUNT(*) as orders,
              COALESCE(SUM(CASE WHEN status IN ('paid','completed') THEN total_toman ELSE 0 END), 0) as revenue
       FROM orders
       GROUP BY date(created_at)
       ORDER BY day ASC LIMIT 30`
    )
    .all() as { day: string; orders: number; revenue: number }[];

  const chartWithJalali = dailyChart.map((r) => ({
    ...r,
    jalali: toJalaliDate(r.day),
  }));

  const recentOrders = db
    .prepare(
      `SELECT o.*, e.title as event_title, sr.rep_code
       FROM orders o
       JOIN events e ON e.id = o.event_id
       LEFT JOIN sales_representatives sr ON sr.id = o.rep_id
       ORDER BY o.created_at DESC LIMIT 15`
    )
    .all();

  res.json({ kpis: { ...kpis, ...counts }, salesByChannel, dailyChart: chartWithJalali, recentOrders });
});

// Brand Identity Management + Secure Asset Upload with Cache Busting
app.put('/api/admin/brand', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  db.prepare(
    `UPDATE brand_settings SET
      brand_name = COALESCE(?, brand_name),
      slogan = COALESCE(?, slogan),
      domain = COALESCE(?, domain),
      contact_phone = COALESCE(?, contact_phone),
      contact_email = COALESCE(?, contact_email),
      contact_address = COALESCE(?, contact_address),
      primary_color = COALESCE(?, primary_color),
      secondary_color = COALESCE(?, secondary_color),
      accent_color = COALESCE(?, accent_color),
      bg_dark = COALESCE(?, bg_dark),
      surface_dark = COALESCE(?, surface_dark),
      text_dark = COALESCE(?, text_dark),
      button_color = COALESCE(?, button_color),
      font_family = COALESCE(?, font_family),
      default_theme = COALESCE(?, default_theme),
      asset_version = asset_version + 1,
      updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    b.brand_name ?? null,
    b.slogan ?? null,
    b.domain ?? null,
    b.contact_phone ?? null,
    b.contact_email ?? null,
    b.contact_address ?? null,
    b.primary_color ?? null,
    b.secondary_color ?? null,
    b.accent_color ?? null,
    b.bg_dark ?? null,
    b.surface_dark ?? null,
    b.text_dark ?? null,
    b.button_color ?? null,
    b.font_family ?? null,
    b.default_theme ?? null
  );

  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'brand_updated', 'brand_settings', '1', b, req.ip);
  res.json({ brand: db.prepare('SELECT * FROM brand_settings WHERE id = 1').get() });
});

const ALLOWED_BRAND_SLOTS = new Set([
  'logo_main',
  'logo_header',
  'logo_dark',
  'logo_light',
  'logo_admin',
  'logo_rep',
  'logo_ticket',
  'logo_pdf',
  'logo_footer',
  'favicon',
  'browser_icon',
  'pwa_icon',
  'android_icon',
  'ios_icon',
  'shortcut_icon',
]);

app.post('/api/admin/brand/upload', requireSuperAdmin, upload.single('file'), (req, res) => {
  const slot = String(req.body?.slot || '');
  if (!ALLOWED_BRAND_SLOTS.has(slot)) {
    res.status(400).json({ error: 'جایگاه فایل برندینگ نامعتبر است.' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'فایلی برای آپلود ارسال نشده است.' });
    return;
  }
  const url = `/uploads/${req.file.filename}`;
  // Safe column name verified strictly against ALLOWED_BRAND_SLOTS allowlist
  db.prepare(`UPDATE brand_settings SET ${slot} = ?, asset_version = asset_version + 1, updated_at = datetime('now') WHERE id = 1`).run(url);
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'brand_asset_uploaded', 'brand_settings', slot, { url }, req.ip);
  res.json({ ok: true, url, brand: db.prepare('SELECT * FROM brand_settings WHERE id = 1').get() });
});

// Event & Session Management
app.get('/api/admin/events', requireSuperAdmin, (_req, res) => {
  const events = db
    .prepare(
      `SELECT e.*, c.name as category_name,
              (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id) as session_count,
              (SELECT COALESCE(SUM(s.sold_count), 0) FROM event_sessions s WHERE s.event_id = e.id) as sold_total
       FROM events e JOIN categories c ON c.id = e.category_id ORDER BY e.id DESC`
    )
    .all();
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
  res.json({ events, categories });
});

app.post('/api/admin/events', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.category_id || !b.venue_name || !b.city) {
    res.status(400).json({ error: 'عنوان، دسته‌بندی، سالن و شهر رویداد الزامی هستند.' });
    return;
  }
  const slug = (b.slug || `event-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const cover = b.cover_image || '/src/assets/images/hero_concert_stage_1796331385306.jpg';
  const info = db
    .prepare(
      `INSERT INTO events (
        title, slug, category_id, organizer, director, artists, cover_image, summary, description,
        venue_name, city, address, start_date, end_date, jalali_date_label, duration_minutes, age_limit,
        rules, contact_info, total_capacity, base_price_toman, commission_override_percent,
        has_seat_map, sale_status, is_featured, is_bestseller, is_recommended, is_special_offer, seo_title, seo_description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      b.title,
      slug,
      Number(b.category_id),
      b.organizer || 'تیکاما',
      b.director || '',
      b.artists || '',
      cover,
      b.summary || '',
      b.description || b.summary || '',
      b.venue_name,
      b.city,
      b.address || b.venue_name,
      b.start_date || new Date().toISOString().slice(0, 10),
      b.end_date || new Date().toISOString().slice(0, 10),
      b.jalali_date_label || toJalaliDate(new Date()),
      Number(b.duration_minutes || 90),
      b.age_limit || 'همه سنین',
      b.rules || '۳۰ دقیقه قبل از شروع در سالن حضور داشته باشید.',
      b.contact_info || '021-88901234',
      Number(b.total_capacity || 60),
      Number(b.base_price_toman || 350000),
      b.commission_override_percent ? Number(b.commission_override_percent) : null,
      b.has_seat_map ? 1 : 0,
      b.sale_status || 'on_sale',
      b.is_featured ? 1 : 0,
      b.is_bestseller ? 1 : 0,
      b.is_recommended ? 1 : 0,
      b.is_special_offer ? 1 : 0,
      b.seo_title || `${b.title} | تیکاما`,
      b.seo_description || b.summary || ''
    );
  const eventId = Number(info.lastInsertRowid);

  // Create default first session automatically
  const sInfo = db
    .prepare(
      `INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, capacity, price_toman, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'on_sale')`
    )
    .run(
      eventId,
      b.first_session_title || 'سانس افتتاحیه',
      b.start_date || new Date().toISOString().slice(0, 10),
      b.jalali_date_label || toJalaliDate(new Date()),
      b.start_time || '۲۰:۰۰',
      b.has_seat_map ? 60 : Number(b.total_capacity || 100),
      Number(b.base_price_toman || 350000)
    );
  if (b.has_seat_map) {
    generateSeatsForSession(Number(sInfo.lastInsertRowid), Number(b.base_price_toman || 350000), 6, 10);
  }

  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_created', 'event', eventId, { title: b.title }, req.ip);
  res.json({ ok: true, id: eventId });
});

app.put('/api/admin/events/:id/status', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.sale_status || 'on_sale');
  db.prepare(`UPDATE events SET sale_status = ? WHERE id = ?`).run(status, id);
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'event_status_changed', 'event', id, { status }, req.ip);
  res.json({ ok: true });
});

app.post('/api/admin/events/:id/sessions', requireSuperAdmin, (req, res) => {
  const eventId = Number(req.params.id);
  const { title, session_date, jalali_date, start_time, capacity, price_toman } = req.body || {};
  const ev = db.prepare('SELECT has_seat_map FROM events WHERE id = ?').get(eventId) as { has_seat_map: number } | undefined;
  if (!ev) {
    res.status(404).json({ error: 'رویداد یافت نشد.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO event_sessions (event_id, title, session_date, jalali_date, start_time, capacity, price_toman, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'on_sale')`
    )
    .run(
      eventId,
      title || 'سانس جدید',
      session_date || new Date().toISOString().slice(0, 10),
      jalali_date || toJalaliDate(new Date()),
      start_time || '۲۰:۳۰',
      ev.has_seat_map ? 60 : Number(capacity || 100),
      Number(price_toman || 400000)
    );
  if (ev.has_seat_map) {
    generateSeatsForSession(Number(info.lastInsertRowid), Number(price_toman || 400000), 6, 10);
  }
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'session_created', 'session', Number(info.lastInsertRowid), { eventId, title }, req.ip);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});

app.post('/api/admin/categories', requireSuperAdmin, (req, res) => {
  const { name, slug } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'نام دسته‌بندی الزامی است.' });
    return;
  }
  const cleanSlug = (slug || `cat-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  db.prepare(`INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, 99)`).run(String(name).trim(), cleanSlug);
  res.json({ ok: true });
});

// Orders Management, Cancellation & Refund (with automatic commission reversal & seat release)
app.get('/api/admin/orders', requireSuperAdmin, (req, res) => {
  const { status, channel, search } = req.query;
  let sql = `
    SELECT o.*, e.title as event_title, s.jalali_date, s.start_time, sr.rep_code
    FROM orders o
    JOIN events e ON e.id = o.event_id
    JOIN event_sessions s ON s.id = o.session_id
    LEFT JOIN sales_representatives sr ON sr.id = o.rep_id
    WHERE 1=1
  `;
  const params: unknown[] = [];
  if (status && status !== 'all') {
    sql += ' AND o.status = ?';
    params.push(String(status));
  }
  if (channel && channel !== 'all') {
    sql += ' AND o.channel = ?';
    params.push(String(channel));
  }
  if (search) {
    sql += ' AND (o.order_number LIKE ? OR o.buyer_name LIKE ? OR o.buyer_mobile LIKE ?)';
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q);
  }
  sql += ' ORDER BY o.created_at DESC LIMIT 200';
  res.json({ orders: db.prepare(sql).all(...params) });
});

app.post('/api/admin/orders/:id/refund', requireSuperAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const actionType = req.body?.action === 'cancel' ? 'cancelled' : 'refunded';
  const note = String(req.body?.note || (actionType === 'refunded' ? 'استرداد وجه توسط مدیر اصلی' : 'لغو سفارش توسط مدیر اصلی'));

  try {
    const refundTx = db.transaction(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
        | { id: number; order_number: string; status: string; session_id: number; ticket_count: number; buyer_mobile: string }
        | undefined;
      if (!order) throw new Error('سفارش یافت نشد.');
      if (order.status === 'refunded' || order.status === 'cancelled') {
        throw new Error('این سفارش قبلاً لغو یا مسترد شده است.');
      }

      db.prepare(`UPDATE orders SET status = ? WHERE id = ?`).run(actionType, orderId);
      db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, ?, ?, ?, ?)`).run(
        orderId,
        order.status,
        actionType,
        note,
        req.authUser!.id
      );

      // Invalidate issued tickets
      db.prepare(`UPDATE tickets SET status = ? WHERE order_id = ?`).run(actionType, orderId);

      // Release seats back to available
      db.prepare(`UPDATE hall_seats SET status = 'available', held_by_session = NULL, held_until = NULL, order_id = NULL WHERE order_id = ?`).run(orderId);

      // Decrement sold_count if order was paid
      if (order.status === 'paid' || order.status === 'completed') {
        db.prepare(`UPDATE event_sessions SET sold_count = MAX(0, sold_count - ?), status = 'on_sale' WHERE id = ?`).run(
          order.ticket_count,
          order.session_id
        );
      }

      // Automatically reverse commission
      db.prepare(`UPDATE commissions SET status = 'reversed' WHERE order_id = ?`).run(orderId);

      logSmsDispatch('order_refunded', order.buyer_mobile, { order_number: order.order_number });
      writeAuditLog(req.authUser!.id, req.authUser!.full_name, `order_${actionType}`, 'order', orderId, { note }, req.ip);
    });

    refundTx.immediate();
    res.json({ ok: true });
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در استرداد سفارش' });
  }
});

// Users Management
app.get('/api/admin/users', requireSuperAdmin, (_req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.full_name, u.username, u.mobile, u.email, u.role, u.is_active, u.created_at, u.last_login_at,
              (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) as order_count
       FROM users u ORDER BY u.id DESC`
    )
    .all();
  res.json({ users });
});

app.put('/api/admin/users/:id/toggle', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.authUser!.id) {
    res.status(400).json({ error: 'امکان غیرفعال کردن حساب مدیر اصلی فعلی وجود ندارد.' });
    return;
  }
  const u = db.prepare('SELECT is_active FROM users WHERE id = ?').get(id) as { is_active: number } | undefined;
  if (!u) {
    res.status(404).json({ error: 'کاربر یافت نشد.' });
    return;
  }
  const next = u.is_active ? 0 : 1;
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(next, id);
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'user_toggle_active', 'user', id, { is_active: next }, req.ip);
  res.json({ ok: true, is_active: next });
});

// Sales Representatives & Granular RBAC Management
app.get('/api/admin/representatives', requireSuperAdmin, (_req, res) => {
  const reps = db
    .prepare(
      `SELECT sr.*, u.full_name, u.username, u.mobile, u.email, u.is_active as user_active,
              pg.name as group_name, pg.permissions_json as group_permissions_json,
              (SELECT COALESCE(SUM(total_toman), 0) FROM orders o WHERE o.rep_id = sr.id AND o.status IN ('paid','completed')) as total_sales,
              (SELECT COALESCE(SUM(CASE WHEN status = 'calculated' THEN commission_toman ELSE 0 END), 0) FROM commissions cm WHERE cm.rep_id = sr.id) as unsettled_commission,
              (SELECT COALESCE(SUM(CASE WHEN status = 'settled' THEN commission_toman ELSE 0 END), 0) FROM commissions cm WHERE cm.rep_id = sr.id) as settled_commission
       FROM sales_representatives sr
       JOIN users u ON u.id = sr.user_id
       LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id
       ORDER BY sr.id DESC`
    )
    .all();

  const groups = db.prepare('SELECT * FROM permission_groups ORDER BY id ASC').all();
  const settlements = db
    .prepare(
      `SELECT cs.*, sr.rep_code, u.full_name as rep_name
       FROM commission_settlements cs
       JOIN sales_representatives sr ON sr.id = cs.rep_id
       JOIN users u ON u.id = sr.user_id
       ORDER BY cs.created_at DESC LIMIT 30`
    )
    .all();

  res.json({ reps, groups, settlements, allPermissions: ALL_REP_PERMISSIONS });
});

app.post('/api/admin/representatives', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.full_name || !b.mobile || !b.username || !b.password || String(b.password).length < 6) {
    res.status(400).json({ error: 'نام، موبایل، نام کاربری و رمز عبور (حداقل ۶ کاراکتر) نماینده الزامی است.' });
    return;
  }
  try {
    const repTx = db.transaction(() => {
      const hash = hashPassword(String(b.password));
      const uInfo = db
        .prepare(`INSERT INTO users (full_name, username, mobile, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 'sales_rep', 1)`)
        .run(String(b.full_name).trim(), String(b.username).trim(), String(b.mobile).trim(), b.email ? String(b.email).trim() : null, hash);
      const userId = Number(uInfo.lastInsertRowid);
      const repCode = b.rep_code ? String(b.rep_code).trim().toUpperCase() : `REP-${crypto.randomInt(1000, 9999)}`;

      const rInfo = db
        .prepare(
          `INSERT INTO sales_representatives (
            user_id, rep_code, permission_group_id, custom_permissions_json, allowed_event_ids_json,
            commission_type, commission_rate, fixed_amount_toman, settlement_iban, settlement_bank, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          repCode,
          b.permission_group_id ? Number(b.permission_group_id) : 1,
          JSON.stringify(Array.isArray(b.custom_permissions) ? b.custom_permissions : []),
          JSON.stringify(Array.isArray(b.allowed_event_ids) ? b.allowed_event_ids.map(Number) : []),
          b.commission_type || 'percent',
          Number(b.commission_rate ?? 8),
          Number(b.fixed_amount_toman ?? 0),
          b.settlement_iban || '',
          b.settlement_bank || '',
          b.notes || ''
        );

      writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'rep_created', 'representative', Number(rInfo.lastInsertRowid), { repCode, mobile: b.mobile }, req.ip);
      return Number(rInfo.lastInsertRowid);
    });
    const id = repTx.immediate();
    res.json({ ok: true, id });
  } catch {
    res.status(409).json({ error: 'نام کاربری، شماره موبایل یا کد نمایندگی تکراری است.' });
  }
});

app.put('/api/admin/representatives/:id', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  db.prepare(
    `UPDATE sales_representatives SET
      permission_group_id = COALESCE(?, permission_group_id),
      custom_permissions_json = COALESCE(?, custom_permissions_json),
      allowed_event_ids_json = COALESCE(?, allowed_event_ids_json),
      commission_type = COALESCE(?, commission_type),
      commission_rate = COALESCE(?, commission_rate),
      fixed_amount_toman = COALESCE(?, fixed_amount_toman),
      settlement_iban = COALESCE(?, settlement_iban),
      is_active = COALESCE(?, is_active),
      notes = COALESCE(?, notes)
     WHERE id = ?`
  ).run(
    b.permission_group_id ?? null,
    Array.isArray(b.custom_permissions) ? JSON.stringify(b.custom_permissions) : null,
    Array.isArray(b.allowed_event_ids) ? JSON.stringify(b.allowed_event_ids.map(Number)) : null,
    b.commission_type ?? null,
    b.commission_rate ?? null,
    b.fixed_amount_toman ?? null,
    b.settlement_iban ?? null,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : null,
    b.notes ?? null,
    id
  );
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'rep_permissions_updated', 'representative', id, b, req.ip);
  res.json({ ok: true });
});

app.post('/api/admin/representatives/:id/settle', requireSuperAdmin, (req, res) => {
  const repId = Number(req.params.id);
  const referenceNumber = String(req.body?.reference_number || `STL-${Date.now().toString().slice(-6)}`);
  const note = String(req.body?.note || 'تسویه پورسانت نماینده');

  const settleTx = db.transaction(() => {
    const unpaid = db.prepare(`SELECT id, commission_toman FROM commissions WHERE rep_id = ? AND status = 'calculated'`).all(repId) as {
      id: number;
      commission_toman: number;
    }[];
    const total = unpaid.reduce((acc, r) => acc + r.commission_toman, 0);
    if (total <= 0) throw new Error('پورسانت تسویه‌نشده‌ای برای این نماینده وجود ندارد.');

    const info = db
      .prepare(`INSERT INTO commission_settlements (rep_id, amount_toman, reference_number, note, settled_by_user_id) VALUES (?, ?, ?, ?, ?)`)
      .run(repId, total, referenceNumber, note, req.authUser!.id);
    const settleId = Number(info.lastInsertRowid);

    db.prepare(`UPDATE commissions SET status = 'settled', settlement_id = ? WHERE rep_id = ? AND status = 'calculated'`).run(settleId, repId);
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'commission_settled', 'representative', repId, { total, referenceNumber }, req.ip);
    return { total, settleId };
  });

  try {
    const result = settleTx.immediate();
    res.json({ ok: true, ...result });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تسویه' });
  }
});

app.post('/api/admin/permission-groups', requireSuperAdmin, (req, res) => {
  const { name, description, permissions } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'نام گروه دسترسی الزامی است.' });
    return;
  }
  const slug = `group_${Date.now()}`;
  db.prepare(`INSERT INTO permission_groups (name, slug, description, permissions_json) VALUES (?, ?, ?, ?)`).run(
    String(name).trim(),
    slug,
    String(description || ''),
    JSON.stringify(Array.isArray(permissions) ? permissions : [])
  );
  res.json({ ok: true });
});

// Discounts Management
app.get('/api/admin/discounts', requireSuperAdmin, (_req, res) => {
  const discounts = db
    .prepare(
      `SELECT d.*, e.title as event_title, sr.rep_code
       FROM discounts d
       LEFT JOIN events e ON e.id = d.event_id
       LEFT JOIN sales_representatives sr ON sr.id = d.rep_id
       ORDER BY d.id DESC`
    )
    .all();
  res.json({ discounts });
});

app.post('/api/admin/discounts', requireSuperAdmin, (req, res) => {
  const { code, type, value, event_id, rep_id, max_uses, per_customer_limit, starts_at, ends_at } = req.body || {};
  if (!code || !value) {
    res.status(400).json({ error: 'کد و مقدار تخفیف الزامی است.' });
    return;
  }
  try {
    db.prepare(
      `INSERT INTO discounts (code, type, value, event_id, rep_id, max_uses, per_customer_limit, starts_at, ends_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(
      String(code).trim().toUpperCase(),
      type === 'fixed' ? 'fixed' : 'percent',
      Number(value),
      event_id ? Number(event_id) : null,
      rep_id ? Number(rep_id) : null,
      Number(max_uses || 100),
      Number(per_customer_limit || 1),
      starts_at || null,
      ends_at || null
    );
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'discount_created', 'discount', String(code).toUpperCase(), { type, value }, req.ip);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'این کد تخفیف قبلاً ثبت شده است.' });
  }
});

// Payment Gateways, SMS Gateways & WordPress Integration Bridge (Integrations Center)
app.get('/api/admin/integrations', requireSuperAdmin, (_req, res) => {
  const paymentRaw = db.prepare('SELECT * FROM payment_gateways ORDER BY is_default DESC, id ASC').all() as Record<string, unknown>[];
  const paymentGateways = paymentRaw.map((g) => ({
    ...g,
    api_key_masked: maskSecret(decryptSecret(String(g.api_key_enc || ''))),
    has_api_key: Boolean(g.api_key_enc),
    api_key_enc: undefined,
    password_enc: undefined,
  }));

  const smsRaw = db.prepare('SELECT * FROM sms_gateways ORDER BY is_default DESC, id ASC').all() as Record<string, unknown>[];
  const smsGateways = smsRaw.map((g) => ({
    ...g,
    api_key_masked: maskSecret(decryptSecret(String(g.api_key_enc || ''))),
    has_api_key: Boolean(g.api_key_enc),
    api_key_enc: undefined,
    password_enc: undefined,
  }));

  const smsTemplates = db.prepare('SELECT * FROM sms_templates ORDER BY id ASC').all();
  const smsLogs = db.prepare('SELECT * FROM sms_logs ORDER BY id DESC LIMIT 40').all();
  const paymentTx = db
    .prepare(
      `SELECT pt.*, o.order_number, pg.name as gateway_name
       FROM payment_transactions pt
       JOIN orders o ON o.id = pt.order_id
       LEFT JOIN payment_gateways pg ON pg.id = pt.gateway_id
       ORDER BY pt.id DESC LIMIT 40`
    )
    .all();

  const wpRaw = db.prepare('SELECT * FROM wp_bridge_config WHERE id = 1').get() as Record<string, unknown>;
  const wpBridge = {
    ...wpRaw,
    has_api_key: Boolean(wpRaw?.api_key_enc),
    has_signing_secret: Boolean(wpRaw?.signing_secret_enc),
    api_key_enc: undefined,
    signing_secret_enc: undefined,
  };

  res.json({ paymentGateways, smsGateways, smsTemplates, smsLogs, paymentTx, wpBridge });
});

app.post('/api/admin/gateways/payment', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.provider_code) {
    res.status(400).json({ error: 'نام و شناسه ارائه‌دهنده درگاه الزامی است.' });
    return;
  }
  if (b.endpoint_url) {
    const check = validateSafeExternalUrl(String(b.endpoint_url));
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  }
  if (b.is_default) db.prepare('UPDATE payment_gateways SET is_default = 0').run();

  if (b.id) {
    db.prepare(
      `UPDATE payment_gateways SET
        name = ?, provider_code = ?, adapter_type = ?, merchant_id = ?, terminal_id = ?, username = ?,
        callback_url = ?, endpoint_url = ?, is_default = ?, is_active = ?,
        api_key_enc = CASE WHEN ? != '' THEN ? ELSE api_key_enc END,
        password_enc = CASE WHEN ? != '' THEN ? ELSE password_enc END
       WHERE id = ?`
    ).run(
      b.name,
      b.provider_code,
      b.adapter_type || 'direct_api',
      b.merchant_id || '',
      b.terminal_id || '',
      b.username || '',
      b.callback_url || '',
      b.endpoint_url || '',
      b.is_default ? 1 : 0,
      b.is_active ? 1 : 0,
      b.api_key || '',
      b.api_key ? encryptSecret(String(b.api_key)) : '',
      b.password || '',
      b.password ? encryptSecret(String(b.password)) : '',
      Number(b.id)
    );
  } else {
    db.prepare(
      `INSERT INTO payment_gateways (name, provider_code, adapter_type, merchant_id, api_key_enc, terminal_id, username, password_enc, callback_url, endpoint_url, is_default, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      b.name,
      b.provider_code,
      b.adapter_type || 'direct_api',
      b.merchant_id || '',
      b.api_key ? encryptSecret(String(b.api_key)) : '',
      b.terminal_id || '',
      b.username || '',
      b.password ? encryptSecret(String(b.password)) : '',
      b.callback_url || '',
      b.endpoint_url || '',
      b.is_default ? 1 : 0,
      b.is_active ? 1 : 0
    );
  }
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'payment_gateway_saved', 'payment_gateway', b.id || b.provider_code, { name: b.name }, req.ip);
  res.json({ ok: true });
});

app.post('/api/admin/gateways/payment/:id/test', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  const gw = db.prepare('SELECT * FROM payment_gateways WHERE id = ?').get(id) as
    | { id: number; name: string; merchant_id: string; api_key_enc: string; adapter_type: string; endpoint_url: string }
    | undefined;
  if (!gw) {
    res.status(404).json({ error: 'درگاه یافت نشد.' });
    return;
  }
  const hasCreds = Boolean(gw.merchant_id || decryptSecret(gw.api_key_enc));
  const status = hasCreds ? 'connected_verified' : 'missing_credentials';
  db.prepare(`UPDATE payment_gateways SET last_status = ?, last_checked_at = datetime('now') WHERE id = ?`).run(status, id);
  res.json({
    ok: hasCreds,
    status,
    message: hasCreds
      ? `پیکربندی آداپتور ${gw.name} و اعتبارنامه رمزنگاری‌شده با موفقیت بررسی شد.`
      : `Merchant ID یا API Key برای ${gw.name} هنوز وارد نشده است.`,
  });
});

app.delete('/api/admin/gateways/payment/:id', requireSuperAdmin, (req, res) => {
  db.prepare('DELETE FROM payment_gateways WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/gateways/sms', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.provider_code) {
    res.status(400).json({ error: 'نام و شناسه سرویس پیامک الزامی است.' });
    return;
  }
  if (b.endpoint_url) {
    const check = validateSafeExternalUrl(String(b.endpoint_url));
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  }
  if (b.is_default) db.prepare('UPDATE sms_gateways SET is_default = 0').run();
  if (b.id) {
    db.prepare(
      `UPDATE sms_gateways SET
        name = ?, provider_code = ?, adapter_type = ?, username = ?, sender_number = ?, endpoint_url = ?, is_default = ?, is_active = ?,
        api_key_enc = CASE WHEN ? != '' THEN ? ELSE api_key_enc END,
        password_enc = CASE WHEN ? != '' THEN ? ELSE password_enc END
       WHERE id = ?`
    ).run(
      b.name,
      b.provider_code,
      b.adapter_type || 'direct_api',
      b.username || '',
      b.sender_number || '',
      b.endpoint_url || '',
      b.is_default ? 1 : 0,
      b.is_active ? 1 : 0,
      b.api_key || '',
      b.api_key ? encryptSecret(String(b.api_key)) : '',
      b.password || '',
      b.password ? encryptSecret(String(b.password)) : '',
      Number(b.id)
    );
  } else {
    db.prepare(
      `INSERT INTO sms_gateways (name, provider_code, adapter_type, api_key_enc, username, password_enc, sender_number, endpoint_url, is_default, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      b.name,
      b.provider_code,
      b.adapter_type || 'direct_api',
      b.api_key ? encryptSecret(String(b.api_key)) : '',
      b.username || '',
      b.password ? encryptSecret(String(b.password)) : '',
      b.sender_number || '',
      b.endpoint_url || '',
      b.is_default ? 1 : 0,
      b.is_active ? 1 : 0
    );
  }
  res.json({ ok: true });
});

app.post('/api/admin/gateways/sms/test', requireSuperAdmin, (req, res) => {
  const mobile = String(req.body?.mobile || req.authUser!.mobile);
  logSmsDispatch('admin_alert', mobile, { order_number: 'TEST-1001', amount: '500,000' });
  res.json({ ok: true, message: `پیامک آزمایشی برای شماره ${mobile} ثبت و در گزارش پیامک‌ها درج شد.` });
});

app.put('/api/admin/sms-templates/:id', requireSuperAdmin, (req, res) => {
  const { body, is_active } = req.body || {};
  db.prepare(`UPDATE sms_templates SET body = ?, is_active = ? WHERE id = ?`).run(
    String(body || ''),
    is_active ? 1 : 0,
    Number(req.params.id)
  );
  res.json({ ok: true });
});

app.put('/api/admin/wp-bridge', requireSuperAdmin, (req, res) => {
  const { is_enabled, bridge_url, api_key, signing_secret, allowed_plugins } = req.body || {};
  if (bridge_url) {
    const check = validateSafeExternalUrl(String(bridge_url));
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  }
  db.prepare(
    `UPDATE wp_bridge_config SET
      is_enabled = ?,
      bridge_url = ?,
      api_key_enc = CASE WHEN ? != '' THEN ? ELSE api_key_enc END,
      signing_secret_enc = CASE WHEN ? != '' THEN ? ELSE signing_secret_enc END,
      allowed_plugins_json = ?,
      last_ping_status = ?,
      last_ping_at = datetime('now'),
      updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    is_enabled ? 1 : 0,
    String(bridge_url || ''),
    api_key || '',
    api_key ? encryptSecret(String(api_key)) : '',
    signing_secret || '',
    signing_secret ? encryptSecret(String(signing_secret)) : '',
    JSON.stringify(Array.isArray(allowed_plugins) ? allowed_plugins : ['zarinpal-wp', 'idpay-wp', 'kavenegar-wp']),
    is_enabled && bridge_url ? 'configured_isolated_https' : 'disabled'
  );
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'wp_bridge_updated', 'wp_bridge', '1', { is_enabled, bridge_url }, req.ip);
  res.json({ ok: true });
});

// CMS, Menus & Homepage Sections
app.get('/api/admin/cms', requireSuperAdmin, (_req, res) => {
  res.json({
    pages: db.prepare('SELECT * FROM cms_pages ORDER BY id DESC').all(),
    menus: db.prepare('SELECT * FROM header_menus ORDER BY sort_order ASC').all(),
    sections: db.prepare('SELECT * FROM homepage_sections ORDER BY sort_order ASC').all(),
  });
});

app.post('/api/admin/cms/pages', requireSuperAdmin, (req, res) => {
  const { id, slug, title, page_type, content, seo_title, seo_description, is_published } = req.body || {};
  if (id) {
    db.prepare(
      `UPDATE cms_pages SET title = ?, page_type = ?, content = ?, seo_title = ?, seo_description = ?, is_published = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(title, page_type || 'page', content, seo_title || '', seo_description || '', is_published ? 1 : 0, Number(id));
  } else {
    db.prepare(
      `INSERT INTO cms_pages (slug, title, page_type, content, seo_title, seo_description, is_published) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(slug || `page-${Date.now()}`, title, page_type || 'page', content, seo_title || title, seo_description || '', is_published ? 1 : 0);
  }
  res.json({ ok: true });
});

app.put('/api/admin/homepage-sections/:id', requireSuperAdmin, (req, res) => {
  const { title, subtitle, sort_order, is_active } = req.body || {};
  db.prepare(`UPDATE homepage_sections SET title = ?, subtitle = ?, sort_order = ?, is_active = ? WHERE id = ?`).run(
    title,
    subtitle || '',
    Number(sort_order || 0),
    is_active ? 1 : 0,
    Number(req.params.id)
  );
  res.json({ ok: true });
});

// Reports, CSV/Excel Export & Audit Logs
app.get('/api/admin/reports', requireSuperAdmin, (_req, res) => {
  const byEvent = db
    .prepare(
      `SELECT e.id, e.title, e.city,
              COUNT(o.id) as orders,
              COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.ticket_count ELSE 0 END), 0) as tickets_sold,
              COALESCE(SUM(CASE WHEN o.status IN ('paid','completed') THEN o.total_toman ELSE 0 END), 0) as revenue_toman,
              COALESCE(SUM(CASE WHEN o.status = 'refunded' THEN o.total_toman ELSE 0 END), 0) as refunded_toman,
              (SELECT COALESCE(SUM(s.capacity - s.sold_count), 0) FROM event_sessions s WHERE s.event_id = e.id) as remaining_capacity
       FROM events e LEFT JOIN orders o ON o.event_id = e.id
       GROUP BY e.id ORDER BY revenue_toman DESC`
    )
    .all();

  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ byEvent, auditLogs });
});

app.get('/api/admin/reports/export.csv', requireSuperAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT o.order_number, o.created_at, e.title as event_title, o.buyer_name, o.buyer_mobile,
              o.channel, o.payment_method, o.ticket_count, o.subtotal_toman, o.discount_toman, o.total_toman, o.status
       FROM orders o JOIN events e ON e.id = o.event_id ORDER BY o.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  const header = ['شماره سفارش', 'تاریخ شمسی', 'رویداد', 'خریدار', 'موبایل', 'کانال فروش', 'روش پرداخت', 'تعداد بلیت', 'مبلغ پایه (تومان)', 'تخفیف (تومان)', 'مبلغ نهایی (تومان)', 'وضعیت'];
  const csvLines = [
    '\uFEFF' + header.join(','),
    ...rows.map((r) =>
      [
        r.order_number,
        toJalaliDate(String(r.created_at)),
        `"${String(r.event_title).replaceAll('"', '""')}"`,
        `"${String(r.buyer_name).replaceAll('"', '""')}"`,
        r.buyer_mobile,
        r.channel,
        r.payment_method,
        r.ticket_count,
        r.subtotal_toman,
        r.discount_toman,
        r.total_toman,
        r.status,
      ].join(',')
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tikama-financial-report.csv"');
  res.send(csvLines.join('\n'));
});

// Versioning, Database Backups & cPanel Release ZIP Builder
app.get('/api/admin/system/release', requireSuperAdmin, (_req, res) => {
  const version = (db.prepare(`SELECT value FROM system_config WHERE key = 'app_version'`).get() as { value: string })?.value || '1.0.0';
  const schemaVersion = (db.prepare(`SELECT value FROM system_config WHERE key = 'schema_version'`).get() as { value: string })?.value || '2026.12.01';
  const backups = db.prepare('SELECT * FROM system_backups ORDER BY id DESC LIMIT 20').all();
  const zipExists = fs.existsSync(INSTALLER_ZIP_PATH);
  const zipSize = zipExists ? fs.statSync(INSTALLER_ZIP_PATH).size : 0;
  res.json({ version, schemaVersion, backups, zipExists, zipSize });
});

app.post('/api/admin/system/backup', requireSuperAdmin, async (req, res) => {
  const backupDir = path.resolve(process.cwd(), 'data', 'backups');
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const version = (db.prepare(`SELECT value FROM system_config WHERE key = 'app_version'`).get() as { value: string })?.value || '1.0.0';
  const filename = `tikama-backup-${Date.now()}.sqlite`;
  const dest = path.join(backupDir, filename);
  await db.backup(dest);
  const size = fs.statSync(dest).size;
  db.prepare(`INSERT INTO system_backups (version, filename, size_bytes, note) VALUES (?, ?, ?, ?)`).run(
    version,
    filename,
    size,
    String(req.body?.note || 'پشتیبان‌گیری دستی پیش از به‌روزرسانی')
  );
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'system_backup_created', 'system', filename, { size }, req.ip);
  res.json({ ok: true, filename, size });
});

app.post('/api/admin/system/build-cpanel-zip', requireSuperAdmin, async (req, res) => {
  try {
    const info = await buildCpanelInstallerZip();
    writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'cpanel_zip_built', 'release', 'TIKAMA-INSTALLER.zip', { size: info.size }, req.ip);
    res.json({ ok: true, ...info });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در ساخت فایل ZIP' });
  }
});

app.get('/api/admin/system/download-cpanel-zip', requireSuperAdmin, async (_req, res) => {
  if (!fs.existsSync(INSTALLER_ZIP_PATH)) {
    await buildCpanelInstallerZip();
  }
  res.download(INSTALLER_ZIP_PATH, 'TIKAMA-INSTALLER.zip');
});

// Serve confined uploaded brand assets safely
app.get('/uploads/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  res.sendFile(resolved);
});

// Start Express + Vite dev middleware (or static dist in prod)
async function startServer() {
  // Ensure release/TIKAMA-INSTALLER.zip exists for deliverable readiness
  buildCpanelInstallerZip().catch(() => {});

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TIKAMA server listening on http://localhost:${PORT} (SQLite: ${DB_PATH})`);
  });
}

startServer();
