import { MapPin, Sparkles, Ticket } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getOrCreateVisitorKey } from '../hooks/usePWAInstall';
import { apiRequest, formatToman, normalizeMediaUrl } from '../lib/api';

export interface RecommendedEventItem {
  id: number;
  title: string;
  slug: string;
  cover_image?: string;
  poster_image?: string;
  venue_name: string;
  city: string;
  category_name: string;
  category_slug: string;
  min_price_toman?: number;
  upcoming_sessions_count?: number;
  reason_label?: string;
}

interface RecommendedEventsSectionProps {
  context: 'home' | 'similar';
  excludeEventId?: number;
  limit?: number;
  onOpenEventSlug: (slug: string) => void;
  refreshKey?: number;
  isLoggedIn?: boolean;
}

export const RecommendedEventsSection: React.FC<RecommendedEventsSectionProps> = ({
  context,
  excludeEventId,
  limit = 4,
  onOpenEventSlug,
  refreshKey = 0,
  isLoggedIn = false,
}) => {
  const [items, setItems] = useState<RecommendedEventItem[]>([]);
  const [personalized, setPersonalized] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const trackedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (context === 'home' && !isLoggedIn) {
      setItems([]);
      setPersonalized(false);
      setLoaded(true);
      return;
    }
    let active = true;
    const visitorKey = getOrCreateVisitorKey();
    const params = new URLSearchParams({
      context,
      limit: String(limit),
      ...(excludeEventId ? { eventId: String(excludeEventId) } : {}),
      ...(visitorKey ? { visitor_key: visitorKey } : {}),
    });

    apiRequest<{ enabled: boolean; personalized: boolean; items: RecommendedEventItem[] }>(
      `/api/recommendations?${params.toString()}`
    )
      .then((res) => {
        if (!active) return;
        if (res.enabled && Array.isArray(res.items)) {
          setItems(res.items);
          setPersonalized(Boolean(res.personalized));
          // Fire lightweight impression tracking once per event
          res.items.forEach((it) => {
            if (!trackedRef.current.has(it.id)) {
              trackedRef.current.add(it.id);
              apiRequest('/api/recommendations/track', {
                method: 'POST',
                body: JSON.stringify({ event_id: it.id, context, action: 'impression' }),
                headers: visitorKey ? { 'X-Tikama-Visitor': visitorKey } : undefined,
              }).catch(() => {});
            }
          });
        } else {
          setItems([]);
        }
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [context, excludeEventId, limit, refreshKey, isLoggedIn]);

  if (context === 'home' && !isLoggedIn) return null;
  if (!loaded || items.length === 0) return null;

  const handleOpen = (item: RecommendedEventItem) => {
    const visitorKey = getOrCreateVisitorKey();
    apiRequest('/api/recommendations/track', {
      method: 'POST',
      body: JSON.stringify({ event_id: item.id, context, action: 'click' }),
      headers: visitorKey ? { 'X-Tikama-Visitor': visitorKey } : undefined,
    }).catch(() => {});
    onOpenEventSlug(item.slug);
  };

  return (
    <section
      className={
        context === 'home'
          ? 'mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 space-y-5'
          : 'pt-8 border-t border-slate-200 dark:border-white/10 space-y-5'
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-2xl font-extrabold text-[#0E1320] dark:text-[#F4F6FA] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#3B6BFF]" />
            <span>{context === 'home' ? 'پیشنهاد تیکاما برای شما' : 'رویدادهای مشابه پیشنهادی'}</span>
          </h2>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            {context === 'home'
              ? personalized
                ? 'بر اساس ژانر، کارگردان و بازیگران رویدادهایی که خریداری کرده‌اید'
                : 'رویدادهای فعال و قابل خرید با سانس‌های پیش‌رو'
              : 'سایر رویدادهای فعال متناسب با این برنامه'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5">
        {items.map((item) => {
          const img = item.poster_image || item.cover_image;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleOpen(item)}
              className="group rounded-2xl overflow-hidden bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.08] hover:border-[#3B6BFF] transition text-right cursor-pointer flex flex-col"
            >
              <div className="relative aspect-[3/4] w-full bg-[#121620] overflow-hidden flex items-center justify-center">
                {img ? (
                  <>
                    <img
                      src={normalizeMediaUrl(img)}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
                    />
                    <img
                      src={normalizeMediaUrl(img)}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="relative z-[1] w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </>
                ) : (
                  <Ticket className="w-10 h-10 text-slate-400" />
                )}
              </div>
              <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 w-full">
                <div className="space-y-1">
                  <div className="text-[10px] sm:text-[11px] font-semibold text-[#3B6BFF] dark:text-[#93B4FF] truncate">
                    {item.reason_label || item.category_name}
                  </div>
                  <h3 className="text-xs sm:text-sm font-bold text-[#0E1320] dark:text-white line-clamp-2 leading-snug">
                    {item.title}
                  </h3>
                  <div className="flex items-center gap-1 text-[11px] text-[#5A6478] dark:text-[#8F99AD] truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {item.venue_name}
                      {item.city ? ` · ${item.city}` : ''}
                    </span>
                  </div>
                </div>
                {item.min_price_toman && item.min_price_toman > 0 ? (
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums pt-1 border-t border-slate-100 dark:border-white/5">
                    شروع از {formatToman(item.min_price_toman)}
                  </div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
