import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MessageSquare,
  Save,
  Search,
  Settings,
  Ticket,
  Trash2,
  Unlock,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa } from '../../lib/api';
import type { EventSession, IssuedTicket, ReviewItem, SeatLockRecord } from '../../types/tikama';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';

// =========================================================================
// 1. SESSIONS MANAGER
// =========================================================================
export const AdminSessionsManager: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<EventSession | null>(null);
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    const res = await apiRequest<{ sessions: EventSession[] }>(`/api/admin/sessions?search=${encodeURIComponent(search)}`);
    setSessions(res.sessions || []);
  };

  useEffect(() => {
    load();
  }, []);

  const saveEdit = async () => {
    if (!editing) return;
    await apiRequest(`/api/admin/sessions/${editing.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        title: editing.title,
        session_date: editing.session_date,
        jalali_date: editing.jalali_date,
        start_time: editing.start_time,
        end_time: editing.end_time || '',
        capacity: editing.capacity,
        price_toman: editing.price_toman,
        site_commission_percent: editing.site_commission_percent ?? 5,
        sale_starts_at: editing.sale_starts_at || null,
        sale_ends_at: editing.sale_ends_at || null,
        badge_text: editing.badge_text || '',
        badge_color: editing.badge_color || 'violet',
        badge_active: Boolean(editing.badge_active && editing.badge_text),
        allow_late_rep_sale: Boolean(editing.allow_late_rep_sale),
        status: editing.status,
      }),
    });
    setEditing(null);
    setFeedback('تغییرات سانس در دیتابیس ذخیره شد.');
    await load();
    onChanged?.();
  };

  const copySession = async (id: number) => {
    await apiRequest(`/api/admin/sessions/${id}/copy`, { method: 'POST' });
    setFeedback('نسخه کپی از سانس همراه با نقشه صندلی ایجاد شد.');
    await load();
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <CalendarClock className="w-5 h-5 text-[var(--tikama-primary)]" />
          مدیریت سانس‌ها، زمان‌بندی فروش و برچسب‌ها
        </h2>
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو عنوان سانس یا رویداد..."
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#141720] min-w-[220px]"
          />
          <button type="button" onClick={load} className="px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold">
            جست‌وجو
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
          {feedback}
        </div>
      )}

      {editing && (
        <div className="p-5 rounded-2xl border-2 border-[var(--tikama-primary)] bg-white dark:bg-[#141720] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">ویرایش سانس: {editing.event_title}</h3>
            <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-400 hover:text-rose-500">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">عنوان سانس</label>
              <input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
              />
            </div>
            <JalaliDateTimePicker
              label="تاریخ و ساعت اجرا (شمسی)"
              gregorianDate={editing.session_date}
              jalaliDate={editing.jalali_date}
              time={editing.start_time}
              onChange={(v) => setEditing({ ...editing, session_date: v.gregorianDate, jalali_date: v.jalaliDate, start_time: v.time })}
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

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">زمان شروع فروش (ISO UTC یا خالی برای فوری)</label>
              <input
                dir="ltr"
                value={editing.sale_starts_at || ''}
                onChange={(e) => setEditing({ ...editing, sale_starts_at: e.target.value })}
                placeholder="2026-12-05T10:00:00.000Z"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] font-data"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">برچسب اختیاری سانس (مثلاً ظرفیت محدود)</label>
              <div className="flex items-center gap-2">
                <input
                  value={editing.badge_text || ''}
                  onChange={(e) => setEditing({ ...editing, badge_text: e.target.value, badge_active: e.target.value.trim() ? 1 : 0 })}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                />
                <select
                  value={editing.badge_color || 'violet'}
                  onChange={(e) => setEditing({ ...editing, badge_color: e.target.value })}
                  className="px-2 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
                >
                  <option value="violet">بنفش</option>
                  <option value="rose">قرمز</option>
                  <option value="amber">طلایی</option>
                  <option value="emerald">سبز</option>
                  <option value="sky">آبی</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">وضعیت سانس</label>
              <select
                value={editing.status}
                onChange={(e) => setEditing({ ...editing, status: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117]"
              >
                <option value="on_sale">در حال فروش</option>
                <option value="paused">توقف فروش</option>
                <option value="sold_out">ظرفیت تکمیل</option>
                <option value="cancelled">لغوشده</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-white/10">
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={Boolean(editing.allow_late_rep_sale)}
                onChange={(e) => setEditing({ ...editing, allow_late_rep_sale: e.target.checked ? 1 : 0 })}
              />
              مجوز فروش دیرهنگام نماینده (پس از مهلت ۲۰ دقیقه قبل از اجرا)
            </label>
            <button type="button" onClick={saveEdit} className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold">
              <Save className="w-4 h-4" />
              ذخیره تغییرات سانس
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
              <th className="p-3">نوع / نقشه</th>
              <th className="p-3">فروش / مهمان / ظرفیت</th>
              <th className="p-3">وضعیت واقعی سرور</th>
              <th className="p-3">برچسب</th>
              <th className="p-3">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {sessions.map((s) => (
              <tr key={s.id}>
                <td className="p-3">
                  <div className="font-bold text-slate-900 dark:text-white">{s.event_title}</div>
                  <div className="text-slate-500">{s.title}</div>
                </td>
                <td className="p-3 font-data">
                  {s.jalali_date} · {s.start_time}
                </td>
                <td className="p-3">
                  {s.sale_type === 'capacity' ? 'ظرفیت آزاد' : s.hall_map_name || 'نقشه صندلی'}
                </td>
                <td className="p-3 font-data">
                  {formatNumberFa(s.sold_count)} فروش / {formatNumberFa(s.guest_count || 0)} مهمان / {formatNumberFa(s.capacity)} کل
                </td>
                <td className="p-3">
                  <span
                    className={`font-bold ${
                      s.availability?.effective_status === 'on_sale'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : s.availability?.effective_status === 'scheduled'
                          ? 'text-sky-600 dark:text-sky-400'
                          : 'text-rose-500'
                    }`}
                  >
                    {s.availability?.effective_status === 'sales_closed_cutoff'
                      ? 'بسته (مهلت ۲۰ دقیقه)'
                      : s.availability?.effective_status === 'scheduled'
                        ? 'زمان‌بندی‌شده'
                        : statusLabelFa(s.availability?.effective_status || s.status)}
                  </span>
                </td>
                <td className="p-3">{s.badge_active && s.badge_text ? s.badge_text : '—'}</td>
                <td className="p-3">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setEditing(s)} className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10" title="ویرایش">
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => copySession(s.id)} className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10" title="کپی سانس">
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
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
  const [msg, setMsg] = useState('');

  const load = async (f = filter) => {
    const res = await apiRequest<{ tickets: IssuedTicket[] }>(`/api/admin/tickets?filter=${f}&search=${encodeURIComponent(search)}`);
    setTickets(res.tickets || []);
  };

  useEffect(() => {
    load(filter);
  }, [filter]);

  const cancelTicket = async (id: number) => {
    await apiRequest(`/api/admin/tickets/${id}/cancel`, { method: 'POST' });
    setMsg('بلیت باطل شد و صندلی/ظرفیت آن به‌صورت خودکار آزاد گردید.');
    await load(filter);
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
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="کد بلیت، نام، موبایل یا رویداد..."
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

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720]">
        <table className="w-full text-right">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
            <tr>
              <th className="p-3">کد بلیت</th>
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
              <tr key={t.id}>
                <td className="p-3 font-data font-bold text-[var(--tikama-primary)]">{t.ticket_code}</td>
                <td className="p-3">
                  {t.is_guest ? (
                    <span className="font-bold text-violet-600 dark:text-violet-400">بلیت مهمان {t.rep_code ? `(${t.rep_code})` : ''}</span>
                  ) : (
                    <span>فروش عادی</span>
                  )}
                </td>
                <td className="p-3">
                  <div className="font-bold text-slate-900 dark:text-white">{t.event_title}</div>
                  <div className="text-slate-400 font-data">{t.jalali_date} · {t.start_time}</div>
                </td>
                <td className="p-3 font-data">{t.seat_label} ({t.section_name})</td>
                <td className="p-3">
                  <div>{t.buyer_name}</div>
                  <div className="font-data text-[11px] text-slate-400">{t.buyer_mobile}</div>
                </td>
                <td className="p-3 font-data">{t.is_guest ? 'رایگان (مهمان)' : formatToman(t.price_toman)}</td>
                <td className="p-3 font-bold">{statusLabelFa(t.status)}</td>
                <td className="p-3">
                  {t.status === 'valid' && (
                    <button
                      type="button"
                      onClick={() => cancelTicket(t.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/25"
                    >
                      ابطال و آزادسازی
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {tickets.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-400">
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
// 4. SEAT LOCKS MANAGER (SUPER ADMIN FORCE-RELEASE)
// =========================================================================
export const AdminSeatLocksManager: React.FC = () => {
  const [status, setStatus] = useState<'active' | 'expired' | 'released' | 'all'>('active');
  const [locks, setLocks] = useState<SeatLockRecord[]>([]);
  const [msg, setMsg] = useState('');

  const load = async (st = status) => {
    const res = await apiRequest<{ locks: SeatLockRecord[] }>(`/api/admin/seat-locks?status=${st}`);
    setLocks(res.locks || []);
  };

  useEffect(() => {
    load(status);
  }, [status]);

  const forceRelease = async (id: number) => {
    await apiRequest(`/api/admin/seat-locks/${id}/release`, { method: 'POST' });
    setMsg('قفل صندلی توسط مدیر اصلی باز شد و صندلی مجدداً قابل فروش است.');
    await load(status);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Lock className="w-5 h-5 text-orange-500" />
          مدیریت قفل صندلی‌های نمایندگان
        </h2>
        <div className="flex gap-2">
          {[
            { id: 'active' as const, label: 'قفل‌های فعال' },
            { id: 'expired' as const, label: 'منقضی‌شده' },
            { id: 'released' as const, label: 'آزادشده' },
            { id: 'all' as const, label: 'همه' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatus(t.id)}
              className={`px-3.5 py-2 rounded-xl font-bold ${
                status === t.id ? 'bg-orange-500 text-white' : 'bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">{msg}</div>}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720]">
        <table className="w-full text-right">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
            <tr>
              <th className="p-3">نماینده</th>
              <th className="p-3">رویداد / سانس</th>
              <th className="p-3">صندلی</th>
              <th className="p-3">مدت (دقیقه)</th>
              <th className="p-3">انقضا</th>
              <th className="p-3">وضعیت</th>
              <th className="p-3">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {locks.map((l) => (
              <tr key={l.id}>
                <td className="p-3">
                  <div className="font-bold">{l.rep_name}</div>
                  <div className="font-data text-slate-400">{l.rep_code}</div>
                </td>
                <td className="p-3">
                  <div className="font-bold">{l.event_title}</div>
                  <div className="text-slate-400 font-data">{l.jalali_date} · {l.start_time}</div>
                </td>
                <td className="p-3 font-data font-bold text-orange-500">{l.seat_code}</td>
                <td className="p-3 font-data">{formatNumberFa(l.duration_minutes)} دقیقه</td>
                <td className="p-3 font-data">{formatJalaliFromIso(l.expires_at)}</td>
                <td className="p-3 font-bold">
                  {l.status === 'active' ? 'فعال (قفل)' : l.status === 'expired' ? 'منقضی‌شده' : 'آزادشده'}
                </td>
                <td className="p-3">
                  {l.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => forceRelease(l.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-500 text-white font-bold"
                    >
                      <Unlock className="w-3.5 h-3.5" /> آزادسازی اجباری
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {locks.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-400">
                  قفل صندلی در این وضعیت ثبت نشده است.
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
// 5. MEDIA LIBRARY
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
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {[
            { key: 'seat_color_available', label: 'صندلی آزاد' },
            { key: 'seat_color_sold', label: 'صندلی فروخته‌شده' },
            { key: 'seat_color_guest', label: 'بلیت مهمان (نماینده)' },
            { key: 'seat_color_locked', label: 'صندلی قفل‌شده' },
            { key: 'seat_color_held', label: 'رزرو موقت (در حال پرداخت)' },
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
        <h3 className="text-sm font-black text-slate-900 dark:text-white">قوانین فروش، توقف خودکار و قفل صندلی</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
            <label className="block font-bold mb-1">حداکثر مدت مجاز قفل صندلی توسط نماینده (دقیقه)</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={cfg.max_rep_lock_minutes ?? '120'}
              onChange={(e) => setCfg({ ...cfg, max_rep_lock_minutes: e.target.value })}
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
    </div>
  );
};

// =========================================================================
// 7. RBAC PERMISSION GROUPS MANAGER
// =========================================================================
const PERMISSION_LABELS: Record<string, string> = {
  view_all_events: 'مشاهده تمام رویدادها',
  view_assigned_events: 'مشاهده رویدادهای مجاز',
  sell_ticket: 'فروش بلیت',
  create_order: 'ثبت سفارش',
  issue_ticket: 'صدور بلیت',
  issue_guest_ticket: 'صدور بلیت مهمان',
  lock_seats: 'قفل کردن صندلی بدون بلیت',
  print_ticket: 'چاپ بلیت',
  view_own_orders: 'مشاهده سفارش‌های خود',
  view_other_orders: 'مشاهده سفارش سایر نمایندگان',
  view_own_sales: 'مشاهده فروش خود',
  view_total_sales: 'مشاهده فروش کل',
  view_commissions: 'مشاهده پورسانت',
  view_customer_contacts: 'مشاهده شماره تماس خریداران',
  apply_discount: 'اعمال کد تخفیف',
  export_reports: 'خروجی گزارش',
  cancel_order: 'لغو سفارش',
  refund_order: 'استرداد وجه',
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
