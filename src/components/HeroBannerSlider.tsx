import React, { useEffect, useState } from 'react';
import { ArrowUpLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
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

  useEffect(() => {
    apiRequest<{ banners: HeroBanner[] }>('/api/banners/active')
      .then((res) => {
        setBanners(Array.isArray(res.banners) ? res.banners : []);
        setCurrentIndex(0);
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

  const desktopImg = activeBanner.desktop_image || activeBanner.mobile_image;
  const mobileImg = activeBanner.mobile_image || activeBanner.desktop_image;

  return (
    <section
      aria-label="اسلایدر ویژه صفحه اصلی"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative w-full overflow-hidden bg-[#090B10] border-b border-slate-200/80 dark:border-white/[0.08]"
    >
      <div className="relative w-full h-[260px] sm:h-[360px] lg:h-[440px]">
        {/* Desktop Image */}
        {desktopImg && (
          <img
            src={desktopImg}
            alt={activeBanner.title || 'بنر ویژه تیکاما'}
            referrerPolicy="no-referrer"
            className="hidden md:block w-full h-full object-cover transition-opacity duration-500"
          />
        )}
        {/* Mobile Image */}
        {mobileImg && (
          <img
            src={mobileImg}
            alt={activeBanner.title || 'بنر ویژه تیکاما'}
            referrerPolicy="no-referrer"
            className="block md:hidden w-full h-full object-cover transition-opacity duration-500"
          />
        )}

        {/* Editorial Gradient Scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/45 to-transparent" />

        {/* Text & CTA Overlay */}
        {(activeBanner.title || activeBanner.subtitle || activeBanner.link_url) && (
          <div className="absolute inset-0 flex items-end">
            <div className="mx-auto w-full max-w-[1360px] px-4 sm:px-6 lg:px-10 pb-10 sm:pb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                {activeBanner.title && (
                  <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white leading-tight drop-shadow">
                    {activeBanner.title}
                  </h2>
                )}
                {activeBanner.subtitle && (
                  <p className="text-sm sm:text-base text-slate-200 leading-relaxed line-clamp-2">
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
                  <span>{activeBanner.cta_label || 'مشاهده جزئیات'}</span>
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
              className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-sm flex items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="اسلاید بعدی"
              className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-sm flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            {/* Indicators */}
            <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-2">
              {banners.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  aria-label={`اسلاید ${idx + 1}`}
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === currentIndex ? 'w-7 bg-amber-400' : 'w-2 bg-white/45 hover:bg-white/75'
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
