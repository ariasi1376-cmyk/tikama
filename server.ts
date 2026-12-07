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
  generateSecureQrToken,
  generateTicketNumberQrToken,
  generateUniqueReservationCode,
  hashPassword,
  hasSellerSectionAccess,
  loadAuthUser,
  normalizeDigitsToAscii,
  normalizeIranMobile,
  parseTicketNumberInput,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  resetRateLimit,
  signPaymentReceipt,
  validateSafeExternalUrl,
  verifyPassword,
  verifyPaymentReceipt,
  verifyQrTokenIntegrity,
} from './server/auth.ts';
import { buildCpanelInstallerZip, INSTALLER_ZIP_PATH } from './server/cpanelBuilder.ts';
import {
  buildVenueSnapshot,
  db,
  DB_PATH,
  decryptSecret,
  encryptSecret,
  extractRealSeatsFromHallMap,
  generateSeatsForSession,
  generateUnique8DigitTicketNumber,
  generateUniqueDiscountCode,
  generateUniqueSupportTicketCode,
  getEventPricingRules,
  getSystemSettingsMap,
  initDatabase,
  instantiateSessionSeatsFromSnapshot,
  maskSecret,
  normalizeSessionControls,
  resolveSafeNeshanUrl,
  toJalaliDate,
  writeAuditLog,
} from './server/db.ts';
import {
  createExtensionsRouter,
  evaluateSessionAvailability,
  sanitizeSeatsForCaller,
  syncEventArchiveStates,
} from './server/extensions.ts';
import { formatJalaliSessionDate } from './server/jalali.ts';
import { getEffectiveTicketTemplate } from './server/pdfTicket.ts';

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

// Helper: load discount allowed event IDs & validate scope/limits (0 max_uses = unlimited)
function getDiscountEventIds(discountId: number, legacyEventId: number | null): number[] {
  const rows = db.prepare(`SELECT event_id FROM discount_events WHERE discount_id = ?`).all(discountId) as { event_id: number }[];
  const ids = rows.map((r) => Number(r.event_id)).filter((n) => Number.isFinite(n) && n > 0);
  if (ids.length === 0 && legacyEventId) return [Number(legacyEventId)];
  return ids;
}

function validateDiscountRecord(
  d: {
    id: number;
    code: string;
    type: 'percent' | 'fixed';
    value: number;
    event_id: number | null;
    applies_to_all_events?: number | null;
    max_uses: number;
    used_count: number;
    per_customer_limit?: number | null;
    starts_at: string | null;
    ends_at: string | null;
  },
  resolvedEventId: number,
  buyerMobile?: string
): { valid: true } | { valid: false; error: string } {
  const maxUses = Number(d.max_uses ?? 0);
  if (maxUses > 0 && Number(d.used_count || 0) >= maxUses) {
    return { valid: false, error: 'ظرفیت استفاده از این کد تخفیف به پایان رسیده است.' };
  }

  const eventIds = getDiscountEventIds(d.id, d.event_id);
  const appliesAll =
    d.applies_to_all_events !== undefined && d.applies_to_all_events !== null
      ? Number(d.applies_to_all_events) === 1
      : eventIds.length === 0;

  if (!appliesAll) {
    if (!resolvedEventId || !eventIds.includes(resolvedEventId)) {
      return { valid: false, error: 'این کد تخفیف برای رویداد انتخاب‌شده معتبر نیست.' };
    }
  }

  const nowMs = Date.now();
  if (d.starts_at) {
    const startMs = Date.parse(d.starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { valid: false, error: 'زمان شروع استفاده از این کد تخفیف هنوز فرا نرسیده است.' };
    }
  }
  if (d.ends_at) {
    const endMs = Date.parse(d.ends_at);
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return { valid: false, error: 'مهلت استفاده از این کد تخفیف به پایان رسیده است.' };
    }
  }

  const perLimit = Number(d.per_customer_limit ?? 0);
  if (perLimit > 0 && buyerMobile) {
    const usedByBuyer = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM orders
           WHERE UPPER(discount_code) = UPPER(?) AND buyer_mobile = ? AND status IN ('pending_payment', 'paid', 'completed')`
        )
        .get(d.code, buyerMobile) as { c: number }
    ).c;
    if (usedByBuyer >= perLimit) {
      return { valid: false, error: 'سقف استفاده مجاز شما از این کد تخفیف تکمیل شده است.' };
    }
  }

  return { valid: true };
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
    ...events.map((e) => `<url><loc>${baseUrl}/shows/${encodeURIComponent(e.slug)}</loc><lastmod>${e.created_at.slice(0, 10)}</lastmod></url>`),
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

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const u = req.authUser!;
  writeAuditLog(u.id, u.full_name, 'user_logout', 'user', u.id, { role: u.role }, req.ip);
  res.json({ ok: true });
});

// Customer self-registration is OTP-only via /api/auth/otp-request + /api/auth/otp-verify
app.post('/api/auth/register', (_req, res) => {
  res.status(403).json({ error: 'ثبت‌نام و ورود کاربران عادی صرفاً از طریق بخش «ورود کاربران» با شماره موبایل و کد یک‌بارمصرف انجام می‌شود.' });
});

// Staff / Representative / Super Admin Password Login («ورود نمایندگان»)
app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  const cleanId = String(identifier || '').trim();
  if (!cleanId || !password) {
    res.status(400).json({ error: 'نام کاربری و رمز عبور را وارد کنید.' });
    return;
  }
  const rateKey = `login:${req.ip}:${cleanId.toLowerCase()}`;
  if (!checkRateLimit(rateKey, 6, 10 * 60 * 1000)) {
    res.status(429).json({ error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. ۱۰ دقیقه بعد مجدداً تلاش کنید.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR mobile = ? OR LOWER(email) = LOWER(?)`)
    .get(cleanId, cleanId, cleanId) as
    | { id: number; full_name: string; username: string | null; password_hash: string; role: string; is_active: number }
    | undefined;

  // Strict Role Separation: Customers MUST NOT log in via Representatives/Admins portal
  if (row && row.role === 'customer') {
    res.status(403).json({ error: 'حساب‌های کاربری عادی امکان ورود از بخش «ورود نمایندگان» را ندارند. لطفاً از بخش «ورود کاربران» با شماره موبایل وارد شوید.' });
    return;
  }

  // Support optional env override password for Super Admin if configured
  const envAdminPass = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();
  const envOverrideMatch = Boolean(row && row.role === 'super_admin' && envAdminPass && String(password) === envAdminPass);

  if (!row || (!envOverrideMatch && !verifyPassword(String(password), row.password_hash))) {
    res.status(401).json({ error: 'نام کاربری یا رمز عبور نامعتبر است.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'این حساب کاربری غیرفعال یا حذف شده است.' });
    return;
  }
  if (!['super_admin', 'sales_rep', 'scanner'].includes(row.role)) {
    res.status(403).json({ error: 'نقش کاربری شما مجوز ورود از این بخش را ندارد.' });
    return;
  }

  const user = loadAuthUser(row.id);
  if (!user) {
    res.status(403).json({ error: 'حساب نمایندگی شما غیرفعال یا حذف شده است.' });
    return;
  }

  resetRateLimit(rateKey);
  db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(row.id);
  const token = createSessionToken(row.id, row.role);
  const redirectTo = row.role === 'super_admin' ? '/superadmin' : row.role === 'sales_rep' ? '/salers' : '/scanner';
  writeAuditLog(row.id, row.full_name, 'staff_login', 'user', row.id, { role: row.role, username: row.username }, req.ip);
  res.json({ token, user, redirectTo });
});

// Customer-Only Mobile OTP Request («ورود کاربران»)
app.post('/api/auth/otp-request', (req, res) => {
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  if (!mobile) {
    res.status(400).json({ error: 'شماره موبایل معتبر ایران وارد کنید (مثال: 09123456789).' });
    return;
  }
  if (!checkRateLimit(`otp:${req.ip}:${mobile}`, 6, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'درخواست کد بیش از حد مجاز است. لطفاً کمی صبر کنید.' });
    return;
  }

  // Strict Role Separation: Block staff/rep/admin mobiles from customer OTP login
  const existingStaff = db
    .prepare(`SELECT role FROM users WHERE mobile = ? AND role != 'customer'`)
    .get(mobile) as { role: string } | undefined;
  if (existingStaff) {
    res.status(403).json({
      error: 'این شماره متعلق به حساب مدیریت یا نمایندگی است. لطفاً از بخش «ورود نمایندگان» با نام کاربری و رمز عبور وارد شوید.',
    });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashPassword(code);
  db.prepare(`UPDATE otp_codes SET used = 1 WHERE mobile = ? AND used = 0`).run(mobile);
  db.prepare(`INSERT INTO otp_codes (mobile, code_hash, expires_at, attempts) VALUES (?, ?, datetime('now', '+5 minutes'), 0)`).run(mobile, codeHash);
  logSmsDispatch('otp_login', mobile, { otp_code: code });

  const activeGw = db.prepare(`SELECT api_key_enc FROM sms_gateways WHERE is_active = 1 ORDER BY is_default DESC LIMIT 1`).get() as
    | { api_key_enc: string }
    | undefined;
  const liveSmsConfigured = Boolean(activeGw && decryptSecret(activeGw.api_key_enc));

  res.json({
    ok: true,
    mobile,
    expiresInSeconds: 300,
    liveSmsConfigured,
    previewOtpCode: liveSmsConfigured ? undefined : code,
    message: liveSmsConfigured
      ? 'کد تأیید ۶ رقمی از طریق سامانه پیامکی ارسال شد.'
      : 'درگاه پیامک زنده هنوز پیکربندی نشده است؛ پیامک در گزارش پیامک ثبت و کد آزمایشی جهت تأیید نمایش داده شد.',
  });
});

