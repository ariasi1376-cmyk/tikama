import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, Save, Unlock, X } from 'lucide-react';
import { apiRequest, formatNumberFa, formatToman } from '../../lib/api';
import type { EventItem, EventPricingRules, EventSession, HallMapRecord } from '../../types/tikama';
import { SeatPricingVisualEditor } from './SeatPricingVisualEditor';

interface Props {
  eventId: number;
  onClose: () => void;
  onSaved?: () => void;
}

export const AdminEventPricingEditor: React.FC<Props> = ({ eventId, onClose, onSaved }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [event, setEvent] = useState<EventItem | null>(null);
  const [hallMap, setHallMap] = useState<HallMapRecord | null>(null);
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [rules, setRules] = useState<EventPricingRules>({
    base_price_toman: 0,
    section_prices: {},
    row_prices: {},
    seat_prices: {},
    permanent_locked_seats: [],
    permanent_lock_reasons: {},
  });
  const [permanentLockLogs, setPermanentLockLogs] = useState<
    { id: number; actor_name: string; details_json: string; created_at: string }[]
  >([]);
  const [savingLocksOnly, setSavingLocksOnly] = useState(false);
  const [applyToFutureSessions, setApplyToFutureSessions] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        event: EventItem;
        pricing: EventPricingRules;
        hallMap: HallMapRecord | null;
        sessions: (EventSession & { permanent_locked_count?: number })[];
        permanentLockLogs?: { id: number; actor_name: string; details_json: string; created_at: string }[];
      }>(`/api/admin/events/${eventId}/pricing`);
      setEvent(res.event);
      setRules({
        ...res.pricing,
        permanent_locked_seats: res.pricing?.permanent_locked_seats || [],
        permanent_lock_reasons: res.pricing?.permanent_lock_reasons || {},
      });
      setHallMap(res.hallMap);
      setSessions(res.sessions);
      setPermanentLockLogs(res.permanentLockLogs || []);
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [eventId]);

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        updatedSessions: number;
        updatedSeats: number;
        permanentLockResult?: { lockedCount: number; unlockedCount: number };
      }>(`/api/admin/events/${eventId}/pricing`, {
        method: 'PUT',
        body: JSON.stringify({
          base_price_toman: rules.base_price_toman,
          section_prices: rules.section_prices,
          row_prices: rules.row_prices,
          seat_prices: rules.seat_prices,
          permanent_locked_seats: rules.permanent_locked_seats || [],
          permanent_lock_reasons: rules.permanent_lock_reasons || {},
          applyToFutureSessions,
        }),
      });
      const lockSuffix =
        res.permanentLockResult && (res.permanentLockResult.lockedCount > 0 || res.permanentLockResult.unlockedCount > 0)
          ? ` | قفل دائمی: ${formatNumberFa(res.permanentLockResult.lockedCount)} اعمال و ${formatNumberFa(res.permanentLockResult.unlockedCount)} آزادسازی در سانس‌ها ثبت شد.`
          : '';
      setMsg({
        type: 'ok',
        text:
          (applyToFutureSessions
            ? `قیمت‌گذاری رویداد ذخیره شد (${formatNumberFa(res.updatedSessions)} سانس آزاد و ${formatNumberFa(res.updatedSeats)} صندلی آزاد به‌روزرسانی شدند؛ سفارش‌ها و بلیت‌های قبلی بدون تغییر ماندند).`
            : 'قیمت‌گذاری رویداد ذخیره شد.') + lockSuffix,
      });
      await loadData();
      onSaved?.();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleSavePermanentLocksOnly = async () => {
    setSavingLocksOnly(true);
    setMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; lockedCount: number; unlockedCount: number; totalPermanentLocked: number }>(
        `/api/admin/events/${eventId}/permanent-locks`,
        {
          method: 'PUT',
          body: JSON.stringify({
            permanent_locked_seats: rules.permanent_locked_seats || [],
            permanent_lock_reasons: rules.permanent_lock_reasons || {},
          }),
        }
      );
      setMsg({
        type: 'ok',
        text: `قفل‌های دائمی رویداد ذخیره شد (${formatNumberFa(res.totalPermanentLocked)} صندلی قفل دائمی فعال · ${formatNumberFa(res.lockedCount)} قفل و ${formatNumberFa(res.unlockedCount)} آزادسازی جدید ثبت شد).`,
      });
      await loadData();
      onSaved?.();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setSavingLocksOnly(false);
    }
  };

  const toggleEventLock = async () => {
    if (!event) return;
    try {
      await apiRequest(`/api/admin/events/${eventId}/pricing-lock`, {
        method: 'PUT',
        body: JSON.stringify({ locked: !event.pricing_locked }),
      });
      await loadData();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const toggleSessionLock = async (session: EventSession) => {
    try {
      await apiRequest(`/api/admin/sessions/${session.id}/pricing-lock`, {
        method: 'PUT',
        body: JSON.stringify({ locked: !session.pricing_locked }),
      });
      await loadData();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-6xl max-h-[92vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              مدیریت قیمت‌گذاری مستقل رویداد: {event?.title || '...'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              تغییرات قیمت هرگز روی سفارش‌ها و بلیت‌های فروخته‌شده قبلی یا سانس‌های قفل‌شده اثر نمی‌گذارد.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {event && (
              <button
                type="button"
                onClick={toggleEventLock}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                  event.pricing_locked
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {event.pricing_locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                {event.pricing_locked ? 'قیمت رویداد قفل است' : 'قفل کردن قیمت رویداد'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {msg && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              msg.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
            }`}
          >
            {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            {msg.text}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">در حال بارگذاری قوانین قیمت‌گذاری...</div>
        ) : (
          <>
            {hallMap ? (
              <SeatPricingVisualEditor
                hallMap={hallMap}
                rules={rules}
                onChange={setRules}
                disabled={Boolean(event?.pricing_locked)}
              />
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  قیمت پایه بلیت ظرفیت‌آزاد (تومان)
                </label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  disabled={Boolean(event?.pricing_locked)}
                  value={rules.base_price_toman}
                  onChange={(e) => setRules({ ...rules, base_price_toman: Math.max(0, Number(e.target.value)) })}
                  className="w-64 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-sm tabular-nums"
                />
              </div>
            )}

            {/* Sessions lock status */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                وضعیت سانس‌های رویداد ({formatNumberFa(sessions.length)} سانس)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {sessions.map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{s.title}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {s.jalali_date} ساعت {s.start_time} · پایه: {formatToman(s.price_toman)}
                        {Number(s.permanent_locked_count || 0) > 0 && (
                          <span className="mr-1.5 font-bold text-zinc-900 dark:text-zinc-200">
                            · {formatNumberFa(Number(s.permanent_locked_count))} قفل دائمی
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSessionLock(s)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                        s.pricing_locked
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {s.pricing_locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {s.pricing_locked ? 'قفل قیمت' : 'آزاد'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Permanent Lock Audit History */}
            {permanentLockLogs.length > 0 && (
              <div className="p-4 rounded-xl bg-zinc-950/90 border border-zinc-800 text-zinc-200 space-y-2">
                <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  گزارش تغییرات قفل دائمی صندلی‌ها (Audit Log)
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
                  {permanentLockLogs.map((lg) => {
                    let details: any = {};
                    try {
                      details = JSON.parse(lg.details_json || '{}');
                    } catch {
                      details = {};
                    }
                    const added: string[] = Array.isArray(details.added) ? details.added : [];
                    const removed: string[] = Array.isArray(details.removed) ? details.removed : [];
                    return (
                      <div key={lg.id} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-zinc-800/80 last:border-0">
                        <div>
                          <span className="font-bold text-amber-300">{lg.actor_name}</span>
                          {added.length > 0 && (
                            <span className="mr-2 text-zinc-300">
                              قفل دائمی: <strong>{added.join('، ')}</strong>
                            </span>
                          )}
                          {removed.length > 0 && (
                            <span className="mr-2 text-emerald-400">
                              آزادسازی: <strong>{removed.join('، ')}</strong>
                            </span>
                          )}
                        </div>
                        <span className="text-zinc-500 tabular-nums">{lg.created_at}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToFutureSessions}
                  onChange={(e) => setApplyToFutureSessions(e.target.checked)}
                />
                اعمال قیمت جدید روی صندلی‌های آزاد سانس‌های آینده (بدون تغییر در سفارش‌های قبلی و سانس‌های قفل‌شده)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  بستن
                </button>
                {hallMap && (
                  <button
                    type="button"
                    disabled={savingLocksOnly || saving}
                    onClick={handleSavePermanentLocksOnly}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white border border-zinc-700 disabled:opacity-40 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    {savingLocksOnly ? 'در حال ثبت...' : 'ذخیره قفل‌های دائمی'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving || Boolean(event?.pricing_locked)}
                  onClick={handleSave}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'در حال ذخیره...' : 'ذخیره قیمت‌گذاری و قفل‌ها'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
