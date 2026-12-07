import {
  AlertCircle,
  CheckCircle2,
  Download,
  History,
  LifeBuoy,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, getAuthToken, statusLabelFa } from '../lib/api';
import type {
  SupportAttachmentItem,
  SupportMessageItem,
  SupportStatusHistoryItem,
  SupportTicketItem,
  SupportTicketStatus,
} from '../types/tikama';
import { JalaliDateTimePicker } from './JalaliDateTimePicker';

interface SupportTicketsPanelProps {
  mode: 'customer' | 'sales_rep' | 'admin';
  onUnreadChanged?: (count: number) => void;
}

const SUPPORT_CATEGORIES = [
  { value: 'ticket_issue', label: 'مشکل بلیت یا صدور' },
  { value: 'payment', label: 'پرداخت و تراکنش مالی' },
  { value: 'event_session', label: 'رویداد، سانس و سالن' },
  { value: 'account', label: 'حساب کاربری و ورود' },
  { value: 'rep_panel', label: 'امور نمایندگان فروش' },
  { value: 'general', label: 'سایر درخواست‌ها' },
];

const STATUS_OPTIONS: { value: SupportTicketStatus; label: string }[] = [
  { value: 'new', label: 'جدید' },
  { value: 'in_progress', label: 'در حال بررسی' },
  { value: 'waiting_user', label: 'منتظر پاسخ کاربر' },
  { value: 'answered', label: 'پاسخ داده‌شده' },
  { value: 'closed', label: 'بسته‌شده' },
];

function statusBadgeClass(status: string): string {
  if (status === 'new') return 'bg-[#3B6BFF]/15 text-[#3B6BFF] dark:text-[#93B4FF] border-[#3B6BFF]/30';
  if (status === 'in_progress') return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  if (status === 'waiting_user') return 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30';
  if (status === 'answered') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  return 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-white/15';
}

function categoryLabelFa(cat: string): string {
  return SUPPORT_CATEGORIES.find((c) => c.value === cat)?.label || cat || 'عمومی';
}

function senderRoleLabelFa(role: string): string {
  if (role === 'super_admin') return 'پشتیبانی تیکاما';
  if (role === 'sales_rep') return 'نماینده فروش';
  return 'کاربر';
}

function formatBytesFa(bytes: number): string {
  if (!bytes || bytes < 1024) return `${formatNumberFa(bytes || 0)} بایت`;
  if (bytes < 1024 * 1024) return `${formatNumberFa(Math.round(bytes / 1024))} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} مگابایت`;
}

