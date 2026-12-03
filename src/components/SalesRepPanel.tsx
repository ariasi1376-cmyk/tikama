import { ArrowUpLeft, ShieldCheck, Ticket, Wallet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, statusLabelFa } from '../lib/api';
import type { EventItem } from '../types/tikama';

interface SalesRepPanelProps {
  onOpenEvent: (ev: EventItem) => void;
}

export const SalesRepPanel: React.FC<SalesRepPanelProps> = ({ onOpenEvent }) => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiRequest<any>('/api/rep/dashboard')
      .then((res) => setData(res))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="mx-auto max-w-[1360px] px-6 py-12"><div className="h-48 rounded-2xl bg-slate-200 dark:bg-white/5 animate-pulse" /></div>;
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16 text-center space-y-3">
        <p className="text-sm text-rose-500">{error || 'اطلاعات نماینده یافت نشد.'}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">پنل نماینده فروش تیکاما</h1>
          <p className="text-xs text-slate-500 mt-1 font-data">
            کد نمایندگی: {data.repCode} · تعداد دسترسی‌های مجاز (RBAC): {formatNumberFa(data.permissions?.length)}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="w-4 h-4" />
          <span>کنترل دسترسی سمت سرور فعال است</span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
          <div className="text-xs text-slate-500">فروش امروز</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{formatToman(data.stats?.today_sales)}</div>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
          <div className="text-xs text-slate-500">فروش ماهانه</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{formatToman(data.stats?.monthly_sales)}</div>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
          <div className="text-xs text-slate-500">مجموع فروش / بلیت</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatToman(data.stats?.total_sales)} ({formatNumberFa(data.stats?.total_tickets)})
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-1">
          <div className="text-xs text-slate-500">پورسانت تسویه‌نشده</div>
          <div className="text-lg font-bold text-amber-500 tabular-nums">
            {data.commStats ? formatToman(data.commStats.unsettled_amount) : 'عدم دسترسی'}
          </div>
        </div>
      </div>

      {/* Authorized Events for Direct Ticket Issuance */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">رویدادهای مجاز برای فروش و صدور بلیت</h2>
        {data.events.length === 0 ? (
          <p className="text-xs text-slate-500 p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
            هیچ رویدادی به سطح دسترسی شما اختصاص داده نشده است. با مدیر اصلی تماس بگیرید.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {data.events.map((ev: EventItem) => (
              <div
                key={ev.id}
                onClick={() => onOpenEvent(ev)}
                className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 hover:border-[var(--tikama-primary)] transition cursor-pointer flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500">{ev.category_name} · {ev.city}</div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{ev.title}</h3>
                  <div className="text-xs text-slate-400 tabular-nums">{ev.jalali_date_label}</div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/10 text-xs">
                  <span className="font-bold tabular-nums">{formatToman(ev.base_price_toman)}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--tikama-primary)]">
                    <span>فروش بلیت</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Orders & Commissions Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
        <div className="lg:col-span-7 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Ticket className="w-4 h-4 text-[var(--tikama-primary)]" />
            <span>سفارش‌های اخیر</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <tr><th className="py-2 px-2">سفارش</th><th className="py-2 px-2">رویداد</th><th className="py-2 px-2">خریدار</th><th className="py-2 px-2">مبلغ</th><th className="py-2 px-2">وضعیت</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {data.orders.map((o: any) => (
                  <tr key={o.id}>
                    <td className="py-2.5 px-2 font-data">{o.order_number}</td>
                    <td className="py-2.5 px-2">{o.event_title}</td>
                    <td className="py-2.5 px-2">{o.buyer_name} ({o.buyer_mobile})</td>
                    <td className="py-2.5 px-2 tabular-nums font-semibold">{formatToman(o.total_toman)}</td>
                    <td className="py-2.5 px-2">{statusLabelFa(o.status)}</td>
                  </tr>
                ))}
                {data.orders.length === 0 && (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-500">هنوز سفارشی ثبت نشده است.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Wallet className="w-4 h-4 text-emerald-500" />
            <span>دفتر پورسانت</span>
          </div>
          {data.commStats && (
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <div className="text-[11px] text-slate-500">محاسبه‌شده کل</div>
                <div className="font-bold tabular-nums mt-1">{formatToman(data.commStats.total_calculated)}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <div className="text-[11px] text-slate-500">تسویه‌شده</div>
                <div className="font-bold text-emerald-500 tabular-nums mt-1">{formatToman(data.commStats.settled_amount)}</div>
              </div>
            </div>
          )}
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {data.commissions.map((c: any) => (
              <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{c.event_title}</div>
                  <div className="text-[11px] text-slate-400">{c.calculation_rule} · {formatJalaliFromIso(c.created_at)}</div>
                </div>
                <div className="text-left">
                  <div className="font-bold text-emerald-500 tabular-nums">{formatToman(c.commission_toman)}</div>
                  <div className="text-[10px] text-slate-400">{statusLabelFa(c.status)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
