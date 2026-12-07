import { AlertTriangle, KeyRound, Lock, LogOut, Menu, Moon, QrCode, Shield, Sun, Ticket, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ArchivePageView } from './components/ArchivePageView';
import { AuthAndInstallerModal } from './components/AuthAndInstallerModal';
import { CmsPublicPageView } from './components/CmsPublicPageView';
import { CustomerAccountView } from './components/CustomerAccountView';
import { EntryScannerView } from './components/EntryScannerView';
import { EventBookingView } from './components/EventBookingView';
import { PublicStorefront } from './components/PublicStorefront';
import { SalesRepPanel } from './components/SalesRepPanel';
import { SuperAdminPanel } from './components/admin/SuperAdminPanel';
import { apiRequest, applyBrandIdentityToDocument, brandAssetUrl, setAuthToken } from './lib/api';
import type { AuthUser, BrandSettings, Category, EventItem, HeaderMenu, HomepageSection, PublicSettings, SellerPanelSection, SystemStatus } from './types/tikama';

type ActiveView =
  | { type: 'home' }
  | { type: 'archive' }
  | { type: 'event'; slugOrId: string | number; initialSessionId?: number | null }
  | { type: 'customer' }
  | { type: 'admin' }
  | { type: 'rep'; subRoute?: SellerPanelSection | null }
  | { type: 'scanner' }
  | { type: 'cms'; slug: string };

const SELLER_PATH_MAP: Record<string, SellerPanelSection> = {
  issue: 'issue',
  tickets: 'tickets',
  'online-report': 'online_report',
  'check-in': 'check_in',
};

