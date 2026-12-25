import {
  ArrowDown,
  ArrowUp,
  Award,
  Bell,
  History,
  Images,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman, getAuthToken, normalizeMediaUrl, toPersianDigits } from '../../lib/api';
import type { EventItem } from '../../types/tikama';

// ===========================================================================
// 1. LOYALTY CLUB ADMIN MANAGER
// ===========================================================================
export const AdminLoyaltyManager: React.FC = () => {
  const [subTab, setSubTab] = useState<'members' | 'tiers' | 'config'>('members');
  const [config, setConfig] = useState({
    enabled: true,
    toman_per_point: 10000,
    points_per_unit: 1,
    min_order_toman: 0,
    allow_tier_discount: true,
  });
  const [tiers, setTiers] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({ accounts_count: 0, total_active_points: 0, total_earned_points: 0 });
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Tier form
  const [tierForm, setTierForm] = useState<any>({
    id: null,
    slug: '',
    name_fa: '',
    min_points: 0,
    discount_percent: 0,
    badge_color: '#3B6BFF',
    perks_text: '',
    sort_order: 0,
    is_active: true,
  });

  // Member ledger modal
  const [selectedMember, setSelectedMember] = useState<any>(null);
  const [adjustDelta, setAdjustDelta] = useState('100');
  const [adjustDesc, setAdjustDesc] = useState('');

  async function loadConfigAndTiers() {
    const res = await apiRequest<any>('/api/admin/loyalty/config');
    if (res.config) setConfig(res.config);
    setTiers(res.tiers || []);
  }

  async function loadMembers(q = search) {
    const res = await apiRequest<any>(`/api/admin/loyalty/members?search=${encodeURIComponent(q)}`);
    setMembers(res.members || []);
    if (res.stats) setStats(res.stats);
  }

  useEffect(() => {
    loadConfigAndTiers().catch(() => {});
    loadMembers('').catch(() => {});
  }, []);

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<any>('/api/admin/loyalty/config', { method: 'PUT', body: JSON.stringify(config) });
      setConfig(res.config);
      setMsg('قوانین باشگاه مشتریان با موفقیت ذخیره شد.');
    } catch (e: any) {
      setErr(e?.message || 'خطا در ذخیره تنظیمات');
    }
  }

  async function saveTier(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      const payload = { ...tierForm, perks_text: tierForm.perks_text };
      if (tierForm.id) {
        await apiRequest(`/api/admin/loyalty/tiers/${tierForm.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        setMsg('سطح باشگاه مشتریان ویرایش شد.');
      } else {
        await apiRequest('/api/admin/loyalty/tiers', { method: 'POST', body: JSON.stringify(payload) });
        setMsg('سطح جدید باشگاه مشتریان اضافه شد.');
      }
      setTierForm({ id: null, slug: '', name_fa: '', min_points: 0, discount_percent: 0, badge_color: '#3B6BFF', perks_text: '', sort_order: 0, is_active: true });
      await loadConfigAndTiers();
    } catch (e: any) {
      setErr(e?.message || 'خطا در ذخیره سطح');
    }
  }

  async function openMemberLedger(userId: number) {
    const res = await apiRequest<any>(`/api/admin/loyalty/members/${userId}`);
    setSelectedMember(res);
  }

  async function submitManualAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedMember?.user?.id) return;
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/loyalty/adjust', {
        method: 'POST',
        body: JSON.stringify({
          user_id: selectedMember.user.id,
          points_delta: Number(adjustDelta),
          description: adjustDesc || 'تعدیل دستی توسط مدیر',
        }),
      });
      setAdjustDesc('');
      setMsg('امتیاز کاربر با موفقیت تعدیل شد و در تاریخچه ثبت گردید.');
      await openMemberLedger(selectedMember.user.id);
      await loadMembers();
    } catch (e: any) {
      setErr(e?.message || 'خطا در تعدیل امتیاز');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-[#3B6BFF]" />
            مدیریت باشگاه مشتریان
          </h2>
          <p className="text-xs text-slate-400">تنظیم نرخ امتیاز خرید، سطوح وفاداری، مزایا و تعدیل دستی امتیاز کاربران</p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs">
          {[
            { id: 'members', label: 'اعضا و امتیازها' },
            { id: 'tiers', label: 'سطوح و مزایا' },
            { id: 'config', label: 'قوانین امتیازدهی' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                subTab === t.id ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500">{err}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
          <div className="text-[11px] text-slate-400">حساب‌های دارای فعالیت امتیازی</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-1">{formatNumberFa(stats.accounts_count || 0)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
          <div className="text-[11px] text-slate-400">مجموع امتیازهای فعال</div>
          <div className="text-2xl font-black text-emerald-500 tabular-nums mt-1">{formatNumberFa(stats.total_active_points || 0)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
          <div className="text-[11px] text-slate-400">کل امتیازهای صادرشده</div>
          <div className="text-2xl font-black text-[#3B6BFF] tabular-nums mt-1">{formatNumberFa(stats.total_earned_points || 0)}</div>
        </div>
      </div>

      {subTab === 'config' && (
        <form onSubmit={saveConfig} className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 space-y-4 max-w-2xl">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white cursor-pointer">
            <input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} className="w-4 h-4 accent-[#3B6BFF]" />
            <span>باشگاه مشتریان فعال باشد</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500">مبلغ مبنای هر واحد امتیاز (تومان)</span>
              <input
                type="number"
                min={100}
                value={config.toman_per_point}
                onChange={(e) => setConfig({ ...config, toman_per_point: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">تعداد امتیاز به ازای هر واحد</span>
              <input
                type="number"
                step="0.1"
                min={0.1}
                value={config.points_per_unit}
                onChange={(e) => setConfig({ ...config, points_per_unit: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">حداقل مبلغ سفارش برای دریافت امتیاز (تومان)</span>
              <input
                type="number"
                min={0}
                value={config.min_order_toman}
                onChange={(e) => setConfig({ ...config, min_order_toman: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={config.allow_tier_discount} onChange={(e) => setConfig({ ...config, allow_tier_discount: e.target.checked })} className="w-4 h-4 accent-[#3B6BFF]" />
            <span>نمایش و فعال‌سازی درصد تخفیف اختصاصی سطوح مشتریان</span>
          </label>
          <p className="text-[11px] text-slate-400">
            امتیازها صرفاً پس از پرداخت قطعی و تأیید نهایی در سمت سرور ثبت می‌شوند و در صورت استرداد یا لغو سفارش به‌صورت خودکار تعدیل می‌گردند.
          </p>
          <button type="submit" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer">
            <Save className="w-4 h-4" />
            ذخیره قوانین
          </button>
        </form>
      )}

      {subTab === 'tiers' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <form onSubmit={saveTier} className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{tierForm.id ? 'ویرایش سطح' : 'افزودن سطح جدید'}</h3>
            <input required placeholder="نام فارسی سطح (مثلاً طلایی)" value={tierForm.name_fa} onChange={(e) => setTierForm({ ...tierForm, name_fa: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10" />
            {!tierForm.id && (
              <input placeholder="شناسه انگلیسی (مثلاً platinum)" dir="ltr" value={tierForm.slug} onChange={(e) => setTierForm({ ...tierForm, slug: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data" />
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-slate-400">حداقل امتیاز</span>
                <input type="number" min={0} value={tierForm.min_points} onChange={(e) => setTierForm({ ...tierForm, min_points: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data" />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">درصد تخفیف</span>
                <input type="number" min={0} max={100} step="0.5" value={tierForm.discount_percent} onChange={(e) => setTierForm({ ...tierForm, discount_percent: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data" />
              </label>
            </div>
            <label className="flex items-center gap-3">
              <span className="text-slate-400">رنگ نشان</span>
              <input type="color" value={tierForm.badge_color} onChange={(e) => setTierForm({ ...tierForm, badge_color: e.target.value })} className="w-10 h-8 rounded cursor-pointer" />
              <span className="font-data text-slate-400">{tierForm.badge_color}</span>
            </label>
            <textarea rows={4} placeholder="مزایا (هر مزیت در یک خط)" value={tierForm.perks_text} onChange={(e) => setTierForm({ ...tierForm, perks_text: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10" />
            <div className="flex gap-2">
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#3B6BFF] text-white font-bold cursor-pointer">
                {tierForm.id ? 'ذخیره ویرایش' : 'ایجاد سطح'}
              </button>
              {tierForm.id && (
                <button type="button" onClick={() => setTierForm({ id: null, slug: '', name_fa: '', min_points: 0, discount_percent: 0, badge_color: '#3B6BFF', perks_text: '', sort_order: 0, is_active: true })} className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-white/10 cursor-pointer">
                  انصراف
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-3 space-y-3">
            {tiers.map((t) => (
              <div key={t.id} className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 flex items-start justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: t.badge_color }} />
                    <span className="font-black text-sm text-slate-900 dark:text-white">{t.name_fa}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums">حداقل {formatNumberFa(t.min_points)} امتیاز</span>
                    {Number(t.discount_percent) > 0 && <span className="text-[11px] text-emerald-500 font-bold">{formatNumberFa(t.discount_percent)}٪ تخفیف</span>}
                  </div>
                  {Array.isArray(t.perks) && t.perks.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.perks.join(' · ')}</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTierForm({ ...t, perks_text: Array.isArray(t.perks) ? t.perks.join('\n') : '', is_active: Boolean(t.is_active) })}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/10 text-xs font-semibold cursor-pointer"
                  >
                    ویرایش
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/admin/loyalty/tiers/${t.id}`, { method: 'DELETE' });
                      loadConfigAndTiers();
                    }}
                    className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'members' && (
        <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی نام، موبایل یا ایمیل..."
              className="flex-1 max-w-sm px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs"
            />
            <button type="button" onClick={() => loadMembers(search)} className="px-4 py-2 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer">
              جست‌وجو
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="text-slate-400 border-b border-slate-200 dark:border-white/10">
                <tr>
                  <th className="py-2.5 px-2">کاربر</th>
                  <th className="py-2.5 px-2">موبایل</th>
                  <th className="py-2.5 px-2">سطح</th>
                  <th className="py-2.5 px-2">امتیاز فعال</th>
                  <th className="py-2.5 px-2">خریدهای موفق</th>
                  <th className="py-2.5 px-2">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-2 font-semibold text-slate-900 dark:text-white">{m.full_name}</td>
                    <td className="py-2.5 px-2 font-data" dir="ltr">{toPersianDigits(m.mobile)}</td>
                    <td className="py-2.5 px-2">
                      <span className="px-2 py-0.5 rounded font-bold text-[11px]" style={{ color: m.tier_color, backgroundColor: `${m.tier_color}1A` }}>
                        {m.tier_name_fa}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-black tabular-nums">{formatNumberFa(m.points_balance)}</td>
                    <td className="py-2.5 px-2 tabular-nums">{formatNumberFa(m.paid_orders_count)} ({formatToman(m.total_spent_toman)})</td>
                    <td className="py-2.5 px-2">
                      <button type="button" onClick={() => openMemberLedger(m.id)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] font-bold cursor-pointer">
                        <History className="w-3.5 h-3.5" />
                        تاریخچه و تعدیل
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedMember && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setSelectedMember(null)}>
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                پرونده باشگاه مشتریان: {selectedMember.user.full_name} ({formatNumberFa(selectedMember.account.points_balance)} امتیاز)
              </h3>
              <button type="button" onClick={() => setSelectedMember(null)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={submitManualAdjust} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
              <input type="number" required value={adjustDelta} onChange={(e) => setAdjustDelta(e.target.value)} placeholder="مثلاً 100 یا -50" className="px-3 py-2 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 font-data" />
              <input required value={adjustDesc} onChange={(e) => setAdjustDesc(e.target.value)} placeholder="دلیل تعدیل امتیاز..." className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10" />
              <button type="submit" className="py-2 rounded-xl bg-[#3B6BFF] text-white font-bold cursor-pointer">ثبت تعدیل</button>
            </form>
            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-700 dark:text-slate-200">تراکنش‌های امتیاز</div>
              {(selectedMember.transactions || []).map((tx: any) => (
                <div key={tx.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{tx.description}</div>
                    <div className="text-[10px] text-slate-400">{formatJalaliFromIso(tx.created_at)}</div>
                  </div>
                  <div className={`font-black tabular-nums ${tx.points_delta >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    {tx.points_delta >= 0 ? '+' : ''}{formatNumberFa(tx.points_delta)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ===========================================================================
// 2. SMART RECOMMENDATIONS ANALYTICS PANEL
// ===========================================================================
export const AdminRecommendationsPanel: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await apiRequest<any>('/api/admin/recommendations/stats');
    setData(res);
  }
  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function toggleEnabled() {
    if (!data) return;
    setBusy(true);
    try {
      await apiRequest('/api/admin/recommendations/config', { method: 'PUT', body: JSON.stringify({ enabled: !data.enabled }) });
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="h-48 rounded-2xl bg-slate-100 dark:bg-white/5 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#3B6BFF]" />
            عملکرد سیستم پیشنهاد هوشمند رویدادها
          </h2>
          <p className="text-xs text-slate-400">محاسبه تماماً داخلی و مبتنی بر دیتابیس (بازدید، خرید، علاقه‌مندی و دسته‌بندی)</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={toggleEnabled}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            data.enabled ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30' : 'bg-slate-200 dark:bg-white/10 text-slate-500'
          }`}
        >
          {data.enabled ? 'فعال است (برای غیرفعال‌سازی کلیک کنید)' : 'غیرفعال است (فعال‌سازی)'}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'نمایش پیشنهاد (۳۰ روز)', val: formatNumberFa(data.impressions_30d) },
          { label: 'کلیک روی پیشنهاد (۳۰ روز)', val: formatNumberFa(data.clicks_30d) },
          { label: 'نرخ کلیک (CTR)', val: `${formatNumberFa(data.ctr_percent)}٪` },
          { label: 'بازدید کل رویدادها (۳۰ روز)', val: formatNumberFa(data.total_views_30d) },
          { label: 'کل علاقه‌مندی‌ها', val: formatNumberFa(data.total_favorites) },
        ].map((k, idx) => (
          <div key={idx} className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
            <div className="text-[11px] text-slate-400">{k.label}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white tabular-nums mt-1">{k.val}</div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="text-slate-400 border-b border-slate-200 dark:border-white/10">
            <tr>
              <th className="py-2.5 px-2">رویداد</th>
              <th className="py-2.5 px-2">دسته‌بندی</th>
              <th className="py-2.5 px-2">نمایش</th>
              <th className="py-2.5 px-2">کلیک</th>
              <th className="py-2.5 px-2">CTR</th>
              <th className="py-2.5 px-2">بازدید ۳۰ روز</th>
              <th className="py-2.5 px-2">علاقه‌مندی</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {(data.byEvent || []).map((ev: any) => (
              <tr key={ev.id}>
                <td className="py-2.5 px-2 font-semibold text-slate-900 dark:text-white">{ev.title}</td>
                <td className="py-2.5 px-2 text-slate-400">{ev.category_name}</td>
                <td className="py-2.5 px-2 tabular-nums">{formatNumberFa(ev.impressions)}</td>
                <td className="py-2.5 px-2 tabular-nums text-[#3B6BFF] font-bold">{formatNumberFa(ev.clicks)}</td>
                <td className="py-2.5 px-2 tabular-nums">{formatNumberFa(ev.ctr_percent)}٪</td>
                <td className="py-2.5 px-2 tabular-nums">{formatNumberFa(ev.views_30d)}</td>
                <td className="py-2.5 px-2 tabular-nums">{formatNumberFa(ev.favorites_count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ===========================================================================
// 3. PUSH NOTIFICATIONS COMPOSER & LOG
// ===========================================================================
export const AdminPushNotificationsPanel: React.FC<{ events: EventItem[] }> = ({ events }) => {
  const [overview, setOverview] = useState<any>(null);
  const [form, setForm] = useState({
    title: '',
    body: '',
    target_url: '/',
    category: 'new_events',
    audience: 'all',
    event_id: '',
    target_tier_slug: '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function load() {
    const res = await apiRequest<any>('/api/admin/push/overview');
    setOverview(res);
  }
  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<any>('/api/admin/push/send', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          event_id: form.audience === 'event_buyers' && form.event_id ? Number(form.event_id) : null,
        }),
      });
      setMsg(`اعلان برای ${formatNumberFa(res.sentCount)} مخاطب ثبت شد (حالت: ${res.vapidConfigured ? 'صف Web Push + درون‌برنامه‌ای' : 'درون‌برنامه‌ای'}).`);
      setForm({ ...form, title: '', body: '' });
      await load();
    } catch (e: any) {
      setErr(e?.message || 'خطا در ارسال اعلان');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Bell className="w-5 h-5 text-[#3B6BFF]" />
          مدیریت اعلان‌ها و Push Notification
        </h2>
        <p className="text-xs text-slate-400">ارسال هدفمند اعلان‌های درون‌برنامه‌ای و وب پوش با رعایت تنظیمات رضایت کاربران</p>
      </div>

      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
            <div className="text-[11px] text-slate-400">وضعیت کلیدهای VAPID سرور</div>
            <div className={`text-sm font-black mt-1 ${overview.vapid?.configured ? 'text-emerald-500' : 'text-amber-500'}`}>
              {overview.vapid?.configured ? 'پیکربندی‌شده (Web Push آماده)' : 'فقط درون‌برنامه‌ای (نیاز به VAPID برای Push)'}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
            <div className="text-[11px] text-slate-400">اشتراک‌های فعال مرورگر</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-1">{formatNumberFa(overview.activeSubscriptions || 0)}</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10">
            <div className="text-[11px] text-slate-400">کاربران مشترک Push</div>
            <div className="text-2xl font-black text-[#3B6BFF] tabular-nums mt-1">{formatNumberFa(overview.subscribedUsers || 0)}</div>
          </div>
        </div>
      )}

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500">{err}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form onSubmit={handleSend} className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">ارسال اعلان جدید</h3>
          <input required placeholder="عنوان اعلان" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10" />
          <textarea required rows={3} placeholder="متن اعلان..." value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10" />
          <div className="grid grid-cols-2 gap-2">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10">
              <option value="new_events">رویداد جدید</option>
              <option value="session_changes">تغییر / لغو سانس</option>
              <option value="show_reminders">یادآوری اجرا</option>
              <option value="discounts">تخفیف و پیشنهاد</option>
              <option value="system">اطلاعیه سیستمی</option>
            </select>
            <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10">
              <option value="all">همه کاربران</option>
              <option value="event_buyers">خریداران یک رویداد</option>
              <option value="tier">سطح باشگاه مشتریان</option>
            </select>
          </div>
          {form.audience === 'event_buyers' && (
            <select required value={form.event_id} onChange={(e) => setForm({ ...form, event_id: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10">
              <option value="">انتخاب رویداد...</option>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          )}
          {form.audience === 'tier' && (
            <select required value={form.target_tier_slug} onChange={(e) => setForm({ ...form, target_tier_slug: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10">
              <option value="">انتخاب سطح...</option>
              {(overview?.tiers || []).map((t: any) => <option key={t.slug} value={t.slug}>{t.name_fa}</option>)}
            </select>
          )}
          <input dir="ltr" placeholder="لینک مقصد (مثلاً /account?tab=tickets)" value={form.target_url} onChange={(e) => setForm({ ...form, target_url: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data" />
          <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#3B6BFF] text-white font-bold cursor-pointer disabled:opacity-50">
            <Send className="w-4 h-4" />
            {busy ? 'در حال ارسال...' : 'ارسال اعلان'}
          </button>
        </form>

        <div className="lg:col-span-3 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">تاریخچه ارسال اعلان‌ها</h3>
          <div className="divide-y divide-slate-100 dark:divide-white/5 text-xs">
            {(overview?.history || []).map((h: any) => (
              <div key={h.id} className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-white">{h.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{h.body}</div>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {formatJalaliFromIso(h.created_at)} · مخاطبان: {formatNumberFa(h.sent_count)} · حالت: {h.delivery_mode === 'queued' ? 'Web Push' : 'درون‌برنامه‌ای'}
                  </div>
                </div>
              </div>
            ))}
            {(!overview?.history || overview.history.length === 0) && (
              <p className="text-slate-400 py-8 text-center">هنوز اعلانی ارسال نشده است.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ===========================================================================
// 4. DEDICATED PER-EVENT GALLERY MANAGER
// ===========================================================================
export const AdminEventGalleryManager: React.FC<{ events: EventItem[]; fixedEventId?: number }> = ({ events, fixedEventId }) => {
  const [eventId, setEventId] = useState<number>(fixedEventId || events[0]?.id || 0);
  const [images, setImages] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (fixedEventId) setEventId(fixedEventId);
    else if (!eventId && events[0]?.id) setEventId(events[0].id);
  }, [fixedEventId, events]);

  async function loadImages(eid = eventId) {
    if (!eid) return;
    const res = await apiRequest<{ images: any[] }>(`/api/admin/events/${eid}/gallery`);
    setImages(res.images || []);
  }

  useEffect(() => {
    if (eventId) loadImages(eventId).catch(() => {});
  }, [eventId]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0 || !eventId) return;
    setUploading(true);
    setMsg('');
    setErr('');
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('images', f));
      const token = getAuthToken();
      const resp = await fetch(`/api/admin/events/${eventId}/gallery`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'خطا در آپلود تصاویر');
      setImages(json.images || []);
      setMsg(`${formatNumberFa(json.uploadedCount || 0)} تصویر به گالری اختصاصی این رویداد اضافه شد.`);
    } catch (e: any) {
      setErr(e?.message || 'خطا در آپلود تصاویر');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function moveImage(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    [next[idx], next[target]] = [next[target], next[idx]];
    setImages(next);
    await apiRequest(`/api/admin/events/${eventId}/gallery/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ orderedIds: next.map((i) => i.id) }),
    });
  }

  async function saveCaption(img: any) {
    await apiRequest(`/api/admin/events/${eventId}/gallery/${img.id}`, {
      method: 'PUT',
      body: JSON.stringify({ caption: img.caption, alt_text: img.alt_text }),
    });
    setMsg('توضیح تصویر ذخیره شد.');
  }

  async function deleteImage(imageId: number) {
    const res = await apiRequest<{ images: any[] }>(`/api/admin/events/${eventId}/gallery/${imageId}`, { method: 'DELETE' });
    setImages(res.images || []);
    setMsg('تصویر از گالری حذف شد.');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Images className="w-5 h-5 text-[#3B6BFF]" />
            گالری اختصاصی هر رویداد
          </h2>
          <p className="text-xs text-slate-400">اگر رویدادی تصویر گالری نداشته باشد، بخش گالری به‌طور کامل در صفحه عمومی مخفی می‌ماند.</p>
        </div>

        <div className="flex items-center gap-2">
          {!fixedEventId && (
            <select
              value={eventId}
              onChange={(e) => setEventId(Number(e.target.value))}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 text-xs"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          )}
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'در حال آپلود...' : 'آپلود چندتایی'}</span>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleUpload} className="hidden" disabled={uploading || !eventId} />
          </label>
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500">{err}</div>}

      {images.length === 0 ? (
        <div className="p-10 rounded-2xl border border-dashed border-slate-300 dark:border-white/10 text-center text-xs text-slate-400">
          هنوز هیچ تصویری در گالری اختصاصی این رویداد آپلود نشده است.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {images.map((img, idx) => (
            <div key={img.id} className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 dark:bg-[#090B10] flex items-center justify-center overflow-hidden">
                <img src={normalizeMediaUrl(img.image_url)} alt={img.alt_text || ''} className="w-full h-full object-contain" />
              </div>
              <div className="p-3 space-y-2 text-xs">
                <input
                  value={img.caption || ''}
                  onChange={(e) => {
                    const next = [...images];
                    next[idx] = { ...img, caption: e.target.value };
                    setImages(next);
                  }}
                  placeholder="کپشن / توضیح تصویر"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10"
                />
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => moveImage(idx, -1)} disabled={idx === 0} className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/10 disabled:opacity-30 cursor-pointer" title="جلوتر">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => moveImage(idx, 1)} disabled={idx === images.length - 1} className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/10 disabled:opacity-30 cursor-pointer" title="عقب‌تر">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => saveCaption(img)} className="px-2.5 py-1 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] font-bold cursor-pointer">
                      ذخیره
                    </button>
                    <button type="button" onClick={() => deleteImage(img.id)} className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 cursor-pointer" title="حذف">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
