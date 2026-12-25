import { Award, Check, Flag, ShieldCheck, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa } from '../../lib/api';

export const AdminReviewRepliesPanel: React.FC = () => {
  const [status, setStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [replies, setReplies] = useState<any[]>([]);
  const [msg, setMsg] = useState('');

  async function load(st = status) {
    const res = await apiRequest<{ replies: any[] }>(`/api/admin/review-replies?status=${st}`);
    setReplies(res.replies || []);
  }
  useEffect(() => {
    load(status).catch(() => {});
  }, [status]);

  async function moderate(id: number, next: 'approved' | 'rejected') {
    await apiRequest(`/api/admin/review-replies/${id}/moderate`, {
      method: 'PUT',
      body: JSON.stringify({ status: next }),
    });
    setMsg(next === 'approved' ? 'پاسخ تأیید و منتشر شد.' : 'پاسخ رد شد.');
    load(status);
  }

  async function remove(id: number) {
    await apiRequest(`/api/admin/review-replies/${id}`, { method: 'DELETE' });
    setMsg('پاسخ حذف شد.');
    load(status);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {[
          { id: 'pending', label: 'در انتظار تأیید' },
          { id: 'approved', label: 'تأییدشده' },
          { id: 'rejected', label: 'ردشده' },
          { id: 'all', label: 'همه پاسخ‌ها' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setStatus(t.id as any)}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
              status === t.id ? 'bg-[#3B6BFF] text-white' : 'bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}

      {replies.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 text-center text-xs text-slate-400">
          پاسخی در این وضعیت یافت نشد.
        </div>
      ) : (
        <div className="space-y-3">
          {replies.map((rp) => (
            <div key={rp.id} className="p-4 rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-slate-900 dark:text-white">{rp.author_name}</span>
                  {rp.is_admin_reply ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3B6BFF] text-white text-[10px] font-bold">
                      <ShieldCheck className="w-3 h-3" /> پاسخ رسمی
                    </span>
                  ) : rp.loyalty_tier ? (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                      style={{ color: rp.loyalty_tier.badge_color, backgroundColor: `${rp.loyalty_tier.badge_color}1A` }}
                    >
                      <Award className="w-3 h-3" /> {rp.loyalty_tier.tier_name_fa}
                    </span>
                  ) : null}
                  {Number(rp.pending_reports_count || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                      <Flag className="w-3 h-3" /> {formatNumberFa(rp.pending_reports_count)} گزارش
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {rp.status !== 'approved' && (
                    <button type="button" onClick={() => moderate(rp.id, 'approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
                      <Check className="w-3 h-3" /> تأیید
                    </button>
                  )}
                  {rp.status !== 'rejected' && (
                    <button type="button" onClick={() => moderate(rp.id, 'rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 font-bold cursor-pointer">
                      <X className="w-3 h-3" /> رد
                    </button>
                  )}
                  <button type="button" onClick={() => remove(rp.id)} className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer" title="حذف">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-[11px] text-slate-400">
                رویداد: {rp.event_title} · {formatJalaliFromIso(rp.created_at)}
              </div>
              <p className="text-slate-700 dark:text-slate-200 leading-6 whitespace-pre-line">{rp.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminReviewReportsPanel: React.FC = () => {
  const [reports, setReports] = useState<any[]>([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const res = await apiRequest<{ reports: any[] }>('/api/admin/review-reports');
    setReports(res.reports || []);
  }
  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function resolve(id: number, status: 'resolved' | 'dismissed') {
    await apiRequest(`/api/admin/review-reports/${id}/resolve`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    setMsg(status === 'resolved' ? 'گزارش بررسی و بسته شد.' : 'گزارش رد شد.');
    load();
  }

  return (
    <div className="space-y-4">
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}
      {reports.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 text-center text-xs text-slate-400">
          هنوز گزارش تخلفی برای دیدگاه‌ها یا پاسخ‌ها ثبت نشده است.
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => (
            <div key={rep.id} className="p-4 rounded-2xl bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/10 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold text-[10px]">
                    {rep.target_type === 'reply' ? 'گزارش روی پاسخ' : 'گزارش روی دیدگاه'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">{rep.reason}</span>
                  <span className="text-[10px] text-slate-400">{formatJalaliFromIso(rep.created_at)}</span>
                </div>
                {rep.status === 'pending' ? (
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => resolve(rep.id, 'resolved')} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">
                      رسیدگی شد
                    </button>
                    <button type="button" onClick={() => resolve(rep.id, 'dismissed')} className="px-3 py-1 rounded-lg bg-slate-200 dark:bg-white/10 font-bold cursor-pointer">
                      رد گزارش
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-bold text-slate-400">{rep.status === 'resolved' ? 'بررسی‌شده' : 'ردشده'}</span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                رویداد: {rep.event_title || '—'} · گزارش‌دهنده: {rep.reporter_name || 'کاربر'} · نویسنده محتوا: {rep.target_author || '—'}
              </div>
              {rep.target_text && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] text-slate-700 dark:text-slate-300 leading-6">
                  {rep.target_text}
                </div>
              )}
              {rep.details && <div className="text-[11px] text-slate-500">توضیح گزارش‌دهنده: {rep.details}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