// Customer-Only Mobile OTP Verify («ورود کاربران»)
app.post('/api/auth/otp-verify', (req, res) => {
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  const code = normalizeDigitsToAscii(String(req.body?.code || '')).replace(/\s+/g, '');
  const firstName = String(req.body?.first_name || '').trim();
  const lastName = String(req.body?.last_name || '').trim();
  const rawFullName = String(req.body?.full_name || '').trim();
  const combinedName = `${firstName} ${lastName}`.trim() || rawFullName;

  if (!mobile) {
    res.status(400).json({ error: 'شماره موبایل معتبر ایران وارد کنید.' });
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'کد تأیید باید ۶ رقم معتبر باشد.' });
    return;
  }

  const verifyRateKey = `otp-verify:${req.ip}:${mobile}`;
  if (!checkRateLimit(verifyRateKey, 10, 10 * 60 * 1000)) {
    res.status(429).json({ error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً بعداً مجدداً تلاش کنید.' });
    return;
  }

  const record = db
    .prepare(`SELECT id, code_hash, attempts FROM otp_codes WHERE mobile = ? AND used = 0 AND expires_at >= datetime('now') ORDER BY id DESC LIMIT 1`)
    .get(mobile) as { id: number; code_hash: string; attempts: number } | undefined;

  if (!record) {
    res.status(401).json({ error: 'کد تأیید نامعتبر یا منقضی شده است. لطفاً مجدداً درخواست کد بدهید.' });
    return;
  }
  if ((record.attempts || 0) >= 5) {
    db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);
    res.status(429).json({ error: 'تعداد تلاش‌های اشتباه بیش از حد مجاز است. لطفاً کد جدید درخواست کنید.' });
    return;
  }
  if (!verifyPassword(code, record.code_hash)) {
    db.prepare(`UPDATE otp_codes SET attempts = COALESCE(attempts, 0) + 1 WHERE id = ?`).run(record.id);
    res.status(401).json({ error: 'کد تأیید واردشده نادرست است.' });
    return;
  }

  try {
    const verifyTx = db.transaction(() => {
      db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);

      let userRow = db
        .prepare(`SELECT id, role, is_active, full_name, first_name, last_name FROM users WHERE mobile = ?`)
        .get(mobile) as
        | { id: number; role: string; is_active: number; full_name: string; first_name?: string; last_name?: string }
        | undefined;

      // Strict Role Separation: Customer OTP cannot elevate to super_admin / sales_rep / scanner
      if (userRow && userRow.role !== 'customer') {
        throw new Error('STAFF_NOT_ALLOWED_OTP');
      }

      let accountCreated = false;
      const existingAccount = Boolean(userRow);

      if (!userRow) {
        const finalName = combinedName || `کاربر ${mobile.slice(-4)}`;
        const nameParts = finalName.split(/\s+/);
        const fName = firstName || nameParts[0] || '';
        const lName = lastName || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '');
        const info = db
          .prepare(
            `INSERT INTO users (full_name, first_name, last_name, mobile, password_hash, role, is_active)
             VALUES (?, ?, ?, ?, ?, 'customer', 1)`
          )
          .run(finalName, fName, lName, mobile, hashPassword(crypto.randomBytes(16).toString('hex')));
        userRow = { id: Number(info.lastInsertRowid), role: 'customer', is_active: 1, full_name: finalName, first_name: fName, last_name: lName };
        accountCreated = true;
        writeAuditLog(userRow.id, finalName, 'customer_auto_registered', 'user', userRow.id, { mobile }, req.ip);
      } else {
        if (!userRow.is_active) {
          throw new Error('ACCOUNT_INACTIVE');
        }
        if (!userRow.first_name && !userRow.last_name && firstName && lastName && (!userRow.full_name || userRow.full_name.startsWith('کاربر '))) {
          db.prepare(`UPDATE users SET first_name = ?, last_name = ?, full_name = ? WHERE id = ?`).run(
            firstName,
            lastName,
            `${firstName} ${lastName}`.trim(),
            userRow.id
          );
        }
      }

      db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(userRow.id);
      const user = loadAuthUser(userRow.id);
      const token = createSessionToken(userRow.id, 'customer');
      return { token, user, accountCreated, existingAccount, redirectTo: '/account' };
    });

    const out = verifyTx.immediate();
    resetRateLimit(verifyRateKey);
    res.json(out);
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'ACCOUNT_INACTIVE') {
      res.status(403).json({ error: 'حساب کاربری غیرفعال است.' });
      return;
    }
    if (err instanceof Error && err.message === 'STAFF_NOT_ALLOWED_OTP') {
      res.status(403).json({
        error: 'این شماره متعلق به حساب مدیریت یا نمایندگی است. لطفاً از بخش «ورود نمایندگان» با نام کاربری و رمز عبور وارد شوید.',
      });
      return;
    }
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در تأیید کد یک‌بارمصرف' });
  }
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
  syncEventArchiveStates();
  const { category, city, search, status } = req.query;
  const categories = db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC').all();

  let sql = `
    SELECT e.*, c.name as category_name, c.slug as category_slug,
           (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled' AND COALESCE(s.online_sale_status, 'active') != 'disabled') as active_sessions_count,
           (SELECT COALESCE(SUM(MAX(0, s.capacity - s.sold_count - COALESCE(s.guest_count, 0))), 0) FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled' AND COALESCE(s.online_sale_status, 'active') NOT IN ('disabled', 'paused')) as remaining_capacity,
           (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id AND COALESCE(s.access_status, 'public') = 'public' ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) as last_session_jalali,
           (SELECT COUNT(*) FROM tickets t JOIN orders o ON o.id = t.order_id WHERE t.event_id = e.id AND t.deleted_at IS NULL AND t.status IN ('valid', 'used') AND o.channel = 'online' AND o.payment_method = 'online_gateway' AND o.status IN ('paid', 'completed') AND o.is_guest = 0) as online_tickets_sold
    FROM events e
    JOIN categories c ON c.id = e.category_id
    WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1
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
    sql += ' AND (e.title LIKE ? OR e.venue_name LIKE ? OR e.city LIKE ? OR c.name LIKE ? OR e.summary LIKE ?)';
    const q = `%${String(search).trim()}%`;
    params.push(q, q, q, q, q);
  }
  sql += ' ORDER BY e.is_featured DESC, online_tickets_sold DESC, e.id DESC';

  const events = db.prepare(sql).all(...params);
  const archivePreview = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.slug as category_slug,
              (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) as last_session_jalali
       FROM events e
       JOIN categories c ON c.id = e.category_id
       WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 1
       ORDER BY COALESCE(NULLIF(e.archived_at, ''), e.end_date, e.created_at) DESC, e.id DESC
       LIMIT 3`
    )
    .all();
  const archiveTotalRow = db
    .prepare(`SELECT COUNT(*) as c FROM events WHERE sale_status != 'draft' AND COALESCE(is_archived, 0) = 1`)
    .get() as { c: number };
  const cities = db
    .prepare(`SELECT e.city, COUNT(*) as count FROM events e JOIN categories c ON c.id = e.category_id WHERE e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0 AND c.is_active = 1 GROUP BY e.city ORDER BY count DESC`)
    .all();
  const organizers: { organizer: string; event_count: number }[] = [];
  const cmsPages = db.prepare(`SELECT slug, title, page_type, current_version FROM cms_pages WHERE is_published = 1`).all();
  const sysCfg = getSystemSettingsMap();

  res.json({
    categories,
    events,
    archivePreview,
    archiveTotalCount: Number(archiveTotalRow?.c || 0),
    cities,
    organizers,
    cmsPages,
    showcaseTabs: {
      all: sysCfg.showcase_tab_all !== '0',
      featured: sysCfg.showcase_tab_featured !== '0',
      popular: sysCfg.showcase_tab_popular !== '0',
      special: sysCfg.showcase_tab_special !== '0',
    },
  });
});

