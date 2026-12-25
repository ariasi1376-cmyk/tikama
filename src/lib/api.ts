import type { AuthUser, BrandSettings, SellerPanelSection } from '../types/tikama';
import { gregorianToJalali, pad2 } from './jalali';

// Hold Bearer token strictly in JavaScript memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers, credentials: 'include' });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = typeof data === 'object' && data && 'error' in data ? String((data as any).error) : 'خطا در ارتباط با سرور';
    const err: any = new Error(message);
    err.status = res.status;
    if (typeof data === 'object' && data) {
      err.data = data;
    }
    throw err;
  }
  return data as T;
}

export function sanitizeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let candidate = s;
  if (/^(neshan\.org|nshn\.ir|maps\.neshan\.org)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

export function extractCoordsFromNeshanUrl(rawUrl: string): { lat: number; lng: number } | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  const atMatch = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  try {
    const u = new URL(sanitizeHttpUrl(s));
    const lat = Number(u.searchParams.get('lat'));
    const lng = Number(u.searchParams.get('lng') || u.searchParams.get('lon'));
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  } catch {
    // ignore
  }
  return null;
}

export function resolveSafeNeshanUrl(input: {
  neshan_resolved_url?: unknown;
  neshan_url?: unknown;
  neshan_code?: unknown;
  geo_lat?: unknown;
  geo_lng?: unknown;
}): string {
  const preResolved = sanitizeHttpUrl(input.neshan_resolved_url);
  if (preResolved) return preResolved;
  const direct = sanitizeHttpUrl(input.neshan_url);
  if (direct) return direct;
  const rawCode = String(input.neshan_code || '').trim();
  if (rawCode) {
    const asUrl = sanitizeHttpUrl(rawCode);
    if (asUrl) return asUrl;
    if (/^[a-zA-Z0-9_-]{3,40}$/.test(rawCode)) {
      return `https://nshn.ir/${encodeURIComponent(rawCode)}`;
    }
    return `https://neshan.org/maps/search?term=${encodeURIComponent(rawCode)}`;
  }
  const latRaw = input.geo_lat;
  const lngRaw = input.geo_lng;
  if (latRaw !== null && latRaw !== undefined && latRaw !== '' && lngRaw !== null && lngRaw !== undefined && lngRaw !== '') {
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return `https://neshan.org/maps/@${lat.toFixed(6)},${lng.toFixed(6)},16z`;
    }
  }
  return '';
}

export async function downloadAuthPdf(
  url: string,
  filename: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const method = options.method || (options.body ? 'POST' : 'GET');
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  const res = await fetch(url, { method, headers, body, credentials: 'include' });
  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const errData = await res.json();
      throw new Error(errData?.error || 'خطا در دانلود فایل PDF بلیت');
    }
    throw new Error('خطا در دانلود فایل PDF بلیت');
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
}

export function formatToman(amount: number | null | undefined): string {
  const val = Math.round(Number(amount || 0));
  return `${val.toLocaleString('fa-IR')} تومان`;
}

export function formatNumberFa(num: number | null | undefined): string {
  return Math.round(Number(num || 0)).toLocaleString('fa-IR');
}

export function toPersianDigits(val: string | number | null | undefined): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(val ?? '').replace(/\d/g, (d) => map[Number(d)]);
}

export function formatJalaliFromIso(iso: string | null | undefined, includeTime = true): string {
  if (!iso) return '—';
  const raw = String(iso).trim();
  if (!raw || raw.startsWith('0000-00-00')) return '—';
  const normalized = raw.includes('T')
    ? /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      ? raw
      : `${raw}+03:30`
    : /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? `${raw}T12:00:00+03:30`
      : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
        ? raw.replace(' ', 'T')
        : `${raw.replace(' ', 'T')}+03:30`;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return raw;
  const tehran = new Date(ms + 3.5 * 60 * 60 * 1000);
  const { jy, jm, jd } = gregorianToJalali(tehran.getUTCFullYear(), tehran.getUTCMonth() + 1, tehran.getUTCDate());
  const datePart = toPersianDigits(`${jy}/${pad2(jm)}/${pad2(jd)}`);
  if (!includeTime || /^\d{4}-\d{2}-\d{2}$/.test(raw)) return datePart;
  const timePart = toPersianDigits(`${pad2(tehran.getUTCHours())}:${pad2(tehran.getUTCMinutes())}`);
  return `${datePart} · ${timePart}`;
}

