import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Image as ImageIcon,
  KeyRound,
  MessageSquare,
  Plus,
  Save,
  Search,
  Settings,
  Ticket,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, downloadAuthPdf, formatJalaliFromIso, formatNumberFa, formatToman, getAuthToken, statusLabelFa, toPersianDigits } from '../../lib/api';
import { formatJalaliString, getTodayJalali, jalaliToGregorianIsoDate, utcIsoToTehranParts } from '../../lib/jalali';
import type { EventItem, EventSession, IssuedTicket, ReviewItem, SessionTag } from '../../types/tikama';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';
import { EnamadBadge } from '../EnamadBadge';
import { getSessionTagChipClass, SessionTagsEditor } from './SessionTagsEditor';

// =========================================================================
// 1. SESSIONS MANAGER
// =========================================================================
const ACCESS_LABELS: Record<string, { text: string; cls: string }> = {
  public: { text: 'عمومی (سایت + نماینده)', cls: 'text-emerald-600 dark:text-emerald-400' },
  reps_only: { text: 'اختصاصی نمایندگان', cls: 'text-amber-600 dark:text-amber-400' },
  draft: { text: 'پیش‌نویس', cls: 'text-slate-400' },
};

const ONLINE_SALE_LABELS: Record<string, string> = {
  active: 'فروش آنلاین فعال',
  scheduled: 'زمان‌بندی با شمارنده',
  paused: 'توقف موقت آنلاین',
  disabled: 'آنلاین غیرفعال',
  sold_out: 'تکمیل ظرفیت',
};

