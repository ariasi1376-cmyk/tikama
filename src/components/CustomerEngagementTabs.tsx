import { Award, Bell, BellOff, Check, CheckCheck, Gift, History, TrendingUp } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman } from '../lib/api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const TX_TYPE_LABEL: Record<string, { label: string; color: string }> = {
  earn: { label: 'کسب امتیاز خرید', color: 'text-emerald-500' },
  refund_reversal: { label: 'بازگشت امتیاز (استرداد/لغو)', color: 'text-rose-500' },
  redeem: { label: 'استفاده از امتیاز', color: 'text-amber-500' },
  admin_adjust: { label: 'تعدیل مدیریت', color: 'text-sky-500' },
};

export const CustomerLoyaltyTab: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest<any>('/api/customer/loyalty')
      .then((res) => setData(res))
      .catch((e) => setErr(e?.message || 'خطا در بارگذاری اطلاعات باشگاه مشتریان'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="h-48 rounded-2xl bg-slate-100 dark:bg-white/5 animate-pulse" />;
  if (err) return <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500">{err}</div>;
  if (!data) return null;

  const { account, currentTier, nextTier, pointsToNextTier, progressPercent, tiers, transactions, tierHistory, paidOrdersCount, totalSpentToman, config } = data;
  const tierColor = currentTier?.badge_color || '#3B6BFF';

  return (
    <div className="space-y-6">
      {/* Main Tier & Progress Card */}
      <div
        className="rounded-3xl border p-6 sm:p-8 space-y-6 relative overflow-hidden bg-white dark:bg-[#121620]"
        style={{ borderColor: `${tierColor}55` }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border" style={{ color: tierColor, borderColor: `${tierColor}55`, backgroundColor: `${tierColor}1A` }}>
              <Award className="w-4 h-4" />
              <span>سطح فعلی: {currentTier?.name_fa || 'برنزی'}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums">
              {formatNumberFa(account?.points_balance || 0)}{' '}
              <span className="text-sm font-semibold text-slate-400">امتیاز فعال</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatNumberFa(paidOrdersCount || 0)} خرید موفق · مجموع خرید: {formatToman(totalSpentToman || 0)}
              {config?.enabled && (
                <> · هر {formatToman(config.toman_per_point)} خرید = {formatNumberFa(config.points_per_unit)} امتیاز</>
              )}
            </p>
          </div>

          {currentTier && Number(currentTier.discount_percent || 0) > 0 && (
            <div className="p-4 rounded-2xl border bg-slate-50 dark:bg-[#090B10] text-center shrink-0" style={{ borderColor: `${tierColor}44` }}>
              <div className="text-[11px] text-slate-400">تخفیف اختصاصی سطح شما</div>
              <div className="text-2xl font-black tabular-nums mt-0.5" style={{ color: tierColor }}>
                {formatNumberFa(currentTier.discount_percent)}٪
              </div>
            </div>
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              {nextTier
                ? `${formatNumberFa(pointsToNextTier)} امتیاز تا سطح «${nextTier.name_fa}»`
                : 'تبریک! شما در بالاترین سطح باشگاه مشتریان هستید.'}
            </span>
            <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">{formatNumberFa(progressPercent || 0)}٪</span>
          </div>
          <div className="h-3 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.max(4, progressPercent || 0)}%`, backgroundColor: tierColor }}
            />
          </div>
        </div>

        {/* Current Tier Perks */}
        {Array.isArray(currentTier?.perks) && currentTier.perks.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-white/5 space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-[#3B6BFF]" />
              مزایای سطح فعلی شما
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
              {currentTier.perks.map((perk: string, idx: number) => (
                <li key={idx} className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>{perk}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* All Tiers Overview */}
      {Array.isArray(tiers) && tiers.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">سطوح باشگاه مشتریان تیکاما</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {tiers.map((t: any) => {
              const active = currentTier?.id === t.id;
              return (
                <div
                  key={t.id}
                  className={`p-4 rounded-2xl border bg-white dark:bg-[#121620] space-y-2 ${
                    active ? 'ring-2 ring-offset-2 ring-offset-transparent' : 'border-slate-200 dark:border-white/10'
                  }`}
                  style={active ? { borderColor: t.badge_color, boxShadow: `0 0 0 1px ${t.badge_color}` } : undefined}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black" style={{ color: t.badge_color }}>
                      {t.name_fa}
                    </span>
                    {active && <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500">سطح شما</span>}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    حداقل {formatNumberFa(t.min_points)} امتیاز
                  </div>
                  {Number(t.discount_percent || 0) > 0 && (
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      تخفیف ویژه: {formatNumberFa(t.discount_percent)}٪
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ledger & Tier History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-[#3B6BFF]" />
            تاریخچه امتیازها
          </h3>
          {Array.isArray(transactions) && transactions.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-white/5 max-h-96 overflow-y-auto">
              {transactions.map((tx: any) => {
                const meta = TX_TYPE_LABEL[tx.tx_type] || { label: tx.tx_type, color: 'text-slate-400' };
                const positive = Number(tx.points_delta) >= 0;
                return (
                  <div key={tx.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className={`font-bold ${meta.color}`}>{meta.label}</div>
                      <div className="text-slate-600 dark:text-slate-300 leading-5">{tx.description}</div>
                      <div className="text-[10px] text-slate-400 tabular-nums">{formatJalaliFromIso(tx.created_at)}</div>
                    </div>
                    <div className="text-left shrink-0 tabular-nums">
                      <div className={`font-black text-sm ${positive ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {positive ? '+' : ''}
                        {formatNumberFa(tx.points_delta)}
                      </div>
                      <div className="text-[10px] text-slate-400">موجودی: {formatNumberFa(tx.balance_after)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">هنوز تراکنش امتیازی ثبت نشده است. با اولین خرید موفق امتیاز دریافت می‌کنید.</p>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-500" />
            تاریخچه تغییر سطح
          </h3>
          {Array.isArray(tierHistory) && tierHistory.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-white/5 max-h-96 overflow-y-auto">
              {tierHistory.map((h: any) => (
                <div key={h.id} className="py-3 space-y-0.5 text-xs">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {h.from_tier_name ? `${h.from_tier_name} ← ` : ''}
                    <span style={{ color: h.to_tier_color || '#3B6BFF' }}>{h.to_tier_name || '—'}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">{h.reason}</div>
                  <div className="text-[10px] text-slate-400 tabular-nums">
                    {formatJalaliFromIso(h.created_at)} · امتیاز در لحظه تغییر: {formatNumberFa(h.points_at_change)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">هنوز تغییر سطحی ثبت نشده است.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export const CustomerNotificationsTab: React.FC<{ onUnreadChanged?: (n: number) => void }> = ({ onUnreadChanged }) => {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [prefs, setPrefs] = useState({
    notify_new_events: true,
    notify_session_changes: true,
    notify_show_reminders: true,
    notify_discounts: true,
  });
  const [pushConfig, setPushConfig] = useState<{ configured: boolean; publicKey: string }>({ configured: false, publicKey: '' });
  const [activeSubs, setActiveSubs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [nRes, pRes] = await Promise.all([
        apiRequest<{ notifications: any[]; unreadCount: number }>('/api/customer/notifications'),
        apiRequest<{ preferences: any; activeSubscriptions: number; pushConfig: any }>('/api/customer/notification-preferences'),
      ]);
      setNotifications(nRes.notifications || []);
      onUnreadChanged?.(Number(nRes.unreadCount || 0));
      if (pRes.preferences) setPrefs(pRes.preferences);
      setActiveSubs(Number(pRes.activeSubscriptions || 0));
      if (pRes.pushConfig) setPushConfig(pRes.pushConfig);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function savePrefs(next: typeof prefs) {
    setPrefs(next);
    setMsg('');
    try {
      await apiRequest('/api/customer/notification-preferences', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setMsg('تنظیمات اعلان‌ها ذخیره شد.');
    } catch (e: any) {
      setErr(e?.message || 'خطا در ذخیره تنظیمات');
    }
  }

  async function enablePush() {
    setMsg('');
    setErr('');
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setErr('مرورگر شما از اعلان‌های Push پشتیبانی نمی‌کند.');
      return;
    }
    if (!pushConfig.configured || !pushConfig.publicKey) {
      setErr('ارسال Push خارجی (کلیدهای VAPID) هنوز روی سرور فعال نشده است. اعلان‌های درون‌برنامه‌ای همچنان فعال هستند.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setErr('اجازه نمایش اعلان در مرورگر رد شد.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pushConfig.publicKey) as unknown as BufferSource,
      });
      await apiRequest('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription: sub.toJSON(), platform: 'web' }),
      });
      setMsg('اعلان‌های مرورگر با موفقیت فعال شدند.');
      loadAll();
    } catch (e: any) {
      setErr(e?.message || 'خطا در فعال‌سازی اعلان مرورگر');
    }
  }

  async function disablePush() {
    setMsg('');
    setErr('');
    try {
      let endpoint = '';
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) {
          endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => {});
        }
      }
      await apiRequest('/api/push/unsubscribe', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint }),
      });
      setMsg('اشتراک اعلان‌های مرورگر لغو شد.');
      loadAll();
    } catch (e: any) {
      setErr(e?.message || 'خطا در لغو اشتراک اعلان‌ها');
    }
  }

  async function markAllRead() {
    await apiRequest('/api/customer/notifications/all/read', { method: 'POST' });
    loadAll();
  }

  if (loading) return <div className="h-48 rounded-2xl bg-slate-100 dark:bg-white/5 animate-pulse" />;

  return (
    <div className="space-y-6">
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-500">{err}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Preferences */}
        <div className="rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#3B6BFF]" />
            تنظیمات و مجوز اعلان‌ها
          </h3>

          <div className="flex flex-wrap gap-2">
            {activeSubs > 0 ? (
              <button
                type="button"
                onClick={disablePush}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-bold cursor-pointer"
              >
                <BellOff className="w-3.5 h-3.5" />
                لغو اعلان مرورگر
              </button>
            ) : (
              <button
                type="button"
                onClick={enablePush}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                فعال‌سازی اعلان مرورگر
              </button>
            )}
          </div>
          {!pushConfig.configured && (
            <p className="text-[11px] text-slate-400 leading-5">
              اعلان‌های درون‌برنامه‌ای در این پنل فعال هستند. برای ارسال Push سیستمی روی موبایل، تنظیم کلیدهای VAPID روی سرور لازم است.
            </p>
          )}

          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-white/5 text-xs">
            {[
              { key: 'notify_new_events', label: 'رویدادهای جدید و مرتبط' },
              { key: 'notify_session_changes', label: 'تغییر یا لغو سانس‌ها' },
              { key: 'notify_show_reminders', label: 'یادآوری زمان اجرای بلیت خریداری‌شده' },
              { key: 'notify_discounts', label: 'تخفیف‌ها و پیشنهادهای ویژه' },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 cursor-pointer py-1">
                <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean((prefs as any)[item.key])}
                  onChange={(e) => savePrefs({ ...prefs, [item.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#3B6BFF] cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Inbox */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">صندوق اعلان‌های شما</h3>
            {notifications.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B6BFF] cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                خواندن همه
              </button>
            )}
          </div>

          {notifications.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`py-3 space-y-1 text-xs ${n.is_read ? 'opacity-70' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#3B6BFF] shrink-0" />}
                      {n.title}
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">{formatJalaliFromIso(n.created_at)}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-6">{n.body}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-10 text-center">در حال حاضر اعلانی برای شما ثبت نشده است.</p>
          )}
        </div>
      </div>
    </div>
  );
};