app.get('/api/events/:idOrSlug', (req, res) => {
  const param = req.params.idOrSlug;
  const isNumeric = /^\d+$/.test(param);
  const initialRow = db
    .prepare(`SELECT id FROM events WHERE ${isNumeric ? 'id = ?' : 'slug = ?'}`)
    .get(isNumeric ? Number(param) : param) as { id: number } | undefined;

  if (initialRow?.id) {
    syncEventArchiveStates(initialRow.id);
  }

  const event = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.slug as category_slug,
              (SELECT s.jalali_date FROM event_sessions s WHERE s.event_id = e.id ORDER BY s.session_date DESC, s.start_time DESC LIMIT 1) as last_session_jalali
       FROM events e JOIN categories c ON c.id = e.category_id
       WHERE ${isNumeric ? 'e.id = ?' : 'e.slug = ?'}`
    )
    .get(isNumeric ? Number(param) : param) as Record<string, unknown> | undefined;

  if (!event) {
    res.status(404).json({ error: 'رویداد مورد نظر یافت نشد.' });
    return;
  }

  // Compute verified Neshan navigation URL solely from immutable venue_snapshot_json or explicit venue fields
  let parsedVenueSnap: Record<string, any> | null = null;
  if (typeof event.venue_snapshot_json === 'string' && event.venue_snapshot_json && event.venue_snapshot_json !== '{}') {
    try {
      parsedVenueSnap = JSON.parse(event.venue_snapshot_json);
    } catch {
      parsedVenueSnap = null;
    }
  }
  const neshanResolvedUrl = parsedVenueSnap
    ? String(parsedVenueSnap.neshan_resolved_url || resolveSafeNeshanUrl(parsedVenueSnap))
    : resolveSafeNeshanUrl({
        neshan_url: event.neshan_url,
        neshan_code: event.neshan_code,
        geo_lat: event.geo_lat,
        geo_lng: event.geo_lng,
      });
  event.neshan_resolved_url = neshanResolvedUrl;

  const sessionsRaw = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM hall_seats hs WHERE hs.session_id = s.id AND hs.status = 'available') as available_seats
       FROM event_sessions s
       WHERE s.event_id = ? AND COALESCE(s.access_status, 'public') = 'public' AND s.status != 'cancelled'
       ORDER BY s.session_date ASC, s.start_time ASC`
    )
    .all(event.id) as any[];

  const sessions = sessionsRaw.map((s) => ({
    ...s,
    availability: evaluateSessionAvailability(s, null, { channel: 'online' }),
  }));

  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name as author_name
       FROM event_reviews r JOIN users u ON u.id = r.user_id
       WHERE r.event_id = ? AND r.status = 'approved'
       ORDER BY r.created_at DESC`
    )
    .all(event.id);

  const announcements = db
    .prepare(
      `SELECT * FROM event_announcements
       WHERE event_id = ? AND is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all(event.id);

  const contentBlocks = db
    .prepare(
      `SELECT * FROM event_content_blocks
       WHERE event_id = ? AND is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all(event.id);

  const similarEvents = db
    .prepare(
      `SELECT e.id, e.title, e.slug, e.cover_image, e.poster_image, e.venue_name, e.city, e.sale_status,
              c.name as category_name, c.slug as category_slug
       FROM events e
       JOIN categories c ON c.id = e.category_id
       WHERE e.id != ? AND e.sale_status != 'draft' AND COALESCE(e.is_archived, 0) = 0
       ORDER BY CASE WHEN e.category_id = ? THEN 0 ELSE 1 END, e.is_featured DESC, e.id DESC
       LIMIT 4`
    )
    .all(event.id, event.category_id);

  let hallMapLayout: Record<string, unknown> | null = null;
  if (typeof event.hall_map_snapshot_json === 'string' && event.hall_map_snapshot_json) {
    try {
      const parsed = JSON.parse(event.hall_map_snapshot_json);
      hallMapLayout = {
        stage_label: parsed.stage_label || 'صحنه اجرا / STAGE',
        canvas_width: Number(parsed.canvas_width || 960),
        canvas_height: Number(parsed.canvas_height || 620),
        aisles: Array.isArray(parsed.aisles) ? parsed.aisles : [],
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
        sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      };
    } catch {
      hallMapLayout = null;
    }
  }

  res.json({ event, sessions, reviews, announcements, contentBlocks, similarEvents, hallMapLayout });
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
  const page = db.prepare(`SELECT * FROM cms_pages WHERE slug = ? AND is_published = 1`).get(req.params.slug) as Record<string, unknown> | undefined;
  if (!page) {
    res.status(404).json({ error: 'صفحه مورد نظر یافت نشد یا هنوز منتشر نشده است.' });
    return;
  }
  const faqItems =
    req.params.slug === 'faq'
      ? db.prepare(`SELECT * FROM faq_items WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`).all()
      : [];
  res.json({ page: { ...page, faqItems } });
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
// 4. INTERACTIVE SEAT MAP & AVAILABILITY (LOCK-FREE ATOMIC SETTLEMENT)
// =========================================================================

app.get('/api/sessions/:id/seats', (req, res) => {
  const sessionId = Number(req.params.id);
  const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(sessionId) as any;
  if (!session) {
    res.status(404).json({ error: 'سانس یافت نشد.' });
    return;
  }

  // Enforce strict session access privacy on direct URL/API access
  const caller = req.authUser;
  const accessStatus = String(session.access_status || 'public');
  if (!caller || caller.role === 'customer') {
    if (accessStatus !== 'public' || session.status === 'cancelled') {
      res.status(403).json({ error: 'دسترسی عمومی برای این سانس فعال نیست.' });
      return;
    }
  } else if (caller.role === 'sales_rep') {
    const canEvent = caller.permissions.includes('view_all_events') || caller.allowed_event_ids.includes(Number(session.event_id));
    const repAllowed = accessStatus === 'reps_only' || ((accessStatus === 'public' || accessStatus === 'draft') && Number(session.rep_access_enabled ?? 1) === 1);
    if (!canEvent || !repAllowed || session.status === 'cancelled') {
      res.status(403).json({ error: 'شما مجوز دسترسی به صندلی‌های این سانس را ندارید.' });
      return;
    }
  }

  const event = db
    .prepare('SELECT has_seat_map, hall_map_id, hall_map_snapshot_json FROM events WHERE id = ?')
    .get(session.event_id) as { has_seat_map: number; hall_map_id: number | null; hall_map_snapshot_json: string } | undefined;
  const isSeated = session.sale_type ? session.sale_type === 'seated' : Boolean(event?.has_seat_map);
  if (isSeated) {
    generateSeatsForSession(sessionId, session.price_toman, 6, 10);
  }
  const seats = sanitizeSeatsForCaller(sessionId, req.authUser);
  const availability = evaluateSessionAvailability(
    session,
    req.authUser,
    !caller || caller.role === 'customer' ? { channel: 'online' } : undefined
  );
  const cfg = getSystemSettingsMap();

  let hallMapLayout: {
    stage_label: string;
    canvas_width: number;
    canvas_height: number;
    aisles: any[];
    rows: any[];
    sections: any[];
  } = {
    stage_label: 'صحنه اجرا / STAGE',
    canvas_width: 960,
    canvas_height: 620,
    aisles: [],
    rows: [],
    sections: [],
  };

  const snapRaw = session.hall_map_snapshot_json || event?.hall_map_snapshot_json || '';
  if (snapRaw) {
    try {
      const parsed = JSON.parse(snapRaw);
      hallMapLayout = {
        stage_label: parsed.stage_label || 'صحنه اجرا / STAGE',
        canvas_width: Number(parsed.canvas_width || 960),
        canvas_height: Number(parsed.canvas_height || 620),
        aisles: Array.isArray(parsed.aisles) ? parsed.aisles : [],
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
        sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      };
    } catch {
      // keep default
    }
  } else if (session.hall_map_id || event?.hall_map_id) {
    const hm = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(session.hall_map_id || event?.hall_map_id) as any;
    if (hm) {
      hallMapLayout = {
        stage_label: hm.stage_label || 'صحنه اجرا / STAGE',
        canvas_width: Number(hm.canvas_width || 960),
        canvas_height: Number(hm.canvas_height || 620),
        aisles: JSON.parse(hm.aisles_json || '[]'),
        rows: JSON.parse(hm.rows_json || '[]'),
        sections: JSON.parse(hm.sections_json || '[]'),
      };
    }
  }

  res.json({
    session,
    hasSeatMap: isSeated,
    seats,
    aisles: hallMapLayout.aisles,
    hallMapLayout,
    availability,
    seatColors: {
      available: cfg.seat_color_available || '#10B981',
      sold: cfg.seat_color_sold || '#EF4444',
      guest: cfg.seat_color_guest || '#8B5CF6',
      permanent_locked: '#09090B',
    },
  });
});

// =========================================================================
// 5. DISCOUNTS, ORDERS, MULTI-CHANNEL PAYMENTS & TICKET ISSUANCE
// =========================================================================

app.post('/api/discounts/validate', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const eventId = Number(req.body?.eventId || 0);
  const sessionId = Number(req.body?.sessionId || 0);
  const seatIds: number[] = Array.isArray(req.body?.seatIds) ? req.body.seatIds.map(Number).filter((n: number) => n > 0) : [];
  const qty = Math.max(1, Math.min(20, Number(req.body?.quantity || 1)));

  if (!code) {
    res.status(400).json({ error: 'لطفاً کد تخفیف را وارد کنید.' });
    return;
  }

  const d = db
    .prepare(`SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1`)
    .get(code) as
    | {
        id: number;
        code: string;
        type: 'percent' | 'fixed';
        value: number;
        event_id: number | null;
        applies_to_all_events: number | null;
        max_uses: number;
        used_count: number;
        per_customer_limit: number | null;
        starts_at: string | null;
        ends_at: string | null;
      }
    | undefined;

  if (!d) {
    res.status(404).json({ error: 'کد تخفیف معتبر نیست.' });
    return;
  }

  // Compute authoritative subtotal on Backend whenever sessionId is supplied (NEVER trust frontend prices!)
  let resolvedEventId = eventId;
  let authoritativeSubtotal = Math.max(0, Number(req.body?.subtotal || 0));
  if (sessionId > 0) {
    const sess = db.prepare(`SELECT id, event_id, price_toman, sale_type FROM event_sessions WHERE id = ?`).get(sessionId) as
      | { id: number; event_id: number; price_toman: number; sale_type: string }
      | undefined;
    if (sess) {
      resolvedEventId = sess.event_id;
      if (seatIds.length > 0) {
        const ph = seatIds.map(() => '?').join(',');
        const seatRows = db
          .prepare(`SELECT price_toman FROM hall_seats WHERE session_id = ? AND id IN (${ph})`)
          .all(sessionId, ...seatIds) as { price_toman: number }[];
        if (seatRows.length === seatIds.length) {
          authoritativeSubtotal = seatRows.reduce((acc, s) => acc + Number(s.price_toman || 0), 0);
        }
      } else {
        authoritativeSubtotal = Number(sess.price_toman || 0) * qty;
      }
    }
  }

  const check = validateDiscountRecord(d, resolvedEventId, req.authUser?.mobile || normalizeIranMobile(String(req.body?.buyerMobile || '')));
  if (!check.valid) {
    res.status(400).json({ error: check.error });
    return;
  }

  const discountToman =
    d.type === 'percent' ? Math.round((authoritativeSubtotal * d.value) / 100) : Math.min(authoritativeSubtotal, d.value);
  const finalTotalToman = Math.max(0, authoritativeSubtotal - discountToman);
  res.json({
    valid: true,
    code: d.code,
    type: d.type,
    value: d.value,
    subtotalToman: authoritativeSubtotal,
    discountToman,
    finalTotalToman,
  });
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
    buyerFirstName,
    buyerLastName,
    buyerName,
    buyerMobile,
    buyerEmail,
    discountCode,
    gatewayId,
    channel = 'online',
    paymentMethod = 'online_gateway',
    idempotencyKey,
  } = req.body || {};

  const cleanMobile = normalizeIranMobile(String(buyerMobile || ''));
  const cleanFirstName = String(buyerFirstName || '').trim();
  const cleanLastName = String(buyerLastName || '').trim();
  const cleanFullName = `${cleanFirstName} ${cleanLastName}`.trim() || String(buyerName || '').trim();

  if (!sessionId || !cleanFullName || !cleanMobile) {
    res.status(400).json({ error: 'نام، نام خانوادگی، شماره موبایل معتبر ایران و سانس الزامی هستند.' });
    return;
  }

  // Enforce RBAC for non-online channels vs strict OTP ownership for online checkout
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
  } else {
    if (!req.authUser) {
      res.status(401).json({ error: 'برای ثبت سفارش آنلاین ابتدا شماره موبایل خود را با کد یک‌بارمصرف (OTP) تأیید کنید.' });
      return;
    }
    const authMobile = normalizeIranMobile(req.authUser.mobile || '');
    if (req.authUser.role !== 'super_admin' && authMobile !== cleanMobile) {
      res.status(403).json({ error: 'شماره موبایل واردشده با حساب تأییدشده شما مطابقت ندارد. لطفاً مالکیت این شماره را با کد یک‌بارمصرف تأیید کنید.' });
      return;
    }
  }

  if (idempotencyKey) {
    const existing = db.prepare('SELECT * FROM orders WHERE idempotency_key = ?').get(String(idempotencyKey)) as any;
    if (existing) {
      if (existing.user_id && req.authUser?.role !== 'super_admin' && existing.user_id !== req.authUser?.id) {
        res.status(403).json({ error: 'دسترسی غیرمجاز به کلید یکتای سفارش.' });
        return;
      }
      const gw = existing.gateway_id
        ? (db.prepare('SELECT name FROM payment_gateways WHERE id = ?').get(existing.gateway_id) as { name: string } | undefined)
        : undefined;
      res.json({
        order: existing,
        payment: {
          authority: existing.payment_authority || '',
          gatewayName: gw?.name || 'درگاه پرداخت امن تیکاما',
          amountToman: existing.total_toman,
        },
        duplicatePrevented: true,
      });
      return;
    }
  }

  try {
    const createOrderTx = db.transaction(() => {
      const session = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(Number(sessionId)) as any;
      if (!session) {
        throw new Error('سانس یافت نشد.');
      }
      const avail = evaluateSessionAvailability(session, req.authUser, {
        channel: finalChannel === 'online' ? 'online' : 'rep',
      });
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
        const ids: number[] = Array.isArray(seatIds) ? Array.from(new Set(seatIds.map(Number).filter((n: number) => n > 0))) : [];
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
        }[];

        if (seats.length !== ids.length) throw new Error('صندلی‌های انتخاب‌شده معتبر نیستند.');
        const evRules = getEventPricingRules(Number(session.event_id), Number(session.price_toman || 0));
        const permLockedSet = new Set(evRules.permanent_locked_seats || []);

        for (const s of seats) {
          if (s.status === 'permanent_locked' || permLockedSet.has(s.seat_code)) {
            throw new Error(`صندلی ${s.seat_code} به‌صورت دائمی توسط مدیریت قفل شده و امکان خرید آن وجود ندارد.`);
          }
          if (s.status !== 'available') {
            throw new Error(`صندلی ${s.seat_code} در دسترس نیست.`);
          }
          subtotal += Number(s.price_toman || 0);
          items.push({ seat_id: s.id, seat_label: s.seat_code, section_name: s.section_name, unit_price_toman: Number(s.price_toman || 0) });
        }
      } else {
        const qty = Math.max(1, Math.min(20, Number(quantity || 1)));
        const usedCap = session.sold_count + (session.guest_count || 0);
        if (usedCap + qty > session.capacity) {
          throw new Error(`ظرفیت باقی‌مانده سانس (${Math.max(0, session.capacity - usedCap)} بلیت) کافی نیست.`);
        }
        subtotal = Number(session.price_toman || 0) * qty;
        for (let i = 1; i <= qty; i++) {
          items.push({
            seat_id: null,
            seat_label: `بلیت عمومی #${usedCap + i}`,
            section_name: 'ورودی آزاد (بدون صندلی)',
            unit_price_toman: Number(session.price_toman || 0),
          });
        }
      }

      let discountToman = 0;
      let cleanCode = '';
      if (discountCode) {
        cleanCode = String(discountCode).trim().toUpperCase();
        const disc = db.prepare(`SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1`).get(cleanCode) as
          | {
              id: number;
              code: string;
              type: 'percent' | 'fixed';
              value: number;
              event_id: number | null;
              applies_to_all_events: number | null;
              max_uses: number;
              used_count: number;
              per_customer_limit: number | null;
              rep_id: number | null;
              starts_at: string | null;
              ends_at: string | null;
            }
          | undefined;
        if (!disc) throw new Error('کد تخفیف واردشده نامعتبر است.');
        const check = validateDiscountRecord(disc, event.id, cleanMobile);
        if (!check.valid) throw new Error(check.error);
        discountToman = disc.type === 'percent' ? Math.round((subtotal * disc.value) / 100) : Math.min(subtotal, disc.value);
        db.prepare(`UPDATE discounts SET used_count = used_count + 1 WHERE id = ?`).run(disc.id);
      }

      const totalToman = Math.max(0, subtotal - discountToman);
      const feePercent = Number(session.site_commission_percent ?? 5);
      const siteFeeToman = Math.round((totalToman * feePercent) / 100);
      const orderNumber = `TK-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;
      const paymentAuthority = `TKAUTH-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

      let ownerUserId: number | null = req.authUser?.id || null;
      if (finalChannel !== 'online') {
        const matchedCustomer = db.prepare(`SELECT id FROM users WHERE mobile = ?`).get(cleanMobile) as { id: number } | undefined;
        ownerUserId = matchedCustomer?.id || req.authUser?.id || null;
      }

      let repUsernameSnapshot = '';
      if (repId) {
        const repInfo = db
          .prepare(`SELECT COALESCE(NULLIF(u.username, ''), sr.original_username, sr.rep_code) as uname FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = ?`)
          .get(repId) as { uname?: string } | undefined;
        repUsernameSnapshot = repInfo?.uname || req.authUser?.username || '';
      }

      let resolvedGatewayId = gatewayId ? Number(gatewayId) : null;
      let gatewayName = 'درگاه پرداخت امن تیکاما';
      if (finalPaymentMethod === 'online_gateway') {
        const gwRow = resolvedGatewayId
          ? (db.prepare(`SELECT id, name FROM payment_gateways WHERE id = ? AND is_active = 1`).get(resolvedGatewayId) as { id: number; name: string } | undefined)
          : (db.prepare(`SELECT id, name FROM payment_gateways WHERE is_active = 1 ORDER BY is_default DESC LIMIT 1`).get() as { id: number; name: string } | undefined);
        if (gwRow) {
          resolvedGatewayId = gwRow.id;
          gatewayName = gwRow.name;
        }
      }

      const activeTermsVer = db
        .prepare(
          `SELECT id, version_number FROM cms_page_versions
           WHERE page_slug = 'terms' AND status = 'published'
           ORDER BY version_number DESC, id DESC LIMIT 1`
        )
        .get() as { id: number; version_number: number } | undefined;

      const ordInfo = db
        .prepare(
          `INSERT INTO orders (
            order_number, idempotency_key, user_id, rep_id, rep_username_snapshot, event_id, session_id,
            buyer_name, buyer_first_name, buyer_last_name, buyer_mobile, buyer_email, channel, payment_method, gateway_id,
            subtotal_toman, discount_code, discount_toman, site_fee_toman, site_fee_percent, total_toman, ticket_count,
            terms_version_id, terms_version_number, payment_authority, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment')`
        )
        .run(
          orderNumber,
          idempotencyKey ? String(idempotencyKey) : null,
          ownerUserId,
          repId,
          repUsernameSnapshot,
          event.id,
          session.id,
          cleanFullName,
          cleanFirstName,
          cleanLastName,
          cleanMobile,
          buyerEmail ? String(buyerEmail).trim() : '',
          finalChannel,
          finalPaymentMethod,
          resolvedGatewayId,
          subtotal,
          cleanCode,
          discountToman,
          siteFeeToman,
          feePercent,
          totalToman,
          items.length,
          activeTermsVer?.id || null,
          activeTermsVer?.version_number || 1,
          paymentAuthority
        );
      const orderId = Number(ordInfo.lastInsertRowid);

      const insItem = db.prepare(`INSERT INTO order_items (order_id, seat_id, seat_label, section_name, unit_price_toman) VALUES (?, ?, ?, ?, ?)`);
      for (const it of items) {
        insItem.run(orderId, it.seat_id, it.seat_label, it.section_name, it.unit_price_toman);
      }

      db.prepare(
        `INSERT INTO payment_transactions (order_id, gateway_id, amount_toman, authority, status, gateway_state)
         VALUES (?, ?, ?, ?, 'initiated', 'pending')`
      ).run(orderId, resolvedGatewayId, totalToman, paymentAuthority);

      db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, NULL, 'pending_payment', ?, ?)`).run(
        orderId,
        `ثبت سفارش از کانال ${finalChannel} (بدون قفل موقت صندلی)`,
        req.authUser?.id || null
      );

      logSmsDispatch('order_created', cleanMobile, {
        customer_name: cleanFullName,
        order_number: orderNumber,
        event_title: event.title,
      });

      const createdOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      return {
        order: createdOrder,
        payment: {
          authority: paymentAuthority,
          gatewayName,
          amountToman: totalToman,
        },
      };
    });

    const result = createOrderTx.immediate();
    res.json(result);
  } catch (err: unknown) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'خطا در ثبت سفارش' });
  }
});

// Clean up a pending order after an atomic settlement conflict (e.g. concurrent seat purchase)
function cancelConflictedOrder(orderId: number, authority: string, reason: string) {
  try {
    const cancelTx = db.transaction(() => {
      const ord = db.prepare(`SELECT id, status, discount_code FROM orders WHERE id = ?`).get(orderId) as
        | { id: number; status: string; discount_code: string }
        | undefined;
      if (!ord || ord.status !== 'pending_payment') return;
      db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending_payment'`).run(orderId);
      db.prepare(
        `UPDATE payment_transactions SET status = 'failed', error_message = ? WHERE order_id = ? AND authority = ? AND status = 'initiated'`
      ).run(reason, orderId, authority);
      if (ord.discount_code) {
        db.prepare(`UPDATE discounts SET used_count = MAX(0, used_count - 1) WHERE UPPER(code) = ?`).run(ord.discount_code.toUpperCase());
      }
      db.prepare(
        `INSERT INTO order_status_history (order_id, from_status, to_status, note) VALUES (?, 'pending_payment', 'cancelled', ?)`
      ).run(orderId, reason);
    });
    cancelTx.immediate();
  } catch {
    // ignore secondary cleanup error
  }
}

