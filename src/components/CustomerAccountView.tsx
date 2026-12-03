import { Heart, LifeBuoy, Printer, Receipt, Tag, Ticket, User } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type { AuthUser, EventItem, IssuedTicket, OrderRecord } from '../types/tikama';

interface CustomerAccountViewProps {
  user: AuthUser;
  onOpenEvent: (ev: EventItem) => void;
  onUserUpdated: (u: AuthUser) => void;
}

export const CustomerAccountView: React.FC<CustomerAccountViewProps> = ({
  user,
  onOpenEvent,
  onUserUpdated,
}) => {
  const [tab, setTab] = useState<'tickets' | 'orders' | 'favorites' | 'discounts' | 'profile' | 'support'>('tickets');
  const [data, setData] = useState<{
    orders: OrderRecord[];
    tickets: IssuedTicket[];
    favorites: EventItem[];
    support: { id: number; subject: string; message: string; status: string; admin_reply: string; created_at: string }[];
    discounts: { code: string; type: string; value: number; ends_at: string | null }[];
  }>({ orders: [], tickets: [], favorites: [], support: [], discounts: [] });
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email || '');
  const [supSubject, setSupSubject] = useState('');
  const [supMessage, setSupMessage] = useState('');
  const [msg, setMsg] = useState('');

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiRequest<any>('/api/customer/dashboard');
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiRequest<{ user: AuthUser }>('/api/customer/profile', {
      method: 'PUT',
      body: JSON.stringify({ full_name: fullName, email }),
    });
    onUserUpdated(res.user);
    setMsg('اطلاعات حساب کاربری به‌روزرسانی شد.');
  }

  async function submitSupport(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/customer/support', {
      method: 'POST',
      body: JSON.stringify({ subject: supSubject, message: supMessage }),
    });
    setSupSubject('');
    setSupMessage('');
    setMsg('درخواست پشتیبانی شما با موفقیت ثبت شد.');
    loadDashboard();
  }

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">حساب کاربری {user.full_name}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            شماره موبایل: {user.mobile} · بلیت‌های فعال: {formatNumberFa(data.tickets.filter((t) => t.status === 'valid').length)}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#121524] border border-slate-200 dark:border-white/10 overflow-x-auto">
          {[
            { id: 'tickets', label: 'بلیت‌ها', icon: Ticket },
            { id: 'orders', label: 'سفارش‌ها', icon: Receipt },
            { id: 'favorites', label: 'علاقه‌مندی‌ها', icon: Heart },
            { id: 'discounts', label: 'تخفیف‌ها', icon: Tag },
            { id: 'profile', label: 'پروفایل', icon: User },
            { id: 'support', label: 'پشتیبانی', icon: LifeBuoy },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => { setTab(item.id as any); setMsg(''); }}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
          {msg}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl bg-slate-100 dark:bg-white/5 animate-pulse" />
      ) : (
        <>
          {tab === 'tickets' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {data.tickets.length === 0 ? (
                <p className="text-sm text-slate-500 col-span-2 py-12 text-center">هنوز بلیتی در حساب کاربری شما صادر نشده است.</p>
              ) : (
                data.tickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-5"
                  >
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-data text-slate-400">{t.ticket_code}</span>
                        <span className={t.status === 'valid' ? 'text-emerald-500 font-semibold' : 'text-slate-400'}>
                          {statusLabelFa(t.status)}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.event_title}</h3>
                      <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 tabular-nums">
                        <div>{t.venue_name} · {t.jalali_date} ساعت {t.start_time}</div>
                        <div>جایگاه: {t.section_name} — صندلی {t.seat_label}</div>
                        <div>مبلغ: {formatToman(t.price_toman)}</div>
                      </div>
                      <button
                        onClick={() => window.print()}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tikama-primary)] cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>چاپ / دانلود بلیت</span>
                      </button>
                    </div>
                    {t.qrDataUrl && (
                      <div className="p-2 bg-white rounded-xl border border-slate-200 shrink-0">
                        <img src={t.qrDataUrl} alt={t.ticket_code} className="w-28 h-28" />
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'orders' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="p-4">شماره سفارش</th>
                    <th className="p-4">رویداد</th>
                    <th className="p-4">تاریخ ثبت (شمسی)</th>
                    <th className="p-4">تعداد</th>
                    <th className="p-4">مبلغ نهایی</th>
                    <th className="p-4">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {data.orders.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                      <td className="p-4 font-data">{o.order_number}</td>
                      <td className="p-4 font-medium text-slate-900 dark:text-white">{o.event_title}</td>
                      <td className="p-4 tabular-nums text-slate-500">{formatJalaliFromIso(o.created_at)}</td>
                      <td className="p-4 tabular-nums">{formatNumberFa(o.ticket_count)}</td>
                      <td className="p-4 tabular-nums font-semibold">{formatToman(o.total_toman)}</td>
                      <td className="p-4">{statusLabelFa(o.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'favorites' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {data.favorites.length === 0 ? (
                <p className="text-sm text-slate-500 col-span-3 py-10 text-center">رویدادی ذخیره نکرده‌اید.</p>
              ) : (
                data.favorites.map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => onOpenEvent(ev)}
                    className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 cursor-pointer space-y-3"
                  >
                    <img src={ev.cover_image} alt={ev.title} className="w-full aspect-[4/3] object-cover rounded-xl" />
                    <div className="font-bold text-sm text-slate-900 dark:text-white">{ev.title}</div>
                    <div className="text-xs text-slate-500">{ev.city} · {ev.jalali_date_label}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'discounts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.discounts.map((d) => (
                <div key={d.code} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-2">
                  <div className="font-data text-lg font-bold text-[var(--tikama-primary)]">{d.code}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {d.type === 'percent' ? `${formatNumberFa(d.value)} درصد تخفیف` : `${formatToman(d.value)} تخفیف مستقیم`}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'profile' && (
            <form onSubmit={saveProfile} className="max-w-lg p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="space-y-1">
                <label className="text-xs text-slate-500">نام و نام خانوادگی</label>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">ایمیل</label>
                <input dir="ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm" />
              </div>
              <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer">
                ذخیره تغییرات
              </button>
            </form>
          )}

          {tab === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={submitSupport} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">ثبت تیکت پشتیبانی جدید</h3>
                <input
                  required
                  value={supSubject}
                  onChange={(e) => setSupSubject(e.target.value)}
                  placeholder="موضوع درخواست"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
                <textarea
                  required
                  rows={4}
                  value={supMessage}
                  onChange={(e) => setSupMessage(e.target.value)}
                  placeholder="توضیحات خود را بنویسید..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
                <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer">
                  ارسال درخواست
                </button>
              </form>
              <div className="space-y-3">
                {data.support.map((t) => (
                  <div key={t.id} className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">{t.subject}</span>
                      <span className="text-slate-400 tabular-nums">{formatJalaliFromIso(t.created_at)}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{t.message}</p>
                    {t.admin_reply && <p className="text-xs text-emerald-500 pt-1">پاسخ پشتیبانی: {t.admin_reply}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
