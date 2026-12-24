import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

function getOrCreateRuntimeSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    const row = db.prepare(`SELECT value FROM system_config WHERE key = 'internal_hmac_secret'`).get() as
      | { value: string }
      | undefined;
    if (row?.value && row.value.length >= 32) {
      return row.value;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES ('internal_hmac_secret', ?)`).run(generated);
    const saved = db.prepare(`SELECT value FROM system_config WHERE key = 'internal_hmac_secret'`).get() as
      | { value: string }
      | undefined;
    return saved?.value || generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

let cachedSecret = '';
function getSecret(): string {
  if (!cachedSecret) cachedSecret = getOrCreateRuntimeSecret();
  return cachedSecret;
}

export interface AuthUser {
  id: number;
  full_name: string;
  first_name?: string;
  last_name?: string;
  username: string | null;
  mobile: string;
  email: string | null;
  role: 'super_admin' | 'sales_rep' | 'scanner' | 'customer';
  is_active: number;
  rep_id?: number | null;
  rep_code?: string | null;
  permissions: string[];
  allowed_event_ids: number[];
}

export function normalizeDigitsToAscii(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function normalizeIranMobile(input: string): string {
  const digits = normalizeDigitsToAscii(input).replace(/[\s\-()]/g, '');
  let normalized = digits;
  if (normalized.startsWith('+98')) normalized = '0' + normalized.slice(3);
  else if (normalized.startsWith('0098')) normalized = '0' + normalized.slice(4);
  else if (normalized.startsWith('98') && normalized.length === 12) normalized = '0' + normalized.slice(2);
  else if (normalized.startsWith('9') && normalized.length === 10) normalized = '0' + normalized;
  return /^09\d{9}$/.test(normalized) ? normalized : '';
}

export function signPaymentReceipt(authority: string, orderId: number, amountToman: number, bankState: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(`PAY:${authority}:${orderId}:${amountToman}:${bankState}`)
    .digest('hex');
}

export function verifyPaymentReceipt(
  authority: string,
  orderId: number,
  amountToman: number,
  bankState: string,
  signature: string
): boolean {
  if (!signature) return false;
  const expected = signPaymentReceipt(authority, orderId, amountToman, bankState);
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Generates an independent per-seat reservation code (e.g. RSV-A4F9C2-418)
 */
export function generateUniqueReservationCode(): string {
  return `RSV-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomInt(100, 999)}`;
}

/**
 * Generates an opaque, cryptographically signed QR token bound strictly to the shared 8-digit ticket number
 * (contains ZERO reservation_code, ZERO order_number, and ZERO buyer PII).
 * Seat nonce guarantees unique qr_token per seat row while every seat shares the same 8-digit ticket number.
 */
export function generateTicketNumberQrToken(ticketNumber: string, eventId: number, sessionId: number): string {
  const clean = normalizeDigitsToAscii(ticketNumber).trim();
  const nonce = crypto.randomBytes(4).toString('hex').toUpperCase();
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(`TKM8:${clean}:${eventId}:${sessionId}:${nonce}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return `TKM8.${clean}.${nonce}.${sig}`;
}

/**
 * Extracts an 8-digit ticket number from either a scanned TKM8 QR token or manual numeric input.
 */
export function parseTicketNumberInput(rawInput: string): {
  ticketNumber: string;
  isQrToken: boolean;
  rawNormalized: string;
} {
  const trimmed = normalizeDigitsToAscii(String(rawInput || '').trim());
  const upper = trimmed.toUpperCase();
  if (upper.startsWith('TKM8.') || upper.startsWith('TKM8:')) {
    const sep = upper.startsWith('TKM8.') ? '.' : ':';
    const parts = upper.split(sep);
    if (parts.length >= 4 && /^\d{8}$/.test(parts[1])) {
      return { ticketNumber: parts[1], isQrToken: true, rawNormalized: upper };
    }
  }
  const digitsOnly = trimmed.replace(/[\s\-]/g, '');
  if (/^\d{8}$/.test(digitsOnly)) {
    return { ticketNumber: digitsOnly, isQrToken: false, rawNormalized: digitsOnly };
  }
  return { ticketNumber: '', isQrToken: upper.startsWith('TKM2.') || upper.startsWith('TKM:') || upper.startsWith('TIKAMA:'), rawNormalized: trimmed };
}