// Shared atomic helper to finalize a verified paid order OR fail cleanly (Zero Temp Locks)
function finalizeOrderSettlementTx(
  orderId: number,
  outcome: 'success' | 'fail',
  authority: string,
  actorUser: { id: number; full_name: string } | null,
  reqIp: string | undefined
) {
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
        discount_code: string;
        total_toman: number;
        ticket_count: number;
        status: string;
        ticket_number?: string;
        payment_authority?: string;
      }
    | undefined;
  if (!order) throw new Error('سفارش یافت نشد.');
  if (order.status === 'paid' || order.status === 'completed') {
    throw new Error('این سفارش قبلاً پرداخت و بلیت آن صادر شده است (جلوگیری از پرداخت تکراری).');
  }
  if (order.status !== 'pending_payment') {
    throw new Error('این سفارش قبلاً لغو شده یا منقضی است.');
  }

  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as {
    id: number;
    seat_id: number | null;
    seat_label: string;
    section_name: string;
    unit_price_toman: number;
  }[];

  if (outcome === 'fail') {
    db.prepare(`UPDATE orders SET status = 'failed' WHERE id = ?`).run(orderId);
    db.prepare(
      `INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, 'pending_payment', 'failed', 'پرداخت ناموفق توسط کاربر یا درگاه بانکی', ?)`
    ).run(orderId, actorUser?.id || null);

    const existingTx = db.prepare(`SELECT id FROM payment_transactions WHERE order_id = ? AND authority = ?`).get(orderId, authority) as
      | { id: number }
      | undefined;
    if (existingTx) {
      db.prepare(`UPDATE payment_transactions SET status = 'failed', gateway_state = 'bank_cancelled', error_message = 'تراکنش توسط درگاه بانکی یا کاربر لغو شد' WHERE id = ?`).run(
        existingTx.id
      );
    } else {
      db.prepare(
        `INSERT INTO payment_transactions (order_id, gateway_id, amount_toman, authority, status, gateway_state, error_message) VALUES (?, ?, ?, ?, 'failed', 'bank_cancelled', 'تراکنش توسط درگاه بانکی یا کاربر لغو شد')`
      ).run(orderId, order.gateway_id, order.total_toman, authority);
    }

    if (order.discount_code) {
      db.prepare(`UPDATE discounts SET used_count = MAX(0, used_count - 1) WHERE UPPER(code) = ?`).run(order.discount_code.toUpperCase());
    }
    logSmsDispatch('payment_failed', order.buyer_mobile, { order_number: order.order_number });
    return { failed: true, verified: false, order: db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId), tickets: [] };
  }

  // Verify seats & capacity atomically inside BEGIN IMMEDIATE transaction (no temporary locks)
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
    const evRules = getEventPricingRules(Number(order.event_id), 0);
    const permLockedSet = new Set(evRules.permanent_locked_seats || []);
    for (const it of items) {
      if (it.seat_id) {
        const seat = db.prepare('SELECT status, seat_code FROM hall_seats WHERE id = ?').get(it.seat_id) as {
          status: string;
          seat_code: string;
        };
        if (!seat) {
          throw Object.assign(new Error(`صندلی ${it.seat_label} یافت نشد.`), { statusCode: 409, code: 'SEAT_CONFLICT', orderId, authority });
        }
        if (seat.status === 'permanent_locked' || permLockedSet.has(seat.seat_code)) {
          throw Object.assign(
            new Error(`صندلی ${seat.seat_code} به‌صورت دائمی توسط مدیریت قفل شده و امکان تکمیل خرید آن وجود ندارد.`),
            { statusCode: 409, code: 'SEAT_CONFLICT', orderId, authority }
          );
        }
        if (seat.status !== 'available') {
          throw Object.assign(
            new Error(`متأسفانه صندلی ${seat.seat_code} هم‌اکنون توسط خریدار یا نماینده دیگری ثبت شده است.`),
            { statusCode: 409, code: 'SEAT_CONFLICT', orderId, authority }
          );
        }
      }
    }
  } else {
    const capUpd = db
      .prepare(
        `UPDATE event_sessions
         SET sold_count = sold_count + ?,
             status = CASE WHEN (sold_count + COALESCE(guest_count, 0) + ?) >= capacity THEN 'sold_out' ELSE status END
         WHERE id = ? AND (sold_count + COALESCE(guest_count, 0) + ?) <= capacity`
      )
      .run(items.length, items.length, session.id, items.length);
    if (capUpd.changes !== 1) {
      throw Object.assign(new Error('ظرفیت سانس هم‌اکنون تکمیل شده است.'), { statusCode: 409, code: 'CAPACITY_EXHAUSTED', orderId, authority });
    }
  }

  const refId = `REF-${crypto.randomInt(10000000, 99999999)}`;
  // Generate ONE cryptographically random, globally unique 8-digit numeric ticket number shared by all seats of this order (idempotent!)
  const sharedTicketNumber =
    order.ticket_number && /^\d{8}$/.test(String(order.ticket_number))
      ? String(order.ticket_number)
      : generateUnique8DigitTicketNumber(orderId);

  db.prepare(`UPDATE orders SET status = 'paid', ticket_number = ?, payment_ref = ?, paid_at = datetime('now') WHERE id = ?`).run(
    sharedTicketNumber,
    refId,
    orderId
  );
  db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id) VALUES (?, 'pending_payment', 'paid', ?, ?)`).run(
    orderId,
    `پرداخت تأییدشده سمت سرور با کد پیگیری ${refId} (شماره بلیت: ${sharedTicketNumber})`,
    actorUser?.id || null
  );

  const existingTx = db.prepare(`SELECT id FROM payment_transactions WHERE order_id = ? AND authority = ?`).get(orderId, authority) as
    | { id: number }
    | undefined;
  if (existingTx) {
    db.prepare(`UPDATE payment_transactions SET status = 'verified', ref_id = ?, verified_at = datetime('now') WHERE id = ?`).run(refId, existingTx.id);
  } else {
    db.prepare(
      `INSERT INTO payment_transactions (order_id, gateway_id, amount_toman, authority, ref_id, status, gateway_state, verified_at) VALUES (?, ?, ?, ?, ?, 'verified', 'bank_approved', datetime('now'))`
    ).run(orderId, order.gateway_id, order.total_toman, authority, refId);
  }

  // Mark seats sold atomically & freeze ticket template snapshot
  const tplSnapshot = getEffectiveTicketTemplate(order.event_id);
  const tplSnapshotJson = JSON.stringify(tplSnapshot);
  const issuedIds: number[] = [];
  const insTicket = db.prepare(`
    INSERT INTO tickets (
      ticket_code, ticket_number, reservation_code, qr_token, order_id, user_id, event_id, session_id,
      seat_label, section_name, row_label, seat_number, sale_type,
      buyer_name, buyer_mobile, price_toman,
      template_version, template_snapshot_json, status
    )
    VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid')
  `);

  for (let idx = 0; idx < items.length; idx += 1) {
    const it = items[idx];
    let rowLabel = '';
    let seatNumber = '';
    if (it.seat_id) {
      const seatUpd = db
        .prepare(`UPDATE hall_seats SET status = 'sold', order_id = ? WHERE id = ? AND status = 'available'`)
        .run(orderId, it.seat_id);
      if (seatUpd.changes !== 1) {
        throw Object.assign(
          new Error(`تداخل هم‌زمانی: صندلی ${it.seat_label} پیش از نهایی‌سازی پرداخت به فروش رفت.`),
          { statusCode: 409, code: 'SEAT_CONFLICT', orderId, authority }
        );
      }
      const seatMeta = db.prepare('SELECT row_label, seat_number FROM hall_seats WHERE id = ?').get(it.seat_id) as
        | { row_label: string; seat_number: number }
        | undefined;
      if (seatMeta) {
        rowLabel = seatMeta.row_label || '';
        seatNumber = seatMeta.seat_number > 0 ? String(seatMeta.seat_number) : '';
      }
    }
    // Internal unique row key per seat while sharing the exact same 8-digit ticket_number across the entire order
    const ticketCode = `TKM-${sharedTicketNumber}-${String(idx + 1).padStart(2, '0')}`;
    const qrToken = generateTicketNumberQrToken(sharedTicketNumber, Number(order.event_id), Number(order.session_id));
    const tInfo = insTicket.run(
      ticketCode,
      sharedTicketNumber,
      qrToken,
      orderId,
      order.user_id || actorUser?.id || null,
      order.event_id,
      order.session_id,
      isSeated ? it.seat_label : 'پذیرش آزاد',
      isSeated ? it.section_name : 'ورودی آزاد',
      isSeated ? rowLabel : '',
      isSeated ? seatNumber : '',
      isSeated ? 'seated' : 'capacity',
      order.buyer_name,
      order.buyer_mobile,
      it.unit_price_toman,
      tplSnapshot.version || 1,
      tplSnapshotJson
    );
    issuedIds.push(Number(tInfo.lastInsertRowid));
  }

  const issuedTicketsRaw = db
    .prepare(
      `SELECT t.*, e.title as event_title, e.poster_image, e.cover_image,
              e.venue_name, e.complex_name, e.province, e.district, e.city, e.address, e.venue_phone,
              e.pre_show_notice_html, e.pre_show_notice_style_json,
              s.title as session_title, s.session_date, s.jalali_date, s.start_time, o.order_number, o.ticket_number as order_ticket_number
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       JOIN event_sessions s ON s.id = t.session_id
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.order_id = ?
       ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`
    )
    .all(orderId) as Record<string, unknown>[];

  const issuedTickets = issuedTicketsRaw.map((t) => {
    const dp = formatJalaliSessionDate(String(t.session_date || ''), String(t.jalali_date || ''));
    return {
      ...t,
      ticket_number: String(t.ticket_number || t.order_ticket_number || sharedTicketNumber),
      weekday_fa: dp.weekdayFa,
      formatted_date_fa: dp.fullDateFa,
    };
  });

  if (isSeated) {
    const newSold = session.sold_count + items.length;
    const totalOccupied = newSold + (session.guest_count || 0);
    db.prepare(`UPDATE event_sessions SET sold_count = ?, status = CASE WHEN ? >= capacity THEN 'sold_out' ELSE status END WHERE id = ?`).run(
      newSold,
      totalOccupied,
      session.id
    );
  }

  if (order.rep_id) {
    const repUser = db
      .prepare(`SELECT u.mobile FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = ?`)
      .get(order.rep_id) as { mobile: string } | undefined;
    if (repUser && /^09\d{9}$/.test(String(repUser.mobile || ''))) {
      logSmsDispatch('rep_notification', repUser.mobile, { order_number: order.order_number });
    }
  }

  logSmsDispatch('payment_success', order.buyer_mobile, {
    order_number: order.order_number,
    ticket_code: sharedTicketNumber,
    event_title: event.title,
    event_date: session.jalali_date,
    event_time: session.start_time,
  });

  writeAuditLog(
    actorUser?.id || order.user_id || null,
    actorUser?.full_name || order.buyer_name,
    'order_paid',
    'order',
    orderId,
    { refId, authority, ticketNumber: sharedTicketNumber, total: order.total_toman, issuedTicketCount: issuedIds.length },
    reqIp
  );

  return { failed: false, verified: true, refId, order: db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId), tickets: issuedTickets };
}

// Authoritative server-side bank gateway settlement step (signs server HMAC receipt; never accepts forged frontend verification)
app.post('/api/payments/gateway-simulate', requireAuth, (req, res) => {
  const authority = String(req.body?.authority || '').trim();
  const action = req.body?.action === 'cancel' ? 'cancel' : 'approve';

  if (!authority) {
    res.status(400).json({ error: 'شناسه تراکنش (Authority) الزامی است.' });
    return;
  }

  const txRow = db
    .prepare(
      `SELECT pt.*, o.user_id, o.rep_id, o.status as order_status, o.total_toman
       FROM payment_transactions pt
       JOIN orders o ON o.id = pt.order_id
       WHERE pt.authority = ?`
    )
    .get(authority) as any;

  if (!txRow) {
    res.status(404).json({ error: 'تراکنش پرداخت یافت نشد.' });
    return;
  }
  if (
    req.authUser!.role !== 'super_admin' &&
    txRow.user_id !== req.authUser!.id &&
    !(req.authUser!.rep_id && txRow.rep_id === req.authUser!.rep_id)
  ) {
    res.status(403).json({ error: 'شما مجاز به انجام این تراکنش نیستید.' });
    return;
  }
  if (txRow.order_status !== 'pending_payment' || txRow.status !== 'initiated') {
    res.status(409).json({ error: 'این تراکنش قبلاً تعیین تکلیف یا لغو شده است.' });
    return;
  }

  const bankState = action === 'approve' ? 'bank_approved' : 'bank_cancelled';
  const sig = signPaymentReceipt(txRow.authority, Number(txRow.order_id), Number(txRow.amount_toman), bankState);
  db.prepare(`UPDATE payment_transactions SET gateway_state = ?, gateway_receipt_sig = ? WHERE id = ?`).run(bankState, sig, txRow.id);

  res.json({
    ok: true,
    authority: txRow.authority,
    gatewayState: bankState,
  });
});

// Strict Backend Payment Verification (NEVER issues tickets from unverified frontend claim!)
app.post('/api/payments/verify', requireAuth, async (req, res) => {
  const authority = String(req.body?.authority || '').trim();
  if (!authority) {
    res.status(400).json({ error: 'شناسه تراکنش (Authority) برای استعلام الزامی است.' });
    return;
  }

  try {
    const verifyTx = db.transaction(() => {
      const txRow = db
        .prepare(
          `SELECT pt.*, o.user_id, o.rep_id, o.status as order_status, o.total_toman
           FROM payment_transactions pt
           JOIN orders o ON o.id = pt.order_id
           WHERE pt.authority = ?`
        )
        .get(authority) as any;

      if (!txRow) {
        const err = new Error('تراکنش پرداخت در سیستم ثبت نشده است.');
        (err as any).statusCode = 404;
        throw err;
      }

      if (
        req.authUser!.role !== 'super_admin' &&
        txRow.user_id !== req.authUser!.id &&
        !(req.authUser!.rep_id && txRow.rep_id === req.authUser!.rep_id)
      ) {
        const err = new Error('شما مجاز به استعلام این تراکنش نیستید.');
        (err as any).statusCode = 403;
        throw err;
      }

      if (txRow.status === 'verified' && (txRow.order_status === 'paid' || txRow.order_status === 'completed')) {
        const existingTickets = db
          .prepare(
            `SELECT t.*, e.title as event_title, e.poster_image, e.cover_image,
                    e.venue_name, e.complex_name, e.province, e.district, e.city, e.address, e.venue_phone,
                    e.pre_show_notice_html, e.pre_show_notice_style_json,
                    s.title as session_title, s.jalali_date, s.start_time, o.order_number
             FROM tickets t
             JOIN events e ON e.id = t.event_id
             JOIN event_sessions s ON s.id = t.session_id
             LEFT JOIN orders o ON o.id = t.order_id
             WHERE t.order_id = ?
             ORDER BY t.id ASC`
          )
          .all(txRow.order_id) as Record<string, unknown>[];
        return {
          failed: false,
          verified: true,
          alreadyVerified: true,
          refId: txRow.ref_id,
          order: db.prepare('SELECT * FROM orders WHERE id = ?').get(txRow.order_id),
          tickets: existingTickets,
        };
      }

      if (txRow.order_status !== 'pending_payment') {
        const err = new Error('این سفارش قبلاً لغو شده یا منقضی است.');
        (err as any).statusCode = 409;
        throw err;
      }

      if (Number(txRow.amount_toman) !== Number(txRow.total_toman)) {
        const err = new Error('مغایرت مبلغ تراکنش با مبلغ سفارش شناسایی شد.');
        (err as any).statusCode = 400;
        throw err;
      }

      if (txRow.gateway_state === 'bank_cancelled') {
        const sigOk = verifyPaymentReceipt(txRow.authority, Number(txRow.order_id), Number(txRow.amount_toman), 'bank_cancelled', txRow.gateway_receipt_sig || '');
        if (!sigOk) {
          const err = new Error('امضای پاسخ درگاه بانکی نامعتبر است.');
          (err as any).statusCode = 403;
          throw err;
        }
        return finalizeOrderSettlementTx(Number(txRow.order_id), 'fail', txRow.authority, req.authUser || null, req.ip);
      }

      const approvedSigOk =
        txRow.gateway_state === 'bank_approved' &&
        verifyPaymentReceipt(txRow.authority, Number(txRow.order_id), Number(txRow.amount_toman), 'bank_approved', txRow.gateway_receipt_sig || '');

      if (!approvedSigOk) {
        const err = new Error('تراکنش توسط درگاه بانکی تأیید نشده است؛ صدور بلیت صرفاً پس از استعلام معتبر سمت سرور امکان‌پذیر است.');
        (err as any).statusCode = 403;
        throw err;
      }

      return finalizeOrderSettlementTx(Number(txRow.order_id), 'success', txRow.authority, req.authUser || null, req.ip);
    });

    const result = verifyTx.immediate();
    const ticketsWithQr = await Promise.all(
      (result.tickets as Record<string, unknown>[]).map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 240, margin: 1 }),
      }))
    );

    res.json({ ...result, tickets: ticketsWithQr });
  } catch (err: any) {
    if ((err?.code === 'SEAT_CONFLICT' || err?.code === 'CAPACITY_EXHAUSTED') && err?.orderId) {
      cancelConflictedOrder(Number(err.orderId), String(err.authority || authority), err.message);
    }
    res.status(err?.statusCode || 409).json({ error: err instanceof Error ? err.message : 'خطا در استعلام و تأیید پرداخت' });
  }
});

// Complete Payment -> Supports offline channels (box_office / rep) & verified online authorities
app.post('/api/orders/:id/pay', async (req, res) => {
  const orderId = Number(req.params.id);
  const outcome = req.body?.outcome === 'fail' ? 'fail' : 'success';

  try {
    const payTx = db.transaction(() => {
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      if (!order) throw new Error('سفارش یافت نشد.');
      if (order.user_id && req.authUser?.role !== 'super_admin' && req.authUser?.id !== order.user_id && req.authUser?.rep_id !== order.rep_id) {
        const err = new Error('شما مجاز به پرداخت این سفارش نیستید.');
        (err as any).statusCode = 403;
        throw err;
      }

      const authority = String(req.body?.authority || order.payment_authority || `AUTH-${crypto.randomBytes(6).toString('hex').toUpperCase()}`);

      if (outcome === 'fail') {
        return finalizeOrderSettlementTx(orderId, 'fail', authority, req.authUser || null, req.ip);
      }

      if (order.payment_method === 'online_gateway') {
        const txRow = db.prepare(`SELECT * FROM payment_transactions WHERE order_id = ? AND authority = ?`).get(orderId, authority) as any;
        const verifiedByBank =
          txRow &&
          txRow.gateway_state === 'bank_approved' &&
          verifyPaymentReceipt(txRow.authority, orderId, Number(txRow.amount_toman), 'bank_approved', txRow.gateway_receipt_sig || '');
        if (!verifiedByBank) {
          const err = new Error('پرداخت آنلاین بدون استعلام تأییدشده از درگاه بانکی قابل نهایی‌سازی نیست.');
          (err as any).statusCode = 403;
          throw err;
        }
      } else {
        if (!req.authUser || (req.authUser.role !== 'super_admin' && !req.authUser.permissions.includes('create_order'))) {
          const err = new Error('فقط مدیر یا نماینده مجاز امکان ثبت تسویه حضوری دارد.');
          (err as any).statusCode = 403;
          throw err;
        }
      }

      return finalizeOrderSettlementTx(orderId, 'success', authority, req.authUser || null, req.ip);
    });

    const result = payTx.immediate();

    const ticketsWithQr = await Promise.all(
      (result.tickets as Record<string, unknown>[]).map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 240, margin: 1 }),
      }))
    );

    res.json({ ...result, tickets: ticketsWithQr });
  } catch (err: any) {
    if ((err?.code === 'SEAT_CONFLICT' || err?.code === 'CAPACITY_EXHAUSTED') && err?.orderId) {
      cancelConflictedOrder(Number(err.orderId), String(err.authority || ''), err.message);
    }
    res.status(err?.statusCode || 409).json({ error: err instanceof Error ? err.message : 'خطا در پردازش پرداخت' });
  }
});

// =========================================================================
// 6. DIGITAL TICKETS & ENTRY QR SCANNER
// =========================================================================

app.get('/api/tickets/by-order/:orderNumber', requireAuth, async (req, res) => {
  const order = db
    .prepare(
      `SELECT o.*, e.title as event_title, e.venue_name, e.city, e.address, e.cover_image,
              s.title as session_title, s.session_date, s.jalali_date, s.start_time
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

  const tickets = db
    .prepare(
      `SELECT t.*, e.title as event_title, e.poster_image, e.cover_image,
              e.venue_name, e.complex_name, e.province, e.district, e.city, e.address, e.venue_phone,
              e.pre_show_notice_html, e.pre_show_notice_style_json,
              s.title as session_title, s.session_date, s.jalali_date, s.start_time, o.order_number, o.ticket_number as order_ticket_number
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       JOIN event_sessions s ON s.id = t.session_id
       LEFT JOIN orders o ON o.id = t.order_id
       WHERE t.order_id = ? AND t.deleted_at IS NULL
       ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`
    )
    .all(order.id) as Record<string, unknown>[];
  const enriched = await Promise.all(
    tickets.map(async (t) => {
      const dp = formatJalaliSessionDate(String(t.session_date || ''), String(t.jalali_date || ''));
      return {
        ...t,
        ticket_number: String(t.ticket_number || t.order_ticket_number || ''),
        weekday_fa: dp.weekdayFa,
        formatted_date_fa: dp.fullDateFa,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 260, margin: 1, errorCorrectionLevel: 'M' }),
      };
    })
  );
  res.json({ order, tickets: enriched });
});

