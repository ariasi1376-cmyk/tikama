import { Award, BadgeCheck, CornerDownLeft, Flag, ShieldCheck, Star, X } from 'lucide-react';
import React, { useState } from 'react';
import { apiRequest, formatNumberFa } from '../lib/api';
import type { AuthUser } from '../types/tikama';

export interface LoyaltyTierBadge {
  tier_slug: string;
  tier_name_fa: string;
  badge_color: string;
  discount_percent?: number;
}

export interface ReviewReplyNode {
  id: number;
  review_id: number;
  parent_reply_id: number | null;
  depth: number;
  author_name: string;
  body: string;
  is_admin_reply: boolean;
  is_verified_buyer: boolean;
  loyalty_tier: LoyaltyTierBadge | null;
  created_at: string;
}

export interface UpgradedReviewItem {
  id: number;
  event_id: number;
  author_name: string;
  rating: number;
  comment: string;
  is_verified_buyer: boolean | number;
  loyalty_tier?: LoyaltyTierBadge | null;
  replies?: ReviewReplyNode[];
  created_at: string;
}

interface EventReviewsSectionProps {
  eventId: number;
  user: AuthUser | null;
  reviews: UpgradedReviewItem[];
  onRequireAuth: (open: boolean) => void;
  onRefreshReviews: () => void;
}

const TierBadge: React.FC<{ tier?: LoyaltyTierBadge | null }> = ({ tier }) => {
  if (!tier || !tier.tier_name_fa) return null;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border"
      style={{
        color: tier.badge_color || '#94A3B8',
        borderColor: `${tier.badge_color || '#94A3B8'}55`,
        backgroundColor: `${tier.badge_color || '#94A3B8'}18`,
      }}
      title="سطح باشگاه مشتریان"
    >
      <Award className="w-3 h-3 shrink-0" />
      <span>{tier.tier_name_fa}</span>
    </span>
  );
};

