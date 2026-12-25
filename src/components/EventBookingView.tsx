import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpLeft,
  BadgeCheck,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Film,
  Heart,
  Info,
  Lock,
  MapPin,
  Maximize2,
  Megaphone,
  Navigation,
  Phone,
  Printer,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  Timer,
  UserCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  apiRequest,
  downloadAuthPdf,
  formatNumberFa,
  formatToman,
  normalizeMediaUrl,
  resolveSafeNeshanUrl,
  statusLabelFa,
  toPersianDigits,
} from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import type {
  AuthUser,
  BrandSettings,
  EventAnnouncement,
  EventContentBlock,
  EventItem,
  EventSession,
  HallMapAisle,
  HallSeat,
  IssuedTicket,
  OrderRecord,
  PublicSettings,
  ReviewItem,
  SeatColors,
} from '../types/tikama';
import { CheckoutConfirmationModal } from './CheckoutConfirmationModal';
import { OfficialTicketCard } from './OfficialTicketCard';
import { hasVisibleRichText, RichContentRenderer } from './RichContentRenderer';
import { getSessionTagChipClass } from './admin/SessionTagsEditor';

interface EventBookingViewProps {
  eventSlugOrId: string | number;
  initialSessionId?: number | null;
  brand: BrandSettings;
  user: AuthUser | null;
  seatColors?: SeatColors;
  publicSettings?: PublicSettings | null;
  onBack: () => void;
  onOpenEventSlug?: (slug: string) => void;
  onReplaceEventSlug?: (slug: string, sessionId?: number | null) => void;
  onRequireAuth: (fromReview?: boolean) => void;
  onAuthenticated: (user: AuthUser) => void;
  onOpenCustomerAccount: () => void;
}

const DEFAULT_PRE_PAYMENT_WARNING = 'بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.';

const DEFAULT_SEAT_COLORS: SeatColors = {
  available: '#10B981',
  sold: '#EF4444',
  guest: '#8B5CF6',
  permanent_locked: '#09090B',
};

function renderCustomIcon(iconName: string, className = 'w-4 h-4 shrink-0') {
  switch (iconName) {
    case 'alert':
      return <AlertTriangle className={className} />;
    case 'bell':
      return <Bell className={className} />;
    case 'megaphone':
      return <Megaphone className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    default:
      return <Info className={className} />;
  }
}

function formatCountdownHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const hms = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return toPersianDigits(days > 0 ? `${days} روز و ${hms}` : hms);
}