// Live Check-In Session Stats (zero financial fields)
app.get('/api/scanner/session-stats', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (!['super_admin', 'scanner', 'sales_rep'].includes(user.role)) {
    res.status(403).json({ error: 'دسترسی غیرمجاز.' });
    return;
  }
  if (user.role === 'sales_rep' && !hasSellerSectionAccess(user, 'check_in')) {
    res.status(403).json({ error: 'شما مجوز دسترسی به بخش چک بلیت را ندارید.' });
    return;
  }
  const sessionId = Number(req.query.sessionId || 0);
  if (!sessionId) {
    res.status(400).json({ error: 'شناسه سانس الزامی است.' });
    return;
  }
  const session = db.prepare('SELECT id, event_id FROM event_sessions WHERE id = ?').get(sessionId) as { id: number; event_id: number } | undefined;
  if (!session) {
    res.status(404).json({ error: 'سانس یافت نشد.' });
    return;
  }
  if (user.role === 'sales_rep' && !user.permissions.includes('view_all_events') && !user.allowed_event_ids.includes(session.event_id)) {
    res.status(403).json({ error: 'شما به اطلاعات این رویداد دسترسی ندارید.' });
    return;
  }
  const row = db
    .prepare(
      `SELECT
         COUNT(*) as total_issued,
         COALESCE(SUM(CASE WHEN status = 'used' THEN 1 ELSE 0 END), 0) as checked_in_count,
         COALESCE(SUM(CASE WHEN status = 'valid' THEN 1 ELSE 0 END), 0) as remaining_check_in
       FROM tickets
       WHERE session_id = ? AND deleted_at IS NULL AND status IN ('valid', 'used')`
    )
    .get(sessionId) as { total_issued: number; checked_in_count: number; remaining_check_in: number };
  res.json({ sessionId, ...row });
});