export const EventReviewsSection: React.FC<EventReviewsSectionProps> = ({
  eventId,
  user,
  reviews,
  onRequireAuth,
  onRefreshReviews,
}) => {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [replyTarget, setReplyTarget] = useState<{ reviewId: number; parentReplyId: number | null; authorName: string } | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  const [reportTarget, setReportTarget] = useState<{ type: 'review' | 'reply'; id: number } | null>(null);
  const [reportReason, setReportReason] = useState('محتوای نامناسب یا توهین‌آمیز');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  async function handleAddReview(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth(true);
      return;
    }
    setFeedback('');
    setErrMsg('');
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/events/${eventId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment }),
      });
      setComment('');
      setFeedback(res.message);
      onRefreshReviews();
    } catch (err: any) {
      setErrMsg(err?.message || 'خطا در ثبت دیدگاه');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReply(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth(true);
      return;
    }
    if (!replyTarget) return;
    setFeedback('');
    setErrMsg('');
    setReplyBusy(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/reviews/${replyTarget.reviewId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ body: replyBody, parent_reply_id: replyTarget.parentReplyId }),
      });
      setReplyBody('');
      setReplyTarget(null);
      setFeedback(res.message);
      onRefreshReviews();
    } catch (err: any) {
      setErrMsg(err?.message || 'خطا در ثبت پاسخ');
    } finally {
      setReplyBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportTarget || !user) return;
    setReportBusy(true);
    setErrMsg('');
    try {
      const res = await apiRequest<{ message: string }>('/api/reviews/report', {
        method: 'POST',
        body: JSON.stringify({
          target_type: reportTarget.type,
          target_id: reportTarget.id,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      setFeedback(res.message);
      setReportTarget(null);
      setReportDetails('');
    } catch (err: any) {
      setErrMsg(err?.message || 'خطا در ثبت گزارش');
    } finally {
      setReportBusy(false);
    }
  }

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          دیدگاه مخاطبان ({formatNumberFa(reviews.length)})
        </h2>
        <span className="text-[11px] text-slate-400">دیدگاه‌ها و پاسخ‌ها پس از تأیید مدیریت منتشر می‌شوند</span>
      </div>

      {user ? (
        <form onSubmit={handleAddReview} className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>امتیاز شما:</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button type="button" key={n} onClick={() => setRating(n)} className="cursor-pointer" aria-label={`امتیاز ${n}`}>
                <Star className={`w-4 h-4 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
              </button>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              required
              minLength={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="تجربه خود را از این رویداد بنویسید..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#3B6BFF]"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer shrink-0 disabled:opacity-50"
              style={{ backgroundColor: 'var(--tikama-primary)' }}
            >
              {busy ? 'در حال ثبت...' : 'ثبت دیدگاه'}
            </button>
          </div>
        </form>
      ) : (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-600 dark:text-slate-300">برای ثبت دیدگاه یا پاسخ درباره این رویداد ابتدا وارد حساب کاربری خود شوید.</span>
          <button
            type="button"
            onClick={() => onRequireAuth(true)}
            className="px-4 py-2 rounded-xl text-white font-bold cursor-pointer"
            style={{ backgroundColor: 'var(--tikama-primary)' }}
          >
            ورود
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errMsg}
        </div>
      )}

      {reviews.length > 0 ? (
        <div className="space-y-4 pt-2">
          {reviews.map((r) => {
            const replies = Array.isArray(r.replies) ? r.replies : [];
            const rootReplies = replies.filter((rp) => !rp.parent_reply_id || rp.depth === 1);
            const childrenByParent = new Map<number, ReviewReplyNode[]>();
            replies
              .filter((rp) => rp.parent_reply_id && rp.depth >= 2)
              .forEach((rp) => {
                const pid = Number(rp.parent_reply_id);
                const list = childrenByParent.get(pid) || [];
                list.push(rp);
                childrenByParent.set(pid, list);
              });

            return (
              <div key={r.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-3">
                {/* Review Header with DUAL INDEPENDENT BADGES */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-white">{r.author_name}</span>
                    <TierBadge tier={r.loyalty_tier} />
                    {Boolean(r.is_verified_buyer) && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold"
                        title="دارای بلیت پرداخت‌شده و تأییدشده برای همین رویداد"
                      >
                        <BadgeCheck className="w-3 h-3 shrink-0" />
                        خریدار
                      </span>
                    )}
                  </div>
                  <span className="text-amber-400 font-data">{formatNumberFa(r.rating)} / ۵</span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-7 whitespace-pre-line">{r.comment}</p>

                <div className="flex items-center gap-4 text-[11px] text-slate-400">
                  <button
                    type="button"
                    onClick={() => {
                      if (!user) return onRequireAuth(true);
                      setReplyTarget({ reviewId: r.id, parentReplyId: null, authorName: r.author_name });
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#3B6BFF] transition cursor-pointer font-semibold"
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    پاسخ
                  </button>
                  {user && (
                    <button
                      type="button"
                      onClick={() => setReportTarget({ type: 'review', id: r.id })}
                      className="inline-flex items-center gap-1 hover:text-rose-500 transition cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      گزارش
                    </button>
                  )}
                </div>

                {/* Nested Replies (max depth 2) */}
                {rootReplies.length > 0 && (
                  <div className="pr-3 sm:pr-5 mr-1 border-r-2 border-slate-200 dark:border-white/10 space-y-2.5 pt-1">
                    {rootReplies.map((rp) => {
                      const subReplies = childrenByParent.get(rp.id) || [];
                      return (
                        <div key={rp.id} className="space-y-2">
                          <div
                            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                              rp.is_admin_reply
                                ? 'bg-[#3B6BFF]/8 border-[#3B6BFF]/25'
                                : 'bg-white dark:bg-[#121620] border-slate-200/80 dark:border-white/[0.08]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 dark:text-white">{rp.author_name}</span>
                              {rp.is_admin_reply ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#3B6BFF] text-white text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" />
                                  پاسخ رسمی
                                </span>
                              ) : (
                                <>
                                  <TierBadge tier={rp.loyalty_tier} />
                                  {rp.is_verified_buyer && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                      <BadgeCheck className="w-3 h-3" />
                                      خریدار
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                            <p className="text-slate-700 dark:text-slate-300 leading-6 whitespace-pre-line">{rp.body}</p>
                            <div className="flex items-center gap-4 text-[10px] text-slate-400">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!user) return onRequireAuth(true);
                                  setReplyTarget({ reviewId: r.id, parentReplyId: rp.id, authorName: rp.author_name });
                                }}
                                className="inline-flex items-center gap-1 hover:text-[#3B6BFF] cursor-pointer font-semibold"
                              >
                                <CornerDownLeft className="w-3 h-3" />
                                پاسخ
                              </button>
                              {user && !rp.is_admin_reply && (
                                <button
                                  type="button"
                                  onClick={() => setReportTarget({ type: 'reply', id: rp.id })}
                                  className="inline-flex items-center gap-1 hover:text-rose-500 cursor-pointer"
                                >
                                  <Flag className="w-3 h-3" />
                                  گزارش
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Depth 2 replies */}
                          {subReplies.length > 0 && (
                            <div className="pr-3 sm:pr-4 border-r border-slate-200 dark:border-white/10 space-y-2">
                              {subReplies.map((srp) => (
                                <div
                                  key={srp.id}
                                  className={`p-2.5 rounded-xl border text-[11px] space-y-1 ${
                                    srp.is_admin_reply
                                      ? 'bg-[#3B6BFF]/8 border-[#3B6BFF]/25'
                                      : 'bg-white dark:bg-[#121620] border-slate-200/70 dark:border-white/[0.06]'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-slate-900 dark:text-white">{srp.author_name}</span>
                                    {srp.is_admin_reply ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#3B6BFF] text-white text-[10px] font-bold">
                                        <ShieldCheck className="w-3 h-3" />
                                        پاسخ رسمی
                                      </span>
                                    ) : (
                                      <>
                                        <TierBadge tier={srp.loyalty_tier} />
                                        {srp.is_verified_buyer && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                            <BadgeCheck className="w-3 h-3" />
                                            خریدار
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </div>
                                  <p className="text-slate-700 dark:text-slate-300 leading-6 whitespace-pre-line">{srp.body}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Reply Composer */}
                {replyTarget && replyTarget.reviewId === r.id && (
                  <form onSubmit={handleSubmitReply} className="pt-2 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>در حال پاسخ به «{replyTarget.authorName}»</span>
                      <button type="button" onClick={() => setReplyTarget(null)} className="text-rose-500 cursor-pointer">
                        انصراف
                      </button>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        required
                        minLength={2}
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder="پاسخ خود را بنویسید..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#3B6BFF]"
                      />
                      <button
                        type="submit"
                        disabled={replyBusy}
                        className="px-4 py-2 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {replyBusy ? 'در حال ارسال...' : 'ارسال پاسخ'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-400">هنوز دیدگاه تأییدشده‌ای برای این رویداد ثبت نشده است.</p>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReportTarget(null)}
        >
          <form
            onSubmit={handleSubmitReport}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">گزارش تخلف دیدگاه / پاسخ</h3>
              <button type="button" onClick={() => setReportTarget(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <label className="block font-semibold text-slate-600 dark:text-slate-300">علت گزارش</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
              >
                <option value="محتوای نامناسب یا توهین‌آمیز">محتوای نامناسب یا توهین‌آمیز</option>
                <option value="تبلیغات یا هرزنامه (اسپم)">تبلیغات یا هرزنامه (اسپم)</option>
                <option value="اطلاعات نادرست یا گمراه‌کننده">اطلاعات نادرست یا گمراه‌کننده</option>
                <option value="سایر موارد">سایر موارد</option>
              </select>
            </div>
            <div className="space-y-2 text-xs">
              <label className="block font-semibold text-slate-600 dark:text-slate-300">توضیحات تکمیلی (اختیاری)</label>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-white/5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {reportBusy ? 'در حال ثبت...' : 'ثبت گزارش'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
