import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  LifeBuoy,
  Lock,
  MapPin,
  Maximize2,
  Navigation,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  Timer,
  Trash2,
  UserCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiRequest,
  downloadAuthPdf,
  formatJalaliFromIso,
  formatNumberFa,
  formatToman,
  getRepAllowedSections,
  hasSellerSectionAccess,
  resolveSafeNeshanUrl,
  statusLabelFa,
  toPersianDigits,
} from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import type {
  AuthUser,
  BrandSettings,
  EventItem,
  EventSession,
  HallMapAisle,
  HallSeat,
  IssuedTicket,
  RepIssuedTicket,
  RepOnlineReportResponse,
  SeatColors,
  SellerPanelSection,
} from '../types/tikama';
import { EntryScannerView } from './EntryScannerView';
import { JalaliDateTimePicker } from './JalaliDateTimePicker';
import { OfficialTicketCard } from './OfficialTicketCard';
import { SupportTicketsPanel } from './SupportTicketsPanel';

interface SalesRepPanelProps {
  user: AuthUser;
  brand?: BrandSettings;
  activeSubRoute: SellerPanelSection | null;
  seatColors?: SeatColors;
  onNavigateSection: (sec: SellerPanelSection) => void;
}

const DEFAULT_COLORS: SeatColors = {
  available: '#10B981',
  sold: '#EF4444',
  guest: '#8B5CF6',
  permanent_locked: '#09090B',
};

const SECTION_META: {
  id: SellerPanelSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'issue', label: 'صدور بلیت', shortLabel: 'صدور بلیت', icon: Ticket },
  { id: 'tickets', label: 'بلیت‌های صادرشده', shortLabel: 'بلیت‌ها', icon: ClipboardList },
  { id: 'online_report', label: 'گزارش فروش اینترنتی', shortLabel: 'فروش آنلاین', icon: BarChart3 },
  { id: 'check_in', label: 'چک بلیت', shortLabel: 'چک بلیت', icon: QrCode },
  { id: 'support', label: 'پشتیبانی و تیکت‌ها', shortLabel: 'پشتیبانی', icon: LifeBuoy },
];

function normalizeIranMobileClient(raw: string): string {
  const ascii = String(raw || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s\-()]/g, '');
  let n = ascii;
  if (n.startsWith('+98')) n = '0' + n.slice(3);
  else if (n.startsWith('0098')) n = '0' + n.slice(4);
  else if (n.startsWith('98') && n.length === 12) n = '0' + n.slice(2);
  else if (n.startsWith('9') && n.length === 10) n = '0' + n;
  return /^09\d{9}$/.test(n) ? n : '';
}

