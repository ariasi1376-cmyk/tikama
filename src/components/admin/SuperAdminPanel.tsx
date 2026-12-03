import {
  BarChart3,
  CalendarPlus,
  Database,
  Download,
  FileText,
  HardDrive,
  LayoutDashboard,
  Palette,
  Plug,
  Receipt,
  ShieldCheck,
  Tag,
  Users,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, getAuthToken, statusLabelFa } from '../../lib/api';
import type { BrandSettings, Category, EventItem } from '../../types/tikama';
import { AdminBrandManager } from './AdminBrandManager';
import { AdminIntegrationsCenter } from './AdminIntegrationsCenter';
import { AdminRepresentatives } from './AdminRepresentatives';

interface SuperAdminPanelProps {
  brand: BrandSettings;
  onBrandUpdated: (b: BrandSettings) => void;
  onCatalogChanged: () => void;
}

type AdminSection =
  | 'dashboard'
  | 'events'
  | 'orders'
  | 'reps'
  | 'discounts'
  | 'brand'
  | 'integrations'
  | 'cms_users'
  | 'reports'
  | 'release';

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({
  brand,
  onBrandUpdated,
  onCatalogChanged,
}) => {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [dash, setDash] = useState<any>(null);
  const [eventsData, setEventsData] = useState<{ events: EventItem[]; categories: Category[] }>({ events: [], categories: [] });
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState({ status: 'all', channel: 'all', search: '' });
  const [discounts, setDiscounts] = useState<any[]>([]);
  const [cmsData, setCmsData] = useState<{ pages: any[]; menus: any[]; sections: any[] }>({ pages: [], menus: [], sections: [] });
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<{ byEvent: any[]; auditLogs: any[] }>({ byEvent: [], auditLogs: [] });
  const [releaseInfo, setReleaseInfo] = useState<any>(null);
  const [feedback, setFeedback] = useState('');

  // New Event Form
  const [evForm, setEvForm] = useState({
    title: '',
    category_id: 1,
    organizer: '',
    director: '',
    artists: '',
    venue_name: '',
    city: 'تهران',
    address: '',
    jalali_date_label: '۱۰ دی ۱۴۰۵',
    base_price_toman: 450000,
    total_capacity: 60,
    has_seat_map: true,
    summary: '',
    cover_image: '/src/assets/images/event_theater_stage_1796331389055.jpg',
  });

  // New Session inline
  const [sessEventId, setSessEventId] = useState<number>(0);
  const [sessTitle, setSessTitle] = useState('');
  const [sessJalali, setSessJalali] = useState('۱۴۰۵/۱۰/۱۲');
  const [sessTime, setSessTime] = useState('۲۰:۰۰');
  const [sessPrice, setSessPrice] = useState(500000);

  // New Discount Form
  const [discForm, setDiscForm] = useState({ code: '', type: 'percent', value: 10, max_uses: 100 });

  async function loadDashboard() {
    const res = await apiRequest('/api/admin/dashboard');
    setDash(res);
  }
  async function loadEvents() {
    const res = await apiRequest<{ events: EventItem[]; categories: Category[] }>('/api/admin/events');
    setEventsData(res);
    if (res.events[0] && !sessEventId) setSessEventId(res.events[0].id);
  }
  async function loadOrders() {
    const q = new URLSearchParams(orderFilter).toString();
    const res = await apiRequest<{ orders: any[] }>(`/api/admin/orders?${q}`);
    setOrders(res.orders || []);
  }
  async function loadDiscounts() {
    const res = await apiRequest<{ discounts: any[] }>('/api/admin/discounts');
    setDiscounts(res.discounts || []);
  }
  async function loadCmsAndUsers() {
    const [cms, usr] = await Promise.all([apiRequest<any>('/api/admin/cms'), apiRequest<any>('/api/admin/users')]);
    setCmsData(cms);
    setUsers(usr.users || []);
  }
  async function loadReports() {
    const res = await apiRequest<any>('/api/admin/reports');
    setReports(res);
  }
  async function loadRelease() {
    const res = await apiRequest<any>('/api/admin/system/release');
    setReleaseInfo(res);
  }

  useEffect(() => {
    setFeedback('');
    if (section === 'dashboard') loadDashboard();
    if (section === 'events' || section === 'reps') loadEvents();
    if (section === 'orders') loadOrders();
    if (section === 'discounts') loadDiscounts();
    if (section === 'cms_users') loadCmsAndUsers();
    if (section === 'reports') loadReports();
    if (section === 'release') loadRelease();
  }, [section]);

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/admin/events', { method: 'POST', body: JSON.stringify(evForm) });
    setFeedback('رویداد جدید همراه با سانس افتتاحیه و نقشه صندلی ایجاد شد.');
    setEvForm({ ...evForm, title: '', summary: '' });
    loadEvents();
    onCatalogChanged();
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    if (!sessEventId) return;
    await apiRequest(`/api/admin/events/${sessEventId}/sessions`, {
      method: 'POST',
      body: JSON.stringify({ title: sessTitle, jalali_date: sessJalali, start_time: sessTime, price_toman: sessPrice }),
    });
    setFeedback('سانس جدید با موفقیت افزوده شد.');
    setSessTitle('');
    loadEvents();
  }

  async function handleRefundOrder(orderId: number, action: 'refund' | 'cancel') {
    await apiRequest(`/api/admin/orders/${orderId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setFeedback(action === 'refund' ? 'سفارش مسترد، صندلی آزاد و پورسانت اصلاح شد.' : 'سفارش لغو و صندلی‌ها آزاد شدند.');
    loadOrders();
  }

  async function handleCreateDiscount(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/api/admin/discounts', { method: 'POST', body: JSON.stringify(discForm) });
    setDiscForm({ code: '', type: 'percent', value: 10, max_uses: 100 });
    setFeedback('کد تخفیف جدید فعال شد.');
    loadDiscounts();
  }

  async function handleDownloadFile(url: string, filename: string) {
    const token = getAuthToken();
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const navItems: { id: AdminSection; label: string; icon: React.ElementType }[] = [
    { id: 'dashboard', label: 'داشبورد مرکزی', icon: LayoutDashboard },
    { id: 'events', label: 'رویدادها و سانس‌ها', icon: CalendarPlus },
    { id: 'orders', label: 'سفارش‌ها و استرداد', icon: Receipt },
    { id: 'reps', label: 'نمایندگان و RBAC', icon: Users },
    { id: 'discounts', label: 'مدیریت تخفیف‌ها', icon: Tag },
    { id: 'brand', label: 'هویت بصری و برندینگ', icon: Palette },
    { id: 'integrations', label: 'درگاه‌ها و پیامک', icon: Plug },
    { id: 'cms_users', label: 'محتوا و کاربران', icon: FileText },
    { id: 'reports', label: 'گزارش‌گیری و Audit', icon: BarChart3 },
    { id: 'release', label: 'نسخه و بسته cPanel', icon: HardDrive },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar Navigation */}
        <aside className="lg:col-span-3 xl:col-span-2 p-3 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 lg:sticky lg:top-20 space-y-1">
          <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/10 mb-2">
            <div className="text-xs font-bold text-slate-900 dark:text-white">پنل Super Admin</div>
            <div className="text-[11px] text-slate-500">کنترل کامل هسته تیکاما</div>
          </div>
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer text-right ${
                    active
                      ? 'text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                  style={active ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main className="lg:col-span-9 xl:col-span-10 space-y-6 min-w-0">
          {feedback && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">
              {feedback}
            </div>
          )}

          {/* 1. DASHBOARD */}
          {section === 'dashboard' && dash && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white">داشبورد عملیاتی و مالی تیکاما</h1>
                  <p className="text-xs text-slate-500 mt-0.5">تمامی ارقام به‌صورت زنده از دیتابیس SQLite و با واحد تومان محاسبه می‌شوند.</p>
                </div>
                <button
                  onClick={() => handleDownloadFile('/api/admin/reports/export.csv', 'tikama-financial-report.csv')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> خروجی Excel / CSV
                </button>
              </div>

              {/* KPI Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'مجموع فروش کل', val: formatToman(dash.kpis.total_sales) },
                  { label: 'فروش امروز', val: formatToman(dash.kpis.today_sales) },
                  { label: 'فروش ماه جاری', val: formatToman(dash.kpis.month_sales) },
                  { label: 'درآمد خالص (پس از پورسانت)', val: formatToman(dash.kpis.net_revenue) },
                  { label: 'تعداد کل سفارش‌ها', val: formatNumberFa(dash.kpis.total_orders) },
                  { label: 'بلیت‌های فروخته‌شده', val: formatNumberFa(dash.kpis.tickets_sold) },
                  { label: 'کاربران / نمایندگان فعال', val: `${formatNumberFa(dash.kpis.users)} / ${formatNumberFa(dash.kpis.reps)}` },
                  { label: 'رویدادهای در حال فروش', val: formatNumberFa(dash.kpis.active_events) },
                  { label: 'مجموع تخفیف‌ها', val: formatToman(dash.kpis.total_discounts) },
                  { label: 'پورسانت نمایندگان', val: formatToman(dash.kpis.total_commissions) },
                  { label: 'سفارش در انتظار پرداخت', val: formatNumberFa(dash.kpis.pending_orders) },
                  { label: 'سفارش لغو / مسترد / ناموفق', val: formatNumberFa(dash.kpis.cancelled_orders) },
                ].map((k) => (
                  <div key={k.label} className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{k.label}</div>
                    <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums">{k.val}</div>
                  </div>
                ))}
              </div>

              {/* Revenue Chart + Sales by Channel */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">نمودار روند فروش روزانه (تومان)</h3>
                  <div className="h-64 w-full">
                    {dash.dailyChart.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dash.dailyChart}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                          <XAxis dataKey="jalali" stroke="#94a3b8" fontSize={11} />
                          <YAxis stroke="#94a3b8" fontSize={11} />
                          <Tooltip
                            contentStyle={{ backgroundColor: '#121524', borderColor: '#334155', borderRadius: 12, fontSize: 12 }}
                            formatter={(val: any) => [formatToman(Number(val)), 'فروش']}
                          />
                          <Bar dataKey="revenue" fill={brand.primary_color || '#7C3AED'} radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        پس از ثبت اولین سفارش پرداخت‌شده، نمودار فروش واقعی در اینجا ترسیم می‌شود.
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">تفکیک فروش بر اساس کانال</h3>
                  <div className="space-y-3 text-xs">
                    {dash.salesByChannel.length === 0 ? (
                      <p className="text-slate-500 py-8 text-center">هنوز فروشی ثبت نشده است.</p>
                    ) : (
                      dash.salesByChannel.map((c: any) => (
                        <div key={c.channel} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{statusLabelFa(c.channel)}</div>
                            <div className="text-[11px] text-slate-500 tabular-nums">{formatNumberFa(c.order_count)} سفارش</div>
                          </div>
                          <div className="font-bold tabular-nums">{formatToman(c.revenue)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. EVENTS & SESSIONS */}
          {section === 'events' && (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr>
                      <th className="p-3.5">عنوان رویداد</th>
                      <th className="p-3.5">دسته / شهر</th>
                      <th className="p-3.5">قیمت پایه</th>
                      <th className="p-3.5">سانس‌ها / فروش</th>
                      <th className="p-3.5">وضعیت فروش</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {eventsData.events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="p-3.5 font-semibold text-slate-900 dark:text-white">{ev.title}</td>
                        <td className="p-3.5 text-slate-500">{ev.category_name} · {ev.city}</td>
                        <td className="p-3.5 tabular-nums">{formatToman(ev.base_price_toman)}</td>
                        <td className="p-3.5 tabular-nums">{formatNumberFa(ev.session_count)} سانس · {formatNumberFa(ev.sold_total)} بلیت</td>
                        <td className="p-3.5">
                          <select
                            value={ev.sale_status}
                            onChange={async (e) => {
                              await apiRequest(`/api/admin/events/${ev.id}/status`, {
                                method: 'PUT',
                                body: JSON.stringify({ sale_status: e.target.value }),
                              });
                              loadEvents();
                              onCatalogChanged();
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs"
                          >
                            <option value="on_sale">در حال فروش</option>
                            <option value="paused">توقف فروش</option>
                            <option value="sold_out">تکمیل ظرفیت</option>
                            <option value="draft">پیش‌نویس</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
                <form onSubmit={handleCreateEvent} className="lg:col-span-8 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">ایجاد رویداد جدید</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input required placeholder="عنوان رویداد" value={evForm.title} onChange={(e) => setEvForm({ ...evForm, title: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <select value={evForm.category_id} onChange={(e) => setEvForm({ ...evForm, category_id: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                      {eventsData.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input required placeholder="برگزارکننده" value={evForm.organizer} onChange={(e) => setEvForm({ ...evForm, organizer: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <input required placeholder="نام سالن / محل برگزاری" value={evForm.venue_name} onChange={(e) => setEvForm({ ...evForm, venue_name: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <input required placeholder="شهر" value={evForm.city} onChange={(e) => setEvForm({ ...evForm, city: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <input placeholder="تاریخ شمسی نمایشی" value={evForm.jalali_date_label} onChange={(e) => setEvForm({ ...evForm, jalali_date_label: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <input type="number" placeholder="قیمت پایه (تومان)" value={evForm.base_price_toman} onChange={(e) => setEvForm({ ...evForm, base_price_toman: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
                    <select value={evForm.cover_image} onChange={(e) => setEvForm({ ...evForm, cover_image: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                      <option value="/src/assets/images/hero_concert_stage_1796331385306.jpg">تصویر کنسرت ارکسترال</option>
                      <option value="/src/assets/images/event_theater_stage_1796331389055.jpg">تصویر صحنه تئاتر</option>
                      <option value="/src/assets/images/event_music_festival_1796331387736.jpg">تصویر رسیتال موسیقی</option>
                      <option value="/src/assets/images/event_art_exhibition_1796331389056.jpg">تصویر نمایشگاه هنر دیجیتال</option>
                      <option value="/src/assets/images/event_cinema_premiere_1796331387288.jpg">تصویر جشنواره سینما</option>
                      <option value="/src/assets/images/event_workshop_summit_1796331390681.jpg">تصویر همایش و کارگاه</option>
                    </select>
                  </div>
                  <textarea rows={2} placeholder="توضیحات کوتاه و معرفی رویداد" value={evForm.summary} onChange={(e) => setEvForm({ ...evForm, summary: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={evForm.has_seat_map} onChange={(e) => setEvForm({ ...evForm, has_seat_map: e.target.checked })} />
                      <span>دارای نقشه تعاملی صندلی (در غیر این صورت ظرفیت‌محور)</span>
                    </label>
                    <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-5 py-2.5 rounded-xl text-white font-semibold cursor-pointer">انتشار رویداد</button>
                  </div>
                </form>

                <form onSubmit={handleCreateSession} className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">افزودن سانس جدید</h3>
                  <select value={sessEventId} onChange={(e) => setSessEventId(Number(e.target.value))} className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                    {eventsData.events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
                  </select>
                  <input required placeholder="عنوان سانس (مثلاً سانس ویژه شب)" value={sessTitle} onChange={(e) => setSessTitle(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                  <div className="grid grid-cols-2 gap-2">
                    <input placeholder="تاریخ شمسی" value={sessJalali} onChange={(e) => setSessJalali(e.target.value)} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                    <input placeholder="ساعت" value={sessTime} onChange={(e) => setSessTime(e.target.value)} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                  </div>
                  <input type="number" placeholder="قیمت سانس (تومان)" value={sessPrice} onChange={(e) => setSessPrice(Number(e.target.value))} className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white/10 text-white font-semibold cursor-pointer">ثبت سانس</button>
                </form>
              </div>
            </div>
          )}

          {/* 3. ORDERS & REFUNDS */}
          {section === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <input
                  placeholder="جست‌وجو شماره سفارش، نام یا موبایل..."
                  value={orderFilter.search}
                  onChange={(e) => setOrderFilter({ ...orderFilter, search: e.target.value })}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 min-w-[220px]"
                />
                <select value={orderFilter.status} onChange={(e) => setOrderFilter({ ...orderFilter, status: e.target.value })} className="px-3 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
                  <option value="all">همه وضعیت‌ها</option>
                  <option value="paid">پرداخت‌شده</option>
                  <option value="pending_payment">در انتظار پرداخت</option>
                  <option value="failed">ناموفق</option>
                  <option value="refunded">مستردشده</option>
                  <option value="cancelled">لغوشده</option>
                </select>
                <select value={orderFilter.channel} onChange={(e) => setOrderFilter({ ...orderFilter, channel: e.target.value })} className="px-3 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
                  <option value="all">همه کانال‌ها</option>
                  <option value="online">آنلاین</option>
                  <option value="representative">نماینده فروش</option>
                  <option value="box_office">گیشه حضوری</option>
                </select>
                <button onClick={loadOrders} className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer" style={{ backgroundColor: 'var(--tikama-primary)' }}>
                  اعمال فیلتر
                </button>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr>
                      <th className="p-3.5">سفارش</th>
                      <th className="p-3.5">رویداد</th>
                      <th className="p-3.5">خریدار</th>
                      <th className="p-3.5">کانال / پرداخت</th>
                      <th className="p-3.5">مبلغ نهایی</th>
                      <th className="p-3.5">وضعیت</th>
                      <th className="p-3.5">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td className="p-3.5 font-data">{o.order_number}</td>
                        <td className="p-3.5 font-medium text-slate-900 dark:text-white">{o.event_title}</td>
                        <td className="p-3.5">
                          <div>{o.buyer_name}</div>
                          <div className="font-data text-[11px] text-slate-400">{o.buyer_mobile}</div>
                        </td>
                        <td className="p-3.5 text-slate-500">{statusLabelFa(o.channel)} · {statusLabelFa(o.payment_method)}</td>
                        <td className="p-3.5 tabular-nums font-semibold">{formatToman(o.total_toman)}</td>
                        <td className="p-3.5">{statusLabelFa(o.status)}</td>
                        <td className="p-3.5">
                          {o.status === 'paid' && (
                            <button onClick={() => handleRefundOrder(o.id, 'refund')} className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-medium cursor-pointer">
                              استرداد وجه
                            </button>
                          )}
                          {o.status === 'pending_payment' && (
                            <button onClick={() => handleRefundOrder(o.id, 'cancel')} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 cursor-pointer">
                              لغو و آزادسازی
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {orders.length === 0 && (
                      <tr><td colSpan={7} className="p-8 text-center text-slate-500">سفارشی مطابق فیلتر یافت نشد.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. REPRESENTATIVES & RBAC */}
          {section === 'reps' && <AdminRepresentatives events={eventsData.events} />}

          {/* 5. DISCOUNTS */}
          {section === 'discounts' && (
            <div className="space-y-5 text-xs">
              <form onSubmit={handleCreateDiscount} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-5 gap-3">
                <input required dir="ltr" placeholder="کد تخفیف (مثلاً YALDA20)" value={discForm.code} onChange={(e) => setDiscForm({ ...discForm, code: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data uppercase" />
                <select value={discForm.type} onChange={(e) => setDiscForm({ ...discForm, type: e.target.value })} className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                  <option value="percent">درصدی (%)</option>
                  <option value="fixed">مبلغ ثابت (تومان)</option>
                </select>
                <input type="number" required value={discForm.value} onChange={(e) => setDiscForm({ ...discForm, value: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
                <input type="number" placeholder="سقف استفاده" value={discForm.max_uses} onChange={(e) => setDiscForm({ ...discForm, max_uses: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
                <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="py-2.5 rounded-xl text-white font-semibold cursor-pointer">ایجاد کد تخفیف</button>
              </form>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr><th className="p-3.5">کد</th><th className="p-3.5">مقدار</th><th className="p-3.5">استفاده‌شده / سقف</th><th className="p-3.5">وضعیت</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {discounts.map((d) => (
                      <tr key={d.id}>
                        <td className="p-3.5 font-data font-bold text-[var(--tikama-primary)]">{d.code}</td>
                        <td className="p-3.5 tabular-nums">{d.type === 'percent' ? `${formatNumberFa(d.value)}٪` : formatToman(d.value)}</td>
                        <td className="p-3.5 tabular-nums">{formatNumberFa(d.used_count)} / {formatNumberFa(d.max_uses)}</td>
                        <td className="p-3.5">{d.is_active ? 'فعال' : 'غیرفعال'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. BRAND IDENTITY */}
          {section === 'brand' && <AdminBrandManager brand={brand} onBrandUpdated={onBrandUpdated} />}

          {/* 7. INTEGRATIONS CENTER */}
          {section === 'integrations' && <AdminIntegrationsCenter />}

          {/* 8. CMS, HOMEPAGE SECTIONS & USERS */}
          {section === 'cms_users' && (
            <div className="space-y-6 text-xs">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">کنترل بخش‌های صفحه اصلی</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cmsData.sections.map((sec) => (
                    <div key={sec.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{sec.title}</div>
                        <div className="text-[11px] text-slate-400 font-data">{sec.section_key}</div>
                      </div>
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/admin/homepage-sections/${sec.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ ...sec, is_active: sec.is_active ? 0 : 1 }),
                          });
                          loadCmsAndUsers();
                          onCatalogChanged();
                        }}
                        className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                          sec.is_active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                        }`}
                      >
                        {sec.is_active ? 'فعال' : 'غیرفعال'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">مدیریت کاربران ثبت‌نام‌شده ({formatNumberFa(users.length)})</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-right">
                    <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                      <tr><th className="p-2.5">نام</th><th className="p-2.5">موبایل</th><th className="p-2.5">نقش</th><th className="p-2.5">سفارش‌ها</th><th className="p-2.5">وضعیت</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td className="p-2.5 font-medium text-slate-900 dark:text-white">{u.full_name}</td>
                          <td className="p-2.5 font-data">{u.mobile}</td>
                          <td className="p-2.5 font-data">{u.role}</td>
                          <td className="p-2.5 tabular-nums">{formatNumberFa(u.order_count)}</td>
                          <td className="p-2.5">
                            <button
                              onClick={async () => {
                                await apiRequest(`/api/admin/users/${u.id}/toggle`, { method: 'PUT' });
                                loadCmsAndUsers();
                              }}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 cursor-pointer"
                            >
                              {u.is_active ? 'فعال (تغییر)' : 'غیرفعال (تغییر)'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 9. REPORTS & SECURITY AUDIT LOG */}
          {section === 'reports' && (
            <div className="space-y-6 text-xs">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">گزارش فروش و ظرفیت باقی‌مانده رویدادها</h3>
                  <button
                    onClick={() => handleDownloadFile('/api/admin/reports/export.csv', 'tikama-events-report.csv')}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white/10 text-white cursor-pointer"
                  >
                    دانلود CSV / Excel
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right">
                    <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                      <tr><th className="p-2.5">رویداد</th><th className="p-2.5">شهر</th><th className="p-2.5">بلیت فروخته‌شده</th><th className="p-2.5">ظرفیت آزاد</th><th className="p-2.5">فروش کل</th><th className="p-2.5">استرداد</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {reports.byEvent.map((r) => (
                        <tr key={r.id}>
                          <td className="p-2.5 font-semibold text-slate-900 dark:text-white">{r.title}</td>
                          <td className="p-2.5">{r.city}</td>
                          <td className="p-2.5 tabular-nums">{formatNumberFa(r.tickets_sold)}</td>
                          <td className="p-2.5 tabular-nums">{formatNumberFa(r.remaining_capacity)}</td>
                          <td className="p-2.5 tabular-nums font-bold">{formatToman(r.revenue_toman)}</td>
                          <td className="p-2.5 tabular-nums text-rose-500">{formatToman(r.refunded_toman)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>گزارش امنیتی و تغییرات مالی (Audit Log)</span>
                </div>
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-right">
                    <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                      <tr><th className="p-2">زمان (شمسی)</th><th className="p-2">کاربر</th><th className="p-2">عملیات</th><th className="p-2">موجودیت</th><th className="p-2">جزئیات</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {reports.auditLogs.map((a) => (
                        <tr key={a.id}>
                          <td className="p-2 tabular-nums text-slate-400">{formatJalaliFromIso(a.created_at)}</td>
                          <td className="p-2 font-medium">{a.actor_name}</td>
                          <td className="p-2 font-data text-[var(--tikama-primary)]">{a.action}</td>
                          <td className="p-2 font-data">{a.entity_type} #{a.entity_id}</td>
                          <td className="p-2 font-data text-[11px] text-slate-400 max-w-xs truncate">{a.details_json}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 10. VERSIONING, BACKUPS & CPANEL RELEASE ZIP */}
          {section === 'release' && releaseInfo && (
            <div className="space-y-6 text-xs">
              <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">بسته نصب cPanel و مدیریت نسخه‌ها</h3>
                    <p className="text-slate-500 mt-1 font-data">
                      App Version: v{releaseInfo.version} · Schema Migration: {releaseInfo.schemaVersion}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={async () => {
                        await apiRequest('/api/admin/system/backup', { method: 'POST', body: JSON.stringify({ note: 'پشتیبان‌گیری از پنل مدیر اصلی' }) });
                        setFeedback('نسخه پشتیبان دیتابیس با موفقیت ایجاد شد.');
                        loadRelease();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-semibold cursor-pointer"
                    >
                      <Database className="w-4 h-4" /> پشتیبان‌گیری آنی دیتابیس
                    </button>
                    <button
                      onClick={async () => {
                        await apiRequest('/api/admin/system/build-cpanel-zip', { method: 'POST' });
                        setFeedback('بسته release/TIKAMA-INSTALLER.zip با آخرین تنظیمات بازسازی شد.');
                        loadRelease();
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-semibold cursor-pointer"
                    >
                      بازسازی فایل ZIP
                    </button>
                    <button
                      onClick={() => handleDownloadFile('/api/admin/system/download-cpanel-zip', 'TIKAMA-INSTALLER.zip')}
                      style={{ backgroundColor: 'var(--tikama-button)' }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-semibold cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> دانلود TIKAMA-INSTALLER.zip
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-1.5 text-slate-600 dark:text-slate-300">
                  <div className="font-bold text-slate-900 dark:text-white">محتویات آماده نصب در release/TIKAMA-INSTALLER.zip:</div>
                  <div>• ویزارد نصب ۶ مرحله‌ای PHP 8.2+ با قفل خودکار پس از نصب (<code className="font-data">install/index.php</code>)</div>
                  <div>• اسکریپت کامل Migration جداول MySQL / MariaDB InnoDB (<code className="font-data">database/migrations/001_tikama_schema.sql</code>)</div>
                  <div>• افزونه پل ایزوله وردپرس (<code className="font-data">wordpress-bridge/tikama-bridge.php</code>)</div>
                  <div>• پیکربندی Apache cPanel (<code className="font-data">.htaccess</code>)، کرون‌جاب آزادسازی صندلی و مستندات کامل فارسی</div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">سوابق پشتیبان‌گیری دیتابیس (آماده Rollback)</h3>
                {releaseInfo.backups.length === 0 ? (
                  <p className="text-slate-500">هنوز نسخه‌ای ذخیره نشده است.</p>
                ) : (
                  <div className="space-y-2">
                    {releaseInfo.backups.map((b: any) => (
                      <div key={b.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                        <div>
                          <div className="font-data font-semibold text-slate-900 dark:text-white">{b.filename}</div>
                          <div className="text-[11px] text-slate-400">{b.note} · {formatJalaliFromIso(b.created_at)}</div>
                        </div>
                        <div className="font-data text-slate-500">{Math.round(b.size_bytes / 1024)} KB</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
