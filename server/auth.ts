import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  full_name: string;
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

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser | null;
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
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      role,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { uid: number; role: string } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return { uid: Number(parsed.uid), role: String(parsed.role) };
  } catch {
    return null;
  }
}

export function loadAuthUser(userId: number): AuthUser | null {
  const row = db
    .prepare('SELECT id, full_name, username, mobile, email, role, is_active FROM users WHERE id = ?')
    .get(userId) as Omit<AuthUser, 'permissions' | 'allowed_event_ids'> | undefined;
  if (!row || !row.is_active) return null;

  let permissions: string[] = [];
  let allowedEventIds: number[] = [];
  let repId: number | null = null;
  let repCode: string | null = null;

  if (row.role === 'super_admin') {
    permissions = ['*'];
  } else if (row.role === 'sales_rep') {
    const rep = db
      .prepare(
        `SELECT sr.id, sr.rep_code, sr.custom_permissions_json, sr.allowed_event_ids_json, sr.is_active,
                pg.permissions_json as group_permissions_json
         FROM sales_representatives sr
         LEFT JOIN permission_groups pg ON pg.id = sr.permission_group_id
         WHERE sr.user_id = ?`
      )
      .get(row.id) as
      | {
          id: number;
          rep_code: string;
          custom_permissions_json: string;
          allowed_event_ids_json: string;
          is_active: number;
          group_permissions_json: string | null;
        }
      | undefined;
    if (rep && rep.is_active) {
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

export function extractAuthMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const verified = verifySessionToken(token);
    if (verified) {
      req.authUser = loadAuthUser(verified.uid);
    }
  }
  next();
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

export const ALL_REP_PERMISSIONS: { key: string; label: string; group: string }[] = [
  { key: 'view_all_events', label: 'مشاهده تمام رویدادها', group: 'رویدادها' },
  { key: 'view_selected_events', label: 'مشاهده رویدادهای منتخب', group: 'رویدادها' },
  { key: 'view_prices', label: 'مشاهده قیمت‌ها', group: 'رویدادها' },
  { key: 'view_capacity', label: 'مشاهده ظرفیت سالن‌ها', group: 'رویدادها' },
  { key: 'create_order', label: 'ثبت سفارش جدید', group: 'فروش و بلیت' },
  { key: 'sell_ticket', label: 'فروش بلیت حضوری / نمایندگی', group: 'فروش و بلیت' },
  { key: 'issue_ticket', label: 'صدور بلیت دیجیتال', group: 'فروش و بلیت' },
  { key: 'issue_guest_ticket', label: 'صدور بلیت مهمان', group: 'فروش و بلیت' },
  { key: 'lock_seats', label: 'قفل موقت صندلی بدون بلیت', group: 'فروش و بلیت' },
  { key: 'cancel_order', label: 'لغو سفارش', group: 'فروش و بلیت' },
  { key: 'view_own_orders', label: 'مشاهده سفارش‌های خود', group: 'گزارش و سفارش' },
  { key: 'view_other_orders', label: 'مشاهده سفارش سایر نمایندگان', group: 'گزارش و سفارش' },
  { key: 'view_sales', label: 'مشاهده آمار فروش', group: 'مالی و پورسانت' },
  { key: 'view_commissions', label: 'مشاهده پورسانت', group: 'مالی و پورسانت' },
  { key: 'view_financial_reports', label: 'مشاهده گزارش مالی', group: 'مالی و پورسانت' },
  { key: 'manage_customers', label: 'مدیریت مشتریان', group: 'مشتریان' },
  { key: 'view_customer_contacts', label: 'مشاهده شماره تماس مشتریان', group: 'مشتریان' },
];