export const AdminSessionsManager: React.FC<{ onChanged?: () => void; initialEventId?: number | null }> = ({
  onChanged,
  initialEventId = null,
}) => {
  const todayJ = useMemo(() => getTodayJalali(), []);
  const defaultGreg = useMemo(() => jalaliToGregorianIsoDate(todayJ.jy, todayJ.jm, Math.min(28, todayJ.jd + 2)), [todayJ]);
  const defaultJal = useMemo(() => formatJalaliString(todayJ.jy, todayJ.jm, Math.min(28, todayJ.jd + 2)), [todayJ]);

  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [eventsList, setEventsList] = useState<EventItem[]>([]);
  const [eventFilter, setEventFilter] = useState<string>(initialEventId ? String(initialEventId) : 'all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<EventSession | null>(null);
  const [creating, setCreating] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [scheduleConfirm, setScheduleConfirm] = useState<{ message: string; issuedCount: number } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<EventSession | null>(null);

  const [newSess, setNewSess] = useState({
    event_id: initialEventId ? String(initialEventId) : '',
    session_date: defaultGreg,
    jalali_date: defaultJal,
    start_time: '20:30',
    end_time: '22:30',
    sale_type: 'seated' as 'seated' | 'capacity',
    capacity: 120,
    price_toman: 350000,
    site_commission_percent: 5,
    access_status: 'public' as 'draft' | 'reps_only' | 'public',
    rep_access_enabled: true,
    online_sale_status: 'active' as 'disabled' | 'scheduled' | 'active' | 'paused',
    timer_enabled: false,
    allow_late_rep_sale: false,
    sale_starts_at: '' as string,
    sale_ends_at: '' as string,
    discount_enabled: false,
    discount_percent: 0,
    tags: [] as SessionTag[],
  });

  useEffect(() => {
    if (initialEventId) {
      setEventFilter(String(initialEventId));
      setNewSess((prev) => ({ ...prev, event_id: String(initialEventId) }));
    }
  }, [initialEventId]);

  const load = async (evId = eventFilter) => {
    try {
      const [sessRes, evRes] = await Promise.all([
        apiRequest<{ sessions: EventSession[] }>(
          `/api/admin/sessions?event_id=${encodeURIComponent(evId)}&search=${encodeURIComponent(search)}`
        ),
        apiRequest<{ events: EventItem[] }>('/api/admin/events'),
      ]);
      setSessions(sessRes.sessions || []);
      const evs = evRes.events || [];
      setEventsList(evs);
      if (evs.length > 0 && !newSess.event_id) {
        const picked = (initialEventId && evs.find((x) => x.id === initialEventId)) || evs[0];
        setNewSess((prev) => ({
          ...prev,
          event_id: String(picked.id),
          sale_type: picked.has_seat_map ? 'seated' : 'capacity',
          price_toman: Number(picked.base_price_toman || 350000),
        }));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در بارگذاری فهرست سانس‌ها');
    }
  };

  useEffect(() => {
    load(eventFilter);
  }, [eventFilter]);

  const handleSelectEventForNew = (evIdStr: string) => {
    const picked = eventsList.find((x) => String(x.id) === evIdStr);
    setNewSess((prev) => ({
      ...prev,
      event_id: evIdStr,
      sale_type: picked ? (picked.has_seat_map ? 'seated' : 'capacity') : prev.sale_type,
      price_toman: picked ? Number(picked.base_price_toman || prev.price_toman) : prev.price_toman,
    }));
  };

  const createSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    if (!newSess.event_id) {
      setErrorMsg('ابتدا رویداد مرتبط با سانس را انتخاب کنید.');
      return;
    }
    setSavingNew(true);
    try {
      await apiRequest(`/api/admin/events/${newSess.event_id}/sessions`, {
        method: 'POST',
        body: JSON.stringify({
          title: `سانس ${newSess.jalali_date} ساعت ${newSess.start_time}`,
          session_date: newSess.session_date,
          jalali_date: newSess.jalali_date,
          start_time: newSess.start_time,
          end_time: newSess.end_time,
          sale_type: newSess.sale_type,
          capacity: newSess.capacity,
          price_toman: newSess.price_toman,
          site_commission_percent: newSess.site_commission_percent,
          access_status: newSess.access_status,
          rep_access_enabled: newSess.rep_access_enabled,
          online_sale_status: newSess.online_sale_status,
          timer_enabled: newSess.timer_enabled || newSess.online_sale_status === 'scheduled',
          allow_late_rep_sale: newSess.allow_late_rep_sale,
          sale_starts_at: newSess.sale_starts_at || null,
          sale_ends_at: newSess.sale_ends_at || null,
          discount_enabled: newSess.discount_enabled && Number(newSess.discount_percent) > 0,
          discount_percent: newSess.discount_enabled ? Math.min(100, Math.max(0, Number(newSess.discount_percent || 0))) : 0,
          tags: newSess.tags,
        }),
      });
      setCreating(false);
      setNewSess((prev) => ({
        ...prev,
        sale_starts_at: '',
        sale_ends_at: '',
        online_sale_status: 'active',
        timer_enabled: false,
        discount_enabled: false,
        discount_percent: 0,
        tags: [],
      }));
      setFeedback('سانس جدید با موفقیت ایجاد شد (همراه با اتصال کامل به نقشه سالن، قیمت‌گذاری و قفل‌های دائمی رویداد).');
      await load(eventFilter);
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در ایجاد سانس جدید');
    } finally {
      setSavingNew(false);
    }
  };

  const saveEdit = async (confirmScheduleChange = false) => {
    if (!editing) return;
    setErrorMsg('');
    setFeedback('');
    setSavingEdit(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/admin/sessions/${editing.id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: `سانس ${editing.jalali_date} ساعت ${editing.start_time}`,
          session_date: editing.session_date,
          jalali_date: editing.jalali_date,
          start_time: editing.start_time,
          end_time: editing.end_time || '',
          capacity: editing.capacity,
          price_toman: editing.price_toman,
          site_commission_percent: editing.site_commission_percent ?? 5,
          sale_starts_at: editing.sale_starts_at || null,
          sale_ends_at: editing.sale_ends_at || null,
          allow_late_rep_sale: Boolean(editing.allow_late_rep_sale),
          access_status: editing.access_status || 'public',
          rep_access_enabled: editing.rep_access_enabled !== 0,
          online_sale_status: editing.online_sale_status || 'active',
          timer_enabled: Boolean(editing.timer_enabled) || editing.online_sale_status === 'scheduled',
          status: editing.status,
          discount_enabled: Boolean(editing.discount_enabled) && Number(editing.discount_percent || 0) > 0,
          discount_percent: editing.discount_enabled ? Math.min(100, Math.max(0, Number(editing.discount_percent || 0))) : 0,
          tags: editing.tags || [],
          confirmScheduleChange,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.requiresScheduleConfirmation) {
        setScheduleConfirm({
          message: data.error || 'تغییر زمان سانس روی بلیت‌های صادرشده اثر می‌گذارد.',
          issuedCount: Number(data.issuedCount || 0),
        });
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'خطا در ذخیره تغییرات سانس');
        return;
      }
      setEditing(null);
      setScheduleConfirm(null);
      setFeedback(
        data.notifiedBuyers > 0
          ? `تغییرات سانس ذخیره شد و اطلاع‌رسانی به ${formatNumberFa(data.notifiedBuyers)} خریدار ثبت گردید.`
          : 'تغییرات سانس در دیتابیس ذخیره شد.'
      );
      await load(eventFilter);
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در ارتباط با سرور');
    } finally {
      setSavingEdit(false);
    }
  };

  const executeDeleteSession = async (session: EventSession) => {
    setErrorMsg('');
    setFeedback('');
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/admin/sessions/${session.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteConfirm(null);
        setErrorMsg(data.error || 'حذف این سانس مجاز نیست.');
        return;
      }
      setDeleteConfirm(null);
      setFeedback('سانس با موفقیت از دیتابیس حذف شد.');
      await load(eventFilter);
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در حذف سانس');
    }
  };

  const copySession = async (id: number) => {
    setErrorMsg('');
    setFeedback('');
    try {
      await apiRequest(`/api/admin/sessions/${id}/copy`, { method: 'POST' });
      setFeedback('نسخه کپی از سانس همراه با نقشه صندلی و کنترل‌ها ایجاد شد.');
      await load(eventFilter);
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در کپی کردن سانس');
    }
  };

  const newSaleStartsParts = useMemo(() => utcIsoToTehranParts(newSess.sale_starts_at), [newSess.sale_starts_at]);
  const newSaleEndsParts = useMemo(() => utcIsoToTehranParts(newSess.sale_ends_at), [newSess.sale_ends_at]);
  const editSaleStartsParts = useMemo(() => utcIsoToTehranParts(editing?.sale_starts_at), [editing?.sale_starts_at]);
  const editSaleEndsParts = useMemo(() => utcIsoToTehranParts(editing?.sale_ends_at), [editing?.sale_ends_at]);
  const selectedNewEvent = useMemo(
    () => eventsList.find((ev) => String(ev.id) === newSess.event_id) || null,
    [eventsList, newSess.event_id]
  );

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <CalendarClock className="w-5 h-5 text-[var(--tikama-primary)]" />
          مدیریت جامع سانس‌ها، سطح دسترسی و زمان‌بندی فروش
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] font-semibold"
          >
            <option value="all">همه رویدادها</option>
            {eventsList.map((ev) => (
              <option key={ev.id} value={String(ev.id)}>
                {ev.title}
              </option>
            ))}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو تاریخ، ساعت یا نام رویداد..."
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] min-w-[200px]"
          />
          <button
            type="button"
            onClick={() => load(eventFilter)}
            className="px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold cursor-pointer"
          >
            جست‌وجو
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating((v) => !v);
              setEditing(null);
              setErrorMsg('');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            افزودن سانس جدید
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Create New Session Drawer/Card (works even after event publish!) */}
      {creating && (
        <form onSubmit={createSession} className="p-5 rounded-2xl border-2 border-emerald-500 bg-white dark:bg-[#141720] space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-black text-sm text-slate-900 dark:text-white">افزودن سانس جدید به رویداد (حتی پس از انتشار)</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                سانس جدید نقشه سالن، قیمت‌گذاری اختصاصی و صندلی‌های قفل دائمی (مشکی) رویداد را به‌صورت خودکار به ارث می‌برد و موجودی صندلی‌های آن مستقل است.
              </p>
            </div>
            <button type="button" onClick={() => setCreating(false)} className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">رویداد هدف *</label>
              <select
                required
                value={newSess.event_id}
                onChange={(e) => handleSelectEventForNew(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-bold"
              >
                <option value="">انتخاب رویداد...</option>
                {eventsList.map((ev) => (
                  <option key={ev.id} value={String(ev.id)}>
                    {ev.title} {ev.is_archived ? '(آرشیو)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">نوع سانس</label>
              <select
                value={newSess.sale_type}
                onChange={(e) => setNewSess({ ...newSess, sale_type: e.target.value as 'seated' | 'capacity' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-bold"
              >
                <option value="seated" disabled={Boolean(selectedNewEvent && !selectedNewEvent.has_seat_map)}>
                  صندلی‌دار (متصل به نقشه سالن رویداد)
                </option>
                <option value="capacity">ظرفیت‌آزاد (بدون صندلی)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <JalaliDateTimePicker
              label="تاریخ و ساعت اجرای سانس (شمسی) *"
              gregorianDate={newSess.session_date}
              jalaliDate={newSess.jalali_date}
              time={newSess.start_time}
              onChange={(v) => setNewSess({ ...newSess, session_date: v.gregorianDate, jalali_date: v.jalaliDate, start_time: v.time })}
            />
            <JalaliDateTimePicker
              label="زمان شروع فروش اینترنتی (شمسی — اختیاری)"
              gregorianDate={newSaleStartsParts.gregorianDate}
              jalaliDate={newSaleStartsParts.jalaliDate}
              time={newSaleStartsParts.time}
              optional
              onChange={(v) =>
                setNewSess({
                  ...newSess,
                  sale_starts_at: v.utcIso,
                  online_sale_status: v.utcIso ? 'scheduled' : 'active',
                  timer_enabled: Boolean(v.utcIso),
                })
              }
            />
            <JalaliDateTimePicker
              label="زمان پایان فروش اینترنتی (شمسی — اختیاری)"
              gregorianDate={newSaleEndsParts.gregorianDate}
              jalaliDate={newSaleEndsParts.jalaliDate}
              time={newSaleEndsParts.time}
              optional
              onChange={(v) =>
                setNewSess({
                  ...newSess,
                  sale_ends_at: v.utcIso,
                })
              }
            />
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">ظرفیت</label>
                <input
                  type="number"
                  disabled={newSess.sale_type === 'seated'}
                  value={newSess.capacity}
                  onChange={(e) => setNewSess({ ...newSess, capacity: Math.max(1, Number(e.target.value)) })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">قیمت پایه</label>
                <input
                  type="number"
                  value={newSess.price_toman}
                  onChange={(e) => setNewSess({ ...newSess, price_toman: Math.max(0, Number(e.target.value)) })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">کارمزد (%)</label>
                <input
                  type="number"
                  value={newSess.site_commission_percent}
                  onChange={(e) => setNewSess({ ...newSess, site_commission_percent: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
                />
              </div>
            </div>
          </div>

          {/* 3-Axis Independent Session Controls */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">۱. نوع انتشار سانس</label>
                <select
                  value={newSess.access_status}
                  onChange={(e) => {
                    const v = e.target.value as 'draft' | 'reps_only' | 'public';
                    setNewSess({
                      ...newSess,
                      access_status: v,
                      rep_access_enabled: v === 'reps_only' ? true : newSess.rep_access_enabled,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] font-bold"
                >
                  <option value="public">عمومی (سایت و نمایندگان)</option>
                  <option value="reps_only">اختصاصی نمایندگان (مخفی از سایت)</option>
                  <option value="draft">پیش‌نویس</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">۳. وضعیت فروش اینترنتی</label>
                <select
                  value={newSess.online_sale_status}
                  onChange={(e) => {
                    const v = e.target.value as 'disabled' | 'scheduled' | 'active' | 'paused';
                    setNewSess({
                      ...newSess,
                      online_sale_status: v,
                      timer_enabled: v === 'scheduled',
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] font-bold"
                >
                  <option value="active">فعال (فوری)</option>
                  <option value="scheduled">زمان‌بندی‌شده (با شمارش معکوس)</option>
                  <option value="paused">توقف موقت فروش اینترنتی</option>
                  <option value="disabled">فروش اینترنتی غیرفعال</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSess.rep_access_enabled}
                  onChange={(e) => setNewSess({ ...newSess, rep_access_enabled: e.target.checked })}
                />
                ۲. دسترسی صدور بلیت برای نماینده فروش فعال باشد (مستقل از شمارش معکوس)
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSess.allow_late_rep_sale}
                  onChange={(e) => setNewSess({ ...newSess, allow_late_rep_sale: e.target.checked })}
                />
                مجوز صدور نماینده پس از مهلت ۲۰ دقیقه
              </label>
            </div>
          </div>

          {/* Permanent Per-Session Discount */}
          <div className="p-3 rounded-xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={newSess.discount_enabled}
                onChange={(e) =>
                  setNewSess({
                    ...newSess,
                    discount_enabled: e.target.checked,
                    discount_percent: e.target.checked && !newSess.discount_percent ? 10 : newSess.discount_percent,
                  })
                }
              />
              تخفیف دائمی و اختصاصی برای این سانس
            </label>
            {newSess.discount_enabled && (
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">درصد تخفیف:</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newSess.discount_percent}
                  onChange={(e) =>
                    setNewSess({
                      ...newSess,
                      discount_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-data tabular-nums text-center"
                />
                <span className="font-bold text-[var(--tikama-primary)]">٪</span>
                <button
                  type="button"
                  onClick={() => setNewSess({ ...newSess, discount_enabled: false, discount_percent: 0 })}
                  className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                >
                  حذف تخفیف
                </button>
              </div>
            )}
          </div>

          <SessionTagsEditor
            tags={newSess.tags}
            onChange={(nextTags) => setNewSess({ ...newSess, tags: nextTags })}
            compact
          />

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 font-bold cursor-pointer">
              انصراف
            </button>
            <button type="submit" disabled={savingNew} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer disabled:opacity-50">
              <Save className="w-4 h-4" />
              {savingNew ? 'در حال ایجاد...' : 'ثبت و ایجاد سانس'}
            </button>
          </div>
        </form>
      )}

      {/* Inline Guarded Delete Confirmation */}
      {deleteConfirm && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border-2 border-rose-500/40 space-y-3">
          <div className="font-extrabold text-rose-700 dark:text-rose-300">
            تایید حذف سانس {toPersianDigits(deleteConfirm.jalali_date)} · ساعت {toPersianDigits(deleteConfirm.start_time)} ({deleteConfirm.event_title})
          </div>
          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
            این سانس هیچ بلیت فروخته‌شده یا بلیت مهمانی ندارد و حذف آن بلامانع است. آیا از حذف دائمی آن اطمینان دارید؟
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => executeDeleteSession(deleteConfirm)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
            >
              تایید و حذف دائمی سانس
            </button>
            <button
              type="button"
              onClick={() => setDeleteConfirm(null)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 font-bold"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {editing && (
        <div className="p-5 rounded-2xl border-2 border-[var(--tikama-primary)] bg-white dark:bg-[#141720] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              ویرایش سانس: {editing.event_title} — {toPersianDigits(editing.jalali_date)} ساعت {toPersianDigits(editing.start_time)}
              {Number(editing.issued_tickets_count || 0) > 0 && (
                <span className="mr-2 text-[11px] font-bold text-amber-600">
                  ({formatNumberFa(Number(editing.issued_tickets_count))} بلیت صادرشده)
                </span>
              )}
            </h3>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setScheduleConfirm(null);
              }}
              className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {scheduleConfirm && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-500/50 space-y-2.5">
              <div className="font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                هشدار تغییر زمان سانس دارای بلیت صادرشده ({formatNumberFa(scheduleConfirm.issuedCount)} بلیت)
              </div>
              <p className="text-amber-900/90 dark:text-amber-200 leading-relaxed">{scheduleConfirm.message}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => saveEdit(true)}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer"
                >
                  تایید تغییر زمان و ثبت اطلاع‌رسانی خریداران
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleConfirm(null)}
                  className="px-3.5 py-2 rounded-xl border border-amber-400/50 text-amber-800 dark:text-amber-200 font-bold"
                >
                  انصراف از تغییر زمان
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <JalaliDateTimePicker
              label="تاریخ و ساعت اجرا (شمسی)"
              gregorianDate={editing.session_date}
              jalaliDate={editing.jalali_date}
              time={editing.start_time}
              onChange={(v) => {
                setScheduleConfirm(null);
                setEditing({ ...editing, session_date: v.gregorianDate, jalali_date: v.jalaliDate, start_time: v.time });
              }}
            />
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">قیمت (تومان) / ظرفیت / کارمزد (%)</label>
              <div className="grid grid-cols-3 gap-1.5 font-data">
                <input
                  type="number"
                  value={editing.price_toman}
                  onChange={(e) => setEditing({ ...editing, price_toman: Number(e.target.value) })}
                  className="px-2 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                />
                <input
                  type="number"
                  min={Number(editing.issued_tickets_count || 0)}
                  value={editing.capacity}
                  onChange={(e) => setEditing({ ...editing, capacity: Number(e.target.value) })}
                  className="px-2 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                />
                <input
                  type="number"
                  value={editing.site_commission_percent ?? 5}
                  onChange={(e) => setEditing({ ...editing, site_commission_percent: Number(e.target.value) })}
                  className="px-2 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                />
              </div>
            </div>
          </div>

          {/* 3 Independent Session Controls */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">۱. نوع انتشار و دسترسی سانس</label>
                <select
                  value={editing.access_status || 'public'}
                  onChange={(e) => {
                    const val = e.target.value as 'draft' | 'reps_only' | 'public';
                    setEditing({
                      ...editing,
                      access_status: val,
                      rep_access_enabled: val === 'reps_only' ? 1 : editing.rep_access_enabled,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] font-bold"
                >
                  <option value="public">عمومی (سایت + نمایندگان)</option>
                  <option value="reps_only">اختصاصی نمایندگان (مخفی از سایت عمومی)</option>
                  <option value="draft">پیش‌نویس (مخفی)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">۳. وضعیت فروش اینترنتی (سایت)</label>
                <select
                  value={editing.online_sale_status || 'active'}
                  onChange={(e) => {
                    const val = e.target.value as 'disabled' | 'scheduled' | 'active' | 'paused' | 'sold_out';
                    setEditing({
                      ...editing,
                      online_sale_status: val,
                      timer_enabled: val === 'scheduled' ? 1 : 0,
                      status: val === 'paused' ? 'paused' : val === 'sold_out' ? 'sold_out' : editing.status === 'cancelled' ? 'cancelled' : 'on_sale',
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] font-bold"
                >
                  <option value="active">فعال (فوری)</option>
                  <option value="scheduled">زمان‌بندی‌شده (دارای شمارش معکوس)</option>
                  <option value="paused">توقف موقت فروش اینترنتی</option>
                  <option value="disabled">فروش اینترنتی غیرفعال</option>
                  <option value="sold_out">ظرفیت تکمیل</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">وضعیت کلی عملیاتی سانس</label>
                <select
                  value={editing.status}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720]"
                >
                  <option value="on_sale">عادی / فعال</option>
                  <option value="paused">توقف فروش</option>
                  <option value="sold_out">ظرفیت تکمیل</option>
                  <option value="cancelled">لغوشده</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <JalaliDateTimePicker
                label="زمان شروع فروش اینترنتی (شمسی — اختیاری)"
                gregorianDate={editSaleStartsParts.gregorianDate}
                jalaliDate={editSaleStartsParts.jalaliDate}
                time={editSaleStartsParts.time}
                optional
                onChange={(v) =>
                  setEditing({
                    ...editing,
                    sale_starts_at: v.utcIso || null,
                    online_sale_status: v.utcIso ? 'scheduled' : 'active',
                    timer_enabled: v.utcIso ? 1 : 0,
                  })
                }
              />
              <JalaliDateTimePicker
                label="زمان پایان فروش اینترنتی (شمسی — اختیاری)"
                gregorianDate={editSaleEndsParts.gregorianDate}
                jalaliDate={editSaleEndsParts.jalaliDate}
                time={editSaleEndsParts.time}
                optional
                onChange={(v) =>
                  setEditing({
                    ...editing,
                    sale_ends_at: v.utcIso || null,
                  })
                }
              />
            </div>

            {/* Permanent Per-Session Discount (Edit / Disable / Delete) */}
            <div className="p-3 rounded-xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.discount_enabled)}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      discount_enabled: e.target.checked ? 1 : 0,
                      discount_percent:
                        e.target.checked && !Number(editing.discount_percent || 0)
                          ? 10
                          : Number(editing.discount_percent || 0),
                    })
                  }
                />
                تخفیف دائمی و اختصاصی برای این سانس
              </label>
              {Boolean(editing.discount_enabled) && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-500">درصد تخفیف:</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={Number(editing.discount_percent || 0)}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        discount_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-data tabular-nums text-center"
                  />
                  <span className="font-bold text-[var(--tikama-primary)]">٪</span>
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, discount_enabled: 0, discount_percent: 0 })}
                    className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                  >
                    حذف تخفیف
                  </button>
                </div>
              )}
            </div>

            <SessionTagsEditor
              tags={editing.tags || []}
              onChange={(nextTags) => setEditing({ ...editing, tags: nextTags })}
              compact
            />

            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer font-bold">
                <input
                  type="checkbox"
                  checked={editing.rep_access_enabled !== 0}
                  onChange={(e) => setEditing({ ...editing, rep_access_enabled: e.target.checked ? 1 : 0 })}
                />
                ۲. دسترسی صدور بلیت نماینده فروش فعال باشد (مستقل از زمان‌بندی سایت)
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-500">
                <input
                  type="checkbox"
                  checked={Boolean(editing.allow_late_rep_sale)}
                  onChange={(e) => setEditing({ ...editing, allow_late_rep_sale: e.target.checked ? 1 : 0 })}
                />
                مجوز فروش دیرهنگام نماینده (پس از مهلت ۲۰ دقیقه قبل از اجرا)
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => saveEdit(false)}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {savingEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات سانس'}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720]">
        <table className="w-full text-right">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
            <tr>
              <th className="p-3">رویداد / سانس</th>
              <th className="p-3">تاریخ و ساعت</th>
              <th className="p-3">فروش / مهمان / ظرفیت</th>
              <th className="p-3">۱. انتشار</th>
              <th className="p-3">۲. نماینده</th>
              <th className="p-3">۳. فروش آنلاین</th>
              <th className="p-3">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {sessions.map((s) => {
              const hasIssued = Number(s.issued_tickets_count || 0) > 0;
              const accInfo = ACCESS_LABELS[s.access_status || 'public'] || ACCESS_LABELS.public;
              const repEnabled = s.rep_access_enabled !== 0 || s.access_status === 'reps_only';
              const onlineLbl = ONLINE_SALE_LABELS[s.online_sale_status || 'active'] || statusLabelFa(s.availability?.effective_status || s.status);
              return (
                <tr key={s.id}>
                  <td className="p-3">
                    <div className="font-bold text-slate-900 dark:text-white">{s.event_title}</div>
                    <div className="text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span>{s.sale_type === 'capacity' ? 'ظرفیت آزاد' : s.hall_map_name || 'نقشه صندلی'}</span>
                      {Boolean(s.discount_enabled) && Number(s.discount_percent || 0) > 0 && (
                        <span
                          className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-extrabold text-white"
                          style={{ backgroundColor: 'var(--tikama-primary, #7C3AED)' }}
                        >
                          {formatNumberFa(Number(s.discount_percent))}٪ تخفیف
                        </span>
                      )}
                      {(s.tags || []).map((t, tIdx) => (
                        <span
                          key={t.id || `${s.id}-t-${tIdx}`}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${getSessionTagChipClass(t.color)}`}
                        >
                          {t.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="p-3 font-data">
                    {toPersianDigits(s.jalali_date)} · {toPersianDigits(s.start_time)}
                  </td>
                  <td className="p-3 font-data">
                    {formatNumberFa(s.sold_count)} فروش / {formatNumberFa(s.guest_count || 0)} مهمان / {formatNumberFa(s.capacity)} کل
                  </td>
                  <td className="p-3">
                    <span className={`font-bold ${accInfo.cls}`}>{accInfo.text}</span>
                  </td>
                  <td className="p-3">
                    <span className={`font-bold ${repEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                      {repEnabled ? 'فعال' : 'مسدود'}
                    </span>
                  </td>
                  <td className="p-3">
                    <div
                      className={`font-bold ${
                        s.availability?.effective_status === 'on_sale'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.availability?.effective_status === 'scheduled'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-rose-500'
                      }`}
                    >
                      {s.status === 'cancelled' ? 'لغوشده' : onlineLbl}
                    </div>
                    {s.sale_starts_at && !String(s.sale_starts_at).startsWith('0000-00-00') && (
                      <div className="text-[10px] text-slate-400 font-data">
                        شروع: {formatJalaliFromIso(s.sale_starts_at)}
                      </div>
                    )}
                    {s.sale_ends_at && !String(s.sale_ends_at).startsWith('0000-00-00') && (
                      <div className="text-[10px] text-slate-400 font-data">
                        پایان: {formatJalaliFromIso(s.sale_ends_at)}
                      </div>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCreating(false);
                          const cleanStart =
                            s.sale_starts_at && !String(s.sale_starts_at).startsWith('0000-00-00')
                              ? String(s.sale_starts_at)
                              : '';
                          const cleanEnd =
                            s.sale_ends_at && !String(s.sale_ends_at).startsWith('0000-00-00')
                              ? String(s.sale_ends_at)
                              : '';
                          setEditing({ ...s, sale_starts_at: cleanStart, sale_ends_at: cleanEnd });
                          setScheduleConfirm(null);
                          setErrorMsg('');
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                        title="ویرایش سانس"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => copySession(s.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                        title="کپی سانس"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (hasIssued) {
                            setErrorMsg(
                              `سانس ${toPersianDigits(s.jalali_date)} ساعت ${toPersianDigits(s.start_time)} دارای ${formatNumberFa(Number(s.issued_tickets_count))} بلیت صادرشده (فروخته‌شده یا مهمان) است و حذف مستقیم آن مجاز نیست. می‌توانید وضعیت سانس را به «توقف فروش» یا «لغوشده» تغییر دهید.`
                            );
                            return;
                          }
                          setDeleteConfirm(s);
                        }}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          hasIssued
                            ? 'border-slate-200 dark:border-white/10 text-slate-400 opacity-60 hover:bg-slate-50'
                            : 'border-rose-200 dark:border-rose-500/30 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                        }`}
                        title={hasIssued ? 'غیرقابل حذف (دارای بلیت صادرشده)' : 'حذف سانس'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// =========================================================================
// 2. TICKETS MANAGER
// =========================================================================
export const AdminTicketsManager: React.FC = () => {
  const [filter, setFilter] = useState<'all' | 'guest' | 'used' | 'unused' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const [tickets, setTickets] = useState<IssuedTicket[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async (f = filter) => {
    const res = await apiRequest<{ tickets: IssuedTicket[] }>(`/api/admin/tickets?filter=${f}&search=${encodeURIComponent(search)}`);
    setTickets(res.tickets || []);
    setSelectedIds([]);
  };

  useEffect(() => {
    load(filter);
  }, [filter]);

  const cancelTicket = async (id: number) => {
    setErr('');
    await apiRequest(`/api/admin/tickets/${id}/cancel`, { method: 'POST' });
    setMsg('بلیت باطل شد و صندلی/ظرفیت آن به‌صورت خودکار آزاد گردید.');
    await load(filter);
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === tickets.length && tickets.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(tickets.map((t) => t.id));
    }
  };

  const handleDownloadSinglePdf = async (t: IssuedTicket) => {
    setPdfBusy(true);
    setErr('');
    const displayNum = t.ticket_number || t.ticket_code;
    try {
      await downloadAuthPdf(`/api/tickets/${t.id}/pdf`, `TIKAMA-${displayNum}.pdf`);
      setMsg(`فایل PDF بلیت ${displayNum} آماده و دانلود شد.`);
    } catch (e: any) {
      setErr(e?.message || 'خطا در تولید فایل PDF بلیت.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDownloadBatchPdf = async () => {
    if (selectedIds.length === 0) return;
    setPdfBusy(true);
    setErr('');
    try {
      await downloadAuthPdf('/api/tickets/batch-pdf', `tikama-tickets-batch-${selectedIds.length}.pdf`, {
        method: 'POST',
        body: JSON.stringify({ ticket_ids: selectedIds }),
      });
      setMsg(`فایل PDF یکپارچه شامل ${formatNumberFa(selectedIds.length)} بلیت دانلود شد.`);
    } catch (e: any) {
      setErr(e?.message || 'خطا در تولید فایل PDF یکپارچه بلیت‌ها.');
    } finally {
      setPdfBusy(false);
    }
  };

  const tabs = [
    { id: 'all' as const, label: 'همه بلیت‌ها' },
    { id: 'guest' as const, label: 'بلیت‌های مهمان' },
    { id: 'unused' as const, label: 'استفاده‌نشده (معتبر)' },
    { id: 'used' as const, label: 'مصرف‌شده (اسکن‌شده)' },
    { id: 'cancelled' as const, label: 'لغوشده / مسترد' },
  ];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Ticket className="w-5 h-5 text-[var(--tikama-primary)]" />
          مدیریت کامل بلیت‌های صادرشده و مهمان
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={pdfBusy}
              onClick={handleDownloadBatchPdf}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              دانلود یکپارچه PDF ({formatNumberFa(selectedIds.length)} بلیت)
            </button>
          )}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="شماره ۸ رقمی بلیت، نام، موبایل یا رویداد..."
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] min-w-[220px]"
          />
          <button type="button" onClick={() => load(filter)} className="px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold">
            <Search className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`px-3.5 py-2 rounded-xl font-bold transition ${
              filter === t.id ? 'bg-[var(--tikama-primary)] text-white' : 'bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 font-semibold">{err}</div>}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720]">
        <table className="w-full text-right">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
            <tr>
              <th className="p-3 w-10">
                <input
                  type="checkbox"
                  checked={tickets.length > 0 && selectedIds.length === tickets.length}
                  onChange={toggleSelectAll}
                  aria-label="انتخاب همه بلیت‌ها"
                  className="rounded border-slate-300 dark:border-white/20 accent-[var(--tikama-primary)]"
                />
              </th>
              <th className="p-3">شماره بلیت</th>
              <th className="p-3">نوع</th>
              <th className="p-3">رویداد / سانس</th>
              <th className="p-3">صندلی / بخش</th>
              <th className="p-3">دارنده بلیت</th>
              <th className="p-3">مبلغ</th>
              <th className="p-3">وضعیت</th>
              <th className="p-3">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {tickets.map((t) => (
              <tr key={t.id} className={selectedIds.includes(t.id) ? 'bg-[var(--tikama-primary)]/5' : ''}>
                <td className="p-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(t.id)}
                    onChange={() => toggleSelect(t.id)}
                    aria-label={`انتخاب بلیت ${t.ticket_number || t.ticket_code}`}
                    className="rounded border-slate-300 dark:border-white/20 accent-[var(--tikama-primary)]"
                  />
                </td>
                <td className="p-3 font-data font-bold text-[var(--tikama-primary)] tabular-nums" dir="ltr">
                  {t.ticket_number || t.ticket_code}
                </td>
                <td className="p-3">
                  {t.is_guest ? (
                    <span className="font-bold text-violet-600 dark:text-violet-400">بلیت مهمان {t.rep_code ? `(${t.rep_code})` : ''}</span>
                  ) : (
                    <span>فروش عادی</span>
                  )}
                </td>
                <td className="p-3">
                  <div className="font-bold text-slate-900 dark:text-white">{t.event_title}</div>
                  <div className="text-slate-400 font-data">
                    {t.weekday_fa ? `${t.weekday_fa} ` : ''}
                    {t.formatted_date_fa || t.jalali_date} · {t.start_time}
                  </div>
                </td>
                <td className="p-3 font-data">
                  {t.sale_type === 'capacity' ? 'ورودی عمومی (ظرفیتی)' : `${t.seat_label} (${t.section_name})`}
                </td>
                <td className="p-3">
                  <div>{t.buyer_name}</div>
                  <div className="font-data text-[11px] text-slate-400">{t.buyer_mobile}</div>
                </td>
                <td className="p-3 font-data">{t.is_guest ? 'رایگان (مهمان)' : formatToman(t.price_toman)}</td>
                <td className="p-3 font-bold">{statusLabelFa(t.status)}</td>
                <td className="p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => handleDownloadSinglePdf(t)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--tikama-primary)]/15 text-[var(--tikama-primary)] font-bold hover:bg-[var(--tikama-primary)]/25 inline-flex items-center gap-1 disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </button>
                    {t.status === 'valid' && (
                      <button
                        type="button"
                        onClick={() => cancelTicket(t.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/25"
                      >
                        ابطال و آزادسازی
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {tickets.length === 0 && (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-400">
                  بلیتی در این دسته‌بندی یافت نشد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// =========================================================================
// 3. REVIEWS MODERATION
// =========================================================================
export const AdminReviewsModerator: React.FC = () => {
  const [statusTab, setStatusTab] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [msg, setMsg] = useState('');

  const load = async (st = statusTab) => {
    const res = await apiRequest<{ reviews: ReviewItem[] }>(`/api/admin/reviews?status=${st}`);
    setReviews(res.reviews || []);
  };

  useEffect(() => {
    load(statusTab);
  }, [statusTab]);

  const moderate = async (id: number, status: 'approved' | 'rejected', reason = '') => {
    await apiRequest(`/api/admin/reviews/${id}/moderate`, {
      method: 'PUT',
      body: JSON.stringify({ status, rejection_reason: reason }),
    });
    setRejectId(null);
    setRejectReason('');
    setMsg(status === 'approved' ? 'دیدگاه تأیید و در صفحه رویداد منتشر شد.' : 'دیدگاه رد شد.');
    await load(statusTab);
  };

  const remove = async (id: number) => {
    await apiRequest(`/api/admin/reviews/${id}`, { method: 'DELETE' });
    setMsg('دیدگاه به‌صورت کامل حذف شد.');
    await load(statusTab);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-[var(--tikama-primary)]" />
          مدیریت و تأیید نظرات و دیدگاه‌ها
        </h2>
        <div className="flex gap-2">
          {[
            { id: 'pending' as const, label: 'در انتظار تأیید' },
            { id: 'approved' as const, label: 'تأییدشده' },
            { id: 'rejected' as const, label: 'ردشده' },
            { id: 'all' as const, label: 'همه' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusTab(t.id)}
              className={`px-3.5 py-2 rounded-xl font-bold ${
                statusTab === t.id ? 'bg-[var(--tikama-primary)] text-white' : 'bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">{msg}</div>}

      <div className="space-y-3">
        {reviews.map((r) => (
          <div key={r.id} className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm text-slate-900 dark:text-white">{r.author_name}</strong>
                <span className="font-data text-slate-400">{r.author_mobile}</span>
                {Boolean(r.is_verified_buyer) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    خریدار بلیت
                  </span>
                )}
                <span className="text-slate-400">· رویداد: <strong className="text-slate-700 dark:text-slate-200">{r.event_title}</strong></span>
              </div>
              <span className="font-data text-slate-400">{formatJalaliFromIso(r.created_at)}</span>
            </div>
            <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{r.comment}</p>
            {r.rejection_reason && (
              <p className="text-rose-500 text-[11px]">علت رد: {r.rejection_reason}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
              {r.status !== 'approved' && (
                <button
                  type="button"
                  onClick={() => moderate(r.id, 'approved')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  <Check className="w-3.5 h-3.5" /> تأیید و انتشار
                </button>
              )}
              {r.status !== 'rejected' && (
                <button
                  type="button"
                  onClick={() => setRejectId(r.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold"
                >
                  <Ban className="w-3.5 h-3.5" /> رد نظر
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(r.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-500 font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" /> حذف
              </button>
            </div>

            {rejectId === r.id && (
              <div className="flex items-center gap-2 pt-2">
                <input
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="دلیل رد نظر (اختیاری)..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                />
                <button
                  type="button"
                  onClick={() => moderate(r.id, 'rejected', rejectReason)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white font-bold"
                >
                  ثبت رد نظر
                </button>
              </div>
            )}
          </div>
        ))}
        {reviews.length === 0 && (
          <div className="p-10 text-center rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] text-slate-400">
            دیدگاهی در این وضعیت وجود ندارد.
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 4. MEDIA LIBRARY
// =========================================================================
export const AdminMediaLibrary: React.FC = () => {
  const [items, setItems] = useState<{ id: number; title: string; url: string; mime_type: string; size_bytes: number }[]>([]);
  const [uploading, setUploading] = useState(false);

  const load = async () => {
    const res = await apiRequest<{ items: any[] }>('/api/admin/media');
    setItems(res.items || []);
  };

  useEffect(() => {
    load();
  }, []);

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name);
      await apiRequest('/api/admin/media/upload', { method: 'POST', body: fd });
      await load();
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <ImageIcon className="w-5 h-5 text-[var(--tikama-primary)]" />
          مدیریت رسانه و کتابخانه تصاویر
        </h2>
        <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold cursor-pointer">
          <Upload className="w-4 h-4" />
          {uploading ? 'در حال آپلود...' : 'آپلود تصویر جدید'}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])} />
        </label>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-4">
        {items.map((m) => (
          <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] overflow-hidden flex flex-col">
            <div className="aspect-video bg-slate-100 dark:bg-black/30">
              <img src={m.url} alt={m.title} className="w-full h-full object-cover" />
            </div>
            <div className="p-3 space-y-2">
              <div className="font-bold truncate">{m.title}</div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(m.url)}
                  className="text-[11px] font-bold text-[var(--tikama-primary)] hover:underline"
                >
                  کپی لینک
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/admin/media/${m.id}`, { method: 'DELETE' });
                    await load();
                  }}
                  className="text-rose-500 hover:underline"
                >
                  حذف
                </button>
              </div>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full p-10 text-center text-slate-400 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720]">
            هنوز تصویری در کتابخانه رسانه آپلود نشده است.
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 6. GLOBAL SITE SETTINGS (SEAT COLORS, CUTOFF, LOCK LIMIT, TOP-10 BESTSELLERS)
// =========================================================================
export const AdminSiteSettings: React.FC<{ onSettingsSaved?: () => void }> = ({ onSettingsSaved }) => {
  const [cfg, setCfg] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<{ settings: Record<string, string> }>('/api/admin/settings').then((r) => setCfg(r.settings || {}));
  }, []);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await apiRequest('/api/admin/settings', { method: 'PUT', body: JSON.stringify(cfg) });
      setMsg({ type: 'ok', text: 'تنظیمات رنگ صندلی‌ها، مهلت فروش و بخش پرفروش‌ترین‌های اینترنتی در دیتابیس ذخیره شد.' });
      onSettingsSaved?.();
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-[var(--tikama-primary)]" />
          تنظیمات پیشرفته سایت، رنگ‌بندی صندلی‌ها و ۱۰ پرفروش اینترنتی
        </h2>
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white font-bold"
        >
          <Save className="w-4 h-4" />
          {saving ? 'در حال ذخیره...' : 'ذخیره تمام تنظیمات'}
        </button>
      </div>

      {msg && (
        <div
          className={`flex items-center gap-2 p-3.5 rounded-xl font-semibold ${
            msg.type === 'ok'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Seat Colors */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-4">
        <h3 className="text-sm font-black text-slate-900 dark:text-white">رنگ‌بندی وضعیت صندلی‌ها در نقشه سالن</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { key: 'seat_color_available', label: 'صندلی آزاد' },
            { key: 'seat_color_sold', label: 'صندلی فروخته‌شده' },
            { key: 'seat_color_guest', label: 'بلیت صادرشده نماینده / مهمان' },
          ].map((item) => (
            <div key={item.key} className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 space-y-2">
              <label className="block font-bold">{item.label}</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={cfg[item.key] || '#10B981'}
                  onChange={(e) => setCfg({ ...cfg, [item.key]: e.target.value })}
                  className="w-10 h-9 rounded-lg cursor-pointer bg-transparent"
                />
                <span className="font-data text-[11px] text-slate-500">{cfg[item.key]}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Operational Rules */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-4">
        <h3 className="text-sm font-black text-slate-900 dark:text-white">قوانین فروش، کارمزد و هشدار پیش از پرداخت</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold mb-1">توقف خودکار فروش قبل از شروع سانس (دقیقه)</label>
            <input
              type="number"
              min={0}
              max={180}
              value={cfg.cutoff_minutes ?? '20'}
              onChange={(e) => setCfg({ ...cfg, cutoff_minutes: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">درصد پیش‌فرض کارمزد سایت (%)</label>
            <input
              type="number"
              min={0}
              max={50}
              step={0.5}
              value={cfg.default_site_fee_percent ?? '5'}
              onChange={(e) => setCfg({ ...cfg, default_site_fee_percent: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
            />
          </div>
        </div>
        <div>
          <label className="block font-bold mb-1">متن هشدار پیش از انتقال به درگاه پرداخت</label>
          <textarea
            rows={3}
            value={
              cfg.pre_payment_warning_text ??
              'بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.'
            }
            onChange={(e) => setCfg({ ...cfg, pre_payment_warning_text: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs leading-6"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            این متن به‌صورت مستقیم در پایین پنجره تأیید اطلاعات خریدار و پیش از دکمه ورود به درگاه نمایش داده می‌شود.
          </p>
        </div>
      </div>

      {/* Top 10 Online Bestsellers Settings */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white">تنظیمات بخش «۱۰ پرفروش‌ترین اینترنتی» صفحه اصلی</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              رتبه‌بندی فقط بر اساس سفارش‌های پرداخت‌شده از طریق درگاه اینترنتی محاسبه می‌شود (بلیت‌های مهمان، حضوری و لغوشده محاسبه نمی‌شوند).
            </p>
          </div>
          <label className="flex items-center gap-2 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.bestsellers_enabled !== '0'}
              onChange={(e) => setCfg({ ...cfg, bestsellers_enabled: e.target.checked ? '1' : '0' })}
            />
            فعال در صفحه اصلی
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block font-bold mb-1">عنوان بخش در صفحه اصلی</label>
            <input
              value={cfg.bestsellers_title || ''}
              onChange={(e) => setCfg({ ...cfg, bestsellers_title: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">حالت نمایش</label>
            <select
              value={cfg.bestsellers_mode || 'events'}
              onChange={(e) => setCfg({ ...cfg, bestsellers_mode: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
            >
              <option value="events">رویدادهای پرفروش (مجموع سانس‌ها)</option>
              <option value="sessions">سانس‌های پرفروش</option>
            </select>
          </div>
          <div>
            <label className="block font-bold mb-1">تعداد آیتم قابل نمایش (۱ تا ۱۰)</label>
            <input
              type="number"
              min={1}
              max={10}
              value={cfg.bestsellers_limit || '10'}
              onChange={(e) => setCfg({ ...cfg, bestsellers_limit: String(Math.min(10, Math.max(1, Number(e.target.value)))) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2">
          <label className="flex items-center gap-2 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.bestsellers_show_image !== '0'}
              onChange={(e) => setCfg({ ...cfg, bestsellers_show_image: e.target.checked ? '1' : '0' })}
            />
            نمایش تصویر کاور رویداد
          </label>
          <label className="flex items-center gap-2 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.bestsellers_show_count !== '0'}
              onChange={(e) => setCfg({ ...cfg, bestsellers_show_count: e.target.checked ? '1' : '0' })}
            />
            نمایش تعداد بلیت فروخته‌شده اینترنتی
          </label>
        </div>
      </div>

      {/* Electronic Trust Symbol (Enamad) Settings */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <BadgeCheck className="w-4 h-4 text-emerald-500" />
              تنظیمات نماد اعتماد الکترونیکی (Enamad)
            </h3>
            <p className="text-[11px] text-slate-500 mt-1">
              کد رسمی HTML دریافت‌شده از سامانه اینماد (trustseal.enamad.ir) را در کادر زیر وارد کنید. این نماد فقط در Footer صفحات عمومی نمایش داده می‌شود و در صورت خالی یا غیرفعال بودن، هیچ فضای خالی ایجاد نخواهد شد.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 font-bold cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={cfg.enamad_enabled === '1'}
              onChange={(e) => setCfg({ ...cfg, enamad_enabled: e.target.checked ? '1' : '0' })}
            />
            <span className={cfg.enamad_enabled === '1' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>
              {cfg.enamad_enabled === '1' ? 'فعال در Footer' : 'غیرفعال'}
            </span>
          </label>
        </div>

        <div className="space-y-2">
          <label className="block font-bold">کد رسمی اینماد (HTML / تگ رسمی trustseal.enamad.ir)</label>
          <textarea
            dir="ltr"
            rows={4}
            value={cfg.enamad_code || ''}
            onChange={(e) => setCfg({ ...cfg, enamad_code: e.target.value })}
            placeholder="<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=XXXXXX&Code=YYYYYY'><img referrerpolicy='origin' src='https://trustseal.enamad.ir/logo.aspx?id=XXXXXX&Code=YYYYYY' alt='' style='cursor:pointer' Code='YYYYYY'></a>"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-mono text-[11px] leading-relaxed"
          />
          <p className="text-[11px] text-slate-500">
            فقط لینک، تصویر، iframe یا اسکریپت خارجی متعلق به دامنه رسمی <span className="font-mono">enamad.ir</span> پذیرفته می‌شود و اسکریپت‌های درون‌خطی غیرایمن مسدود می‌گردند.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setMsg(null);
              try {
                const res = await apiRequest<{ ok: boolean; settings: Record<string, string> }>('/api/admin/settings', {
                  method: 'PUT',
                  body: JSON.stringify({
                    enamad_enabled: cfg.enamad_enabled === '1' ? '1' : '0',
                    enamad_code: cfg.enamad_code || '',
                  }),
                });
                setCfg(res.settings || cfg);
                setMsg({ type: 'ok', text: 'تنظیمات نماد اعتماد الکترونیکی (Enamad) با موفقیت اعتبارسنجی و ذخیره شد.' });
                onSettingsSaved?.();
              } catch (e: any) {
                setMsg({ type: 'err', text: e?.message || 'خطا در ذخیره کد اینماد.' });
              } finally {
                setSaving(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            ذخیره تنظیمات اینماد
          </button>

          {(cfg.enamad_code || cfg.enamad_enabled === '1') && (
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                setMsg(null);
                try {
                  const res = await apiRequest<{ ok: boolean; settings: Record<string, string> }>('/api/admin/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ enamad_enabled: '0', enamad_code: '' }),
                  });
                  setCfg(res.settings || { ...cfg, enamad_enabled: '0', enamad_code: '' });
                  setMsg({ type: 'ok', text: 'کد اینماد حذف و نمایش آن در فوتر غیرفعال شد.' });
                  onSettingsSaved?.();
                } catch (e: any) {
                  setMsg({ type: 'err', text: e?.message || 'خطا در حذف کد اینماد.' });
                } finally {
                  setSaving(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 font-bold cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              حذف کد اینماد
            </button>
          )}
        </div>

        {cfg.enamad_code?.trim() && (
          <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center gap-4">
            <span className="text-[11px] font-semibold text-slate-500">پیش‌نمایش نماد در فوتر:</span>
            <EnamadBadge enamadConfig={{ enabled: true, code: cfg.enamad_code }} />
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 7. RBAC PERMISSION GROUPS MANAGER
// =========================================================================
const PERMISSION_LABELS: Record<string, string> = {
  view_all_events: 'مشاهده تمام رویدادها',
  view_selected_events: 'مشاهده رویدادهای منتخب',
  rep_issue_ticket: 'صدور بلیت (پنل نماینده)',
  rep_view_tickets: 'بلیت‌های صادرشده و حذف بلیت',
  rep_view_online_report: 'گزارش فروش اینترنتی و کارمزد سایت',
  rep_check_in: 'چک بلیت و اسکن QR با دوربین',
  create_order: 'ثبت سفارش در سیستم',
  view_prices: 'مشاهده قیمت بلیت‌ها',
  view_capacity: 'مشاهده ظرفیت سالن‌ها',
  manage_contacts: 'مدیریت بانک مخاطبان',
  export_contacts: 'خروجی اکسل (XLSX) مخاطبان',
  send_bulk_sms: 'ارسال پیامک گروهی به مخاطبان',
};

export const AdminPermissionsManager: React.FC = () => {
  const [groups, setGroups] = useState<{ id: number; name: string; description: string; permissions_json: string }[]>([]);
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await apiRequest<{ groups: any[] }>('/api/admin/permissions-overview');
    setGroups(res.groups || []);
  };

  useEffect(() => {
    load();
  }, []);

  const togglePerm = async (g: { id: number; name: string; description: string; permissions_json: string }, perm: string) => {
    const current: string[] = JSON.parse(g.permissions_json || '[]');
    const next = current.includes(perm) ? current.filter((p) => p !== perm) : [...current, perm];
    await apiRequest(`/api/admin/permission-groups/${g.id}`, {
      method: 'PUT',
      body: JSON.stringify({ permissions: next }),
    });
    setMsg(`سطح دسترسی گروه «${g.name}» به‌روزرسانی شد.`);
    await load();
  };

  return (
    <div className="space-y-4 text-xs">
      <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
        <KeyRound className="w-5 h-5 text-[var(--tikama-primary)]" />
        مدیریت گروه‌های دسترسی و سطوح امنیتی (RBAC)
      </h2>
      {msg && <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">{msg}</div>}
      <div className="space-y-4">
        {groups.map((g) => {
          const perms: string[] = JSON.parse(g.permissions_json || '[]');
          return (
            <div key={g.id} className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] space-y-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">{g.name}</h3>
                <p className="text-slate-500">{g.description}</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {Object.entries(PERMISSION_LABELS).map(([key, label]) => {
                  const has = perms.includes(key);
                  return (
                    <label
                      key={key}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                        has
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold'
                          : 'border-slate-200 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      <input type="checkbox" checked={has} onChange={() => togglePerm(g, key)} />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
