import { ArrowLeft, Calendar, Flame, MapPin, Search, Ticket, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, formatNumberFa, normalizeMediaUrl, toPersianDigits } from '../lib/api';
import type {
  BestsellerItem,
  BrandSettings,
  Category,
  EventItem,
  HomepageIntroSettings,
  HomepageSection,
} from '../types/tikama';
import { HeroBannerSlider } from './HeroBannerSlider';

interface PublicStorefrontProps {
  brand: BrandSettings;
  categories: Category[];
  events: EventItem[];
  archivePreview: EventItem[];
  archiveTotalCount: number;
  cities: { city: string; count: number }[];
  organizers: { organizer: string; event_count: number }[];
  sections: HomepageSection[];
  cmsPages: { slug: string; title: string; page_type: string }[];
  selectedCategory: string;
  onSelectCategory: (slug: string) => void;
  onOpenEvent: (event: EventItem) => void;
  onOpenEventSlug?: (slug: string) => void;
  onOpenArchive: () => void;
  onOpenCmsPage: (slug: string) => void;
  onSearchQuery: (q: string) => void;
  searchQuery: string;
  bestsellersRefreshKey?: number;
}

export const PublicStorefront: React.FC<PublicStorefrontProps> = ({
  brand,
  categories,
  events,
  archivePreview,
  archiveTotalCount,
  cities,
  sections,
  cmsPages,
  selectedCategory,
  onSelectCategory,
  onOpenEvent,
  onOpenEventSlug,
  onOpenArchive,
  onOpenCmsPage,
  onSearchQuery,
  searchQuery,
  bestsellersRefreshKey = 0,
}) => {
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [sortFilter, setSortFilter] = useState<'all' | 'bestseller' | 'featured' | 'special'>('all');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [submittingNews, setSubmittingNews] = useState(false);

  const [bestsellers, setBestsellers] = useState<{
    enabled: boolean;
    mode: 'events' | 'sessions';
    title: string;
    showImage: boolean;
    showCount: boolean;
    items: BestsellerItem[];
  } | null>(null);

  const [introSettings, setIntroSettings] = useState<HomepageIntroSettings | null>(null);
  const [introLoaded, setIntroLoaded] = useState(false);
  const [showcaseTabs, setShowcaseTabs] = useState<{ all: boolean; featured: boolean; popular: boolean; special: boolean }>({
    all: true,
    featured: true,
    popular: true,
    special: true,
  });

  // Real DB Live Search state
  const [liveResults, setLiveResults] = useState<EventItem[] | null>(null);
  const [searchingDb, setSearchingDb] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    apiRequest<any>('/api/bestsellers')
      .then((res) => setBestsellers(res))
      .catch(() => {});
    apiRequest<{ intro: HomepageIntroSettings }>('/api/homepage-intro')
      .then((res) => setIntroSettings(res.intro || null))
      .catch(() => {})
      .finally(() => setIntroLoaded(true));
    apiRequest<{ showcaseTabs?: { all: boolean; featured: boolean; popular: boolean; special: boolean } }>('/api/settings/public')
      .then((res) => {
        if (res.showcaseTabs) setShowcaseTabs(res.showcaseTabs);
      })
      .catch(() => {});
  }, [bestsellersRefreshKey]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  // Debounced real DB search (/api/events/search)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setLiveResults(null);
      setSearchingDb(false);
      return;
    }

    let active = true;
    setSearchingDb(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        q: trimmed,
        category: selectedCategory,
        city: selectedCity,
        limit: '24',
      });
      apiRequest<{ items: EventItem[] }>(`/api/events/search?${params.toString()}`)
        .then((res) => {
          if (active) setLiveResults(Array.isArray(res.items) ? res.items : []);
        })
        .catch(() => {
          if (active) setLiveResults(null);
        })
        .finally(() => {
          if (active) setSearchingDb(false);
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, selectedCategory, selectedCity]);

  const enabledShowcaseTabs = useMemo(() => {
    const allTabs: { id: 'all' | 'featured' | 'bestseller' | 'special'; label: string; enabled: boolean }[] = [
      { id: 'all', label: 'همه اجراها', enabled: showcaseTabs.all },
      { id: 'featured', label: 'برگزیده‌ها', enabled: showcaseTabs.featured },
      { id: 'bestseller', label: 'پرمخاطب', enabled: showcaseTabs.popular },
      { id: 'special', label: 'پیشنهاد ویژه', enabled: showcaseTabs.special },
    ];
    return allTabs.filter((t) => t.enabled);
  }, [showcaseTabs]);

  useEffect(() => {
    if (enabledShowcaseTabs.length === 0) {
      if (sortFilter !== 'all') setSortFilter('all');
      return;
    }
    if (!enabledShowcaseTabs.some((t) => t.id === sortFilter)) {
      setSortFilter(enabledShowcaseTabs[0].id);
    }
  }, [enabledShowcaseTabs, sortFilter]);

  const isSectionActive = (key: string) => {
    const found = sections.find((s) => s.section_key === key);
    return found ? Boolean(found.is_active) : true;
  };

  const hasIntroTitle = Boolean(introSettings?.title?.trim());
  const hasIntroDesc = Boolean(introSettings?.description?.trim());
  const hasIntroText = introLoaded ? hasIntroTitle || hasIntroDesc : true;
  const introActive = isSectionActive('hero') && (!introLoaded || (introSettings ? Boolean(introSettings.is_active) : true));
  const showIntroSearch = introActive && (introSettings ? Boolean(introSettings.search_enabled) : true);
  // Completely omit the intro section (zero empty space) if disabled OR both text & search are empty/disabled
  const showIntroSection = introActive && (hasIntroText || showIntroSearch);
  const useAdaptiveIntroTheme = introSettings ? introSettings.use_adaptive_theme !== 0 : true;

  const filteredEvents = useMemo(() => {
    const source = searchQuery.trim() && liveResults !== null ? liveResults : events;
    const matched = source.filter((ev) => {
      if (selectedCategory !== 'all' && ev.category_slug !== selectedCategory) return false;
      if (selectedCity !== 'all' && ev.city !== selectedCity) return false;
      if (sortFilter === 'bestseller' && Number(ev.online_tickets_sold || 0) <= 0 && !ev.is_bestseller) return false;
      if (sortFilter === 'featured' && !ev.is_featured) return false;
      if (sortFilter === 'special' && !ev.is_special_offer) return false;
      if (searchQuery.trim() && liveResults === null) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${ev.title} ${ev.venue_name} ${ev.city} ${ev.category_name || ''} ${ev.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortFilter === 'bestseller') {
      return [...matched].sort((a, b) => Number(b.online_tickets_sold || 0) - Number(a.online_tickets_sold || 0));
    }
    return matched;
  }, [events, liveResults, selectedCategory, selectedCity, sortFilter, searchQuery]);

  async function handleNewsletter(e: React.FormEvent) {
    e.preventDefault();
    setNewsletterStatus(null);
    setSubmittingNews(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      setNewsletterStatus({ type: 'ok', msg: res.message });
      setNewsletterEmail('');
    } catch (err: any) {
      setNewsletterStatus({ type: 'err', msg: err.message });
    } finally {
      setSubmittingNews(false);
    }
  }

  const renderSearchBar = (customStyle?: {
    bg?: string;
    text?: string;
    fontSize?: number;
    radius?: number;
    placeholder?: string;
    buttonBg?: string;
    buttonTextColor?: string;
    buttonText?: string;
  }) => {
    const showDropdown = searchFocused && searchQuery.trim().length > 0;
    const dropdownItems = (liveResults ?? filteredEvents).slice(0, 6);

    return (
      <div ref={searchWrapperRef} className="relative w-full lg:max-w-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearchFocused(false);
            document.getElementById('events-catalog')?.scrollIntoView({ behavior: 'smooth' });
          }}
          className="w-full flex items-center gap-2 p-1.5 bg-white dark:bg-[#121620] border border-slate-200/90 dark:border-white/[0.11] focus-within:border-[#3B6BFF] shadow-sm transition-colors"
          style={{
            backgroundColor: customStyle?.bg || undefined,
            borderRadius: `${customStyle?.radius ?? 14}px`,
          }}
        >
          <Search
            className="w-4 h-4 mr-2.5 shrink-0 text-[#8F99AD] pointer-events-none"
            style={customStyle?.text ? { color: customStyle.text, opacity: 0.55 } : undefined}
          />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              onSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            placeholder={customStyle?.placeholder || 'جست‌وجوی رویداد، کنسرت، تئاتر، شهر یا دسته‌بندی...'}
            aria-label="جست‌وجوی رویدادها"
            style={{
              color: customStyle?.text || undefined,
              fontSize: `${customStyle?.fontSize || 14}px`,
            }}
            className="flex-1 bg-transparent py-2 px-1 text-[#0E1320] dark:text-[#F4F6FA] placeholder:text-[#8F99AD] focus:outline-none min-w-0"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                onSearchQuery('');
                setLiveResults(null);
              }}
              aria-label="پاک کردن جست‌وجو"
              className="p-1.5 rounded-lg text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            style={{
              backgroundColor: customStyle?.buttonBg || 'var(--tikama-primary)',
              color: customStyle?.buttonTextColor || '#ffffff',
              borderRadius: `${Math.max(8, (customStyle?.radius ?? 14) - 4)}px`,
              fontSize: `${customStyle?.fontSize ? Math.max(12, customStyle.fontSize - 1) : 13}px`,
            }}
            className="px-4 py-2 font-semibold shrink-0 cursor-pointer hover:opacity-95 transition whitespace-nowrap"
          >
            {customStyle?.buttonText || 'جست‌وجو'}
          </button>
        </form>

        {/* Live Search Results Dropdown */}
        {showDropdown && (
          <div className="absolute z-30 inset-x-0 mt-2 rounded-2xl overflow-hidden bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.1] shadow-2xl">
            {searchingDb ? (
              <div className="px-4 py-4 text-xs text-[#8F99AD]">در حال جست‌وجو در رویدادها...</div>
            ) : dropdownItems.length === 0 ? (
              <div className="px-4 py-4 text-xs text-[#8F99AD]">
                نتیجه‌ای برای «{searchQuery.trim()}» یافت نشد.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {dropdownItems.map((item) => {
                  const thumb = item.poster_image || item.cover_image;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        onOpenEvent(item);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-3 text-right hover:bg-slate-50 dark:hover:bg-white/[0.04] transition cursor-pointer"
                    >
                      <div className="w-10 h-13 rounded-lg overflow-hidden bg-[#181D2B] shrink-0 flex items-center justify-center">
                        {thumb ? (
                          <img src={normalizeMediaUrl(thumb)} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#8F99AD]">
                            <Ticket className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-bold text-[#0E1320] dark:text-[#F4F6FA] truncate">{item.title}</div>
                        <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD] truncate">
                          {item.category_name} · {item.venue_name}
                          {item.city ? ` · ${item.city}` : ''}
                        </div>
                      </div>
                      <ArrowLeft className="w-3.5 h-3.5 text-[#8F99AD] shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F9FAFC] dark:bg-[#090B10] transition-colors">
      {/* 1. Dynamic Hero Banner Slider (real DB banners only) */}
      <HeroBannerSlider onOpenEventSlug={onOpenEventSlug} refreshKey={bestsellersRefreshKey} />

      {/* 2. Minimal Editorial Intro & Real Live Search Bar (Adaptive Dark/Light, zero gap when empty) */}
      {showIntroSection && (
        <section
          className={`border-b border-slate-200/80 dark:border-white/[0.08] transition-all ${
            useAdaptiveIntroTheme ? 'bg-white dark:bg-[#0D1017]' : ''
          }`}
          style={{
            backgroundColor: !useAdaptiveIntroTheme ? introSettings?.bg_color || undefined : undefined,
            backgroundImage: introSettings?.bg_image_url ? `url(${introSettings.bg_image_url})` : undefined,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            paddingTop: `${hasIntroText ? (introSettings?.padding_y ?? 36) : 20}px`,
            paddingBottom: `${hasIntroText ? (introSettings?.padding_y ?? 36) : 20}px`,
            minHeight: hasIntroText && introSettings && introSettings.min_height > 0 ? `${introSettings.min_height}px` : undefined,
            fontFamily: introSettings?.font_family || 'Vazirmatn, sans-serif',
          }}
        >
          <div
            className={`mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 flex flex-col gap-5 ${
              !hasIntroText
                ? 'items-center'
                : introSettings?.text_align === 'center'
                  ? 'items-center text-center'
                  : introSettings?.text_align === 'left'
                    ? 'items-end text-left'
                    : 'lg:flex-row lg:items-center justify-between text-right'
            }`}
          >
            {hasIntroText && (
              <div className="space-y-2 max-w-2xl">
                {hasIntroTitle && (
                  <h1
                    className="font-extrabold tracking-tight leading-tight text-[#0E1320] dark:text-[#F4F6FA] text-balance"
                    style={{
                      color: !useAdaptiveIntroTheme ? introSettings?.title_color || undefined : undefined,
                      fontSize: `clamp(22px, 3vw, ${introSettings?.title_size || 34}px)`,
                    }}
                  >
                    {introSettings?.title}
                  </h1>
                )}
                {hasIntroDesc && (
                  <p
                    className="leading-relaxed text-[#5A6478] dark:text-[#A3ADBF]"
                    style={{
                      color: !useAdaptiveIntroTheme ? introSettings?.text_color || undefined : undefined,
                      fontSize: `${introSettings?.text_size || 15}px`,
                    }}
                  >
                    {introSettings?.description}
                  </p>
                )}
              </div>
            )}

            {showIntroSearch &&
              renderSearchBar(
                introSettings
                  ? {
                      bg: !useAdaptiveIntroTheme ? introSettings.search_bg_color || undefined : undefined,
                      text: !useAdaptiveIntroTheme ? introSettings.search_text_color || undefined : undefined,
                      fontSize: introSettings.search_font_size || 14,
                      radius: introSettings.search_radius ?? 14,
                      placeholder: introSettings.search_placeholder || undefined,
                      buttonBg: introSettings.search_button_bg || undefined,
                      buttonTextColor: introSettings.search_button_text_color || undefined,
                      buttonText: introSettings.search_button_text || undefined,
                    }
                  : undefined
              )}
          </div>
        </section>
      )}

      {/* 3. Active Event Posters Showcase (2-Column Mobile, Adaptive Desktop, Pure Clickable Poster Cards) */}
      <section id="events-catalog" className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 sm:py-14 space-y-7">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-[#0E1320] dark:text-[#F4F6FA]">
              برنامه اجراها و رویدادها
            </h2>
            <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD]">
              برای انتخاب سانس و صندلی، پوستر هر رویداد را انتخاب کنید
            </p>
          </div>

          {enabledShowcaseTabs.length > 0 && (
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-[#121620] border border-slate-200/80 dark:border-white/[0.08] overflow-x-auto no-scrollbar">
              {enabledShowcaseTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSortFilter(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    sortFilter === tab.id
                      ? 'bg-white dark:bg-[#1C2233] text-[#0E1320] dark:text-[#F4F6FA] shadow-xs'
                      : 'text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Category & City Minimal Filter Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 pb-4 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'text-white shadow-xs'
                  : 'text-[#5A6478] dark:text-[#8F99AD] hover:bg-slate-100 dark:hover:bg-white/[0.05]'
              }`}
              style={selectedCategory === 'all' ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
            >
              همه دسته‌بندی‌ها
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.slug)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat.slug
                    ? 'text-white shadow-xs'
                    : 'text-[#5A6478] dark:text-[#8F99AD] hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                }`}
                style={selectedCategory === cat.slug ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!showIntroSearch && (
              <div className="w-full sm:w-64">{renderSearchBar()}</div>
            )}
            <div className="inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#8F99AD] shrink-0" />
              <select
                aria-label="فیلتر بر اساس شهر"
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.09] text-[#0E1320] dark:text-[#F4F6FA] focus:outline-none focus:border-[#3B6BFF]"
              >
                <option value="all">همه شهرها ({formatNumberFa(events.length)})</option>
                {cities.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city} ({formatNumberFa(c.count)})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Poster Grid — STRICTLY 2 Columns on Mobile, Adaptive 3–4 Columns on Desktop */}
        {events.length === 0 ? (
          <div className="py-20 px-6 text-center rounded-2xl border border-dashed border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620]/50 space-y-3">
            <Ticket className="w-10 h-10 text-[#8F99AD] mx-auto" />
            <p className="text-base font-bold text-[#0E1320] dark:text-[#F4F6FA]">
              در حال حاضر رویداد فعالی منتشر نشده است
            </p>
            <p className="text-sm text-[#5A6478] dark:text-[#8F99AD] max-w-md mx-auto">
              به‌محض انتشار اولین رویداد از پنل مدیریت تیکاما، پوستر و اطلاعات آن در این بخش نمایش داده خواهد شد.
            </p>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#121620]/60 space-y-3">
            <p className="text-base font-semibold text-[#0E1320] dark:text-[#F4F6FA]">
              رویدادی با این جست‌وجو یا فیلتر یافت نشد
            </p>
            <p className="text-sm text-[#5A6478] dark:text-[#8F99AD]">
              عبارت جست‌وجو یا فیلتر شهر و دسته‌بندی را تغییر دهید.
            </p>
            <button
              type="button"
              onClick={() => {
                onSelectCategory('all');
                setSelectedCity('all');
                setSortFilter('all');
                onSearchQuery('');
                setLiveResults(null);
              }}
              className="mt-2 px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--tikama-primary)' }}
            >
              نمایش همه رویدادها
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5 lg:gap-6">
            {filteredEvents.map((ev) => {
              const posterSrc = ev.poster_image || ev.cover_image;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onOpenEvent(ev)}
                  className="group relative aspect-[3/4] w-full rounded-2xl overflow-hidden bg-[#121620] text-right transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-2 focus-visible:outline-[#3B6BFF] cursor-pointer"
                >
                  {/* Aspect-Preserving Poster with Subtle Ambient Frame */}
                  {posterSrc ? (
                    <>
                      <img
                        src={normalizeMediaUrl(posterSrc)}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
                      />
                      <img
                        src={normalizeMediaUrl(posterSrc)}
                        alt={ev.title}
                        referrerPolicy="no-referrer"
                        className="relative z-[1] w-full h-full object-contain transition-transform duration-500 ease-out group-hover:scale-[1.025]"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#181E2E] to-[#090B10] text-[#8F99AD]">
                      <Ticket className="w-10 h-10" />
                    </div>
                  )}

                  {/* Measured Contrast Scrim Gradient at Bottom */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#05070B]/95 via-[#05070B]/45 to-transparent" />

                  {/* Event Title & Venue Overlay Directly on Gradient */}
                  <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 lg:p-5 space-y-1">
                    {ev.category_name && (
                      <div className="text-[10px] sm:text-[11px] font-medium text-[#93B4FF] truncate">
                        {ev.category_name}
                        {ev.city ? ` · ${ev.city}` : ''}
                      </div>
                    )}
                    <h3 className="text-xs sm:text-sm lg:text-[15px] font-bold text-white leading-snug line-clamp-2 group-hover:text-[#D5E2FF] transition-colors">
                      {ev.title}
                    </h3>
                    <p className="text-[10px] sm:text-xs text-slate-300/85 truncate">
                      {ev.venue_name}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Online Bestsellers («بیشترین استقبال» — Modern Vertical Ranked List, Max 10 Events, Real Paid Online Tickets Only) */}
      {bestsellers?.enabled && bestsellers.items.length > 0 && (
        <section className="border-t border-slate-200/80 dark:border-white/[0.08] bg-slate-100/60 dark:bg-[#0D1017]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-12 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0E1320] dark:text-[#F4F6FA] flex items-center gap-2">
                  <Flame className="w-5 h-5 text-[#E6A23C]" />
                  <span>{bestsellers.title || 'بیشترین استقبال'}</span>
                </h2>
                <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
                  بر اساس تعداد بلیت‌های واقعی خریداری‌شده با پرداخت موفق آنلاین (حداکثر ۱۰ رویداد برتر)
                </p>
              </div>
              <span className="text-[11px] font-semibold text-[#5A6478] dark:text-[#8F99AD] tabular-nums">
                {formatNumberFa(Math.min(10, bestsellers.items.length))} رویداد برتر
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#121620] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden shadow-xs">
              {bestsellers.items.slice(0, 10).map((item, idx) => (
                <button
                  key={`${item.event_id}-${item.session_id || 'ev'}`}
                  type="button"
                  onClick={() => {
                    if (onOpenEventSlug) onOpenEventSlug(item.event_slug);
                    else {
                      const found = events.find((e) => e.id === item.event_id || e.slug === item.event_slug);
                      if (found) onOpenEvent(found);
                    }
                  }}
                  className="group w-full px-4 sm:px-5 py-3.5 flex items-center gap-3.5 sm:gap-4 text-right hover:bg-slate-50 dark:hover:bg-white/[0.03] transition cursor-pointer"
                >
                  {/* Rank Number */}
                  <div
                    className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center shrink-0 tabular-nums ${
                      idx === 0
                        ? 'bg-[#E6A23C]/20 text-[#B45309] dark:text-[#FBBF24] border border-[#E6A23C]/40'
                        : idx === 1
                          ? 'bg-slate-200 dark:bg-white/15 text-slate-700 dark:text-slate-200'
                          : idx === 2
                            ? 'bg-amber-700/15 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {formatNumberFa(idx + 1)}
                  </div>

                  {/* Poster Thumbnail */}
                  {bestsellers.showImage && (
                    <div className="w-11 h-14 sm:w-12 sm:h-16 rounded-xl overflow-hidden bg-slate-200 dark:bg-[#090B10] shrink-0 flex items-center justify-center">
                      {item.cover_image ? (
                        <img
                          src={normalizeMediaUrl(item.cover_image)}
                          alt={item.event_title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Ticket className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Event Details */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm sm:text-[15px] font-bold text-[#0E1320] dark:text-[#F4F6FA] group-hover:text-[#3B6BFF] dark:group-hover:text-[#93B4FF] transition truncate">
                      {bestsellers.mode === 'sessions' && item.session_title
                        ? `${item.event_title} — ${item.session_title}`
                        : item.event_title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs text-[#5A6478] dark:text-[#8F99AD]">
                      <span className="truncate">{item.venue_name}</span>
                      {item.city && <span>· {item.city}</span>}
                      {item.next_session_label && (
                        <span className="hidden sm:inline tabular-nums text-slate-400">· {toPersianDigits(item.next_session_label)}</span>
                      )}
                    </div>
                  </div>

                  {/* Paid Online Ticket Count + Action Arrow */}
                  <div className="flex items-center gap-3 shrink-0">
                    {bestsellers.showCount && (
                      <div className="text-left">
                        <div className="text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatNumberFa(item.online_tickets_sold)} بلیت
                        </div>
                        <div className="text-[10px] text-[#5A6478] dark:text-[#8F99AD]">فروش آنلاین</div>
                      </div>
                    )}
                    <ArrowLeft className="w-4 h-4 text-slate-400 group-hover:text-[#3B6BFF] group-hover:-translate-x-0.5 transition" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5. Archive Section («آرشیو» / «رویدادهای برگزارشده» — Strictly Last 3 Completed Events + View All) */}
      <section className="border-t border-slate-200/80 dark:border-white/[0.08] bg-[#F4F6FA] dark:bg-[#0C0F16]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-12 sm:py-14 space-y-7">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight text-[#0E1320] dark:text-[#F4F6FA]">
                  آرشیو
                </h2>
                <span className="text-xs sm:text-sm font-medium text-[#5A6478] dark:text-[#8F99AD]">
                  رویدادهای برگزارشده
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD]">
                مروری بر جدیدترین اجراها و رویدادهای به‌پایان‌رسیده
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenArchive}
              className="inline-flex items-center gap-2 self-start sm:self-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.1] text-[#0E1320] dark:text-[#F4F6FA] hover:border-[#3B6BFF] hover:text-[#3B6BFF] dark:hover:text-[#93B4FF] transition cursor-pointer whitespace-nowrap"
            >
              <span>مشاهده همه</span>
              {archiveTotalCount > 0 && (
                <span className="text-[11px] opacity-70 tabular-nums">({formatNumberFa(archiveTotalCount)})</span>
              )}
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {archivePreview.length === 0 ? (
            <div className="py-10 px-6 rounded-2xl border border-slate-200/80 dark:border-white/[0.07] bg-white/70 dark:bg-[#121620]/50 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-right">
              <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD]">
                رویدادهایی که تمام سانس‌های آن‌ها به پایان برسد، به‌صورت خودکار در این آرشیو ثبت می‌شوند.
              </p>
              <button
                type="button"
                onClick={onOpenArchive}
                className="text-xs font-semibold text-[#3B6BFF] hover:underline cursor-pointer shrink-0"
              >
                ورود به صفحه آرشیو
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-5 lg:gap-6">
              {archivePreview.slice(0, 3).map((ev) => {
                const posterSrc = ev.poster_image || ev.cover_image;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onOpenEvent(ev)}
                    className="group relative aspect-[3/4] w-full rounded-2xl overflow-hidden bg-[#121620] text-right transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl cursor-pointer"
                  >
                    {posterSrc ? (
                      <>
                        <img
                          src={normalizeMediaUrl(posterSrc)}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
                        />
                        <img
                          src={normalizeMediaUrl(posterSrc)}
                          alt={ev.title}
                          referrerPolicy="no-referrer"
                          className="relative z-[1] w-full h-full object-contain grayscale-[25%] group-hover:grayscale-0 transition-all duration-500 group-hover:scale-[1.02]"
                        />
                      </>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#161B28] to-[#090B10] text-[#8F99AD]">
                        <Ticket className="w-9 h-9" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#05070B]/95 via-[#05070B]/45 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 lg:p-5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-medium text-slate-300/80">
                        <span className="text-[#E6A23C]">برگزارشده</span>
                        {(ev.last_session_jalali || ev.jalali_date_label) && (
                          <span className="inline-flex items-center gap-1 tabular-nums truncate">
                            <Calendar className="w-3 h-3 shrink-0" />
                            {toPersianDigits(ev.last_session_jalali || ev.jalali_date_label)}
                          </span>
                        )}
                      </div>
                      <h3 className="text-xs sm:text-sm lg:text-base font-bold text-white leading-snug line-clamp-2 group-hover:text-[#93B4FF] transition-colors">
                        {ev.title}
                      </h3>
                      <p className="text-[10px] sm:text-xs text-slate-300/80 truncate">{ev.venue_name}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 6. Minimal Newsletter */}
      {isSectionActive('organizers_newsletter') && (
        <section className="border-t border-slate-200/80 dark:border-white/[0.08] bg-[#F9FAFC] dark:bg-[#090B10]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-12">
            <div className="max-w-2xl mx-auto p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200/90 dark:border-white/[0.08] space-y-4">
              <div className="space-y-1.5 text-center">
                <h3 className="text-lg font-extrabold text-[#0E1320] dark:text-[#F4F6FA]">
                  خبرنامه اجراها و پیش‌فروش بلیت
                </h3>
                <p className="text-xs leading-6 text-[#5A6478] dark:text-[#8F99AD]">
                  پیش از آغاز بلیت‌فروشی کنسرت‌ها، نمایش‌های ویژه و جشنواره‌های فصلی مطلع شوید.
                </p>
              </div>
              <form onSubmit={handleNewsletter} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="name@example.com"
                  dir="ltr"
                  className="flex-1 px-4 py-3 rounded-xl bg-[#F9FAFC] dark:bg-[#090B10] border border-slate-200 dark:border-white/[0.1] text-sm text-[#0E1320] dark:text-[#F4F6FA] focus:outline-none focus:border-[#3B6BFF]"
                />
                <button
                  type="submit"
                  disabled={submittingNews}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="px-6 py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {submittingNews ? 'در حال ثبت...' : 'عضویت در خبرنامه'}
                </button>
              </form>
              {newsletterStatus && (
                <p className={`text-xs text-center ${newsletterStatus.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {newsletterStatus.msg}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 7. Clean Editorial Footer */}
      <footer className="border-t border-slate-200/80 dark:border-white/[0.08] bg-[#F9FAFC] dark:bg-[#090B10]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="text-base font-extrabold text-[#0E1320] dark:text-[#F4F6FA]">
              {brand.brand_name}
            </div>
            <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
              {brand.slogan} · {toPersianDigits(brand.contact_phone)} · {brand.contact_email}
            </p>
            <p className="text-xs text-[#8F99AD] dark:text-[#667085]">
              {brand.contact_address}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">
            <button
              type="button"
              onClick={onOpenArchive}
              className="hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              آرشیو رویدادها
            </button>
            {cmsPages.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => onOpenCmsPage(p.slug)}
                className="hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
              >
                {p.title}
              </button>
            ))}
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-[#0E1320] dark:hover:text-white transition whitespace-nowrap">
              نقشه سایت (XML)
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
