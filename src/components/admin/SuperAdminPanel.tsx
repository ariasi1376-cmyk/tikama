import {
  Activity,
  Award,
  BarChart3,
  Bell,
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
  LifeBuoy,
  MessageSquare,
  MessageSquareText,
  Palette,
  Pencil,
  Plus,
  Receipt,
  Send,
  Settings,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, getAuthToken, statusLabelFa } from '../../lib/api';
import type { BrandSettings, Category, EventItem } from '../../types/tikama';
import { AdminBannersManager } from './AdminBannersManager';
import { AdminBrandManager } from './AdminBrandManager';
import { AdminCmsPagesManager } from './AdminCmsPagesManager';
import { AdminEventContentEditor } from './AdminEventContentEditor';
import { AdminEventEditModal } from './AdminEventEditModal';
import { AdminEventPricingEditor } from './AdminEventPricingEditor';
import { AdminEventWizard } from './AdminEventWizard';
import { AdminHallMapEditor } from './AdminHallMapEditor';
import { AdminHomepageIntroManager } from './AdminHomepageIntroManager';
import { AdminPaymentGatewaysPanel } from './AdminPaymentGatewaysPanel';
import { AdminContactsBank } from './AdminContactsBank';
import { AdminSmsCampaigns } from './AdminSmsCampaigns';
import { AdminSmsPanelsManager } from './AdminSmsPanelsManager';
import {
  AdminMediaLibrary,
  AdminPermissionsManager,
  AdminSessionsManager,
  AdminSiteSettings,
  AdminTicketsManager,
} from './AdminOperationsPanels';
import { AdminReviewsManager } from './AdminReviewsManager';
import {
  AdminEventGalleryManager,
  AdminLoyaltyManager,
  AdminPushNotificationsPanel,
  AdminRecommendationsPanel,
} from './AdminEngagementPanels';
import { AdminRepresentatives } from './AdminRepresentatives';
import { AdminTicketTemplateEditor } from './AdminTicketTemplateEditor';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';
import { SupportTicketsPanel } from '../SupportTicketsPanel';
import { utcIsoToTehranParts } from '../../lib/jalali';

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
  | 'reps'
  | 'users'
  | 'support'
  | 'reviews'
  | 'loyalty'
  | 'recommendations'
  | 'push_notifications'
  | 'event_gallery'
  | 'reports'
  | 'discounts'
  | 'payment_gateways'
  | 'sms_gateways'
  | 'sms_campaigns'
  | 'contacts'
  | 'banners'
  | 'homepage_intro'
  | 'ticket_templates'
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
  const [eventSubTab, setEventSubTab] = useState<'all' | 'on_sale' | 'draft' | 'paused' | 'archived' | 'categories' | 'wizard'>('all');
  const [newCatName, setNewCatName] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [orderFilter, setOrderFilter] = useState({ status: 'all', channel: 'all', search: '' });
  const [discounts, setDiscounts] = useState<any[]>([]);
  const [discForm, setDiscForm] = useState<{
    id: number | null;
    code: string;
    type: 'percent' | 'fixed';
    value: number;
    max_uses: number;
    per_customer_limit: number;
    applies_to_all_events: boolean;
    event_ids: number[];
    starts_at: string;
    ends_at: string;
    is_active: boolean;
  }>({
    id: null,
    code: '',
    type: 'percent',
    value: 10,
    max_uses: 0,
    per_customer_limit: 0,
    applies_to_all_events: true,
    event_ids: [],
    starts_at: '',
    ends_at: '',
    is_active: true,
  });
  const [generatingCode, setGeneratingCode] = useState(false);
  const [unreadSupport, setUnreadSupport] = useState(0);
  const [cmsData, setCmsData] = useState<{ pages: any[]; menus: any[]; sections: any[] }>({ pages: [], menus: [], sections: [] });
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [reports, setReports] = useState<{ byEvent: any[]; auditLogs: any[] }>({ byEvent: [], auditLogs: [] });
  const [releaseInfo, setReleaseInfo] = useState<any>(null);
  const [feedback, setFeedback] = useState('');
  const [errorFeedback, setErrorFeedback] = useState('');
  const [editEventId, setEditEventId] = useState<number | null>(null);
  const [deleteEventTarget, setDeleteEventTarget] = useState<EventItem | null>(null);
  const [pricingModalEventId, setPricingModalEventId] = useState<number | null>(null);
  const [contentModalEvent, setContentModalEvent] = useState<{ id: number; title: string } | null>(null);
  const [ticketTemplateEventId, setTicketTemplateEventId] = useState<number | null>(null);
  const [sessionsEventFilterId, setSessionsEventFilterId] = useState<number | null>(null);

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
    apiRequest<{ unreadCount: number }>('/api/support/unread-count')
      .then((res) => setUnreadSupport(Number(res.unreadCount || 0)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setFeedback('');
    setErrorFeedback('');
    if (section === 'dashboard') loadDashboardV2(chartPeriod);
    if (
      section === 'events' ||
      section === 'reps' ||
      section === 'banners' ||
      section === 'ticket_templates' ||
      section === 'discounts' ||
      section === 'contacts' ||
      section === 'sms_campaigns' ||
      section === 'push_notifications' ||
      section === 'event_gallery'
    ) {
      loadEvents();
    }
    if (section === 'orders') loadOrders();
    if (section === 'discounts') loadDiscounts();
    if (section === 'cms') loadCms();
    if (section === 'users') loadUsers();
    if (section === 'reports' || section === 'audit') loadReports();
    if (section === 'release') loadRelease();
  }, [section]);

  async function handleArchiveOverrideChange(ev: EventItem, mode: 'auto' | 'archived' | 'active') {
    setErrorFeedback('');
    setFeedback('');
    const res = await apiRequest<{ event: { is_archived: number; archive_override: string } }>(
      `/api/admin/events/${ev.id}/archive-override`,
      {
        method: 'PUT',
        body: JSON.stringify({ archive_override: mode }),
      }
    );
    const label =
      mode === 'auto'
        ? 'خودکار (بر اساس پایان تمام سانس‌ها)'
        : mode === 'archived'
          ? 'آرشیو دستی'
          : 'فعال دستی (خارج از آرشیو)';
    setFeedback(`حالت آرشیو رویداد «${ev.title}» روی «${label}» تنظیم شد.`);
    loadEvents();
    onCatalogChanged();
  }

  async function handleDeleteEvent(ev: EventItem) {
    setErrorFeedback('');
    setFeedback('');
    const token = getAuthToken();
    const res = await fetch(`/api/admin/events/${ev.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    const data = await res.json();
    if (!res.ok) {
      setDeleteEventTarget(null);
      setErrorFeedback(data.error || 'حذف این رویداد مجاز نیست.');
      return;
    }
    setDeleteEventTarget(null);
    setFeedback(`رویداد «${ev.title}» با موفقیت از دیتابیس حذف شد.`);
    loadEvents();
    onCatalogChanged();
  }

  useEffect(() => {
    if (section === 'dashboard') loadDashboardV2(chartPeriod);
  }, [chartPeriod]);

  async function handleRefundOrder(orderId: number, action: 'refund' | 'cancel') {
    await apiRequest(`/api/admin/orders/${orderId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setFeedback(action === 'refund' ? 'سفارش مسترد و صندلی‌ها آزاد شدند.' : 'سفارش لغو و صندلی‌ها آزاد شدند.');
    loadOrders();
  }

  function resetDiscountForm() {
    setDiscForm({
      id: null,
      code: '',
      type: 'percent',
      value: 10,
      max_uses: 0,
      per_customer_limit: 0,
      applies_to_all_events: true,
      event_ids: [],
      starts_at: '',
      ends_at: '',
      is_active: true,
    });
  }

  async function handleGenerateRandomDiscountCode() {
    setGeneratingCode(true);
    setErrorFeedback('');
    try {
      const res = await apiRequest<{ code: string }>('/api/admin/discounts/generate-code');
      setDiscForm((prev) => ({ ...prev, code: res.code }));
    } catch (err: any) {
      setErrorFeedback(err.message || 'خطا در تولید کد تصادفی');
    } finally {
      setGeneratingCode(false);
    }
  }

  async function handleSaveDiscount(e: React.FormEvent) {
    e.preventDefault();
    setErrorFeedback('');
    setFeedback('');
    if (!discForm.applies_to_all_events && discForm.event_ids.length === 0) {
      setErrorFeedback('حداقل یک رویداد انتخاب کنید یا گزینه «اعمال روی همه رویدادها» را فعال نمایید.');
      return;
    }
    try {
      const payload = {
        code: discForm.code.trim(),
        type: discForm.type,
        value: Number(discForm.value),
        max_uses: Math.max(0, Number(discForm.max_uses || 0)),
        per_customer_limit: Math.max(0, Number(discForm.per_customer_limit || 0)),
        applies_to_all_events: discForm.applies_to_all_events,
        event_ids: discForm.applies_to_all_events ? [] : discForm.event_ids,
        starts_at: discForm.starts_at || null,
        ends_at: discForm.ends_at || null,
        is_active: discForm.is_active,
      };
      if (discForm.id) {
        await apiRequest(`/api/admin/discounts/${discForm.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        setFeedback('کد تخفیف با موفقیت ویرایش و ذخیره شد.');
      } else {
        await apiRequest('/api/admin/discounts', { method: 'POST', body: JSON.stringify(payload) });
        setFeedback('کد تخفیف جدید با موفقیت ایجاد و فعال شد.');
      }
      resetDiscountForm();
      loadDiscounts();
    } catch (err: any) {
      setErrorFeedback(err.message || 'خطا در ذخیره کد تخفیف');
    }
  }

  function startEditDiscount(d: any) {
    setErrorFeedback('');
    setFeedback('');
    setDiscForm({
      id: d.id,
      code: d.code || '',
      type: d.type === 'fixed' ? 'fixed' : 'percent',
      value: Number(d.value || 0),
      max_uses: Number(d.max_uses || 0),
      per_customer_limit: Number(d.per_customer_limit || 0),
      applies_to_all_events: Boolean(d.applies_to_all_events) || !Array.isArray(d.event_ids) || d.event_ids.length === 0,
      event_ids: Array.isArray(d.event_ids) ? d.event_ids.map(Number) : [],
      starts_at: d.starts_at || '',
      ends_at: d.ends_at || '',
      is_active: Boolean(d.is_active),
    });
  }

  async function handleToggleDiscountActive(d: any) {
    setErrorFeedback('');
    try {
      await apiRequest(`/api/admin/discounts/${d.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !d.is_active }),
      });
      setFeedback(`وضعیت کد تخفیف ${d.code} تغییر کرد.`);
      loadDiscounts();
    } catch (err: any) {
      setErrorFeedback(err.message || 'خطا در تغییر وضعیت کد تخفیف');
    }
  }

  async function handleDeleteDiscount(d: any) {
    setErrorFeedback('');
    try {
      await apiRequest(`/api/admin/discounts/${d.id}`, { method: 'DELETE' });
      setFeedback(`کد تخفیف ${d.code} حذف شد.`);
      if (discForm.id === d.id) resetDiscountForm();
      loadDiscounts();
    } catch (err: any) {
      setErrorFeedback(err.message || 'خطا در حذف کد تخفیف');
    }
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
    if (eventSubTab === 'on_sale') return eventsData.events.filter((e) => e.sale_status === 'on_sale' && !e.is_archived);
    if (eventSubTab === 'draft') return eventsData.events.filter((e) => e.sale_status === 'draft');
    if (eventSubTab === 'paused') return eventsData.events.filter((e) => e.sale_status === 'paused' || e.sale_status === 'ended');
    if (eventSubTab === 'archived') return eventsData.events.filter((e) => Boolean(e.is_archived));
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
        { id: 'reps', label: '۷. مدیریت نمایندگان', icon: UserCheck },
        { id: 'users', label: '۸. مدیریت کاربران', icon: Users },
        { id: 'contacts', label: 'بانک مخاطبان', icon: Users },
        { id: 'support', label: '۹. پشتیبانی و تیکت‌ها', icon: LifeBuoy },
        { id: 'reviews', label: '۱۰. نظرات و دیدگاه‌ها', icon: MessageSquare },
        { id: 'loyalty', label: 'باشگاه مشتریان', icon: Award },
        { id: 'recommendations', label: 'پیشنهاد هوشمند رویدادها', icon: Sparkles },
      ],
    },
    {
      title: 'مالی و ارتباطات',
      items: [
        { id: 'reports', label: '۱۰. گزارش‌ها و مالی', icon: BarChart3 },
        { id: 'discounts', label: '۱۱. مدیریت تخفیف‌ها', icon: Tag },
        { id: 'payment_gateways', label: '۱۲. درگاه پرداخت', icon: CreditCard },
        { id: 'sms_gateways', label: '۱۳. تنظیمات پنل پیامک', icon: MessageSquareText },
        { id: 'sms_campaigns', label: 'ارسال پیامک', icon: Send },
        { id: 'push_notifications', label: 'اعلان‌ها و Push', icon: Bell },
      ],
    },
    {
      title: 'محتوا، برند و سیستم',
      items: [
        { id: 'homepage_intro', label: 'معرفی صفحه اصلی و جست‌وجو', icon: LayoutDashboard },
        { id: 'banners', label: 'بنرهای صفحه اصلی', icon: ImageIcon },
        { id: 'ticket_templates', label: 'طراحی بلیت اختصاصی', icon: Ticket },
        { id: 'cms', label: '۱۴. مدیریت صفحات سایت', icon: FileText },
        { id: 'event_gallery', label: 'گالری اختصاصی رویدادها', icon: ImageIcon },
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
                      <span className="flex-1">{item.label}</span>
                      {item.id === 'support' && unreadSupport > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                          {formatNumberFa(unreadSupport)}
                        </span>
                      )}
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
          {errorFeedback && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {errorFeedback}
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
                  onCategoryCreated={(cat) => {
                    setEventsData((prev) => ({
                      ...prev,
                      categories: prev.categories.some((c) => c.id === cat.id) ? prev.categories : [...prev.categories, cat],
                    }));
                    onCatalogChanged();
                  }}
                  onDone={() => {
                    setEventSubTab('all');
                    setFeedback('رویداد جدید از طریق ویزارد ۶ مرحله‌ای با موفقیت در دیتابیس ثبت شد.');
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
                        { id: 'archived' as const, label: `آرشیوشده (${formatNumberFa(eventsData.events.filter((e) => Boolean(e.is_archived)).length)})` },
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
                              : 'bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10'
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
                      ایجاد رویداد جدید (ویزارد ۶ مرحله‌ای)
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
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {eventsData.categories.map((c) => (
                          <div
                            key={c.id}
                            className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 transition ${
                              c.is_active
                                ? 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10'
                                : 'bg-slate-100/80 dark:bg-white/[0.02] border-dashed border-slate-300 dark:border-white/10 opacity-70'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white truncate">{c.name}</div>
                              <div className="font-data text-[10px] text-slate-400" dir="ltr">{c.slug}</div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/admin/categories/${c.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ is_active: !c.is_active }),
                                });
                                setFeedback(
                                  c.is_active
                                    ? `دسته‌بندی «${c.name}» غیرفعال شد (اطلاعات و رویدادها حفظ شدند).`
                                    : `دسته‌بندی «${c.name}» مجدداً فعال شد.`
                                );
                                loadEvents();
                                onCatalogChanged();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition ${
                                c.is_active
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                                  : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-white/20'
                              }`}
                            >
                              {c.is_active ? 'فعال' : 'غیرفعال'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {deleteEventTarget && (
                        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border-2 border-rose-500/40 space-y-2.5 text-xs">
                          <div className="font-extrabold text-rose-700 dark:text-rose-300">
                            تایید حذف رویداد «{deleteEventTarget.title}»
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            این رویداد هیچ بلیت فروخته‌شده یا مهمانی ندارد و حذف آن بلامانع است. آیا از حذف دائمی آن اطمینان دارید؟
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(deleteEventTarget)}
                              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                            >
                              تایید و حذف دائمی رویداد
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteEventTarget(null)}
                              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 font-bold cursor-pointer"
                            >
                              انصراف
                            </button>
                          </div>
                        </div>
                      )}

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
                              <th className="p-3.5">مدیریت اختصاصی رویداد</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                            {filteredEvents.map((ev) => {
                              const hasIssued = Number(ev.issued_tickets_count || 0) > 0;
                              return (
                                <tr key={ev.id} className={ev.is_archived ? 'opacity-65 bg-slate-50/70 dark:bg-white/[0.02]' : ''}>
                                  <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                                    <div>{ev.title}</div>
                                    {Boolean(ev.is_archived) && (
                                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]">
                                        {ev.archive_override === 'archived' ? 'آرشیو دستی (منتقل‌شده به آرشیو)' : 'آرشیو خودکار (پایان سانس‌ها)'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3.5 text-slate-500">{ev.category_name} · {ev.city}</td>
                                  <td className="p-3.5 font-data">{formatToman(ev.base_price_toman)}</td>
                                  <td className="p-3.5 font-data">
                                    {formatNumberFa(ev.session_count)} سانس · {formatNumberFa(ev.sold_total)} بلیت
                                    {hasIssued && (
                                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                        {formatNumberFa(Number(ev.issued_tickets_count))} بلیت صادرشده
                                      </div>
                                    )}
                                  </td>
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
                                      className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs"
                                    >
                                      <option value="on_sale">منتشرشده (در حال فروش)</option>
                                      <option value="paused">توقف فروش</option>
                                      <option value="sold_out">ظرفیت تکمیل</option>
                                      <option value="ended">پایان‌یافته</option>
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
                                  <td className="p-3.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditEventId(ev.id)}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold hover:bg-emerald-500/25 cursor-pointer"
                                      >
                                        ویرایش رویداد
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSessionsEventFilterId(ev.id);
                                          setSection('sessions');
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-[#3B6BFF]/15 text-[#3B6BFF] font-bold hover:bg-[#3B6BFF]/25 cursor-pointer"
                                      >
                                        سانس‌ها
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPricingModalEventId(ev.id)}
                                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold hover:bg-amber-500/25 cursor-pointer"
                                      >
                                        قیمت‌گذاری
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setContentModalEvent({ id: ev.id, title: ev.title })}
                                        className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold hover:bg-sky-500/25 cursor-pointer"
                                      >
                                        اطلاعیه‌ها
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTicketTemplateEventId(ev.id);
                                          setSection('ticket_templates');
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300 font-bold hover:bg-violet-500/25 cursor-pointer"
                                      >
                                        قالب بلیت
                                      </button>
                                      <select
                                        aria-label="مدیریت آرشیو رویداد"
                                        value={ev.archive_override || 'auto'}
                                        onChange={(e) => handleArchiveOverrideChange(ev, e.target.value as 'auto' | 'archived' | 'active')}
                                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                                      >
                                        <option value="auto">آرشیو: خودکار (پس از سانس‌ها)</option>
                                        <option value="archived">آرشیو: دستی (ارسال به آرشیو)</option>
                                        <option value="active">آرشیو: فعال دستی (نگه داشتن در سایت)</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (hasIssued) {
                                            setErrorFeedback(
                                              `رویداد «${ev.title}» دارای ${formatNumberFa(Number(ev.issued_tickets_count))} بلیت صادرشده (فروخته‌شده یا مهمان) است و حذف مستقیم آن مجاز نیست. از گزینه‌های «توقف فروش» یا «آرشیو» استفاده کنید.`
                                            );
                                            return;
                                          }
                                          setDeleteEventTarget(ev);
                                        }}
                                        className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                                          hasIssued
                                            ? 'bg-slate-100 dark:bg-white/5 text-slate-400 cursor-not-allowed'
                                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'
                                        }`}
                                        title={hasIssued ? 'غیرقابل حذف (دارای بلیت صادرشده)' : 'حذف رویداد'}
                                      >
                                        حذف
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
                  )}
                </>
              )}
            </div>
          )}

          {/* 3. HALL MAPS */}
          {section === 'hall_maps' && <AdminHallMapEditor />}

          {/* 4. SESSIONS */}
          {section === 'sessions' && (
            <AdminSessionsManager initialEventId={sessionsEventFilterId} onChanged={onCatalogChanged} />
          )}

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

          {/* 9. SUPPORT TICKETS */}
          {section === 'support' && (
            <SupportTicketsPanel mode="admin" onUnreadChanged={(c) => setUnreadSupport(c)} />
          )}

          {/* 10. REVIEWS MODERATION */}
          {section === 'reviews' && <AdminReviewsManager events={eventsData.events} />}
          {section === 'loyalty' && <AdminLoyaltyManager />}
          {section === 'recommendations' && <AdminRecommendationsPanel />}
          {section === 'push_notifications' && <AdminPushNotificationsPanel events={eventsData.events} />}
          {section === 'event_gallery' && <AdminEventGalleryManager events={eventsData.events} />}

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
              <form
                onSubmit={handleSaveDiscount}
                className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                    <Tag className="w-4 h-4 text-[var(--tikama-primary)]" />
                    <span>{discForm.id ? `ویرایش کد تخفیف (${discForm.code})` : 'ایجاد کد تخفیف جدید'}</span>
                  </div>
                  {discForm.id && (
                    <button
                      type="button"
                      onClick={resetDiscountForm}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 font-bold cursor-pointer"
                    >
                      انصراف و ایجاد کد جدید
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">کد تخفیف (دستی یا تصادفی)</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        required
                        dir="ltr"
                        placeholder="مثلاً A7K2P9"
                        value={discForm.code}
                        onChange={(e) => setDiscForm({ ...discForm, code: e.target.value.toUpperCase() })}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data uppercase font-bold"
                      />
                      <button
                        type="button"
                        disabled={generatingCode}
                        onClick={handleGenerateRandomDiscountCode}
                        title="تولید خودکار کد تخفیف یکتا"
                        className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 font-bold cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        <span>{generatingCode ? '...' : 'تصادفی'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">نوع تخفیف</label>
                    <select
                      value={discForm.type}
                      onChange={(e) => setDiscForm({ ...discForm, type: e.target.value === 'fixed' ? 'fixed' : 'percent' })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                    >
                      <option value="percent">درصدی (%)</option>
                      <option value="fixed">مبلغ ثابت (تومان)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">
                      {discForm.type === 'percent' ? 'مقدار درصد (۱ تا ۱۰۰)' : 'مبلغ تخفیف (تومان)'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={discForm.type === 'percent' ? 100 : undefined}
                      required
                      dir="ltr"
                      value={discForm.value}
                      onChange={(e) => setDiscForm({ ...discForm, value: Number(e.target.value) })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">سقف کل استفاده (۰ = نامحدود)</label>
                    <input
                      type="number"
                      min={0}
                      dir="ltr"
                      placeholder="0 = نامحدود"
                      value={discForm.max_uses}
                      onChange={(e) => setDiscForm({ ...discForm, max_uses: Math.max(0, Number(e.target.value)) })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                    />
                    <div className="text-[11px] text-slate-500">
                      {discForm.max_uses === 0 ? 'محدودیت تعداد: نامحدود' : `حداکثر ${formatNumberFa(discForm.max_uses)} بار استفاده`}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-start">
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">سقف برای هر خریدار (۰ = نامحدود)</label>
                    <input
                      type="number"
                      min={0}
                      dir="ltr"
                      value={discForm.per_customer_limit}
                      onChange={(e) => setDiscForm({ ...discForm, per_customer_limit: Math.max(0, Number(e.target.value)) })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                    />
                  </div>

                  <div>
                    <JalaliDateTimePicker
                      label="زمان شروع اعتبار (اختیاری - شمسی)"
                      clearable
                      placeholder="بدون محدودیت شروع"
                      gregorianDate={utcIsoToTehranParts(discForm.starts_at).gregorianDate}
                      jalaliDate={utcIsoToTehranParts(discForm.starts_at).jalaliDate}
                      time={utcIsoToTehranParts(discForm.starts_at).time}
                      onChange={(val) => setDiscForm({ ...discForm, starts_at: val.utcIso })}
                      onClear={() => setDiscForm({ ...discForm, starts_at: '' })}
                    />
                  </div>

                  <div>
                    <JalaliDateTimePicker
                      label="زمان پایان اعتبار (اختیاری - شمسی)"
                      clearable
                      placeholder="اعتبار نامحدود"
                      gregorianDate={utcIsoToTehranParts(discForm.ends_at).gregorianDate}
                      jalaliDate={utcIsoToTehranParts(discForm.ends_at).jalaliDate}
                      time={utcIsoToTehranParts(discForm.ends_at).time}
                      onChange={(val) => setDiscForm({ ...discForm, ends_at: val.utcIso })}
                      onClear={() => setDiscForm({ ...discForm, ends_at: '' })}
                    />
                  </div>
                </div>

                {/* Target Scope: All Events or Specific Events */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-900 dark:text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discForm.applies_to_all_events}
                        onChange={(e) =>
                          setDiscForm({
                            ...discForm,
                            applies_to_all_events: e.target.checked,
                            event_ids: e.target.checked ? [] : discForm.event_ids,
                          })
                        }
                      />
                      <span>اعمال روی همه رویدادهای سایت</span>
                    </label>
                    <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discForm.is_active}
                        onChange={(e) => setDiscForm({ ...discForm, is_active: e.target.checked })}
                      />
                      <span>کد تخفیف فعال باشد</span>
                    </label>
                  </div>

                  {!discForm.applies_to_all_events && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                      <div className="text-[11px] font-bold text-slate-500">
                        رویدادهای مجاز برای این کد تخفیف را انتخاب کنید (تک‌رویداد یا چندرویداد):
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {eventsData.events.map((ev) => {
                          const checked = discForm.event_ids.includes(ev.id);
                          return (
                            <label
                              key={ev.id}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border cursor-pointer transition ${
                                checked
                                  ? 'bg-[var(--tikama-primary)]/10 border-[var(--tikama-primary)] text-slate-900 dark:text-white font-bold'
                                  : 'bg-white dark:bg-[#121524] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setDiscForm({
                                    ...discForm,
                                    event_ids: checked
                                      ? discForm.event_ids.filter((eid) => eid !== ev.id)
                                      : [...discForm.event_ids, ev.id],
                                  })
                                }
                              />
                              <span>{ev.title}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-white font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{discForm.id ? 'ذخیره تغییرات کد تخفیف' : 'ثبت و فعال‌سازی کد تخفیف'}</span>
                </button>
              </form>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
                <table className="w-full text-right">
                  <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                    <tr>
                      <th className="p-3.5">کد</th>
                      <th className="p-3.5">مقدار</th>
                      <th className="p-3.5">محدوده رویداد</th>
                      <th className="p-3.5">مصرف / سقف</th>
                      <th className="p-3.5">بازه اعتبار (شمسی)</th>
                      <th className="p-3.5">وضعیت</th>
                      <th className="p-3.5">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {discounts.map((d) => {
                      const isAll = Boolean(d.applies_to_all_events) || !Array.isArray(d.event_ids) || d.event_ids.length === 0;
                      return (
                        <tr key={d.id}>
                          <td className="p-3.5 font-data font-bold text-[var(--tikama-primary)]" dir="ltr">
                            {d.code}
                          </td>
                          <td className="p-3.5 font-data font-bold">
                            {d.type === 'percent' ? `${formatNumberFa(d.value)}٪` : formatToman(d.value)}
                          </td>
                          <td className="p-3.5">
                            {isAll ? (
                              <span className="px-2 py-1 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">
                                همه رویدادها
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1 max-w-xs">
                                {(d.event_titles || []).map((title: string, idx: number) => (
                                  <span
                                    key={idx}
                                    className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[11px]"
                                  >
                                    {title}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 font-data">
                            {formatNumberFa(d.used_count || 0)} / {Number(d.max_uses) === 0 ? 'نامحدود' : formatNumberFa(d.max_uses)}
                          </td>
                          <td className="p-3.5 font-data text-[11px] text-slate-500 dark:text-slate-400">
                            <div>{d.starts_at ? `از: ${formatJalaliFromIso(d.starts_at)}` : 'شروع: فوری'}</div>
                            <div>{d.ends_at ? `تا: ${formatJalaliFromIso(d.ends_at)}` : 'پایان: نامحدود'}</div>
                          </td>
                          <td className="p-3.5">
                            <button
                              type="button"
                              onClick={() => handleToggleDiscountActive(d)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                d.is_active
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                              }`}
                            >
                              {d.is_active ? 'فعال' : 'غیرفعال'}
                            </button>
                          </td>
                          <td className="p-3.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEditDiscount(d)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] hover:bg-[#3B6BFF]/20 font-bold cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>ویرایش</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDiscount(d)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-bold cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>حذف</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {discounts.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-500">
                          هنوز کد تخفیفی ثبت نشده است.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 12 & 13. PAYMENT, SMS GATEWAYS, BULK CAMPAIGNS & CONTACTS BANK */}
          {section === 'payment_gateways' && <AdminPaymentGatewaysPanel />}
          {section === 'sms_gateways' && <AdminSmsPanelsManager />}
          {section === 'sms_campaigns' && <AdminSmsCampaigns events={eventsData.events} />}
          {section === 'contacts' && <AdminContactsBank events={eventsData.events} />}

          {/* HOMEPAGE INTRO & SEARCH BAR MANAGER */}
          {section === 'homepage_intro' && (
            <AdminHomepageIntroManager onChanged={onPublicSettingsChanged} />
          )}

          {/* 14. STATIC PAGES CMS, FAQ MANAGER & VERSIONING */}
          {section === 'cms' && (
            <AdminCmsPagesManager onChanged={onCatalogChanged} />
          )}

          {/* HERO BANNERS MANAGER */}
          {section === 'banners' && (
            <AdminBannersManager events={eventsData.events} onChanged={onPublicSettingsChanged} />
          )}

          {/* CUSTOM TICKET TEMPLATES */}
          {section === 'ticket_templates' && (
            <AdminTicketTemplateEditor
              brand={brand}
              events={eventsData.events}
              initialEventId={ticketTemplateEventId}
            />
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
                      onClick={async () => {
                        const res = await apiRequest<{ removed: { events: number; hallMaps: number; discounts: number; media: number } }>(
                          '/api/admin/system/purge-demo-data',
                          { method: 'POST' }
                        );
                        setFeedback(
                          `پاک‌سازی امن داده‌های آزمایشی انجام شد (${formatNumberFa(res.removed.events)} رویداد، ${formatNumberFa(res.removed.hallMaps)} نقشه، ${formatNumberFa(res.removed.discounts)} تخفیف؛ داده‌های واقعی کاملاً حفظ شدند).`
                        );
                        onCatalogChanged();
                      }}
                      className="px-4 py-2.5 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 font-bold cursor-pointer"
                    >
                      پاک‌سازی داده‌های نمایشی قدیمی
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

      {/* Full Published Event Editor Modal */}
      {editEventId !== null && (
        <AdminEventEditModal
          eventId={editEventId}
          categories={eventsData.categories}
          onCategoryCreated={(cat) => {
            setEventsData((prev) => ({
              ...prev,
              categories: prev.categories.some((c) => c.id === cat.id) ? prev.categories : [...prev.categories, cat],
            }));
            onCatalogChanged();
          }}
          onClose={() => setEditEventId(null)}
          onSaved={() => {
            loadEvents();
            onCatalogChanged();
          }}
        />
      )}

      {/* Event-level Pricing Modal */}
      {pricingModalEventId !== null && (
        <AdminEventPricingEditor
          eventId={pricingModalEventId}
          onClose={() => setPricingModalEventId(null)}
          onSaved={() => {
            loadEvents();
            onCatalogChanged();
          }}
        />
      )}

      {/* Event Page Announcements & Content Blocks Modal */}
      {contentModalEvent && (
        <AdminEventContentEditor
          eventId={contentModalEvent.id}
          eventTitle={contentModalEvent.title}
          onClose={() => setContentModalEvent(null)}
        />
      )}
    </div>
  );
};
