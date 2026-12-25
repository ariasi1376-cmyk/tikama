import { Award, Bell, ChevronDown, ChevronUp, Download, Heart, LifeBuoy, Receipt, Ticket, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, downloadAuthPdf, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa, toPersianDigits } from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import type { AuthUser, BrandSettings, EventItem, IssuedTicket, OrderRecord } from '../types/tikama';
import { CustomerLoyaltyTab, CustomerNotificationsTab } from './CustomerEngagementTabs';
import { OfficialTicketCard } from './OfficialTicketCard';
import { SupportTicketsPanel } from './SupportTicketsPanel';

interface CustomerAccountViewProps {
  user: AuthUser;
  brand?: BrandSettings;
  onOpenEvent: (ev: EventItem) => void;
  onUserUpdated: (u: AuthUser) => void;
}

function resolveUserFullName(u: AuthUser): string {
  const combined = `${u.first_name || ''} ${u.last_name || ''}`.trim();
  return (u.full_name || combined || '').trim();
}

export const CustomerAccountView: React.FC<CustomerAccountViewProps> = ({
  user,
  brand,
  onOpenEvent,
  onUserUpdated,
}) => {
  const [tab, setTab] = useState<'tickets' | 'orders' | 'loyalty' | 'notifications' | 'favorites' | 'profile' | 'support'>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p && ['tickets', 'orders', 'loyalty', 'notifications', 'favorites', 'profile', 'support'].includes(p)) {
        return p as any;
      }
    } catch {
      // ignore
    }
    return 'tickets';
  });
  const [data, setData] = useState<{
    orders: OrderRecord[];
    tickets: IssuedTicket[];
    favorites: EventItem[];
    support: { id: number; subject: string; message: string; status: string; admin_reply: string; created_at: string }[];
  }>({ orders: [], tickets: [], favorites: [], support: [] });
  const [loading, setLoading] = useState(true);
  const [qrModalTicket, setQrModalTicket] = useState<IssuedTicket | null>(null);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});

  const [fullName, setFullName] = useState(resolveUserFullName(user));
  const [email, setEmail] = useState(user.email || '');
  const [unreadSupport, setUnreadSupport] = useState(0);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [msg, setMsg] = useState('');

  async function loadDashboard() {
    setLoading(true);
    try {
      const [res, unreadRes, notifRes] = await Promise.all([
        apiRequest<any>('/api/customer/dashboard'),
        apiRequest<{ unreadCount: number }>('/api/support/unread-count').catch(() => ({ unreadCount: 0 })),
        apiRequest<{ unreadCount: number }>('/api/customer/notifications').catch(() => ({ unreadCount: 0 })),
      ]);
      setData(res);
      setUnreadSupport(Number(unreadRes.unreadCount || 0));
      setUnreadNotifs(Number(notifRes.unreadCount || 0));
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
        first_name: fullName.trim(),
        last_name: '',
        full_name: fullName.trim(),
        email,
      }),
    });
    onUserUpdated(res.user);
    setMsg('اطلاعات حساب کاربری به‌روزرسانی شد.');
  }

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">حساب کاربری {user.full_name}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            شماره موبایل: {toPersianDigits(user.mobile)} · بلیت‌های فعال: {formatNumberFa(data.tickets.filter((t) => t.status === 'valid').length)}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#121524] border border-slate-200 dark:border-white/10 overflow-x-auto">
          {[
            { id: 'tickets', label: 'بلیت‌های من', icon: Ticket },
            { id: 'orders', label: 'سفارش‌ها', icon: Receipt },
            { id: 'loyalty', label: 'باشگاه مشتریان', icon: Award },
            { id: 'notifications', label: 'اعلان‌ها', icon: Bell },
            { id: 'favorites', label: 'علاقه‌مندی‌ها', icon: Heart },
            { id: 'profile', label: 'پروفایل', icon: User },
            { id: 'support', label: 'پشتیبانی', icon: LifeBuoy },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setTab(item.id as any);
                setMsg('');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {item.id === 'support' && unreadSupport > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black font-data">
                  {formatNumberFa(unreadSupport)}
                </span>
              )}
              {item.id === 'notifications' && unreadNotifs > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#3B6BFF] text-white text-[10px] font-black font-data">
                  {formatNumberFa(unreadNotifs)}
                </span>
              )}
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
            <div className="space-y-5">
              {data.tickets.length === 0 ? (
                <p className="text-sm text-slate-500 py-12 text-center">هنوز بلیتی در حساب کاربری شما صادر نشده است.</p>
              ) : (
                (() => {
                  const ordersById = new Map<number, OrderRecord>();
                  const ordersByNum = new Map<string, OrderRecord>();
                  for (const o of data.orders || []) {
                    ordersById.set(o.id, o);
                    if (o.order_number) ordersByNum.set(String(o.order_number), o);
                  }

                  const groups: {
                    key: string;
                    ticketNumber: string;
                    orderNumber: string;
                    order: OrderRecord | null;
                    tickets: IssuedTicket[];
                  }[] = [];
                  const map = new Map<string, typeof groups[number]>();
                  for (const t of data.tickets) {
                    const key = t.order_id
                      ? `ord:${t.order_id}`
                      : t.ticket_number
                        ? `num:${t.ticket_number}`
                        : `single:${t.id}`;
                    let g = map.get(key);
                    if (!g) {
                      const matchedOrder =
                        (t.order_id ? ordersById.get(Number(t.order_id)) : undefined) ||
                        (t.order_number ? ordersByNum.get(String(t.order_number)) : undefined) ||
                        null;
                      g = {
                        key,
                        ticketNumber: String(t.ticket_number || t.ticket_code || matchedOrder?.ticket_number || ''),
                        orderNumber: String(t.order_number || matchedOrder?.order_number || ''),
                        order: matchedOrder,
                        tickets: [],
                      };
                      map.set(key, g);
                      groups.push(g);
                    }
                    g.tickets.push(t);
                  }

                  return groups.map((group, gIdx) => {
                    const first = group.tickets[0];
                    const order = group.order;
                    const isExpanded =
                      expandedOrders[group.key] !== undefined ? expandedOrders[group.key] : gIdx === 0 || groups.length === 1;
                    const dp =
                      first.weekday_fa && first.formatted_date_fa
                        ? { weekdayFa: first.weekday_fa, fullDateFa: first.formatted_date_fa }
                        : formatJalaliWeekdayDate(first.session_date, first.jalali_date);
                    const totalAmount =
                      order?.total_toman !== undefined
                        ? Number(order.total_toman)
                        : group.tickets.reduce((sum, x) => sum + Number(x.price_toman || 0), 0);
                    const orderStatus = order?.status || first.status || 'valid';
                    const purchaseDateIso = order?.created_at || first.created_at;
                    const orderCodeDisplay = group.orderNumber || group.ticketNumber || first.ticket_code;
                    const pdfUrl = group.orderNumber
                      ? `/api/orders/${encodeURIComponent(group.orderNumber)}/tickets.pdf`
                      : group.ticketNumber && /^\d{8}$/.test(group.ticketNumber)
                        ? `/api/tickets/by-number/${encodeURIComponent(group.ticketNumber)}/pdf`
                        : `/api/tickets/${first.id}/pdf`;
                    const pdfFilename = `TIKAMA-${group.ticketNumber || first.ticket_code}.pdf`;

                    return (
                      <div
                        key={group.key}
                        className="max-w-[840px] mx-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524] overflow-hidden shadow-xs"
                      >
                        {/* Collapsible Order Header */}
                        <div className="p-4 sm:p-5 bg-slate-50/90 dark:bg-white/[0.02] border-b border-slate-200/80 dark:border-white/10 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                                  {first.event_title}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                    orderStatus === 'paid' || orderStatus === 'completed' || orderStatus === 'valid'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : orderStatus === 'cancelled'
                                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                        : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {statusLabelFa(orderStatus)}
                                </span>
                              </div>
                              <div className="text-xs text-slate-600 dark:text-slate-300 font-data">
                                {dp.weekdayFa ? `${dp.weekdayFa}، ` : ''}
                                {dp.fullDateFa} · ساعت {toPersianDigits(first.start_time || '—')}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await downloadAuthPdf(pdfUrl, pdfFilename);
                                  } catch (err: any) {
                                    setMsg(err.message);
                                  }
                                }}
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
                                  setExpandedOrders((prev) => ({ ...prev, [group.key]: !isExpanded }))
                                }
                                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#090B14] text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <span>{isExpanded ? 'بستن بلیت‌ها' : `مشاهده ${formatNumberFa(group.tickets.length)} بلیت`}</span>
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>

                          {/* Order Summary Metadata Row */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-[11px]">
                            <div>
                              <span className="text-slate-500 block">کد سفارش</span>
                              <strong className="font-data text-slate-900 dark:text-white tracking-wider" dir="ltr">
                                {toPersianDigits(orderCodeDisplay)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">تاریخ خرید</span>
                              <strong className="font-data text-slate-900 dark:text-white tabular-nums">
                                {purchaseDateIso ? formatJalaliFromIso(purchaseDateIso) : '—'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">تعداد بلیت</span>
                              <strong className="font-data text-slate-900 dark:text-white tabular-nums">
                                {formatNumberFa(group.tickets.length)} بلیت
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-500 block">مبلغ کل</span>
                              <strong className="font-data text-slate-900 dark:text-white tabular-nums">
                                {totalAmount > 0 ? formatToman(totalAmount) : 'رایگان'}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Expanded Individual Tickets */}
                        {isExpanded && (
                          <div className="p-4 sm:p-5 space-y-5 bg-slate-100/60 dark:bg-[#090B14]/60">
                            {group.tickets.map((t, idx) => (
                              <div key={t.id} className="space-y-1.5">
                                {group.tickets.length > 1 && (
                                  <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 px-1">
                                    <span>
                                      بلیت {formatNumberFa(idx + 1)} از {formatNumberFa(group.tickets.length)}
                                      {t.sale_type !== 'capacity'
                                        ? ` — ردیف ${toPersianDigits(t.row_label || '—')}، صندلی ${toPersianDigits(t.seat_number || t.seat_label)}`
                                        : ' — پذیرش آزاد'}
                                    </span>
                                    <span className="font-data" dir="ltr">#{toPersianDigits(t.ticket_number || t.ticket_code)}</span>
                                  </div>
                                )}
                                <OfficialTicketCard
                                  ticket={t}
                                  brand={brand}
                                  onOpenQrModal={() => setQrModalTicket(t)}
                                  onPrint={() => window.print()}
                                />
                              </div>
                            ))}
                          </div>
                        )}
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
                        <td className="p-4 font-data font-bold tracking-wider" dir="ltr">{toPersianDigits(orderCodeDisplay)}</td>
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

          {tab === 'profile' && (
            <form onSubmit={saveProfile} className="max-w-lg p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="space-y-1">
                <label className="text-xs text-slate-500">نام</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">شماره تلفن همراه (شناسه یکتای حساب)</label>
                <input
                  disabled
                  dir="ltr"
                  value={toPersianDigits(user.mobile)}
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

          {tab === 'loyalty' && <CustomerLoyaltyTab />}

          {tab === 'notifications' && <CustomerNotificationsTab onUnreadChanged={setUnreadNotifs} />}

          {tab === 'support' && (
            <SupportTicketsPanel mode="customer" onUnreadChanged={setUnreadSupport} />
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
                  {toPersianDigits(qrModalTicket.ticket_number || qrModalTicket.ticket_code)}
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
