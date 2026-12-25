import { AlertTriangle, KeyRound, Lock, LogOut, Menu, Moon, QrCode, Shield, Smartphone, Sun, Ticket, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ArchivePageView } from './components/ArchivePageView';
import { AuthAndInstallerModal } from './components/AuthAndInstallerModal';
import { CmsPublicPageView } from './components/CmsPublicPageView';
import { CustomerAccountView } from './components/CustomerAccountView';
import { EntryScannerView } from './components/EntryScannerView';
import { EventBookingView } from './components/EventBookingView';
import { PaymentResultView } from './components/PaymentResultView';
import { PublicFooter } from './components/PublicFooter';
import { PublicStorefront } from './components/PublicStorefront';
import { SalesRepPanel } from './components/SalesRepPanel';
import { SuperAdminPanel } from './components/admin/SuperAdminPanel';
import { OfflineIndicator } from './components/PWAWidgets';
import { apiRequest, applyBrandIdentityToDocument, brandAssetUrl, setAuthToken, toPersianDigits } from './lib/api';
import type { AuthUser, BrandSettings, Category, EventItem, HeaderMenu, HomepageSection, PublicSettings, SellerPanelSection, SystemStatus } from './types/tikama';

type ActiveView =
  | { type: 'home' }
  | { type: 'login' }
  | { type: 'archive' }
  | { type: 'event'; slugOrId: string | number; initialSessionId?: number | null }
  | { type: 'customer' }
  | { type: 'payment-result'; search?: string }
  | { type: 'admin' }
  | { type: 'rep'; subRoute?: SellerPanelSection | null }
  | { type: 'scanner' }
  | { type: 'cms'; slug: string };

function userCanUseScanner(u: AuthUser | null): boolean {
  if (!u) return false;
  if (u.role === 'super_admin' || u.role === 'scanner') return true;
  if (u.role === 'sales_rep') {
    const perms = u.permissions || [];
    return perms.some((p) => ['rep_check_in', 'scan_tickets', 'check_in_tickets'].includes(p));
  }
  return false;
}

const SELLER_PATH_MAP: Record<string, SellerPanelSection> = {
  issue: 'issue',
  tickets: 'tickets',
  'online-report': 'online_report',
  'check-in': 'check_in',
  support: 'support',
};

const SELLER_SECTION_SLUGS: Record<SellerPanelSection, string> = {
  issue: 'issue',
  tickets: 'tickets',
  online_report: 'online-report',
  check_in: 'check-in',
  support: 'support',
};

function parseSellerRoute(pathname: string): SellerPanelSection | null | 'invalid' {
  const trimmed = pathname.replace(/\/+$/, '');
  if (trimmed === '/salers') return null;
  if (trimmed.startsWith('/salers/')) {
    const seg = trimmed.slice('/salers/'.length).split('/')[0];
    return SELLER_PATH_MAP[seg] || 'invalid';
  }
  return null;
}

