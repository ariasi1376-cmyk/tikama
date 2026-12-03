import {
  Activity,
  BarChart3,
  CalendarClock,
  CalendarPlus,
  CreditCard,
  Database,
  Download,
  FileText,
  Grid,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  Lock,
  MessageSquare,
  MessageSquareText,
  Palette,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Tag,
  Ticket,
  UserCheck,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, getAuthToken, statusLabelFa } from '../../lib/api';
import type { BrandSettings, Category, EventItem } from '../../types/tikama';
import { AdminBrandManager } from './AdminBrandManager';
import { AdminEventWizard } from './AdminEventWizard';
import { AdminHallMapEditor } from './AdminHallMapEditor';
import { AdminIntegrationsCenter } from './AdminIntegrationsCenter';
import {
  AdminMediaLibrary,
  AdminPermissionsManager,
  AdminReviewsModerator,
  AdminSeatLocksManager,
  AdminSessionsManager,
  AdminSiteSettings,
  AdminTicketsManager,
} from './AdminOperationsPanels';
import { AdminRepresentatives } from './AdminRepresentatives';

interface SuperAdminPanelProps {
  brand: BrandSettings;
  onBrandUpdated: (b: BrandSettings) => void;
  onCatalogChanged: () => void;
  onPublicSettingsChanged?: () => void;
}

