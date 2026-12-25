import { AlertTriangle, Ban, CheckCircle2, QrCode, RefreshCw, ScanLine, ShieldCheck, Ticket, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, statusLabelFa, toPersianDigits } from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import type { AuthUser, EventItem, EventSession, ScannerSessionStats, ScannerVerifyResult } from '../types/tikama';
import { QrCameraScanner, playScanFeedbackTone } from './QrCameraScanner';

interface EntryScannerViewProps {
  user?: AuthUser | null;
  eventsOverride?: EventItem[];
  compact?: boolean;
}

export const EntryScannerView: React.FC<EntryScannerViewProps> = ({ user, eventsOverride, compact = false }) => {
  const [events, setEvents] = useState<EventItem[]>(eventsOverride || []);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [sessionStats, setSessionStats] = useState<ScannerSessionStats | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const [lastVerifyCode, setLastVerifyCode] = useState('');
  const [lastMethod, setLastMethod] = useState<'manual' | 'qr'>('manual');
  const [result, setResult] = useState<ScannerVerifyResult | null>(null);
  const [error, setError] = useState('');
  const [confirmedMsg, setConfirmedMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (eventsOverride) {
      setEvents(eventsOverride);
      return;
    }
    const endpoint = user?.role === 'sales_rep' ? '/api/rep/events' : '/api/events';
    apiRequest<{ events: EventItem[] }>(endpoint)
      .then((res) => setEvents(res.events || []))
      .catch(() => {});
  }, [eventsOverride, user?.role]);

  useEffect(() => {
    setSelectedSessionId('');
    setSessionStats(null);
    if (!selectedEventId) {
      setSessions([]);
      return;
    }
    const ev = events.find((e) => String(e.id) === selectedEventId);
    if (ev?.sessions && ev.sessions.length > 0) {
      setSessions(ev.sessions);
      return;
    }
    if (!ev?.slug) return;
    apiRequest<{ sessions: EventSession[] }>(`/api/events/${encodeURIComponent(ev.slug)}?include_started=1`)
      .then((res) => setSessions(res.sessions || []))
      .catch(() => setSessions([]));
  }, [selectedEventId, events]);

  const loadSessionStats = useCallback(async (sid: string) => {
    if (!sid) {
      setSessionStats(null);
      return;
    }
    try {
      const stats = await apiRequest<ScannerSessionStats>(`/api/scanner/session-stats?sessionId=${encodeURIComponent(sid)}`);
      setSessionStats(stats);
    } catch {
      setSessionStats(null);
    }
  }, []);

  useEffect(() => {
    loadSessionStats(selectedSessionId);
  }, [selectedSessionId, loadSessionStats]);

  const verifyCode = useCallback(
    async (rawCode: string, method: 'manual' | 'qr' = 'manual') => {
      const trimmed = rawCode.trim();
      if (!trimmed || busy) return;
      setBusy(true);
      setError('');
      setConfirmedMsg('');
      setResult(null);
      setCodeInput(trimmed);
      setLastVerifyCode(trimmed);
      setLastMethod(method);
      try {
        const res = await apiRequest<ScannerVerifyResult>('/api/scanner/verify', {
          method: 'POST',
          body: JSON.stringify({
            code: trimmed,
            expectedEventId: selectedEventId ? Number(selectedEventId) : undefined,
            expectedSessionId: selectedSessionId ? Number(selectedSessionId) : undefined,
          }),
        });
        setResult(res);
        playScanFeedbackTone(res.valid ? 'valid' : 'error');
      } catch (err: any) {
        setError(err.message || 'خطا در بررسی بلیت');
        playScanFeedbackTone('error');
      } finally {
        setBusy(false);
      }
    },
    [busy, selectedEventId, selectedSessionId]
  );

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    await verifyCode(codeInput, 'manual');
  }

  async function handleConfirmEntry() {
    if (!result?.ticket) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ checkedInCount: number; ticket: ScannerVerifyResult['ticket'] }>('/api/scanner/confirm-entry', {
        method: 'POST',
        body: JSON.stringify({
          ticketNumber: result.ticket.ticket_number,
          code: lastVerifyCode || result.ticket.ticket_number,
          ticketId: result.ticket.id,
          method: lastMethod,
          expectedEventId: selectedEventId ? Number(selectedEventId) : undefined,
          expectedSessionId: selectedSessionId ? Number(selectedSessionId) : undefined,
        }),
      });
      const count = res.checkedInCount || result.ticket.total_tickets_count || 1;
      setResult({
        valid: false,
        outcome: 'already_used',
        reason:
          count > 1
            ? `ورود تمام ${formatNumberFa(count)} بلیت این سفارش با موفقیت ثبت شد.`
            : 'ورود با موفقیت ثبت شد — بلیت مصرف‌شده گردید.',
        checks: result.checks ? { ...result.checks, notUsed: false } : undefined,
        ticket: res.ticket ? { ...result.ticket, ...res.ticket } : result.ticket,
      });
      setConfirmedMsg(
        count > 1
          ? `ورود ${formatNumberFa(count)} صندلی این سفارش ثبت و بلیت ابطال گردید.`
          : 'ورود با موفقیت ثبت و بلیت ابطال گردید.'
      );
      playScanFeedbackTone('valid');
      if (selectedSessionId) {
        await loadSessionStats(selectedSessionId);
      }
    } catch (err: any) {
      setError(err.message);
      playScanFeedbackTone('error');
    } finally {
      setBusy(false);
    }
  }

  const resetToScan = () => {
    setResult(null);
    setError('');
    setConfirmedMsg('');
    setCodeInput('');
    setLastVerifyCode('');
  };

  const outcome = result?.outcome || (result?.valid ? 'valid' : 'invalid');
  const cardTheme =
    outcome === 'valid'
      ? 'bg-emerald-500/10 border-emerald-500/40'
      : outcome === 'wrong_session'
        ? 'bg-orange-500/10 border-orange-500/40'
        : outcome === 'already_used'
          ? 'bg-amber-500/10 border-amber-500/40'
          : 'bg-rose-500/10 border-rose-500/40';

  const outcomeTitle =
    outcome === 'valid'
      ? 'بلیت معتبر است — مجاز به ورود'
      : outcome === 'already_used'
        ? 'این بلیت قبلاً استفاده شده است'
        : outcome === 'wrong_session'
          ? 'بلیت متعلق به سانس دیگری است'
          : 'بلیت معتبر نیست';

  const checkRows = result?.checks
    ? [
        { label: 'اصالت و امضای امنیتی بلیت / QR', ok: result.checks.qrIntegrity },
        { label: 'تطابق با رویداد فعال گیت', ok: result.checks.eventMatch },
        { label: 'تطابق با سانس فعال گیت', ok: result.checks.sessionMatch && result.checks.sessionActive },
        { label: 'تأیید پرداخت و اعتبار صدور', ok: result.checks.paymentValid },
        { label: 'عدم استفاده قبلی بلیت', ok: result.checks.notUsed },
      ]
    : [];

  const ticketDateDisplay = result?.ticket
    ? result.ticket.weekday_fa && result.ticket.formatted_date_fa
      ? { weekdayFa: result.ticket.weekday_fa, fullDateFa: result.ticket.formatted_date_fa }
      : formatJalaliWeekdayDate(result.ticket.session_date, result.ticket.jalali_date)
    : null;

  const groupSeats = result?.ticket?.seats || [];
  const totalCount = result?.ticket?.total_tickets_count || Math.max(1, groupSeats.length);

  return (
    <div className={compact ? 'space-y-5' : 'mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-6'}>
      {!compact && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xl font-black text-[#0E1320] dark:text-white">
            <QrCode className="w-6 h-6 text-[#3B6BFF]" />
            <h1>چک بلیت و اسکنر ورود (Check-In)</h1>
          </div>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            دوربین را روی QR Code بلیت بگیرید یا شماره بلیت ۸ رقمی را به‌صورت دستی وارد کنید.
          </p>
        </div>
      )}

      {/* Gate Scope Selectors & Live Session Check-in Stats */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] text-[#5A6478] dark:text-[#8F99AD] font-semibold">انتخاب رویداد گیت</label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs text-[#0E1320] dark:text-white"
            >
              <option value="">همه رویدادهای مجاز</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[#5A6478] dark:text-[#8F99AD] font-semibold">انتخاب سانس فعال گیت</label>
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              disabled={!selectedEventId || sessions.length === 0}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs text-[#0E1320] dark:text-white disabled:opacity-50"
            >
              <option value="">همه سانس‌های رویداد</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {toPersianDigits(s.jalali_date)} · ساعت {toPersianDigits(s.start_time)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {sessionStats && (
          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-white/5 text-center">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10]">
              <div className="text-[10px] text-[#5A6478] dark:text-[#8F99AD]">کل بلیت صادرشده</div>
              <div className="text-base font-black font-data tabular-nums text-[#0E1320] dark:text-white mt-0.5">
                {formatNumberFa(sessionStats.total_issued)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-500/10">
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400">وارد شده</div>
              <div className="text-base font-black font-data tabular-nums text-emerald-600 dark:text-emerald-300 mt-0.5">
                {formatNumberFa(sessionStats.checked_in_count)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#3B6BFF]/10">
              <div className="text-[10px] text-[#3B6BFF]">باقی‌مانده</div>
              <div className="text-base font-black font-data tabular-nums text-[#3B6BFF] mt-0.5">
                {formatNumberFa(sessionStats.remaining_check_in)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Camera Scanner + Manual 8-Digit Ticket Number Form */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-4">
        <QrCameraScanner
          onDetected={(payload) => verifyCode(payload, 'qr')}
          paused={Boolean(result) || busy}
          autoStart={true}
        />

        <form onSubmit={handleManualSubmit} className="pt-3 border-t border-slate-100 dark:border-white/5 flex flex-col sm:flex-row gap-2.5">
          <input
            required
            dir="ltr"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="شماره بلیت ۸ رقمی را وارد کنید (مثلاً 48291053) یا کد QR را اسکن کنید"
            className="flex-1 px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data text-xs sm:text-sm text-[#0E1320] dark:text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-3 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <ScanLine className="w-4 h-4" />
            <span>{busy ? 'در حال بررسی...' : 'بررسی بلیت'}</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <XCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={resetToScan}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-xs font-bold shrink-0 cursor-pointer"
          >
            اسکن مجدد
          </button>
        </div>
      )}

      {confirmedMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span className="font-bold">{confirmedMsg}</span>
          </div>
          <button
            type="button"
            onClick={resetToScan}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>اسکن بلیت بعدی</span>
          </button>
        </div>
      )}

      {result && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="نتیجه اسکن بلیت"
        >
          <div className={`w-full max-w-2xl max-h-[94vh] flex flex-col rounded-3xl border-2 shadow-2xl overflow-hidden bg-white dark:bg-[#0F131F] ${cardTheme}`}>
            {/* Prominent Status Banner */}
            <div
              className={`px-5 sm:px-7 py-5 flex items-center justify-between gap-3 text-white shrink-0 ${
                outcome === 'valid'
                  ? 'bg-emerald-600'
                  : outcome === 'wrong_session'
                    ? 'bg-orange-600'
                    : outcome === 'already_used'
                      ? 'bg-amber-600'
                      : 'bg-rose-600'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {outcome === 'valid' ? (
                  <CheckCircle2 className="w-9 h-9 shrink-0" />
                ) : outcome === 'wrong_session' ? (
                  <AlertTriangle className="w-9 h-9 shrink-0" />
                ) : outcome === 'already_used' ? (
                  <Ban className="w-9 h-9 shrink-0" />
                ) : (
                  <XCircle className="w-9 h-9 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-lg sm:text-2xl font-black leading-tight">{outcomeTitle}</div>
                  {result.reason && <div className="text-xs sm:text-sm opacity-95 mt-0.5 font-medium">{result.reason}</div>}
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5">
              {confirmedMsg && (
                <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-sm text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>{confirmedMsg}</span>
                </div>
              )}

              {result.ticket ? (
                <>
                  {/* Ticket Number, Order Code & Total Count */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">شماره بلیت</div>
                      <div className="font-data text-lg sm:text-xl font-black tracking-widest text-[#0E1320] dark:text-white mt-0.5" dir="ltr">
                        {toPersianDigits(result.ticket.ticket_number || result.ticket.ticket_code)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">کد سفارش</div>
                      <div className="font-data text-sm sm:text-base font-black text-[#3B6BFF] mt-1 truncate" dir="ltr">
                        {toPersianDigits(result.ticket.order_number || result.ticket.ticket_number || '—')}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/30">
                      <div className="text-[11px] text-[#3B6BFF] font-semibold">تعداد کل بلیت‌های سفارش</div>
                      <div className="font-data text-xl sm:text-2xl font-black text-[#3B6BFF] mt-0.5">
                        {formatNumberFa(totalCount)} بلیت
                      </div>
                    </div>
                  </div>

                  {/* HUGE Row & Seat Numbers for ALL Seats in This Order */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 dark:bg-[#090B14] border-2 border-[#3B6BFF]/40 text-white space-y-3">
                    <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-slate-200">
                      <span className="flex items-center gap-2">
                        <Ticket className="w-4 h-4 text-sky-400" />
                        <span>ردیف و شماره صندلی‌های این سفارش</span>
                      </span>
                      <span className="font-data text-sky-300">{formatNumberFa(totalCount)} صندلی</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {groupSeats.length > 0 ? (
                        groupSeats.map((s) => (
                          <div
                            key={s.id}
                            className={`rounded-2xl p-4 border-2 flex items-center justify-between gap-3 ${
                              s.status === 'used'
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                                : 'bg-white/10 border-white/25 text-white'
                            }`}
                          >
                            {s.sale_type === 'capacity' ? (
                              <div className="w-full text-center text-2xl font-black">
                                {s.seat_label || 'پذیرش آزاد'}
                              </div>
                            ) : (
                              <>
                                <div className="text-center flex-1">
                                  <div className="text-xs text-slate-300">ردیف</div>
                                  <div className="text-3xl sm:text-4xl font-black font-data leading-tight mt-0.5">
                                    {toPersianDigits(s.row_label || '—')}
                                  </div>
                                </div>
                                <div className="w-px h-12 bg-white/25" />
                                <div className="text-center flex-1">
                                  <div className="text-xs text-slate-300">صندلی</div>
                                  <div className="text-3xl sm:text-4xl font-black font-data leading-tight mt-0.5">
                                    {toPersianDigits(s.seat_number || s.seat_label || '—')}
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        ))
                      ) : (
                        <div className="col-span-full rounded-2xl p-4 border-2 border-white/25 bg-white/10 text-center">
                          {result.ticket.sale_type === 'capacity' ? (
                            <div className="text-2xl font-black">پذیرش آزاد</div>
                          ) : (
                            <div className="flex items-center justify-center gap-8">
                              <div>
                                <div className="text-xs text-slate-300">ردیف</div>
                                <div className="text-4xl font-black font-data">{toPersianDigits(result.ticket.row_label || '—')}</div>
                              </div>
                              <div>
                                <div className="text-xs text-slate-300">صندلی</div>
                                <div className="text-4xl font-black font-data">{toPersianDigits(result.ticket.seat_number || result.ticket.seat_label || '—')}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Event, Session & Holder Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">نام رویداد و سالن</div>
                      <div className="font-black text-[#0E1320] dark:text-white mt-0.5">{result.ticket.event_title}</div>
                      {result.ticket.venue_name && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{result.ticket.venue_name}</div>
                      )}
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">تاریخ و ساعت سانس</div>
                      <div className="font-black text-[#0E1320] dark:text-white mt-0.5">
                        {ticketDateDisplay?.weekdayFa ? `${ticketDateDisplay.weekdayFa}، ` : ''}
                        {ticketDateDisplay?.fullDateFa || toPersianDigits(result.ticket.jalali_date || '—')}
                      </div>
                      <div className="text-xs font-data text-slate-600 dark:text-slate-300 mt-0.5">
                        ساعت {toPersianDigits(result.ticket.start_time || '—')}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10 sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">نام خریدار / دارنده</div>
                        <div className="font-bold text-[#0E1320] dark:text-white mt-0.5">{result.ticket.buyer_name || '—'}</div>
                      </div>
                      <span className="px-3 py-1 rounded-lg bg-slate-200/70 dark:bg-white/10 text-xs font-bold text-[#0E1320] dark:text-white">
                        وضعیت: {statusLabelFa(result.ticket.status)}
                      </span>
                    </div>
                  </div>

                  {checkRows.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#171C2B] border border-slate-200 dark:border-white/10">
                      {checkRows.map((c) => (
                        <div key={c.label} className="flex items-center gap-2 text-xs">
                          {c.ok ? (
                            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                          <span className={c.ok ? 'text-slate-700 dark:text-slate-200' : 'text-rose-500 font-bold'}>{c.label}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {result.ticket.used_at && (
                    <div className="text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums text-center">
                      زمان ثبت ورود قبلی: {formatJalaliFromIso(result.ticket.used_at)}
                    </div>
                  )}
                </>
              ) : (
                <div className="py-8 text-center space-y-2">
                  <XCircle className="w-16 h-16 text-rose-500 mx-auto" />
                  <div className="text-base font-black text-rose-600 dark:text-rose-400">
                    {result.reason || 'بلیت معتبری با این کد یافت نشد.'}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Footer Actions */}
            <div className="px-5 sm:px-7 py-4 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0E17] space-y-2.5 shrink-0">
              {result.valid && result.ticket && (
                <button
                  type="button"
                  onClick={handleConfirmEntry}
                  disabled={busy}
                  className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm sm:text-base font-black transition cursor-pointer disabled:opacity-50 shadow-lg"
                >
                  {totalCount > 1
                    ? `تأیید ورود تمام ${formatNumberFa(totalCount)} بلیت این سفارش و ابطال استفاده مجدد`
                    : 'تأیید ورود به سالن و ابطال استفاده مجدد'}
                </button>
              )}
              <button
                type="button"
                onClick={resetToScan}
                className="w-full py-3.5 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm sm:text-base font-black inline-flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>بازگشت به اسکنر</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
