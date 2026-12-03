import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Heart,
  Printer,
  ShieldCheck,
  Star,
  Timer,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, brandAssetUrl, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type {
  AuthUser,
  BrandSettings,
  EventItem,
  EventSession,
  HallSeat,
  IssuedTicket,
  OrderRecord,
  ReviewItem,
  SeatColors,
} from '../types/tikama';

interface EventBookingViewProps {
  eventSlugOrId: string | number;
  brand: BrandSettings;
  user: AuthUser | null;
  seatColors?: SeatColors;
  onBack: () => void;
  onRequireAuth: (fromReview?: boolean) => void;
}

const DEFAULT_SEAT_COLORS: SeatColors = {
  available: '#10B981',
  sold: '#EF4444',
  guest: '#8B5CF6',
  locked: '#F97316',
  held: '#EAB308',
};

const BADGE_STYLE_MAP: Record<string, string> = {
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
};

function formatCountdownHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const hms = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${formatNumberFa(days)} روز و ${hms}` : hms;
}

export const EventBookingView: React.FC<EventBookingViewProps> = ({
  eventSlugOrId,
  brand,
  user,
  seatColors: propSeatColors,
  onBack,
  onRequireAuth,
}) => {
  const [event, setEvent] = useState<EventItem | null>(null);
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [selectedSession, setSelectedSession] = useState<EventSession | null>(null);
  const [seats, setSeats] = useState<HallSeat[]>([]);
  const [hasSeatMap, setHasSeatMap] = useState<boolean>(true);
  const [seatColors, setSeatColors] = useState<SeatColors>(propSeatColors || DEFAULT_SEAT_COLORS);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [holdKey, setHoldKey] = useState<string>('');
  const [holdCountdown, setHoldCountdown] = useState<number>(0);

  // Server-synced countdown for scheduled sales (ticks down without client clock trust, auto-unlocks at 0!)
  const [saleCountdown, setSaleCountdown] = useState<number>(0);

  // Checkout state
  const [buyerName, setBuyerName] = useState(user?.full_name || '');
  const [buyerMobile, setBuyerMobile] = useState(user?.mobile || '');
  const [buyerEmail, setBuyerEmail] = useState(user?.email || '');
  const [discountInput, setDiscountInput] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{ code: string; discountToman: number } | null>(null);
  const [gateways, setGateways] = useState<{ id: number; name: string; provider_code: string; adapter_type: string; is_default: number }[]>([]);
  const [selectedGatewayId, setSelectedGatewayId] = useState<number | null>(null);
  const [channel, setChannel] = useState<'online' | 'representative' | 'box_office'>('online');
  const [paymentMethod, setPaymentMethod] = useState<'online_gateway' | 'cash' | 'pos_terminal' | 'rep_credit'>('online_gateway');

  const [pendingOrder, setPendingOrder] = useState<OrderRecord | null>(null);
  const [issuedTickets, setIssuedTickets] = useState<IssuedTicket[]>([]);
  const [paymentRef, setPaymentRef] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Review & Favorite
  const [favorited, setFavorited] = useState(false);
  const [reviewText, setReviewText] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewFeedback, setReviewFeedback] = useState('');

  const canSellOffline = Boolean(user && (user.role === 'super_admin' || user.permissions.includes('create_order')));

  useEffect(() => {
    if (propSeatColors) setSeatColors(propSeatColors);
  }, [propSeatColors]);

  useEffect(() => {
    if (user) {
      setBuyerName((prev) => prev || user.full_name);
      setBuyerMobile((prev) => prev || user.mobile);
      setBuyerEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  const loadEventAndSessions = async (preserveSessionId?: number) => {
    const [evData, gwData] = await Promise.all([
      apiRequest<{ event: EventItem; sessions: EventSession[]; reviews: ReviewItem[] }>(`/api/events/${eventSlugOrId}`),
      apiRequest<{ gateways: any[] }>('/api/gateways/active'),
    ]);
    setEvent(evData.event);
    setSessions(evData.sessions || []);
    setReviews(evData.reviews || []);
    const targetSession =
      (preserveSessionId ? evData.sessions.find((s) => s.id === preserveSessionId) : null) ||
      evData.sessions.find((s) => s.availability?.can_buy) ||
      evData.sessions[0] ||
      null;
    setSelectedSession(targetSession);
    setGateways(gwData.gateways || []);
    const defGw = (gwData.gateways || []).find((g: any) => g.is_default) || gwData.gateways?.[0];
    if (defGw) setSelectedGatewayId((prev) => prev || defGw.id);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadEventAndSessions()
      .catch((err) => active && setErrorMsg(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [eventSlugOrId]);

  // Load seats + availability whenever session changes
  const refreshSessionSeats = async (sid: number) => {
    const res = await apiRequest<{
      seats: HallSeat[];
      hasSeatMap: boolean;
      availability?: EventSession['availability'];
      seatColors?: SeatColors;
    }>(`/api/sessions/${sid}/seats`);
    setSeats(res.seats || []);
    setHasSeatMap(Boolean(res.hasSeatMap));
    if (res.seatColors) setSeatColors(res.seatColors);
    if (res.availability) {
      setSelectedSession((prev) => (prev && prev.id === sid ? { ...prev, availability: res.availability } : prev));
      setSaleCountdown(res.availability.effective_status === 'scheduled' ? res.availability.seconds_until_sale : 0);
    }
  };

  useEffect(() => {
    if (!selectedSession?.id) return;
    setSelectedSeatIds([]);
    setAppliedDiscount(null);
    setPendingOrder(null);
    setIssuedTickets([]);
    setHoldCountdown(0);
    setSaleCountdown(
      selectedSession.availability?.effective_status === 'scheduled' ? selectedSession.availability.seconds_until_sale : 0
    );
    refreshSessionSeats(selectedSession.id).catch((err) => setErrorMsg(err.message));
  }, [selectedSession?.id]);

  // Live scheduled-sale countdown -> auto-unlocks purchase at 0 with ZERO page refresh!
  useEffect(() => {
    if (saleCountdown <= 0) return;
    const t = setInterval(() => {
      setSaleCountdown((prev) => {
        if (prev <= 1) {
          // Auto-reverify against server clock & unlock buying seamlessly
          if (selectedSession?.id) {
            loadEventAndSessions(selectedSession.id).catch(() => {});
            refreshSessionSeats(selectedSession.id).catch(() => {});
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [saleCountdown > 0, selectedSession?.id]);

  // Countdown timer for temporary seat lock
  useEffect(() => {
    if (holdCountdown <= 0) return;
    const t = setInterval(() => {
      setHoldCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [holdCountdown]);

  const seatsByRow = useMemo(() => {
    const map = new Map<string, HallSeat[]>();
    for (const s of seats) {
      const list = map.get(s.row_label) || [];
      list.push(s);
      map.set(s.row_label, list);
    }
    return Array.from(map.entries());
  }, [seats]);

  const selectedSeats = useMemo(() => seats.filter((s) => selectedSeatIds.includes(s.id)), [seats, selectedSeatIds]);

  const subtotalToman = useMemo(() => {
    if (!event || !selectedSession) return 0;
    if (hasSeatMap) {
      return selectedSeats.reduce((sum, s) => sum + s.price_toman, 0);
    }
    return selectedSession.price_toman * quantity;
  }, [event, selectedSession, hasSeatMap, selectedSeats, quantity]);

  const finalTotalToman = Math.max(0, subtotalToman - (appliedDiscount?.discountToman || 0));

  const sessionAvail = selectedSession?.availability;
  const canPurchaseSession = sessionAvail ? sessionAvail.can_buy : selectedSession?.status === 'on_sale';

  async function toggleSeat(seat: HallSeat) {
    if (!canPurchaseSession) return;
    const st = seat.display_status || seat.status;
    if (st === 'sold' || st === 'blocked' || st === 'guest' || st === 'locked') return;
    if (st === 'held' && seat.held_by_session !== holdKey) return;
    setErrorMsg('');
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      if (prev.length >= 8) {
        setErrorMsg('حداکثر ۸ صندلی در هر سفارش قابل انتخاب است.');
        return prev;
      }
      return [...prev, seat.id];
    });
  }

  async function handleLockSeats() {
    if (!selectedSession || selectedSeatIds.length === 0 || !canPurchaseSession) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ holdKey: string; expiresInSeconds: number }>(`/api/sessions/${selectedSession.id}/hold`, {
        method: 'POST',
        body: JSON.stringify({ seatIds: selectedSeatIds, holdKey: holdKey || undefined }),
      });
      setHoldKey(res.holdKey);
      setHoldCountdown(res.expiresInSeconds);
      setInfoMsg('صندلی‌های انتخابی شما به مدت ۱۰ دقیقه در دیتابیس قفل موقت شدند.');
      await refreshSessionSeats(selectedSession.id);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyDiscount() {
    if (!discountInput.trim() || !event) return;
    setErrorMsg('');
    try {
      const res = await apiRequest<{ code: string; discountToman: number }>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({ code: discountInput.trim(), eventId: event.id, subtotal: subtotalToman }),
      });
      setAppliedDiscount({ code: res.code, discountToman: res.discountToman });
      setInfoMsg(`کد تخفیف ${res.code} با موفقیت اعمال شد.`);
    } catch (err: any) {
      setAppliedDiscount(null);
      setErrorMsg(err.message);
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!event || !selectedSession || !canPurchaseSession) return;
    if (hasSeatMap && selectedSeatIds.length === 0) {
      setErrorMsg('لطفاً ابتدا حداقل یک صندلی روی نقشه سالن انتخاب کنید.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const idempotencyKey = `ord-${selectedSession.id}-${buyerMobile}-${Date.now()}`;
      const res = await apiRequest<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSession.id,
          seatIds: hasSeatMap ? selectedSeatIds : undefined,
          quantity: hasSeatMap ? undefined : quantity,
          holdKey: holdKey || undefined,
          buyerName,
          buyerMobile,
          buyerEmail,
          discountCode: appliedDiscount?.code || undefined,
          gatewayId: selectedGatewayId,
          channel: canSellOffline ? channel : 'online',
          paymentMethod: canSellOffline ? paymentMethod : 'online_gateway',
          idempotencyKey,
        }),
      });
      setPendingOrder(res.order);
      setInfoMsg(`سفارش ${res.order.order_number} با موفقیت ثبت شد. آماده نهایی‌سازی پرداخت.`);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCompletePayment(outcome: 'success' | 'fail') {
    if (!pendingOrder || !selectedSession) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ failed: boolean; refId?: string; order: OrderRecord; tickets: IssuedTicket[] }>(
        `/api/orders/${pendingOrder.id}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({ outcome }),
        }
      );
      if (res.failed) {
        setErrorMsg('پرداخت ناموفق ثبت شد و تمام صندلی‌های رزروشده بلافاصله آزاد شدند.');
        setPendingOrder(null);
        setSelectedSeatIds([]);
        setHoldCountdown(0);
      } else {
        setPendingOrder(res.order);
        setIssuedTickets(res.tickets || []);
        setPaymentRef(res.refId || '');
        setInfoMsg('پرداخت تأیید و بلیت‌های دیجیتال با QR Code اختصاصی صادر شدند.');
      }
      await refreshSessionSeats(selectedSession.id);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFavorite() {
    if (!user || !event) {
      onRequireAuth(false);
      return;
    }
    try {
      const res = await apiRequest<{ favorited: boolean }>(`/api/customer/favorites/${event.id}`, { method: 'POST' });
      setFavorited(res.favorited);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  }

  async function handleAddReview(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !event) {
      onRequireAuth(true);
      return;
    }
    setReviewFeedback('');
    try {
      const res = await apiRequest<{ message: string; isVerifiedBuyer: boolean }>(`/api/events/${event.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewText }),
      });
      setReviewText('');
      setReviewFeedback(res.message || 'دیدگاه شما ثبت شد و پس از تأیید مدیر سایت نمایش داده می‌شود.');
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-14 space-y-6 animate-pulse">
        <div className="h-8 w-40 rounded-lg bg-slate-200 dark:bg-white/10" />
        <div className="h-72 rounded-2xl bg-slate-200 dark:bg-white/10" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="mx-auto max-w-xl px-6 py-20 text-center space-y-4">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">رویداد یافت نشد</p>
        <button onClick={onBack} className="px-4 py-2 rounded-lg text-sm text-white bg-violet-600 cursor-pointer">
          بازگشت به صفحه اصلی
        </button>
      </div>
    );
  }

  const mm = String(Math.floor(holdCountdown / 60)).padStart(2, '0');
  const ss = String(holdCountdown % 60).padStart(2, '0');
  const hasVisibleGuestOrLock = seats.some((s) => s.display_status === 'guest' || s.display_status === 'locked');

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-8 space-y-10">
      {/* Back bar */}
      <div className="flex items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به فهرست رویدادها</span>
        </button>
        <button
          onClick={handleToggleFavorite}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition cursor-pointer"
        >
          <Heart className={`w-4 h-4 ${favorited ? 'fill-rose-500 text-rose-500' : ''}`} />
          <span>{favorited ? 'ذخیره‌شده در علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها'}</span>
        </button>
      </div>

      {/* Event Editorial Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden bg-slate-900 min-h-[280px] border border-slate-200 dark:border-white/10">
          <img src={event.cover_image} alt={event.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
          <div className="absolute bottom-4 right-5 left-5 flex items-center justify-between text-xs text-slate-200">
            <span>{event.category_name} · {event.city}</span>
            <span>{statusLabelFa(event.sale_status)}</span>
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-tight text-balance">
              {event.title}
            </h1>
            <p className="text-sm leading-7 text-slate-600 dark:text-slate-300">{event.description}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
                <div className="text-slate-400">محل برگزاری</div>
                <div className="font-semibold text-slate-900 dark:text-white">{event.venue_name} ({event.city})</div>
                <div className="text-[11px] text-slate-500">{event.address}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
                <div className="text-slate-400">برگزارکننده و عوامل</div>
                <div className="font-semibold text-slate-900 dark:text-white">{event.organizer}</div>
                {event.director && <div className="text-[11px] text-slate-500">کارگردان / رهبر: {event.director}</div>}
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
                <div className="text-slate-400">هنرمندان و سخنرانان</div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{event.artists || 'اعلام در برنامه'}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
                <div className="text-slate-400">زمان و قوانین حضور</div>
                <div className="font-medium text-slate-800 dark:text-slate-200 font-data">
                  {event.jalali_date_label} · {formatNumberFa(event.duration_minutes)} دقیقه · {event.age_limit}
                </div>
                <div className="text-[11px] text-slate-500">{event.rules}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Digital Issued Tickets Showcase (After Payment Success) */}
      {issuedTickets.length > 0 && pendingOrder && (
        <section className="p-6 sm:p-8 rounded-2xl bg-emerald-500/5 border border-emerald-500/30 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-bold">
                <CheckCircle2 className="w-5 h-5" />
                <span>بلیت‌های دیجیتال شما با موفقیت صادر شد</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-data">
                شماره سفارش: <strong>{pendingOrder.order_number}</strong> · کد پیگیری پرداخت: <strong>{paymentRef || pendingOrder.payment_ref}</strong>
              </p>
            </div>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ / ذخیره PDF بلیت‌ها</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {issuedTickets.map((t) => (
              <div key={t.id} className="flex flex-col sm:flex-row items-center justify-between gap-5 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
                <div className="space-y-2 text-right flex-1">
                  <div className="flex items-center justify-between gap-3">
                    {brand.logo_ticket ? (
                      <img src={brandAssetUrl(brand.logo_ticket, brand.asset_version)} alt={brand.brand_name} className="h-6 object-contain" />
                    ) : (
                      <span className="text-xs font-bold tracking-wide text-[var(--tikama-primary)]">{brand.brand_name}</span>
                    )}
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">{statusLabelFa(t.status)}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{event.title}</h3>
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 font-data">
                    <div>سانس: {selectedSession?.title} ({selectedSession?.jalali_date} ساعت {selectedSession?.start_time})</div>
                    <div>جایگاه و صندلی: <strong className="text-slate-900 dark:text-white">{t.section_name} — {t.seat_label}</strong></div>
                    <div>دارنده بلیت: {t.buyer_name} ({t.buyer_mobile})</div>
                    <div className="text-[11px] text-slate-400 pt-1">کد بلیت: {t.ticket_code}</div>
                  </div>
                </div>
                {t.qrDataUrl && (
                  <div className="shrink-0 p-2 bg-white rounded-xl border border-slate-200">
                    <img src={t.qrDataUrl} alt={`QR ${t.ticket_code}`} className="w-32 h-32" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Booking & Seat Selection Workspace */}
      {issuedTickets.length === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Right Column */}
          <div className="lg:col-span-8 space-y-6">
            {/* Step 1: Select Session (with Optional Session Badges & Live Status) */}
            <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">۱. انتخاب سانس اجرا</h2>
                <span className="text-xs text-slate-500 font-data">{formatNumberFa(sessions.length)} سانس</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {sessions.map((s) => {
                  const active = selectedSession?.id === s.id;
                  const av = s.availability;
                  const eff = av?.effective_status || s.status;
                  const showBadge = Boolean(s.badge_active && s.badge_text && s.badge_text.trim());
                  const badgeCls = BADGE_STYLE_MAP[s.badge_color || 'violet'] || BADGE_STYLE_MAP.violet;

                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelectedSession(s)}
                      className={`p-4 rounded-xl text-right border transition cursor-pointer ${
                        active
                          ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">{s.title}</span>
                          {showBadge && (
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${badgeCls}`}>
                              {s.badge_text}
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-semibold text-[var(--tikama-primary)] font-data shrink-0">
                          {formatToman(s.price_toman)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-data">
                        <span>{s.jalali_date} · ساعت {s.start_time}</span>
                        {eff === 'sold_out' ? (
                          <span className="text-rose-500 font-bold">ظرفیت تکمیل</span>
                        ) : eff === 'sales_closed_cutoff' || eff === 'sales_closed' ? (
                          <span className="text-rose-500 font-bold">پایان مهلت خرید</span>
                        ) : eff === 'scheduled' ? (
                          <span className="text-sky-500 font-bold">شروع فروش به‌زودی</span>
                        ) : (
                          <span>باقی‌مانده: {formatNumberFa(av ? av.remaining_capacity : Math.max(0, s.capacity - s.sold_count))}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Server-Synced Countdown Banner OR Cutoff/Sold-Out Lock Banner */}
            {selectedSession && sessionAvail && !sessionAvail.can_buy && (
              <div
                className={`p-6 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 ${
                  sessionAvail.effective_status === 'scheduled'
                    ? 'bg-sky-500/10 border-sky-500/30 text-sky-800 dark:text-sky-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  {sessionAvail.effective_status === 'scheduled' ? (
                    <Timer className="w-6 h-6 shrink-0 text-sky-500" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 shrink-0 text-rose-500" />
                  )}
                  <div>
                    <div className="text-sm font-black">
                      {sessionAvail.effective_status === 'scheduled'
                        ? 'فروش بلیت این سانس به‌زودی آغاز می‌شود'
                        : sessionAvail.reason || 'امکان خرید این سانس وجود ندارد.'}
                    </div>
                    <p className="text-xs opacity-80 mt-0.5">
                      {sessionAvail.effective_status === 'scheduled'
                        ? 'پس از پایان شمارش معکوس، دکمه خرید به‌صورت خودکار بدون نیاز به رفرش صفحه فعال می‌شود.'
                        : sessionAvail.effective_status === 'sales_closed_cutoff'
                          ? 'فروش اینترنتی ۲۰ دقیقه پیش از شروع اجرا به صورت خودکار بسته می‌شود.'
                          : 'در صورت لغو یا استرداد بلیت، ظرفیت مجدداً باز خواهد شد.'}
                    </p>
                  </div>
                </div>
                {sessionAvail.effective_status === 'scheduled' && saleCountdown > 0 && (
                  <div className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-sky-500/30 text-center shrink-0">
                    <div className="text-[10px] text-slate-400">زمان باقی‌مانده تا شروع فروش</div>
                    <div className="text-base font-black font-data text-sky-600 dark:text-sky-400" dir="ltr">
                      {formatCountdownHms(saleCountdown)}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Interactive Seat Map OR Capacity Quantity Selector */}
            {selectedSession && (
              <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {hasSeatMap ? '۲. نقشه تعاملی صندلی‌های سالن' : '۲. انتخاب تعداد بلیت (ظرفیت آزاد)'}
                    </h2>
                  </div>
                  {holdCountdown > 0 && (
                    <div className="text-xs font-semibold text-amber-500 font-data inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      زمان انقضای رزرو موقت: {mm}:{ss}
                    </div>
                  )}
                </div>

                {hasSeatMap ? (
                  <div className="space-y-6">
                    <div className="mx-auto max-w-md py-2.5 text-center rounded-b-3xl border-b-2 border-[var(--tikama-primary)] bg-slate-100 dark:bg-[#090B14] text-xs font-semibold text-slate-600 dark:text-slate-300 tracking-wide">
                      صحنه اجرا / STAGE
                    </div>

                    {/* Dynamic Configured Seat Legend */}
                    <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.available }} /> آزاد
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3.5 h-3.5 rounded bg-[var(--tikama-primary)]" /> انتخاب شما
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.held }} /> رزرو موقت
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.sold }} /> فروخته‌شده / اشغال
                      </span>
                      {hasVisibleGuestOrLock && (
                        <>
                          <span className="inline-flex items-center gap-2">
                            <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.guest }} /> مهمان
                          </span>
                          <span className="inline-flex items-center gap-2">
                            <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.locked }} /> قفل‌شده
                          </span>
                        </>
                      )}
                    </div>

                    {/* Rows */}
                    <div className="overflow-x-auto pb-2">
                      <div className="min-w-[520px] space-y-2.5">
                        {seatsByRow.map(([rowLabel, rowSeats]) => (
                          <div key={rowLabel} className="flex items-center justify-center gap-2">
                            <span className="w-28 text-left text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              ردیف {rowLabel} · {rowSeats[0]?.section_name.split(' ')[0]}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {rowSeats.map((seat) => {
                                const st = seat.display_status || seat.status;
                                const isSelected = selectedSeatIds.includes(seat.id);
                                const isMineHeld = st === 'held' && seat.held_by_session === holdKey;
                                const isOtherHeld = st === 'held' && !isMineHeld;
                                const isUnavailable =
                                  !canPurchaseSession ||
                                  st === 'sold' ||
                                  st === 'blocked' ||
                                  st === 'guest' ||
                                  st === 'locked' ||
                                  isOtherHeld;

                                let bg = seatColors.available;
                                if (isSelected) bg = 'var(--tikama-primary)';
                                else if (st === 'guest') bg = seatColors.guest;
                                else if (st === 'locked') bg = seatColors.locked;
                                else if (st === 'held') bg = seatColors.held;
                                else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                                return (
                                  <button
                                    key={seat.id}
                                    type="button"
                                    disabled={isUnavailable}
                                    onClick={() => toggleSeat(seat)}
                                    title={`${seat.section_name} | صندلی ${seat.seat_code} | ${formatToman(seat.price_toman)}`}
                                    style={{ backgroundColor: bg }}
                                    className={`w-9 h-9 rounded-lg text-[11px] font-data font-bold text-white transition ${
                                      isSelected ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105' : ''
                                    } ${isUnavailable ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer hover:opacity-90'}`}
                                  >
                                    {seat.seat_number}
                                  </button>
                                );
                              })}
                            </div>
                            <span className="w-24 text-[11px] text-slate-500 font-data text-right">
                              {formatNumberFa(rowSeats[0]?.price_toman)} ت
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {selectedSeatIds.length > 0 && !pendingOrder && canPurchaseSession && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          صندلی‌های انتخاب‌شده:{' '}
                          <strong className="font-data text-slate-900 dark:text-white">
                            {selectedSeats.map((s) => s.seat_code).join(' ، ')}
                          </strong>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleLockSeats}
                          className="px-4 py-2 rounded-lg text-xs font-semibold border border-amber-500/50 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition cursor-pointer"
                        >
                          قفل موقت ۱۰ دقیقه‌ای صندلی‌ها
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">تعداد بلیت ورودی</div>
                      <div className="text-xs text-slate-500 font-data">
                        قیمت هر بلیت: {formatToman(selectedSession.price_toman)} · ظرفیت آزاد:{' '}
                        {formatNumberFa(sessionAvail ? sessionAvail.remaining_capacity : selectedSession.capacity - selectedSession.sold_count)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={!canPurchaseSession}
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="w-9 h-9 rounded-lg border border-slate-300 dark:border-white/15 text-base font-bold cursor-pointer disabled:opacity-40"
                      >
                        -
                      </button>
                      <span className="w-8 text-center font-bold font-data">{formatNumberFa(quantity)}</span>
                      <button
                        type="button"
                        disabled={!canPurchaseSession}
                        onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                        className="w-9 h-9 rounded-lg border border-slate-300 dark:border-white/15 text-base font-bold cursor-pointer disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reviews Section (Auth Required -> /login Redirect + Pending Moderation + Verified Buyer Badge) */}
            <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">دیدگاه مخاطبان ({formatNumberFa(reviews.length)})</h2>
                <span className="text-[11px] text-slate-400">دیدگاه‌ها پس از تأیید مدیر سایت منتشر می‌شوند</span>
              </div>

              {user ? (
                <form onSubmit={handleAddReview} className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>امتیاز شما:</span>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button type="button" key={n} onClick={() => setReviewRating(n)} className="cursor-pointer">
                        <Star className={`w-4 h-4 ${n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      placeholder="تجربه خود را از این رویداد بنویسید..."
                      className="flex-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer shrink-0"
                      style={{ backgroundColor: 'var(--tikama-primary)' }}
                    >
                      ثبت دیدگاه
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">برای ثبت دیدگاه درباره این رویداد ابتدا وارد حساب کاربری خود شوید.</span>
                  <button
                    type="button"
                    onClick={() => onRequireAuth(true)}
                    className="px-4 py-2 rounded-xl text-white font-bold cursor-pointer"
                    style={{ backgroundColor: 'var(--tikama-primary)' }}
                  >
                    ورود برای ثبت دیدگاه
                  </button>
                </div>
              )}

              {reviewFeedback && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {reviewFeedback}
                </div>
              )}

              {reviews.length > 0 ? (
                <div className="space-y-3 pt-2">
                  {reviews.map((r) => (
                    <div key={r.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{r.author_name}</span>
                          {Boolean(r.is_verified_buyer) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                              <BadgeCheck className="w-3 h-3" />
                              خریدار بلیت
                            </span>
                          )}
                        </div>
                        <span className="text-amber-400 font-data">{formatNumberFa(r.rating)} / ۵</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-6">{r.comment}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">هنوز دیدگاه تأییدشده‌ای برای این رویداد ثبت نشده است.</p>
              )}
            </div>
          </div>

          {/* Left Column: Sticky Checkout */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
            <div className="space-y-1 pb-4 border-b border-slate-200 dark:border-white/10">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">سبد خرید و نهایی‌سازی سفارش</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تمامی مبالغ به تومان محاسبه و با قفل تراکنشی دیتابیس ثبت می‌شوند.
              </p>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
                {infoMsg}
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>تعداد بلیت</span>
                <span className="font-semibold text-slate-900 dark:text-white font-data">
                  {formatNumberFa(hasSeatMap ? selectedSeats.length : quantity)} عدد
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>جمع پایه</span>
                <span className="font-data text-slate-900 dark:text-white">{formatToman(subtotalToman)}</span>
              </div>
              {appliedDiscount && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>تخفیف ({appliedDiscount.code})</span>
                  <span className="font-data">− {formatToman(appliedDiscount.discountToman)}</span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-slate-200 dark:border-white/10 text-sm font-bold text-slate-900 dark:text-white">
                <span>مبلغ قابل پرداخت</span>
                <span className="font-data">{formatToman(finalTotalToman)}</span>
              </div>
            </div>

            {!pendingOrder && canPurchaseSession && (
              <div className="space-y-2">
                <label className="text-xs text-slate-500 dark:text-slate-400 block">کد تخفیف (کد نمونه فعال: TIKAMA15)</label>
                <div className="flex gap-2">
                  <input
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="TIKAMA15"
                    dir="ltr"
                    className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-data uppercase text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyDiscount}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    اعمال
                  </button>
                </div>
              </div>
            )}

            {!pendingOrder ? (
              <form onSubmit={handleCreateOrder} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">نام و نام خانوادگی خریدار</label>
                  <input
                    required
                    disabled={!canPurchaseSession}
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="مثلاً: آرش کاظمی"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">شماره موبایل (ارسال بلیت و پیامک)</label>
                  <input
                    required
                    disabled={!canPurchaseSession}
                    dir="ltr"
                    value={buyerMobile}
                    onChange={(e) => setBuyerMobile(e.target.value)}
                    placeholder="09123456789"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-data text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">ایمیل (اختیاری)</label>
                  <input
                    type="email"
                    disabled={!canPurchaseSession}
                    dir="ltr"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="buyer@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>

                {canSellOffline && (
                  <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-2.5">
                    <div className="text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                      کانال فروش چندکاناله (نماینده / گیشه)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={channel}
                        onChange={(e) => setChannel(e.target.value as any)}
                        className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs"
                      >
                        <option value="online">فروش مستقیم آنلاین</option>
                        <option value="representative">فروش نماینده</option>
                        <option value="box_office">فروش حضوری گیشه</option>
                      </select>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as any)}
                        className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs"
                      >
                        <option value="online_gateway">درگاه آنلاین</option>
                        <option value="pos_terminal">کارت‌خوان</option>
                        <option value="cash">نقدی</option>
                        <option value="rep_credit">پرداخت توسط نماینده</option>
                      </select>
                    </div>
                  </div>
                )}

                {gateways.length > 0 && paymentMethod === 'online_gateway' && (
                  <div className="space-y-1">
                    <label className="text-xs text-slate-500 dark:text-slate-400">درگاه پرداخت فعال</label>
                    <select
                      value={selectedGatewayId || ''}
                      onChange={(e) => setSelectedGatewayId(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                    >
                      {gateways.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.adapter_type === 'wp_bridge' ? 'پل وردپرس' : 'API مستقیم'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || subtotalToman <= 0 || !canPurchaseSession}
                  style={{ backgroundColor: canPurchaseSession ? 'var(--tikama-button)' : undefined }}
                  className={`w-full py-3.5 rounded-xl text-sm font-semibold text-white transition disabled:opacity-50 ${
                    canPurchaseSession ? 'hover:opacity-95 cursor-pointer' : 'bg-slate-400 dark:bg-slate-700 cursor-not-allowed'
                  }`}
                >
                  {!canPurchaseSession
                    ? sessionAvail?.effective_status === 'scheduled'
                      ? 'فروش هنوز آغاز نشده است'
                      : sessionAvail?.reason || 'خرید غیرفعال است'
                    : busy
                      ? 'در حال ثبت سفارش...'
                      : 'ثبت سفارش و انتقال به پرداخت'}
                </button>
              </form>
            ) : (
              <div className="space-y-4 pt-2">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">شماره سفارش</span>
                    <span className="font-data font-semibold text-slate-900 dark:text-white">{pendingOrder.order_number}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">وضعیت</span>
                    <span className="text-amber-500 font-semibold">{statusLabelFa(pendingOrder.status)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">روش پرداخت</span>
                    <span className="text-slate-800 dark:text-slate-200">{statusLabelFa(pendingOrder.payment_method)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCompletePayment('success')}
                  className="w-full py-3.5 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>تأیید پرداخت و صدور آنی بلیت QR</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCompletePayment('fail')}
                  className="w-full py-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>لغو تراکنش / آزادسازی صندلی</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>توقف خودکار فروش ۲۰ دقیقه پیش از اجرا و قفل تراکنشی دیتابیس فعال است.</span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