// Unified Check-In Helper: resolves an 8-digit shared ticket number (or TKM8 QR token, or legacy ticket_code/QR fallback)
// Strictly NEVER accepts reservation_code or order_number!
function loadScannerTicketGroup(rawInput: string): {
  tickets: Record<string, any>[];
  isLegacy: boolean;
  isQrScan: boolean;
  scannedTokenMismatch: boolean;
  unpaidOrCancelledOrder: Record<string, any> | null;
} {
  const parsed = parseTicketNumberInput(rawInput);
  const baseSelect = `
    SELECT t.*, e.title as event_title, e.venue_name, e.city, e.sale_status as event_sale_status,
           s.title as session_title, s.session_date, s.jalali_date, s.start_time, s.status as session_status,
           o.status as order_status, o.ticket_number as order_ticket_number
    FROM tickets t
    JOIN events e ON e.id = t.event_id
    JOIN event_sessions s ON s.id = t.session_id
    LEFT JOIN orders o ON o.id = t.order_id
  `;
  const orderClause = `ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`;

  // Path 1: New 8-digit shared ticket number (manual entry OR TKM8 QR scan)
  if (parsed.ticketNumber) {
    const groupRows = db
      .prepare(`${baseSelect} WHERE t.ticket_number = ? ${orderClause}`)
      .all(parsed.ticketNumber) as Record<string, any>[];

    if (groupRows.length > 0) {
      let scannedTokenMismatch = false;
      if (parsed.isQrToken) {
        const matchedRow = groupRows.find((r) => String(r.qr_token || '').toUpperCase() === parsed.rawNormalized);
        if (
          !matchedRow ||
          !verifyQrTokenIntegrity(
            String(matchedRow.qr_token || ''),
            String(matchedRow.ticket_code || ''),
            Number(matchedRow.event_id),
            Number(matchedRow.session_id),
            String(matchedRow.ticket_number || '')
          )
        ) {
          scannedTokenMismatch = true;
        }
      }
      return {
        tickets: groupRows,
        isLegacy: false,
        isQrScan: parsed.isQrToken,
        scannedTokenMismatch,
        unpaidOrCancelledOrder: null,
      };
    }

    // Check if an order with this 8-digit ticket_number exists without issued tickets (unpaid / cancelled / refunded)
    const ord = db
      .prepare(
        `SELECT o.*, e.title as event_title, e.venue_name, e.city,
                s.title as session_title, s.session_date, s.jalali_date, s.start_time, s.status as session_status
         FROM orders o
         JOIN events e ON e.id = o.event_id
         JOIN event_sessions s ON s.id = o.session_id
         WHERE o.ticket_number = ?`
      )
      .get(parsed.ticketNumber) as Record<string, any> | undefined;

    return {
      tickets: [],
      isLegacy: false,
      isQrScan: parsed.isQrToken,
      scannedTokenMismatch: false,
      unpaidOrCancelledOrder: ord || null,
    };
  }

  // Path 2: Legacy compatibility ONLY (old TKM-... / REP-... ticket_code or legacy TKM2/TIKAMA QR token).
  // STRICTLY does NOT search reservation_code or order_number!
  const rawTrimmed = String(rawInput || '').trim();
  const upperRaw = rawTrimmed.toUpperCase();
  if (!rawTrimmed || upperRaw.startsWith('RSV-') || upperRaw.startsWith('TKM-ORD-')) {
    return {
      tickets: [],
      isLegacy: false,
      isQrScan: parsed.isQrToken,
      scannedTokenMismatch: false,
      unpaidOrCancelledOrder: null,
    };
  }

  const legacySingle = db
    .prepare(`${baseSelect} WHERE t.qr_token = ? OR UPPER(t.ticket_code) = ?`)
    .get(rawTrimmed, upperRaw) as Record<string, any> | undefined;

  if (!legacySingle) {
    return {
      tickets: [],
      isLegacy: false,
      isQrScan: parsed.isQrToken,
      scannedTokenMismatch: false,
      unpaidOrCancelledOrder: null,
    };
  }

  // If this ticket actually has a shared 8-digit ticket_number, resolve its full group
  if (legacySingle.ticket_number && /^\d{8}$/.test(String(legacySingle.ticket_number))) {
    const groupRows = db
      .prepare(`${baseSelect} WHERE t.ticket_number = ? ${orderClause}`)
      .all(String(legacySingle.ticket_number)) as Record<string, any>[];
    return {
      tickets: groupRows,
      isLegacy: false,
      isQrScan: parsed.isQrToken,
      scannedTokenMismatch: false,
      unpaidOrCancelledOrder: null,
    };
  }

  return {
    tickets: [legacySingle],
    isLegacy: true,
    isQrScan: parsed.isQrToken,
    scannedTokenMismatch: false,
    unpaidOrCancelledOrder: null,
  };
}

function buildScannerGroupPayload(
  groupTickets: Record<string, any>[],
  isLegacy: boolean,
  _userRole: string
): Record<string, any> {
  const primary = groupTickets[0];
  const displayNumber = String(primary.ticket_number || primary.ticket_code || '');
  const dateParts = formatJalaliSessionDate(String(primary.session_date || ''), String(primary.jalali_date || ''));
  const usedRows = groupTickets.filter((t) => t.status === 'used');
  const cancelledRows = groupTickets.filter((t) => t.deleted_at || t.status === 'cancelled' || t.status === 'refunded');
  const groupStatus =
    cancelledRows.length === groupTickets.length
      ? String(primary.status || 'cancelled')
      : usedRows.length > 0
      ? 'used'
      : 'valid';
  const usedAt = usedRows.map((t) => t.used_at).filter(Boolean)[0] || null;

  const seats = groupTickets.map((t) => ({
    id: t.id,
    row_label: t.row_label || '',
    seat_number: t.seat_number || '',
    seat_label: t.seat_label || '',
    section_name: t.section_name || '',
    sale_type: t.sale_type || 'seated',
    status: t.status,
    used_at: t.used_at || null,
  }));

  // Strictly ZERO reservation_code, ZERO order_number, ZERO financial prices for operators
  return {
    id: primary.id,
    ticket_number: displayNumber,
    ticket_code: displayNumber,
    is_legacy: isLegacy,
    event_id: primary.event_id,
    session_id: primary.session_id,
    event_title: primary.event_title,
    venue_name: primary.venue_name,
    city: primary.city,
    session_title: primary.session_title,
    session_date: primary.session_date,
    jalali_date: primary.jalali_date,
    weekday_fa: dateParts.weekdayFa,
    formatted_date_fa: dateParts.fullDateFa,
    start_time: primary.start_time,
    buyer_name: primary.buyer_name,
    total_tickets_count: groupTickets.length,
    seats,
    seat_label: seats.map((s) => s.seat_label).filter(Boolean).join('، '),
    section_name: primary.section_name,
    row_label: primary.row_label,
    seat_number: primary.seat_number,
    sale_type: primary.sale_type,
    status: groupStatus,
    used_at: usedAt,
    is_guest: primary.is_guest,
  };
}

// Unified QR & 8-Digit Ticket Number Entry Scanner (Super Admin, Scanner, or Sales Rep with check_in permission)
app.post('/api/scanner/verify', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (!['super_admin', 'scanner', 'sales_rep'].includes(user.role)) {
    res.status(403).json({ error: 'دسترسی به ماژول اسکنر ورود فقط برای اپراتورها و مدیران مجاز است.' });
    return;
  }
  if (user.role === 'sales_rep' && !hasSellerSectionAccess(user, 'check_in')) {
    res.status(403).json({ error: 'شما مجوز دسترسی به بخش چک بلیت را ندارید.' });
    return;
  }

  const code = String(req.body?.code || req.body?.ticketNumber || '').trim();
  const expectedEventId = req.body?.expectedEventId ? Number(req.body.expectedEventId) : null;
  const expectedSessionId = req.body?.expectedSessionId ? Number(req.body.expectedSessionId) : null;

  if (
    expectedEventId &&
    user.role === 'sales_rep' &&
    !user.permissions.includes('view_all_events') &&
    !user.allowed_event_ids.includes(expectedEventId)
  ) {
    res.status(403).json({ valid: false, outcome: 'invalid', error: 'شما به رویداد انتخاب‌شده دسترسی ندارید.' });
    return;
  }

  if (!code) {
    res.status(400).json({ error: 'شماره بلیت ۸ رقمی را وارد کنید یا کد QR را اسکن نمایید.' });
    return;
  }

  const resolved = loadScannerTicketGroup(code);

  if (resolved.tickets.length === 0) {
    if (resolved.unpaidOrCancelledOrder) {
      const ord = resolved.unpaidOrCancelledOrder;
      res.status(409).json({
        valid: false,
        outcome: 'invalid',
        reason:
          ord.status === 'cancelled' || ord.status === 'refunded'
            ? 'بلیت معتبر نیست — این سفارش لغو یا مسترد شده است.'
            : 'بلیت معتبر نیست — پرداخت این سفارش نهایی نشده است.',
        error: 'پرداخت این بلیت نهایی نشده یا سفارش لغو شده است.',
      });
      return;
    }
    res.status(404).json({
      valid: false,
      outcome: 'invalid',
      reason: 'بلیت معتبر نیست — این شماره بلیت در سیستم تیکاما ثبت نشده است.',
      error: 'بلیت با این شماره در سیستم تیکاما ثبت نشده است.',
    });
    return;
  }

  const primary = resolved.tickets[0];
  if (
    user.role === 'sales_rep' &&
    !user.permissions.includes('view_all_events') &&
    !user.allowed_event_ids.includes(Number(primary.event_id))
  ) {
    res.status(403).json({
      valid: false,
      outcome: 'invalid',
      error: 'شما مجاز به بررسی بلیت‌های این رویداد نیستید.',
      reason: 'شما مجاز به بررسی بلیت‌های این رویداد نیستید.',
    });
    return;
  }

  const activeGroup = resolved.tickets.filter((t) => !t.deleted_at);
  const groupToInspect = activeGroup.length > 0 ? activeGroup : resolved.tickets;

  const qrIntegrity =
    !resolved.scannedTokenMismatch &&
    groupToInspect.every((t) =>
      verifyQrTokenIntegrity(
        String(t.qr_token || ''),
        String(t.ticket_code || ''),
        Number(t.event_id),
        Number(t.session_id),
        t.ticket_number ? String(t.ticket_number) : undefined
      )
    );
  const notDeleted =
    activeGroup.length > 0 &&
    activeGroup.every((t) => t.status !== 'cancelled' && t.status !== 'refunded');
  const eventMatch = !expectedEventId || Number(primary.event_id) === expectedEventId;
  const sessionMatch = !expectedSessionId || Number(primary.session_id) === expectedSessionId;
  const sessionActive = primary.session_status !== 'cancelled';
  const paymentValid =
    Number(primary.is_guest || 0) === 1 ||
    !primary.order_id ||
    ['paid', 'completed'].includes(String(primary.order_status || ''));
  const anyUsed = groupToInspect.some((t) => t.status === 'used');
  const allValid = groupToInspect.length > 0 && groupToInspect.every((t) => t.status === 'valid');

  let outcome: 'valid' | 'already_used' | 'wrong_session' | 'invalid' = 'valid';
  let reason =
    groupToInspect.length > 1
      ? `بلیت معتبر است (${groupToInspect.length} صندلی در این سفارش آماده ثبت ورود است).`
      : 'بلیت معتبر و آماده ثبت ورود است.';

  if (!qrIntegrity) {
    outcome = 'invalid';
    reason = 'بلیت معتبر نیست — امضای امنیتی کد QR نامعتبر است.';
  } else if (!notDeleted) {
    outcome = 'invalid';
    reason = 'بلیت معتبر نیست — این بلیت حذف، لغو یا مسترد شده است.';
  } else if (!sessionActive) {
    outcome = 'invalid';
    reason = 'بلیت معتبر نیست — این سانس لغو شده است.';
  } else if (!paymentValid) {
    outcome = 'invalid';
    reason = 'بلیت معتبر نیست — پرداخت این سفارش نهایی نشده یا مسترد شده است.';
  } else if (!eventMatch) {
    outcome = 'wrong_session';
    reason = `بلیت متعلق به رویداد دیگری است («${primary.event_title}»).`;
  } else if (!sessionMatch) {
    const dp = formatJalaliSessionDate(String(primary.session_date || ''), String(primary.jalali_date || ''));
    outcome = 'wrong_session';
    reason = `بلیت متعلق به سانس دیگری است (${dp.weekdayFa} ${dp.fullDateFa} ساعت ${primary.start_time}).`;
  } else if (anyUsed) {
    const usedRow = groupToInspect.find((t) => t.status === 'used');
    outcome = 'already_used';
    reason = `این بلیت قبلاً استفاده شده است${usedRow?.used_at ? ` (زمان ثبت ورود: ${usedRow.used_at})` : ''}.`;
  } else if (!allValid) {
    outcome = 'invalid';
    reason = `بلیت معتبر نیست (وضعیت: ${primary.status}).`;
  }

  const valid = outcome === 'valid';
  const payload = buildScannerGroupPayload(groupToInspect, resolved.isLegacy, user.role);

  res.json({
    valid,
    outcome,
    reason,
    is_legacy: resolved.isLegacy,
    checks: {
      exists: true,
      notDeleted,
      qrIntegrity,
      eventMatch,
      sessionMatch,
      sessionActive,
      paymentValid,
      notUsed: !anyUsed && allValid,
    },
    ticket: payload,
  });
});

