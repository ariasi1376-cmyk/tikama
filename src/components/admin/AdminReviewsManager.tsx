import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Flag,
  MessageSquare,
  Search,
  Star,
  X,
} from 'lucide-react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, toPersianDigits } from '../../lib/api';
import type { EventItem } from '../../types/tikama';
import { AdminReviewRepliesPanel, AdminReviewReportsPanel } from './AdminReviewRepliesAndReports';

interface ManagedReview {
  id: number;
  event_id: number;
  user_id: number;
  rating: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason?: string;
  is_verified_buyer: number;
  created_at: string;
  moderated_at?: string | null;
  author_name: string;
  author_mobile?: string;
  event_title: string;
  event_slug?: string;
  related_order_id?: number | null;
  related_order_number?: string | null;
  loyalty_tier?: { tier_name_fa: string; badge_color: string } | null;
  replies_count?: number;
  pending_replies_count?: number;
  pending_reports_count?: number;
}

interface ReviewsApiResponse {
  reviews: ManagedReview[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: {
    pending: number;
    approved: number;
    rejected: number;
    all: number;
  };
}

type ReviewStatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

interface PendingConfirmAction {
  mode: 'selected' | 'event' | 'filtered' | 'single';
  targetStatus: 'approved' | 'rejected';
  count: number;
  title: string;
  description: string;
  singleId?: number;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending: {
    label: 'در انتظار تأیید',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  approved: {
    label: 'تأییدشده',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  rejected: {
    label: 'ردشده',
    cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
};

export const AdminReviewsManager: React.FC<{ events: EventItem[] }> = ({ events }) => {
  const [reviews, setReviews] = useState<ManagedReview[]>([]);
  const [statusFilter, setStatusFilter] = useState<ReviewStatusFilter>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [statusCounts, setStatusCounts] = useState({ pending: 0, approved: 0, rejected: 0, all: 0 });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [adminView, setAdminView] = useState<'reviews' | 'replies' | 'reports'>('reviews');
  const [replyModalReview, setReplyModalReview] = useState<ManagedReview | null>(null);
  const [officialReplyText, setOfficialReplyText] = useState('');

  const pageSize = 20;

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        eventId: eventFilter,
        search: appliedSearch,
        page: String(page),
        limit: String(pageSize),
      });
      const res = await apiRequest<ReviewsApiResponse>(`/api/admin/reviews?${qs.toString()}`);
      setReviews(res.reviews || []);
      setTotalCount(Number(res.totalCount || 0));
      setTotalPages(Math.max(1, Number(res.totalPages || 1)));
      if (res.page && res.page !== page) setPage(res.page);
      setStatusCounts(res.statusCounts || { pending: 0, approved: 0, rejected: 0, all: 0 });
      setSelectedIds([]);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'خطا در دریافت لیست دیدگاه‌ها.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, eventFilter, appliedSearch, page]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  // Debounce search query changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      if (next !== appliedSearch) {
        setAppliedSearch(next);
        setPage(1);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, appliedSearch]);

