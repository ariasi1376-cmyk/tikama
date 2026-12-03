import {
  AlertCircle,
  ArrowUpLeft,
  CheckCircle2,
  Gift,
  Lock,
  Printer,
  ShieldCheck,
  Ticket,
  Unlock,
  Wallet,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type { EventItem, EventSession, HallSeat, IssuedTicket, SeatColors, SeatLockRecord } from '../types/tikama';

interface SalesRepPanelProps {
  onOpenEvent: (ev: EventItem) => void;
  seatColors?: SeatColors;
  maxRepLockMinutes?: number;
}

const DEFAULT_COLORS: SeatColors = {
  available: '#10B981',
  sold: '#EF4444',
  guest: '#8B5CF6',
  locked: '#F97316',
  held: '#EAB308',
};

export const SalesRepPanel: React.FC<SalesRepPanelProps> = ({
  onOpenEvent,
  seatColors = DEFAULT_COLORS,
  maxRepLockMinutes = 120,
}) => {
  const [tab, setTab] = useState<'overview' | 'guest' | 'locks'>('overview');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Guest ticket & seat locking workspace state
  const [selectedEventId, setSelectedEventId] = useState<number>(0);
  const [selectedSessionId, setSelectedSessionId] = useState<number>(0);
  const [seats, setSeats] = useState<HallSeat[]>([]);
  const [hasSeatMap, setHasSeatMap] = useState(true);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [guestQty, setGuestQty] = useState(1);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [lockDuration, setLockDuration] = useState(Math.min(30, maxRepLockMinutes));
  const [lockNote, setLockNote] = useState('');
  const [myGuestTickets, setMyGuestTickets] = useState<IssuedTicket[]>([]);
  const [myLocks, setMyLocks] = useState<SeatLockRecord[]>([]);
  const [justIssuedGuests, setJustIssuedGuests] = useState<IssuedTicket[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/rep/dashboard');
      setData(res);
      if (res.events?.[0] && !selectedEventId) {
        setSelectedEventId(res.events[0].id);
        if (res.events[0].sessions?.[0]) {
          setSelectedSessionId(res.events[0].sessions[0].id);
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadSeats = async (sid: number) => {
    if (!sid) return;
    setSelectedSeatIds([]);
    try {
      const res = await apiRequest<{ seats: HallSeat[]; hasSeatMap: boolean }>(`/api/sessions/${sid}/seats`);
      setSeats(res.seats || []);
      setHasSeatMap(Boolean(res.hasSeatMap));
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err.message });
    }
  };

  const loadGuestTickets = async () => {
    try {
      const res = await apiRequest<{ tickets: IssuedTicket[] }>('/api/rep/guest-tickets');
      setMyGuestTickets(res.tickets || []);
    } catch {
      // ignore if permission not granted
    }
  };

  const loadLocks = async () => {
    try {
      const res = await apiRequest<{ locks: SeatLockRecord[] }>('/api/rep/seat-locks');
      setMyLocks(res.locks || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    if (tab === 'guest') loadGuestTickets();
    if (tab === 'locks') loadLocks();
    if ((tab === 'guest' || tab === 'locks') && selectedSessionId) {
      loadSeats(selectedSessionId);
    }
  }, [tab, selectedSessionId]);

  const activeEvent: EventItem | null = useMemo(
    () => (data?.events || []).find((e: EventItem) => e.id === selectedEventId) || null,
    [data, selectedEventId]
  );

  const activeSessions: EventSession[] = activeEvent?.sessions || [];

  const seatsByRow = useMemo(() => {
    const map = new Map<string, HallSeat[]>();
    for (const s of seats) {
      const list = map.get(s.row_label) || [];
      list.push(s);
      map.set(s.row_label, list);
    }
    return Array.from(map.entries());
  }, [seats]);

  const handleEventChange = (evId: number) => {
    setSelectedEventId(evId);
    const ev = (data?.events || []).find((x: EventItem) => x.id === evId);
    const firstSid = ev?.sessions?.[0]?.id || 0;
    setSelectedSessionId(firstSid);
  };

  const toggleSeatSelection = (seat: HallSeat) => {
    const st = seat.display_status || seat.status;
    // For guest issuance, allow selecting available OR my own locked seats; for locking, only available
    const selectable = st === 'available' || (tab === 'guest' && st === 'locked' && seat.is_mine);
    if (!selectable) return;
    setSelectedSeatIds((prev) => (prev.includes(seat.id) ? prev.filter((id) => id !== seat.id) : [...prev, seat.id]));
  };

  const handleIssueGuestTickets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setBusy(true);
    setActionMsg(null);
    try {
      const res = await apiRequest<{ tickets: IssuedTicket[] }>('/api/rep/guest-tickets', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSessionId,
          seatIds: hasSeatMap ? selectedSeatIds : undefined,
          quantity: hasSeatMap ? undefined : guestQty,
          guestName: guestName.trim() || 'مهمان ویژه',
          guestMobile: guestMobile.trim(),
        }),
      });
      setJustIssuedGuests(res.tickets || []);
      setActionMsg({ type: 'ok', text: `${formatNumberFa(res.tickets.length)} بلیت مهمان با QR معتبر صادر و در دیتابیس ثبت شد.` });
      setGuestName('');
      setGuestMobile('');
      setSelectedSeatIds([]);
      await Promise.all([loadSeats(selectedSessionId), loadGuestTickets(), loadDashboard()]);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleLockSeats = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || selectedSeatIds.length === 0) return;
    setBusy(true);
    setActionMsg(null);
    try {
      await apiRequest('/api/rep/seat-locks', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: selectedSessionId,
          seatIds: selectedSeatIds,
          durationMinutes: lockDuration,
          note: lockNote.trim(),
        }),
      });
      setActionMsg({
        type: 'ok',
        text: `${formatNumberFa(selectedSeatIds.length)} صندلی به مدت ${formatNumberFa(lockDuration)} دقیقه بدون صدور بلیت قفل شد.`,
      });
      setLockNote('');
      setSelectedSeatIds([]);
      await Promise.all([loadSeats(selectedSessionId), loadLocks(), loadDashboard()]);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseMyLock = async (lockId: number) => {
    setActionMsg(null);
    try {
      await apiRequest(`/api/rep/seat-locks/${lockId}/release`, { method: 'POST' });
      setActionMsg({ type: 'ok', text: 'قفل صندلی با موفقیت آزاد شد و صندلی مجدداً در دسترس قرار گرفت.' });
      await Promise.all([loadSeats(selectedSessionId), loadLocks(), loadDashboard()]);
    } catch (err: any) {
      setActionMsg({ type: 'err', text: err.message });
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1360px] px-6 py-12">
        <div className="h-48 rounded-2xl bg-slate-200 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16 text-center space-y-3">
        <p className="text-sm text-rose-500">{error || 'اطلاعات نماینده یافت نشد.'}</p>
      </div>
    );
  }

  const renderInteractiveSeatMap = () => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.available }} /> آزاد
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded bg-[var(--tikama-primary)]" /> انتخاب‌شده
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.guest }} /> مهمان شما
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.locked }} /> قفل شما
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-3.5 rounded" style={{ backgroundColor: seatColors.sold }} /> اشغال‌شده / فروخته‌شده
        </span>
      </div>

      <div className="mx-auto max-w-md py-2 text-center rounded-b-2xl border-b-2 border-[var(--tikama-primary)] bg-slate-100 dark:bg-[#090B14] text-xs font-bold text-slate-600 dark:text-slate-300">
        صحنه اجرا / STAGE
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="min-w-[500px] space-y-2">
          {seatsByRow.map(([rowLabel, rowSeats]) => (
            <div key={rowLabel} className="flex items-center justify-center gap-2">
              <span className="w-16 text-left text-[11px] font-bold text-slate-500">ردیف {rowLabel}</span>
              <div className="flex items-center gap-1.5">
                {rowSeats.map((seat) => {
                  const st = seat.display_status || seat.status;
                  const isSel = selectedSeatIds.includes(seat.id);
                  const selectable = st === 'available' || (tab === 'guest' && st === 'locked' && seat.is_mine);
                  let bg = seatColors.available;
                  if (isSel) bg = 'var(--tikama-primary)';
                  else if (st === 'guest') bg = seatColors.guest;
                  else if (st === 'locked') bg = seatColors.locked;
                  else if (st === 'held') bg = seatColors.held;
                  else if (st === 'sold' || st === 'blocked') bg = seatColors.sold;

                  const tooltip =
                    st === 'guest' && seat.guest_buyer_name
                      ? `${seat.seat_code} | بلیت مهمان شما: ${seat.guest_buyer_name}`
                      : st === 'locked' && seat.is_mine
                        ? `${seat.seat_code} | قفل‌شده توسط شما (${seat.lock_note || 'بدون توضیح'})`
                        : `${seat.seat_code} | ${seat.section_name}`;

                  return (
                    <button
                      key={seat.id}
                      type="button"
                      disabled={!selectable}
                      onClick={() => toggleSeatSelection(seat)}
                      title={tooltip}
                      style={{ backgroundColor: bg }}
                      className={`w-8 h-8 rounded-lg text-[11px] font-data font-bold text-white transition ${
                        isSel ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105' : ''
                      } ${selectable ? 'cursor-pointer hover:opacity-90' : 'opacity-65 cursor-not-allowed'}`}
                    >
                      {seat.seat_number}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">پنل نماینده فروش تیکاما</h1>
          <p className="text-xs text-slate-500 mt-1 font-data">
            کد نمایندگی: {data.repCode} · دسترسی‌های مجاز (RBAC): {formatNumberFa(data.permissions?.length)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { id: 'overview' as const, label: 'داشبورد و فروش', icon: Ticket },
            { id: 'guest' as const, label: 'صدور بلیت مهمان', icon: Gift },
            { id: 'locks' as const, label: 'قفل صندلی بدون بلیت', icon: Lock },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setActionMsg(null);
                  setSelectedSeatIds([]);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-[var(--tikama-primary)] text-white shadow'
                    : 'bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {actionMsg && (
        <div
          className={`flex items-center gap-2 p-3.5 rounded-xl text-xs font-semibold ${
            actionMsg.type === 'ok'
              ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {actionMsg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{actionMsg.text}</span>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">فروش امروز</div>
              <div className="text-base font-black text-slate-900 dark:text-white font-data">{formatToman(data.stats?.today_sales)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">فروش ماهانه</div>
              <div className="text-base font-black text-slate-900 dark:text-white font-data">{formatToman(data.stats?.monthly_sales)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">مجموع فروش / بلیت</div>
              <div className="text-base font-black text-slate-900 dark:text-white font-data">
                {formatToman(data.stats?.total_sales)} ({formatNumberFa(data.stats?.total_tickets)})
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">بلیت مهمان صادرشده</div>
              <div className="text-base font-black text-violet-500 font-data">{formatNumberFa(data.stats?.guest_tickets || 0)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">قفل صندلی فعال</div>
              <div className="text-base font-black text-orange-500 font-data">{formatNumberFa(data.stats?.active_locks || 0)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
              <div className="text-[11px] text-slate-500">پورسانت تسویه‌نشده</div>
              <div className="text-base font-black text-amber-500 font-data">
                {data.commStats ? formatToman(data.commStats.unsettled_amount) : 'عدم دسترسی'}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">رویدادهای مجاز برای فروش بلیت</h2>
            {data.events.length === 0 ? (
              <p className="text-xs text-slate-500 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
                هیچ رویدادی به سطح دسترسی شما اختصاص داده نشده است.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {data.events.map((ev: EventItem) => (
                  <div
                    key={ev.id}
                    onClick={() => onOpenEvent(ev)}
                    className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 hover:border-[var(--tikama-primary)] transition cursor-pointer flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="text-xs text-slate-500">{ev.category_name} · {ev.city}</div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{ev.title}</h3>
                      <div className="text-xs text-slate-400 font-data">{ev.jalali_date_label}</div>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/10 text-xs">
                      <span className="font-bold font-data">{formatToman(ev.base_price_toman)}</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--tikama-primary)]">
                        <span>فروش بلیت</span>
                        <ArrowUpLeft className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
            <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Ticket className="w-4 h-4 text-[var(--tikama-primary)]" />
                <span>سفارش‌های اخیر</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr><th className="py-2 px-2">سفارش</th><th className="py-2 px-2">رویداد</th><th className="py-2 px-2">خریدار</th><th className="py-2 px-2">مبلغ</th><th className="py-2 px-2">وضعیت</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {data.orders.map((o: any) => (
                      <tr key={o.id}>
                        <td className="py-2.5 px-2 font-data">{o.order_number}</td>
                        <td className="py-2.5 px-2">{o.event_title}</td>
                        <td className="py-2.5 px-2">{o.buyer_name} ({o.buyer_mobile})</td>
                        <td className="py-2.5 px-2 font-data font-semibold">{formatToman(o.total_toman)}</td>
                        <td className="py-2.5 px-2">{statusLabelFa(o.status)}</td>
                      </tr>
                    ))}
                    {data.orders.length === 0 && (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-500">هنوز سفارشی ثبت نشده است.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Wallet className="w-4 h-4 text-emerald-500" />
                <span>دفتر پورسانت</span>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {data.commissions.map((c: any) => (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{c.event_title}</div>
                      <div className="text-[11px] text-slate-400">{c.calculation_rule} · {formatJalaliFromIso(c.created_at)}</div>
                    </div>
                    <div className="text-left">
                      <div className="font-bold text-emerald-500 font-data">{formatToman(c.commission_toman)}</div>
                      <div className="text-[10px] text-slate-400">{statusLabelFa(c.status)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GUEST TICKET ISSUANCE (ZERO PAYMENT, REAL QR, PRIVACY ISOLATION) */}
      {tab === 'guest' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Gift className="w-5 h-5 text-violet-500" />
                  صدور مستقیم بلیت مهمان (بدون درگاه پرداخت و با QR معتبر)
                </h2>
                <span className="text-[11px] text-slate-400">جزئیات بلیت‌های مهمان شما فقط برای شما و سوپر ادمین قابل مشاهده است.</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <select
                  value={selectedEventId}
                  onChange={(e) => handleEventChange(Number(e.target.value))}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                >
                  {data.events.map((ev: EventItem) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(Number(e.target.value))}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                >
                  {activeSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} — {s.jalali_date} ساعت {s.start_time}
                    </option>
                  ))}
                </select>
              </div>

              {hasSeatMap ? (
                renderInteractiveSeatMap()
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 flex items-center justify-between text-xs">
                  <span className="font-bold">تعداد بلیت مهمان (ظرفیت آزاد):</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={guestQty}
                    onChange={(e) => setGuestQty(Math.max(1, Math.min(20, Number(e.target.value))))}
                    className="w-24 px-3 py-2 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#090B14] font-data text-center"
                  />
                </div>
              )}
            </div>

            <form
              onSubmit={handleIssueGuestTickets}
              className="lg:col-span-4 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs"
            >
              <h3 className="text-sm font-black text-slate-900 dark:text-white">مشخصات مهمان (اختیاری)</h3>
              <div>
                <label className="block text-slate-500 mb-1">نام مهمان</label>
                <input
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="مهمان ویژه"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">شماره موبایل مهمان (اختیاری)</label>
                <input
                  dir="ltr"
                  value={guestMobile}
                  onChange={(e) => setGuestMobile(e.target.value)}
                  placeholder="0912..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-data"
                />
              </div>
              <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-700 dark:text-violet-300 space-y-1">
                <div>تعداد انتخاب‌شده: <strong className="font-data">{formatNumberFa(hasSeatMap ? selectedSeatIds.length : guestQty)}</strong> بلیت</div>
                <div>مبلغ مالی: <strong>۰ تومان (بلیت مهمان - بدون ثبت درآمد)</strong></div>
              </div>
              <button
                type="submit"
                disabled={busy || (hasSeatMap && selectedSeatIds.length === 0)}
                className="w-full py-3 rounded-xl bg-violet-600 text-white font-bold hover:bg-violet-500 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'در حال صدور...' : 'صدور فوری بلیت مهمان با QR'}
              </button>
            </form>
          </div>

          {justIssuedGuests.length > 0 && (
            <div className="p-5 rounded-2xl bg-violet-500/10 border border-violet-500/30 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-violet-700 dark:text-violet-300">بلیت‌های مهمان صادرشده (آماده چاپ)</h3>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold"
                >
                  <Printer className="w-4 h-4" /> چاپ بلیت‌ها
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {justIssuedGuests.map((t) => (
                  <div key={t.id} className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <div className="font-bold text-violet-600 dark:text-violet-400">بلیت مهمان (Guest)</div>
                      <div className="font-bold text-sm">{t.buyer_name}</div>
                      <div className="font-data text-slate-500">صندلی: {t.seat_label} · کد: {t.ticket_code}</div>
                    </div>
                    {t.qrDataUrl && <img src={t.qrDataUrl} alt={t.ticket_code} className="w-24 h-24 rounded-lg bg-white p-1" />}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* My Issued Guest Tickets Table */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">بلیت‌های مهمان صادرشده توسط شما ({formatNumberFa(myGuestTickets.length)})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <tr><th className="p-2.5">کد بلیت</th><th className="p-2.5">رویداد / سانس</th><th className="p-2.5">صندلی</th><th className="p-2.5">مهمان</th><th className="p-2.5">وضعیت</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {myGuestTickets.map((t) => (
                    <tr key={t.id}>
                      <td className="p-2.5 font-data font-bold text-violet-500">{t.ticket_code}</td>
                      <td className="p-2.5">{t.event_title} ({t.jalali_date} · {t.start_time})</td>
                      <td className="p-2.5 font-data">{t.seat_label}</td>
                      <td className="p-2.5">{t.buyer_name}</td>
                      <td className="p-2.5">{statusLabelFa(t.status)}</td>
                    </tr>
                  ))}
                  {myGuestTickets.length === 0 && (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-400">هنوز بلیت مهمانی صادر نکرده‌اید.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SEAT LOCKING WITHOUT TICKET (STRICT OWNERSHIP) */}
      {tab === 'locks' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Lock className="w-5 h-5 text-orange-500" />
                  قفل موقت صندلی بدون صدور بلیت
                </h2>
                <span className="text-[11px] text-slate-400">بدون QR، بدون فروش و بدون درآمد · آزادسازی خودکار پس از انقضا</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <select
                  value={selectedEventId}
                  onChange={(e) => handleEventChange(Number(e.target.value))}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                >
                  {data.events.map((ev: EventItem) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(Number(e.target.value))}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                >
                  {activeSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} — {s.jalali_date} ساعت {s.start_time}
                    </option>
                  ))}
                </select>
              </div>

              {hasSeatMap ? renderInteractiveSeatMap() : <p className="text-xs text-amber-500">این سانس نقشه صندلی ندارد.</p>}
            </div>

            <form
              onSubmit={handleLockSeats}
              className="lg:col-span-4 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs"
            >
              <h3 className="text-sm font-black text-slate-900 dark:text-white">تنظیمات قفل صندلی</h3>
              <div>
                <label className="block text-slate-500 mb-1">مدت زمان قفل (دقیقه — حداکثر {formatNumberFa(maxRepLockMinutes)} دقیقه)</label>
                <input
                  type="number"
                  min={5}
                  max={maxRepLockMinutes}
                  value={lockDuration}
                  onChange={(e) => setLockDuration(Math.max(5, Math.min(maxRepLockMinutes, Number(e.target.value))))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-data"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">توضیح قفل (اختیاری - فقط برای شما و مدیر)</label>
                <input
                  value={lockNote}
                  onChange={(e) => setLockNote(e.target.value)}
                  placeholder="مثلاً: نگهداری برای مهمانان سازمان..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
              </div>
              <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 text-orange-700 dark:text-orange-300">
                تعداد صندلی انتخابی برای قفل: <strong className="font-data">{formatNumberFa(selectedSeatIds.length)}</strong>
              </div>
              <button
                type="submit"
                disabled={busy || selectedSeatIds.length === 0}
                className="w-full py-3 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'در حال قفل کردن...' : 'قفل کردن صندلی‌های انتخابی'}
              </button>
            </form>
          </div>

          {/* My Seat Locks Table */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">قفل‌های صندلی ثبت‌شده توسط شما ({formatNumberFa(myLocks.length)})</h3>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500">
                <ShieldCheck className="w-3.5 h-3.5" /> فقط قفل‌های خودتان قابل مشاهده و آزادسازی است
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <tr><th className="p-2.5">رویداد / سانس</th><th className="p-2.5">صندلی</th><th className="p-2.5">مدت</th><th className="p-2.5">زمان انقضا</th><th className="p-2.5">وضعیت</th><th className="p-2.5">عملیات</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {myLocks.map((lk) => (
                    <tr key={lk.id}>
                      <td className="p-2.5">{lk.event_title} ({lk.jalali_date} · {lk.start_time})</td>
                      <td className="p-2.5 font-data font-bold text-orange-500">{lk.seat_code}</td>
                      <td className="p-2.5 font-data">{formatNumberFa(lk.duration_minutes)} دقیقه</td>
                      <td className="p-2.5 font-data">{formatJalaliFromIso(lk.expires_at)}</td>
                      <td className="p-2.5 font-bold">
                        {lk.status === 'active' ? 'فعال (قفل)' : lk.status === 'expired' ? 'منقضی‌شده' : 'آزادشده'}
                      </td>
                      <td className="p-2.5">
                        {lk.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleReleaseMyLock(lk.id)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-orange-500/15 text-orange-600 dark:text-orange-400 font-bold hover:bg-orange-500/25 cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5" /> باز کردن قفل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {myLocks.length === 0 && (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400">قفل صندلی ثبت نشده است.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