function parseTehranDateTimeClientMs(dateYmd?: string | null, timeHHmm?: string | null): number | null {
  if (!dateYmd || !timeHHmm) return null;
  const normalizeDigits = (s: string) =>
    String(s)
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .trim();
  const dRaw = normalizeDigits(dateYmd).replace(/\//g, '-');
  const tRaw = normalizeDigits(timeHHmm);
  const dMatch = dRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const tMatch = tRaw.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!dMatch || !tMatch) return null;
  const yyyy = dMatch[1];
  const mm = dMatch[2].padStart(2, '0');
  const dd = dMatch[3].padStart(2, '0');
  const hh = tMatch[1].padStart(2, '0');
  const mi = tMatch[2].padStart(2, '0');
  const ss = (tMatch[3] || '00').padStart(2, '0');
  const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`);
  return Number.isFinite(parsed) ? parsed : null;
}

function getSessionStartMs(s: EventSession | null | undefined): number | null {
  if (!s) return null;
  const serverStartMs = Number(s.availability?.session_start_ms);
  if (Number.isFinite(serverStartMs) && serverStartMs > 0) return serverStartMs;
  return parseTehranDateTimeClientMs(s.session_date, s.start_time);
}

function isSessionStartedAt(s: EventSession | null | undefined, serverNowMs: number): boolean {
  if (!s) return false;
  if (s.availability?.has_started) return true;
  const startMs = getSessionStartMs(s);
  return startMs !== null && serverNowMs >= startMs;
}

function parseSaleStartsAtClientMs(raw?: string | null): number | null {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
  }
  const isoLike = s.replace(' ', 'T');
  const withSec = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(isoLike) ? `${isoLike}:00` : isoLike;
  const ms = Date.parse(`${withSec}+03:30`);
  return Number.isFinite(ms) ? ms : null;
}

function getRemainingMsUntilSale(s: EventSession | null | undefined, serverNowMs: number): number {
  if (!s) return 0;
  const targetFromServer = Number(s.availability?.sale_starts_at_ms);
  if (Number.isFinite(targetFromServer) && targetFromServer > 0) {
    return Math.max(0, targetFromServer - serverNowMs);
  }
  const targetFromIso = parseSaleStartsAtClientMs(s.sale_starts_at);
  if (targetFromIso !== null) {
    return Math.max(0, targetFromIso - serverNowMs);
  }
  if (s.availability?.effective_status === 'scheduled') {
    const remServer = Number(s.availability.remaining_ms);
    if (Number.isFinite(remServer) && remServer > 0) return remServer;
    const secs = Number(s.availability.seconds_until_sale || 0);
    return secs > 0 ? secs * 1000 : 0;
  }
  return 0;
}

function getSecondsUntilSale(s: EventSession | null | undefined, serverNowMs: number): number {
  const remMs = getRemainingMsUntilSale(s, serverNowMs);
  return remMs > 0 ? Math.max(1, Math.ceil(remMs / 1000)) : 0;
}

export const EventBookingView: React.FC<EventBookingViewProps> = ({
  eventSlugOrId,
  initialSessionId,
  brand,
  user,
  seatColors: propSeatColors,
  publicSettings,
  onBack,
  onOpenEventSlug,
  onReplaceEventSlug,
  onRequireAuth,
  onAuthenticated,
  onOpenCustomerAccount,
}) => {
  const [bookingStage, setBookingStage] = useState<'event' | 'seat_selection' | 'tickets_issued'>(
    initialSessionId ? 'seat_selection' : 'event'
  );
  const [event, setEvent] = useState<EventItem | null>(null);
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [announcements, setAnnouncements] = useState<EventAnnouncement[]>([]);
  const [contentBlocks, setContentBlocks] = useState<EventContentBlock[]>([]);
  const [similarEvents, setSimilarEvents] = useState<EventItem[]>([]);
  const [aisles, setAisles] = useState<HallMapAisle[]>([]);
  const [hallLayoutMeta, setHallLayoutMeta] = useState<{
    stage_label: string;
    stage_shape: 'ellipse' | 'rectangle' | 'square' | 'circle';
    stage_x: number | null;
    stage_y: number | null;
    stage_width: number | null;
    stage_height: number | null;
    canvas_width: number;
    canvas_height: number;
  }>({
    stage_label: 'صحنه اجرا / STAGE',
    stage_shape: 'rectangle',
    stage_x: null,
    stage_y: null,
    stage_width: null,
    stage_height: null,
    canvas_width: 960,
    canvas_height: 620,
  });

  const [selectedSession, setSelectedSession] = useState<EventSession | null>(null);
  const [seats, setSeats] = useState<HallSeat[]>([]);
  const [hasSeatMap, setHasSeatMap] = useState<boolean>(true);
  const [seatColors, setSeatColors] = useState<SeatColors>(propSeatColors || DEFAULT_SEAT_COLORS);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [quantity, setQuantity] = useState(1);

  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [gateways, setGateways] = useState<{ id: number; name: string; provider_code: string; adapter_type: string; is_default: number }[]>([]);
  const [paidOrder, setPaidOrder] = useState<OrderRecord | null>(null);
  const [issuedTickets, setIssuedTickets] = useState<IssuedTicket[]>([]);
  const [paymentRef, setPaymentRef] = useState('');
  const [pdfDownloading, setPdfDownloading] = useState<string>('');

  const [mapZoom, setMapZoom] = useState<number>(1);
  const [mapPan, setMapPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedPriceFilter, setSelectedPriceFilter] = useState<number | null>(null);
  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startZoom: number;
    startDist: number;
    startMidX: number;
    startMidY: number;
    moved: boolean;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startZoom: 1,
    startDist: 0,
    startMidX: 0,
    startMidY: 0,
    moved: false,
  });
  const suppressClickRef = useRef<boolean>(false);
  // Monotonic server clock anchor: immune to user changing device clock while page stays open
  const serverClockAnchorRef = useRef<{ serverMs: number; perfMs: number }>({
    serverMs: publicSettings?.serverNowMs
      ? Number(publicSettings.serverNowMs)
      : publicSettings?.serverNowIso
        ? Date.parse(publicSettings.serverNowIso) || Date.now()
        : Date.now(),
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });
  const [serverNowMs, setServerNowMs] = useState<number>(() => serverClockAnchorRef.current.serverMs);
  const [addressCopied, setAddressCopied] = useState<boolean>(false);
  const retryTimersRef = useRef<Map<number, number>>(new Map());
  const refreshingEventRef = useRef<boolean>(false);
  const loadingInFlightRef = useRef<Set<number>>(new Set());

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Review & Favorite
  const [favorited, setFavorited] = useState(false);
  const [reviewText, setReviewText] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewFeedback, setReviewFeedback] = useState('');

  const prePaymentWarningText = publicSettings?.prePaymentWarningText || DEFAULT_PRE_PAYMENT_WARNING;

  useEffect(() => {
    if (propSeatColors) setSeatColors(propSeatColors);
  }, [propSeatColors]);

  const readMonotonicServerNowMs = (): number => {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
    const { serverMs, perfMs } = serverClockAnchorRef.current;
    return serverMs + Math.max(0, perfNow - perfMs);
  };

  const syncServerClock = (serverNowIso?: string | null, explicitMs?: number | null) => {
    const ms =
      typeof explicitMs === 'number' && Number.isFinite(explicitMs) && explicitMs > 0
        ? explicitMs
        : serverNowIso
          ? Date.parse(serverNowIso)
          : NaN;
    if (Number.isFinite(ms) && ms > 0) {
      const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
      serverClockAnchorRef.current = { serverMs: ms, perfMs: perfNow };
      setServerNowMs(ms);
    }
  };

  const loadEventAndSessions = async (preserveSessionId?: number | null) => {
    const [evData, gwData] = await Promise.all([
      apiRequest<{
        server_now_iso?: string;
        server_now_ms?: number;
        redirect_to?: string;
        event: EventItem;
        sessions: EventSession[];
        reviews: ReviewItem[];
        announcements?: EventAnnouncement[];
        contentBlocks?: EventContentBlock[];
        similarEvents?: EventItem[];
        hallMapLayout?: {
          stage_label?: string;
          stage_shape?: 'ellipse' | 'rectangle' | 'square' | 'circle';
          stage_x?: number | null;
          stage_y?: number | null;
          stage_width?: number | null;
          stage_height?: number | null;
          canvas_width?: number;
          canvas_height?: number;
          aisles?: HallMapAisle[];
        } | null;
      }>(`/api/events/${eventSlugOrId}`),
      apiRequest<{ gateways: any[] }>('/api/gateways/active'),
    ]);
    if (evData?.redirect_to) {
      onReplaceEventSlug?.(evData.redirect_to, preserveSessionId || initialSessionId || null);
      return;
    }
    const serverIso =
      evData.server_now_iso ||
      (evData.sessions || []).find((s) => s.availability?.server_now_iso)?.availability?.server_now_iso ||
      publicSettings?.serverNowIso;
    const serverMs =
      evData.server_now_ms ||
      (evData.sessions || []).find((s) => s.availability?.server_now_ms)?.availability?.server_now_ms ||
      publicSettings?.serverNowMs;
    syncServerClock(serverIso, serverMs);
    const effectiveNowMs = readMonotonicServerNowMs();

    const publicOnlySessions = (evData.sessions || []).filter(
      (s) =>
        s.access_status !== 'draft' &&
        s.access_status !== 'reps_only' &&
        !isSessionStartedAt(s, effectiveNowMs)
    );
    loadingInFlightRef.current.clear();

    setEvent(evData.event);
    setSessions(publicOnlySessions);
    setReviews(evData.reviews || []);
    setAnnouncements(evData.announcements || []);
    setContentBlocks(evData.contentBlocks || []);
    setSimilarEvents(evData.similarEvents || []);
    if (evData.hallMapLayout) {
      setAisles(evData.hallMapLayout.aisles || []);
      setHallLayoutMeta({
        stage_label: evData.hallMapLayout.stage_label || 'صحنه اجرا / STAGE',
        stage_shape: (evData.hallMapLayout.stage_shape as any) || 'rectangle',
        stage_x: evData.hallMapLayout.stage_x ?? null,
        stage_y: evData.hallMapLayout.stage_y ?? null,
        stage_width: evData.hallMapLayout.stage_width ?? null,
        stage_height: evData.hallMapLayout.stage_height ?? null,
        canvas_width: Number(evData.hallMapLayout.canvas_width || 960),
        canvas_height: Number(evData.hallMapLayout.canvas_height || 620),
      });
    }
    setGateways(gwData.gateways || []);

    const targetId = preserveSessionId || initialSessionId || null;
    if (targetId) {
      const match = publicOnlySessions.find((s) => s.id === targetId) || null;
      if (match) {
        setSelectedSession(match);
        setBookingStage('seat_selection');
      } else {
        setSelectedSession(null);
        setBookingStage('event');
      }
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    setPaidOrder(null);
    setIssuedTickets([]);
    setBookingStage(initialSessionId ? 'seat_selection' : 'event');
    loadEventAndSessions(initialSessionId)
      .catch((err) => active && setErrorMsg(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [eventSlugOrId, initialSessionId]);

  const refreshSessionSeats = async (sid: number) => {
    const res = await apiRequest<{
      server_now_iso?: string;
      server_now_ms?: number;
      seats: HallSeat[];
      hasSeatMap: boolean;
      aisles?: HallMapAisle[];
      hallMapLayout?: {
        stage_label?: string;
        stage_shape?: 'ellipse' | 'rectangle' | 'square' | 'circle';
        stage_x?: number | null;
        stage_y?: number | null;
        stage_width?: number | null;
        stage_height?: number | null;
        canvas_width?: number;
        canvas_height?: number;
        aisles?: HallMapAisle[];
      };
      availability?: EventSession['availability'];
      seatColors?: SeatColors;
    }>(`/api/sessions/${sid}/seats`);
    syncServerClock(res.server_now_iso || res.availability?.server_now_iso, res.server_now_ms ?? res.availability?.server_now_ms);
    setSeats(res.seats || []);
    setHasSeatMap(Boolean(res.hasSeatMap || (Array.isArray(res.seats) && res.seats.length > 0)));
    if (Array.isArray(res.aisles)) setAisles(res.aisles);
    if (res.hallMapLayout) {
      setHallLayoutMeta({
        stage_label: res.hallMapLayout.stage_label || 'صحنه اجرا / STAGE',
        stage_shape: (res.hallMapLayout.stage_shape as any) || 'rectangle',
        stage_x: res.hallMapLayout.stage_x ?? null,
        stage_y: res.hallMapLayout.stage_y ?? null,
        stage_width: res.hallMapLayout.stage_width ?? null,
        stage_height: res.hallMapLayout.stage_height ?? null,
        canvas_width: Number(res.hallMapLayout.canvas_width || 960),
        canvas_height: Number(res.hallMapLayout.canvas_height || 620),
      });
    }
    if (res.seatColors) setSeatColors(res.seatColors);
    if (res.availability) {
      setSelectedSession((prev) => (prev && prev.id === sid ? { ...prev, availability: res.availability } : prev));
      setSessions((prev) => prev.map((item) => (item.id === sid ? { ...item, availability: res.availability } : item)));
    }
  };

  useEffect(() => {
    if (!selectedSession?.id || bookingStage !== 'seat_selection') return;
    setSelectedSeatIds([]);
    setSelectedPriceFilter(null);
    setQuantity(1);
    setErrorMsg('');
    setInfoMsg('');
    refreshSessionSeats(selectedSession.id).catch((err) => {
      const msg = String(err?.message || '');
      if (msg.includes('آغاز شده است')) {
        setSelectedSession(null);
        setBookingStage('event');
        setSessions((prev) => prev.filter((item) => item.id !== selectedSession.id));
        if (event) {
          window.history.replaceState({}, '', `/shows/${encodeURIComponent(event.slug)}`);
        }
      }
      setErrorMsg(msg);
    });
  }, [selectedSession?.id, bookingStage]);

  const clampPan = (x: number, y: number, zoom: number) => {
    const vp = mapViewportRef.current;
    if (!vp) return { x, y };
    const vpW = vp.clientWidth || 360;
    const vpH = vp.clientHeight || 480;
    const scaledW = hallLayoutMeta.canvas_width * zoom;
    const scaledH = hallLayoutMeta.canvas_height * zoom;
    const minX = scaledW > vpW ? vpW - scaledW - 24 : (vpW - scaledW) / 2;
    const maxX = scaledW > vpW ? 24 : (vpW - scaledW) / 2;
    const minY = scaledH > vpH ? vpH - scaledH - 24 : Math.max(8, (vpH - scaledH) / 2);
    const maxY = scaledH > vpH ? 24 : Math.max(8, (vpH - scaledH) / 2);
    return {
      x: Math.max(minX, Math.min(maxX, x)),
      y: Math.max(minY, Math.min(maxY, y)),
    };
  };

  const fitSeatMap = () => {
    const vp = mapViewportRef.current;
    if (!vp) {
      setMapZoom(1);
      setMapPan({ x: 0, y: 0 });
      return;
    }
    const availW = Math.max(240, vp.clientWidth - 24);
    const availH = Math.max(260, vp.clientHeight - 24);
    const scaleW = availW / hallLayoutMeta.canvas_width;
    const scaleH = availH / hallLayoutMeta.canvas_height;
    const scale = Math.min(1.05, Math.max(0.28, Math.min(scaleW, scaleH)));
    const nextZoom = Number(scale.toFixed(3));
    setMapZoom(nextZoom);
    const centeredX = (vp.clientWidth - hallLayoutMeta.canvas_width * nextZoom) / 2;
    const centeredY = Math.max(10, (vp.clientHeight - hallLayoutMeta.canvas_height * nextZoom) / 2);
    setMapPan({ x: centeredX, y: centeredY });
  };

  const hasCoordinateMapEarly = useMemo(() => {
    return seats.some((s) => Number(s.pos_x || 0) > 0 || Number(s.pos_y || 0) > 0) || aisles.length > 0;
  }, [seats, aisles]);

  // Auto-fit overview on entering seat selection or hall dimensions change
  useEffect(() => {
    if (bookingStage !== 'seat_selection' || !hasSeatMap || !hasCoordinateMapEarly) return;
    const raf = window.requestAnimationFrame(() => fitSeatMap());
    const onResize = () => fitSeatMap();
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [bookingStage, hasSeatMap, hasCoordinateMapEarly, hallLayoutMeta.canvas_width, hallLayoutMeta.canvas_height, seats.length]);

  const visibleSessions = useMemo(
    () =>
      (sessions || []).filter(
        (s) =>
          s.access_status !== 'draft' &&
          s.access_status !== 'reps_only' &&
          !isSessionStartedAt(s, serverNowMs)
      ),
    [sessions, serverNowMs]
  );

  // Sync monotonic server clock on tab focus/visibility return
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadEventAndSessions(selectedSession?.id || null).catch(() => {});
        if (selectedSession?.id && bookingStage === 'seat_selection') {
          refreshSessionSeats(selectedSession.id).catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [eventSlugOrId, selectedSession?.id, bookingStage]);

  // Cleanup any retry timers on unmount
  useEffect(() => {
    return () => {
      retryTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      retryTimersRef.current.clear();
    };
  }, []);

  // Continuous server-synced monotonic tick (250ms):
  // 1) Immediately hides any session whose Asia/Tehran start time is reached.
  // 2) Ticks scheduled sale countdown smoothly and verifies with server at exact zero (never unlocks early).
  useEffect(() => {
    const hasTrackedSessions = sessions.length > 0 || Boolean(selectedSession);
    if (!hasTrackedSessions) return;
    const t = window.setInterval(() => {
      const curNowMs = readMonotonicServerNowMs();
      setServerNowMs(curNowMs);

      // If currently selected session just reached its start time, exit seat selection cleanly
      if (selectedSession && isSessionStartedAt(selectedSession, curNowMs)) {
        setSelectedSeatIds([]);
        setCheckoutModalOpen(false);
        setSelectedSession(null);
        setBookingStage('event');
        setInfoMsg('');
        setErrorMsg('زمان شروع این سانس فرا رسیده و از لیست سانس‌های قابل نمایش حذف شده است.');
        if (event) {
          window.history.replaceState({}, '', `/shows/${encodeURIComponent(event.slug)}`);
        }
        return;
      }

      // Trigger authoritative server re-check when a scheduled countdown hits zero
      const candidates = selectedSession ? [selectedSession, ...visibleSessions] : visibleSessions;
      for (const s of candidates) {
        if (s.availability?.effective_status !== 'scheduled') continue;
        const remMs = getRemainingMsUntilSale(s, curNowMs);
        if (remMs <= 0 && !loadingInFlightRef.current.has(s.id) && !refreshingEventRef.current) {
          loadingInFlightRef.current.add(s.id);
          refreshingEventRef.current = true;
          const sid = s.id;
          Promise.resolve()
            .then(async () => {
              await loadEventAndSessions(selectedSession?.id || null);
              if (selectedSession?.id === sid && bookingStage === 'seat_selection') {
                await refreshSessionSeats(sid);
              }
            })
            .catch(() => {})
            .finally(() => {
              refreshingEventRef.current = false;
              const freshNow = readMonotonicServerNowMs();
              const prevTimer = retryTimersRef.current.get(sid);
              if (prevTimer) window.clearTimeout(prevTimer);
              // Retry shortly if server still hasn't crossed start timestamp (e.g. slight network jitter)
              const timerId = window.setTimeout(() => {
                retryTimersRef.current.delete(sid);
                loadingInFlightRef.current.delete(sid);
              }, 350);
              retryTimersRef.current.set(sid, timerId);
              setServerNowMs(freshNow);
            });
          break;
        }
      }
    }, 250);
    return () => window.clearInterval(t);
  }, [sessions.length, selectedSession?.id, visibleSessions, bookingStage, event]);

  const seatsByRow = useMemo(() => {
    const map = new Map<string, HallSeat[]>();
    for (const s of seats) {
      if (Number(s.seat_number) < 1) continue;
      const list = map.get(s.row_label) || [];
      list.push(s);
      map.set(s.row_label, list);
    }
    return Array.from(map.entries());
  }, [seats]);

  const hasCoordinateMap = useMemo(() => {
    return seats.some((s) => Number(s.pos_x || 0) > 0 || Number(s.pos_y || 0) > 0) || aisles.length > 0;
  }, [seats, aisles]);

  const rowAnchorMap = useMemo(() => {
    const anchors: { key: string; label: string; x: number; y: number }[] = [];
    const seen = new Map<string, { label: string; minX: number; y: number }>();
    for (const s of seats) {
      if (Number(s.seat_number) < 1) continue;
      const key = s.row_id || s.row_label;
      const x = Number(s.pos_x || 0);
      const y = Number(s.pos_y || 0);
      const prev = seen.get(key);
      if (!prev || x < prev.minX) {
        seen.set(key, { label: s.row_label, minX: x, y });
      }
    }
    seen.forEach((v, k) => anchors.push({ key: k, label: v.label, x: v.minX, y: v.y }));
    return anchors;
  }, [seats]);

  const galleryUrls = useMemo(() => {
    if (!event?.gallery_json) return [] as string[];
    try {
      const parsed = JSON.parse(event.gallery_json);
      return Array.isArray(parsed) ? parsed.filter((u) => typeof u === 'string' && u.trim()) : [];
    } catch {
      return [];
    }
  }, [event?.gallery_json]);

  const activeSessionDiscountPercent = useMemo(() => {
    if (!selectedSession) return 0;
    const pct = Number(selectedSession.discount_percent || 0);
    return Number(selectedSession.discount_enabled || 0) === 1 && pct > 0 ? Math.min(100, pct) : 0;
  }, [selectedSession]);

  const priceGroups = useMemo(() => {
    const map = new Map<number, { price: number; availableCount: number; totalCount: number }>();
    for (const s of seats) {
      if (Number(s.seat_number) < 1) continue;
      const st = s.display_status || s.status;
      const price = Math.max(0, Math.round(Number(s.price_toman || 0)));
      if (price <= 0) continue;
      const prev = map.get(price) || { price, availableCount: 0, totalCount: 0 };
      prev.totalCount += 1;
      if (st === 'available') prev.availableCount += 1;
      map.set(price, prev);
    }
    return Array.from(map.values()).sort((a, b) => a.price - b.price);
  }, [seats]);

  const selectedSeats = useMemo(() => seats.filter((s) => selectedSeatIds.includes(s.id)), [seats, selectedSeatIds]);

  const subtotalToman = useMemo(() => {
    if (!selectedSession) return 0;
    if (hasSeatMap) return selectedSeats.reduce((sum, s) => sum + Number(s.price_toman || 0), 0);
    return Number(selectedSession.price_toman || 0) * quantity;
  }, [selectedSession, hasSeatMap, selectedSeats, quantity]);

  const discountedSubtotalToman = useMemo(() => {
    if (activeSessionDiscountPercent <= 0) return subtotalToman;
    return Math.max(0, subtotalToman - Math.round((subtotalToman * activeSessionDiscountPercent) / 100));
  }, [subtotalToman, activeSessionDiscountPercent]);

  const sessionAvail = selectedSession?.availability;
  const saleRemainingMs = getRemainingMsUntilSale(selectedSession, serverNowMs);
  const saleCountdown = getSecondsUntilSale(selectedSession, serverNowMs);
  const selectedSessionStarted = isSessionStartedAt(selectedSession, serverNowMs);
  const canPurchaseSession =
    !selectedSessionStarted &&
    saleRemainingMs <= 0 &&
    (sessionAvail ? Boolean(sessionAvail.can_buy) : selectedSession?.status === 'on_sale');

  const neshanNavUrl = useMemo(() => (event ? resolveSafeNeshanUrl(event) : ''), [event]);
  const venueGeoLine = useMemo(() => {
    if (!event) return '';
    return [
      event.province ? `استان ${event.province}` : '',
      event.city ? `شهر ${event.city}` : '',
      event.district ? `منطقه ${event.district}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }, [event]);

  const handleCopyAddress = async () => {
    if (!event) return;
    const textToCopy = [venueGeoLine, event.address].filter(Boolean).join('، ') || event.venue_name;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setAddressCopied(true);
      window.setTimeout(() => setAddressCopied(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setAddressCopied(true);
      window.setTimeout(() => setAddressCopied(false), 2500);
    }
  };

  function enterSessionSeatSelection(session: EventSession) {
    const curNowMs = readMonotonicServerNowMs();
    if (isSessionStartedAt(session, curNowMs)) {
      setErrorMsg('زمان شروع این سانس فرا رسیده و دیگر قابل انتخاب نیست.');
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      return;
    }
    if (getRemainingMsUntilSale(session, curNowMs) > 0 || session.availability?.effective_status === 'scheduled') {
      return;
    }
    setSelectedSeatIds([]);
    setSelectedSession(session);
    setBookingStage('seat_selection');
    if (event) {
      window.history.pushState({}, '', `/shows/${encodeURIComponent(event.slug)}/session/${session.id}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function backToEventDetails() {
    setSelectedSeatIds([]);
    setBookingStage('event');
    setCheckoutModalOpen(false);
    if (event) {
      window.history.pushState({}, '', `/shows/${encodeURIComponent(event.slug)}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleSeat(seat: HallSeat) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (!canPurchaseSession || !selectedSession) return;
    const st = seat.display_status || seat.status;
    if (st === 'permanent_locked' || st === 'sold' || st === 'blocked' || st === 'guest') return;
    if (selectedPriceFilter !== null && Math.round(Number(seat.price_toman || 0)) !== selectedPriceFilter) return;

    setErrorMsg('');
    const alreadySelected = selectedSeatIds.includes(seat.id);
    if (alreadySelected) {
      setSelectedSeatIds((prev) => prev.filter((id) => id !== seat.id));
    } else {
      if (selectedSeatIds.length >= 10) {
        setErrorMsg('حداکثر ۱۰ صندلی در هر سفارش قابل انتخاب است.');
        return;
      }
      setSelectedSeatIds((prev) => [...prev, seat.id]);
    }
  }

  function handleContinueReservation() {
    if (!selectedSession || !canPurchaseSession) return;
    if (hasSeatMap && selectedSeatIds.length === 0) return;
    setErrorMsg('');
    setCheckoutModalOpen(true);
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

  const hasVisibleGuest = seats.some((s) => s.display_status === 'guest');

  const applyZoomAroundCenter = (targetZoom: number) => {
    const nextZoom = Math.max(0.28, Math.min(2.6, +targetZoom.toFixed(3)));
    const vp = mapViewportRef.current;
    if (!vp) {
      setMapZoom(nextZoom);
      return;
    }
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const ratio = nextZoom / (mapZoom || 1);
    const nextX = cx - (cx - mapPan.x) * ratio;
    const nextY = cy - (cy - mapPan.y) * ratio;
    setMapZoom(nextZoom);
    setMapPan(clampPan(nextX, nextY, nextZoom));
  };

  const handleMapTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const rect = e.currentTarget.getBoundingClientRect();
      gestureRef.current = {
        mode: 'pinch',
        startX: 0,
        startY: 0,
        startPanX: mapPan.x,
        startPanY: mapPan.y,
        startZoom: mapZoom,
        startDist: Math.hypot(dx, dy) || 1,
        startMidX: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
        startMidY: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
        moved: true,
      };
      suppressClickRef.current = true;
    } else if (e.touches.length === 1) {
      gestureRef.current = {
        mode: 'pan',
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startPanX: mapPan.x,
        startPanY: mapPan.y,
        startZoom: mapZoom,
        startDist: 0,
        startMidX: 0,
        startMidY: 0,
        moved: false,
      };
    }
  };

  const handleMapTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.mode === 'pinch' && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy) || 1;
      const nextZoom = Math.max(0.28, Math.min(2.6, g.startZoom * (dist / g.startDist)));
      const ratio = nextZoom / (g.startZoom || 1);
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
      const nextX = midX - (g.startMidX - g.startPanX) * ratio;
      const nextY = midY - (g.startMidY - g.startPanY) * ratio;
      setMapZoom(nextZoom);
      setMapPan(clampPan(nextX, nextY, nextZoom));
    } else if (g.mode === 'pan' && e.touches.length === 1) {
      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;
      if (Math.hypot(dx, dy) > 8) {
        g.moved = true;
        suppressClickRef.current = true;
        setMapPan(clampPan(g.startPanX + dx, g.startPanY + dy, mapZoom));
      }
    }
  };

  const handleMapTouchEnd = () => {
    const wasMoved = gestureRef.current.moved;
    gestureRef.current.mode = 'none';
    gestureRef.current.moved = false;
    if (wasMoved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    } else {
      suppressClickRef.current = false;
    }
  };

  const handleMapMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    gestureRef.current = {
      mode: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      startPanX: mapPan.x,
      startPanY: mapPan.y,
      startZoom: mapZoom,
      startDist: 0,
      startMidX: 0,
      startMidY: 0,
      moved: false,
    };
  };

  const handleMapMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.mode !== 'pan') return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.hypot(dx, dy) > 6) {
      g.moved = true;
      suppressClickRef.current = true;
      setMapPan(clampPan(g.startPanX + dx, g.startPanY + dy, mapZoom));
    }
  };

  const handleMapMouseUp = () => {
    const wasMoved = gestureRef.current.moved;
    gestureRef.current.mode = 'none';
    gestureRef.current.moved = false;
    if (wasMoved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    } else {
      suppressClickRef.current = false;
    }
  };

  // =========================================================================
  // STAGE 3: VERIFIED DIGITAL TICKETS ISSUED VIEW
  // =========================================================================
  if (bookingStage === 'tickets_issued' && paidOrder && issuedTickets.length > 0) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-10 py-10 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={backToEventDetails}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به صفحه رویداد</span>
          </button>
          <button
            type="button"
            onClick={onOpenCustomerAccount}
            style={{ backgroundColor: 'var(--tikama-primary)' }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white hover:opacity-95 transition cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            <span>مشاهده در حساب کاربری (بلیت‌های من)</span>
          </button>
        </div>

        <section className="p-6 sm:p-8 rounded-2xl bg-emerald-500/5 border border-emerald-500/30 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-base font-extrabold">
                <CheckCircle2 className="w-5 h-5" />
                <span>پرداخت تأیید و بلیت‌های رسمی شما صادر شد</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-data">
                شماره بلیت: <strong className="tracking-widest" dir="ltr">{toPersianDigits(paidOrder.ticket_number || issuedTickets[0]?.ticket_number || issuedTickets[0]?.ticket_code)}</strong> · کد پیگیری پرداخت:{' '}
                <strong>{toPersianDigits(paymentRef || paidOrder.payment_ref)}</strong> · مبلغ پرداخت‌شده:{' '}
                <strong>{formatToman(paidOrder.total_toman)}</strong>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تمام بلیت‌ها در یک فایل PDF واحد ({formatNumberFa(issuedTickets.length)} صفحه) آماده دانلود و در حساب کاربری شما (شماره {toPersianDigits(paidOrder.buyer_mobile)}) ذخیره شده‌اند.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={pdfDownloading === 'order'}
                onClick={async () => {
                  setPdfDownloading('order');
                  try {
                    const sharedNum = paidOrder.ticket_number || issuedTickets[0]?.ticket_number || paidOrder.order_number;
                    await downloadAuthPdf(
                      `/api/orders/${encodeURIComponent(paidOrder.order_number)}/tickets.pdf`,
                      `TIKAMA-${sharedNum}.pdf`
                    );
                  } catch (err: any) {
                    setErrorMsg(err.message);
                  } finally {
                    setPdfDownloading('');
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>
                  {pdfDownloading === 'order'
                    ? 'در حال تولید PDF...'
                    : issuedTickets.length > 1
                      ? `دانلود فایل PDF بلیت‌های سفارش (${formatNumberFa(issuedTickets.length)} صفحه)`
                      : 'دانلود PDF رسمی بلیت'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ</span>
              </button>
            </div>
          </div>

          <div className="space-y-6">
            {issuedTickets.map((t, idx) => {
              const sharedNum = t.ticket_number || paidOrder.ticket_number || t.ticket_code;
              const enrichedTicket: IssuedTicket = {
                ...t,
                ticket_number: sharedNum,
                event_title: t.event_title || event.title,
                poster_image: t.poster_image || event.poster_image || event.cover_image,
                cover_image: t.cover_image || event.cover_image,
                venue_name: t.venue_name || event.venue_name,
                complex_name: t.complex_name ?? event.complex_name,
                province: t.province ?? event.province,
                district: t.district ?? event.district,
                city: t.city || event.city,
                address: t.address || event.address,
                venue_phone: t.venue_phone ?? event.venue_phone,
                pre_show_notice_html: t.pre_show_notice_html ?? event.pre_show_notice_html,
                pre_show_notice_style_json: t.pre_show_notice_style_json ?? event.pre_show_notice_style_json,
                session_title: t.session_title || selectedSession?.title,
                session_date: t.session_date || selectedSession?.session_date,
                jalali_date: t.jalali_date || selectedSession?.jalali_date,
                start_time: t.start_time || selectedSession?.start_time,
                order_number: t.order_number || paidOrder.order_number,
                sale_type: t.sale_type || (hasSeatMap ? 'seated' : 'capacity'),
              };
              return (
                <div key={t.id} className="space-y-2">
                  {issuedTickets.length > 1 && (
                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 px-1">
                      <span>
                        بلیت {formatNumberFa(idx + 1)} از {formatNumberFa(issuedTickets.length)}
                        {hasSeatMap ? ` — ${t.section_name} (${t.seat_label})` : ''}
                      </span>
                      <span className="font-data text-slate-400">شماره بلیت: {toPersianDigits(sharedNum)}</span>
                    </div>
                  )}
                  <div className="max-w-[820px] mx-auto">
                    <OfficialTicketCard
                      ticket={enrichedTicket}
                      brand={brand}
                      onPrint={() => window.print()}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: DEDICATED SESSION SEAT-SELECTION SCREEN + STICKY BOTTOM BAR
  // =========================================================================
  if (bookingStage === 'seat_selection' && selectedSession) {
    const selectedCount = hasSeatMap ? selectedSeatIds.length : quantity;
    const canContinue = canPurchaseSession && selectedCount > 0;

    return (
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 pt-6 pb-32 space-y-6">
        {/* Top Session Context Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-white/10">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={backToEventDetails}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>بازگشت به جزئیات رویداد و تغییر سانس</span>
            </button>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">{event.title}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-data">
              {(() => {
                const dp = formatJalaliWeekdayDate(selectedSession.session_date, selectedSession.jalali_date);
                return (
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <Calendar className="w-3.5 h-3.5 text-[var(--tikama-primary)]" />
                    {dp.weekdayFa ? `${dp.weekdayFa}، ` : ''}
                    {dp.shortDateFa} · ساعت {toPersianDigits(selectedSession.start_time)}
                  </span>
                );
              })()}
              {Array.isArray(selectedSession.tags) &&
                selectedSession.tags
                  .filter((t) => t && t.label && t.label.trim())
                  .map((tag, tidx) => (
                    <span
                      key={tag.id || `${selectedSession.id}-h-${tidx}`}
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${getSessionTagChipClass(tag.color)}`}
                    >
                      {toPersianDigits(tag.label.trim())}
                    </span>
                  ))}
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[var(--tikama-primary)]" />
                {[event.venue_name, event.complex_name, event.city].filter(Boolean).join(' · ')}
              </span>
              {neshanNavUrl && (
                <a
                  href={neshanNavUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--tikama-primary)] hover:underline font-bold"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>مسیریابی با نشان</span>
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {visibleSessions.length > 1 && (
              <select
                aria-label="تغییر سریع سانس"
                value={selectedSession.id}
                onChange={(e) => {
                  const found = visibleSessions.find((s) => s.id === Number(e.target.value));
                  if (found) enterSessionSeatSelection(found);
                }}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-800 dark:text-slate-100 font-data"
              >
                {visibleSessions.map((s) => {
                  const dp = formatJalaliWeekdayDate(s.session_date, s.jalali_date);
                  const firstTags = Array.isArray(s.tags)
                    ? s.tags
                        .map((t) => (t?.label || '').trim())
                        .filter(Boolean)
                        .slice(0, 2)
                        .join(' · ')
                    : '';
                  const optRemMs = getRemainingMsUntilSale(s, serverNowMs);
                  const optScheduled = s.availability?.effective_status === 'scheduled' || optRemMs > 0;
                  return (
                    <option key={s.id} value={s.id} disabled={optScheduled && s.id !== selectedSession.id}>
                      {dp.weekdayFa ? `${dp.weekdayFa}، ` : ''}
                      {dp.shortDateFa} — ساعت {toPersianDigits(s.start_time)}
                      {firstTags ? ` (${toPersianDigits(firstTags)})` : ''}
                      {optScheduled ? ' [هنوز شروع نشده]' : ''}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
        </div>

        {/* Status Feedback */}
        {errorMsg && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-semibold text-rose-600 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {infoMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Scheduled / Paused / Sold-Out / Cutoff Lock Banner */}
        {sessionAvail && !sessionAvail.can_buy && (
          <div
            className={`p-5 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 ${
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
                    ? 'با پایان شمارش معکوس هماهنگ با ساعت سرور، انتخاب صندلی به‌صورت خودکار فعال می‌شود.'
                    : 'در صورت آزاد شدن صندلی یا باز شدن ظرفیت، امکان خرید مجدد فراهم می‌شود.'}
                </p>
              </div>
            </div>
            {sessionAvail.effective_status === 'scheduled' && saleCountdown > 0 && (
              <div className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-sky-500/30 text-center shrink-0">
                <div className="text-[10px] text-slate-400">زمان باقی‌مانده تا شروع فروش</div>
                <div className="text-base font-black font-data tabular-nums text-sky-600 dark:text-sky-400" dir="ltr">
                  {formatCountdownHms(saleCountdown)}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Full-Width Hall Map OR Capacity Quantity Selector */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-6">
          {hasSeatMap ? (
            <>
              {/* 4-Status Legend */}
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-xs text-slate-700 dark:text-slate-300 pb-4 border-b border-slate-200 dark:border-white/10">
                <span className="inline-flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.available }} />
                  آزاد
                </span>
                <span className="inline-flex items-center gap-2 font-semibold">
                  <span className="w-3.5 h-3.5 rounded bg-[var(--tikama-primary)] ring-2 ring-[var(--tikama-primary)]/30" />
                  انتخاب‌شده توسط شما
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.sold }} />
                  فروخته‌شده
                </span>
                <span className="inline-flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                  <span
                    className="w-3.5 h-3.5 rounded border border-zinc-500 inline-flex items-center justify-center"
                    style={{ backgroundColor: '#09090B' }}
                  />
                  قفل دائمی (غیرقابل انتخاب)
                </span>
                {hasVisibleGuest && (
                  <span className="inline-flex items-center gap-2">
                    <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.guest }} />
                    مهمان
                  </span>
                )}
              </div>

              {/* Interactive Price Grouping & Filtering Bar */}
              {priceGroups.length > 0 && (
                <div className="space-y-2 pb-4 border-b border-slate-200 dark:border-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      فیلتر بر اساس قیمت صندلی
                      {activeSessionDiscountPercent > 0 && (
                        <span className="mr-2 px-2 py-0.5 rounded-md text-[11px] font-black text-white" style={{ backgroundColor: 'var(--tikama-primary)' }}>
                          {toPersianDigits(activeSessionDiscountPercent)}٪ تخفیف سانس
                        </span>
                      )}
                    </span>
                    {selectedPriceFilter !== null && (
                      <button
                        type="button"
                        onClick={() => setSelectedPriceFilter(null)}
                        className="text-xs font-bold text-[var(--tikama-primary)] hover:underline cursor-pointer"
                      >
                        نمایش همه صندلی‌ها
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPriceFilter(null)}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        selectedPriceFilter === null
                          ? 'bg-[var(--tikama-primary)] text-white border-[var(--tikama-primary)] shadow-xs'
                          : 'bg-slate-50 dark:bg-[#090B14] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-[var(--tikama-primary)]'
                      }`}
                    >
                      نمایش همه ({formatNumberFa(seats.filter((s) => (s.display_status || s.status) === 'available').length)} آزاد)
                    </button>
                    {priceGroups.map((grp) => {
                      const active = selectedPriceFilter === grp.price;
                      const discounted = activeSessionDiscountPercent > 0
                        ? Math.max(0, grp.price - Math.round((grp.price * activeSessionDiscountPercent) / 100))
                        : grp.price;
                      return (
                        <button
                          key={grp.price}
                          type="button"
                          onClick={() => setSelectedPriceFilter(active ? null : grp.price)}
                          className={`px-3 py-2 rounded-xl border text-xs transition cursor-pointer flex items-center gap-2 ${
                            active
                              ? 'bg-[var(--tikama-primary)]/12 border-2 border-[var(--tikama-primary)] text-slate-900 dark:text-white'
                              : 'bg-slate-50 dark:bg-[#090B14] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-[var(--tikama-primary)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-data">
                            {activeSessionDiscountPercent > 0 ? (
                              <>
                                <span className="line-through text-slate-400 text-[11px]">{formatNumberFa(grp.price)}</span>
                                <span className="font-black text-[var(--tikama-primary)]">{formatToman(discounted)}</span>
                                <span className="px-1.5 py-0.5 rounded bg-[var(--tikama-primary)] text-white text-[10px] font-black">
                                  {toPersianDigits(activeSessionDiscountPercent)}٪
                                </span>
                              </>
                            ) : (
                              <span className="font-black">{formatToman(grp.price)}</span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-data">
                            ({formatNumberFa(grp.availableCount)} آزاد)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {hasCoordinateMap ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      در موبایل با دو انگشت بزرگ‌نمایی (Pinch) و با کشیدن نقشه را جابه‌جا کنید.
                    </span>
                    <div className="flex items-center gap-1 border border-slate-200 dark:border-white/10 rounded-lg px-1.5 py-1 bg-slate-50 dark:bg-[#090B10]">
                      <button
                        type="button"
                        onClick={() => applyZoomAroundCenter(mapZoom - 0.18)}
                        title="کوچک‌نمایی"
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-bold font-data w-11 text-center text-slate-600 dark:text-slate-300 tabular-nums">
                        {toPersianDigits(Math.round(mapZoom * 100))}٪
                      </span>
                      <button
                        type="button"
                        onClick={() => applyZoomAroundCenter(mapZoom + 0.18)}
                        title="بزرگ‌نمایی"
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={fitSeatMap}
                        title="تناسب کامل با صفحه"
                        className="p-1.5 border-r border-slate-200 dark:border-white/10 text-amber-500 cursor-pointer"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={mapViewportRef}
                    onTouchStart={handleMapTouchStart}
                    onTouchMove={handleMapTouchMove}
                    onTouchEnd={handleMapTouchEnd}
                    onTouchCancel={handleMapTouchEnd}
                    onMouseDown={handleMapMouseDown}
                    onMouseMove={handleMapMouseMove}
                    onMouseUp={handleMapMouseUp}
                    onMouseLeave={handleMapMouseUp}
                    className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-950 select-none cursor-grab active:cursor-grabbing"
                    style={{ height: 'min(66vh, 580px)', minHeight: 340, touchAction: 'none' }}
                  >
                    <div
                      className="absolute top-0 left-0 origin-top-left"
                      style={{
                        width: hallLayoutMeta.canvas_width,
                        height: hallLayoutMeta.canvas_height,
                        transform: `translate3d(${mapPan.x}px, ${mapPan.y}px, 0) scale(${mapZoom})`,
                        willChange: 'transform',
                      }}
                    >
                      {(() => {
                        const shape = hallLayoutMeta.stage_shape || 'rectangle';
                        const cw = hallLayoutMeta.canvas_width || 960;
                        const defW = shape === 'square' || shape === 'circle' ? 140 : 300;
                        const defH = shape === 'square' || shape === 'circle' ? 140 : 44;
                        const sw = hallLayoutMeta.stage_width != null && hallLayoutMeta.stage_width > 0 ? hallLayoutMeta.stage_width : defW;
                        const sh =
                          shape === 'square' || shape === 'circle'
                            ? sw
                            : hallLayoutMeta.stage_height != null && hallLayoutMeta.stage_height > 0
                              ? hallLayoutMeta.stage_height
                              : defH;
                        const sx = hallLayoutMeta.stage_x != null ? hallLayoutMeta.stage_x : Math.round((cw - sw) / 2);
                        const sy = hallLayoutMeta.stage_y != null ? hallLayoutMeta.stage_y : 12;
                        const radius =
                          shape === 'circle'
                            ? '9999px'
                            : shape === 'ellipse'
                              ? '50% / 50%'
                              : shape === 'square'
                                ? '16px'
                                : '10px 10px 28px 28px';
                        return (
                          <div
                            className="absolute bg-amber-500/20 border-2 border-amber-500/50 text-amber-200 font-extrabold text-xs flex items-center justify-center text-center px-3 pointer-events-none select-none shadow-md"
                            style={{
                              left: sx,
                              top: sy,
                              width: sw,
                              height: sh,
                              borderRadius: radius,
                            }}
                          >
                            <span className="leading-snug">{hallLayoutMeta.stage_label}</span>
                          </div>
                        );
                      })()}

                      {/* Independent Aisles */}
                      {aisles.map((a) => (
                        <div
                          key={a.id}
                          className="absolute rounded-xl bg-slate-800/35 border border-dashed border-slate-600/50 flex items-center justify-center pointer-events-none select-none"
                          style={{ left: a.x, top: a.y, width: a.width, height: a.height }}
                        >
                          <span
                            className="text-[10px] font-bold text-slate-400 whitespace-nowrap"
                            style={{ transform: a.orientation === 'vertical' ? 'rotate(-90deg)' : 'none' }}
                          >
                            {a.label || 'راهرو'}
                          </span>
                        </div>
                      ))}

                      {/* Row Labels */}
                      {rowAnchorMap.map((ra) => (
                        <div
                          key={ra.key}
                          className="absolute -translate-x-full px-2 py-0.5 text-[11px] font-extrabold text-slate-300 whitespace-nowrap pointer-events-none"
                          style={{ left: Math.max(58, ra.x - 10), top: ra.y + 4 }}
                        >
                          {toPersianDigits(ra.label)}
                        </div>
                      ))}

                      {/* Seats */}
                      {seats
                        .filter((s) => Number(s.seat_number) >= 1)
                        .map((seat) => {
                          const st = seat.display_status || seat.status;
                          const isPermLocked = st === 'permanent_locked';
                          const isSelected = selectedSeatIds.includes(seat.id);
                          const isFilteredOut =
                            selectedPriceFilter !== null && Math.round(Number(seat.price_toman || 0)) !== selectedPriceFilter;
                          const isUnavailable =
                            !canPurchaseSession ||
                            isPermLocked ||
                            isFilteredOut ||
                            st === 'sold' ||
                            st === 'blocked' ||
                            st === 'guest';

                          let bg = seatColors.available;
                          if (isPermLocked) bg = '#09090B';
                          else if (isSelected) bg = 'var(--tikama-primary)';
                          else if (st === 'guest') bg = seatColors.guest;
                          else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                          const size = Math.max(26, Number(seat.seat_size || 28));
                          return (
                            <button
                              key={seat.id}
                              type="button"
                              disabled={isUnavailable}
                              onClick={() => toggleSeat(seat)}
                              title={
                                isPermLocked
                                  ? `${seat.section_name} | ردیف ${toPersianDigits(seat.row_label)} | صندلی ${toPersianDigits(seat.seat_number)} | قفل دائمی — غیرقابل انتخاب`
                                  : `${seat.section_name} | ردیف ${toPersianDigits(seat.row_label)} | صندلی ${toPersianDigits(seat.seat_number)} | ${formatToman(seat.price_toman)}`
                              }
                              style={{
                                left: Number(seat.pos_x || 0),
                                top: Number(seat.pos_y || 0),
                                width: size,
                                height: size,
                                transform: seat.rotation ? `rotate(${seat.rotation}deg)` : undefined,
                                backgroundColor: bg,
                              }}
                              className={`absolute rounded-lg text-[10px] font-data font-bold text-white flex items-center justify-center transition ${
                                isSelected ? 'ring-2 ring-white scale-110 z-20 shadow-lg' : 'z-10'
                              } ${
                                isFilteredOut
                                  ? 'opacity-20 cursor-not-allowed grayscale'
                                  : isPermLocked
                                    ? 'border border-zinc-600 opacity-100 cursor-not-allowed'
                                    : isUnavailable
                                      ? 'opacity-50 cursor-not-allowed'
                                      : 'cursor-pointer hover:scale-110'
                              }`}
                            >
                              {isPermLocked ? <Lock className="w-3 h-3 text-zinc-400" /> : toPersianDigits(seat.seat_number)}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="mx-auto max-w-md py-2.5 text-center rounded-b-3xl border-b-2 border-[var(--tikama-primary)] bg-slate-100 dark:bg-[#090B14] text-xs font-semibold text-slate-600 dark:text-slate-300 tracking-wide">
                    {hallLayoutMeta.stage_label || 'صحنه اجرا / STAGE'}
                  </div>
                  <div className="overflow-x-auto pb-2">
                    <div className="min-w-[540px] space-y-2.5">
                      {seatsByRow.map(([rowLabel, rowSeats]) => (
                        <div key={rowLabel} className="flex items-center justify-center gap-2">
                          <span className="w-28 text-left text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            ردیف {toPersianDigits(rowLabel)} · {rowSeats[0]?.section_name.split(' ')[0]}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {rowSeats.map((seat) => {
                              const st = seat.display_status || seat.status;
                              const isPermLocked = st === 'permanent_locked';
                              const isSelected = selectedSeatIds.includes(seat.id);
                              const isFilteredOut =
                                selectedPriceFilter !== null && Math.round(Number(seat.price_toman || 0)) !== selectedPriceFilter;
                              const isUnavailable =
                                !canPurchaseSession ||
                                isPermLocked ||
                                isFilteredOut ||
                                st === 'sold' ||
                                st === 'blocked' ||
                                st === 'guest';

                              let bg = seatColors.available;
                              if (isPermLocked) bg = '#09090B';
                              else if (isSelected) bg = 'var(--tikama-primary)';
                              else if (st === 'guest') bg = seatColors.guest;
                              else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                              return (
                                <button
                                  key={seat.id}
                                  type="button"
                                  disabled={isUnavailable}
                                  onClick={() => toggleSeat(seat)}
                                  title={
                                    isPermLocked
                                      ? `${seat.section_name} | صندلی ${toPersianDigits(seat.seat_code)} | قفل دائمی — غیرقابل انتخاب`
                                      : `${seat.section_name} | صندلی ${toPersianDigits(seat.seat_code)} | ${formatToman(seat.price_toman)}`
                                  }
                                  style={{ backgroundColor: bg }}
                                  className={`w-9 h-9 rounded-lg text-[11px] font-data font-bold text-white flex items-center justify-center transition ${
                                    isSelected ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105' : ''
                                  } ${
                                    isFilteredOut
                                      ? 'opacity-20 cursor-not-allowed grayscale'
                                      : isPermLocked
                                        ? 'border border-zinc-600 opacity-100 cursor-not-allowed'
                                        : isUnavailable
                                          ? 'opacity-55 cursor-not-allowed'
                                          : 'cursor-pointer hover:opacity-90'
                                  }`}
                                >
                                  {isPermLocked ? <Lock className="w-3.5 h-3.5 text-zinc-400" /> : toPersianDigits(seat.seat_number)}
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
                </div>
              )}
            </>
          ) : (
            <div className="max-w-xl mx-auto py-6 space-y-5">
              <div className="text-center space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">انتخاب تعداد بلیت ورودی آزاد</h2>
                <p className="text-xs text-slate-500">این سانس بدون شماره صندلی بوده و ورود بر اساس ظرفیت کل انجام می‌شود.</p>
              </div>
              <div className="flex items-center justify-between p-5 rounded-2xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">تعداد بلیت</div>
                  <div className="text-xs text-slate-500 font-data mt-1">
                    قیمت هر بلیت: {formatToman(selectedSession.price_toman)} · ظرفیت باقی‌مانده:{' '}
                    {formatNumberFa(sessionAvail ? sessionAvail.remaining_capacity : selectedSession.capacity - selectedSession.sold_count)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={!canPurchaseSession || quantity <= 0}
                    onClick={() => setQuantity((q) => Math.max(0, q - 1))}
                    className="w-10 h-10 rounded-xl border border-slate-300 dark:border-white/15 text-lg font-bold cursor-pointer disabled:opacity-40"
                  >
                    -
                  </button>
                  <span className="w-10 text-center text-base font-extrabold font-data">{formatNumberFa(quantity)}</span>
                  <button
                    type="button"
                    disabled={!canPurchaseSession || quantity >= 10}
                    onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                    className="w-10 h-10 rounded-xl border border-slate-300 dark:border-white/15 text-lg font-bold cursor-pointer disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Sticky Bottom Reservation Bar (Always visible, never overlaps seats thanks to pb-32) */}
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0C1018]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/[0.12] shadow-[0_-8px_30px_rgba(0,0,0,0.28)]">
          <div className="mx-auto max-w-[1360px] px-3.5 sm:px-6 lg:px-10 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 sm:gap-8 min-w-0">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {hasSeatMap ? 'صندلی‌های انتخاب‌شده' : 'تعداد بلیت'}
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-data flex items-center gap-2 truncate">
                  <span>
                    {selectedCount > 0
                      ? `${formatNumberFa(selectedCount)} ${hasSeatMap ? 'صندلی' : 'بلیت'}`
                      : 'صندلی انتخاب نشده'}
                  </span>
                  {hasSeatMap && selectedSeats.length > 0 && (
                    <span className="hidden sm:inline text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                      ({selectedSeats.map((s) => toPersianDigits(s.seat_code)).join('، ')})
                    </span>
                  )}
                </div>
              </div>

              <div className="h-8 w-px bg-slate-200 dark:bg-white/10 shrink-0" />

              <div className="shrink-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeSessionDiscountPercent > 0 ? `مبلغ کل (با ${toPersianDigits(activeSessionDiscountPercent)}٪ تخفیف)` : 'مبلغ کل'}
                </div>
                <div className="text-xs sm:text-base font-extrabold font-data text-[var(--tikama-primary)] flex items-center gap-2">
                  {activeSessionDiscountPercent > 0 && subtotalToman > 0 && (
                    <span className="line-through text-slate-400 text-[11px] font-semibold">{formatNumberFa(subtotalToman)}</span>
                  )}
                  <span>{formatToman(discountedSubtotalToman)}</span>
                </div>
              </div>

            </div>

            <button
              type="button"
              disabled={!canContinue}
              onClick={handleContinueReservation}
              style={canContinue ? { backgroundColor: 'var(--tikama-button)' } : undefined}
              className={`px-4 sm:px-8 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-bold text-white transition inline-flex items-center gap-2 shrink-0 whitespace-nowrap ${
                canContinue
                  ? 'hover:opacity-95 cursor-pointer shadow-lg shadow-[#3B6BFF]/25'
                  : 'bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
              }`}
            >
              <span>
                {!canPurchaseSession && saleCountdown > 0
                  ? `آغاز فروش: ${formatCountdownHms(saleCountdown)}`
                  : !canPurchaseSession
                    ? 'فروش این سانس فعال نیست'
                    : 'ادامه رزرو'}
              </span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Purchase Confirmation & OTP Verification Modal */}
        <CheckoutConfirmationModal
          isOpen={checkoutModalOpen}
          event={event}
          session={selectedSession}
          hasSeatMap={hasSeatMap}
          selectedSeats={selectedSeats}
          quantity={quantity}
          user={user}
          gateways={gateways}
          prePaymentWarningText={prePaymentWarningText}
          onClose={() => setCheckoutModalOpen(false)}
          onAuthenticated={onAuthenticated}
          onOrderPaid={({ order, tickets, refId }) => {
            setPaidOrder(order);
            setIssuedTickets(tickets);
            setPaymentRef(refId);
            setSelectedSeatIds([]);
            setBookingStage('tickets_issued');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onPaymentFailed={(msg) => {
            setErrorMsg(msg);
            setInfoMsg('');
            setSelectedSeatIds([]);
            refreshSessionSeats(selectedSession.id).catch(() => {});
          }}
          onSeatConflict={() => {
            setSelectedSeatIds([]);
            refreshSessionSeats(selectedSession.id).catch(() => {});
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // STAGE 1: EVENT DETAILS + SESSION SELECTION CARDS
  // =========================================================================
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

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* 1. Poster + 2. Event Title & Short Summary (Exact natural poster ratio, strictly summary only) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        <div className="lg:col-span-4 rounded-2xl overflow-hidden bg-slate-100 dark:bg-[#121620] border border-slate-200 dark:border-white/10 shadow-xs">
          <div className="relative flex items-center justify-center bg-slate-900/5 dark:bg-[#0B0E17] overflow-hidden">
            {(event.poster_image || event.cover_image) ? (
              <img
                src={normalizeMediaUrl(event.poster_image || event.cover_image)}
                alt={event.title}
                referrerPolicy="no-referrer"
                className="w-full h-auto max-h-[560px] object-contain"
              />
            ) : (
              <div className="w-full aspect-[3/4] flex items-center justify-center text-slate-400">
                <Ticket className="w-12 h-12" />
              </div>
            )}
          </div>
          <div className="px-4 py-2.5 bg-white dark:bg-[#121524] border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="truncate font-semibold">
              {[event.category_name, event.city].filter(Boolean).join(' · ')}
            </span>
            <span className="shrink-0 font-bold text-[var(--tikama-primary)]">
              {statusLabelFa(event.sale_status)}
            </span>
          </div>
        </div>

        <div className="lg:col-span-8 flex flex-col gap-5">
          <div className="space-y-4">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight text-balance">
              {event.title}
            </h1>

            {hasVisibleRichText(event.summary_html, event.summary) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200/90 dark:border-white/10 shadow-xs">
                <RichContentRenderer
                  html={event.summary_html}
                  fallbackText={event.summary}
                  styleConfig={event.summary_style_json}
                  className="text-sm font-medium text-slate-700 dark:text-slate-200 leading-relaxed"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Venue Information & Event Specs + Conditional Attendance Rules */}
      {(() => {
        const hasRules = Boolean(event.rules && event.rules.trim());
        const hasDuration = Number(event.duration_minutes) > 0;
        const hasAgeLimit = Boolean(event.age_limit && event.age_limit.trim());
        const hasDateRange = Boolean(event.jalali_date_label && event.jalali_date_label.trim());
        const hasCategory = Boolean(event.category_name && event.category_name.trim());
        const hasSpecs = hasDuration || hasAgeLimit || hasDateRange || hasCategory || Boolean(event.contact_info);

        return (
          <section
            aria-label="اطلاعات محل برگزاری و مشخصات رویداد"
            className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs text-slate-600 dark:text-slate-300"
          >
            {/* Structured Venue Information & Conditional Neshan Navigation */}
            <div
              className={`${
                hasRules || hasSpecs ? 'lg:col-span-7' : 'lg:col-span-12'
              } p-5 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--tikama-primary)]">
                  <Building2 className="w-4 h-4" />
                  <span>اطلاعات محل برگزاری و مشخصات رویداد</span>
                </div>
                {neshanNavUrl && (
                  <a
                    href={neshanNavUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition shadow-xs"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>مسیریابی با نشان</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                )}
              </div>

              <div className="space-y-1">
                <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                  <span>{event.venue_name}</span>
                  {event.complex_name && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      ({event.complex_name})
                    </span>
                  )}
                </div>
                {venueGeoLine && (
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{venueGeoLine}</div>
                )}
              </div>

              {event.address && (
                <div className="flex items-start justify-between gap-2 p-3 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-start gap-2 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span className="text-[11px] text-slate-700 dark:text-slate-200 leading-5 break-words">
                      {toPersianDigits(event.address)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    {addressCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{addressCopied ? 'کپی شد' : 'کپی آدرس'}</span>
                  </button>
                </div>
              )}

              {(event.postal_code || event.venue_phone || event.venue_description) && (
                <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-data">
                    {event.postal_code && <span>کد پستی: {toPersianDigits(event.postal_code)}</span>}
                    {event.venue_phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" />
                        تلفن سالن: {toPersianDigits(event.venue_phone)}
                      </span>
                    )}
                  </div>
                  {event.venue_description && (
                    <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">{event.venue_description}</p>
                  )}
                </div>
              )}
            </div>

            {/* Event Specs & Conditional Attendance Rules */}
            {(hasSpecs || hasRules) && (
              <div className="lg:col-span-5 p-5 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">مشخصات اجرا</div>
                  <div className="grid grid-cols-2 gap-2.5 font-data">
                    {hasCategory && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200/80 dark:border-white/10">
                        <div className="text-[10px] text-slate-400">دسته‌بندی</div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">{event.category_name}</div>
                      </div>
                    )}
                    {hasDuration && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200/80 dark:border-white/10">
                        <div className="text-[10px] text-slate-400">مدت اجرا</div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">
                          {formatNumberFa(event.duration_minutes)} دقیقه
                        </div>
                      </div>
                    )}
                    {hasAgeLimit && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200/80 dark:border-white/10">
                        <div className="text-[10px] text-slate-400">محدودیت سنی</div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                          {toPersianDigits(event.age_limit)}
                        </div>
                      </div>
                    )}
                    {hasDateRange && (
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200/80 dark:border-white/10">
                        <div className="text-[10px] text-slate-400">بازه اجرا</div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                          {toPersianDigits(event.jalali_date_label)}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Attendance Rules — Strictly omitted if empty */}
                  {hasRules && (
                    <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-1.5">
                      <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">قوانین حضور</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-5 whitespace-pre-line">
                        {toPersianDigits(event.rules)}
                      </div>
                    </div>
                  )}
                </div>

                {event.contact_info && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-data pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[var(--tikama-primary)] shrink-0" />
                    <span>پشتیبانی رویداد: {toPersianDigits(event.contact_info)}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {/* Announcements ABOVE Sessions */}
      {announcements.length > 0 && (
        <section aria-label="اطلاعیه‌های رویداد" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {announcements.map((ann, idx) => (
            <div
              key={ann.id || idx}
              className={ann.layout_mode === 'inline' ? 'md:col-span-1' : 'md:col-span-2'}
              style={{
                backgroundColor: ann.bg_color || '#FEF3C7',
                color: ann.text_color || '#78350F',
                borderColor: ann.border_color || '#F59E0B',
                borderWidth: `${ann.border_width ?? 1}px`,
                borderStyle: 'solid',
                borderRadius: `${ann.border_radius ?? 14}px`,
                fontSize: `${ann.font_size || 14}px`,
                fontWeight: ann.font_weight || '600',
              }}
            >
              <div className="p-4 flex items-start gap-3">
                <span className="mt-0.5">{renderCustomIcon(ann.icon, 'w-5 h-5 shrink-0')}</span>
                <div className="space-y-1 flex-1">
                  {ann.title && <div className="font-extrabold leading-snug">{ann.title}</div>}
                  {ann.body && <div className="opacity-95 leading-relaxed whitespace-pre-line">{ann.body}</div>}
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4. Session Selection Cards -> Enter Dedicated Seat-Selection Page (or dignified Archived banner) */}
      {Boolean(event.is_archived) ? (
        <section className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-[#121620] border border-amber-500/25 space-y-3">
          <div className="flex items-center gap-2 text-amber-600 dark:text-[#E6A23C] text-base font-extrabold">
            <Info className="w-5 h-5 shrink-0" />
            <span>این رویداد برگزارشده و در آرشیو تیکاما ثبت شده است</span>
          </div>
          <p className="text-xs sm:text-sm text-[#5A6478] dark:text-[#8F99AD] leading-relaxed">
            تمامی سانس‌های این رویداد به پایان رسیده‌اند و امکان خرید بلیت فعال نیست. اطلاعات، تصاویر و سوابق این اجرا در آرشیو تیکاما نگهداری می‌شوند.
          </p>
        </section>
      ) : (
        <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/[0.09] space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">انتخاب سانس و خرید بلیت</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                سانس موردنظر خود را انتخاب کنید تا وارد صفحه نقشه سالن و انتخاب صندلی شوید.
              </p>
            </div>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 font-data px-3 py-1 rounded-lg bg-slate-100 dark:bg-white/5">
              {formatNumberFa(visibleSessions.length)} سانس
            </span>
          </div>

          {visibleSessions.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              در حال حاضر سانسی برای این رویداد منتشر نشده است.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleSessions.map((s) => {
                const av = s.availability;
                const eff = av?.effective_status || s.status;
                const cardRemainingMs = getRemainingMsUntilSale(s, serverNowMs);
                const cardCountdown = cardRemainingMs > 0 ? Math.max(1, Math.ceil(cardRemainingMs / 1000)) : 0;
                const isFutureSale = eff === 'scheduled' || cardRemainingMs > 0;
                const isSoldOut = eff === 'sold_out' || (av ? av.remaining_capacity <= 0 : s.capacity - s.sold_count <= 0);
                const isClosed = eff === 'sales_closed_cutoff' || eff === 'sales_closed';
                const isPaused = eff === 'paused';
                const canBuy = !isSoldOut && !isClosed && !isPaused && !isFutureSale && (av ? av.can_buy && cardRemainingMs <= 0 : s.status === 'on_sale');
                const isSelected = selectedSession?.id === s.id && canBuy;
                const dateParts = formatJalaliWeekdayDate(s.session_date, s.jalali_date);
                const sessionTags = Array.isArray(s.tags) ? s.tags.filter((t) => t && t.label && t.label.trim()) : [];

                const effCap = Number(s.capacity_effective ?? s.capacity ?? 0);
                const paidSold = Number(s.sold_count_paid ?? s.sold_count ?? 0);
                const computedPct = typeof s.fill_percent === 'number'
                  ? s.fill_percent
                  : effCap > 0
                    ? Math.round((paidSold / effCap) * 100)
                    : 0;
                const fillPct = Math.max(0, Math.min(100, isSoldOut ? 100 : computedPct));

                const statusConfig = isSelected
                  ? {
                      label: 'انتخاب‌شده',
                      badgeClass: 'bg-[#3B6BFF]/15 text-[#2754E6] dark:text-[#8EB0FF] border border-[#3B6BFF]/35',
                      cardClass:
                        'bg-[#3B6BFF]/[0.05] dark:bg-[#3B6BFF]/[0.10] border-2 border-[#3B6BFF] shadow-md shadow-[#3B6BFF]/10',
                    }
                  : canBuy
                    ? {
                        label: 'قابل خرید',
                        badgeClass:
                          'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
                        cardClass:
                          'bg-slate-50/90 dark:bg-[#0B0E17] border border-slate-200 dark:border-white/10 hover:border-[#3B6BFF] hover:shadow-md',
                      }
                    : isFutureSale
                      ? {
                          label: 'فروش آینده',
                          badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25',
                          cardClass: 'bg-slate-50/70 dark:bg-[#0B0E17] border border-sky-500/25',
                        }
                      : isSoldOut
                        ? {
                            label: 'تکمیل ظرفیت',
                            badgeClass: 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-white/15',
                            cardClass: 'bg-slate-100/90 dark:bg-[#0D101B] border border-slate-200 dark:border-white/[0.08]',
                          }
                        : isPaused
                          ? {
                              label: 'توقف موقت',
                              badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
                              cardClass: 'bg-slate-100/90 dark:bg-[#0D101B] border border-amber-500/25',
                            }
                          : {
                              label: 'پایان مهلت',
                              badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30',
                              cardClass: 'bg-slate-100/90 dark:bg-[#0D101B] border border-slate-200 dark:border-white/[0.08]',
                            };

                const sDiscPct = Number(s.discount_enabled || 0) === 1 && Number(s.discount_percent || 0) > 0
                  ? Math.min(100, Number(s.discount_percent || 0))
                  : 0;

                return (
                  <div
                    key={s.id}
                    className={`relative overflow-hidden p-5 rounded-2xl transition-all duration-200 flex flex-col justify-between gap-4 ${statusConfig.cardClass}`}
                  >
                    {/* Black-and-white Rubber Stamp SOLD OUT Badge */}
                    {isSoldOut && (
                      <div
                        aria-label="تکمیل ظرفیت | SOLD OUT"
                        className="pointer-events-none select-none absolute inset-0 z-20 flex items-center justify-center bg-white/40 dark:bg-black/35"
                      >
                        <div className="-rotate-12 px-4 py-2 border-4 border-double border-neutral-900 dark:border-white bg-white/95 dark:bg-neutral-950/95 text-neutral-900 dark:text-white rounded-lg shadow-lg text-center">
                          <div className="text-xs sm:text-sm font-black tracking-wide leading-tight whitespace-nowrap">
                            تکمیل ظرفیت | SOLD OUT
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3.5">
                      {/* Top Row: Weekday + Jalali Full Date + Explicit Sale State & Discount Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate font-data">
                            {dateParts.weekdayFa ? `${dateParts.weekdayFa}، ${dateParts.shortDateFa}` : dateParts.fullDateFa}
                          </div>
                          {(sessionTags.length > 0 || sDiscPct > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {sDiscPct > 0 && !isSoldOut && (
                                <span
                                  style={{ backgroundColor: 'var(--tikama-primary)' }}
                                  className="px-2 py-0.5 rounded-md text-[10px] font-black text-white shadow-xs"
                                >
                                  {toPersianDigits(sDiscPct)}٪ تخفیف
                                </span>
                              )}
                              {sessionTags.map((tag, tidx) => (
                                <span
                                  key={tag.id || `${s.id}-t-${tidx}`}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getSessionTagChipClass(tag.color)}`}
                                >
                                  {toPersianDigits(tag.label.trim())}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${statusConfig.badgeClass}`}>
                          {statusConfig.label}
                        </span>
                      </div>

                      {/* Middle Focal Block: Jalali Date + Emphasized Start Time */}
                      <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-white dark:bg-[#131826] border border-slate-200/80 dark:border-white/[0.08]">
                        <div className="flex items-center gap-2 min-w-0">
                          <Calendar className="w-4 h-4 text-[var(--tikama-primary)] shrink-0" />
                          <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white font-data truncate">
                            {dateParts.fullDateFa}
                          </span>
                        </div>
                        <div
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.07] text-slate-900 dark:text-white font-data font-black text-sm sm:text-base shrink-0 tabular-nums"
                          dir="ltr"
                        >
                          <Clock className="w-4 h-4 text-[var(--tikama-primary)] shrink-0" />
                          <span>{toPersianDigits(s.start_time)}</span>
                        </div>
                      </div>

                      {/* Session Capacity Progress Bar (Strictly Paid/Valid Tickets) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="text-slate-600 dark:text-slate-300">ظرفیت تکمیل‌شده</span>
                          <span className="font-data tabular-nums text-slate-900 dark:text-white">
                            {toPersianDigits(fillPct)}٪
                          </span>
                        </div>
                        <div
                          className="h-2 w-full rounded-full bg-slate-200/90 dark:bg-white/10 overflow-hidden"
                          role="progressbar"
                          aria-valuenow={fillPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-700 ease-out ${
                              fillPct >= 90
                                ? 'bg-rose-500'
                                : fillPct >= 60
                                  ? 'bg-amber-500'
                                  : 'bg-[#3B6BFF]'
                            }`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Future Sale Countdown */}
                      {isFutureSale && (
                        <div className="px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300 font-bold">
                            <Timer className="w-3.5 h-3.5 shrink-0" />
                            آغاز فروش تا:
                          </span>
                          <span className="font-data tabular-nums font-black text-sky-800 dark:text-sky-200" dir="ltr">
                            {formatCountdownHms(cardCountdown)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Action Button */}
                    <button
                      type="button"
                      disabled={isSoldOut || isClosed || isPaused || isFutureSale || !canBuy}
                      onClick={() => enterSessionSeatSelection(s)}
                      style={canBuy ? { backgroundColor: 'var(--tikama-button)' } : undefined}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-extrabold transition inline-flex items-center justify-center gap-2 ${
                        canBuy
                          ? 'text-white hover:opacity-95 cursor-pointer shadow-sm'
                          : isFutureSale
                            ? 'bg-sky-600/15 text-sky-700 dark:text-sky-200 border border-sky-500/30 cursor-not-allowed'
                            : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 cursor-not-allowed'
                      }`}
                    >
                      {isFutureSale ? <Timer className="w-4 h-4 shrink-0" /> : <Ticket className="w-4 h-4 shrink-0" />}
                      <span>
                        {canBuy
                          ? s.sale_type === 'capacity'
                            ? 'انتخاب تعداد و خرید بلیت'
                            : 'انتخاب صندلی و خرید بلیت'
                          : isFutureSale
                            ? cardCountdown > 0
                              ? `غیرفعال تا شروع فروش (${formatCountdownHms(cardCountdown)})`
                              : 'در حال فعال‌سازی فروش...'
                            : isSoldOut
                              ? 'تکمیل ظرفیت'
                              : isPaused
                                ? 'توقف موقت فروش'
                                : 'پایان مهلت خرید'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 5. «اطلاعات» Section (Full Description + Custom Content Blocks + Gallery & Promo Video — STRICTLY after Sessions & never duplicated) */}
      {(hasVisibleRichText(event.description_html, event.description) ||
        contentBlocks.length > 0 ||
        galleryUrls.length > 0 ||
        Boolean(event.promo_video_url)) && (
        <section aria-label="اطلاعات رویداد" className="space-y-5">
          {hasVisibleRichText(event.description_html, event.description) && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 shadow-xs">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Info className="w-4 h-4 text-[var(--tikama-primary)] shrink-0" />
                <span>اطلاعات</span>
              </h2>
              <RichContentRenderer
                html={event.description_html}
                fallbackText={event.description}
                styleConfig={event.description_style_json}
                className="text-sm text-slate-700 dark:text-slate-200 leading-8"
              />
            </div>
          )}

          {contentBlocks.length > 0 && (
            <div className="space-y-4">
              {contentBlocks.map((blk, idx) => (
                <article
                  key={blk.id || idx}
                  style={{
                    backgroundColor: blk.bg_color || '#121524',
                    color: blk.text_color || '#F8FAFC',
                    borderColor: blk.border_color || '#1E293B',
                    borderWidth: `${blk.border_width ?? 1}px`,
                    borderStyle: 'solid',
                    borderRadius: `${blk.border_radius ?? 16}px`,
                    padding: `${blk.padding_px ?? 20}px`,
                    fontFamily: blk.font_family || undefined,
                    fontSize: `${blk.font_size || 14}px`,
                    fontWeight: blk.font_weight || '400',
                  }}
                  className="space-y-3 overflow-hidden"
                >
                  {blk.title && (
                    <h3 className="text-base font-extrabold flex items-center gap-2">
                      {renderCustomIcon(blk.icon, 'w-4 h-4 shrink-0')}
                      <span>{blk.title}</span>
                    </h3>
                  )}
                  {blk.image_url && (
                    <img
                      src={normalizeMediaUrl(blk.image_url)}
                      alt={blk.title}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-96 object-contain rounded-xl bg-black/10"
                    />
                  )}
                  {blk.body && <div className="leading-8 whitespace-pre-line opacity-95">{blk.body}</div>}
                </article>
              ))}
            </div>
          )}

          {(galleryUrls.length > 0 || event.promo_video_url) && (
            <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-amber-500" />
                گالری تصاویر و رسانه رویداد
              </h2>
              {galleryUrls.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {galleryUrls.map((url, idx) => (
                    <div
                      key={`${url}_${idx}`}
                      className="h-44 rounded-xl overflow-hidden bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-center"
                    >
                      <img
                        src={normalizeMediaUrl(url)}
                        alt={`${event.title} — تصویر ${formatNumberFa(idx + 1)}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ))}
                </div>
              )}
              {event.promo_video_url && (
                <a
                  href={event.promo_video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-[var(--tikama-primary)]"
                >
                  <Film className="w-4 h-4" />
                  مشاهده تیزر / ویدیو معرفی رویداد
                </a>
              )}
            </div>
          )}
        </section>
      )}

      {/* 6. Reviews Section */}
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
              ورود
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

      {/* Similar Events Section */}
      {similarEvents.length > 0 && (
        <section className="pt-8 border-t border-slate-200 dark:border-white/10 space-y-5">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">رویدادهای مشابه پیشنهادی</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {similarEvents.map((sim) => {
              const simImg = sim.poster_image || sim.cover_image;
              return (
                <article
                  key={sim.id}
                  onClick={() => onOpenEventSlug?.(sim.slug)}
                  className="group rounded-2xl overflow-hidden bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 hover:border-[var(--tikama-primary)] transition cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-[3/4] bg-[#121620] overflow-hidden flex items-center justify-center">
                    {simImg ? (
                      <>
                        <img
                          src={normalizeMediaUrl(simImg)}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-35 pointer-events-none"
                        />
                        <img
                          src={normalizeMediaUrl(simImg)}
                          alt={sim.title}
                          referrerPolicy="no-referrer"
                          className="relative z-[1] w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      </>
                    ) : (
                      <Ticket className="w-10 h-10 text-slate-400" />
                    )}
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-500">{sim.category_name}</div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">{sim.title}</h3>
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{sim.venue_name} · {sim.city}</span>
                      </div>
                    </div>
                    <span className="inline-flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-bold text-white" style={{ backgroundColor: 'var(--tikama-button)' }}>
                      مشاهده جزئیات
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
