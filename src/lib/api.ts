import type { BrandSettings } from '../types/tikama';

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

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = typeof data === 'object' && data && 'error' in data ? String((data as any).error) : 'خطا در ارتباط با سرور';
    throw new Error(message);
  }
  return data as T;
}

export function formatToman(amount: number | null | undefined): string {
  const val = Math.round(Number(amount || 0));
  return `${val.toLocaleString('fa-IR')} تومان`;
}

export function formatNumberFa(num: number | null | undefined): string {
  return Math.round(Number(num || 0)).toLocaleString('fa-IR');
}

export function formatJalaliFromIso(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.endsWith('Z') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso.slice(0, 16);
  }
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
    calculated: 'محاسبه‌شده',
    settled: 'تسویه‌شده',
    reversed: 'برگشت‌خورده',
    online: 'فروش آنلاین',
    representative: 'نماینده فروش',
    box_office: 'گیشه حضوری',
    online_gateway: 'درگاه آنلاین',
    cash: 'نقدی',
    pos_terminal: 'کارت‌خوان',
    rep_credit: 'پرداخت نماینده',
  };
  return map[status] || status;
}

export function brandAssetUrl(url: string | undefined, version: number | undefined): string {
  if (!url) return '';
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${version || 1}`;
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
