import { Download, Heart, LifeBuoy, Receipt, Tag, Ticket, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, downloadAuthPdf, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa, toPersianDigits } from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import type { AuthUser, BrandSettings, EventItem, IssuedTicket, OrderRecord } from '../types/tikama';
import { OfficialTicketCard } from './OfficialTicketCard';

interface CustomerAccountViewProps {
  user: AuthUser;
  brand?: BrandSettings;
  onOpenEvent: (ev: EventItem) => void;
  onUserUpdated: (u: AuthUser) => void;
}

function splitName(fullName?: string): { first: string; last: string } {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

export const CustomerAccountView: React.FC<CustomerAccountViewProps> = ({
  user,
  brand,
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
  const [qrModalTicket, setQrModalTicket] = useState<IssuedTicket | null>(null);

  const initNames = splitName(user.full_name);
  const [firstName, setFirstName] = useState(user.first_name || initNames.first);
  const [lastName, setLastName] = useState(user.last_name || initNames.last);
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
  }, [user.id]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiRequest<{ user: AuthUser }>('/api/customer/profile', {
      method: 'PUT',
      body: JSON.stringify({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
        email,
      }),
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
            { id: 'tickets', label: 'بلیت‌های من', icon: Ticket },
            { id: 'orders', label: 'سفارش‌ها', icon: Receipt },
            { id: 'favorites', label: 'علاقه‌مندی‌ها', icon: Heart },
            { id: 'discounts', label: 'تخفیف‌ها', icon: Tag },
            { id: 'profile', label: 'پروفایل', icon: User },
            { id: 'support', label: 'پشتیبانی', icon: LifeBuoy },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setTab(item.id as any);
                setMsg('');
              }}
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
            <div className="space-y-8">
              {data.tickets.length === 0 ? (
                <p className="text-sm text-slate-500 py-12 text-center">هنوز بلیتی در حساب کاربری شما صادر نشده است.</p>
              ) : (
                (() => {
                  // Group tickets by order_id or shared 8-digit ticket_number so each order has ONE unified multi-page PDF download!
                  const groups: { key: string; ticketNumber: string; orderNumber: string; tickets: IssuedTicket[] }[] = [];
                  const map = new Map<string, { key: string; ticketNumber: string; orderNumber: string; tickets: IssuedTicket[] }>();
                  for (const t of data.tickets) {
                    const key = t.order_id
                      ? `ord:${t.order_id}`
                      : t.ticket_number
                        ? `num:${t.ticket_number}`
                        : `single:${t.id}`;
                    let g = map.get(key);
                    if (!g) {
                      g = {
                        key,
                        ticketNumber: String(t.ticket_number || t.ticket_code || ''),
                        orderNumber: String(t.order_number || ''),
                        tickets: [],
                      };
                      map.set(key, g);
                      groups.push(g);
                    }
                    g.tickets.push(t);
                  }
                  return groups.map((group) => {
                    const first = group.tickets[0];
                    const pdfUrl = group.orderNumber
                      ? `/api/orders/${encodeURIComponent(group.orderNumber)}/tickets.pdf`
                      : group.ticketNumber && /^\d{8}$/.test(group.ticketNumber)
                        ? `/api/tickets/by-number/${encodeURIComponent(group.ticketNumber)}/pdf`
                        : `/api/tickets/${first.id}/pdf`;
                    const pdfFilename = `TIKAMA-${group.ticketNumber || first.ticket_code}.pdf`;
                    return (
                      <div key={group.key} className="max-w-[820px] mx-auto space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10">
                          <div className="space-y-0.5 text-xs">
                            <div className="font-bold text-slate-900 dark:text-white">{first.event_title}</div>
                            <div className="text-slate-500 dark:text-slate-400 font-data">
                              شماره بلیت: <strong className="text-slate-900 dark:text-white tracking-wider" dir="ltr">{group.ticketNumber}</strong>
                              {' · '}
                              {formatNumberFa(group.tickets.length)} صندلی ({formatNumberFa(group.tickets.length)} صفحه PDF)
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await downloadAuthPdf(pdfUrl, pdfFilename);
                              } catch (err: any) {
                                setMsg(err.message);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                            <span>
                              {group.tickets.length > 1
                                ? `دانلود فایل PDF بلیت‌های سفارش (${formatNumberFa(group.tickets.length)} صفحه)`
                                : 'دانلود فایل PDF بلیت'}
                            </span>
                          </button>
                        </div>

                        <div className="space-y-5">
                          {group.tickets.map((t, idx) => (
                            <div key={t.id} className="space-y-1.5">
                              {group.tickets.length > 1 && (
                                <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                                  <span>
                                    صفحه {formatNumberFa(idx + 1)} از {formatNumberFa(group.tickets.length)}
                                    {t.sale_type !== 'capacity' ? ` — ردیف ${toPersianDigits(t.row_label || '—')}، صندلی ${toPersianDigits(t.seat_number || t.seat_label)}` : ''}
                                  </span>
                                  <span className="font-data" dir="ltr">#{group.ticketNumber}</span>
                                </div>
                              )}
                              <OfficialTicketCard
                                ticket={t}
                                brand={brand}
                                onOpenQrModal={t.qrDataUrl ? () => setQrModalTicket(t) : undefined}
                                onPrint={() => window.print()}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </div>
          )}

          {tab === 'orders' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="p-4">شماره بلیت</th>
                    <th className="p-4">رویداد</th>
                    <th className="p-4">تاریخ ثبت (شمسی)</th>
                    <th className="p-4">تعداد</th>
                    <th className="p-4">مبلغ نهایی</th>
                    <th className="p-4">وضعیت</th>
                    <th className="p-4">فایل PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {data.orders.map((o) => {
                    const orderCodeDisplay = o.ticket_number || o.order_number;
                    return (
                      <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                        <td className="p-4 font-data font-bold tracking-wider" dir="ltr">{orderCodeDisplay}</td>
                        <td className="p-4 font-medium text-slate-900 dark:text-white">{o.event_title}</td>
                        <td className="p-4 tabular-nums text-slate-500">{formatJalaliFromIso(o.created_at)}</td>
                        <td className="p-4 tabular-nums">{formatNumberFa(o.ticket_count)}</td>
                        <td className="p-4 tabular-nums font-semibold">{formatToman(o.total_toman)}</td>
                        <td className="p-4">{statusLabelFa(o.status)}</td>
                        <td className="p-4">
                          {(o.status === 'paid' || o.status === 'completed') && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadAuthPdf(
                                    `/api/orders/${encodeURIComponent(o.order_number)}/tickets.pdf`,
                                    `TIKAMA-${orderCodeDisplay}.pdf`
                                  );
                                } catch (err: any) {
                                  setMsg(err.message);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>دانلود PDF ({formatNumberFa(o.ticket_count)} صفحه)</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-500">نام</label>
                  <input
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500">نام خانوادگی</label>
                  <input
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">شماره تلفن همراه (شناسه یکتای حساب)</label>
                <input
                  disabled
                  dir="ltr"
                  value={user.mobile}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-sm font-data opacity-70"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">ایمیل (اختیاری)</label>
                <input
                  dir="ltr"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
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

      {/* High-Contrast QR Code Viewer Modal */}
      {qrModalTicket && qrModalTicket.qrDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setQrModalTicket(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">رمزینه ورود (QR Code)</h3>
              <button
                type="button"
                onClick={() => setQrModalTicket(null)}
                aria-label="بستن"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-white rounded-2xl border border-slate-200 inline-block mx-auto">
              <img src={qrModalTicket.qrDataUrl} alt={qrModalTicket.ticket_number || qrModalTicket.ticket_code} className="w-56 h-56" />
            </div>
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-data">
              <div className="font-bold text-sm text-slate-900 dark:text-white">{qrModalTicket.event_title}</div>
              {(() => {
                const dp =
                  qrModalTicket.weekday_fa && qrModalTicket.formatted_date_fa
                    ? { weekdayFa: qrModalTicket.weekday_fa, fullDateFa: qrModalTicket.formatted_date_fa }
                    : formatJalaliWeekdayDate(qrModalTicket.session_date, qrModalTicket.jalali_date);
                return (
                  <div>
                    {dp.weekdayFa ? `${dp.weekdayFa}، ` : ''}
                    {dp.fullDateFa} · ساعت {toPersianDigits(qrModalTicket.start_time || '—')}
                  </div>
                );
              })()}
              <div>
                {qrModalTicket.sale_type === 'capacity'
                  ? 'پذیرش آزاد'
                  : `ردیف ${toPersianDigits(qrModalTicket.row_label || '—')} · صندلی ${toPersianDigits(qrModalTicket.seat_number || qrModalTicket.seat_label)}`}
              </div>
              <div>
                شماره بلیت:{' '}
                <strong className="text-slate-900 dark:text-white tracking-widest" dir="ltr">
                  {qrModalTicket.ticket_number || qrModalTicket.ticket_code}
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
