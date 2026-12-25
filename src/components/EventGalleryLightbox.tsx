import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { formatNumberFa, normalizeMediaUrl } from '../lib/api';

export interface EventGalleryImage {
  id?: number;
  image_url: string;
  caption?: string;
  alt_text?: string;
  sort_order?: number;
}

interface EventGalleryLightboxProps {
  images: EventGalleryImage[];
  eventTitle: string;
}

export const EventGalleryLightbox: React.FC<EventGalleryLightboxProps> = ({ images, eventTitle }) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const safeImages = (images || []).filter((img) => Boolean(img && String(img.image_url || '').trim()));

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveIndex(null);
      else if (e.key === 'ArrowLeft') setActiveIndex((i) => (i === null ? null : (i + 1) % safeImages.length));
      else if (e.key === 'ArrowRight') setActiveIndex((i) => (i === null ? null : (i - 1 + safeImages.length) % safeImages.length));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, safeImages.length]);

  // STRICT REQUIREMENT: render absolutely nothing when event has no gallery images
  if (safeImages.length === 0) return null;

  const activeImg = activeIndex !== null ? safeImages[activeIndex] : null;

  const goNext = () => setActiveIndex((i) => (i === null ? null : (i + 1) % safeImages.length));
  const goPrev = () => setActiveIndex((i) => (i === null ? null : (i - 1 + safeImages.length) % safeImages.length));

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) > 45) {
      if (delta > 0) goPrev();
      else goNext();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Images className="w-4 h-4 text-[#3B6BFF]" />
          <span>گالری تصاویر رویداد</span>
        </h2>
        <span className="text-[11px] text-slate-400 tabular-nums">{formatNumberFa(safeImages.length)} تصویر</span>
      </div>

      <div
        className={`grid gap-3 ${
          safeImages.length === 1
            ? 'grid-cols-1'
            : safeImages.length === 2
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-2 sm:grid-cols-3'
        }`}
      >
        {safeImages.map((img, idx) => (
          <button
            key={img.id ?? `${img.image_url}_${idx}`}
            type="button"
            onClick={() => setActiveIndex(idx)}
            className={`group relative overflow-hidden rounded-2xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 cursor-pointer transition hover:border-[#3B6BFF] ${
              safeImages.length >= 3 && idx === 0 ? 'col-span-2 sm:col-span-2 aspect-[16/9]' : 'aspect-[4/3]'
            }`}
          >
            <img
              src={normalizeMediaUrl(img.image_url)}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-30 pointer-events-none"
            />
            <img
              src={normalizeMediaUrl(img.image_url)}
              alt={img.alt_text || img.caption || `${eventTitle} — تصویر ${formatNumberFa(idx + 1)}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="relative z-[1] w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
            />
            {img.caption && (
              <div className="absolute inset-x-0 bottom-0 z-[2] p-2.5 bg-gradient-to-t from-black/80 to-transparent text-[11px] text-white text-right truncate">
                {img.caption}
              </div>
            )}
          </button>
        ))}
      </div>

      {activeImg && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col justify-between p-3 sm:p-6"
          onClick={() => setActiveIndex(null)}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div className="flex items-center justify-between text-white" onClick={(e) => e.stopPropagation()}>
            <div className="text-xs font-semibold text-slate-300 tabular-nums">
              تصویر {formatNumberFa(activeIndex + 1)} از {formatNumberFa(safeImages.length)}
            </div>
            <button
              type="button"
              onClick={() => setActiveIndex(null)}
              aria-label="بستن گالری"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {safeImages.length > 1 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="تصویر قبلی"
                className="absolute right-1 sm:right-4 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/15 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            <img
              src={normalizeMediaUrl(activeImg.image_url)}
              alt={activeImg.alt_text || activeImg.caption || eventTitle}
              referrerPolicy="no-referrer"
              className="max-h-[75vh] max-w-full w-auto h-auto object-contain rounded-xl shadow-2xl"
            />

            {safeImages.length > 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label="تصویر بعدی"
                className="absolute left-1 sm:left-4 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/15 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="text-center space-y-2" onClick={(e) => e.stopPropagation()}>
            {activeImg.caption && (
              <p className="text-xs sm:text-sm text-slate-200 max-w-2xl mx-auto">{activeImg.caption}</p>
            )}
            {safeImages.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 overflow-x-auto py-1">
                {safeImages.map((thumb, idx) => (
                  <button
                    key={thumb.id ?? idx}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`w-12 h-10 rounded-lg overflow-hidden border transition shrink-0 cursor-pointer ${
                      idx === activeIndex ? 'border-[#3B6BFF] opacity-100' : 'border-white/15 opacity-55 hover:opacity-90'
                    }`}
                  >
                    <img
                      src={normalizeMediaUrl(thumb.image_url)}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
