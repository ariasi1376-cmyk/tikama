import React, { useEffect, useState } from 'react';
import { ArrowUpLeft, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { apiRequest, normalizeMediaUrl, toPersianDigits } from '../lib/api';
import type { HeroBanner } from '../types/tikama';

interface HeroBannerSliderProps {
  onOpenEventSlug?: (slug: string) => void;
  refreshKey?: number;
}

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

  const goPrev = () => setCurrentIndex((prev) => (prev - 1 + banners.length) % banners.length);
  const goNext = () => setCurrentIndex((prev) => (prev + 1) % banners.length);

  const handleBannerAction = (url: string) => {
    const clean = (url || '').trim();
    if (!clean) return;
    if (clean.startsWith('/shows/') && onOpenEventSlug) {
      const slug = decodeURIComponent(clean.replace('/shows/', '').split('?')[0]);
      if (slug) {
        onOpenEventSlug(slug);
        return;
      }
    }
    if (clean.startsWith('#')) {
      document.querySelector(clean)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('/')) {
      window.location.href = clean;
    }
  };

  const desktopImg = normalizeMediaUrl(activeBanner.desktop_image || activeBanner.mobile_image);
  const mobileImg = normalizeMediaUrl(activeBanner.mobile_image || activeBanner.desktop_image);
  const desktopKey = `${activeBanner.id}:desktop:${desktopImg}`;
  const mobileKey = `${activeBanner.id}:mobile:${mobileImg}`;
  const showDesktopImg = Boolean(desktopImg && !brokenImages[desktopKey]);
  const showMobileImg = Boolean(mobileImg && !brokenImages[mobileKey]);

  return (
    <section
      aria-label="اسلایدر ویژه صفحه اصلی"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative w-full overflow-hidden bg-slate-100 dark:bg-[#111524] border-b border-slate-200/80 dark:border-white/[0.08]"
    >
      <div className="relative w-full h-[260px] sm:h-[360px] lg:h-[440px]">
        {/* Adaptive Non-Black Fallback Backdrop (visible if image URL is missing or fails to load) */}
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
            <Sparkles className="w-24 h-24 text-violet-600 dark:text-violet-300" />
          </div>
        </div>

        {/* Desktop Image (natural aspect ratio preserved with subtle ambient fill) */}
        {showDesktopImg && (
          <div className="hidden md:flex items-center justify-center w-full h-full relative z-[1] overflow-hidden">
            <img
              src={desktopImg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
            />
            <img
              src={desktopImg}
              alt={activeBanner.title || 'بنر ویژه تیکاما'}
              referrerPolicy="no-referrer"
              onError={() => setBrokenImages((prev) => ({ ...prev, [desktopKey]: true }))}
              className="relative z-[1] w-full h-full object-contain transition-opacity duration-500"
            />
          </div>
        )}
        {/* Mobile Image (natural aspect ratio preserved with subtle ambient fill) */}
        {showMobileImg && (
          <div className="flex md:hidden items-center justify-center w-full h-full relative z-[1] overflow-hidden">
            <img
              src={mobileImg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
            />
            <img
              src={mobileImg}
              alt={activeBanner.title || 'بنر ویژه تیکاما'}
              referrerPolicy="no-referrer"
              onError={() => setBrokenImages((prev) => ({ ...prev, [mobileKey]: true }))}
              className="relative z-[1] w-full h-full object-contain transition-opacity duration-500"
            />
          </div>
        )}

        {/* Editorial Gradient Scrim (strong contrast over images, airy contrast over fallback) */}
        <div
          className={`absolute inset-0 z-[2] pointer-events-none ${
            showDesktopImg || showMobileImg
              ? 'bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent'
              : 'bg-gradient-to-t from-slate-900/10 via-transparent to-transparent dark:from-slate-950/60'
          }`}
        />

        {/* Text & CTA Overlay */}
        {(activeBanner.title || activeBanner.subtitle || activeBanner.link_url) && (
          <div className="absolute inset-0 z-[3] flex items-end">
            <div className="mx-auto w-full max-w-[1360px] px-4 sm:px-6 lg:px-10 pb-10 sm:pb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                {activeBanner.title && (
                  <h2
                    className={`text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-tight ${
                      showDesktopImg || showMobileImg
                        ? 'text-white drop-shadow'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {activeBanner.title}
                  </h2>
                )}
                {activeBanner.subtitle && (
                  <p
                    className={`text-sm sm:text-base leading-relaxed line-clamp-2 ${
                      showDesktopImg || showMobileImg
                        ? 'text-slate-200'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {activeBanner.subtitle}
                  </p>
                )}
              </div>

              {activeBanner.link_url && (
                <button
                  type="button"
                  onClick={() => handleBannerAction(activeBanner.link_url)}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-bold text-white shadow-lg hover:opacity-95 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{activeBanner.cta_label || 'مشاهده'}</span>
                  <ArrowUpLeft className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Prev / Next Navigation */}
        {banners.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="اسلاید قبلی"
              className="absolute z-[4] right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-sm flex items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="اسلاید بعدی"
              className="absolute z-[4] left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-sm flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            {/* Indicators */}
            <div className="absolute z-[4] bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-2">
              {banners.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  aria-label={`اسلاید ${toPersianDigits(idx + 1)}`}
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === currentIndex ? 'w-7 bg-amber-400' : 'w-2 bg-white/55 hover:bg-white/85'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