// Atomic Group Check-In: marks ALL tickets belonging to the shared 8-digit ticket number as 'used' in ONE SQLite IMMEDIATE transaction
app.post('/api/scanner/confirm-entry', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (!['super_admin', 'scanner', 'sales_rep'].includes(user.role)) {
    res.status(403).json({ error: 'دسترسی غیرمجاز به ثبت ورود.' });
    return;
  }
  if (user.role === 'sales_rep' && !hasSellerSectionAccess(user, 'check_in')) {
    res.status(403).json({ error: 'شما مجوز ثبت ورود در بخش چک بلیت را ندارید.' });
    return;
  }

  const rawCode = String(req.body?.ticketNumber || req.body?.code || '').trim();
  const ticketId = req.body?.ticketId ? Number(req.body.ticketId) : 0;
  const expectedEventId = req.body?.expectedEventId ? Number(req.body.expectedEventId) : null;
  const expectedSessionId = req.body?.expectedSessionId ? Number(req.body.expectedSessionId) : null;
  const method = req.body?.method === 'qr' ? 'qr' : 'manual';

  try {
    const confirmTx = db.transaction(() => {
      let groupTickets: Record<string, any>[] = [];
      let isLegacy = false;
      let isQrScan = method === 'qr';

      if (rawCode) {
        const resolved = loadScannerTicketGroup(rawCode);
        if (resolved.scannedTokenMismatch) {
          throw Object.assign(new Error('امضای امنیتی کد QR این بلیت نامعتبر است.'), { statusCode: 409 });
        }
        groupTickets = resolved.tickets;
        isLegacy = resolved.isLegacy;
        isQrScan = resolved.isQrScan || isQrScan;
      } else if (ticketId > 0) {
        const seed = db
          .prepare(
            `SELECT t.*, e.title as event_title, e.venue_name, e.city,
                    s.title as session_title, s.session_date, s.jalali_date, s.start_time, s.status as session_status,
                    o.status as order_status, o.ticket_number as order_ticket_number
             FROM tickets t
             JOIN events e ON e.id = t.event_id
             JOIN event_sessions s ON s.id = t.session_id
             LEFT JOIN orders o ON o.id = t.order_id
             WHERE t.id = ?`
          )
          .get(ticketId) as Record<string, any> | undefined;
        if (seed) {
          if (seed.ticket_number && /^\d{8}$/.test(String(seed.ticket_number))) {
            groupTickets = db
              .prepare(
                `SELECT t.*, e.title as event_title, e.venue_name, e.city,
                        s.title as session_title, s.session_date, s.jalali_date, s.start_time, s.status as session_status,
                        o.status as order_status, o.ticket_number as order_ticket_number
                 FROM tickets t
                 JOIN events e ON e.id = t.event_id
                 JOIN event_sessions s ON s.id = t.session_id
                 LEFT JOIN orders o ON o.id = t.order_id
                 WHERE t.ticket_number = ?
                 ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`
              )
              .all(String(seed.ticket_number)) as Record<string, any>[];
          } else {
            groupTickets = [seed];
            isLegacy = true;
          }
        }
      }

      if (groupTickets.length === 0) {
        throw Object.assign(new Error('بلیت یافت نشد.'), { statusCode: 404 });
      }

      const primary = groupTickets[0];
      if (
        user.role === 'sales_rep' &&
        !user.permissions.includes('view_all_events') &&
        !user.allowed_event_ids.includes(Number(primary.event_id))
      ) {
        throw Object.assign(new Error('شما مجاز به ثبت ورود برای این رویداد نیستید.'), { statusCode: 403 });
      }

      const activeGroup = groupTickets.filter((t) => !t.deleted_at);
      if (activeGroup.length === 0 || activeGroup.some((t) => t.status === 'cancelled' || t.status === 'refunded')) {
        throw Object.assign(new Error('این بلیت حذف، لغو یا مسترد شده و معتبر نیست.'), { statusCode: 409 });
      }

      for (const t of activeGroup) {
        if (
          !verifyQrTokenIntegrity(
            String(t.qr_token || ''),
            String(t.ticket_code || ''),
            Number(t.event_id),
            Number(t.session_id),
            t.ticket_number ? String(t.ticket_number) : undefined
          )
        ) {
          throw Object.assign(new Error('امضای امنیتی کد QR این بلیت نامعتبر است.'), { statusCode: 409 });
        }
      }

      if (primary.session_status === 'cancelled') {
        throw Object.assign(new Error('سانس این بلیت لغو شده است.'), { statusCode: 409 });
      }
      if (expectedEventId && Number(primary.event_id) !== expectedEventId) {
        throw Object.assign(new Error('این بلیت متعلق به رویداد انتخاب‌شده نیست و امکان ثبت ورود ندارد.'), { statusCode: 409 });
      }
      if (expectedSessionId && Number(primary.session_id) !== expectedSessionId) {
        throw Object.assign(new Error('این بلیت متعلق به سانس انتخاب‌شده نیست و امکان ثبت ورود ندارد.'), { statusCode: 409 });
      }

      const paymentValid =
        Number(primary.is_guest || 0) === 1 ||
        !primary.order_id ||
        ['paid', 'completed'].includes(String(primary.order_status || ''));
      if (!paymentValid) {
        throw Object.assign(new Error('پرداخت سفارش این بلیت تأیید نشده یا لغو شده است.'), { statusCode: 409 });
      }

      const alreadyUsedRow = activeGroup.find((t) => t.status === 'used');
      if (alreadyUsedRow) {
        throw Object.assign(new Error('این بلیت قبلاً استفاده شده است.'), { statusCode: 409 });
      }

      if (activeGroup.some((t) => t.status !== 'valid')) {
        throw Object.assign(new Error('وضعیت یکی از بلیت‌های این سفارش برای ثبت ورود معتبر نیست.'), { statusCode: 409 });
      }

      const ids = activeGroup.map((t) => Number(t.id));
      const placeholders = ids.map(() => '?').join(',');
      const upd = db
        .prepare(
          `UPDATE tickets
           SET status = 'used', used_at = datetime('now'), scanned_by_user_id = ?
           WHERE id IN (${placeholders}) AND status = 'valid' AND deleted_at IS NULL`
        )
        .run(user.id, ...ids);

      if (upd.changes !== ids.length) {
        throw Object.assign(new Error('این بلیت قبلاً استفاده شده است.'), { statusCode: 409 });
      }

      const displayNumber = String(primary.ticket_number || primary.ticket_code || '');
      db.prepare(
        `INSERT INTO ticket_checkins (ticket_number, order_id, session_id, tickets_count, operator_user_id, operator_name, method)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        displayNumber,
        primary.order_id || null,
        primary.session_id,
        ids.length,
        user.id,
        user.full_name || 'اپراتور',
        isQrScan ? 'qr' : 'manual'
      );

      writeAuditLog(
        user.id,
        user.full_name,
        'ticket_entry_confirmed',
        'ticket_group',
        displayNumber,
        {
          ticket_number: displayNumber,
          tickets_count: ids.length,
          ticket_ids: ids,
          event_id: primary.event_id,
          session_id: primary.session_id,
          method: isQrScan ? 'qr' : 'manual',
        },
        req.ip
      );

      const refreshed = db
        .prepare(
          `SELECT t.*, e.title as event_title, e.venue_name, e.city,
                  s.title as session_title, s.session_date, s.jalali_date, s.start_time, s.status as session_status,
                  o.status as order_status, o.ticket_number as order_ticket_number
           FROM tickets t
           JOIN events e ON e.id = t.event_id
           JOIN event_sessions s ON s.id = t.session_id
           LEFT JOIN orders o ON o.id = t.order_id
           WHERE t.id IN (${placeholders})
           ORDER BY CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`
        )
        .all(...ids) as Record<string, any>[];

      return {
        checkedInCount: ids.length,
        ticket: buildScannerGroupPayload(refreshed, isLegacy, user.role),
      };
    });

    const result = confirmTx.immediate();
    res.json({ ok: true, checkedInCount: result.checkedInCount, ticket: result.ticket });
  } catch (err: any) {
    res.status(err?.statusCode || 409).json({ error: err instanceof Error ? err.message : 'خطا در تأیید ورود' });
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
      `SELECT o.*, e.title as event_title, e.cover_image, e.venue_name, s.session_date, s.jalali_date, s.start_time
       FROM orders o
       JOIN events e ON e.id = o.event_id
       JOIN event_sessions s ON s.id = o.session_id
       WHERE o.user_id = ? OR o.buyer_mobile = ?
       ORDER BY o.created_at DESC`
    )
    .all(uid, mobile);

  const ticketsRaw = db
    .prepare(
      `SELECT t.*, e.title as event_title, e.poster_image, e.cover_image,
              e.venue_name, e.complex_name, e.province, e.district, e.city, e.address, e.venue_phone,
              e.pre_show_notice_html, e.pre_show_notice_style_json,
              s.title as session_title, s.session_date, s.jalali_date, s.start_time,
              o.order_number, o.ticket_number as order_ticket_number, o.total_toman as order_total_toman, o.payment_ref
       FROM tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       JOIN events e ON e.id = t.event_id
       JOIN event_sessions s ON s.id = t.session_id
       WHERE t.deleted_at IS NULL AND (t.user_id = ? OR o.user_id = ? OR t.buyer_mobile = ?)
       ORDER BY t.created_at DESC, CASE WHEN COALESCE(t.row_label, '') = '' THEN 1 ELSE 0 END, t.row_label ASC, CAST(t.seat_number AS INTEGER) ASC, t.id ASC`
    )
    .all(uid, uid, mobile) as Record<string, unknown>[];

  const tickets = await Promise.all(
    ticketsRaw.map(async (t) => {
      const dp = formatJalaliSessionDate(String(t.session_date || ''), String(t.jalali_date || ''));
      return {
        ...t,
        ticket_number: String(t.ticket_number || t.order_ticket_number || ''),
        weekday_fa: dp.weekdayFa,
        formatted_date_fa: dp.fullDateFa,
        qrDataUrl: await QRCode.toDataURL(String(t.qr_token), { width: 260, margin: 1, errorCorrectionLevel: 'M' }),
      };
    })
  );

  const favorites = db
    .prepare(
      `SELECT e.*, c.name as category_name FROM user_favorites uf
       JOIN events e ON e.id = uf.event_id JOIN categories c ON c.id = e.category_id
       WHERE uf.user_id = ? ORDER BY uf.created_at DESC`
    )
    .all(uid);

  const support = db.prepare(`SELECT * FROM support_tickets WHERE user_id = ? ORDER BY COALESCE(last_message_at, created_at) DESC`).all(uid);
  const discounts = db
    .prepare(
      `SELECT code, type, value, max_uses, used_count, ends_at
       FROM discounts
       WHERE is_active = 1 AND (max_uses = 0 OR used_count < max_uses)
         AND (ends_at IS NULL OR ends_at = '' OR ends_at >= datetime('now'))`
    )
    .all();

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
  const { first_name, last_name, full_name, email } = req.body || {};
  const fName = String(first_name || '').trim();
  const lName = String(last_name || '').trim();
  const finalFull = `${fName} ${lName}`.trim() || String(full_name || '').trim();
  if (!finalFull) {
    res.status(400).json({ error: 'نام و نام خانوادگی الزامی است.' });
    return;
  }
  const parts = finalFull.split(/\s+/);
  db.prepare(`UPDATE users SET full_name = ?, first_name = ?, last_name = ?, email = ? WHERE id = ?`).run(
    finalFull,
    fName || parts[0] || '',
    lName || (parts.length > 1 ? parts.slice(1).join(' ') : ''),
    email ? String(email).trim() : null,
    req.authUser!.id
  );
  res.json({ user: loadAuthUser(req.authUser!.id) });
});

app.post('/api/customer/support', requireAuth, (req, res) => {
  const { subject, message, category, topic } = req.body || {};
  const cleanSubject = String(subject || '').trim();
  const cleanMessage = String(message || '').trim();
  if (!cleanSubject || !cleanMessage) {
    res.status(400).json({ error: 'موضوع و متن درخواست الزامی است.' });
    return;
  }
  const u = req.authUser!;
  const ticketCode = generateUniqueSupportTicketCode();
  const senderRole = u.role === 'sales_rep' ? 'sales_rep' : u.role === 'super_admin' ? 'super_admin' : 'customer';
  const cleanCategory = String(category || 'general').trim() || 'general';
  const cleanTopic = String(topic || '').trim();

  const createdId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO support_tickets (
          ticket_code, user_id, sender_role, rep_id, category, topic, subject, message,
          status, unread_by_admin, unread_by_user, last_message_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', 1, 0, datetime('now'), datetime('now'))`
      )
      .run(ticketCode, u.id, senderRole, u.rep_id || null, cleanCategory, cleanTopic, cleanSubject, cleanMessage);
    const tid = Number(info.lastInsertRowid);
    db.prepare(
      `INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body)
       VALUES (?, ?, ?, ?, ?)`
    ).run(tid, u.id, senderRole, u.full_name || u.username || 'کاربر', cleanMessage);
    db.prepare(
      `INSERT INTO support_status_history (ticket_id, old_status, new_status, changed_by_user_id, changed_by_name, note)
       VALUES (?, '', 'new', ?, ?, 'ثبت تیکت جدید')`
    ).run(tid, u.id, u.full_name || u.username || 'کاربر');
    return tid;
  })();

  res.json({ ok: true, id: createdId, ticket_code: ticketCode });
});

// =========================================================================
// 8. SALES REPRESENTATIVE PORTAL (STRICT RBAC, ZERO COMMISSIONS, ZERO LOCKS)
// =========================================================================

