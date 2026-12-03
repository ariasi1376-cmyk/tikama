import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Heart,
  MapPin,
  Printer,
  ShieldCheck,
  Star,
  Tag,
  Ticket,
  Users,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, brandAssetUrl, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type { AuthUser, BrandSettings, EventItem, EventSession, HallSeat, IssuedTicket, OrderRecord } from '../types/tikama';

interface EventBookingViewProps {
  eventSlugOrId: string | number;
  brand: BrandSettings;
  user: AuthUser | null;
  onBack: () => void;
  onRequireAuth: () => void;
}

export const EventBookingView: React.FC<EventBookingViewProps> = ({
  eventSlugOrId,
  brand,
  user,
  onBack,
  onRequireAuth,
}) => {
  const [event, setEvent] = useState<EventItem | null>(null);
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [reviews, setReviews] = useState<{ id: number; author_name: string; rating: number; comment: string; created_at: string }[]>([]);
  const [selectedSession, setSelectedSession] = useState<EventSession | null>(null);
  const [seats, setSeats] = useState<HallSeat[]>([]);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [holdKey, setHoldKey] = useState<string>('');
  const [holdCountdown, setHoldCountdown] = useState<number>(0);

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

  const canSellOffline = Boolean(user && (user.role === 'super_admin' || user.permissions.includes('create_order')));

  useEffect(() => {
    if (user) {
      setBuyerName((prev) => prev || user.full_name);
      setBuyerMobile((prev) => prev || user.mobile);
      setBuyerEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiRequest<{ event: EventItem; sessions: EventSession[]; reviews: any[] }>(`/api/events/${eventSlugOrId}`),
      apiRequest<{ gateways: any[] }>('/api/gateways/active'),
    ])
      .then(([evData, gwData]) => {
        if (!active) return;
        setEvent(evData.event);
        setSessions(evData.sessions);
        setReviews(evData.reviews || []);
        const firstActive = evData.sessions.find((s) => s.status === 'on_sale') || evData.sessions[0] || null;
        setSelectedSession(firstActive);
        setGateways(gwData.gateways || []);
        const defGw = (gwData.gateways || []).find((g: any) => g.is_default) || gwData.gateways?.[0];
        if (defGw) setSelectedGatewayId(defGw.id);
      })
      .catch((err) => setErrorMsg(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [eventSlugOrId]);

  // Load seats whenever session changes
  useEffect(() => {
    if (!selectedSession) return;
    setSelectedSeatIds([]);
    setAppliedDiscount(null);
    setPendingOrder(null);
    setIssuedTickets([]);
    setHoldCountdown(0);
    apiRequest<{ seats: HallSeat[] }>(`/api/sessions/${selectedSession.id}/seats`)
      .then((res) => setSeats(res.seats || []))
      .catch((err) => setErrorMsg(err.message));
  }, [selectedSession?.id]);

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

  const selectedSeats = useMemo(
    () => seats.filter((s) => selectedSeatIds.includes(s.id)),
    [seats, selectedSeatIds]
  );

  const subtotalToman = useMemo(() => {
    if (!event || !selectedSession) return 0;
    if (event.has_seat_map) {
      return selectedSeats.reduce((sum, s) => sum + s.price_toman, 0);
    }
    return selectedSession.price_toman * quantity;
  }, [event, selectedSession, selectedSeats, quantity]);

  const finalTotalToman = Math.max(0, subtotalToman - (appliedDiscount?.discountToman || 0));

  async function toggleSeat(seat: HallSeat) {
    if (seat.status === 'sold' || seat.status === 'blocked') return;
    if (seat.status === 'held' && seat.held_by_session !== holdKey) return;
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
    if (!selectedSession || selectedSeatIds.length === 0) return;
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
      const refreshed = await apiRequest<{ seats: HallSeat[] }>(`/api/sessions/${selectedSession.id}/seats`);
      setSeats(refreshed.seats || []);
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
    if (!event || !selectedSession) return;
    if (event.has_seat_map && selectedSeatIds.length === 0) {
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
          seatIds: event.has_seat_map ? selectedSeatIds : undefined,
          quantity: event.has_seat_map ? undefined : quantity,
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
      const refreshed = await apiRequest<{ seats: HallSeat[] }>(`/api/sessions/${selectedSession.id}/seats`);
      setSeats(refreshed.seats || []);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFavorite() {
    if (!user || !event) {
      onRequireAuth();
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
      onRequireAuth();
      return;
    }
    try {
      await apiRequest(`/api/events/${event.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewText }),
      });
      setReviewText('');
      const refreshed = await apiRequest<{ reviews: any[] }>(`/api/events/${event.id}`);
      setReviews(refreshed.reviews || []);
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
          <img
            src={event.cover_image}
            alt={event.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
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
                <div className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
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
              <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                شماره سفارش: <strong className="font-data">{pendingOrder.order_number}</strong> · کد پیگیری پرداخت: <strong className="font-data">{paymentRef || pendingOrder.payment_ref}</strong>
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
              <div
                key={t.id}
                className="flex flex-col sm:flex-row items-center justify-between gap-5 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10"
              >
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
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 tabular-nums">
                    <div>سانس: {selectedSession?.title} ({selectedSession?.jalali_date} ساعت {selectedSession?.start_time})</div>
                    <div>جایگاه و صندلی: <strong className="text-slate-900 dark:text-white">{t.section_name} — {t.seat_label}</strong></div>
                    <div>دارنده بلیت: {t.buyer_name} ({t.buyer_mobile})</div>
                    <div className="font-data text-[11px] text-slate-400 pt-1">کد بلیت: {t.ticket_code}</div>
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
          {/* Right Column: Session Selector + Interactive Hall Seat Map */}
          <div className="lg:col-span-8 space-y-6">
            {/* Step 1: Select Session */}
            <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">۱. انتخاب سانس اجرا</h2>
                <span className="text-xs text-slate-500 tabular-nums">{formatNumberFa(sessions.length)} سانس تعریف‌شده</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {sessions.map((s) => {
                  const active = selectedSession?.id === s.id;
                  const soldOut = s.status !== 'on_sale' || s.sold_count >= s.capacity;
                  return (
                    <button
                      key={s.id}
                      disabled={soldOut}
                      onClick={() => setSelectedSession(s)}
                      className={`p-4 rounded-xl text-right border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        active
                          ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">{s.title}</span>
                        <span className="text-xs font-semibold text-[var(--tikama-primary)] tabular-nums">
                          {formatToman(s.price_toman)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{s.jalali_date} · ساعت {s.start_time}</span>
                        <span>باقی‌مانده: {formatNumberFa(Math.max(0, s.capacity - s.sold_count))}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Interactive Seat Map OR Capacity Quantity Selector */}
            {selectedSession && (
              <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {event.has_seat_map ? '۲. نقشه تعاملی صندلی‌های سالن' : '۲. انتخاب تعداد بلیت (ظرفیت آزاد)'}
                    </h2>
                    {event.has_seat_map && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        روی صندلی‌های آزاد کلیک کنید. قیمت‌گذاری بر اساس جایگاه ویژه VIP، همکف و بالکن محاسبه می‌شود.
                      </p>
                    )}
                  </div>
                  {holdCountdown > 0 && (
                    <div className="text-xs font-semibold text-amber-500 tabular-nums">
                      زمان انقضای رزرو موقت: <span className="font-data">{mm}:{ss}</span>
                    </div>
                  )}
                </div>

                {event.has_seat_map ? (
                  <div className="space-y-6">
                    {/* Stage Indicator */}
                    <div className="mx-auto max-w-md py-2.5 text-center rounded-b-3xl border-b-2 border-[var(--tikama-primary)] bg-slate-100 dark:bg-[#090B14] text-xs font-semibold text-slate-600 dark:text-slate-300 tracking-wide">
                      صحنه اجرا / STAGE
                    </div>

                    {/* Seat Legend */}
                    <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-600" />آزاد</span>
                      <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded bg-[var(--tikama-primary)]" />انتخاب شما</span>
                      <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded bg-amber-500/40 border border-amber-500" />رزرو موقت</span>
                      <span className="inline-flex items-center gap-2"><span className="w-3.5 h-3.5 rounded bg-rose-500/30 border border-rose-500/50" />فروخته‌شده</span>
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
                                const isSelected = selectedSeatIds.includes(seat.id);
                                const isMineHeld = seat.status === 'held' && seat.held_by_session === holdKey;
                                const isOtherHeld = seat.status === 'held' && !isMineHeld;
                                const isSold = seat.status === 'sold' || seat.status === 'blocked';

                                let cls =
                                  'bg-slate-100 dark:bg-[#090B14] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-white/15 hover:border-[var(--tikama-primary)]';
                                if (isSold) {
                                  cls = 'bg-rose-500/20 text-rose-400 border-rose-500/30 cursor-not-allowed';
                                } else if (isOtherHeld) {
                                  cls = 'bg-amber-500/25 text-amber-400 border-amber-500/40 cursor-not-allowed';
                                } else if (isSelected) {
                                  cls = 'bg-[var(--tikama-primary)] text-white border-[var(--tikama-primary)]';
                                } else if (isMineHeld) {
                                  cls = 'bg-amber-500/40 text-amber-200 border-amber-400';
                                }

                                return (
                                  <button
                                    key={seat.id}
                                    type="button"
                                    disabled={isSold || isOtherHeld}
                                    onClick={() => toggleSeat(seat)}
                                    title={`${seat.section_name} | صندلی ${seat.seat_code} | ${formatToman(seat.price_toman)}`}
                                    className={`w-9 h-9 rounded-lg border text-[11px] font-data font-semibold transition cursor-pointer ${cls}`}
                                  >
                                    {seat.seat_number}
                                  </button>
                                );
                              })}
                            </div>
                            <span className="w-24 text-[11px] text-slate-500 tabular-nums text-right">
                              {formatNumberFa(rowSeats[0]?.price_toman)} ت
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {selectedSeatIds.length > 0 && !pendingOrder && (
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
                      <div className="text-xs text-slate-500 tabular-nums">
                        قیمت هر بلیت: {formatToman(selectedSession.price_toman)} · ظرفیت آزاد: {formatNumberFa(selectedSession.capacity - selectedSession.sold_count)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="w-9 h-9 rounded-lg border border-slate-300 dark:border-white/15 text-base font-bold cursor-pointer"
                      >
                        -
                      </button>
                      <span className="w-8 text-center font-bold tabular-nums">{formatNumberFa(quantity)}</span>
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                        className="w-9 h-9 rounded-lg border border-slate-300 dark:border-white/15 text-base font-bold cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Reviews Section */}
            <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">دیدگاه مخاطبان ({formatNumberFa(reviews.length)})</h2>
              <form onSubmit={handleAddReview} className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>امتیاز شما:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={() => setReviewRating(n)}
                      className="cursor-pointer"
                    >
                      <Star className={`w-4 h-4 ${n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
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
              {reviews.length > 0 && (
                <div className="space-y-3 pt-2">
                  {reviews.map((r) => (
                    <div key={r.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">{r.author_name}</span>
                        <span className="text-amber-400 tabular-nums">{formatNumberFa(r.rating)} / ۵</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-6">{r.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Left Column: Contiguous Sticky Checkout & Payment Module */}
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

            {/* Order Summary */}
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>تعداد بلیت</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatNumberFa(event.has_seat_map ? selectedSeats.length : quantity)} عدد
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>جمع پایه</span>
                <span className="tabular-nums text-slate-900 dark:text-white">{formatToman(subtotalToman)}</span>
              </div>
              {appliedDiscount && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>تخفیف ({appliedDiscount.code})</span>
                  <span className="tabular-nums">− {formatToman(appliedDiscount.discountToman)}</span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-slate-200 dark:border-white/10 text-sm font-bold text-slate-900 dark:text-white">
                <span>مبلغ قابل پرداخت</span>
                <span className="tabular-nums">{formatToman(finalTotalToman)}</span>
              </div>
            </div>

            {/* Discount Code */}
            {!pendingOrder && (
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

            {/* Step A: Create Order Form */}
            {!pendingOrder ? (
              <form onSubmit={handleCreateOrder} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">نام و نام خانوادگی خریدار</label>
                  <input
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="مثلاً: آرش کاظمی"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">شماره موبایل (ارسال بلیت و پیامک)</label>
                  <input
                    required
                    dir="ltr"
                    value={buyerMobile}
                    onChange={(e) => setBuyerMobile(e.target.value)}
                    placeholder="09123456789"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-data text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">ایمیل (اختیاری)</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder="buyer@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                {/* Multi-channel selector for authorized Reps / Super Admin */}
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
                  disabled={busy || subtotalToman <= 0}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="w-full py-3.5 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'در حال ثبت سفارش...' : 'ثبت سفارش و انتقال به پرداخت'}
                </button>
              </form>
            ) : (
              /* Step B: Transactional Payment Confirmation */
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
                  <span>لغو تراکنش / تست آزادسازی صندلی (پرداخت ناموفق)</span>
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>جلوگیری خودکار از فروش هم‌زمان صندلی و پرداخت تکراری با قفل دیتابیس.</span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