type AdminSection =
  | 'dashboard'
  | 'events'
  | 'hall_maps'
  | 'sessions'
  | 'orders'
  | 'tickets'
  | 'seat_locks'
  | 'reps'
  | 'users'
  | 'reviews'
  | 'reports'
  | 'discounts'
  | 'payment_gateways'
  | 'sms_gateways'
  | 'cms'
  | 'media'
  | 'brand'
  | 'settings'
  | 'permissions'
  | 'audit'
  | 'release';

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({
  brand,
  onBrandUpdated,
  onCatalogChanged,
  onPublicSettingsChanged,
}) => {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [chartPeriod, setChartPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [dashV2, setDashV2] = useState<any>(null);
  const [eventsData, setEventsData] = useState<{ events: EventItem[]; categories: Category[] }>({ events: [], categories: [] });
  const [eventSubTab, setEventSubTab] = useState<'all' | 'on_sale' | 'draft' | 'paused' | 'categories' | 'wizard'>('all');
  const [newCatName, setNewCatName] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState({ status: 'all', channel: 'all', search: '' });
  const [discounts, setDiscounts] = useState<any[]>([]);
  const [discForm, setDiscForm] = useState({ code: '', type: 'percent', value: 10, max_uses: 100 });
  const [cmsData, setCmsData] = useState<{ pages: any[]; menus: any[]; sections: any[] }>({ pages: [], menus: [], sections: [] });
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [reports, setReports] = useState<{ byEvent: any[]; auditLogs: any[] }>({ byEvent: [], auditLogs: [] });
  const [releaseInfo, setReleaseInfo] = useState<any>(null);
  const [feedback, setFeedback] = useState('');

  async function loadDashboardV2(period = chartPeriod) {
    const res = await apiRequest(`/api/admin/dashboard-v2?period=${period}`);
    setDashV2(res);
  }
  async function loadEvents() {
    const res = await apiRequest<{ events: EventItem[]; categories: Category[] }>('/api/admin/events');
    setEventsData(res);
  }
  async function loadOrders(f = orderFilter) {
    const q = new URLSearchParams(f).toString();
    const res = await apiRequest<{ orders: any[] }>(`/api/admin/orders?${q}`);
    setOrders(res.orders || []);
  }
  async function loadDiscounts() {
    const res = await apiRequest<{ discounts: any[] }>('/api/admin/discounts');
    setDiscounts(res.discounts || []);
  }
  async function loadCms() {
    const cms = await apiRequest<any>('/api/admin/cms');
    setCmsData(cms);
  }
  async function loadUsers() {
    const usr = await apiRequest<any>('/api/admin/users');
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
    if (section === 'dashboard') loadDashboardV2(chartPeriod);
    if (section === 'events' || section === 'reps') loadEvents();
    if (section === 'orders') loadOrders();
    if (section === 'discounts') loadDiscounts();
    if (section === 'cms') loadCms();
    if (section === 'users') loadUsers();
    if (section === 'reports' || section === 'audit') loadReports();
    if (section === 'release') loadRelease();
  }, [section]);

  useEffect(() => {
    if (section === 'dashboard') loadDashboardV2(chartPeriod);
  }, [chartPeriod]);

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

  const filteredEvents = useMemo(() => {
    if (eventSubTab === 'all') return eventsData.events;
    if (eventSubTab === 'on_sale') return eventsData.events.filter((e) => e.sale_status === 'on_sale');
    if (eventSubTab === 'draft') return eventsData.events.filter((e) => e.sale_status === 'draft');
    if (eventSubTab === 'paused') return eventsData.events.filter((e) => e.sale_status === 'paused' || e.sale_status === 'ended');
    return eventsData.events;
  }, [eventsData.events, eventSubTab]);

  const filteredUsers = useMemo(() => {
    if (!userSearch.trim()) return users;
    const q = userSearch.trim().toLowerCase();
    return users.filter(
      (u) =>
        String(u.full_name || '').toLowerCase().includes(q) ||
        String(u.mobile || '').includes(q) ||
        String(u.role || '').toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const navGroups: { title: string; items: { id: AdminSection; label: string; icon: React.ElementType }[] }[] = [
    {
      title: 'مرکز فرماندهی',
      items: [
        { id: 'dashboard', label: '۱. داشبورد مدیریتی', icon: LayoutDashboard },
        { id: 'events', label: '۲. مدیریت رویدادها', icon: CalendarPlus },
        { id: 'hall_maps', label: '۳. نقشه سالن‌ها', icon: Grid },
        { id: 'sessions', label: '۴. مدیریت سانس‌ها', icon: CalendarClock },
      ],
    },
    {
      title: 'فروش و عملیات',
      items: [
        { id: 'orders', label: '۵. مدیریت سفارش‌ها', icon: Receipt },
        { id: 'tickets', label: '۶. مدیریت بلیت‌ها', icon: Ticket },
        { id: 'seat_locks', label: 'قفل صندلی‌ها', icon: Lock },
        { id: 'reps', label: '۷. مدیریت نمایندگان', icon: UserCheck },
        { id: 'users', label: '۸. مدیریت کاربران', icon: Users },
        { id: 'reviews', label: '۹. نظرات و دیدگاه‌ها', icon: MessageSquare },
      ],
    },
    {
      title: 'مالی و ارتباطات',
      items: [
        { id: 'reports', label: '۱۰. گزارش‌ها و مالی', icon: BarChart3 },
        { id: 'discounts', label: '۱۱. مدیریت تخفیف‌ها', icon: Tag },
        { id: 'payment_gateways', label: '۱۲. درگاه پرداخت', icon: CreditCard },
        { id: 'sms_gateways', label: '۱۳. مدیریت پیامک', icon: MessageSquareText },
      ],
    },
    {
      title: 'محتوا، برند و سیستم',
      items: [
        { id: 'cms', label: '۱۴. صفحات و محتوا', icon: FileText },
        { id: 'media', label: '۱۵. رسانه و تصاویر', icon: ImageIcon },
        { id: 'brand', label: '۱۶. هویت بصری', icon: Palette },
        { id: 'settings', label: '۱۷. تنظیمات سایت', icon: Settings },
        { id: 'permissions', label: '۱۸. مدیریت دسترسی‌ها', icon: KeyRound },
        { id: 'audit', label: '۱۹. گزارش فعالیت', icon: Activity },
        { id: 'release', label: 'نسخه و بسته cPanel', icon: HardDrive },
      ],
    },
  ];

  return (
    <div className="mx-auto max-w-[1480px] px-4 sm:px-6 lg:px-8 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Structured 19-Module Categorized Sidebar */}
        <aside className="lg:col-span-3 xl:col-span-2 p-3 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 lg:sticky lg:top-20 space-y-3 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-white/10">
            <div className="text-xs font-black text-slate-900 dark:text-white">پنل جامع Super Admin</div>
            <div className="text-[11px] text-slate-500">مرکز کنترل تیکاما</div>
          </div>

          <div className="flex lg:flex-col gap-3 overflow-x-auto lg:overflow-visible pb-1">
            {navGroups.map((group) => (
              <div key={group.title} className="flex lg:flex-col gap-1 shrink-0">
                <div className="hidden lg:block px-3 pt-1 text-[10px] font-bold text-slate-400 tracking-wide">
                  {group.title}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setSection(item.id)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer text-right ${
                        active
                          ? 'text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                      }`}
                      style={active ? { backgroundColor: 'var(--tikama-primary)' } : undefined}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="lg:col-span-9 xl:col-span-10 space-y-6 min-w-0">
          {feedback && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              {feedback}
            </div>
          )}

          {/* 1. EXECUTIVE DASHBOARD (ALL 15 REAL DB KPIs + 4 TIMEFRAMES) */}
          {section === 'dashboard' && dashV2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-black text-slate-900 dark:text-white">داشبورد جامع مدیریتی و مالی تیکاما</h1>
                  <p className="text-xs text-slate-500 mt-0.5">تمامی ۱۵ شاخص و نمودارها به‌صورت مستقیم و لحظه‌ای از دیتابیس واقعی استخراج می‌شوند.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSection('events');
                      setEventSubTab('wizard');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--tikama-primary)' }}
                  >
                    <Plus className="w-4 h-4" /> ایجاد رویداد جدید
                  </button>
                  <button
                    onClick={() => handleDownloadFile('/api/admin/reports/export.csv', 'tikama-financial-report.csv')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> خروجی CSV
                  </button>
                </div>
              </div>

              {/* 15 Real DB KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {[
                  { label: 'مجموع فروش بلیت', val: formatToman(dashV2.kpis.total_sales) },
                  { label: 'فروش امروز', val: formatToman(dashV2.kpis.today_sales) },
                  { label: 'فروش ماه جاری', val: formatToman(dashV2.kpis.month_sales) },
                  { label: 'مجموع درآمد ناخالص', val: formatToman(dashV2.kpis.gross_revenue) },
                  { label: 'مجموع کارمزد سایت', val: formatToman(dashV2.kpis.total_site_fee) },
                  { label: 'تعداد کل سفارش‌ها', val: formatNumberFa(dashV2.kpis.total_orders) },
                  { label: 'بلیت‌های فروخته‌شده', val: formatNumberFa(dashV2.kpis.tickets_sold) },
                  { label: 'بلیت‌های مهمان', val: formatNumberFa(dashV2.kpis.guest_tickets) },
                  { label: 'رویدادهای فعال', val: formatNumberFa(dashV2.kpis.active_events) },
                  { label: 'سانس‌های فعال', val: formatNumberFa(dashV2.kpis.active_sessions) },
                  { label: 'تعداد کاربران', val: formatNumberFa(dashV2.kpis.users) },
                  { label: 'تعداد نمایندگان فعال', val: formatNumberFa(dashV2.kpis.reps) },
                  { label: 'سفارش در انتظار پرداخت', val: formatNumberFa(dashV2.kpis.pending_orders) },
                  { label: 'سفارش‌های لغو / مسترد', val: formatNumberFa(dashV2.kpis.cancelled_orders) },
                  { label: 'ظرفیت باقی‌مانده کل', val: `${formatNumberFa(dashV2.kpis.remaining_capacity)} صندلی` },
                ].map((k) => (
                  <div key={k.label} className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{k.label}</div>
                    <div className="text-sm font-black text-slate-900 dark:text-white font-data">{k.val}</div>
                  </div>
                ))}
              </div>

              {/* Daily / Weekly / Monthly / Yearly Sales Chart + Channels */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">نمودار فروش واقعی (تومان)</h3>
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-white/5 p-1 rounded-xl text-[11px] font-bold">
                      {[
                        { id: 'daily' as const, label: 'روزانه' },
                        { id: 'weekly' as const, label: 'هفتگی' },
                        { id: 'monthly' as const, label: 'ماهانه' },
                        { id: 'yearly' as const, label: 'سالانه' },
                      ].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setChartPeriod(p.id)}
                          className={`px-3 py-1.5 rounded-lg transition ${
                            chartPeriod === p.id ? 'bg-[var(--tikama-primary)] text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="h-64 w-full">
                    {dashV2.chart?.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dashV2.chart}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                          <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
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
                        هنوز سفارش پرداخت‌شده‌ای در این بازه ثبت نشده است؛ پس از ثبت فروش واقعی نمودار نمایش داده می‌شود.
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">تفکیک فروش بر اساس کانال</h3>
                  <div className="space-y-3 text-xs">
                    {!dashV2.salesByChannel?.length ? (
                      <p className="text-slate-500 py-8 text-center">هنوز فروشی ثبت نشده است.</p>
                    ) : (
                      dashV2.salesByChannel.map((c: any) => (
                        <div key={c.channel} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{statusLabelFa(c.channel)}</div>
                            <div className="text-[11px] text-slate-500 font-data">{formatNumberFa(c.order_count)} سفارش</div>
                          </div>
                          <div className="font-bold font-data">{formatToman(c.revenue)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. EVENTS MANAGEMENT + 4-STEP WIZARD + CATEGORIES */}
          {section === 'events' && (
            <div className="space-y-5">
              {eventSubTab === 'wizard' ? (
                <AdminEventWizard
                  categories={eventsData.categories}
                  onDone={() => {
                    setEventSubTab('all');
                    setFeedback('رویداد جدید از طریق ویزارد ۴ مرحله‌ای با موفقیت در دیتابیس ثبت شد.');
                    loadEvents();
                    onCatalogChanged();
                  }}
                  onCancel={() => setEventSubTab('all')}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {[
                        { id: 'all' as const, label: `تمام رویدادها (${formatNumberFa(eventsData.events.length)})` },
                        { id: 'on_sale' as const, label: 'منتشرشده' },
                        { id: 'draft' as const, label: 'پیش‌نویس‌ها' },
                        { id: 'paused' as const, label: 'متوقف‌شده' },
                        { id: 'categories' as const, label: 'مدیریت دسته‌بندی‌ها' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setEventSubTab(t.id)}
                          className={`px-3.5 py-2 rounded-xl font-bold ${
                            eventSubTab === t.id
                              ? 'bg-[var(--tikama-primary)] text-white'
                              : 'bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEventSubTab('wizard')}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
                    >
                      <Plus className="w-4 h-4" />
                      ایجاد رویداد جدید (ویزارد ۴ مرحله‌ای)
                    </button>
                  </div>

                  {eventSubTab === 'categories' ? (
                    <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524] space-y-4 text-xs">
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!newCatName.trim()) return;
                          await apiRequest('/api/admin/categories', { method: 'POST', body: JSON.stringify({ name: newCatName.trim() }) });
                          setNewCatName('');
                          setFeedback('دسته‌بندی جدید اضافه شد.');
                          loadEvents();
                          onCatalogChanged();
                        }}
                        className="flex gap-2"
                      >
                        <input
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                          placeholder="نام دسته‌بندی جدید (مثلاً استندآپ کمدی)..."
                          className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                        />
                        <button type="submit" className="px-5 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white font-bold">
                          افزودن دسته‌بندی
                        </button>
                      </form>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {eventsData.categories.map((c) => (
                          <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-between">
                            <span className="font-bold">{c.name}</span>
                            <span className="font-data text-[10px] text-slate-400">{c.slug}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                      <table className="w-full text-right text-xs">
                        <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                          <tr>
                            <th className="p-3.5">عنوان رویداد</th>
                            <th className="p-3.5">دسته / شهر</th>
                            <th className="p-3.5">قیمت پایه</th>
                            <th className="p-3.5">سانس‌ها / فروش</th>
                            <th className="p-3.5">وضعیت انتشار</th>
                            <th className="p-3.5">حضور در ۱۰ پرفروش</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                          {filteredEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td className="p-3.5 font-bold text-slate-900 dark:text-white">{ev.title}</td>
                              <td className="p-3.5 text-slate-500">{ev.category_name} · {ev.city}</td>
                              <td className="p-3.5 font-data">{formatToman(ev.base_price_toman)}</td>
                              <td className="p-3.5 font-data">{formatNumberFa(ev.session_count)} سانس · {formatNumberFa(ev.sold_total)} بلیت</td>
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
                                  <option value="on_sale">منتشرشده (در حال فروش)</option>
                                  <option value="paused">توقف فروش</option>
                                  <option value="sold_out">ظرفیت تکمیل</option>
                                  <option value="draft">پیش‌نویس</option>
                                </select>
                              </td>
                              <td className="p-3.5">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={!ev.exclude_from_bestsellers}
                                    onChange={async (e) => {
                                      await apiRequest(`/api/admin/events/${ev.id}/bestseller-flag`, {
                                        method: 'PUT',
                                        body: JSON.stringify({ exclude_from_bestsellers: !e.target.checked }),
                                      });
                                      loadEvents();
                                      onCatalogChanged();
                                    }}
                                  />
                                  <span>{ev.exclude_from_bestsellers ? 'حذف‌شده' : 'مجاز'}</span>
                                </label>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 3. HALL MAPS */}
          {section === 'hall_maps' && <AdminHallMapEditor />}

          {/* 4. SESSIONS */}
          {section === 'sessions' && <AdminSessionsManager onChanged={onCatalogChanged} />}

          {/* 5. ORDERS */}
          {section === 'orders' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'همه سفارش‌ها', channel: 'all', status: 'all' },
                  { label: 'سفارش‌های آنلاین', channel: 'online', status: 'all' },
                  { label: 'سفارش‌های حضوری', channel: 'box_office', status: 'all' },
                  { label: 'سفارش‌های نمایندگان', channel: 'representative', status: 'all' },
                  { label: 'لغوشده‌ها', channel: 'all', status: 'cancelled' },
                  { label: 'استردادها', channel: 'all', status: 'refunded' },
                ].map((preset) => {
                  const active = orderFilter.channel === preset.channel && orderFilter.status === preset.status;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const next = { ...orderFilter, channel: preset.channel, status: preset.status };
                        setOrderFilter(next);
                        loadOrders(next);
                      }}
                      className={`px-3.5 py-2 rounded-xl font-bold ${
                        active ? 'bg-[var(--tikama-primary)] text-white' : 'bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  placeholder="جست‌وجو شماره سفارش، نام یا موبایل..."
                  value={orderFilter.search}
                  onChange={(e) => setOrderFilter({ ...orderFilter, search: e.target.value })}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 min-w-[240px]"
                />
                <button onClick={() => loadOrders()} className="px-4 py-2 rounded-xl text-white font-bold cursor-pointer" style={{ backgroundColor: 'var(--tikama-primary)' }}>
                  جست‌وجو
                </button>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr>
                      <th className="p-3.5">سفارش</th>
                      <th className="p-3.5">رویداد</th>
                      <th className="p-3.5">خریدار</th>
                      <th className="p-3.5">کانال / پرداخت</th>
                      <th className="p-3.5">مبلغ نهایی</th>
                      <th className="p-3.5">کارمزد سایت</th>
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
                        <td className="p-3.5 font-data font-bold">{formatToman(o.total_toman)}</td>
                        <td className="p-3.5 font-data text-slate-500">{formatToman(o.site_fee_toman || 0)}</td>
                        <td className="p-3.5 font-bold">{statusLabelFa(o.status)}</td>
                        <td className="p-3.5">
                          {o.status === 'paid' && (
                            <button onClick={() => handleRefundOrder(o.id, 'refund')} className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 font-bold cursor-pointer">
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
                      <tr><td colSpan={8} className="p-8 text-center text-slate-500">سفارشی مطابق فیلتر یافت نشد.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. TICKETS */}
          {section === 'tickets' && <AdminTicketsManager />}

          {/* SEAT LOCKS */}
          {section === 'seat_locks' && <AdminSeatLocksManager />}

          {/* 7. REPRESENTATIVES */}
          {section === 'reps' && <AdminRepresentatives events={eventsData.events} />}

          {/* 8. USERS */}
          {section === 'users' && (
            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-slate-900 dark:text-white">مدیریت کاربران ثبت‌نام‌شده ({formatNumberFa(users.length)})</h2>
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="جست‌وجو نام، موبایل یا نقش..."
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] min-w-[220px]"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr><th className="p-2.5">نام</th><th className="p-2.5">موبایل</th><th className="p-2.5">نقش</th><th className="p-2.5">سفارش‌ها</th><th className="p-2.5">وضعیت</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="p-2.5 font-bold text-slate-900 dark:text-white">{u.full_name}</td>
                        <td className="p-2.5 font-data">{u.mobile}</td>
                        <td className="p-2.5 font-data">{u.role}</td>
                        <td className="p-2.5 font-data">{formatNumberFa(u.order_count)}</td>
                        <td className="p-2.5">
                          <button
                            onClick={async () => {
                              await apiRequest(`/api/admin/users/${u.id}/toggle`, { method: 'PUT' });
                              loadUsers();
                            }}
                            className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                              u.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-500'
                            }`}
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
          )}

          {/* 9. REVIEWS MODERATION */}
          {section === 'reviews' && <AdminReviewsModerator />}

          {/* 10. FINANCIAL REPORTS */}
          {section === 'reports' && (
            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs">
              <div className="flex justify-between items-center">
                <h2 className="text-base font-black text-slate-900 dark:text-white">گزارش مالی، فروش و ظرفیت باقی‌مانده رویدادها</h2>
                <button
                  onClick={() => handleDownloadFile('/api/admin/reports/export.csv', 'tikama-events-report.csv')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> خروجی Excel / CSV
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
                        <td className="p-2.5 font-bold text-slate-900 dark:text-white">{r.title}</td>
                        <td className="p-2.5">{r.city}</td>
                        <td className="p-2.5 font-data">{formatNumberFa(r.tickets_sold)}</td>
                        <td className="p-2.5 font-data">{formatNumberFa(r.remaining_capacity)}</td>
                        <td className="p-2.5 font-data font-bold">{formatToman(r.revenue_toman)}</td>
                        <td className="p-2.5 font-data text-rose-500">{formatToman(r.refunded_toman)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 11. DISCOUNTS */}
          {section === 'discounts' && (
            <div className="space-y-5 text-xs">
              <form onSubmit={handleCreateDiscount} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-5 gap-3">
                <input required dir="ltr" placeholder="کد تخفیف (مثلاً YALDA20)" value={discForm.code} onChange={(e) => setDiscForm({ ...discForm, code: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data uppercase" />
                <select value={discForm.type} onChange={(e) => setDiscForm({ ...discForm, type: e.target.value })} className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                  <option value="percent">درصدی (%)</option>
                  <option value="fixed">مبلغ ثابت (تومان)</option>
                </select>
                <input type="number" required value={discForm.value} onChange={(e) => setDiscForm({ ...discForm, value: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
                <input type="number" placeholder="سقف استفاده" value={discForm.max_uses} onChange={(e) => setDiscForm({ ...discForm, max_uses: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
                <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="py-2.5 rounded-xl text-white font-bold cursor-pointer">ایجاد کد تخفیف</button>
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
                        <td className="p-3.5 font-data">{d.type === 'percent' ? `${formatNumberFa(d.value)}٪` : formatToman(d.value)}</td>
                        <td className="p-3.5 font-data">{formatNumberFa(d.used_count)} / {formatNumberFa(d.max_uses)}</td>
                        <td className="p-3.5">{d.is_active ? 'فعال' : 'غیرفعال'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 12 & 13. PAYMENT & SMS GATEWAYS */}
          {(section === 'payment_gateways' || section === 'sms_gateways') && <AdminIntegrationsCenter />}

          {/* 14. CMS & HOMEPAGE SECTIONS */}
          {section === 'cms' && (
            <div className="space-y-5 text-xs">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <h2 className="text-base font-black text-slate-900 dark:text-white">کنترل بخش‌های صفحه اصلی</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cmsData.sections.map((sec) => (
                    <div key={sec.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">{sec.title}</div>
                        <div className="text-[11px] text-slate-400 font-data">{sec.section_key}</div>
                      </div>
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/admin/homepage-sections/${sec.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ ...sec, is_active: sec.is_active ? 0 : 1 }),
                          });
                          loadCms();
                          onCatalogChanged();
                        }}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                          sec.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                        }`}
                      >
                        {sec.is_active ? 'فعال' : 'غیرفعال'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">صفحات محتوایی CMS ({formatNumberFa(cmsData.pages.length)})</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cmsData.pages.map((p) => (
                    <div key={p.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                      <div className="font-bold text-slate-900 dark:text-white">{p.title}</div>
                      <div className="font-data text-[11px] text-slate-400 mt-0.5">/{p.slug} · {p.page_type}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 15. MEDIA LIBRARY */}
          {section === 'media' && <AdminMediaLibrary />}

          {/* 16. BRAND IDENTITY */}
          {section === 'brand' && <AdminBrandManager brand={brand} onBrandUpdated={onBrandUpdated} />}

          {/* 17. SITE SETTINGS */}
          {section === 'settings' && <AdminSiteSettings onSettingsSaved={onPublicSettingsChanged} />}

          {/* 18. PERMISSIONS RBAC */}
          {section === 'permissions' && <AdminPermissionsManager />}

          {/* 19. AUDIT LOGS */}
          {section === 'audit' && (
            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-white">
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                <span>گزارش فعالیت‌ها، قفل‌ها، بلیت‌های مهمان و رویدادهای امنیتی (Audit Log)</span>
              </div>
              <div className="overflow-x-auto max-h-[600px]">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr><th className="p-2.5">زمان (شمسی)</th><th className="p-2.5">کاربر</th><th className="p-2.5">عملیات</th><th className="p-2.5">موجودیت</th><th className="p-2.5">جزئیات</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {reports.auditLogs.map((a) => (
                      <tr key={a.id}>
                        <td className="p-2.5 font-data text-slate-400">{formatJalaliFromIso(a.created_at)}</td>
                        <td className="p-2.5 font-bold">{a.actor_name}</td>
                        <td className="p-2.5 font-data text-[var(--tikama-primary)]">{a.action}</td>
                        <td className="p-2.5 font-data">{a.entity_type} #{a.entity_id}</td>
                        <td className="p-2.5 font-data text-[11px] text-slate-400 max-w-sm truncate">{a.details_json}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CPANEL RELEASE & BACKUPS */}
          {section === 'release' && releaseInfo && (
            <div className="space-y-6 text-xs">
              <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">بسته نصب cPanel و مدیریت نسخه‌ها</h3>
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
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-bold cursor-pointer"
                    >
                      <Database className="w-4 h-4" /> پشتیبان‌گیری آنی
                    </button>
                    <button
                      onClick={async () => {
                        await apiRequest('/api/admin/system/build-cpanel-zip', { method: 'POST' });
                        setFeedback('بسته release/TIKAMA-INSTALLER.zip بازسازی شد.');
                        loadRelease();
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-bold cursor-pointer"
                    >
                      بازسازی فایل ZIP
                    </button>
                    <button
                      onClick={() => handleDownloadFile('/api/admin/system/download-cpanel-zip', 'TIKAMA-INSTALLER.zip')}
                      style={{ backgroundColor: 'var(--tikama-button)' }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-bold cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> دانلود TIKAMA-INSTALLER.zip
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