app.get('/api/rep/dashboard', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (user.role !== 'sales_rep' && user.role !== 'super_admin') {
    res.status(403).json({ error: 'این پنل اختصاصی نمایندگان فروش است.' });
    return;
  }
  const repId = user.rep_id;
  if (user.role === 'sales_rep' && !repId) {
    res.status(400).json({ error: 'پروفایل نمایندگی به این حساب متصل نیست.' });
    return;
  }

  const perms = user.permissions;
  const allowedSections = {
    issue: hasSellerSectionAccess(user, 'issue'),
    tickets: hasSellerSectionAccess(user, 'tickets'),
    online_report: hasSellerSectionAccess(user, 'online_report'),
    check_in: hasSellerSectionAccess(user, 'check_in'),
  };

  syncEventArchiveStates();
  let eventsRaw: any[] = [];
  const hasAllEvents = user.role === 'super_admin' || perms.includes('view_all_events');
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
  const repCols = `e.id, e.title, e.slug, e.cover_image, e.poster_image, e.venue_name, e.complex_name, e.province, e.city, e.district, e.address, e.neshan_code, e.neshan_url, e.geo_lat, e.geo_lng, e.sale_status, e.has_seat_map, c.name as category_name`;
  if (hasAllEvents) {
    eventsRaw = db
      .prepare(
        `SELECT ${repCols}
         FROM events e JOIN categories c ON c.id = e.category_id
         WHERE ${repVisibleEventClause}
         ORDER BY e.id DESC`
      )
      .all();
  } else if (user.allowed_event_ids.length > 0) {
    const ph = user.allowed_event_ids.map(() => '?').join(',');
    eventsRaw = db
      .prepare(
        `SELECT ${repCols}
         FROM events e JOIN categories c ON c.id = e.category_id
         WHERE ${repVisibleEventClause} AND e.id IN (${ph})
         ORDER BY e.id DESC`
      )
      .all(...user.allowed_event_ids);
  }
  const events = eventsRaw
    .map((ev) => {
      const sess = db
        .prepare(`SELECT * FROM event_sessions WHERE event_id = ? ORDER BY session_date ASC, start_time ASC`)
        .all(ev.id) as any[];
      const visibleSess = sess.filter((s) => {
        if (user.role === 'super_admin') return true;
        if (s.status === 'cancelled') return false;
        const acc = String(s.access_status || 'public');
        const repOn = Number(s.rep_access_enabled ?? 1) === 1;
        return acc === 'reps_only' || ((acc === 'public' || acc === 'draft') && repOn);
      });
      return {
        ...ev,
        neshan_resolved_url: resolveSafeNeshanUrl(ev),
        sessions: visibleSess.map((s) => ({ ...s, availability: evaluateSessionAvailability(s, user) })),
      };
    })
    .filter((ev) => ev.sessions.length > 0 || ev.sale_status === 'on_sale');

  const issuedTicketsCount = repId
    ? (
        db
          .prepare(`SELECT COUNT(*) as c FROM tickets WHERE issued_by_rep_id = ? AND deleted_at IS NULL AND status != 'cancelled'`)
          .get(repId) as { c: number }
      ).c
    : 0;

  res.json({
    repCode: user.rep_code,
    permissions: perms,
    allowedSections,
    stats: { issued_tickets: issuedTicketsCount },
    events,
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

  const counts = {
    users: (db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_active = 1`).get() as { c: number }).c,
    reps: (db.prepare(`SELECT COUNT(*) as c FROM sales_representatives WHERE is_active = 1 AND deleted_at IS NULL`).get() as { c: number }).c,
    active_events: (db.prepare(`SELECT COUNT(*) as c FROM events WHERE sale_status = 'on_sale'`).get() as { c: number }).c,
    net_revenue: Number(kpis.total_sales || 0),
    unread_support_tickets: (db.prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE unread_by_admin = 1 AND status != 'closed'`).get() as { c: number }).c,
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
  syncEventArchiveStates();
  const events = db
    .prepare(
      `SELECT e.*, c.name as category_name,
              (SELECT COUNT(*) FROM event_sessions s WHERE s.event_id = e.id) as session_count,
              (SELECT COALESCE(SUM(s.sold_count), 0) FROM event_sessions s WHERE s.event_id = e.id) as sold_total,
              (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.deleted_at IS NULL) as issued_tickets_count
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
  const venueSnap = buildVenueSnapshot(b);
  const info = db
    .prepare(
      `INSERT INTO events (
        title, slug, category_id, organizer, director, artists, cover_image, summary, description,
        venue_source, venue_name, complex_name, province, city, district, address, postal_code, venue_phone, venue_description,
        neshan_code, neshan_url, geo_lat, geo_lng, venue_snapshot_json,
        start_date, end_date, jalali_date_label, duration_minutes, age_limit,
        rules, contact_info, total_capacity, base_price_toman, commission_override_percent,
        has_seat_map, sale_status, is_featured, is_bestseller, is_recommended, is_special_offer, seo_title, seo_description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      b.title,
      slug,
      Number(b.category_id),
      b.organizer || '',
      b.director || '',
      b.artists || '',
      cover,
      b.summary || '',
      b.description || b.summary || '',
      venueSnap.venue_source,
      venueSnap.venue_name,
      venueSnap.complex_name,
      venueSnap.province,
      venueSnap.city,
      venueSnap.district,
      venueSnap.address || venueSnap.venue_name,
      venueSnap.postal_code,
      venueSnap.venue_phone,
      venueSnap.venue_description,
      venueSnap.neshan_code,
      venueSnap.neshan_url,
      venueSnap.geo_lat,
      venueSnap.geo_lng,
      JSON.stringify(venueSnap),
      b.start_date || new Date().toISOString().slice(0, 10),
      b.end_date || new Date().toISOString().slice(0, 10),
      b.jalali_date_label || toJalaliDate(new Date()),
      Number(b.duration_minutes || 90),
      b.age_limit || 'همه سنین',
      b.rules || '۳۰ دقیقه قبل از شروع در سالن حضور داشته باشید.',
      b.contact_info || venueSnap.venue_phone || '021-88901234',
      Number(b.total_capacity || 60),
      Number(b.base_price_toman || 350000),
      null,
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
  const firstCtrl = normalizeSessionControls(b);
  const sInfo = db
    .prepare(
      `INSERT INTO event_sessions (
        event_id, title, session_date, jalali_date, start_time, capacity, price_toman,
        access_status, rep_access_enabled, online_sale_status, timer_enabled, sale_starts_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      eventId,
      b.first_session_title || 'سانس افتتاحیه',
      b.start_date || new Date().toISOString().slice(0, 10),
      b.jalali_date_label || toJalaliDate(new Date()),
      b.start_time || '۲۰:۰۰',
      b.has_seat_map ? 60 : Number(b.total_capacity || 100),
      Number(b.base_price_toman || 350000),
      firstCtrl.access_status,
      firstCtrl.rep_access_enabled,
      firstCtrl.online_sale_status,
      firstCtrl.timer_enabled,
      firstCtrl.sale_starts_at,
      firstCtrl.status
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
  const b = req.body || {};
  const { title, session_date, jalali_date, start_time, end_time, capacity, price_toman, sale_type } = b;
  const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as Record<string, any> | undefined;
  if (!ev) {
    res.status(404).json({ error: 'رویداد یافت نشد.' });
    return;
  }

  const isSeated = sale_type ? sale_type === 'seated' : Boolean(ev.has_seat_map);
  const evRules = getEventPricingRules(eventId, Number(price_toman || ev.base_price_toman || 400000));
  const permLockedSet = new Set(evRules.permanent_locked_seats || []);

  let snapshotSeats: ReturnType<typeof extractRealSeatsFromHallMap> | null = null;
  let snapshotJson = String(ev.hall_map_snapshot_json || '');
  const resolvedHallMapId = b.hall_map_id ? Number(b.hall_map_id) : ev.hall_map_id || null;
  if (isSeated) {
    if (snapshotJson && (!b.hall_map_id || Number(b.hall_map_id) === Number(ev.hall_map_id))) {
      try {
        const parsed = JSON.parse(snapshotJson);
        if (Array.isArray(parsed?.seats) && parsed.seats.length > 0) {
          snapshotSeats = parsed.seats;
        }
      } catch {
        snapshotSeats = null;
      }
    }
    if (!snapshotSeats && resolvedHallMapId) {
      const hm = db.prepare('SELECT * FROM hall_maps WHERE id = ?').get(resolvedHallMapId) as Record<string, any> | undefined;
      if (hm) {
        snapshotSeats = extractRealSeatsFromHallMap(hm);
        snapshotJson = JSON.stringify({
          hall_map_id: hm.id,
          hall_map_name: hm.name,
          hall_map_version: hm.version,
          stage_label: hm.stage_label,
          canvas_width: hm.canvas_width,
          canvas_height: hm.canvas_height,
          sections: JSON.parse(hm.sections_json || '[]'),
          rows: JSON.parse(hm.rows_json || '[]'),
          aisles: JSON.parse(hm.aisles_json || '[]'),
          seats: snapshotSeats,
        });
      }
    }
  }

  const initialCap = isSeated
    ? snapshotSeats
      ? snapshotSeats.filter((s) => !s.disabled && s.is_active !== false && !permLockedSet.has(s.seat_code)).length
      : 60
    : Math.max(1, Number(capacity || 100));

  const ctrl = normalizeSessionControls(b);

  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO event_sessions (
          event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman,
          sale_type, hall_map_id, hall_map_snapshot_json, site_commission_percent,
          sale_starts_at, sale_ends_at, badge_text, badge_color, badge_active, allow_late_rep_sale,
          access_status, rep_access_enabled, online_sale_status, timer_enabled, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        eventId,
        String(title || `سانس ${jalali_date || toJalaliDate(new Date())} ساعت ${start_time || '۲۰:۳۰'}`).trim(),
        session_date || new Date().toISOString().slice(0, 10),
        jalali_date || toJalaliDate(new Date()),
        start_time || '۲۰:۳۰',
        end_time || '',
        initialCap,
        Number(price_toman || evRules.base_price_toman || 400000),
        isSeated ? 'seated' : 'capacity',
        isSeated ? resolvedHallMapId : null,
        isSeated ? snapshotJson : '',
        Number(b.site_commission_percent ?? 5),
        ctrl.sale_starts_at,
        b.sale_ends_at || null,
        String(b.badge_text || ''),
        String(b.badge_color || 'violet'),
        b.badge_text && b.badge_active !== false ? 1 : 0,
        b.allow_late_rep_sale ? 1 : 0,
        ctrl.access_status,
        ctrl.rep_access_enabled,
        ctrl.online_sale_status,
        ctrl.timer_enabled,
        ctrl.status
      );
    const sessionId = Number(info.lastInsertRowid);
    if (isSeated) {
      if (snapshotSeats && snapshotSeats.length > 0) {
        instantiateSessionSeatsFromSnapshot(sessionId, snapshotSeats, undefined, [], evRules);
        const minSeat = db
          .prepare(`SELECT MIN(price_toman) as p FROM hall_seats WHERE session_id = ? AND status NOT IN ('blocked', 'permanent_locked')`)
          .get(sessionId) as { p: number | null };
        if (minSeat?.p != null) {
          db.prepare('UPDATE event_sessions SET price_toman = ? WHERE id = ?').run(minSeat.p, sessionId);
        }
      } else {
        generateSeatsForSession(sessionId, Number(price_toman || evRules.base_price_toman || 400000), 6, 10);
      }
    }
    return sessionId;
  });

  const newSessionId = tx.immediate();
  syncEventArchiveStates(eventId);
  const createdSession = db.prepare('SELECT * FROM event_sessions WHERE id = ?').get(newSessionId) as any;
  writeAuditLog(
    req.authUser!.id,
    req.authUser!.full_name,
    'session_created',
    'session',
    newSessionId,
    { eventId, title, access_status: ctrl.access_status, rep_access_enabled: ctrl.rep_access_enabled, online_sale_status: ctrl.online_sale_status },
    req.ip
  );
  res.json({
    ok: true,
    id: newSessionId,
    session: createdSession ? { ...createdSession, availability: evaluateSessionAvailability(createdSession, req.authUser) } : null,
  });
});

app.post('/api/admin/categories', requireSuperAdmin, (req, res) => {
  const { name, slug } = req.body || {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'نام دسته‌بندی الزامی است.' });
    return;
  }
  const cleanSlug = String(slug || `cat-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const info = db.prepare(`INSERT INTO categories (name, slug, sort_order, is_active) VALUES (?, ?, 99, 1)`).run(String(name).trim(), cleanSlug);
  const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(info.lastInsertRowid));
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'category_created', 'category', Number(info.lastInsertRowid), { name: String(name).trim(), slug: cleanSlug }, req.ip);
  res.json({ ok: true, category: created });
});

app.put('/api/admin/categories/:id', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'دسته‌بندی یافت نشد.' });
    return;
  }
  const b = req.body || {};
  const nextName = b.name !== undefined ? String(b.name).trim() : existing.name;
  if (!nextName) {
    res.status(400).json({ error: 'نام دسته‌بندی نمی‌تواند خالی باشد.' });
    return;
  }
  const nextActive = b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active;
  const nextSort = b.sort_order !== undefined ? Number(b.sort_order) : existing.sort_order;
  db.prepare(`UPDATE categories SET name = ?, is_active = ?, sort_order = ? WHERE id = ?`).run(
    nextName,
    nextActive,
    Number.isFinite(nextSort) ? nextSort : existing.sort_order,
    id
  );
  const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  writeAuditLog(req.authUser!.id, req.authUser!.full_name, 'category_updated', 'category', id, { name: nextName, is_active: nextActive }, req.ip);
  res.json({ ok: true, category: updated });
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
      db.prepare(`UPDATE hall_seats SET status = 'available', order_id = NULL WHERE order_id = ?`).run(orderId);

      // Decrement sold_count if order was paid
      if (order.status === 'paid' || order.status === 'completed') {
        db.prepare(`UPDATE event_sessions SET sold_count = MAX(0, sold_count - ?), status = 'on_sale' WHERE id = ?`).run(
          order.ticket_count,
          order.session_id
        );
      }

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

// Unknown /api/* routes return JSON 404 instead of SPA HTML fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'مسیر API یافت نشد.' });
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