/**
 * Generates an opaque, cryptographically signed QR token containing ZERO buyer PII (legacy fallback).
 */
export function generateSecureQrToken(ticketCode: string, eventId: number, sessionId: number): string {
  if (/^\d{8}$/.test(normalizeDigitsToAscii(ticketCode).trim())) {
    return generateTicketNumberQrToken(ticketCode, eventId, sessionId);
  }
  const nonce = crypto.randomBytes(8).toString('hex').toUpperCase();
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(`TKM2:${ticketCode}:${eventId}:${sessionId}:${nonce}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return `TKM2.${nonce}.${sig}`;
}

/**
 * Verifies the cryptographic integrity of a QR token against the DB ticket record.
 * Supports new TKM8 (shared 8-digit ticket number) tokens AND preserves full backward compatibility
 * for legacy TKM2 and TIKAMA: tokens.
 */
export function verifyQrTokenIntegrity(
  qrToken: string,
  ticketCode: string,
  eventId: number,
  sessionId: number,
  sharedTicketNumber?: string | null
): boolean {
  const token = String(qrToken || '').trim();
  if (!token) return false;
  if (token.startsWith('TKM8.')) {
    const parts = token.split('.');
    if (parts.length !== 4) return false;
    const [, num, nonce, sig] = parts;
    if (!/^\d{8}$/.test(num) || !nonce || !sig) return false;
    if (sharedTicketNumber && num !== String(sharedTicketNumber).trim()) return false;
    const expected = crypto
      .createHmac('sha256', getSecret())
      .update(`TKM8:${num}:${eventId}:${sessionId}:${nonce}`)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }
  if (token.startsWith('TKM8:')) {
    const cleanBase = token.replace(/-\d+$/, '');
    const parts = cleanBase.split(':');
    if (parts.length !== 5) return false;
    const [, num, evIdStr, sessIdStr, sig] = parts;
    if (!/^\d{8}$/.test(num) || Number(evIdStr) !== Number(eventId) || Number(sessIdStr) !== Number(sessionId)) return false;
    if (sharedTicketNumber && num !== String(sharedTicketNumber).trim()) return false;
    const expected = crypto
      .createHmac('sha256', getSecret())
      .update(`TKM8:${num}:${evIdStr}:${sessIdStr}`)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();
    const sigBuf = Buffer.from(sig.toUpperCase());
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }
  if (token.startsWith('TKM2.')) {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [, nonce, sig] = parts;
    if (!nonce || !sig) return false;
    const expected = crypto
      .createHmac('sha256', getSecret())
      .update(`TKM2:${ticketCode}:${eventId}:${sessionId}:${nonce}`)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }
  // Legacy compatibility for pre-Phase-4 tickets stored in DB
  return token.startsWith('TIKAMA:') && token.includes(ticketCode);
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser | null;
      authSource?: 'bearer' | 'cookie' | 'none';
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createSessionToken(userId: number, role: string): string {
  let tokenVersion = 1;
  try {
    const row = db.prepare('SELECT token_version FROM users WHERE id = ?').get(userId) as { token_version?: number } | undefined;
    if (row && Number(row.token_version) > 0) tokenVersion = Number(row.token_version);
  } catch {
    tokenVersion = 1;
  }
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      role,
      tv: tokenVersion,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 30, // 30 days persistent login
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function revokeUserSessions(userId: number): void {
  try {
    db.prepare('UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(userId);
  } catch {
    // non-fatal if column pending
  }
}

export function verifySessionToken(token: string): { uid: number; role: string; tv?: number } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return {
      uid: Number(parsed.uid),
      role: String(parsed.role),
      tv: parsed.tv !== undefined ? Number(parsed.tv) : undefined,
    };
  } catch {
    return null;
  }
}

export function loadAuthUser(userId: number, tokenVersion?: number): AuthUser | null {
  const row = db
    .prepare('SELECT id, full_name, first_name, last_name, username, mobile, email, role, is_active, COALESCE(token_version, 1) as token_version FROM users WHERE id = ?')
    .get(userId) as (Omit<AuthUser, 'permissions' | 'allowed_event_ids'> & { token_version?: number }) | undefined;
  if (!row || !row.is_active) return null;
  if (tokenVersion !== undefined && Number(row.token_version || 1) !== Number(tokenVersion)) {
    return null;
  }
  const parts = String(row.full_name || '').trim().split(/\s+/);
  if (!row.first_name && parts.length > 0) row.first_name = parts[0];
  if (!row.last_name && parts.length > 1) row.last_name = parts.slice(1).join(' ');

  let permissions: string[] = [];
  let allowedEventIds: number[] = [];
  let repId: number | null = null;
  let repCode: string | null = null;

  if (row.role === 'super_admin') {
    permissions = ['*'];
  } else if (row.role === 'sales_rep') {
    const rep = db
      .prepare(
        `SELECT sr.id, sr.rep_code, sr.custom_permissions_json, sr.allowed_event_ids_json, sr.is_active, sr.deleted_at,
                pg.permissions_json as group_permissions_json
         FROM sales_representatives sr
         LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id
         WHERE sr.user_id = ? AND sr.deleted_at IS NULL`
      )
      .get(row.id) as
      | {
          id: number;
          rep_code: string;
          custom_permissions_json: string;
          allowed_event_ids_json: string;
          is_active: number;
          deleted_at: string | null;
          group_permissions_json: string | null;
        }
      | undefined;
    if (rep && rep.is_active && !rep.deleted_at) {
      repId = rep.id;
      repCode = rep.rep_code;
      const groupPerms: string[] = rep.group_permissions_json ? JSON.parse(rep.group_permissions_json) : [];
      const customPerms: string[] = rep.custom_permissions_json ? JSON.parse(rep.custom_permissions_json) : [];
      permissions = Array.from(new Set([...groupPerms, ...customPerms]));
      allowedEventIds = rep.allowed_event_ids_json ? JSON.parse(rep.allowed_event_ids_json) : [];
    } else {
      return null;
    }
  } else if (row.role === 'scanner') {
    permissions = ['scan_tickets'];
  }

  return {
    ...row,
    rep_id: repId,
    rep_code: repCode,
    permissions,
    allowed_event_ids: allowedEventIds,
  };
}

export const SESSION_COOKIE_NAME = 'tikama_token';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export function parseCookies(headerValue: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue) return out;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (xfProto.includes('https')) return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  return false;
}

export function setSessionCookie(res: Response, req: Request, token: string) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req: Request) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function extractAuthMiddleware(req: Request, _res: Response, next: NextFunction) {
  req.authSource = 'none';
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const verified = verifySessionToken(token);
    if (verified) {
      const user = loadAuthUser(verified.uid, verified.tv);
      if (user) {
        req.authUser = user;
        req.authSource = 'bearer';
        next();
        return;
      }
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifySessionToken(cookieToken);
    if (verified) {
      const user = loadAuthUser(verified.uid, verified.tv);
      if (user) {
        req.authUser = user;
        req.authSource = 'cookie';
      }
    }
  }
  next();
}

export function csrfOriginCheckMiddleware(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (req.authSource !== 'cookie') {
    next();
    return;
  }
  if (req.path.startsWith('/api/payments/callback/') || req.path === '/api/errors/client') {
    next();
    return;
  }
  const originHeader = String(req.headers.origin || '').trim();
  const refererHeader = String(req.headers.referer || '').trim();
  const sourceHeader = originHeader || refererHeader;
  if (!sourceHeader) {
    next();
    return;
  }
  try {
    const srcUrl = new URL(sourceHeader);
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const srcHost = srcUrl.host.toLowerCase();
    const appUrlHost = (() => {
      try {
        return process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : '';
      } catch {
        return '';
      }
    })();
    if (srcHost === reqHost || (appUrlHost && srcHost === appUrlHost)) {
      next();
      return;
    }
    res.status(403).json({ error: 'درخواست نامعتبر (بررسی امنیتی مبدأ رد شد).' });
  } catch {
    res.status(403).json({ error: 'درخواست نامعتبر (مبدأ نامشخص).' });
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'احراز هویت الزامی است. لطفاً وارد حساب کاربری شوید.' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'super_admin') {
    res.status(403).json({ error: 'دسترسی غیرمجاز — این بخش صرفاً در اختیار مدیر اصلی (Super Admin) است.' });
    return;
  }
  next();
}

export function requirePermission(perm: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'لطفاً وارد حساب کاربری شوید.' });
      return;
    }
    if (req.authUser.role === 'super_admin' || req.authUser.permissions.includes(perm)) {
      next();
      return;
    }
    res.status(403).json({ error: `شما دسترسی لازم برای این عملیات (${perm}) را ندارید.` });
  };
}

// Rate limiter for login/OTP brute-force protection
const attemptStore = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxAttempts = 8, windowMs = 5 * 60 * 1000): boolean {
  const now = Date.now();
  const entry = attemptStore.get(key);
  if (!entry || now > entry.resetAt) {
    attemptStore.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxAttempts) {
    return false;
  }
  entry.count += 1;
  return true;
}

export function resetRateLimit(key: string) {
  attemptStore.delete(key);
}

// SSRF protection for external gateway / WordPress Bridge URL validation
export function validateSafeExternalUrl(rawUrl: string): { valid: boolean; reason?: string } {
  if (!rawUrl) return { valid: false, reason: 'آدرس سرویس وارد نشده است.' };
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'فقط پروتکل‌های https یا http مجاز هستند.' };
    }
    const host = parsed.hostname.toLowerCase();
    const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254', 'metadata.google.internal'];
    if (
      blockedHosts.includes(host) ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return { valid: false, reason: 'آدرس‌های شبکه داخلی یا Loopback به دلایل امنیتی مجاز نیستند.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'فرمت آدرس URL نامعتبر است.' };
  }
}

export type SellerPanelSection = 'issue' | 'tickets' | 'online_report' | 'check_in';

export function hasSellerSectionAccess(user: AuthUser | null | undefined, section: SellerPanelSection): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.role !== 'sales_rep' || !user.rep_id) return false;
  const perms = user.permissions || [];
  if (section === 'issue') {
    return perms.some((p) => ['rep_issue_ticket', 'issue_ticket', 'issue_guest_ticket', 'sell_ticket'].includes(p));
  }
  if (section === 'tickets') {
    return perms.some((p) => ['rep_view_tickets', 'view_own_orders'].includes(p));
  }
  if (section === 'online_report') {
    return perms.some((p) => ['rep_view_online_report', 'view_sales', 'view_financial_reports'].includes(p));
  }
  if (section === 'check_in') {
    return perms.some((p) => ['rep_check_in', 'scan_tickets', 'check_in_tickets'].includes(p));
  }
  return false;
}

export const ALL_REP_PERMISSIONS: { key: string; label: string; group: string }[] = [
  { key: 'view_all_events', label: 'مشاهده تمام رویدادها', group: 'دسترسی رویدادها' },
  { key: 'view_selected_events', label: 'مشاهده رویدادهای منتخب', group: 'دسترسی رویدادها' },
  { key: 'rep_issue_ticket', label: 'صدور بلیت (پنل نماینده)', group: 'بخش‌های پنل نماینده' },
  { key: 'rep_view_tickets', label: 'بلیت‌های صادرشده و حذف بلیت', group: 'بخش‌های پنل نماینده' },
  { key: 'rep_view_online_report', label: 'گزارش فروش اینترنتی و کارمزد سایت', group: 'بخش‌های پنل نماینده' },
  { key: 'rep_check_in', label: 'چک بلیت و اسکن QR با دوربین', group: 'بخش‌های پنل نماینده' },
  { key: 'create_order', label: 'ثبت سفارش در سیستم', group: 'فروش و عملیات' },
  { key: 'view_prices', label: 'مشاهده قیمت بلیت‌ها', group: 'فروش و عملیات' },
  { key: 'view_capacity', label: 'مشاهده ظرفیت سالن‌ها', group: 'فروش و عملیات' },
  { key: 'manage_contacts', label: 'مدیریت بانک مخاطبان', group: 'مخاطبان و ارتباطات' },
  { key: 'export_contacts', label: 'خروجی اکسل (XLSX) مخاطبان', group: 'مخاطبان و ارتباطات' },
  { key: 'send_bulk_sms', label: 'ارسال پیامک گروهی به مخاطبان رویداد و سانس', group: 'مخاطبان و ارتباطات' },
];