export const SupportTicketsPanel: React.FC<SupportTicketsPanelProps> = ({ mode, onUnreadChanged }) => {
  const isAdmin = mode === 'admin';

  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0, new: 0, in_progress: 0, waiting_user: 0, answered: 0, closed: 0 });
  const [admins, setAdmins] = useState<{ id: number; full_name: string; username: string }[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<{ g: string; j: string }>({ g: '', j: '' });
  const [dateTo, setDateTo] = useState<{ g: string; j: string }>({ g: '', j: '' });

  // Selected ticket conversation detail
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{
    ticket: SupportTicketItem;
    messages: SupportMessageItem[];
    statusHistory: SupportStatusHistoryItem[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Create new ticket modal/form (Customer & Sales Rep)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState({
    subject: '',
    category: mode === 'sales_rep' ? 'rep_panel' : 'ticket_issue',
    topic: '',
    message: '',
  });
  const [createFile, setCreateFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  // Reply state
  const [replyBody, setReplyBody] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [replyStatus, setReplyStatus] = useState<SupportTicketStatus>('answered');
  const [sendingReply, setSendingReply] = useState(false);

  // Admin status/assign update
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function loadTickets(keepSelection = true) {
    setLoadingList(true);
    setError('');
    try {
      if (isAdmin) {
        const params = new URLSearchParams();
        if (statusFilter !== 'all') params.set('status', statusFilter);
        if (categoryFilter !== 'all') params.set('category', categoryFilter);
        if (roleFilter !== 'all') params.set('sender_role', roleFilter);
        if (searchQuery.trim()) params.set('search', searchQuery.trim());
        if (dateFrom.g) params.set('date_from', dateFrom.g);
        if (dateTo.g) params.set('date_to', dateTo.g);
        const res = await apiRequest<{
          tickets: SupportTicketItem[];
          counts: Record<string, number>;
          unreadCount: number;
          admins: { id: number; full_name: string; username: string }[];
        }>(`/api/admin/support/tickets?${params.toString()}`);
        setTickets(res.tickets || []);
        setCounts(res.counts || { all: 0, new: 0, in_progress: 0, waiting_user: 0, answered: 0, closed: 0 });
        setAdmins(res.admins || []);
        onUnreadChanged?.(Number(res.unreadCount || 0));
        if (!keepSelection) setSelectedId(null);
      } else {
        const params = new URLSearchParams();
        if (statusFilter !== 'all') params.set('status', statusFilter);
        const res = await apiRequest<{ tickets: SupportTicketItem[]; unreadCount: number }>(`/api/support/tickets?${params.toString()}`);
        setTickets(res.tickets || []);
        onUnreadChanged?.(Number(res.unreadCount || 0));
        if (!keepSelection) setSelectedId(null);
      }
    } catch (err: any) {
      setError(err.message || 'خطا در دریافت لیست تیکت‌های پشتیبانی.');
    } finally {
      setLoadingList(false);
    }
  }

  async function openTicket(ticketId: number) {
    setSelectedId(ticketId);
    setLoadingDetail(true);
    setError('');
    setShowHistory(false);
    try {
      const res = await apiRequest<{
        ticket: SupportTicketItem;
        messages: SupportMessageItem[];
        statusHistory: SupportStatusHistoryItem[];
      }>(`/api/support/tickets/${ticketId}`);
      setDetail(res);
      setReplyStatus(res.ticket.status === 'closed' ? 'closed' : 'answered');
      // Refresh list unread state silently
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? { ...t, unread_by_admin: isAdmin ? 0 : t.unread_by_admin, unread_by_user: isAdmin ? t.unread_by_user : 0 }
            : t
        )
      );
      apiRequest<{ unreadCount: number }>('/api/support/unread-count')
        .then((u) => onUnreadChanged?.(Number(u.unreadCount || 0)))
        .catch(() => {});
    } catch (err: any) {
      setError(err.message || 'خطا در بارگذاری جزئیات تیکت.');
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    loadTickets(true);
  }, [mode, statusFilter, categoryFilter, roleFilter, dateFrom.g, dateTo.g]);

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setCreating(true);
    try {
      const fd = new FormData();
      fd.append('subject', createForm.subject.trim());
      fd.append('category', createForm.category);
      fd.append('topic', createForm.topic.trim());
      fd.append('message', createForm.message.trim());
      if (createFile) {
        fd.append('attachment', createFile);
      }
      const res = await apiRequest<{ ok: boolean; id: number; ticket_code: string; ticket: SupportTicketItem; messages: SupportMessageItem[]; statusHistory: SupportStatusHistoryItem[] }>(
        '/api/support/tickets',
        { method: 'POST', body: fd }
      );
      setCreateForm({ subject: '', category: mode === 'sales_rep' ? 'rep_panel' : 'ticket_issue', topic: '', message: '' });
      setCreateFile(null);
      setShowCreateForm(false);
      setFeedback(`تیکت پشتیبانی با کد ${res.ticket_code} با موفقیت ثبت شد.`);
      await loadTickets(true);
      if (res.id) {
        setSelectedId(res.id);
        setDetail({ ticket: res.ticket, messages: res.messages, statusHistory: res.statusHistory });
      }
    } catch (err: any) {
      setError(err.message || 'ثبت تیکت پشتیبانی با خطا مواجه شد.');
    } finally {
      setCreating(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || (!replyBody.trim() && !replyFile)) return;
    setError('');
    setFeedback('');
    setSendingReply(true);
    try {
      const fd = new FormData();
      fd.append('body', replyBody.trim());
      if (isAdmin) {
        fd.append('status', replyStatus);
      }
      if (replyFile) {
        fd.append('attachment', replyFile);
      }
      const res = await apiRequest<{
        ok: boolean;
        ticket: SupportTicketItem;
        messages: SupportMessageItem[];
        statusHistory: SupportStatusHistoryItem[];
      }>(`/api/support/tickets/${selectedId}/messages`, {
        method: 'POST',
        body: fd,
      });
      setDetail({ ticket: res.ticket, messages: res.messages, statusHistory: res.statusHistory });
      setReplyBody('');
      setReplyFile(null);
      setFeedback('پاسخ شما با موفقیت ثبت و ذخیره شد.');
      loadTickets(true);
    } catch (err: any) {
      setError(err.message || 'ارسال پاسخ با خطا مواجه شد.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleAdminUpdateTicket(patch: { status?: SupportTicketStatus; assigned_admin_id?: number | null; note?: string }) {
    if (!selectedId) return;
    setUpdatingMeta(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        ticket: SupportTicketItem;
        messages: SupportMessageItem[];
        statusHistory: SupportStatusHistoryItem[];
      }>(`/api/admin/support/tickets/${selectedId}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setDetail({ ticket: res.ticket, messages: res.messages, statusHistory: res.statusHistory });
      setReplyStatus(res.ticket.status);
      setFeedback('وضعیت تیکت با موفقیت به‌روزرسانی شد.');
      loadTickets(true);
    } catch (err: any) {
      setError(err.message || 'به‌روزرسانی وضعیت تیکت با خطا مواجه شد.');
    } finally {
      setUpdatingMeta(false);
    }
  }

  async function handleDownloadAttachment(att: SupportAttachmentItem) {
    setError('');
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/support/attachments/${att.id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const j = await res.json();
          throw new Error(j.error || 'خطا در دانلود فایل پیوست');
        }
        throw new Error('خطا در دانلود فایل پیوست');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.original_filename || `attachment-${att.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      setError(err.message || 'خطا در دریافت فایل پیوست');
    }
  }

  const validateAndSelectFile = (file: File | null, setter: (f: File | null) => void) => {
    if (!file) {
      setter(null);
      return;
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setError('فرمت فایل پیوست باید JPG، PNG، WebP یا PDF باشد.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('حجم فایل پیوست نباید بیشتر از ۵ مگابایت باشد.');
      return;
    }
    setError('');
    setter(file);
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header Bar */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold text-[#0E1320] dark:text-[#F4F6FA] flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-[#3B6BFF]" />
            <span>
              {isAdmin
                ? 'مدیریت یکپارچه پشتیبانی و تیکت‌ها'
                : mode === 'sales_rep'
                  ? 'پشتیبانی اختصاصی نماینده فروش'
                  : 'پشتیبانی و تیکت‌های من'}
            </span>
          </h2>
          <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
            {isAdmin
              ? 'پاسخ‌گویی به درخواست‌های کاربران و نمایندگان فروش، مدیریت وضعیت، پیوست‌ها و تاریخچه کامل گفتگو.'
              : 'ثبت درخواست جدید، پیگیری وضعیت پاسخ‌گویی پشتیبانی و ارسال فایل پیوست امن.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadTickets(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA] hover:bg-slate-50 dark:hover:bg-white/5 font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>بروزرسانی</span>
          </button>

          {!isAdmin && (
            <button
              type="button"
              onClick={() => {
                setShowCreateForm((v) => !v);
                setError('');
                setFeedback('');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B6BFF] hover:bg-[#2E5CE6] text-white font-bold cursor-pointer"
            >
              {showCreateForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showCreateForm ? 'بستن فرم تیکت جدید' : 'ثبت تیکت جدید'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* New Ticket Form for Customer / Sales Rep */}
      {!isAdmin && showCreateForm && (
        <form
          onSubmit={handleCreateTicket}
          className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121620] border-2 border-[#3B6BFF]/30 space-y-4"
        >
          <div className="text-sm font-extrabold text-[#0E1320] dark:text-[#F4F6FA]">ایجاد تیکت پشتیبانی جدید</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="md:col-span-2 space-y-1">
              <label className="block font-semibold text-slate-600 dark:text-slate-300">عنوان درخواست *</label>
              <input
                required
                value={createForm.subject}
                onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })}
                placeholder="مثلاً مشکل در دانلود فایل PDF بلیت یا پیگیری تراکنش"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-semibold text-slate-600 dark:text-slate-300">دسته‌بندی *</label>
              <select
                value={createForm.category}
                onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
              >
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block font-semibold text-slate-600 dark:text-slate-300">شماره سفارش / بلیت یا موضوع مرتبط (اختیاری)</label>
            <input
              value={createForm.topic}
              onChange={(e) => setCreateForm({ ...createForm, topic: e.target.value })}
              placeholder="مثلاً کد بلیت ۸ رقمی یا نام رویداد"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
            />
          </div>

          <div className="space-y-1">
            <label className="block font-semibold text-slate-600 dark:text-slate-300">متن پیام *</label>
            <textarea
              required
              rows={4}
              value={createForm.message}
              onChange={(e) => setCreateForm({ ...createForm, message: e.target.value })}
              placeholder="توضیحات کامل درخواست یا مشکل خود را بنویسید..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#090B10] text-slate-700 dark:text-slate-200 font-semibold cursor-pointer hover:border-[#3B6BFF]">
                <Paperclip className="w-3.5 h-3.5" />
                <span>افزودن فایل پیوست (JPG / PNG / WebP / PDF، تا ۵ مگابایت)</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                  className="hidden"
                  onChange={(e) => validateAndSelectFile(e.target.files?.[0] || null, setCreateFile)}
                />
              </label>
              {createFile && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] font-medium">
                  <span className="max-w-[180px] truncate">{createFile.name}</span>
                  <button type="button" onClick={() => setCreateFile(null)} className="cursor-pointer hover:text-rose-500">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{creating ? 'در حال ثبت...' : 'ارسال تیکت پشتیبانی'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Admin Filter Bar */}
      {isAdmin && (
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-3.5">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: `همه (${formatNumberFa(counts.all || 0)})` },
              { id: 'new', label: `جدید (${formatNumberFa(counts.new || 0)})` },
              { id: 'in_progress', label: `در حال بررسی (${formatNumberFa(counts.in_progress || 0)})` },
              { id: 'waiting_user', label: `منتظر پاسخ کاربر (${formatNumberFa(counts.waiting_user || 0)})` },
              { id: 'answered', label: `پاسخ داده‌شده (${formatNumberFa(counts.answered || 0)})` },
              { id: 'closed', label: `بسته‌شده (${formatNumberFa(counts.closed || 0)})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  statusFilter === st.id
                    ? 'bg-[#3B6BFF] text-white'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500">جست‌وجو (کد، عنوان، کاربر، موبایل)</label>
              <div className="flex gap-1.5">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadTickets(true);
                  }}
                  placeholder="کد تیکت یا نام..."
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
                />
                <button
                  type="button"
                  onClick={() => loadTickets(true)}
                  className="px-3 py-2 rounded-xl bg-[#3B6BFF] text-white cursor-pointer"
                  title="جست‌وجو"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500">نقش فرستنده</label>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
              >
                <option value="all">همه نقش‌ها</option>
                <option value="customer">کاربران عادی</option>
                <option value="sales_rep">نمایندگان فروش</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-slate-500">دسته‌بندی</label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
              >
                <option value="all">همه دسته‌بندی‌ها</option>
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <JalaliDateTimePicker
                label="از تاریخ (شمسی)"
                gregorianDate={dateFrom.g}
                jalaliDate={dateFrom.j}
                showTime={false}
                clearable
                placeholder="از تاریخ..."
                onChange={(val) => setDateFrom({ g: val.gregorianDate, j: val.jalaliDate })}
                onClear={() => setDateFrom({ g: '', j: '' })}
              />
            </div>

            <div>
              <JalaliDateTimePicker
                label="تا تاریخ (شمسی)"
                gregorianDate={dateTo.g}
                jalaliDate={dateTo.j}
                showTime={false}
                clearable
                placeholder="تا تاریخ..."
                onChange={(val) => setDateTo({ g: val.gregorianDate, j: val.jalaliDate })}
                onClear={() => setDateTo({ g: '', j: '' })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Tickets List + Conversation Thread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Ticket List Column */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
            <span className="font-bold text-[#0E1320] dark:text-[#F4F6FA]">
              فهرست تیکت‌ها ({formatNumberFa(tickets.length)})
            </span>
            {!isAdmin && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[11px]"
              >
                <option value="all">همه وضعیت‌ها</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-[640px] overflow-y-auto">
            {loadingList ? (
              <div className="p-8 text-center text-slate-400">در حال بارگذاری تیکت‌ها...</div>
            ) : tickets.length === 0 ? (
              <div className="p-10 text-center space-y-2 text-slate-500">
                <MessageSquare className="w-8 h-8 mx-auto opacity-40" />
                <div>هیچ تیکتی یافت نشد.</div>
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = selectedId === t.id;
                const isUnread = isAdmin ? Boolean(t.unread_by_admin) : Boolean(t.unread_by_user);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTicket(t.id)}
                    className={`w-full p-4 text-right transition cursor-pointer block ${
                      isSelected
                        ? 'bg-[#3B6BFF]/10 border-r-4 border-[#3B6BFF]'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-[#3B6BFF] shrink-0" title="پیام خوانده‌نشده" />
                          )}
                          <span className="font-data text-[11px] font-bold text-[#3B6BFF]" dir="ltr">
                            {t.ticket_code || `#${t.id}`}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusBadgeClass(t.status)}`}>
                            {statusLabelFa(t.status)}
                          </span>
                          {isAdmin && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[10px] text-slate-600 dark:text-slate-300 font-semibold">
                              {senderRoleLabelFa(t.sender_role)}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-sm text-[#0E1320] dark:text-[#F4F6FA] mt-1.5 truncate">
                          {t.subject}
                        </div>
                        {isAdmin && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            فرستنده: {t.user_full_name || t.user_username || '—'}
                            {t.user_mobile && !String(t.user_mobile).startsWith('rep_') ? (
                              <span className="font-data mr-1" dir="ltr">({t.user_mobile})</span>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px] text-slate-400">
                      <span className="truncate">{categoryLabelFa(t.category)}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {Number(t.attachments_count || 0) > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-slate-500">
                            <Paperclip className="w-3 h-3" />
                            {formatNumberFa(t.attachments_count)}
                          </span>
                        )}
                        <span className="tabular-nums">{formatJalaliFromIso(t.last_message_at || t.created_at)}</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Conversation Thread Column */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden">
          {!selectedId ? (
            <div className="p-14 text-center space-y-2 text-slate-500">
              <LifeBuoy className="w-10 h-10 mx-auto opacity-30" />
              <div className="font-bold text-sm text-[#0E1320] dark:text-[#F4F6FA]">یک تیکت را از فهرست انتخاب کنید</div>
              <p className="text-xs">تاریخچه کامل گفتگو، وضعیت‌ها و فایل‌های پیوست در این بخش نمایش داده می‌شود.</p>
            </div>
          ) : loadingDetail || !detail ? (
            <div className="p-14 text-center text-slate-400">در حال بارگذاری گفتگو...</div>
          ) : (
            <div className="flex flex-col">
              {/* Ticket Meta Header */}
              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-white/10 space-y-3 bg-slate-50/70 dark:bg-[#0D1017]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-data text-xs font-extrabold text-[#3B6BFF]" dir="ltr">
                        {detail.ticket.ticket_code || `#${detail.ticket.id}`}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${statusBadgeClass(detail.ticket.status)}`}>
                        {statusLabelFa(detail.ticket.status)}
                      </span>
                      <span className="text-[11px] text-slate-500">{categoryLabelFa(detail.ticket.category)}</span>
                    </div>
                    <h3 className="text-base font-extrabold text-[#0E1320] dark:text-[#F4F6FA]">
                      {detail.ticket.subject}
                    </h3>
                    {detail.ticket.topic && (
                      <div className="text-[11px] text-slate-500">موضوع/کد مرتبط: {detail.ticket.topic}</div>
                    )}
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-3 pt-0.5">
                      <span>تاریخ ایجاد: {formatJalaliFromIso(detail.ticket.created_at)}</span>
                      {isAdmin && (
                        <span>
                          فرستنده: <strong className="text-[#0E1320] dark:text-white">{detail.ticket.user_full_name || detail.ticket.user_username}</strong> ({senderRoleLabelFa(detail.ticket.sender_role)})
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowHistory((h) => !h)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121620] text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>تاریخچه وضعیت ({formatNumberFa(detail.statusHistory.length)})</span>
                  </button>
                </div>

                {/* Admin Controls: Status Change, Assign Admin, Close/Reopen */}
                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-200/80 dark:border-white/10">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">وضعیت:</span>
                      <select
                        disabled={updatingMeta}
                        value={detail.ticket.status}
                        onChange={(e) => handleAdminUpdateTicket({ status: e.target.value as SupportTicketStatus })}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/15 text-xs font-bold"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      <select
                        disabled={updatingMeta}
                        value={detail.ticket.assigned_admin_id || ''}
                        onChange={(e) =>
                          handleAdminUpdateTicket({
                            assigned_admin_id: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/15 text-xs"
                      >
                        <option value="">ارجاع به مدیر (تعیین‌نشده)</option>
                        {admins.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.full_name || a.username}
                          </option>
                        ))}
                      </select>
                    </div>

                    {detail.ticket.status === 'closed' ? (
                      <button
                        type="button"
                        disabled={updatingMeta}
                        onClick={() => handleAdminUpdateTicket({ status: 'in_progress', note: 'بازگشایی تیکت توسط مدیر' })}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>بازگشایی تیکت</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={updatingMeta}
                        onClick={() => handleAdminUpdateTicket({ status: 'closed', note: 'بستن تیکت توسط مدیر' })}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-white/10 dark:hover:bg-white/20 text-white font-bold cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>بستن تیکت</span>
                      </button>
                    )}
                  </div>
                )}

                {showHistory && (
                  <div className="p-3 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                    {detail.statusHistory.map((h) => (
                      <div key={h.id} className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>
                          {h.old_status ? `${statusLabelFa(h.old_status)} ← ` : ''}
                          <strong>{statusLabelFa(h.new_status)}</strong>
                          {h.note ? ` (${h.note})` : ''} · {h.changed_by_name}
                        </span>
                        <span className="text-slate-400 tabular-nums shrink-0">{formatJalaliFromIso(h.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Messages List */}
              <div className="p-4 sm:p-5 space-y-3.5 max-h-[420px] overflow-y-auto bg-[#F9FAFC] dark:bg-[#090B10]">
                {detail.messages.map((m) => {
                  const isStaffMsg = m.sender_role === 'super_admin';
                  return (
                    <div
                      key={m.id}
                      className={`p-4 rounded-2xl border space-y-2 ${
                        isStaffMsg
                          ? 'bg-[#3B6BFF]/[0.08] border-[#3B6BFF]/25 mr-0 sm:mr-6'
                          : 'bg-white dark:bg-[#121620] border-slate-200 dark:border-white/10 ml-0 sm:ml-6'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className={`font-extrabold ${isStaffMsg ? 'text-[#3B6BFF] dark:text-[#93B4FF]' : 'text-[#0E1320] dark:text-white'}`}>
                            {m.sender_name}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-[10px] text-slate-500 dark:text-slate-300">
                            {senderRoleLabelFa(m.sender_role)}
                          </span>
                        </div>
                        <span className="text-slate-400 tabular-nums">{formatJalaliFromIso(m.created_at)}</span>
                      </div>

                      <div className="text-xs sm:text-[13px] leading-6 text-[#0E1320] dark:text-[#F4F6FA] whitespace-pre-wrap break-words">
                        {m.body}
                      </div>

                      {m.attachments && m.attachments.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap gap-2">
                          {m.attachments.map((att) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => handleDownloadAttachment(att)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-[#3B6BFF]/15 text-[#0E1320] dark:text-[#F4F6FA] text-[11px] font-semibold cursor-pointer transition"
                            >
                              <Download className="w-3.5 h-3.5 text-[#3B6BFF]" />
                              <span className="max-w-[180px] truncate">{att.original_filename}</span>
                              <span className="text-[10px] text-slate-400">({formatBytesFa(att.size_bytes)})</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Reply Box */}
              {!isAdmin && detail.ticket.status === 'closed' ? (
                <div className="p-4 border-t border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-[#0D1017] text-center text-xs font-semibold text-slate-500">
                  این تیکت بسته شده است. برای پیگیری موضوع جدید می‌توانید تیکت جدید ثبت کنید.
                </div>
              ) : (
                <form onSubmit={handleSendReply} className="p-4 sm:p-5 border-t border-slate-200 dark:border-white/10 space-y-3">
                  <textarea
                    rows={3}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder={isAdmin ? 'پاسخ پشتیبانی را بنویسید...' : 'پاسخ یا توضیحات تکمیلی خود را بنویسید...'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[#0E1320] dark:text-[#F4F6FA]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B10] text-slate-700 dark:text-slate-200 font-semibold cursor-pointer hover:border-[#3B6BFF]">
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>فایل پیوست</span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          className="hidden"
                          onChange={(e) => validateAndSelectFile(e.target.files?.[0] || null, setReplyFile)}
                        />
                      </label>
                      {replyFile && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] text-[11px]">
                          <span className="max-w-[140px] truncate">{replyFile.name}</span>
                          <button type="button" onClick={() => setReplyFile(null)} className="cursor-pointer">
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      )}

                      {isAdmin && (
                        <select
                          value={replyStatus}
                          onChange={(e) => setReplyStatus(e.target.value as SupportTicketStatus)}
                          className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-[11px] font-bold"
                        >
                          <option value="answered">وضعیت پس از پاسخ: پاسخ داده‌شده</option>
                          <option value="waiting_user">وضعیت پس از پاسخ: منتظر پاسخ کاربر</option>
                          <option value="in_progress">وضعیت پس از پاسخ: در حال بررسی</option>
                          <option value="closed">وضعیت پس از پاسخ: بسته‌شده</option>
                        </select>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={sendingReply || (!replyBody.trim() && !replyFile)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#3B6BFF] hover:bg-[#2E5CE6] text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>{sendingReply ? 'در حال ارسال...' : 'ارسال پاسخ'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