export const SalesRepPanel: React.FC<SalesRepPanelProps> = ({
  user,
  brand,
  activeSubRoute,
  seatColors = DEFAULT_COLORS,
  onNavigateSection,
}) => {
  const allowedSections = useMemo(() => getRepAllowedSections(user), [user]);
  const currentSection: SellerPanelSection | null = activeSubRoute || allowedSections[0] || null;
  const isSectionPermitted = currentSection ? hasSellerSectionAccess(user, currentSection) : false;

  const [events, setEvents] = useState<EventItem[]>([]);
  const [reportEvents, setReportEvents] = useState<EventItem[]>([]);
  const [repCode, setRepCode] = useState<string>(user.rep_code || '');
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [unreadSupport, setUnreadSupport] = useState(0);

  useEffect(() => {
    apiRequest<{ unreadCount: number }>('/api/support/unread-count')
      .then((res) => setUnreadSupport(Number(res.unreadCount || 0)))
      .catch(() => {});
  }, [user.id]);

  // Section 1: Issue Ticket State
  const [issueEventId, setIssueEventId] = useState<number>(0);
  const [issueSessionId, setIssueSessionId] = useState<number>(0);
  const [seats, setSeats] = useState<HallSeat[]>([]);
  const [aisles, setAisles] = useState<HallMapAisle[]>([]);
  const [hallMeta, setHallMeta] = useState<{ stage_label: string; canvas_width: number; canvas_height: number }>({
    stage_label: 'صحنه اجرا / STAGE',
    canvas_width: 960,
    canvas_height: 620,
  });
  const [hasSeatMap, setHasSeatMap] = useState(true);
  const [seatsLoading, setSeatsLoading] = useState(false);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [capacityQty, setCapacityQty] = useState<number>(1);
  const [buyerName, setBuyerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [issuingBusy, setIssuingBusy] = useState(false);
  const [justIssued, setJustIssued] = useState<RepIssuedTicket[]>([]);

  // Seat Map Pan & Zoom
  const [mapZoom, setMapZoom] = useState<number>(1);
  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  // Section 2: Issued Tickets List State
  const [ticketsEventId, setTicketsEventId] = useState<string>('');
  const [ticketsSessionId, setTicketsSessionId] = useState<string>('');
  const [ticketsSearch, setTicketsSearch] = useState<string>('');
  const [issuedTickets, setIssuedTickets] = useState<RepIssuedTicket[]>([]);
  const [totalInSession, setTotalInSession] = useState<number>(0);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RepIssuedTicket | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [expandedRepGroups, setExpandedRepGroups] = useState<Record<string, boolean>>({});

  // Section 3: Online Sales Report State
  const [repReportEventId, setRepReportEventId] = useState<string>('');
  const [repReportSessionId, setRepReportSessionId] = useState<string>('');
  const [repFromDate, setRepFromDate] = useState<string>('');
  const [repToDate, setRepToDate] = useState<string>('');
  const [repReportMode, setRepReportMode] = useState<'overall' | 'session'>('overall');
  const [onlineReport, setOnlineReport] = useState<RepOnlineReportResponse | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  const loadRepEvents = useCallback(async () => {
    setLoadingEvents(true);
    try {
      const res = await apiRequest<{
        repCode: string | null;
        allowedSections: SellerPanelSection[];
        events: EventItem[];
        reportEvents: EventItem[];
      }>('/api/rep/events');
      setRepCode(res.repCode || user.rep_code || '');
      const activeList = res.events || [];
      const allRepList = res.reportEvents || activeList;
      setEvents(activeList);
      setReportEvents(allRepList);

      if (activeList[0] && !issueEventId) {
        setIssueEventId(activeList[0].id);
        if (activeList[0].sessions?.[0]) {
          setIssueSessionId(activeList[0].sessions[0].id);
        }
      }
      if (allRepList[0] && !ticketsEventId) {
        setTicketsEventId(String(allRepList[0].id));
        if (allRepList[0].sessions?.[0]) {
          setTicketsSessionId(String(allRepList[0].sessions[0].id));
        }
      }
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در دریافت لیست رویدادها' });
    } finally {
      setLoadingEvents(false);
    }
  }, [issueEventId, ticketsEventId, user.rep_code]);

  useEffect(() => {
    loadRepEvents();
  }, [loadRepEvents]);

  useEffect(() => {
    if (events.length === 0) {
      if (issueEventId !== 0) setIssueEventId(0);
      if (issueSessionId !== 0) setIssueSessionId(0);
      return;
    }
    const evMatch = events.find((e) => e.id === issueEventId) || events[0];
    if (evMatch.id !== issueEventId) {
      setIssueEventId(evMatch.id);
      setIssueSessionId(evMatch.sessions?.[0]?.id || 0);
      setSelectedSeatIds([]);
      return;
    }
    const sessList = evMatch.sessions || [];
    if (sessList.length > 0 && !sessList.some((s) => s.id === issueSessionId)) {
      setIssueSessionId(sessList[0].id);
      setSelectedSeatIds([]);
    } else if (sessList.length === 0 && issueSessionId !== 0) {
      setIssueSessionId(0);
      setSelectedSeatIds([]);
    }
  }, [events, issueEventId, issueSessionId]);

  const loadSessionSeats = useCallback(async (sid: number) => {
    if (!sid) return;
    setSeatsLoading(true);
    setSelectedSeatIds([]);
    try {
      const res = await apiRequest<{
        seats: HallSeat[];
        hasSeatMap: boolean;
        aisles?: HallMapAisle[];
        hallMapLayout?: { stage_label?: string; canvas_width?: number; canvas_height?: number };
      }>(`/api/sessions/${sid}/seats`);
      setSeats(res.seats || []);
      setHasSeatMap(Boolean(res.hasSeatMap || (Array.isArray(res.seats) && res.seats.length > 0)));
      setAisles(Array.isArray(res.aisles) ? res.aisles : []);
      if (res.hallMapLayout) {
        setHallMeta({
          stage_label: res.hallMapLayout.stage_label || 'صحنه اجرا / STAGE',
          canvas_width: Number(res.hallMapLayout.canvas_width || 960),
          canvas_height: Number(res.hallMapLayout.canvas_height || 620),
        });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در بارگذاری نقشه صندلی‌ها' });
    } finally {
      setSeatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentSection === 'issue' && isSectionPermitted && issueSessionId) {
      loadSessionSeats(issueSessionId);
    }
  }, [currentSection, isSectionPermitted, issueSessionId, loadSessionSeats]);

  const loadIssuedTickets = useCallback(async () => {
    if (currentSection !== 'tickets' || !isSectionPermitted) return;
    setTicketsLoading(true);
    try {
      const qs = new URLSearchParams();
      if (ticketsEventId) qs.set('eventId', ticketsEventId);
      if (ticketsSessionId) qs.set('sessionId', ticketsSessionId);
      if (ticketsSearch.trim()) qs.set('search', ticketsSearch.trim());
      const res = await apiRequest<{ tickets: RepIssuedTicket[]; totalInSession: number }>(
        `/api/rep/tickets?${qs.toString()}`
      );
      setIssuedTickets(res.tickets || []);
      setTotalInSession(Number(res.totalInSession || 0));
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در دریافت لیست بلیت‌ها' });
    } finally {
      setTicketsLoading(false);
    }
  }, [currentSection, isSectionPermitted, ticketsEventId, ticketsSessionId, ticketsSearch]);

  useEffect(() => {
    loadIssuedTickets();
  }, [loadIssuedTickets]);

  const loadOnlineReport = useCallback(async () => {
    if (currentSection !== 'online_report' || !isSectionPermitted) return;
    setReportLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('mode', repReportMode);
      if (repReportEventId) qs.set('eventId', repReportEventId);
      if (repReportSessionId) qs.set('sessionId', repReportSessionId);
      if (repFromDate) qs.set('fromDate', repFromDate);
      if (repToDate) qs.set('toDate', repToDate);
      const res = await apiRequest<RepOnlineReportResponse>(`/api/rep/online-report?${qs.toString()}`);
      setOnlineReport(res);
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در دریافت گزارش فروش اینترنتی' });
    } finally {
      setReportLoading(false);
    }
  }, [currentSection, isSectionPermitted, repReportMode, repReportEventId, repReportSessionId, repFromDate, repToDate]);

  useEffect(() => {
    loadOnlineReport();
  }, [loadOnlineReport]);

  const activeIssueEvent = useMemo(
    () => events.find((e) => e.id === issueEventId) || null,
    [events, issueEventId]
  );
  const activeIssueSessions: EventSession[] = activeIssueEvent?.sessions || [];
  const activeIssueSession = useMemo(
    () => activeIssueSessions.find((s) => s.id === issueSessionId) || null,
    [activeIssueSessions, issueSessionId]
  );

  const selectedTicketEvent = useMemo(
    () => reportEvents.find((e) => String(e.id) === ticketsEventId) || null,
    [reportEvents, ticketsEventId]
  );
  const ticketSessions = selectedTicketEvent?.sessions || [];

  const selectedReportEvent = useMemo(
    () => reportEvents.find((e) => String(e.id) === repReportEventId) || null,
    [reportEvents, repReportEventId]
  );
  const reportSessions = selectedReportEvent?.sessions || [];

  const hasCoordinateMap = useMemo(
    () => seats.some((s) => Number(s.pos_x || 0) > 0 || Number(s.pos_y || 0) > 0),
    [seats]
  );

  const seatsByRow = useMemo(() => {
    const map = new Map<string, HallSeat[]>();
    for (const s of seats) {
      const list = map.get(s.row_label) || [];
      list.push(s);
      map.set(s.row_label, list);
    }
    return Array.from(map.entries());
  }, [seats]);

  const rowAnchorMap = useMemo(() => {
    const m = new Map<string, { label: string; x: number; y: number }>();
    seats.forEach((s) => {
      const key = s.row_id || s.row_label;
      const sx = Number(s.pos_x || 0);
      const sy = Number(s.pos_y || 0);
      const cur = m.get(key);
      if (!cur || sx < cur.x) {
        m.set(key, { label: s.row_label, x: sx, y: sy });
      }
    });
    return Array.from(m.entries()).map(([key, v]) => ({ key, ...v }));
  }, [seats]);

  const selectedSeatsList = useMemo(
    () => seats.filter((s) => selectedSeatIds.includes(s.id)),
    [seats, selectedSeatIds]
  );

  const fitMapToViewport = () => {
    const vp = mapViewportRef.current;
    if (!vp) {
      setMapZoom(1);
      return;
    }
    const availW = Math.max(260, vp.clientWidth - 28);
    const scale = Math.min(1.05, Math.max(0.38, availW / hallMeta.canvas_width));
    setMapZoom(Number(scale.toFixed(2)));
  };

  const toggleSeatSelection = (seat: HallSeat) => {
    const st = seat.display_status || seat.status;
    if (st === 'permanent_locked' || st !== 'available') return;
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      if (prev.length >= 20) {
        setBannerMsg({ type: 'err', text: 'در هر مرحله حداکثر ۲۰ صندلی قابل انتخاب است.' });
        return prev;
      }
      return [...prev, seat.id];
    });
  };

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMsg(null);
    if (!issueSessionId) {
      setBannerMsg({ type: 'err', text: 'لطفاً ابتدا رویداد و سانس را انتخاب کنید.' });
      return;
    }
    if (hasSeatMap && selectedSeatIds.length === 0) {
      setBannerMsg({ type: 'err', text: 'لطفاً حداقل یک صندلی آزاد روی نقشه انتخاب کنید.' });
      return;
    }
    if (!buyerName.trim()) {
      setBannerMsg({ type: 'err', text: 'وارد کردن نام خریدار الزامی است.' });
      return;
    }
    const normMob = normalizeIranMobileClient(mobile);
    if (!normMob) {
      setBannerMsg({ type: 'err', text: 'شماره تماس باید یک شماره موبایل معتبر ایران (۱۱ رقم با ۰۹) باشد.' });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmIssue = async () => {
    const normMob = normalizeIranMobileClient(mobile);
    if (!issueSessionId || !normMob) return;
    setIssuingBusy(true);
    setBannerMsg(null);
    try {
      const cleanName = buyerName.trim();
      const res = await apiRequest<{ ok: boolean; tickets: RepIssuedTicket[] }>('/api/rep/tickets', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: issueSessionId,
          session_id: issueSessionId,
          seatIds: hasSeatMap ? selectedSeatIds : undefined,
          seat_ids: hasSeatMap ? selectedSeatIds : undefined,
          quantity: hasSeatMap ? undefined : capacityQty,
          buyerName: cleanName,
          buyer_name: cleanName,
          buyerFirstName: cleanName,
          buyerLastName: '',
          buyerMobile: normMob,
          buyer_mobile: normMob,
        }),
      });
      setConfirmOpen(false);
      setJustIssued(res.tickets || []);
      setSelectedSeatIds([]);
      setBuyerName('');
      setMobile('');
      setBannerMsg({
        type: 'ok',
        text: `${formatNumberFa(res.tickets?.length || 0)} بلیت با موفقیت صادر و صندلی‌ها با QR معتبر ثبت شدند.`,
      });
      await loadSessionSeats(issueSessionId);
      await loadRepEvents();
    } catch (err: any) {
      setConfirmOpen(false);
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در صدور بلیت' });
      await loadSessionSeats(issueSessionId);
    } finally {
      setIssuingBusy(false);
    }
  };

  const handleConfirmDeleteTicket = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setBannerMsg(null);
    try {
      await apiRequest(`/api/rep/tickets/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: 'حذف توسط نماینده فروش' }),
      });
      setDeleteTarget(null);
      setBannerMsg({ type: 'ok', text: 'بلیت با موفقیت حذف شد و صندلی به وضعیت آزاد بازگشت.' });
      await loadIssuedTickets();
      if (issueSessionId) await loadSessionSeats(issueSessionId);
    } catch (err: any) {
      setDeleteTarget(null);
      setBannerMsg({ type: 'err', text: err?.message || 'خطا در حذف بلیت' });
    } finally {
      setDeleteBusy(false);
    }
  };

  // Panning handlers for desktop pointer
  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const vp = mapViewportRef.current;
    if (!vp) return;
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
  };

  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panStateRef.current;
    const vp = mapViewportRef.current;
    if (!p.active || !vp) return;
    vp.scrollLeft = p.scrollLeft - (e.clientX - p.startX);
    vp.scrollTop = p.scrollTop - (e.clientY - p.startY);
  };

  const handleMapPointerUp = () => {
    panStateRef.current.active = false;
  };

  if (allowedSections.length === 0) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-8 space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-[#0E1320] dark:text-white">دسترسی غیرمجاز (۴۰۳)</h2>
          <p className="text-xs leading-relaxed text-[#5A6478] dark:text-[#8F99AD]">
            هنوز هیچ مجوزی برای بخش‌های پنل نماینده به حساب شما اختصاص داده نشده است. با مدیر سیستم تماس بگیرید.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-10 pt-6 pb-24 lg:pb-12">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 sticky top-20 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-4 space-y-5">
          <div className="pb-4 border-b border-slate-100 dark:border-white/10 space-y-1">
            <div className="text-[11px] font-semibold text-[#5A6478] dark:text-[#8F99AD]">پنل نماینده فروش</div>
            <div className="text-sm font-black text-[#0E1320] dark:text-white truncate">{user.full_name}</div>
            {repCode && (
              <div className="text-[11px] font-data text-[#3B6BFF] tabular-nums">کد نمایندگی: {toPersianDigits(repCode)}</div>
            )}
          </div>

          <nav className="space-y-1.5">
            {SECTION_META.filter((item) => allowedSections.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const isActive = currentSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setBannerMsg(null);
                    onNavigateSection(item.id);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                    isActive
                      ? 'bg-[#3B6BFF] text-white shadow-sm'
                      : 'text-[#5A6478] dark:text-[#8F99AD] hover:bg-slate-100 dark:hover:bg-white/5 hover:text-[#0E1320] dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'support' && unreadSupport > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black font-data shrink-0 ${
                        isActive ? 'bg-white text-[#3B6BFF]' : 'bg-rose-500 text-white'
                      }`}
                    >
                      {formatNumberFa(unreadSupport)}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Canvas */}
        <main className="flex-1 min-w-0 w-full space-y-6">
          {/* Mobile Header Summary */}
          <div className="lg:hidden flex items-center justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
            <div className="min-w-0">
              <div className="text-sm font-black text-[#0E1320] dark:text-white truncate">پنل نماینده فروش</div>
              <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD] truncate">
                {user.full_name} {repCode ? `· ${toPersianDigits(repCode)}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={loadRepEvents}
              title="بروزرسانی اطلاعات"
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 text-[#5A6478] dark:text-slate-300 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingEvents ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {bannerMsg && (
            <div
              className={`flex items-center justify-between gap-3 p-4 rounded-2xl text-xs font-semibold border ${
                bannerMsg.type === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {bannerMsg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{bannerMsg.text}</span>
              </div>
              <button type="button" onClick={() => setBannerMsg(null)} className="p-1 opacity-70 hover:opacity-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Explicit Section RBAC Guard */}
          {!isSectionPermitted && (
            <div className="rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-8 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-black text-[#0E1320] dark:text-white">عدم دسترسی به این بخش (۴۰۳)</h2>
              <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
                شما مجوز مشاهده یا استفاده از بخش درخواستی را ندارید.
              </p>
              <button
                type="button"
                onClick={() => onNavigateSection(allowedSections[0])}
                className="px-5 py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
              >
                رفتن به بخش مجاز ({SECTION_META.find((m) => m.id === allowedSections[0])?.label})
              </button>
            </div>
          )}

          {/* ===============================================================
              SECTION 1: صدور بلیت (ISSUE TICKET)
             =============================================================== */}
          {isSectionPermitted && currentSection === 'issue' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg sm:text-xl font-black text-[#0E1320] dark:text-white">صدور بلیت</h1>
                  <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-0.5">
                    رویداد و سانس را انتخاب کنید، صندلی‌های آزاد را برگزینید و بلیت را با QR Code اختصاصی صادر نمایید.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => issueSessionId && loadSessionSeats(issueSessionId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620] text-xs font-semibold text-[#0E1320] dark:text-white cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${seatsLoading ? 'animate-spin' : ''}`} />
                  <span>بروزرسانی نقشه</span>
                </button>
              </div>

              {/* Event + Session Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">انتخاب رویداد فعال</label>
                  <select
                    value={issueEventId || ''}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      setIssueEventId(nextId);
                      const ev = events.find((x) => x.id === nextId);
                      setIssueSessionId(ev?.sessions?.[0]?.id || 0);
                      setJustIssued([]);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
                  >
                    {events.length === 0 && <option value="">رویداد فعالی یافت نشد</option>}
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title} — {ev.venue_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">انتخاب سانس</label>
                  <select
                    value={issueSessionId || ''}
                    onChange={(e) => {
                      setIssueSessionId(Number(e.target.value));
                      setJustIssued([]);
                    }}
                    disabled={activeIssueSessions.length === 0}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white disabled:opacity-50"
                  >
                    {activeIssueSessions.length === 0 && <option value="">سانسی تعریف نشده است</option>}
                    {activeIssueSessions.map((s) => {
                      const accessTag =
                        s.access_status === 'reps_only'
                          ? ' · [اختصاصی نمایندگان]'
                          : s.access_status === 'draft'
                            ? ' · [پیش‌نویس مجاز]'
                            : s.online_sale_status === 'scheduled'
                              ? ' · [فروش سایت زمان‌بندی‌شده]'
                              : '';
                      const customTags =
                        Array.isArray(s.tags) && s.tags.length > 0
                          ? ` · ${s.tags.map((t) => t.label).join('، ')}`
                          : '';
                      return (
                        <option key={s.id} value={s.id}>
                          {toPersianDigits(s.jalali_date)} · ساعت {toPersianDigits(s.start_time)}{customTags}{accessTag}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Venue Summary & Independent Session Controls Status for Rep */}
              {(activeIssueEvent || activeIssueSession) && (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0E121B] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                  {activeIssueEvent && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#5A6478] dark:text-[#8F99AD] min-w-0">
                      <span className="inline-flex items-center gap-1 font-bold text-[#0E1320] dark:text-white">
                        <MapPin className="w-3.5 h-3.5 text-[#3B6BFF] shrink-0" />
                        {[activeIssueEvent.venue_name, activeIssueEvent.complex_name].filter(Boolean).join(' — ')}
                      </span>
                      <span className="text-[11px] truncate">
                        {[activeIssueEvent.province, activeIssueEvent.city, activeIssueEvent.district]
                          .filter(Boolean)
                          .join(' · ')}
                        {activeIssueEvent.address ? ` — ${activeIssueEvent.address}` : ''}
                      </span>
                      {resolveSafeNeshanUrl(activeIssueEvent) && (
                        <a
                          href={resolveSafeNeshanUrl(activeIssueEvent)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold text-[11px] hover:bg-emerald-500/25 transition"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>نشان</span>
                        </a>
                      )}
                    </div>
                  )}

                  {activeIssueSession && (
                    <div className="flex flex-wrap items-center gap-2">
                      {activeIssueSession.access_status === 'reps_only' && (
                        <span className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-600 dark:text-violet-300 text-[11px] font-bold">
                          اختصاصی نمایندگان (مخفی در سایت)
                        </span>
                      )}
                      {activeIssueSession.access_status === 'draft' && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-500/15 border border-slate-500/30 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                          پیش‌نویس · فعال برای نماینده
                        </span>
                      )}
                      {(activeIssueSession.online_sale_status === 'scheduled' ||
                        (activeIssueSession.availability && activeIssueSession.availability.seconds_until_sale > 0)) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-300 text-[11px] font-bold">
                          <Timer className="w-3.5 h-3.5 shrink-0" />
                          فروش سایت در انتظار زمان‌بندی — فعال برای نماینده
                        </span>
                      )}
                      {(activeIssueSession.online_sale_status === 'disabled' ||
                        activeIssueSession.online_sale_status === 'paused') && (
                        <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-600 dark:text-sky-300 text-[11px] font-bold">
                          فروش اینترنتی غیرفعال — فعال برای نماینده
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeIssueSession && activeIssueSession.availability && !activeIssueSession.availability.can_buy && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-600 dark:text-amber-300">
                  {activeIssueSession.availability.reason || 'امکان صدور بلیت برای این سانس در حال حاضر غیرفعال است.'}
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Seat Map Workspace */}
                <div className="xl:col-span-8 p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-4">
                  {hasSeatMap ? (
                    <>
                      {/* Legend + Zoom Controls */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-white/5">
                        <div className="flex flex-wrap items-center gap-3.5 text-[11px] text-[#5A6478] dark:text-slate-300">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded" style={{ backgroundColor: seatColors.available }} /> آزاد
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded bg-[#3B6BFF]" /> انتخاب‌شده
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded" style={{ backgroundColor: seatColors.guest }} /> صادرشده توسط شما
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 rounded" style={{ backgroundColor: seatColors.sold }} /> فروخته‌شده / غیرآزاد
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E1320] dark:text-white">
                            <span
                              className="w-3 h-3 rounded border border-zinc-500"
                              style={{ backgroundColor: seatColors.permanent_locked || '#09090B' }}
                            />
                            قفل دائمی
                          </span>
                        </div>

                        {hasCoordinateMap && (
                          <div className="flex items-center gap-1 border border-slate-200 dark:border-white/10 rounded-xl px-2 py-1 bg-slate-50 dark:bg-[#090B10]">
                            <button
                              type="button"
                              onClick={() => setMapZoom((z) => Math.max(0.38, +(z - 0.15).toFixed(2)))}
                              title="کوچک‌نمایی"
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <ZoomOut className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[11px] font-bold font-data tabular-nums w-10 text-center text-slate-700 dark:text-slate-300">
                              {toPersianDigits(Math.round(mapZoom * 100))}٪
                            </span>
                            <button
                              type="button"
                              onClick={() => setMapZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                              title="بزرگ‌نمایی"
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={fitMapToViewport}
                              title="تناسب خودکار با صفحه"
                              className="p-1 border-r border-slate-200 dark:border-white/10 text-[#3B6BFF] cursor-pointer"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {hasCoordinateMap ? (
                        <div
                          ref={mapViewportRef}
                          onPointerDown={handleMapPointerDown}
                          onPointerMove={handleMapPointerMove}
                          onPointerUp={handleMapPointerUp}
                          onPointerLeave={handleMapPointerUp}
                          className="overflow-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-[#090B10] p-4 touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
                          style={{ maxHeight: 520 }}
                        >
                          <div
                            className="relative mx-auto origin-top-left"
                            style={{
                              width: hallMeta.canvas_width,
                              height: hallMeta.canvas_height,
                              transform: `scale(${mapZoom})`,
                              marginBottom: Math.max(0, Math.round(hallMeta.canvas_height * (mapZoom - 1))),
                            }}
                          >
                            <div
                              className="absolute left-1/2 -translate-x-1/2 top-2 px-14 py-2 rounded-b-3xl bg-[#3B6BFF]/15 border border-[#3B6BFF]/35 text-blue-200 font-extrabold text-xs text-center select-none"
                              style={{ minWidth: 260 }}
                            >
                              {hallMeta.stage_label}
                            </div>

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

                            {rowAnchorMap.map((ra) => (
                              <div
                                key={ra.key}
                                className="absolute -translate-x-full px-2 py-0.5 text-[11px] font-extrabold text-slate-300 whitespace-nowrap pointer-events-none select-none"
                                style={{ left: Math.max(58, ra.x - 10), top: ra.y + 4 }}
                              >
                                {toPersianDigits(ra.label)}
                              </div>
                            ))}

                            {seats
                              .filter((s) => Number(s.seat_number) >= 1)
                              .map((seat) => {
                                const st = seat.display_status || seat.status;
                                const isPermLocked = st === 'permanent_locked';
                                const isSel = selectedSeatIds.includes(seat.id);
                                const selectable = !isPermLocked && st === 'available';

                                let bg = seatColors.available;
                                if (isPermLocked) bg = seatColors.permanent_locked || '#09090B';
                                else if (isSel) bg = '#3B6BFF';
                                else if (st === 'guest') bg = seatColors.guest;
                                else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                                const tooltip = isPermLocked
                                  ? `${toPersianDigits(seat.seat_code)} | قفل دائمی (${seat.permanent_lock_reason || 'غیرقابل انتخاب'})`
                                  : st === 'guest' && seat.guest_buyer_name
                                    ? `${toPersianDigits(seat.seat_code)} | صادرشده برای: ${seat.guest_buyer_name}`
                                    : `${toPersianDigits(seat.seat_code)} | ردیف ${toPersianDigits(seat.row_label)}`;

                                const size = Math.max(26, Number(seat.seat_size || 28));
                                return (
                                  <button
                                    key={seat.id}
                                    type="button"
                                    disabled={!selectable}
                                    onClick={() => toggleSeatSelection(seat)}
                                    title={tooltip}
                                    style={{
                                      left: Number(seat.pos_x || 0),
                                      top: Number(seat.pos_y || 0),
                                      width: size,
                                      height: size,
                                      transform: seat.rotation ? `rotate(${seat.rotation}deg)` : undefined,
                                      backgroundColor: bg,
                                    }}
                                    className={`absolute rounded-lg text-[10px] font-data font-bold text-white flex items-center justify-center transition ${
                                      isSel ? 'ring-2 ring-white scale-110 z-20' : 'z-10'
                                    } ${
                                      isPermLocked
                                        ? 'border border-zinc-500 opacity-95 cursor-not-allowed'
                                        : selectable
                                          ? 'cursor-pointer hover:scale-110'
                                          : 'opacity-65 cursor-not-allowed'
                                    }`}
                                  >
                                    {isPermLocked ? <Lock className="w-3 h-3 text-zinc-300" /> : toPersianDigits(seat.seat_number)}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="mx-auto max-w-md py-2 text-center rounded-b-2xl border-b-2 border-[#3B6BFF] bg-slate-100 dark:bg-[#090B10] text-xs font-bold text-slate-600 dark:text-slate-300">
                            {hallMeta.stage_label}
                          </div>
                          <div className="overflow-x-auto pb-2">
                            <div className="min-w-[460px] space-y-2">
                              {seatsByRow.map(([rowLabel, rowSeats]) => (
                                <div key={rowLabel} className="flex items-center justify-center gap-2">
                                  <span className="w-16 text-left text-[11px] font-bold text-[#5A6478] dark:text-[#8F99AD]">
                                    ردیف {toPersianDigits(rowLabel)}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {rowSeats.map((seat) => {
                                      const st = seat.display_status || seat.status;
                                      const isPermLocked = st === 'permanent_locked';
                                      const isSel = selectedSeatIds.includes(seat.id);
                                      const selectable = !isPermLocked && st === 'available';

                                      let bg = seatColors.available;
                                      if (isPermLocked) bg = seatColors.permanent_locked || '#09090B';
                                      else if (isSel) bg = '#3B6BFF';
                                      else if (st === 'guest') bg = seatColors.guest;
                                      else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                                      return (
                                        <button
                                          key={seat.id}
                                          type="button"
                                          disabled={!selectable}
                                          onClick={() => toggleSeatSelection(seat)}
                                          title={seat.seat_code}
                                          style={{ backgroundColor: bg }}
                                          className={`w-8 h-8 rounded-lg text-[11px] font-data font-bold text-white flex items-center justify-center transition ${
                                            isSel ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105' : ''
                                          } ${
                                            isPermLocked
                                              ? 'border border-zinc-500 opacity-95 cursor-not-allowed'
                                              : selectable
                                                ? 'cursor-pointer hover:opacity-90'
                                                : 'opacity-65 cursor-not-allowed'
                                          }`}
                                        >
                                          {isPermLocked ? <Lock className="w-3 h-3 text-zinc-300" /> : toPersianDigits(seat.seat_number)}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-6 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs">
                      <div className="space-y-1">
                        <div className="font-bold text-[#0E1320] dark:text-white text-sm">سانس بدون صندلی (ظرفیت آزاد)</div>
                        <div className="text-[#5A6478] dark:text-[#8F99AD]">
                          ظرفیت باقی‌مانده: <strong className="font-data tabular-nums">{formatNumberFa(activeIssueSession?.availability?.remaining_capacity || 0)}</strong> بلیت
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="font-semibold">تعداد بلیت:</label>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={capacityQty}
                          onChange={(e) => setCapacityQty(Math.max(1, Math.min(20, Number(e.target.value))))}
                          className="w-24 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121620] font-data text-center font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Buyer Form Sidebar */}
                <form
                  onSubmit={handleOpenConfirm}
                  className="xl:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-4 text-xs"
                >
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-white/5">
                    <UserCheck className="w-4 h-4 text-[#3B6BFF]" />
                    <h2 className="text-sm font-black text-[#0E1320] dark:text-white">مشخصات خریدار و صدور</h2>
                  </div>

                  {hasSeatMap && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[#5A6478] dark:text-[#8F99AD]">تعداد صندلی انتخاب‌شده:</span>
                        <strong className="font-data tabular-nums text-[#3B6BFF] text-sm">
                          {formatNumberFa(selectedSeatIds.length)}
                        </strong>
                      </div>
                      {selectedSeatsList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {selectedSeatsList.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => toggleSeatSelection(st)}
                              className="px-2 py-1 rounded-lg bg-[#3B6BFF]/15 text-[#3B6BFF] font-data text-[11px] font-bold hover:bg-rose-500/15 hover:text-rose-500 transition cursor-pointer"
                            >
                              ردیف {toPersianDigits(st.row_label)} صندلی {toPersianDigits(st.seat_number)} ×
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block font-semibold text-[#5A6478] dark:text-[#8F99AD]">نام *</label>
                    <input
                      required
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="نام کامل خریدار"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B10] text-[#0E1320] dark:text-white"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-semibold text-[#5A6478] dark:text-[#8F99AD]">شماره تماس *</label>
                    <input
                      required
                      dir="ltr"
                      inputMode="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="09123456789"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B10] font-data text-[#0E1320] dark:text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={issuingBusy || !issueSessionId || (hasSeatMap && selectedSeatIds.length === 0)}
                    className="w-full py-3.5 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
                  >
                    بررسی و صدور بلیت
                  </button>
                </form>
              </div>

              {/* Newly Issued Tickets Preview & Instant Unified Multi-Page PDF Download */}
              {justIssued.length > 0 && (() => {
                const sharedNum = justIssued[0]?.ticket_number || '';
                const pdfUrl = sharedNum
                  ? `/api/tickets/by-number/${encodeURIComponent(sharedNum)}/pdf`
                  : `/api/tickets/${justIssued[0].id}/pdf`;
                const pdfFilename = `TIKAMA-${sharedNum || justIssued[0].ticket_code}.pdf`;
                return (
                  <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                          بلیت‌های صادرشده ({formatNumberFa(justIssued.length)} عدد)
                        </h3>
                        {sharedNum && (
                          <div className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
                            شماره بلیت مشترک سفارش:{' '}
                            <span className="font-data font-black text-[#3B6BFF] tabular-nums" dir="ltr">
                              {toPersianDigits(sharedNum)}
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthPdf(pdfUrl, pdfFilename).catch((err: any) =>
                            setBannerMsg({ type: 'err', text: err.message })
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>
                          {justIssued.length > 1
                            ? `دانلود فایل PDF یکپارچه (${formatNumberFa(justIssued.length)} صفحه)`
                            : 'دانلود فایل PDF بلیت'}
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {justIssued.map((t) => (
                        <div
                          key={t.id}
                          className="p-4 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="font-data font-bold text-[#3B6BFF] tabular-nums" dir="ltr">
                              {t.ticket_number ? toPersianDigits(t.ticket_number) : t.ticket_code}
                            </div>
                            <div className="font-bold text-sm text-[#0E1320] dark:text-white truncate">{t.buyer_name}</div>
                            <div className="text-[#5A6478] dark:text-[#8F99AD] tabular-nums">
                              {t.sale_type === 'capacity'
                                ? t.seat_label
                                : `ردیف ${toPersianDigits(t.row_label || '—')} · صندلی ${toPersianDigits(t.seat_number || t.seat_label)}`}
                            </div>
                          </div>
                          {t.qrDataUrl && (
                            <img src={t.qrDataUrl} alt={t.ticket_number || t.ticket_code} className="w-20 h-20 rounded-lg bg-white p-1 shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* ===============================================================
              SECTION 2: بلیت‌های صادرشده (ISSUED TICKETS - STRICTLY 4 DATA FIELDS, ZERO FINANCIALS)
             =============================================================== */}
          {isSectionPermitted && currentSection === 'tickets' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg sm:text-xl font-black text-[#0E1320] dark:text-white">بلیت‌های صادرشده</h1>
                  <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-0.5">
                    لیست بلیت‌های صادرشده توسط شما به تفکیک رویداد و سانس، همراه با امکان دانلود PDF و حذف بلیت.
                  </p>
                </div>
                <div className="px-4 py-2 rounded-xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/25 text-xs font-bold text-[#3B6BFF] tabular-nums">
                  تعداد در سانس انتخاب‌شده: {formatNumberFa(totalInSession)} بلیت
                </div>
              </div>

              {/* Cascading Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">رویداد</label>
                  <select
                    value={ticketsEventId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTicketsEventId(val);
                      const ev = reportEvents.find((x) => String(x.id) === val);
                      setTicketsSessionId(ev?.sessions?.[0] ? String(ev.sessions[0].id) : '');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
                  >
                    <option value="">همه رویدادها</option>
                    {reportEvents.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">سانس</label>
                  <select
                    value={ticketsSessionId}
                    onChange={(e) => setTicketsSessionId(e.target.value)}
                    disabled={!ticketsEventId || ticketSessions.length === 0}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white disabled:opacity-50"
                  >
                    <option value="">همه سانس‌ها</option>
                    {ticketSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {toPersianDigits(s.jalali_date)} · ساعت {toPersianDigits(s.start_time)}
                        {Array.isArray(s.tags) && s.tags.length > 0 ? ` · ${s.tags.map((t) => t.label).join('، ')}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">جستجو (شماره بلیت / نام / صندلی)</label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#5A6478] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={ticketsSearch}
                      onChange={(e) => setTicketsSearch(e.target.value)}
                      placeholder="شماره ۸ رقمی بلیت یا نام خریدار..."
                      className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Grouped Visual Ticket Order/Batch Cards (Zero Financial Data) */}
              <div className="space-y-4">
                {ticketsLoading ? (
                  <div className="p-8 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-center text-xs text-[#5A6478]">
                    در حال بارگذاری بلیت‌ها...
                  </div>
                ) : issuedTickets.length === 0 ? (
                  <div className="p-10 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-center text-xs text-[#5A6478]">
                    هیچ بلیت فعالی برای فیلتر انتخاب‌شده یافت نشد.
                  </div>
                ) : (
                  (() => {
                    const groups: { key: string; code: string; tickets: RepIssuedTicket[] }[] = [];
                    const map = new Map<string, typeof groups[number]>();
                    for (const t of issuedTickets) {
                      const key = t.order_id
                        ? `ord:${t.order_id}`
                        : t.rep_batch_key
                          ? `batch:${t.rep_batch_key}`
                          : t.ticket_number
                            ? `num:${t.ticket_number}`
                            : `single:${t.id}`;
                      let g = map.get(key);
                      if (!g) {
                        g = {
                          key,
                          code: String(t.ticket_number || t.ticket_code || ''),
                          tickets: [],
                        };
                        map.set(key, g);
                        groups.push(g);
                      }
                      g.tickets.push(t);
                    }

                    return groups.map((group, gIdx) => {
                      const first = group.tickets[0];
                      const isExpanded =
                        expandedRepGroups[group.key] !== undefined ? expandedRepGroups[group.key] : gIdx === 0;
                      const dp =
                        first.weekday_fa && first.formatted_date_fa
                          ? { weekdayFa: first.weekday_fa, fullDateFa: first.formatted_date_fa }
                          : formatJalaliWeekdayDate(first.session_date, first.jalali_date);
                      const pdfUrl =
                        group.code && /^\d{8}$/.test(group.code)
                          ? `/api/tickets/by-number/${encodeURIComponent(group.code)}/pdf`
                          : `/api/tickets/${first.id}/pdf`;
                      const pdfFilename = `TIKAMA-${group.code || first.ticket_code}.pdf`;

                      return (
                        <div
                          key={group.key}
                          className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden"
                        >
                          <div className="p-4 sm:p-5 bg-slate-50/90 dark:bg-white/[0.02] border-b border-slate-200/80 dark:border-white/10 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-extrabold text-sm text-[#0E1320] dark:text-white">
                                    {first.event_title}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                    {statusLabelFa(first.status || 'valid')}
                                  </span>
                                </div>
                                <div className="text-xs text-[#5A6478] dark:text-[#8F99AD] font-data">
                                  {dp.weekdayFa ? `${dp.weekdayFa}، ` : ''}
                                  {dp.fullDateFa} · ساعت {toPersianDigits(first.start_time || '—')}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadAuthPdf(pdfUrl, pdfFilename).catch((err: any) =>
                                      setBannerMsg({ type: 'err', text: err.message })
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>
                                    {group.tickets.length > 1
                                      ? `دانلود PDF (${formatNumberFa(group.tickets.length)} بلیت)`
                                      : 'دانلود PDF'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRepGroups((prev) => ({ ...prev, [group.key]: !isExpanded }))
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#090B10] text-xs font-bold text-[#0E1320] dark:text-white cursor-pointer"
                                >
                                  <span>
                                    {isExpanded ? 'بستن بلیت‌ها' : `مشاهده ${formatNumberFa(group.tickets.length)} بلیت`}
                                  </span>
                                  {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-[11px]">
                              <div>
                                <span className="text-[#5A6478] block">کد بلیت / سفارش</span>
                                <strong className="font-data text-[#3B6BFF] tracking-wider" dir="ltr">
                                  {toPersianDigits(group.code)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-[#5A6478] block">نام خریدار</span>
                                <strong className="text-[#0E1320] dark:text-white truncate block">{first.buyer_name}</strong>
                              </div>
                              <div>
                                <span className="text-[#5A6478] block">تاریخ صدور</span>
                                <strong className="font-data text-[#0E1320] dark:text-white tabular-nums">
                                  {first.created_at ? formatJalaliFromIso(first.created_at) : '—'}
                                </strong>
                              </div>
                              <div>
                                <span className="text-[#5A6478] block">تعداد بلیت</span>
                                <strong className="font-data text-[#0E1320] dark:text-white tabular-nums">
                                  {formatNumberFa(group.tickets.length)} بلیت
                                </strong>
                              </div>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="p-4 sm:p-5 space-y-5 bg-slate-100/60 dark:bg-[#090B10]/60">
                              {group.tickets.map((t, idx) => {
                                const isUsed = t.status === 'used';
                                return (
                                  <div key={t.id} className="max-w-[800px] mx-auto space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                                      <span className="font-bold text-[#5A6478] dark:text-slate-300">
                                        {group.tickets.length > 1
                                          ? `بلیت ${formatNumberFa(idx + 1)} از ${formatNumberFa(group.tickets.length)} — `
                                          : ''}
                                        {t.sale_type === 'capacity'
                                          ? t.seat_label || 'پذیرش آزاد'
                                          : `ردیف ${toPersianDigits(t.row_label || '—')} · صندلی ${toPersianDigits(t.seat_number || t.seat_label)}`}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={isUsed}
                                        title={isUsed ? 'بلیت مصرف‌شده قابل حذف نیست' : 'حذف بلیت و آزادسازی صندلی'}
                                        onClick={() => setDeleteTarget(t)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 font-bold text-[11px] hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>{isUsed ? 'مصرف‌شده' : 'حذف این بلیت'}</span>
                                      </button>
                                    </div>
                                    <OfficialTicketCard
                                      ticket={t as unknown as IssuedTicket}
                                      brand={brand}
                                      hidePrice
                                      onPrint={() => window.print()}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()
                )}
              </div>
            </div>
          )}

          {/* ===============================================================
              SECTION 3: گزارش فروش اینترنتی (READ-ONLY ONLINE GATEWAY REPORT)
             =============================================================== */}
          {isSectionPermitted && currentSection === 'online_report' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg sm:text-xl font-black text-[#0E1320] dark:text-white">گزارش فروش اینترنتی</h1>
                  <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-0.5">
                    آمار تجمیعی و سانس به سانس فروش‌های موفق درگاه پرداخت آنلاین پس از کسر کارمزد سایت.
                  </p>
                </div>

                <div className="inline-flex rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setRepReportMode('overall')}
                    className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      repReportMode === 'overall' ? 'bg-[#3B6BFF] text-white' : 'text-[#5A6478] dark:text-[#8F99AD]'
                    }`}
                  >
                    گزارش کلی
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepReportMode('session')}
                    className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                      repReportMode === 'session' ? 'bg-[#3B6BFF] text-white' : 'text-[#5A6478] dark:text-[#8F99AD]'
                    }`}
                  >
                    تفکیک سانس به سانس
                  </button>
                </div>
              </div>

              {/* Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">فیلتر رویداد</label>
                  <select
                    value={repReportEventId}
                    onChange={(e) => {
                      setRepReportEventId(e.target.value);
                      setRepReportSessionId('');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
                  >
                    <option value="">همه رویدادهای مجاز</option>
                    {reportEvents.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">فیلتر سانس</label>
                  <select
                    value={repReportSessionId}
                    onChange={(e) => setRepReportSessionId(e.target.value)}
                    disabled={!repReportEventId || reportSessions.length === 0}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white disabled:opacity-50"
                  >
                    <option value="">همه سانس‌ها</option>
                    {reportSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {toPersianDigits(s.jalali_date)} · ساعت {toPersianDigits(s.start_time)}
                        {Array.isArray(s.tags) && s.tags.length > 0 ? ` · ${s.tags.map((t) => t.label).join('، ')}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <JalaliDateTimePicker
                    label="از تاریخ (شمسی)"
                    gregorianDate={repFromDate}
                    showTime={false}
                    clearable
                    placeholder="انتخاب تاریخ شروع"
                    onChange={(v) => setRepFromDate(v.gregorianDate)}
                    onClear={() => setRepFromDate('')}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <JalaliDateTimePicker
                        label="تا تاریخ (شمسی)"
                        gregorianDate={repToDate}
                        showTime={false}
                        clearable
                        placeholder="انتخاب تاریخ پایان"
                        onChange={(v) => setRepToDate(v.gregorianDate)}
                        onClear={() => setRepToDate('')}
                      />
                    </div>
                    {(repFromDate || repToDate || repReportEventId || repReportSessionId) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRepFromDate('');
                          setRepToDate('');
                          setRepReportEventId('');
                          setRepReportSessionId('');
                        }}
                        title="پاک‌سازی همه فیلترها"
                        className="p-2.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-500 hover:text-rose-500 cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* KPI Totals */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-1">
                  <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD]">تعداد بلیت اینترنتی</div>
                  <div className="text-lg font-black font-data tabular-nums text-[#0E1320] dark:text-white">
                    {formatNumberFa(onlineReport?.summary.online_tickets_count || 0)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-1">
                  <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD]">مجموع فروش اینترنتی</div>
                  <div className="text-lg font-black font-data tabular-nums text-[#3B6BFF]">
                    {formatToman(onlineReport?.summary.total_online_sales_toman || 0)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-1">
                  <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD]">مبلغ کارمزد سایت</div>
                  <div className="text-lg font-black font-data tabular-nums text-amber-500">
                    {formatToman(onlineReport?.summary.total_site_fee_toman || 0)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-emerald-500/30 space-y-1">
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400">مبلغ خالص نهایی</div>
                  <div className="text-lg font-black font-data tabular-nums text-emerald-600 dark:text-emerald-300">
                    {formatToman(onlineReport?.summary.net_final_toman || 0)}
                  </div>
                </div>
              </div>

              {/* Overall Event Breakdown */}
              <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-white/10 flex items-center justify-between">
                  <h2 className="text-sm font-black text-[#0E1320] dark:text-white">خلاصه فروش اینترنتی به تفکیک رویداد</h2>
                  {reportLoading && <span className="text-[11px] text-[#3B6BFF]">در حال محاسبه...</span>}
                </div>

                {!onlineReport || onlineReport.eventsSummary.length === 0 ? (
                  <div className="p-10 text-center text-xs text-[#5A6478]">
                    فروش اینترنتی ثبت‌شده‌ای برای بازه و فیلتر انتخاب‌شده یافت نشد.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-[#090B10] border-b border-slate-200 dark:border-white/10 text-[#5A6478] dark:text-[#8F99AD]">
                        <tr>
                          <th className="py-3.5 px-4 font-bold">عنوان رویداد</th>
                          <th className="py-3.5 px-4 font-bold">درصد کارمزد سایت</th>
                          <th className="py-3.5 px-4 font-bold">تعداد بلیت اینترنتی</th>
                          <th className="py-3.5 px-4 font-bold">مجموع فروش اینترنتی</th>
                          <th className="py-3.5 px-4 font-bold">مبلغ کارمزد سایت</th>
                          <th className="py-3.5 px-4 font-bold">مبلغ خالص نهایی</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {onlineReport.eventsSummary.map((row) => (
                          <tr
                            key={row.event_id}
                            onClick={() => {
                              setRepReportEventId(String(row.event_id));
                              setRepReportMode('session');
                            }}
                            className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] cursor-pointer"
                          >
                            <td className="py-3.5 px-4 font-bold text-[#0E1320] dark:text-white">{row.event_title}</td>
                            <td className="py-3.5 px-4 font-data tabular-nums text-[#5A6478] dark:text-slate-300">
                              {toPersianDigits(row.site_fee_percent)}٪
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums font-bold">
                              {formatNumberFa(row.online_tickets_count)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums font-semibold">
                              {formatToman(row.total_online_sales_toman)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums text-amber-500 font-semibold">
                              {formatToman(row.total_site_fee_toman)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums text-emerald-600 dark:text-emerald-400 font-black">
                              {formatToman(row.net_final_toman)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Per-Session Breakdown (Always visible in session mode or when an event has multiple sessions) */}
              {onlineReport && onlineReport.sessionsBreakdown.length > 0 && (repReportMode === 'session' || repReportEventId) && (
                <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-white/10">
                    <h2 className="text-sm font-black text-[#0E1320] dark:text-white">گزارش سانس به سانس فروش اینترنتی</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-[#090B10] border-b border-slate-200 dark:border-white/10 text-[#5A6478] dark:text-[#8F99AD]">
                        <tr>
                          <th className="py-3.5 px-4 font-bold">رویداد / سانس</th>
                          <th className="py-3.5 px-4 font-bold">درصد کارمزد</th>
                          <th className="py-3.5 px-4 font-bold">تعداد بلیت</th>
                          <th className="py-3.5 px-4 font-bold">فروش اینترنتی</th>
                          <th className="py-3.5 px-4 font-bold">کارمزد سایت</th>
                          <th className="py-3.5 px-4 font-bold">خالص نهایی</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {onlineReport.sessionsBreakdown.map((sr) => (
                          <tr
                            key={sr.session_id}
                            onClick={() => {
                              setRepReportEventId(String(sr.event_id));
                              setRepReportSessionId(String(sr.session_id));
                            }}
                            className={`hover:bg-slate-50/70 dark:hover:bg-white/[0.02] cursor-pointer ${
                              repReportSessionId === String(sr.session_id) ? 'bg-[#3B6BFF]/5' : ''
                            }`}
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-[#0E1320] dark:text-white">{sr.event_title}</div>
                              <div className="text-[11px] text-[#5A6478] dark:text-[#8F99AD] tabular-nums">
                                {toPersianDigits(sr.jalali_date)} · ساعت {toPersianDigits(sr.start_time)}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums">{toPersianDigits(sr.site_fee_percent)}٪</td>
                            <td className="py-3.5 px-4 font-data tabular-nums font-bold">
                              {formatNumberFa(sr.online_tickets_count)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums">
                              {formatToman(sr.total_online_sales_toman)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums text-amber-500">
                              {formatToman(sr.total_site_fee_toman)}
                            </td>
                            <td className="py-3.5 px-4 font-data tabular-nums text-emerald-600 dark:text-emerald-400 font-black">
                              {formatToman(sr.net_final_toman)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              SECTION 4: چک بلیت (CAMERA QR CHECK-IN SCANNER)
             =============================================================== */}
          {isSectionPermitted && currentSection === 'check_in' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg sm:text-xl font-black text-[#0E1320] dark:text-white">چک بلیت و ورود گیت</h1>
                <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-0.5">
                  اسکن زنده QR Code بلیت با دوربین موبایل یا ورود دستی کد برای ثبت ورود در گیت.
                </p>
              </div>
              <EntryScannerView user={user} eventsOverride={reportEvents} compact={true} />
            </div>
          )}
          {/* ===============================================================
              SECTION 5: پشتیبانی و تیکت‌ها (ISOLATED REP SUPPORT)
             =============================================================== */}
          {isSectionPermitted && currentSection === 'support' && (
            <SupportTicketsPanel mode="sales_rep" onUnreadChanged={setUnreadSupport} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#121620]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 px-1.5 py-1.5 flex items-center justify-around">
        {SECTION_META.filter((item) => allowedSections.includes(item.id)).map((item) => {
          const Icon = item.icon;
          const isActive = currentSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setBannerMsg(null);
                onNavigateSection(item.id);
              }}
              className={`relative flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition cursor-pointer ${
                isActive ? 'text-[#3B6BFF]' : 'text-[#5A6478] dark:text-[#8F99AD]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.shortLabel}</span>
              {item.id === 'support' && unreadSupport > 0 && (
                <span className="absolute top-0.5 right-1 px-1 min-w-[16px] h-4 rounded-full bg-rose-500 text-white text-[9px] font-black font-data flex items-center justify-center">
                  {formatNumberFa(unreadSupport)}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Issue Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/15 p-6 space-y-5 shadow-2xl">
            <h3 className="text-base font-black text-[#0E1320] dark:text-white">تایید نهایی صدور بلیت</h3>
            <div className="space-y-2.5 text-xs bg-slate-50 dark:bg-[#090B10] p-4 rounded-2xl border border-slate-200 dark:border-white/10">
              <div className="flex justify-between gap-2">
                <span className="text-[#5A6478]">رویداد:</span>
                <strong className="text-[#0E1320] dark:text-white">{activeIssueEvent?.title}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A6478]">سانس:</span>
                <strong className="tabular-nums text-[#0E1320] dark:text-white">
                  {toPersianDigits(activeIssueSession?.jalali_date)} · {toPersianDigits(activeIssueSession?.start_time)}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A6478]">نام:</span>
                <strong className="text-[#0E1320] dark:text-white">{buyerName.trim()}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A6478]">شماره تماس:</span>
                <strong className="font-data" dir="ltr">{toPersianDigits(normalizeIranMobileClient(mobile))}</strong>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
                <span className="text-[#5A6478]">صندلی / تعداد:</span>
                <strong className="text-[#3B6BFF] tabular-nums">
                  {hasSeatMap
                    ? selectedSeatsList.map((s) => `${toPersianDigits(s.row_label)}-${toPersianDigits(s.seat_number)}`).join('، ')
                    : `${formatNumberFa(capacityQty)} بلیت پذیرش آزاد`}
                </strong>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleConfirmIssue}
                disabled={issuingBusy}
                className="flex-1 py-3 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {issuingBusy ? 'در حال صدور...' : 'تایید و صدور نهایی'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={issuingBusy}
                className="px-4 py-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold text-[#5A6478] dark:text-slate-300 cursor-pointer"
              >
                بازگشت
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Soft Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#121620] border border-rose-500/30 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-500">
              <Trash2 className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-black">تایید حذف بلیت</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#5A6478] dark:text-slate-300">
              آیا از حذف بلیت{' '}
              <strong className="font-data text-[#0E1320] dark:text-white tabular-nums" dir="ltr">
                {deleteTarget.ticket_number ? toPersianDigits(deleteTarget.ticket_number) : deleteTarget.ticket_code}
              </strong>{' '}
              به نام <strong className="text-[#0E1320] dark:text-white">{deleteTarget.buyer_name}</strong> اطمینان دارید؟ پس از حذف، صندلی مربوطه بلافاصله آزاد خواهد شد.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleConfirmDeleteTicket}
                disabled={deleteBusy}
                className="flex-1 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {deleteBusy ? 'در حال حذف...' : 'تایید و حذف بلیت'}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleteBusy}
                className="px-4 py-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold text-[#5A6478] dark:text-slate-300 cursor-pointer"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