const CustomerOtpLoginPage: React.FC<{
  brand: BrandSettings;
  onAuthenticated: (u: AuthUser) => void;
  onOpenStaffLogin: () => void;
  onBackHome: () => void;
}> = ({ brand, onAuthenticated, onOpenStaffLogin, onBackHome }) => {
  const [mobile, setMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const res = await apiRequest<{ message: string; mobile?: string; previewOtpCode?: string }>('/api/auth/otp-request', {
        method: 'POST',
        body: JSON.stringify({ mobile }),
      });
      if (res.mobile) setMobile(res.mobile);
      setOtpSent(true);
      setNotice(res.message);
      setPreviewOtp(res.previewOtpCode || '');
    } catch (error: any) {
      setErr(error?.message || 'خطا در ارسال کد تأیید');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/otp-verify', {
        method: 'POST',
        body: JSON.stringify({
          mobile,
          code,
          full_name: fullName.trim() || undefined,
          first_name: fullName.trim() || undefined,
          last_name: '',
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (error: any) {
      setErr(error?.message || 'کد تأیید نامعتبر است.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:py-20">
      <div className="rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/25 flex items-center justify-center text-[#3B6BFF]">
            <Smartphone className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-[#0E1320] dark:text-[#F4F6FA]">ورود کاربران</h1>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            {brand.brand_name} — ورود و ثبت‌نام کاربران صرفاً با شماره موبایل و کد یک‌بارمصرف انجام می‌شود.
          </p>
        </div>

        {err && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
            <div>{notice}</div>
            {previewOtp && <div className="font-data font-bold text-sm">کد ورود تولیدشده: {toPersianDigits(previewOtp)}</div>}
          </div>
        )}

        <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">شماره تلفن همراه</label>
              {otpSent && (
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setCode('');
                    setPreviewOtp('');
                    setNotice('');
                    setErr('');
                  }}
                  className="text-[11px] font-semibold text-[#3B6BFF] cursor-pointer"
                >
                  تغییر شماره
                </button>
              )}
            </div>
            <input
              required
              dir="ltr"
              type="tel"
              inputMode="numeric"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="09123456789"
              disabled={otpSent}
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white focus:outline-none focus:border-[#3B6BFF] disabled:opacity-60"
            />
          </div>

          {otpSent && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">کد تأیید ۶ رقمی</label>
                <input
                  required
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data tracking-widest text-[#0E1320] dark:text-white focus:outline-none focus:border-[#3B6BFF]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-600 dark:text-slate-300">نام (کاربران جدید)</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="نام و نام خانوادگی (اختیاری)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm text-[#0E1320] dark:text-white"
                />
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3.5 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'لطفاً صبر کنید...' : otpSent ? 'تأیید کد و ورود به پنل کاربری' : 'دریافت کد تأیید'}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={onOpenStaffLogin}
            className="font-semibold text-[#3B6BFF] hover:underline cursor-pointer"
          >
            ورود نمایندگان
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="font-medium text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer"
          >
            بازگشت به صفحه اصلی
          </button>
        </div>
      </div>
    </div>
  );
};

const SellerPortalLoginCard: React.FC<{
  brand: BrandSettings;
  onAuthenticated: (u: AuthUser) => void;
  onOpenCustomerLogin: () => void;
  onBackHome: () => void;
}> = ({ brand, onAuthenticated, onOpenCustomerLogin, onBackHome }) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (error: any) {
      setErr(error?.message || 'نام کاربری یا رمز عبور نامعتبر است.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:py-20">
      <div className="rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/25 flex items-center justify-center text-[#3B6BFF]">
            <KeyRound className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-[#0E1320] dark:text-[#F4F6FA]">ورود نمایندگان</h1>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            {brand.brand_name} — ورود نمایندگان فروش و مدیران سیستم با نام کاربری و رمز عبور.
          </p>
        </div>

        {err && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">نام کاربری</label>
            <input
              type="text"
              required
              dir="ltr"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="username"
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white focus:outline-none focus:border-[#3B6BFF]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">رمز عبور</label>
            <input
              type="password"
              required
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white focus:outline-none focus:border-[#3B6BFF]"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3.5 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'در حال احراز هویت...' : 'ورود نمایندگان'}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={onOpenCustomerLogin}
            className="font-semibold text-[#3B6BFF] hover:underline cursor-pointer"
          >
            ورود کاربران
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="font-medium text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer"
          >
            بازگشت به صفحه اصلی
          </button>
        </div>
      </div>
    </div>
  );
};

const DEFAULT_BRAND: BrandSettings = {
  id: 1,
  brand_name: 'TIKAMA | تیکاما',
  slogan: 'تیکاما؛ بلیت تجربه‌های تازه',
  domain: '',
  contact_phone: '021-88901234',
  contact_email: 'hello@tikama.ir',
  contact_address: 'تهران، بلوار نلسون ماندلا، خانه فرهنگ تیکاما',
  primary_color: '#3B6BFF',
  secondary_color: '#2754E6',
  accent_color: '#E6A23C',
  bg_dark: '#090B10',
  surface_dark: '#121620',
  text_dark: '#F4F6FA',
  button_color: '#3B6BFF',
  font_family: 'Vazirmatn',
  default_theme: 'dark',
  logo_main: '',
  logo_header: '',
  logo_dark: '',
  logo_light: '',
  logo_admin: '',
  logo_rep: '',
  logo_ticket: '',
  logo_pdf: '',
  logo_footer: '',
  favicon: '',
  browser_icon: '',
  pwa_icon: '',
  android_icon: '',
  ios_icon: '',
  shortcut_icon: '',
  asset_version: 1,
};

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [brand, setBrand] = useState<BrandSettings>(DEFAULT_BRAND);
  const [menus, setMenus] = useState<HeaderMenu[]>([]);
  const [sections, setSections] = useState<HomepageSection[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [archivePreview, setArchivePreview] = useState<EventItem[]>([]);
  const [archiveTotalCount, setArchiveTotalCount] = useState<number>(0);
  const [cities, setCities] = useState<{ city: string; count: number }[]>([]);
  const [organizers, setOrganizers] = useState<{ organizer: string; event_count: number }[]>([]);
  const [cmsPages, setCmsPages] = useState<{ slug: string; title: string; page_type: string }[]>([]);
  const [cmsArticle, setCmsArticle] = useState<any>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [view, setView] = useState<ActiveView>({ type: 'home' });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'otp' | 'setup_admin'>('otp');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [publicSettings, setPublicSettings] = useState<PublicSettings | null>(null);
  const [bestsellersRefreshKey, setBestsellersRefreshKey] = useState(0);
  const [postLoginReturnView, setPostLoginReturnView] = useState<ActiveView | null>(null);
  const [failedHeaderLogoUrls, setFailedHeaderLogoUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFailedHeaderLogoUrls({});
  }, [brand.asset_version, brand.logo_header, brand.logo_dark, brand.logo_light]);

  // Sync HTML .dark class with theme state
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Reset failed header logo cache whenever brand logos update or are removed
  useEffect(() => {
    setFailedHeaderLogoUrls({});
  }, [brand.logo_dark, brand.logo_light, brand.asset_version]);

  async function loadPublicSettings() {
    const res = await apiRequest<PublicSettings>('/api/settings/public');
    setPublicSettings(res);
    setBestsellersRefreshKey((k) => k + 1);
  }

  async function loadInitialData() {
    const [statusRes, brandRes, catalogRes, pubRes] = await Promise.all([
      apiRequest<SystemStatus>('/api/system/status'),
      apiRequest<{ brand: BrandSettings; menus: HeaderMenu[]; sections: HomepageSection[] }>('/api/brand'),
      apiRequest<any>('/api/catalog'),
      apiRequest<PublicSettings>('/api/settings/public'),
    ]);
    setSystemStatus(statusRes);
    setPublicSettings(pubRes);
    if (brandRes.brand) {
      setBrand(brandRes.brand);
      applyBrandIdentityToDocument(brandRes.brand);
    }
    setMenus(brandRes.menus || []);
    setSections(brandRes.sections || []);
    setCategories(catalogRes.categories || []);
    setEvents(catalogRes.events || []);
    setArchivePreview(catalogRes.archivePreview || []);
    setArchiveTotalCount(Number(catalogRes.archiveTotalCount || 0));
    setCities(catalogRes.cities || []);
    setOrganizers(catalogRes.organizers || []);
    setCmsPages(catalogRes.cmsPages || []);
  }

  const syncViewFromLocation = () => {
    const pathname = window.location.pathname;
    const params = new URLSearchParams(window.location.search);

    // Never loop infinitely if SPA was mistakenly served for /install/index.php;
    // only attempt a single hard navigation when visiting /install without index.php.
    if (pathname === '/install' || pathname === '/install/') {
      const tried = sessionStorage.getItem('tikama_install_nav_once');
      if (!tried) {
        sessionStorage.setItem('tikama_install_nav_once', '1');
        window.location.replace('/install/index.php');
        return;
      }
    }

    if (pathname === '/superadmin' || pathname.startsWith('/superadmin/')) {
      setView({ type: 'admin' });
      return;
    }
    if (pathname === '/salers' || pathname.startsWith('/salers/')) {
      const sub = parseSellerRoute(pathname);
      setView({ type: 'rep', subRoute: sub === 'invalid' ? null : sub });
      return;
    }
    if (pathname === '/scanner' || pathname === '/scanner/') {
      setView({ type: 'scanner' });
      return;
    }
    if (pathname === '/archive' || pathname === '/archive/') {
      setView({ type: 'archive' });
      return;
    }
    if (pathname.startsWith('/shows/')) {
      const rest = pathname.replace('/shows/', '').replace(/\/+$/, '');
      const sessionMatch = rest.match(/^([^/]+)\/session\/(\d+)$/);
      if (sessionMatch) {
        setView({
          type: 'event',
          slugOrId: decodeURIComponent(sessionMatch[1]),
          initialSessionId: Number(sessionMatch[2]),
        });
        return;
      }
      const slug = decodeURIComponent(rest);
      if (slug) {
        setView({ type: 'event', slugOrId: slug, initialSessionId: null });
        return;
      }
    }
    const qEvent = params.get('event');
    if (qEvent) {
      setView({ type: 'event', slugOrId: qEvent, initialSessionId: null });
      return;
    }
    if (pathname === '/payment-result' || pathname === '/payment-result/') {
      setView({ type: 'payment-result', search: window.location.search });
      return;
    }
    if (pathname === '/login' || pathname === '/login/') {
      setView({ type: 'login' });
      return;
    }
    if (pathname === '/account' || pathname === '/account/') {
      setView({ type: 'customer' });
      return;
    }
    const cleanPath = pathname.replace(/^\/+|\/+$/g, '');
    if (['faq', 'contact', 'terms', 'about'].includes(cleanPath)) {
      apiRequest<{ page: any }>(`/api/cms/${cleanPath}`)
        .then((res) => {
          setCmsArticle(res.page);
          setView({ type: 'cms', slug: cleanPath });
        })
        .catch(() => setView({ type: 'home' }));
      return;
    }
    setView((prev) =>
      ['event', 'cms', 'archive', 'rep', 'admin', 'login', 'customer', 'scanner', 'payment-result'].includes(prev.type)
        ? { type: 'home' }
        : prev
    );
  };

  useEffect(() => {
    let active = true;
    loadInitialData().catch(() => {});
    syncViewFromLocation();
    apiRequest<{ user: AuthUser | null }>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        if (res?.user) {
          setUser(res.user);
        } else {
          setUser(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    window.addEventListener('popstate', syncViewFromLocation);
    return () => {
      active = false;
      window.removeEventListener('popstate', syncViewFromLocation);
    };
  }, []);

  const openShowBySlug = (slug: string) => {
    setView({ type: 'event', slugOrId: slug });
    window.history.pushState({}, '', `/shows/${encodeURIComponent(slug)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openArchivePage = () => {
    setMobileMenuOpen(false);
    setView({ type: 'archive' });
    window.history.pushState({}, '', '/archive');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  async function openCmsPage(slug: string) {
    try {
      const res = await apiRequest<{ page: any }>(`/api/cms/${slug}`);
      setCmsArticle(res.page);
      setView({ type: 'cms', slug });
      window.history.pushState({}, '', `/${encodeURIComponent(slug)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // ignore
    }
  }

  function handleMenuClick(m: HeaderMenu) {
    setMobileMenuOpen(false);
    if (m.target_type === 'category') {
      setSelectedCategory(m.target_value);
      setView({ type: 'home' });
      setTimeout(() => document.getElementById('events-catalog')?.scrollIntoView({ behavior: 'smooth' }), 60);
    } else {
      setSelectedCategory('all');
      setView({ type: 'home' });
    }
  }

  function routeUserByRole(u: AuthUser) {
    if (postLoginReturnView) {
      const ret = postLoginReturnView;
      setPostLoginReturnView(null);
      setView(ret);
      if (ret.type === 'event') {
        window.history.pushState({}, '', `/shows/${encodeURIComponent(String(ret.slugOrId))}`);
      } else if (ret.type === 'customer') {
        window.history.pushState({}, '', '/account');
      } else if (ret.type === 'payment-result') {
        window.history.pushState({}, '', `/payment-result${ret.search || ''}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (u.role === 'super_admin') {
      setView({ type: 'admin' });
      window.history.pushState({}, '', '/superadmin');
    } else if (u.role === 'sales_rep') {
      openSellerPanel(null);
      return;
    } else if (u.role === 'scanner') {
      setView({ type: 'scanner' });
      window.history.pushState({}, '', '/scanner');
    } else {
      setView({ type: 'customer' });
      window.history.pushState({}, '', '/account');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleLogout() {
    apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setMobileMenuOpen(false);
    if (window.location.pathname.startsWith('/salers')) {
      setView({ type: 'rep', subRoute: null });
      window.history.pushState({}, '', '/salers');
      return;
    }
    if (window.location.pathname.startsWith('/superadmin')) {
      setView({ type: 'admin' });
      window.history.pushState({}, '', '/superadmin');
      return;
    }
    setView({ type: 'home' });
    if (['/account', '/scanner', '/login'].includes(window.location.pathname)) {
      window.history.pushState({}, '', '/');
    }
  }

  const openCustomerLogin = () => {
    setMobileMenuOpen(false);
    if (systemStatus?.needsSuperAdminSetup) {
      setAuthModalMode('setup_admin');
      setAuthModalOpen(true);
      return;
    }
    setView({ type: 'login' });
    window.history.pushState({}, '', '/login');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSuperAdminPanel = () => {
    setMobileMenuOpen(false);
    setView({ type: 'admin' });
    if (window.location.pathname !== '/superadmin') {
      window.history.pushState({}, '', '/superadmin');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSellerPanel = (subRoute: SellerPanelSection | null = null) => {
    setMobileMenuOpen(false);
    setView({ type: 'rep', subRoute });
    const nextUrl = subRoute ? `/salers/${SELLER_SECTION_SLUGS[subRoute]}` : '/salers';
    if (window.location.pathname !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const headerLogoCandidates = [
    brand.logo_header,
    ...(theme === 'dark' ? [brand.logo_dark, brand.logo_light] : [brand.logo_light, brand.logo_dark]),
    brand.logo_main,
  ]
    .map((src) => brandAssetUrl(typeof src === 'string' ? src.trim() : '', brand.asset_version))
    .filter((url, idx, arr) => Boolean(url) && arr.indexOf(url) === idx);

  const activeHeaderLogoUrl = headerLogoCandidates.find((url) => !failedHeaderLogoUrls[url]) || '';

  return (
    <div className="min-h-screen flex flex-col bg-[#F9FAFC] dark:bg-[#090B10] text-[#0E1320] dark:text-[#F4F6FA] transition-colors duration-200">
      {/* Strictly 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-[#F9FAFC]/90 dark:bg-[#090B10]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08]">
        <div className="mx-auto max-w-[1360px] h-full px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Brand Logo (when uploaded) + Single-line Brand Wordmark */}
          <button
            onClick={() => {
              setSelectedCategory('all');
              setView({ type: 'home' });
              window.history.pushState({}, '', '/');
            }}
            className="flex items-center gap-2 sm:gap-2.5 text-base sm:text-lg font-bold tracking-tight text-[#0E1320] dark:text-[#F4F6FA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeHeaderLogoUrl && (
              <img
                key={activeHeaderLogoUrl}
                src={activeHeaderLogoUrl}
                alt="لوگوی تیکاما"
                onError={() =>
                  setFailedHeaderLogoUrls((prev) =>
                    prev[activeHeaderLogoUrl] ? prev : { ...prev, [activeHeaderLogoUrl]: true }
                  )
                }
                className="h-8 sm:h-9 w-auto max-w-[96px] sm:max-w-[136px] object-contain block select-none shrink-0"
              />
            )}
            <span className="inline-flex items-center whitespace-nowrap">
              <span>تیکاما</span>
              <span className="mx-1 sm:mx-1.5 text-slate-300 dark:text-white/25">|</span>
              <span className="font-latin tracking-wide">TIKAMA</span>
            </span>
          </button>

          {/* Zone 2: Clean Single-Line Nav Links (Editable from Admin + Archive) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5A6478] dark:text-[#8F99AD]">
            {menus.slice(0, 4).map((m) => (
              <button
                key={m.id}
                onClick={() => handleMenuClick(m)}
                className="hover:text-[#0E1320] dark:hover:text-[#F4F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {m.label}
              </button>
            ))}
            <button
              type="button"
              onClick={openArchivePage}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view.type === 'archive'
                  ? 'text-[#3B6BFF] dark:text-[#93B4FF] font-semibold'
                  : 'hover:text-[#0E1320] dark:hover:text-[#F4F6FA]'
              }`}
            >
              آرشیو
            </button>
          </nav>

          {/* Zone 3: Primary Action / Account Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="تغییر تم روشن و تاریک"
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                {user.role === 'super_admin' && (
                  <button
                    onClick={openSuperAdminPanel}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                      view.type === 'admin' ? 'text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white'
                    }`}
                    style={view.type === 'admin' ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
                  >
                    پنل مدیریت
                  </button>
                )}
                {user.role === 'sales_rep' && (
                  <button
                    onClick={() => openSellerPanel(null)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                      view.type === 'rep' ? 'text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white'
                    }`}
                    style={view.type === 'rep' ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
                  >
                    پنل نماینده
                  </button>
                )}
                {userCanUseScanner(user) && (
                  <button
                    onClick={() => {
                      setView({ type: 'scanner' });
                      window.history.pushState({}, '', '/scanner');
                    }}
                    aria-label="اسکنر ورود QR"
                    title="اسکنر ورود QR"
                    className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                )}
                {user.role === 'customer' && (
                  <button
                    onClick={() => {
                      setView({ type: 'customer' });
                      window.history.pushState({}, '', '/account');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span className="max-w-[110px] truncate">{user.full_name}</span>
                  </button>
                )}
                <button
                  onClick={handleLogout}
                  aria-label="خروج"
                  title="خروج از حساب"
                  className="p-2 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={openCustomerLogin}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                ورود
              </button>
            )}

            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="منو"
              className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white dark:bg-[#121620] border-b border-slate-200 dark:border-white/10 px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2">
              {menus.map((m) => (
                <button
                  key={m.id}
                  onClick={() => handleMenuClick(m)}
                  className="text-right py-2 px-3 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
                >
                  {m.label}
                </button>
              ))}
              <button
                type="button"
                onClick={openArchivePage}
                className="text-right py-2 px-3 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
              >
                آرشیو رویدادهای برگزارشده
              </button>
            </div>
            {user ? (
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-wrap gap-2">
                {user.role === 'super_admin' && (
                  <button onClick={openSuperAdminPanel} className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#3B6BFF] text-white">
                    پنل مدیریت
                  </button>
                )}
                {user.role === 'sales_rep' && (
                  <button onClick={() => openSellerPanel(null)} className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#3B6BFF] text-white">
                    پنل نماینده
                  </button>
                )}
                {userCanUseScanner(user) && (
                  <button
                    onClick={() => {
                      setView({ type: 'scanner' });
                      window.history.pushState({}, '', '/scanner');
                      setMobileMenuOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15"
                  >
                    اسکنر QR
                  </button>
                )}
                {user.role === 'customer' && (
                  <button
                    onClick={() => {
                      setView({ type: 'customer' });
                      window.history.pushState({}, '', '/account');
                      setMobileMenuOpen(false);
                    }}
                    className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15"
                  >
                    پنل کاربری
                  </button>
                )}
                <button onClick={handleLogout} className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-500">
                  خروج
                </button>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex items-center gap-2">
                <button
                  type="button"
                  onClick={openCustomerLogin}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="flex-1 py-2.5 rounded-lg text-xs font-semibold text-white text-center cursor-pointer"
                >
                  ورود
                </button>
                <button
                  type="button"
                  onClick={() => openSellerPanel(null)}
                  className="px-3.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15 text-[#0E1320] dark:text-white cursor-pointer"
                >
                  ورود نمایندگان
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content Router */}
      {view.type === 'home' && (
        <PublicStorefront
          brand={brand}
          categories={categories}
          events={events}
          archivePreview={archivePreview}
          archiveTotalCount={archiveTotalCount}
          cities={cities}
          organizers={organizers}
          sections={sections}
          cmsPages={cmsPages}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          onOpenEvent={(ev) => openShowBySlug(ev.slug)}
          onOpenEventSlug={openShowBySlug}
          onOpenArchive={openArchivePage}
          onOpenCmsPage={openCmsPage}
          onSearchQuery={setSearchQuery}
          searchQuery={searchQuery}
          bestsellersRefreshKey={bestsellersRefreshKey}
          isLoggedIn={Boolean(user)}
          userId={user?.id ?? null}
        />
      )}

      {view.type === 'archive' && (
        <ArchivePageView
          onOpenEvent={(ev) => openShowBySlug(ev.slug)}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {view.type === 'event' && (
        <EventBookingView
          eventSlugOrId={view.slugOrId}
          initialSessionId={view.initialSessionId}
          brand={brand}
          user={user}
          seatColors={publicSettings?.seatColors}
          publicSettings={publicSettings}
          onBack={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
            setBestsellersRefreshKey((k) => k + 1);
          }}
          onOpenEventSlug={openShowBySlug}
          onReplaceEventSlug={(nextSlug, sessionId) => {
            setView({ type: 'event', slugOrId: nextSlug, initialSessionId: sessionId ?? null });
            const nextUrl = sessionId
              ? `/shows/${encodeURIComponent(nextSlug)}/session/${sessionId}`
              : `/shows/${encodeURIComponent(nextSlug)}`;
            window.history.replaceState({}, '', nextUrl);
          }}
          onRequireAuth={(fromReview) => {
            if (fromReview) {
              setPostLoginReturnView(view);
              window.history.pushState({}, '', `/login?redirect=${encodeURIComponent(`/shows/${view.slugOrId}`)}`);
            }
            setAuthModalMode('otp');
            setAuthModalOpen(true);
          }}
          onAuthenticated={(u) => setUser(u)}
          onOpenCustomerAccount={() => {
            setView({ type: 'customer' });
            window.history.pushState({}, '', '/account');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {view.type === 'login' && !user && (
        <CustomerOtpLoginPage
          brand={brand}
          onAuthenticated={(u) => {
            setUser(u);
            routeUserByRole(u);
          }}
          onOpenStaffLogin={() => openSellerPanel(null)}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {view.type === 'login' && user && (
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <div className="rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-8 space-y-4">
            <h2 className="text-lg font-black text-[#0E1320] dark:text-white">شما هم‌اکنون وارد حساب خود شده‌اید</h2>
            <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">{user.full_name}</p>
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => routeUserByRole(user)}
                className="px-5 py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
              >
                ورود به پنل خود
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-5 py-2.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-bold cursor-pointer"
              >
                خروج
              </button>
            </div>
          </div>
        </div>
      )}

      {!authChecked && ['login', 'customer', 'admin', 'rep', 'scanner'].includes(view.type) && (
        <div className="mx-auto max-w-md px-4 py-24 text-center space-y-3">
          <div className="mx-auto w-9 h-9 rounded-full border-2 border-[#3B6BFF] border-t-transparent animate-spin" />
          <p className="text-xs font-semibold text-[#5A6478] dark:text-[#8F99AD]">در حال بررسی وضعیت نشست کاربری...</p>
        </div>
      )}

      {authChecked && view.type === 'customer' && !user && (
        <CustomerOtpLoginPage
          brand={brand}
          onAuthenticated={(u) => {
            setUser(u);
            routeUserByRole(u);
          }}
          onOpenStaffLogin={() => openSellerPanel(null)}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {authChecked && view.type === 'customer' && user && (
        <CustomerAccountView
          user={user}
          brand={brand}
          onOpenEvent={(ev) => openShowBySlug(ev.slug)}
          onUserUpdated={setUser}
        />
      )}

      {authChecked && view.type === 'admin' && !user && (
        <SellerPortalLoginCard
          brand={brand}
          onAuthenticated={(u) => {
            setUser(u);
            routeUserByRole(u);
          }}
          onOpenCustomerLogin={openCustomerLogin}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {authChecked && view.type === 'admin' && user && user.role !== 'super_admin' && (
        <div className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-8 space-y-5">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <Shield className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-black text-[#0E1320] dark:text-white">دسترسی غیرمجاز (۴۰۳)</h2>
              <p className="text-xs leading-relaxed text-[#5A6478] dark:text-[#8F99AD]">
                حساب کاربری شما مجوز ورود به پنل مدیریت را ندارد. این بخش صرفاً برای مدیران مجاز سیستم در دسترس است.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => routeUserByRole(user)}
                className="px-5 py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
              >
                انتقال به پنل مجاز من
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-5 py-2.5 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-bold cursor-pointer"
              >
                خروج از حساب
              </button>
            </div>
          </div>
        </div>
      )}

      {authChecked && view.type === 'admin' && user?.role === 'super_admin' && (
        <SuperAdminPanel
          brand={brand}
          onBrandUpdated={(b) => {
            setBrand(b);
            applyBrandIdentityToDocument(b);
          }}
          onCatalogChanged={() => loadInitialData().catch(() => {})}
          onPublicSettingsChanged={() => loadPublicSettings().catch(() => {})}
        />
      )}

      {authChecked && view.type === 'rep' && !user && (
        <SellerPortalLoginCard
          brand={brand}
          onAuthenticated={(u) => {
            setUser(u);
            routeUserByRole(u);
          }}
          onOpenCustomerLogin={openCustomerLogin}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {authChecked && view.type === 'rep' && user && user.role !== 'sales_rep' && user.role !== 'super_admin' && (
        <div className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-8 space-y-5">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-black text-[#0E1320] dark:text-white">دسترسی غیرمجاز (۴۰۳)</h2>
              <p className="text-xs leading-relaxed text-[#5A6478] dark:text-[#8F99AD]">
                حساب کاربری فعلی شما مجوز ورود به پنل نمایندگان فروش را ندارد. این بخش صرفاً در اختیار نمایندگان فروش تاییدشده است.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setView({ type: 'home' });
                  window.history.pushState({}, '', '/');
                }}
                className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-bold text-[#0E1320] dark:text-white cursor-pointer"
              >
                بازگشت به صفحه اصلی
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-5 py-2.5 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-bold cursor-pointer"
              >
                خروج و ورود با حساب نماینده
              </button>
            </div>
          </div>
        </div>
      )}

      {authChecked && view.type === 'rep' && user && (user.role === 'sales_rep' || user.role === 'super_admin') && (
        <SalesRepPanel
          user={user}
          brand={brand}
          activeSubRoute={view.subRoute || null}
          seatColors={publicSettings?.seatColors}
          onNavigateSection={(sec) => openSellerPanel(sec)}
        />
      )}

      {authChecked && view.type === 'scanner' && !user && (
        <SellerPortalLoginCard
          brand={brand}
          onAuthenticated={(u) => {
            setUser(u);
            routeUserByRole(u);
          }}
          onOpenCustomerLogin={openCustomerLogin}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {authChecked && view.type === 'scanner' && user && !userCanUseScanner(user) && (
        <div className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-8 space-y-5">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-black text-[#0E1320] dark:text-white">عدم دسترسی به اسکنر ورود (۴۰۳)</h2>
            <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
              حساب کاربری شما مجوز چک بلیت و اسکنر ورود را ندارد.
            </p>
            <button
              type="button"
              onClick={() => routeUserByRole(user)}
              className="px-5 py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
            >
              بازگشت به پنل مجاز
            </button>
          </div>
        </div>
      )}

      {authChecked && view.type === 'scanner' && user && userCanUseScanner(user) && (
        <EntryScannerView user={user} />
      )}

      {view.type === 'cms' && cmsArticle && (
        <CmsPublicPageView
          page={cmsArticle}
          onBack={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {view.type === 'payment-result' && (
        <PaymentResultView
          brand={brand}
          user={user}
          onRequireLogin={() => {
            setPostLoginReturnView({ type: 'payment-result', search: window.location.search });
            setAuthModalMode('otp');
            setAuthModalOpen(true);
          }}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
          onOpenAccount={() => {
            setView({ type: 'customer' });
            window.history.pushState({}, '', '/account');
          }}
        />
      )}

      {/* Unified Public Footer across all public views */}
      {['home', 'archive', 'event', 'cms', 'customer', 'payment-result'].includes(view.type) && (
        <PublicFooter
          brand={brand}
          cmsPages={cmsPages}
          enamadConfig={publicSettings?.enamadConfig}
          onOpenArchive={openArchivePage}
          onOpenCmsPage={(slug) => openCmsPage(slug)}
        />
      )}

      {/* Auth & First-Run Super Admin Installation Modal */}
      <AuthAndInstallerModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        systemStatus={systemStatus}
        onClose={() => {
          setAuthModalOpen(false);
        }}
        onAuthenticated={(u, installedNow) => {
          setUser(u);
          if (installedNow) {
            loadInitialData().catch(() => {});
          }
          routeUserByRole(u);
        }}
      />
      <OfflineIndicator />
    </div>
  );
}
