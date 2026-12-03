import { LogOut, Menu, Moon, QrCode, Shield, Sun, Ticket, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AuthAndInstallerModal } from './components/AuthAndInstallerModal';
import { CustomerAccountView } from './components/CustomerAccountView';
import { EntryScannerView } from './components/EntryScannerView';
import { EventBookingView } from './components/EventBookingView';
import { PublicStorefront } from './components/PublicStorefront';
import { SalesRepPanel } from './components/SalesRepPanel';
import { SuperAdminPanel } from './components/admin/SuperAdminPanel';
import { apiRequest, applyBrandIdentityToDocument, brandAssetUrl, setAuthToken } from './lib/api';
import type { AuthUser, BrandSettings, Category, EventItem, HeaderMenu, HomepageSection, PublicSettings, SystemStatus } from './types/tikama';

type ActiveView =
  | { type: 'home' }
  | { type: 'event'; slugOrId: string | number }
  | { type: 'customer' }
  | { type: 'admin' }
  | { type: 'rep' }
  | { type: 'scanner' }
  | { type: 'cms'; slug: string };

const DEFAULT_BRAND: BrandSettings = {
  id: 1,
  brand_name: 'TIKAMA | تیکاما',
  slogan: 'تیکاما؛ بلیت تجربه‌های تازه',
  domain: '',
  contact_phone: '021-88901234',
  contact_email: 'hello@tikama.ir',
  contact_address: 'تهران، بلوار نلسون ماندلا، خانه فرهنگ تیکاما',
  primary_color: '#7C3AED',
  secondary_color: '#38BDF8',
  accent_color: '#A855F7',
  bg_dark: '#090B14',
  surface_dark: '#121524',
  text_dark: '#F8FAFC',
  button_color: '#7C3AED',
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
  const [cities, setCities] = useState<{ city: string; count: number }[]>([]);
  const [organizers, setOrganizers] = useState<{ organizer: string; event_count: number }[]>([]);
  const [cmsPages, setCmsPages] = useState<{ slug: string; title: string; page_type: string }[]>([]);
  const [cmsArticle, setCmsArticle] = useState<any>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [view, setView] = useState<ActiveView>({ type: 'home' });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'otp' | 'register' | 'setup_admin'>('login');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [publicSettings, setPublicSettings] = useState<PublicSettings | null>(null);
  const [bestsellersRefreshKey, setBestsellersRefreshKey] = useState(0);
  const [postLoginReturnView, setPostLoginReturnView] = useState<ActiveView | null>(null);

  // Sync HTML .dark class with theme state
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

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
    setCities(catalogRes.cities || []);
    setOrganizers(catalogRes.organizers || []);
    setCmsPages(catalogRes.cmsPages || []);
  }

  useEffect(() => {
    loadInitialData().catch(() => {});
    // Respect /login route if navigated directly
    if (window.location.pathname === '/login') {
      setAuthModalMode('login');
      setAuthModalOpen(true);
    }
  }, []);

  async function openCmsPage(slug: string) {
    try {
      const res = await apiRequest<{ page: any }>(`/api/cms/${slug}`);
      setCmsArticle(res.page);
      setView({ type: 'cms', slug });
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
    setView({ type: 'home' });
  }

  const headerLogo = theme === 'dark'
    ? brand.logo_dark || brand.logo_header || brand.logo_main
    : brand.logo_light || brand.logo_header || brand.logo_main;

  return (
    <div className="min-h-screen bg-white dark:bg-[#090B14] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Strictly 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-white/90 dark:bg-[#090B14]/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
        <div className="mx-auto max-w-[1360px] h-full px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            onClick={() => {
              setSelectedCategory('all');
              setView({ type: 'home' });
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {headerLogo ? (
              <img src={brandAssetUrl(headerLogo, brand.asset_version)} alt={brand.brand_name} className="h-7 object-contain" />
            ) : (
              <span>
                <span className="font-latin tracking-wide">TIKAMA</span>
                <span className="mx-1.5 text-slate-300 dark:text-white/25">|</span>
                <span>تیکاما</span>
              </span>
            )}
          </button>

          {/* Zone 2: Clean Single-Line Nav Links (Editable from Admin) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {menus.slice(0, 5).map((m) => (
              <button
                key={m.id}
                onClick={() => handleMenuClick(m)}
                className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {m.label}
              </button>
            ))}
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
                    onClick={() => setView({ type: 'rep' })}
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
                  setAuthModalMode(systemStatus?.needsSuperAdminSetup ? 'setup_admin' : 'login');
                  setAuthModalOpen(true);
                }}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {systemStatus?.needsSuperAdminSetup ? 'ورود / راه‌اندازی مدیر' : 'ورود / ثبت‌نام'}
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
          <div className="md:hidden bg-white dark:bg-[#121524] border-b border-slate-200 dark:border-white/10 px-4 py-4 space-y-3">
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
            </div>
            {user && (
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex flex-wrap gap-2">
                {user.role === 'super_admin' && (
                  <button onClick={() => { setView({ type: 'admin' }); setMobileMenuOpen(false); }} className="px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white">
                    پنل مدیریت
                  </button>
                )}
                {user.role === 'sales_rep' && (
                  <button onClick={() => { setView({ type: 'rep' }); setMobileMenuOpen(false); }} className="px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white">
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
          cities={cities}
          organizers={organizers}
          sections={sections}
          cmsPages={cmsPages}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          onOpenEvent={(ev) => {
            setView({ type: 'event', slugOrId: ev.slug });
            window.history.pushState({}, '', `/?event=${encodeURIComponent(ev.slug)}`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenEventSlug={(slug) => {
            setView({ type: 'event', slugOrId: slug });
            window.history.pushState({}, '', `/?event=${encodeURIComponent(slug)}`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenCmsPage={openCmsPage}
          onSearchQuery={setSearchQuery}
          searchQuery={searchQuery}
          bestsellersRefreshKey={bestsellersRefreshKey}
        />
      )}

      {view.type === 'event' && (
        <EventBookingView
          eventSlugOrId={view.slugOrId}
          brand={brand}
          user={user}
          seatColors={publicSettings?.seatColors}
          onBack={() => {
            setView({ type: 'home' });
            window.history.pushState({}, '', '/');
            setBestsellersRefreshKey((k) => k + 1);
          }}
          onRequireAuth={(fromReview) => {
            if (fromReview) {
              setPostLoginReturnView(view);
              window.history.pushState({}, '', `/login?redirect=${encodeURIComponent(`/?event=${view.slugOrId}`)}`);
            }
            setAuthModalMode('login');
            setAuthModalOpen(true);
          }}
        />
      )}

      {view.type === 'customer' && user && (
        <CustomerAccountView
          user={user}
          onOpenEvent={(ev) => setView({ type: 'event', slugOrId: ev.slug })}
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

      {view.type === 'rep' && (user?.role === 'sales_rep' || user?.role === 'super_admin') && (
        <SalesRepPanel
          seatColors={publicSettings?.seatColors}
          maxRepLockMinutes={publicSettings?.maxRepLockMinutes}
          onOpenEvent={(ev) => setView({ type: 'event', slugOrId: ev.slug })}
        />
      )}

      {view.type === 'scanner' && user && (
        <EntryScannerView />
      )}

      {view.type === 'cms' && cmsArticle && (
        <div className="mx-auto max-w-3xl px-4 sm:px-6 py-14 space-y-6">
          <button
            onClick={() => setView({ type: 'home' })}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            ← بازگشت به صفحه اصلی
          </button>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">{cmsArticle.title}</h1>
          <div className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-sm leading-8 text-slate-700 dark:text-slate-300 whitespace-pre-line">
            {cmsArticle.content}
          </div>
        </div>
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
              window.history.pushState({}, '', `/?event=${encodeURIComponent(String(ret.slugOrId))}`);
            }
            return;
          }
          if (window.location.pathname === '/login') {
            window.history.pushState({}, '', '/');
          }
          if (u.role === 'super_admin') setView({ type: 'admin' });
          else if (u.role === 'sales_rep') setView({ type: 'rep' });
          else if (u.role === 'scanner') setView({ type: 'scanner' });
        }}
      />
    </div>
  );
}