export function statusLabelFa(status: string): string {
  const map: Record<string, string> = {
    pending_payment: 'در انتظار پرداخت',
    paid: 'پرداخت‌شده',
    completed: 'تکمیل‌شده',
    failed: 'ناموفق',
    cancelled: 'لغوشده',
    refunded: 'مستردشده',
    on_sale: 'در حال فروش',
    paused: 'توقف فروش',
    sold_out: 'تکمیل ظرفیت',
    draft: 'پیش‌نویس',
    ended: 'پایان‌یافته',
    valid: 'معتبر',
    used: 'مصرف‌شده',
    online: 'فروش آنلاین',
    representative: 'نماینده فروش',
    box_office: 'گیشه حضوری',
    online_gateway: 'درگاه آنلاین',
    cash: 'نقدی',
    pos_terminal: 'کارت‌خوان',
    rep_credit: 'صدور نماینده',
    new: 'جدید',
    in_progress: 'در حال بررسی',
    waiting_user: 'منتظر پاسخ کاربر',
    answered: 'پاسخ داده‌شده',
    closed: 'بسته‌شده',
  };
  return map[status] || status;
}

export function brandAssetUrl(url: string | undefined, version: number | undefined): string {
  if (!url) return '';
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${version || 1}`;
}

export function normalizeMediaUrl(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(https?:\/\/|data:|blob:)/i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return s.startsWith('/') ? s : `/${s.replace(/^\.?\//, '')}`;
}

export const RESERVED_EVENT_SLUGS = new Set([
  'admin',
  'salers',
  'sales',
  'rep',
  'reps',
  'seller',
  'sellers',
  'scanner',
  'api',
  'uploads',
  'assets',
  'install',
  'installer',
  'shows',
  'events',
  'event',
  'account',
  'profile',
  'login',
  'logout',
  'auth',
  'checkout',
  'payment',
  'payments',
  'contact',
  'about',
  'faq',
  'rules',
  'terms',
  'privacy',
  'archive',
  'past-events',
  'ticket',
  'tickets',
  'support',
  'blog',
  'news',
  'superadmin',
  'payment-result',
  'public',
  'storage',
  'sitemap',
  'robots',
]);

export function normalizeCustomSlugClient(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateCustomSlugClient(slug: string): string | null {
  if (!slug) return null; // Empty means auto-generate on save
  if (slug.length < 2 || slug.length > 90) {
    return 'آدرس اختصاصی باید بین ۲ تا ۹۰ کاراکتر باشد.';
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return 'آدرس اختصاصی فقط می‌تواند شامل حروف کوچک انگلیسی، اعداد و خط تیره (-) باشد.';
  }
  if (RESERVED_EVENT_SLUGS.has(slug)) {
    return 'این آدرس جزء مسیرهای رزروشده سیستم است و قابل انتخاب نیست.';
  }
  return null;
}

export function applyBrandIdentityToDocument(brand: BrandSettings) {
  const root = document.documentElement;
  if (brand.primary_color) root.style.setProperty('--tikama-primary', brand.primary_color);
  if (brand.secondary_color) root.style.setProperty('--tikama-secondary', brand.secondary_color);
  if (brand.accent_color) root.style.setProperty('--tikama-accent', brand.accent_color);
  if (brand.button_color) root.style.setProperty('--tikama-button', brand.button_color);
  if (brand.font_family) {
    root.style.setProperty('--tikama-font', `'${brand.font_family}', 'Vazirmatn', system-ui, sans-serif`);
  }
  if (brand.brand_name) {
    document.title = `${brand.brand_name} — ${brand.slogan || 'بلیت تجربه‌های تازه'}`;
  }
  if (brand.favicon) {
    let link = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = brandAssetUrl(brand.favicon, brand.asset_version);
  }
}

export function hasSellerSectionAccess(user: AuthUser | null | undefined, section: SellerPanelSection): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (user.role !== 'sales_rep' || !user.rep_id) return false;
  if (section === 'support') return true;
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

export function getRepAllowedSections(user: AuthUser | null | undefined): SellerPanelSection[] {
  const sections: SellerPanelSection[] = ['issue', 'tickets', 'online_report', 'check_in', 'support'];
  return sections.filter((sec) => hasSellerSectionAccess(user, sec));
}
