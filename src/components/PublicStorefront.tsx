import { ArrowUpLeft, Flame, MapPin, Search, Ticket } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type { BestsellerItem, BrandSettings, Category, EventItem, HomepageSection } from '../types/tikama';

interface PublicStorefrontProps {
  brand: BrandSettings;
  categories: Category[];
  events: EventItem[];
  cities: { city: string; count: number }[];
  organizers: { organizer: string; event_count: number }[];
  sections: HomepageSection[];
  cmsPages: { slug: string; title: string; page_type: string }[];
  selectedCategory: string;
  onSelectCategory: (slug: string) => void;
  onOpenEvent: (event: EventItem) => void;
  onOpenEventSlug?: (slug: string) => void;
  onOpenCmsPage: (slug: string) => void;
  onSearchQuery: (q: string) => void;
  searchQuery: string;
  bestsellersRefreshKey?: number;
}

export const PublicStorefront: React.FC<PublicStorefrontProps> = ({
  brand,
  categories,
  events,
  cities,
  organizers,
  sections,
  cmsPages,
  selectedCategory,
  onSelectCategory,
  onOpenEvent,
  onOpenEventSlug,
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

  useEffect(() => {
    apiRequest<any>('/api/bestsellers')
      .then((res) => setBestsellers(res))
      .catch(() => {});
  }, [bestsellersRefreshKey]);

  const isSectionActive = (key: string) => {
    const found = sections.find((s) => s.section_key === key);
    return found ? Boolean(found.is_active) : true;
  };

  const heroEvent = useMemo(() => {
    return events.find((e) => e.is_featured === 1) || events[0] || null;
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (selectedCategory !== 'all' && ev.category_slug !== selectedCategory) return false;
      if (selectedCity !== 'all' && ev.city !== selectedCity) return false;
      if (sortFilter === 'bestseller' && !ev.is_bestseller) return false;
      if (sortFilter === 'featured' && !ev.is_featured) return false;
      if (sortFilter === 'special' && !ev.is_special_offer) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${ev.title} ${ev.venue_name} ${ev.city} ${ev.organizer} ${ev.artists}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, selectedCategory, selectedCity, sortFilter, searchQuery]);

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

  return (
    <div className="min-h-screen">
      {/* 1. Editorial Hero Showcase */}
      {isSectionActive('hero') && heroEvent && (
        <section className="relative overflow-hidden border-b border-slate-200 dark:border-white/10">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Text Focal Column */}
              <div className="lg:col-span-5 flex flex-col justify-between gap-8">
                <div className="space-y-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>{heroEvent.category_name || 'رویداد برگزیده'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{heroEvent.city}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{heroEvent.jalali_date_label}</span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold leading-[1.22] tracking-tight text-slate-900 dark:text-white text-balance">
                    {brand.slogan || 'تیکاما؛ بلیت تجربه‌های تازه'}
                  </h1>

                  <p className="text-[15px] leading-7 text-slate-600 dark:text-slate-300 max-w-xl">
                    کشف و خرید آنلاین بلیت تئاتر، کنسرت، سینما، نمایشگاه و جشنواره‌های برگزیده با انتخاب تعاملی صندلی و صدور آنی بلیت دیجیتال.
                  </p>
                </div>

                {/* Integrated Quick Event Search */}
                <div className="space-y-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => onSearchQuery(e.target.value)}
                      placeholder="جست‌وجوی رویداد، هنرمند، سالن یا شهر..."
                      className="w-full pr-11 pl-4 py-3.5 rounded-xl bg-slate-100 dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[var(--tikama-primary)] transition"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => onOpenEvent(heroEvent)}
                      style={{ backgroundColor: 'var(--tikama-button)' }}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Ticket className="w-4 h-4" />
                      <span>خرید بلیت اجرای ویژه</span>
                    </button>
                    <a
                      href="#events-catalog"
                      className="inline-flex items-center gap-1.5 px-5 py-3 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 transition whitespace-nowrap shrink-0"
                    >
                      <span>مشاهده همه رویدادها</span>
                      <ArrowUpLeft className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Cinematic Featured Event Visual */}
              <div
                onClick={() => onOpenEvent(heroEvent)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onOpenEvent(heroEvent)}
                className="lg:col-span-7 group relative rounded-2xl overflow-hidden bg-slate-900 min-h-[320px] lg:min-h-[420px] cursor-pointer border border-slate-200/60 dark:border-white/10"
              >
                <img
                  src={heroEvent.cover_image}
                  alt={heroEvent.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090B14] via-[#090B14]/45 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-2 max-w-xl">
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <span>{heroEvent.venue_name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{heroEvent.jalali_date_label}</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                      {heroEvent.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-300 line-clamp-2">{heroEvent.summary}</p>
                  </div>
                  <div className="shrink-0 text-left sm:text-left">
                    <div className="text-xs text-slate-400">شروع قیمت از</div>
                    <div className="text-lg font-bold text-white tabular-nums">
                      {formatToman(heroEvent.base_price_toman)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Event Discovery Catalog (Categories, Cities, Tabs, 3-Column Editorial Grid) */}
      <section id="events-catalog" className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-14 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              تقویم رویدادهای در حال فروش
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              انتخاب صندلی آنلاین، صدور آنی بلیت با QR اختصاصی و تضمین اصالت برگزارکننده
            </p>
          </div>

          {/* Interactive Collection Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#121524] border border-slate-200 dark:border-white/10 overflow-x-auto">
            {[
              { id: 'all', label: 'همه رویدادها' },
              { id: 'bestseller', label: 'پرفروش‌ترین‌ها' },
              { id: 'featured', label: 'ویژه تیکاما' },
              { id: 'special', label: 'پیشنهاد ویژه' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSortFilter(tab.id as any)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                  sortFilter === tab.id
                    ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category & City Filter Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              onClick={() => onSelectCategory('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
              style={selectedCategory === 'all' ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
            >
              همه دسته‌بندی‌ها
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => onSelectCategory(cat.slug)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat.slug
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
                style={selectedCategory === cat.slug ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              aria-label="فیلتر بر اساس شهر"
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 focus:outline-none"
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

        {/* 3-Column Event Grid */}
        {filteredEvents.length === 0 ? (
          <div className="py-16 text-center rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#121524]/60 space-y-3">
            <p className="text-base font-semibold text-slate-900 dark:text-white">
              رویدادی با این فیلتر یافت نشد
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              فیلتر شهر یا دسته‌بندی را تغییر دهید تا تمام اجراهای فعال نمایش داده شوند.
            </p>
            <button
              onClick={() => {
                onSelectCategory('all');
                setSelectedCity('all');
                setSortFilter('all');
                onSearchQuery('');
              }}
              className="mt-2 px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ backgroundColor: 'var(--tikama-primary)' }}
            >
              نمایش همه رویدادها
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
            {filteredEvents.map((ev) => (
              <article
                key={ev.id}
                onClick={() => onOpenEvent(ev)}
                className="group flex flex-col rounded-2xl overflow-hidden bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="relative aspect-[4/3] bg-slate-900 overflow-hidden">
                  <img
                    src={ev.cover_image}
                    alt={ev.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                  <div className="absolute bottom-3 right-4 left-4 flex items-center justify-between text-xs text-slate-200">
                    <span>{ev.city} · {ev.venue_name}</span>
                    <span className="tabular-nums">{statusLabelFa(ev.sale_status)}</span>
                  </div>
                </div>

                <div className="flex-1 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{ev.category_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{ev.jalali_date_label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ev.has_seat_map ? 'انتخاب صندلی' : 'ظرفیت آزاد'}</span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug line-clamp-2 group-hover:text-[var(--tikama-primary)] transition-colors">
                      {ev.title}
                    </h3>

                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-6">
                      {ev.summary}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">شروع قیمت</div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatToman(ev.base_price_toman)}
                      </div>
                    </div>
                    <span
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
                      style={{ backgroundColor: 'var(--tikama-button)' }}
                    >
                      <span>انتخاب سانس</span>
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 3. Selected Organizers & Newsletter */}
      {isSectionActive('organizers_newsletter') && (
        <section className="border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D101D]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  برگزارکنندگان و مؤسسات فرهنگی منتخب
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  تمامی اجراهای منتشرشده در تیکاما دارای مجوز رسمی و ظرفیت یکپارچه سالن هستند.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {organizers.map((org) => (
                  <button
                    key={org.organizer}
                    onClick={() => {
                      onSearchQuery(org.organizer);
                      document.getElementById('events-catalog')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="flex items-center justify-between p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 hover:border-[var(--tikama-primary)] transition text-right cursor-pointer"
                  >
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{org.organizer}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0 mr-3">
                      {formatNumberFa(org.event_count)} رویداد فعال
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  خبرنامه اجراها و پیش‌فروش بلیت
                </h3>
                <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">
                  پیش از آغاز بلیت‌فروشی کنسرت‌ها، نمایش‌های ویژه و جشنواره‌های فصلی مطلع شوید.
                </p>
              </div>
              <form onSubmit={handleNewsletter} className="space-y-3">
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="name@example.com"
                  dir="ltr"
                  className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--tikama-primary)]"
                />
                <button
                  type="submit"
                  disabled={submittingNews}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
                >
                  {submittingNews ? 'در حال ثبت...' : 'عضویت در خبرنامه'}
                </button>
              </form>
              {newsletterStatus && (
                <p className={`text-xs ${newsletterStatus.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {newsletterStatus.msg}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3.5. Top 10 Online Verified Bestsellers Section (Strictly Online Gateway Paid Tickets Only) */}
      {bestsellers?.enabled && (
        <section className="border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#090B14]">
          <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-14 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Flame className="w-5 h-5 text-amber-500" />
                  <span>{bestsellers.title || 'بیشترین استقبال (پرفروش‌ترین‌های اینترنتی)'}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  رتبه‌بندی واقعی صرفاً بر اساس بلیت‌های فروخته‌شده از طریق درگاه پرداخت اینترنتی (بدون احتساب بلیت‌های مهمان، حضوری و لغوشده)
                </p>
              </div>
            </div>

            {bestsellers.items.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-white/15 text-center text-xs text-slate-500 dark:text-slate-400">
                هنوز سفارش پرداخت‌شده اینترنتی ثبت نشده است؛ به محض تکمیل اولین خرید آنلاین از درگاه، رتبه‌بندی ۱۰ رویداد پرفروش به‌صورت خودکار نمایش داده می‌شود.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {bestsellers.items.map((item, idx) => (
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
                    className="group text-right rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#121524] hover:border-[var(--tikama-primary)] transition cursor-pointer flex flex-col"
                  >
                    {bestsellers.showImage && (
                      <div className="relative aspect-[16/10] bg-slate-900 overflow-hidden">
                        <img
                          src={item.cover_image}
                          alt={item.event_title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <span className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/75 text-amber-400 font-data font-black text-xs flex items-center justify-center">
                          {formatNumberFa(idx + 1)}
                        </span>
                      </div>
                    )}
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        {!bestsellers.showImage && (
                          <span className="inline-block mb-1 font-data text-xs font-black text-amber-500">
                            رتبه #{formatNumberFa(idx + 1)}
                          </span>
                        )}
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 leading-5">
                          {bestsellers.mode === 'sessions' && item.session_title
                            ? `${item.event_title} — ${item.session_title}`
                            : item.event_title}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-1 font-data">
                          {item.jalali_date
                            ? `${item.jalali_date} · ${item.start_time}`
                            : item.next_session_label || item.jalali_date_label}
                        </p>
                      </div>
                      {bestsellers.showCount && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">فروش اینترنتی:</span>
                          <strong className="font-data text-emerald-600 dark:text-emerald-400">
                            {formatNumberFa(item.online_tickets_sold)} بلیت
                          </strong>
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. Editorial Footer */}
      <footer className="border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#090B14]">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="text-base font-bold text-slate-900 dark:text-white">
              {brand.brand_name}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {brand.slogan} · {brand.contact_phone} · {brand.contact_email}
            </p>
            <p className="text-xs text-slate-400 dark:text-slate-500">
              {brand.contact_address}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
            {cmsPages.map((p) => (
              <button
                key={p.slug}
                onClick={() => onOpenCmsPage(p.slug)}
                className="hover:text-slate-900 dark:hover:text-white transition cursor-pointer whitespace-nowrap"
              >
                {p.title}
              </button>
            ))}
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-slate-900 dark:hover:text-white transition whitespace-nowrap">
              نقشه سایت (XML)
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