const SELLER_SECTION_SLUGS: Record<SellerPanelSection, string> = {
  issue: 'issue',
  tickets: 'tickets',
  online_report: 'online-report',
  check_in: 'check-in',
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

const SellerPortalLoginCard: React.FC<{
  brand: BrandSettings;
  onAuthenticated: (u: AuthUser) => void;
  onBackHome: () => void;
}> = ({ brand, onAuthenticated, onBackHome }) => {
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
    <div className="mx-auto max-w-md px-4 py-16 sm:py-24">
      <div className="rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/25 flex items-center justify-center text-[#3B6BFF]">
            <KeyRound className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-[#0E1320] dark:text-[#F4F6FA]">ورود به پنل نماینده فروش</h1>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            {brand.brand_name} — لطفاً با نام کاربری یا شماره موبایل و رمز عبور نماینده وارد شوید.
          </p>
        </div>

        {err && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500 font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">نام کاربری یا شماره موبایل</label>
            <input
              type="text"
              required
              dir="ltr"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="rep_code یا 09..."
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
            {busy ? 'در حال احراز هویت...' : 'ورود به پنل نماینده'}
          </button>
        </form>

        <div className="pt-3 border-t border-slate-100 dark:border-white/5 text-center">
          <button
            type="button"
            onClick={onBackHome}
            className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD] hover:text-[#3B6BFF] transition cursor-pointer"
          >
            بازگشت به صفحه اصلی تیکاما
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
    if (pathname === '/salers' || pathname.startsWith('/salers/')) {
      const sub = parseSellerRoute(pathname);
      setView({ type: 'rep', subRoute: sub === 'invalid' ? null : sub });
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
    if (pathname === '/login') {
      setAuthModalMode('otp');
      setAuthModalOpen(true);
      return;
    }
    if (pathname === '/account' || pathname === '/account/') {
      setPostLoginReturnView({ type: 'customer' });
      setAuthModalMode('otp');
      setAuthModalOpen(true);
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
    setView((prev) => (prev.type === 'event' || prev.type === 'cms' || prev.type === 'archive' || prev.type === 'rep' ? { type: 'home' } : prev));
  };

  useEffect(() => {
    loadInitialData().catch(() => {});
    syncViewFromLocation();
    window.addEventListener('popstate', syncViewFromLocation);
    return () => window.removeEventListener('popstate', syncViewFromLocation);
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

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    if (window.location.pathname.startsWith('/salers')) {
      setView({ type: 'rep', subRoute: null });
      window.history.pushState({}, '', '/salers');
      return;
    }
    setView({ type: 'home' });
    if (window.location.pathname === '/account') {
      window.history.pushState({}, '', '/');
    }
  }

  const openSellerPanel = (subRoute: SellerPanelSection | null = null) => {
    setMobileMenuOpen(false);
    setView({ type: 'rep', subRoute });
    const nextUrl = subRoute ? `/salers/${SELLER_SECTION_SLUGS[subRoute]}` : '/salers';
    if (window.location.pathname !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const headerLogoCandidates = (theme === 'dark' ? [brand.logo_dark, brand.logo_light] : [brand.logo_light, brand.logo_dark])
    .map((src) => brandAssetUrl(typeof src === 'string' ? src.trim() : '', brand.asset_version))
    .filter((url, idx, arr) => Boolean(url) && arr.indexOf(url) === idx);

  const activeHeaderLogoUrl = headerLogoCandidates.find((url) => !failedHeaderLogoUrls[url]) || '';

  return (
    <div className="min-h-screen bg-[#F9FAFC] dark:bg-[#090B10] text-[#0E1320] dark:text-[#F4F6FA] transition-colors duration-200">
      {/* Strictly 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-[#F9FAFC]/90 dark:bg-[#090B10]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08]">
        <div className="mx-auto max-w-[1360px] h-full px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            onClick={() => {
              setSelectedCategory('all');
              setView({ type: 'home' });
              window.history.pushState({}, '', '/');
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0E1320] dark:text-[#F4F6FA] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeHeaderLogoUrl ? (
              <img
                key={activeHeaderLogoUrl}
                src={activeHeaderLogoUrl}
                alt="تیکاما | TIKAMA"
                onError={() =>
                  setFailedHeaderLogoUrls((prev) =>
                    prev[activeHeaderLogoUrl] ? prev : { ...prev, [activeHeaderLogoUrl]: true }
                  )
                }
                className="h-8 sm:h-9 w-auto max-w-[180px] object-contain block select-none"
              />
            ) : (
              <span>
                <span>تیکاما</span>
                <span className="mx-1.5 text-slate-300 dark:text-white/25">|</span>
                <span className="font-latin tracking-wide">TIKAMA</span>
              </span>
            )}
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
          <div className="flex items-center gap-2.5 shrink-0">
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
                    onClick={() => setView({ type: 'admin' })}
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
                {(user.role === 'super_admin' || user.role === 'scanner' || user.role === 'sales_rep') && (
                  <button
                    onClick={() => setView({ type: 'scanner' })}
                    aria-label="اسکنر ورود QR"
                    title="اسکنر ورود QR"
                    className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => setView({ type: 'customer' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span className="max-w-[110px] truncate">{user.full_name}</span>
                </button>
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
                onClick={() => {
                  setAuthModalMode(systemStatus?.needsSuperAdminSetup ? 'setup_admin' : 'otp');
                  setAuthModalOpen(true);
                }}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {systemStatus?.needsSuperAdminSetup ? 'ورود / راه‌اندازی مدیر' : 'ورود با شماره موبایل'}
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
            {user && (
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-wrap gap-2">
                {user.role === 'super_admin' && (
                  <button onClick={() => { setView({ type: 'admin' }); setMobileMenuOpen(false); }} className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#3B6BFF] text-white">
                    پنل مدیریت
                  </button>
                )}
                {user.role === 'sales_rep' && (
                  <button onClick={() => openSellerPanel(null)} className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#3B6BFF] text-white">
                    پنل نماینده
                  </button>
                )}
                {(user.role === 'super_admin' || user.role === 'scanner' || user.role === 'sales_rep') && (
                  <button onClick={() => { setView({ type: 'scanner' }); setMobileMenuOpen(false); }} className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15">
                    اسکنر QR
                  </button>
                )}
                <button onClick={() => { setView({ type: 'customer' }); setMobileMenuOpen(false); }} className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15">
                  بلیت‌های من
                </button>
                <button onClick={handleLogout} className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-500">
                  خروج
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

      {view.type === 'customer' && user && (
        <CustomerAccountView
          user={user}
          brand={brand}
          onOpenEvent={(ev) => openShowBySlug(ev.slug)}
          onUserUpdated={setUser}
        />
      )}

      {view.type === 'admin' && user?.role === 'super_admin' && (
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

      {view.type === 'rep' && !user && (
        <SellerPortalLoginCard
          brand={brand}
          onAuthenticated={(u) => setUser(u)}
          onBackHome={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
          }}
        />
      )}

      {view.type === 'rep' && user && user.role !== 'sales_rep' && user.role !== 'super_admin' && (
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

      {view.type === 'rep' && user && (user.role === 'sales_rep' || user.role === 'super_admin') && (
        <SalesRepPanel
          user={user}
          activeSubRoute={view.subRoute || null}
          seatColors={publicSettings?.seatColors}
          onNavigateSection={(sec) => openSellerPanel(sec)}
        />
      )}

      {view.type === 'scanner' && user && (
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

      {/* Auth & First-Run Super Admin Installation Modal */}
      <AuthAndInstallerModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        systemStatus={systemStatus}
        onClose={() => {
          setAuthModalOpen(false);
          if (window.location.pathname === '/login') {
            window.history.pushState({}, '', '/');
          }
        }}
        onAuthenticated={(u, installedNow) => {
          setUser(u);
          if (installedNow) {
            loadInitialData().catch(() => {});
          }
          if (postLoginReturnView) {
            const ret = postLoginReturnView;
            setPostLoginReturnView(null);
            setView(ret);
            if (ret.type === 'event') {
              window.history.pushState({}, '', `/shows/${encodeURIComponent(String(ret.slugOrId))}`);
            }
            return;
          }
          if (window.location.pathname === '/login') {
            window.history.pushState({}, '', '/');
          }
          if (u.role === 'super_admin') setView({ type: 'admin' });
          else if (u.role === 'sales_rep') openSellerPanel(null);
          else if (u.role === 'scanner') setView({ type: 'scanner' });
        }}
      />
    </div>
  );
}
