import { Archive, ArrowRight, Calendar, ChevronLeft, ChevronRight, MapPin, Search, SlidersHorizontal, Ticket, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatNumberFa, normalizeMediaUrl, toPersianDigits } from '../lib/api';
import type { EventItem } from '../types/tikama';

interface ArchiveCategoryStat {
  id: number;
  name: string;
  slug: string;
  count: number;
}

interface ArchiveCityStat {
  city: string;
  count: number;
}

interface ArchiveResponse {
  items: EventItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categories: ArchiveCategoryStat[];
  cities: ArchiveCityStat[];
}

interface ArchivePageViewProps {
  onOpenEvent: (ev: EventItem) => void;
  onBackHome: () => void;
}

export const ArchivePageView: React.FC<ArchivePageViewProps> = ({ onOpenEvent, onBackHome }) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [city, setCity] = useState('all');
  const [sort, setSort] = useState<'newest_ended' | 'oldest_ended' | 'title_asc'>('newest_ended');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<ArchiveResponse>({
    items: [],
    total: 0,
    page: 1,
    limit: 12,
    totalPages: 1,
    categories: [],
    cities: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      q: debouncedQuery,
      category,
      city,
      sort,
      page: String(page),
      limit: '12',
    });
    apiRequest<ArchiveResponse>(`/api/events/archive?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'خطا در بارگذاری آرشیو رویدادها');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery, category, city, sort, page]);

  const clearFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setCategory('all');
    setCity('all');
    setSort('newest_ended');
    setPage(1);
  };

  return (
    <main className="min-h-screen bg-[#F9FAFC] dark:bg-[#090B10] transition-colors">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-8 sm:py-12 space-y-8">
        {/* Editorial Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="space-y-2">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>بازگشت به صفحه اصلی</span>
            </button>
            <div className="flex items-baseline gap-3">
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#0E1320] dark:text-[#F4F6FA]">
                آرشیو
              </h1>
              <span className="text-sm sm:text-base font-medium text-[#5A6478] dark:text-[#8F99AD]">
                رویدادهای برگزارشده
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD] max-w-xl leading-relaxed">
              مجموعه کامل رویدادها، نمایش‌ها و کنسرت‌هایی که اجرای آن‌ها به پایان رسیده است؛ همراه با اطلاعات، گالری و تاریخچه ثبت‌شده در تیکاما.
            </p>
          </div>

          <div className="text-xs text-[#5A6478] dark:text-[#8F99AD] tabular-nums shrink-0">
            {formatNumberFa(data.total)} رویداد ثبت‌شده در آرشیو
          </div>
        </div>

        {/* Minimal Search & Filters Toolbar */}
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#8F99AD] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جست‌وجو در آرشیو (عنوان رویداد، سالن اجرا، شهر)..."
                aria-label="جست‌وجو در آرشیو رویدادها"
                className="w-full pr-11 pl-10 py-3 rounded-xl bg-white dark:bg-[#121620] border border-slate-200/90 dark:border-white/[0.09] text-sm text-[#0E1320] dark:text-[#F4F6FA] placeholder:text-[#8F99AD] focus:outline-none focus:border-[#3B6BFF] transition"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="پاک کردن جست‌وجو"
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#8F99AD] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
              <div className="relative flex items-center">
                <MapPin className="w-3.5 h-3.5 text-[#8F99AD] absolute right-3 pointer-events-none" />
                <select
                  aria-label="فیلتر شهر در آرشیو"
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    setPage(1);
                  }}
                  className="w-full sm:w-auto pr-9 pl-3 py-3 rounded-xl text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200/90 dark:border-white/[0.09] text-[#0E1320] dark:text-[#F4F6FA] focus:outline-none focus:border-[#3B6BFF]"
                >
                  <option value="all">همه شهرها</option>
                  {data.cities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city} ({formatNumberFa(c.count)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex items-center">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#8F99AD] absolute right-3 pointer-events-none" />
                <select
                  aria-label="مرتب‌سازی آرشیو"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as any);
                    setPage(1);
                  }}
                  className="w-full sm:w-auto pr-9 pl-3 py-3 rounded-xl text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200/90 dark:border-white/[0.09] text-[#0E1320] dark:text-[#F4F6FA] focus:outline-none focus:border-[#3B6BFF]"
                >
                  <option value="newest_ended">جدیدترین رویدادهای برگزارشده</option>
                  <option value="oldest_ended">قدیمی‌ترین رویدادهای برگزارشده</option>
                  <option value="title_asc">مرتب‌سازی الفبایی</option>
                </select>
              </div>
            </div>
          </div>

          {/* Category Filter Rail */}
          {data.categories.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => {
                  setCategory('all');
                  setPage(1);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  category === 'all'
                    ? 'bg-[#3B6BFF] text-white'
                    : 'bg-white dark:bg-[#121620] border border-slate-200/80 dark:border-white/[0.08] text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white'
                }`}
              >
                همه دسته‌بندی‌ها
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCategory(cat.slug);
                    setPage(1);
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    category === cat.slug
                      ? 'bg-[#3B6BFF] text-white'
                      : 'bg-white dark:bg-[#121620] border border-slate-200/80 dark:border-white/[0.08] text-[#5A6478] dark:text-[#8F99AD] hover:text-[#0E1320] dark:hover:text-white'
                  }`}
                >
                  {cat.name}
                  <span className="opacity-70 mr-1.5 tabular-nums">({formatNumberFa(cat.count)})</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Error */}
        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
            {error}
          </div>
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5 lg:gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-[3/4] rounded-2xl bg-slate-200 dark:bg-[#121620] animate-pulse" />
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <div className="py-20 px-6 text-center rounded-2xl border border-dashed border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620]/60 space-y-3">
            <Archive className="w-10 h-10 text-[#8F99AD] mx-auto" />
            <p className="text-base font-bold text-[#0E1320] dark:text-[#F4F6FA]">
              {debouncedQuery || category !== 'all' || city !== 'all'
                ? 'رویداد آرشیوشده‌ای با این جست‌وجو یافت نشد'
                : 'هنوز رویداد برگزارشده‌ای در آرشیو ثبت نشده است'}
            </p>
            <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD] max-w-md mx-auto">
              پس از پایان زمان آخرین سانس هر رویداد، به‌صورت خودکار به بخش آرشیو منتقل و تاریخچه آن در اینجا نگهداری می‌شود.
            </p>
            {(debouncedQuery || category !== 'all' || city !== 'all') && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#3B6BFF] text-white cursor-pointer hover:bg-[#2754E6] transition"
              >
                پاک کردن فیلترها
              </button>
            )}
          </div>
        ) : (
          <>
            {/* 2-Column Mobile / Adaptive Desktop Editorial Poster Grid */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5 lg:gap-6">
              {data.items.map((ev) => {
                const posterSrc = ev.poster_image || ev.cover_image;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onOpenEvent(ev)}
                    className="group relative aspect-[3/4] w-full rounded-2xl overflow-hidden bg-[#121620] text-right transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-2 focus-visible:outline-[#3B6BFF] cursor-pointer"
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
                          className="relative z-[1] w-full h-full object-contain grayscale-[20%] group-hover:grayscale-0 transition-all duration-500 ease-out group-hover:scale-[1.02]"
                        />
                      </>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#161B28] to-[#090B10] text-[#8F99AD]">
                        <Ticket className="w-9 h-9" />
                      </div>
                    )}

                    {/* Contrast Scrim */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#06080D]/95 via-[#06080D]/45 to-transparent" />

                    {/* Top Subtle Typographic Date / Category */}
                    <div className="absolute top-3 right-3 left-3 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-medium text-slate-200/90 drop-shadow">
                      <span className="truncate">{ev.category_name}</span>
                      <span className="shrink-0 text-[#E6A23C]">برگزارشده</span>
                    </div>

                    {/* Bottom Overlay Info on Gradient */}
                    <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 space-y-1">
                      <h2 className="text-xs sm:text-sm md:text-[15px] font-bold text-white leading-snug line-clamp-2 group-hover:text-[#93B4FF] transition-colors">
                        {ev.title}
                      </h2>
                      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-xs text-slate-300/85">
                        <span className="truncate">{ev.venue_name}</span>
                        {(ev.last_session_jalali || ev.jalali_date_label) && (
                          <span className="shrink-0 hidden sm:inline-flex items-center gap-1 text-[10px] text-slate-400 tabular-nums">
                            <Calendar className="w-3 h-3" />
                            {toPersianDigits(ev.last_session_jalali || ev.jalali_date_label)}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Pagination */}
            {data.totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-4">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.08] text-[#0E1320] dark:text-[#F4F6FA] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>قبلی</span>
                </button>
                <span className="px-3 text-xs font-medium text-[#5A6478] dark:text-[#8F99AD] tabular-nums">
                  صفحه {formatNumberFa(data.page)} از {formatNumberFa(data.totalPages)}
                </span>
                <button
                  type="button"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.08] text-[#0E1320] dark:text-[#F4F6FA] disabled:opacity-40 cursor-pointer"
                >
                  <span>بعدی</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
};
