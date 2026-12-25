import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { apiRequest, normalizeMediaUrl, toPersianDigits } from '../lib/api';
import type { HeroBanner } from '../types/tikama';

interface HeroBannerSliderProps {
  onOpenEventSlug?: (slug: string) => void;
  refreshKey?: number;
}

const clampFocal = (val: unknown, fallback = 50): number => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
};

export const HeroBannerSlider: React.FC<HeroBannerSliderProps> = ({
  onOpenEventSlug,
  refreshKey = 0,
}) => {
  const [banners, setBanners] = useState<HeroBanner[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    apiRequest<{ banners: HeroBanner[] }>('/api/banners/active')
      .then((res) => {
        setBanners(Array.isArray(res.banners) ? res.banners : []);
        setCurrentIndex(0);
        setBrokenImages({});
      })
      .catch(() => setBanners([]));
  }, [refreshKey]);

  const activeBanner = banners[currentIndex] || null;

  useEffect(() => {
    if (paused || banners.length <= 1 || !activeBanner) return;
    const duration = Math.max(2500, Number(activeBanner.display_duration_ms || 5000));
    const timer = window.setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % banners.length);
    }, duration);
    return () => window.clearTimeout(timer);
  }, [currentIndex, paused, banners.length, activeBanner]);

  if (banners.length === 0 || !activeBanner) {
    return null;
  }

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setCurrentIndex((prev) => (prev - 1 + banners.length) % banners.length);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setCurrentIndex((prev) => (prev + 1) % banners.length);
  };

  const targetUrl = (
    activeBanner.link_url ||
    (activeBanner.event_slug ? `/shows/${activeBanner.event_slug}` : '')
  ).trim();

  const handleBannerAction = () => {
    if (!targetUrl) return;
    if (targetUrl.startsWith('/shows/') && onOpenEventSlug) {
      const slug = decodeURIComponent(targetUrl.replace('/shows/', '').split('?')[0]);
      if (slug) {
        onOpenEventSlug(slug);
        return;
      }
    }
    if (targetUrl.startsWith('#')) {
      document.querySelector(targetUrl)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://') || targetUrl.startsWith('/')) {
      window.location.href = targetUrl;
    }
  };

  const desktopImg = normalizeMediaUrl(activeBanner.desktop_image || activeBanner.mobile_image);
  const mobileImg = normalizeMediaUrl(activeBanner.mobile_image || activeBanner.desktop_image);
  const desktopKey = `${activeBanner.id}:desktop:${desktopImg}`;
  const mobileKey = `${activeBanner.id}:mobile:${mobileImg}`;
  const showDesktopImg = Boolean(desktopImg && !brokenImages[desktopKey]);
  const showMobileImg = Boolean(mobileImg && !brokenImages[mobileKey]);

  const desktopFx = clampFocal(activeBanner.focal_x, 50);
  const desktopFy = clampFocal(activeBanner.focal_y, 50);
  const mobileFx = clampFocal(activeBanner.mobile_focal_x, desktopFx);
  const mobileFy = clampFocal(activeBanner.mobile_focal_y, desktopFy);
  const hasImage = showDesktopImg || showMobileImg;
  const hasCaption = Boolean(activeBanner.title || activeBanner.subtitle);

  return (
    <section
      aria-label="اسلایدر ویژه صفحه اصلی"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative w-full overflow-hidden bg-slate-100 dark:bg-[#0D111A] border-b border-slate-200/80 dark:border-white/[0.08]"
    >
      {/* Subtle Ambient Fill behind centered 16:9 frame on ultrawide viewports */}
      {showDesktopImg && (
        <img
          src={desktopImg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="hidden md:block absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-25 dark:opacity-30 pointer-events-none select-none"
        />
      )}

      {/* Centered Responsive 16:9 Banner Container */}
      <div className="relative z-[1] mx-auto w-full max-w-[1280px] sm:px-6 lg:px-8 sm:py-4">
        <div className="relative w-full aspect-[16/9] sm:rounded-2xl overflow-hidden bg-slate-200 dark:bg-[#141928] sm:shadow-xl sm:border sm:border-slate-200/70 sm:dark:border-white/10">
          {/* Entire clickable banner surface */}
          <div
            role={targetUrl ? 'link' : undefined}
            tabIndex={targetUrl ? 0 : undefined}
            aria-label={
              targetUrl
                ? `مشاهده رویداد ${activeBanner.title || activeBanner.event_title || ''}`.trim()
                : activeBanner.title || 'بنر ویژه تیکاما'
            }
            onClick={targetUrl ? handleBannerAction : undefined}
            onKeyDown={
              targetUrl
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleBannerAction();
                    }
                  }
                : undefined
            }
            className={`absolute inset-0 z-[1] ${
              targetUrl
                ? 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400'
                : ''
            }`}
          >
            {/* Fallback backdrop if image is missing or fails to load */}
            <div
              className={`absolute inset-0 bg-gradient-to-br from-violet-100 via-slate-50 to-indigo-100 dark:from-[#161a2e] dark:via-[#231942] dark:to-[#101423] ${
                showDesktopImg && showMobileImg
                  ? 'hidden'
                  : showDesktopImg
                    ? 'block md:hidden'
                    : showMobileImg
                      ? 'hidden md:block'
                      : 'block'
              }`}
            >
              <div className="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-violet-400/20 dark:bg-violet-500/20 blur-3xl" />
              <div className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-indigo-400/20 dark:bg-indigo-500/20 blur-3xl" />
              <div className="absolute top-6 left-1/2 -translate-x-1/2 opacity-20 dark:opacity-15 pointer-events-none">
                <Sparkles className="w-20 h-20 text-violet-600 dark:text-violet-300" />
              </div>
            </div>

            {/* Desktop 16:9 Image with focal point */}
            {showDesktopImg && (
              <img
                src={desktopImg}
                alt={activeBanner.title || activeBanner.event_title || 'بنر ویژه تیکاما'}
                referrerPolicy="no-referrer"
                onError={() => setBrokenImages((prev) => ({ ...prev, [desktopKey]: true }))}
                style={{ objectPosition: `${desktopFx}% ${desktopFy}%` }}
                className="hidden md:block w-full h-full object-cover transition-opacity duration-500 select-none"
              />
            )}

            {/* Mobile 16:9 Image with focal point */}
            {showMobileImg && (
              <img
                src={mobileImg}
                alt={activeBanner.title || activeBanner.event_title || 'بنر ویژه تیکاما'}
                referrerPolicy="no-referrer"
                onError={() => setBrokenImages((prev) => ({ ...prev, [mobileKey]: true }))}
                style={{ objectPosition: `${mobileFx}% ${mobileFy}%` }}
                className="block md:hidden w-full h-full object-cover transition-opacity duration-500 select-none"
              />
            )}

            {/* Desktop / Tablet Bottom Gradient Overlay & Safe-Positioned Caption */}
            {hasCaption && (
              <>
                <div
                  className={`hidden sm:block absolute inset-x-0 bottom-0 h-2/5 pointer-events-none ${
                    hasImage
                      ? 'bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent'
                      : 'bg-gradient-to-t from-slate-900/15 via-transparent to-transparent dark:from-slate-950/60'
                  }`}
                />
                <div className="hidden sm:flex absolute inset-x-0 bottom-0 z-[2] items-end pointer-events-none">
                  {/* Generous horizontal padding keeps title & subtitle completely clear of side arrows */}
                  <div className="w-full px-16 md:px-20 pb-9 md:pb-11 text-right">
                    <div className="max-w-2xl space-y-1.5">
                      {activeBanner.title && (
                        <h2
                          className={`text-xl md:text-2xl lg:text-3xl font-extrabold leading-snug line-clamp-2 ${
                            hasImage
                              ? 'text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {activeBanner.title}
                        </h2>
                      )}
                      {activeBanner.subtitle && (
                        <p
                          className={`text-xs md:text-sm leading-relaxed line-clamp-1 md:line-clamp-2 ${
                            hasImage
                              ? 'text-slate-100 drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {activeBanner.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Slider Arrows (strictly separate sibling buttons so they never trigger navigation) */}
          {banners.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                aria-label="اسلاید قبلی"
                className="absolute z-[4] right-2.5 sm:right-4 top-1/2 -translate-y-1/2 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-black/50 hover:bg-black/75 text-white backdrop-blur-sm border border-white/15 flex items-center justify-center transition cursor-pointer shadow-lg"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="اسلاید بعدی"
                className="absolute z-[4] left-2.5 sm:left-4 top-1/2 -translate-y-1/2 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-black/50 hover:bg-black/75 text-white backdrop-blur-sm border border-white/15 flex items-center justify-center transition cursor-pointer shadow-lg"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              {/* Indicators */}
              <div
                className="absolute z-[4] bottom-2.5 sm:bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 sm:gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                {banners.map((b, idx) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-label={`اسلاید ${toPersianDigits(idx + 1)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentIndex(idx);
                    }}
                    className={`h-2 rounded-full transition-all cursor-pointer shadow ${
                      idx === currentIndex ? 'w-7 bg-amber-400' : 'w-2 bg-white/60 hover:bg-white/90'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Mobile Caption Strip Below 16:9 Image — zero overlap with arrows, 100% readable */}
        {hasCaption && (
          <div
            role={targetUrl ? 'link' : undefined}
            tabIndex={targetUrl ? 0 : undefined}
            onClick={targetUrl ? handleBannerAction : undefined}
            onKeyDown={
              targetUrl
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleBannerAction();
                    }
                  }
                : undefined
            }
            className={`sm:hidden px-4 py-3 bg-white dark:bg-[#121620] text-right ${
              targetUrl ? 'cursor-pointer active:bg-slate-50 dark:active:bg-white/5' : ''
            }`}
          >
            {activeBanner.title && (
              <h2 className="text-sm font-extrabold text-[#0E1320] dark:text-white leading-snug line-clamp-2">
                {activeBanner.title}
              </h2>
            )}
            {activeBanner.subtitle && (
              <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-1 line-clamp-2 leading-relaxed">
                {activeBanner.subtitle}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