  const allOnPageSelected = reviews.length > 0 && reviews.every((r) => selectedIds.includes(r.id));
  const selectedEventObj = eventFilter !== 'all' ? events.find((e) => String(e.id) === eventFilter) : undefined;

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(reviews.map((r) => r.id));
    }
  };

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openConfirmBatch = (mode: 'selected' | 'event' | 'filtered', targetStatus: 'approved' | 'rejected') => {
    setRejectionReason('');
    const actionWord = targetStatus === 'approved' ? 'تأیید و انتشار' : 'رد';

    if (mode === 'selected') {
      if (selectedIds.length === 0) return;
      setConfirmAction({
        mode: 'selected',
        targetStatus,
        count: selectedIds.length,
        title: `${actionWord} گروهی دیدگاه‌های انتخاب‌شده`,
        description: `وضعیت ${formatNumberFa(selectedIds.length)} دیدگاه انتخاب‌شده به «${targetStatus === 'approved' ? 'تأییدشده' : 'ردشده'}» تغییر خواهد یافت.`,
      });
    } else if (mode === 'event') {
      if (eventFilter === 'all') return;
      const countForEvent = statusCounts.all;
      setConfirmAction({
        mode: 'event',
        targetStatus,
        count: countForEvent,
        title: `${actionWord} تمام دیدگاه‌های رویداد`,
        description: `تمام دیدگاه‌های ثبت‌شده برای رویداد «${selectedEventObj?.title || ''}» (${formatNumberFa(countForEvent)} دیدگاه مطابق فیلتر فعلی یا کل رویداد) به وضعیت «${targetStatus === 'approved' ? 'تأییدشده' : 'ردشده'}» منتقل می‌شوند.`,
      });
    } else {
      setConfirmAction({
        mode: 'filtered',
        targetStatus,
        count: totalCount,
        title: `${actionWord} تمام نتایج فیلترشده`,
        description: `وضعیت ${formatNumberFa(totalCount)} دیدگاه مطابق با جست‌وجو و فیلترهای فعلی به «${targetStatus === 'approved' ? 'تأییدشده' : 'ردشده'}» تغییر می‌یابد.`,
      });
    }
  };

  const handleSingleApprove = async (r: ManagedReview) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/reviews/${r.id}/moderate`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'approved', rejection_reason: '' }),
      });
      setFeedback({ type: 'ok', text: `دیدگاه «${r.author_name}» تأیید و در صفحه رویداد منتشر شد.` });
      await fetchReviews();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'خطا در تأیید دیدگاه.' });
    } finally {
      setBusy(false);
    }
  };

  const openSingleReject = (r: ManagedReview) => {
    setRejectionReason(r.rejection_reason || '');
    setConfirmAction({
      mode: 'single',
      targetStatus: 'rejected',
      count: 1,
      singleId: r.id,
      title: `رد دیدگاه «${r.author_name}»`,
      description: 'این دیدگاه حذف نمی‌شود و سابقه آن در پنل مدیریت با وضعیت «ردشده» نگهداری خواهد شد.',
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (confirmAction.mode === 'single' && confirmAction.singleId) {
        await apiRequest(`/api/admin/reviews/${confirmAction.singleId}/moderate`, {
          method: 'PUT',
          body: JSON.stringify({
            status: confirmAction.targetStatus,
            rejection_reason: confirmAction.targetStatus === 'rejected' ? rejectionReason.trim() : '',
          }),
        });
        setFeedback({ type: 'ok', text: 'وضعیت دیدگاه با موفقیت به‌روزرسانی شد و سوابق آن حفظ گردید.' });
      } else {
        const payload: Record<string, unknown> = {
          status: confirmAction.targetStatus,
          rejection_reason: confirmAction.targetStatus === 'rejected' ? rejectionReason.trim() : '',
        };
        if (confirmAction.mode === 'selected') {
          payload.reviewIds = selectedIds;
        } else if (confirmAction.mode === 'event') {
          payload.eventId = Number(eventFilter);
        } else if (confirmAction.mode === 'filtered') {
          payload.applyToAllFiltered = true;
          payload.filterStatus = statusFilter;
          payload.filterSearch = appliedSearch;
          if (eventFilter !== 'all') payload.eventId = Number(eventFilter);
        }
        const res = await apiRequest<{ ok: boolean; affectedCount: number }>('/api/admin/reviews/batch-moderate', {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({
          type: 'ok',
          text: `عملیات گروهی با موفقیت روی ${formatNumberFa(res.affectedCount || 0)} دیدگاه انجام شد.`,
        });
      }
      setConfirmAction(null);
      setRejectionReason('');
      await fetchReviews();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'خطا در تغییر وضعیت دیدگاه‌ها.' });
    } finally {
      setBusy(false);
    }
  };

  const tabs: { key: ReviewStatusFilter; label: string; count: number; cls: string }[] = [
    { key: 'all', label: 'همه دیدگاه‌ها', count: statusCounts.all, cls: 'text-slate-700 dark:text-slate-200' },
    { key: 'pending', label: 'در انتظار تأیید', count: statusCounts.pending, cls: 'text-amber-600 dark:text-amber-300' },
    { key: 'approved', label: 'تأییدشده', count: statusCounts.approved, cls: 'text-emerald-600 dark:text-emerald-300' },
    { key: 'rejected', label: 'ردشده', count: statusCounts.rejected, cls: 'text-rose-600 dark:text-rose-300' },
  ];

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[var(--tikama-primary)]" />
            مدیریت پیشرفته دیدگاه‌ها
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            جست‌وجوی سراسری در دیتابیس، فیلتر بر اساس رویداد و وضعیت، و تأیید یا رد تکی و گروهی. دیدگاه‌های ردشده حذف نمی‌شوند.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#121620] border border-slate-200 dark:border-white/10">
          {[
            { id: 'reviews', label: 'دیدگاه‌ها' },
            { id: 'replies', label: 'پاسخ‌های تودرتو' },
            { id: 'reports', label: 'گزارش‌های تخلف' },
          ].map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setAdminView(v.id as any)}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                adminView === v.id ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {adminView === 'replies' && <AdminReviewRepliesPanel />}
      {adminView === 'reports' && <AdminReviewReportsPanel />}

      {adminView === 'reviews' && (<>
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 p-3.5 rounded-xl font-semibold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Status Summary Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-[var(--tikama-primary)] text-white border-transparent shadow-sm'
                  : 'bg-white dark:bg-[#141720] border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 ' + tab.cls
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-data ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-white/10'
                }`}
              >
                {toPersianDigits(tab.count)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters & Server-side Search */}
      <div className="p-4 rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setAppliedSearch(searchInput.trim());
                setPage(1);
              }
            }}
            placeholder="جست‌وجو در نام ارسال‌کننده، شماره موبایل، متن دیدگاه، نام رویداد یا شماره سفارش..."
            className="w-full pr-10 pl-9 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-[var(--tikama-primary)]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedSearch('');
                setPage(1);
              }}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 md:w-72">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <select
            value={eventFilter}
            onChange={(e) => {
              setEventFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 text-xs font-medium"
          >
            <option value="all">همه رویدادها</option>
            {events.map((ev) => (
              <option key={ev.id} value={String(ev.id)}>
                {ev.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bulk Actions Toolbar */}
      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allOnPageSelected}
              onChange={toggleSelectAllOnPage}
              disabled={reviews.length === 0}
              className="w-4 h-4 rounded accent-[var(--tikama-primary)] cursor-pointer"
            />
            <span>انتخاب همه در این صفحه</span>
          </label>
          {selectedIds.length > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-[var(--tikama-primary)]/15 text-[var(--tikama-primary)] font-bold">
              {formatNumberFa(selectedIds.length)} دیدگاه انتخاب شده
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => openConfirmBatch('selected', 'approved')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                تأیید گروهی ({formatNumberFa(selectedIds.length)})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => openConfirmBatch('selected', 'rejected')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-700 transition cursor-pointer disabled:opacity-50"
              >
                <Ban className="w-3.5 h-3.5" />
                رد گروهی ({formatNumberFa(selectedIds.length)})
              </button>
            </>
          )}

          {eventFilter !== 'all' && (
            <>
              <button
                type="button"
                disabled={busy || statusCounts.all === 0}
                onClick={() => openConfirmBatch('event', 'approved')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold hover:bg-emerald-500/25 transition cursor-pointer disabled:opacity-50"
              >
                تأیید تمام دیدگاه‌های این رویداد
              </button>
              <button
                type="button"
                disabled={busy || statusCounts.all === 0}
                onClick={() => openConfirmBatch('event', 'rejected')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-bold hover:bg-rose-500/25 transition cursor-pointer disabled:opacity-50"
              >
                رد تمام دیدگاه‌های این رویداد
              </button>
            </>
          )}

          {totalCount > 0 && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => openConfirmBatch('filtered', 'approved')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-500/10 transition cursor-pointer disabled:opacity-50"
              >
                تأیید تمام نتایج فیلترشده ({formatNumberFa(totalCount)})
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => openConfirmBatch('filtered', 'rejected')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-500/10 transition cursor-pointer disabled:opacity-50"
              >
                رد تمام نتایج فیلترشده ({formatNumberFa(totalCount)})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Reviews List */}
      <div className="space-y-3">
        {loading ? (
          <div className="p-10 text-center rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 text-slate-400">
            در حال بارگذاری دیدگاه‌ها...
          </div>
        ) : reviews.length === 0 ? (
          <div className="p-10 text-center rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 text-slate-500">
            هیچ دیدگاهی مطابق با فیلتر یا عبارت جست‌وجوی شما یافت نشد.
          </div>
        ) : (
          reviews.map((r) => {
            const isChecked = selectedIds.includes(r.id);
            const badge = STATUS_BADGE[r.status] || STATUS_BADGE.pending;
            return (
              <div
                key={r.id}
                className={`p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#141720] border transition space-y-3 ${
                  isChecked
                    ? 'border-[var(--tikama-primary)] ring-1 ring-[var(--tikama-primary)]/30'
                    : 'border-slate-200 dark:border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectRow(r.id)}
                      className="mt-1 w-4 h-4 rounded accent-[var(--tikama-primary)] cursor-pointer shrink-0"
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{r.author_name}</span>
                        {r.author_mobile && (
                          <span className="font-data text-[11px] text-slate-400" dir="ltr">
                            {toPersianDigits(r.author_mobile)}
                          </span>
                        )}
                        {r.loyalty_tier && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border"
                            style={{
                              color: r.loyalty_tier.badge_color,
                              borderColor: `${r.loyalty_tier.badge_color}55`,
                              backgroundColor: `${r.loyalty_tier.badge_color}1A`,
                            }}
                          >
                            <Award className="w-3 h-3" /> {r.loyalty_tier.tier_name_fa}
                          </span>
                        )}
                        {Boolean(r.is_verified_buyer) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-300 text-[10px] font-bold">
                            <BadgeCheck className="w-3 h-3" /> خریدار تأییدشده
                          </span>
                        )}
                        {Number(r.pending_reports_count || 0) > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                            <Flag className="w-3 h-3" /> {formatNumberFa(r.pending_reports_count || 0)} گزارش
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">رویداد: {r.event_title}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatJalaliFromIso(r.created_at)}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-amber-500">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`w-3 h-3 ${i < r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'}`}
                            />
                          ))}
                        </span>
                        {r.related_order_number && (
                          <span className="font-data text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300">
                            سفارش: {toPersianDigits(r.related_order_number)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Single-item actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {r.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSingleApprove(r)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        تأیید و انتشار
                      </button>
                    )}
                    {r.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openSingleReject(r)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 font-bold hover:bg-rose-500/25 transition cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        رد دیدگاه
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setReplyModalReview(r);
                        setOfficialReplyText('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3B6BFF]/10 border border-[#3B6BFF]/25 text-[#3B6BFF] font-bold hover:bg-[#3B6BFF]/20 transition cursor-pointer"
                    >
                      پاسخ رسمی
                    </button>
                  </div>
                </div>

                {/* Comment Text */}
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line pr-7">
                  {r.comment}
                </p>

                {/* Rejection reason if rejected */}
                {r.status === 'rejected' && r.rejection_reason && (
                  <div className="mr-7 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-700 dark:text-rose-300">
                    <span className="font-bold">علت رد:</span> {r.rejection_reason}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            صفحه {formatNumberFa(page)} از {formatNumberFa(totalPages)} — مجموع {formatNumberFa(totalCount)} دیدگاه
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 font-bold disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" /> قبلی
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 font-bold disabled:opacity-40 cursor-pointer"
            >
              بعدی <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/15 p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">{confirmAction.title}</h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {confirmAction.description}
            </p>
            {confirmAction.targetStatus === 'rejected' && (
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700 dark:text-slate-200">علت رد (اختیاری)</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="مثلاً: شامل محتوای نامرتبط با رویداد..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busy}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/15 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeConfirmedAction}
                className={`px-5 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                  confirmAction.targetStatus === 'approved'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {busy
                  ? 'در حال اجرا...'
                  : confirmAction.targetStatus === 'approved'
                    ? `تأیید نهایی (${formatNumberFa(confirmAction.count)})`
                    : `رد نهایی (${formatNumberFa(confirmAction.count)})`}
              </button>
            </div>
          </div>
        </div>
      )}
      </>)}

      {replyModalReview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setReplyModalReview(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest(`/api/admin/reviews/${replyModalReview.id}/reply`, {
                method: 'POST',
                body: JSON.stringify({ body: officialReplyText }),
              });
              setReplyModalReview(null);
              setOfficialReplyText('');
              setFeedback({ type: 'ok', text: 'پاسخ رسمی مدیریت منتشر شد.' });
              await fetchReviews();
            }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/15 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-sm font-black text-slate-900 dark:text-white">ثبت پاسخ رسمی مدیریت به {replyModalReview.author_name}</h3>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0f1117] text-slate-500 leading-6">{replyModalReview.comment}</div>
            <textarea
              required
              minLength={2}
              rows={4}
              value={officialReplyText}
              onChange={(e) => setOfficialReplyText(e.target.value)}
              placeholder="پاسخ رسمی تیکاما..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReplyModalReview(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/15 font-bold cursor-pointer">
                انصراف
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#3B6BFF] text-white font-bold cursor-pointer">
                انتشار پاسخ رسمی
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
