import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  FileArchive,
  Plug,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatToman, getAuthToken } from '../../lib/api';
import type { PaymentGatewayAdminItem, PluginInspectorReportItem } from '../../types/tikama';

interface AdapterCatalogItem {
  code: string;
  displayName: string;
  isVerifiedAdapter: boolean;
  capabilities: PaymentGatewayAdminItem['capabilities'];
}

const PROVIDER_DEFAULT_ENDPOINTS: Record<string, { endpoint: string; currency: 'IRT' | 'IRR'; name: string }> = {
  zarinpal: {
    name: 'زرین‌پال (ZarinPal)',
    endpoint: 'https://payment.zarinpal.com/pg/v4/payment',
    currency: 'IRT',
  },
  payping: {
    name: 'پی‌پینگ (PayPing)',
    endpoint: 'https://api.payping.ir/v3/pay',
    currency: 'IRT',
  },
  sep: {
    name: 'سامان / سپ (SEP)',
    endpoint: 'https://sep.shaparak.ir/onlinepg/onlinepg',
    currency: 'IRR',
  },
  paystar: {
    name: 'پی‌استار (PayStar)',
    endpoint: 'https://core.paystar.ir/api/pardakht',
    currency: 'IRR',
  },
  starpay: {
    name: 'استارپی (StarPay)',
    endpoint: '',
    currency: 'IRR',
  },
  wp_payment_bridge: {
    name: 'پل پرداخت وردپرس (WP Bridge)',
    endpoint: '',
    currency: 'IRT',
  },
};

function txStatusLabel(status: string): { label: string; cls: string } {
  switch (status) {
    case 'verified':
      return { label: 'تاییدشده و موفق', cls: 'text-emerald-600 dark:text-emerald-400' };
    case 'verifying':
      return { label: 'در انتظار استعلام نهایی', cls: 'text-amber-600 dark:text-amber-400' };
    case 'reversed':
      return { label: 'برگشت‌داده‌شده به خریدار', cls: 'text-sky-600 dark:text-sky-400' };
    case 'failed':
      return { label: 'ناموفق / لغوشده', cls: 'text-rose-600 dark:text-rose-400' };
    default:
      return { label: 'در حال پرداخت', cls: 'text-slate-500 dark:text-slate-400' };
  }
}

export const AdminPaymentGatewaysPanel: React.FC = () => {
  const [subTab, setSubTab] = useState<'gateways' | 'transactions' | 'wp_bridge'>('gateways');
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewayAdminItem[]>([]);
  const [paymentTx, setPaymentTx] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<AdapterCatalogItem[]>([]);
  const [wpBridge, setWpBridge] = useState<any>({});
  const [pluginReports, setPluginReports] = useState<PluginInspectorReportItem[]>([]);

  const [busyId, setBusyId] = useState<string>('');
  const [copiedSlug, setCopiedSlug] = useState<string>('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [pgForm, setPgForm] = useState({
    id: 0,
    name: 'زرین‌پال (ZarinPal)',
    provider_code: 'zarinpal',
    adapter_type: 'direct_api' as 'direct_api' | 'wp_bridge',
    mode: 'live' as 'live' | 'sandbox',
    currency_mode: 'IRT' as 'IRT' | 'IRR',
    merchant_id: '',
    terminal_id: '',
    api_key: '',
    sign_key: '',
    callback_url: '/api/payments/callback/zarinpal',
    endpoint_url: 'https://payment.zarinpal.com/pg/v4/payment',
    is_default: false,
    is_active: true,
  });

  const [wpForm, setWpForm] = useState({
    is_enabled: false,
    bridge_url: '',
    api_key: '',
    signing_secret: '',
  });
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [lastReport, setLastReport] = useState<any>(null);

  async function load() {
    const res = await apiRequest<any>('/api/admin/integrations');
    setPaymentGateways(res.paymentGateways || []);
    setPaymentTx(res.paymentTx || []);
    setCatalog(res.paymentAdaptersCatalog || []);
    setWpBridge(res.wpBridge || {});
    setPluginReports(res.pluginReports || []);
    setWpForm({
      is_enabled: Boolean(res.wpBridge?.is_enabled),
      bridge_url: res.wpBridge?.bridge_url || '',
      api_key: '',
      signing_secret: '',
    });
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e.message));
  }, []);

  function selectProvider(providerCode: string) {
    const preset = PROVIDER_DEFAULT_ENDPOINTS[providerCode];
    setPgForm((prev) => ({
      ...prev,
      provider_code: providerCode,
      adapter_type: providerCode === 'wp_payment_bridge' ? 'wp_bridge' : 'direct_api',
      name: prev.id ? prev.name : preset?.name || prev.name,
      endpoint_url: preset ? preset.endpoint : prev.endpoint_url,
      currency_mode: preset ? preset.currency : prev.currency_mode,
      callback_url: `/api/payments/callback/${providerCode === 'wp_payment_bridge' ? 'wp-bridge' : providerCode}`,
    }));
  }

  async function saveGateway(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusyId('save_pg');
    try {
      await apiRequest('/api/admin/gateways/payment', {
        method: 'POST',
        body: JSON.stringify(pgForm),
      });
      setMsg('تنظیمات درگاه پرداخت با رمزنگاری امن کلیدها ذخیره شد.');
      setPgForm((prev) => ({ ...prev, id: 0, api_key: '', sign_key: '' }));
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function testGateway(id: number) {
    setMsg('');
    setErr('');
    setBusyId(`test:${id}`);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/admin/gateways/payment/${id}/test`, { method: 'POST' });
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function toggleActiveGateway(gw: PaymentGatewayAdminItem) {
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/gateways/payment', {
        method: 'POST',
        body: JSON.stringify({
          id: gw.id,
          name: gw.name,
          provider_code: gw.provider_code,
          adapter_type: gw.adapter_type,
          mode: gw.mode,
          currency_mode: gw.currency_mode,
          merchant_id: gw.merchant_id,
          terminal_id: gw.terminal_id,
          username: gw.username,
          callback_url: gw.callback_url,
          endpoint_url: gw.endpoint_url,
          is_default: gw.is_default,
          is_active: !gw.is_active,
        }),
      });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function deleteGateway(id: number) {
    setMsg('');
    setErr('');
    await apiRequest(`/api/admin/gateways/payment/${id}`, { method: 'DELETE' });
    await load();
  }

  async function reinquireTx(txId: number) {
    setMsg('');
    setErr('');
    setBusyId(`inq:${txId}`);
    try {
      const res = await apiRequest<{ status: string; message: string }>(`/api/admin/payments/transactions/${txId}/inquire`, {
        method: 'POST',
      });
      setMsg(res.message || `وضعیت جدید تراکنش: ${res.status}`);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function reverseTx(txId: number) {
    setMsg('');
    setErr('');
    setBusyId(`rev:${txId}`);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/admin/payments/transactions/${txId}/reverse`, {
        method: 'POST',
      });
      setMsg(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function saveWpBridge(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/wp-bridge', { method: 'PUT', body: JSON.stringify(wpForm) });
      setMsg('تنظیمات پل ایزوله وردپرس ذخیره شد.');
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function inspectZip(e: React.FormEvent) {
    e.preventDefault();
    if (!zipFile) return;
    setMsg('');
    setErr('');
    setBusyId('zip');
    try {
      const fd = new FormData();
      fd.append('plugin_zip', zipFile);
      const token = getAuthToken();
      const resp = await fetch('/api/admin/wp-bridge/inspect-zip', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'خطا در تحلیل فایل ZIP');
      setLastReport(json.report);
      setMsg(`تحلیل استاتیک فایل «${zipFile.name}» با موفقیت انجام شد.`);
      setZipFile(null);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  const selectedCatalog = catalog.find((c) => c.code === pgForm.provider_code);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">مدیریت درگاه‌های پرداخت (Tikama Connect)</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            اتصال مستقیم به زرین‌پال، پی‌پینگ، سامان (سپ) و پی‌استار (PayStar) با تأیید سمت سرور، استعلام مجدد و برگشت خودکار
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs">
          {[
            { id: 'gateways', label: 'درگاه‌های پرداخت', icon: CreditCard },
            { id: 'transactions', label: 'تراکنش‌ها و استعلام', icon: RefreshCw },
            { id: 'wp_bridge', label: 'پل وردپرس و تحلیلگر ZIP', icon: Plug },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id as any);
                  setMsg('');
                  setErr('');
                }}
                className={`px-3.5 py-2 rounded-lg font-medium transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  subTab === t.id
                    ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {subTab === 'gateways' && (
        <div className="space-y-6">
          {/* Gateway Cards Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {paymentGateways.map((gw) => {
              const verified = gw.is_verified_adapter;
              return (
                <div
                  key={gw.id}
                  className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{gw.name}</span>
                          {gw.is_default && (
                            <span className="text-[11px] font-semibold text-[var(--tikama-primary)]">(پیش‌فرض)</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          کد آداپتور: <span className="font-data">{gw.provider_code}</span> · حالت:{' '}
                          <span className="font-semibold">{gw.mode === 'sandbox' ? 'سندباکس آزمایشی' : 'عملیاتی (Live)'}</span> · واحد:{' '}
                          <span className="font-data">{gw.currency_mode}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!verified}
                        onClick={() => toggleActiveGateway(gw)}
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          gw.is_active
                            ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                            : 'border-slate-300 dark:border-white/15 text-slate-500'
                        }`}
                      >
                        {!verified ? 'در انتظار مستندات' : gw.is_active ? 'فعال' : 'غیرفعال'}
                      </button>
                    </div>

                    {!verified && (
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                        این درگاه در انتظار مستندات یا اطلاعات اتصال تاییدشده است و امکان فعال‌سازی آن در فروش واقعی وجود ندارد.
                      </div>
                    )}

                    <div className="text-[11px] font-data text-slate-500 dark:text-slate-400 space-y-1 bg-slate-50 dark:bg-[#090B14] rounded-xl p-3 border border-slate-200/70 dark:border-white/5">
                      <div className="flex justify-between gap-2">
                        <span>{gw.provider_code === 'paystar' ? 'Gateway ID:' : gw.provider_code === 'sep' ? 'Terminal ID:' : 'Merchant / Code:'}</span>
                        <span className="text-slate-800 dark:text-slate-200">{gw.terminal_id || gw.merchant_id || 'وارد نشده'}</span>
                      </div>
                      {gw.provider_code === 'paystar' ? (
                        <div className="flex justify-between gap-2">
                          <span>Sign Key (HMAC-SHA512):</span>
                          <span className="text-slate-800 dark:text-slate-200">{gw.has_sign_key ? 'ذخیره و رمزنگاری‌شده' : 'وارد نشده'}</span>
                        </div>
                      ) : (
                        <div className="flex justify-between gap-2">
                          <span>API Key / Token:</span>
                          <span className="text-slate-800 dark:text-slate-200">{gw.has_api_key ? gw.api_key_masked : 'وارد نشده'}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-white/5">
                        <span className="truncate" dir="ltr">
                          {gw.resolved_callback_url}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(gw.resolved_callback_url);
                            setCopiedSlug(String(gw.id));
                            setTimeout(() => setCopiedSlug(''), 1800);
                          }}
                          className="text-[11px] text-[var(--tikama-primary)] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedSlug === String(gw.id) ? 'کپی شد' : 'کپی Callback'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-5">
                      قابلیت‌ها:{' '}
                      <span className="text-slate-700 dark:text-slate-300">
                        تأیید سرور ({gw.capabilities?.redirectMethod || 'GET'})
                        {gw.capabilities?.supportsInquiry ? ' · استعلام مجدد' : ''}
                        {gw.capabilities?.supportsReverse ? ' · برگشت خودکار' : ''}
                        {gw.capabilities?.verifyWindowMinutes ? ` · مهلت تایید ${gw.capabilities.verifyWindowMinutes} دقیقه` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
                    <span className="text-[11px] text-slate-400">
                      آخرین وضعیت: {gw.last_status || '—'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === `test:${gw.id}` || !verified}
                        onClick={() => testGateway(gw.id)}
                        className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busyId === `test:${gw.id}` ? 'animate-spin' : ''}`} />
                        <span>تست اتصال</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPgForm({
                            id: gw.id,
                            name: gw.name,
                            provider_code: gw.provider_code,
                            adapter_type: gw.adapter_type,
                            mode: gw.mode || 'live',
                            currency_mode: gw.currency_mode || 'IRT',
                            merchant_id: gw.merchant_id || '',
                            terminal_id: gw.terminal_id || '',
                            api_key: '',
                            sign_key: '',
                            callback_url: gw.callback_url || `/api/payments/callback/${gw.provider_code}`,
                            endpoint_url: gw.endpoint_url || '',
                            is_default: gw.is_default,
                            is_active: gw.is_active,
                          });
                          window.scrollTo({ top: document.body.scrollHeight * 0.45, behavior: 'smooth' });
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        تنظیمات
                      </button>
                      {!['zarinpal', 'payping', 'sep', 'paystar'].includes(gw.provider_code) && (
                        <button
                          type="button"
                          onClick={() => deleteGateway(gw.id)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          title="حذف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add / Edit Payment Gateway Form */}
          <form onSubmit={saveGateway} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {pgForm.id ? `ویرایش درگاه «${pgForm.name}»` : 'افزودن یا پیکربندی درگاه پرداخت'}
              </h3>
              {pgForm.id > 0 && (
                <button
                  type="button"
                  onClick={() => selectProvider('zarinpal')}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  انصراف از ویرایش
                </button>
              )}
            </div>

            {selectedCatalog?.capabilities?.notes && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300">
                {selectedCatalog.capabilities.notes}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
              <div className="space-y-1">
                <label className="text-slate-500 font-medium">نام نمایشی درگاه</label>
                <input
                  required
                  value={pgForm.name}
                  onChange={(e) => setPgForm({ ...pgForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-500 font-medium">سرویس‌دهنده بانکی</label>
                <select
                  value={pgForm.provider_code}
                  onChange={(e) => selectProvider(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                >
                  <option value="zarinpal">زرین‌پال (ZarinPal v4)</option>
                  <option value="payping">پی‌پینگ (PayPing v3)</option>
                  <option value="sep">سامان / سپ (SEP IPG)</option>
                  <option value="paystar">پی‌استار (PayStar)</option>
                  <option value="starpay">استارپی (در انتظار مستندات)</option>
                  <option value="wp_payment_bridge">پل پرداخت وردپرس (WP Bridge)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-slate-500 font-medium">حالت اجرا و واحد پول</label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={pgForm.mode}
                    onChange={(e) => setPgForm({ ...pgForm, mode: e.target.value as 'live' | 'sandbox' })}
                    className="px-2.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  >
                    <option value="live">عملیاتی (Live)</option>
                    <option value="sandbox">سندباکس (آزمایشی)</option>
                  </select>
                  <select
                    value={pgForm.currency_mode}
                    disabled={pgForm.provider_code === 'sep' || pgForm.provider_code === 'paystar' || pgForm.provider_code === 'payping'}
                    onChange={(e) => setPgForm({ ...pgForm, currency_mode: e.target.value as 'IRT' | 'IRR' })}
                    className="px-2.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 disabled:opacity-60"
                  >
                    <option value="IRT">تومان (IRT)</option>
                    <option value="IRR">ریال (IRR)</option>
                  </select>
                </div>
              </div>

              {(pgForm.provider_code === 'zarinpal' || pgForm.provider_code === 'paystar' || pgForm.provider_code === 'wp_payment_bridge') && (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">
                    {pgForm.provider_code === 'paystar' ? 'Gateway ID (شناسه درگاه پی‌استار)' : 'Merchant ID (کد پذیرنده)'}
                  </label>
                  <input
                    dir="ltr"
                    placeholder={pgForm.provider_code === 'paystar' ? 'PayStar Gateway ID' : 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'}
                    value={pgForm.merchant_id}
                    onChange={(e) => setPgForm({ ...pgForm, merchant_id: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              {pgForm.provider_code === 'sep' && (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">Terminal ID (شماره ترمینال سپ)</label>
                  <input
                    dir="ltr"
                    placeholder="شماره ترمینال بانک سامان"
                    value={pgForm.terminal_id}
                    onChange={(e) => setPgForm({ ...pgForm, terminal_id: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              {pgForm.provider_code === 'paystar' && (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">Sign Key (کلید امضای HMAC-SHA512)</label>
                  <input
                    dir="ltr"
                    type="password"
                    placeholder={pgForm.id ? 'برای تغییر کلید امضای جدید وارد کنید' : 'کلید محرمانه امضا (HMAC-SHA512)'}
                    value={pgForm.sign_key}
                    onChange={(e) => setPgForm({ ...pgForm, sign_key: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              {(pgForm.provider_code === 'payping' || pgForm.provider_code === 'zarinpal' || pgForm.provider_code === 'wp_payment_bridge') && (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">
                    {pgForm.provider_code === 'payping' ? 'Bearer API Token (پی‌پینگ)' : 'API Key / Token (اختیاری)'}
                  </label>
                  <input
                    dir="ltr"
                    type="password"
                    placeholder={pgForm.id ? 'در صورت نیاز به جایگزینی وارد کنید' : 'کلید یا توکن API (ذخیره رمزنگاری‌شده)'}
                    value={pgForm.api_key}
                    onChange={(e) => setPgForm({ ...pgForm, api_key: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-slate-500 font-medium">مسیر Callback</label>
                <input
                  dir="ltr"
                  value={pgForm.callback_url}
                  onChange={(e) => setPgForm({ ...pgForm, callback_url: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-slate-500 font-medium">نشانی Endpoint (HTTPS)</label>
                <input
                  dir="ltr"
                  value={pgForm.endpoint_url}
                  onChange={(e) => setPgForm({ ...pgForm, endpoint_url: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs pt-2 border-t border-slate-100 dark:border-white/5">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pgForm.is_active}
                  onChange={(e) => setPgForm({ ...pgForm, is_active: e.target.checked })}
                />
                <span>درگاه در فهرست پرداخت خریداران فعال باشد</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pgForm.is_default}
                  onChange={(e) => setPgForm({ ...pgForm, is_default: e.target.checked })}
                />
                <span>تنظیم به‌عنوان درگاه پیش‌فرض</span>
              </label>
              <button
                type="submit"
                disabled={busyId === 'save_pg'}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {busyId === 'save_pg' ? 'در حال ذخیره...' : 'ذخیره تنظیمات درگاه'}
              </button>
            </div>
          </form>
        </div>
      )}

      {subTab === 'transactions' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">دفتر تراکنش‌ها و استعلام مستقیم بانکی</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                شامل وضعیت تاییدشده، در انتظار استعلام (۲٠۲/۵٠۲ پی‌پینگ) و تراکنش‌های برگشت‌داده‌شده
              </p>
            </div>
            <button
              type="button"
              onClick={() => load()}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> بروزرسانی
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">سفارش</th>
                  <th className="py-2.5 px-3">درگاه</th>
                  <th className="py-2.5 px-3">مبلغ</th>
                  <th className="py-2.5 px-3">کد پیگیری / RRN</th>
                  <th className="py-2.5 px-3">کارت ماسک‌شده</th>
                  <th className="py-2.5 px-3">وضعیت</th>
                  <th className="py-2.5 px-3">زمان</th>
                  <th className="py-2.5 px-3">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {paymentTx.map((tx) => {
                  const st = txStatusLabel(tx.status);
                  const canInquire = tx.status === 'verifying' || tx.status === 'initiated';
                  const canReverse =
                    (tx.status === 'verified' || tx.status === 'verifying') &&
                    ['zarinpal', 'sep'].includes(String(tx.provider_code || ''));
                  return (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-3 font-data font-semibold">{tx.order_number}</td>
                      <td className="py-2.5 px-3">{tx.gateway_name || tx.provider_code || 'پیش‌فرض'}</td>
                      <td className="py-2.5 px-3 tabular-nums">{formatToman(tx.amount_toman)}</td>
                      <td className="py-2.5 px-3 font-data text-[11px]">{tx.ref_id || tx.rrn || tx.res_num || tx.authority}</td>
                      <td className="py-2.5 px-3 font-data text-[11px]" dir="ltr">
                        {tx.masked_pan || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className={`font-semibold ${st.cls}`}>{st.label}</div>
                        {tx.error_message && (
                          <div className="text-[11px] text-slate-400 max-w-[220px] truncate" title={tx.error_message}>
                            {tx.error_message}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-500">{formatJalaliFromIso(tx.created_at)}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          {canInquire && (
                            <button
                              type="button"
                              disabled={busyId === `inq:${tx.id}`}
                              onClick={() => reinquireTx(tx.id)}
                              className="px-2.5 py-1 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-300 hover:bg-amber-500/10 text-[11px] cursor-pointer inline-flex items-center gap-1"
                            >
                              <RefreshCw className="w-3 h-3" /> استعلام
                            </button>
                          )}
                          {canReverse && (
                            <button
                              type="button"
                              disabled={busyId === `rev:${tx.id}`}
                              onClick={() => reverseTx(tx.id)}
                              className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 text-[11px] cursor-pointer inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> برگشت وجه
                            </button>
                          )}
                          {!canInquire && !canReverse && <span className="text-slate-400 text-[11px]">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {paymentTx.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      هنوز تراکنشی ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'wp_bridge' && (
        <div className="space-y-6">
          <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-sky-500 shrink-0 mt-0.5" />
            <div className="leading-6">
              هسته اصلی تیکاما کاملاً مستقل از وردپرس و WooCommerce است. این بخش صرفاً یک پل ایزوله و اختیاری با امضای HMAC و یک تحلیلگر استاتیک ZIP افزونه (بدون اجرای فایل PHP) برای بررسی آدرس‌ها و هوک‌های افزونه‌های بانکی/پیامکی است.
            </div>
          </div>

          <form onSubmit={saveWpBridge} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">پیکربندی پل ایزوله وردپرس</h3>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={wpForm.is_enabled}
                onChange={(e) => setWpForm({ ...wpForm, is_enabled: e.target.checked })}
              />
              <span>فعال‌سازی پل ایزوله وردپرس</span>
            </label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                dir="ltr"
                placeholder="https://bridge.yourdomain.ir/wp-json/tikama-bridge/v1"
                value={wpForm.bridge_url}
                onChange={(e) => setWpForm({ ...wpForm, bridge_url: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
              <input
                dir="ltr"
                type="password"
                placeholder={wpBridge.has_api_key ? 'API Key ذخیره شده (جایگزینی در صورت نیاز)' : 'API Key سرویس Bridge'}
                value={wpForm.api_key}
                onChange={(e) => setWpForm({ ...wpForm, api_key: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
              <input
                dir="ltr"
                type="password"
                placeholder={wpBridge.has_signing_secret ? 'HMAC Secret ذخیره شده' : 'HMAC Signing Secret'}
                value={wpForm.signing_secret}
                onChange={(e) => setWpForm({ ...wpForm, signing_secret: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
            </div>
            <button
              type="submit"
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              ذخیره تنظیمات پل وردپرس
            </button>
          </form>

          {/* Static ZIP Plugin Inspector */}
          <form onSubmit={inspectZip} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <FileArchive className="w-4 h-4 text-[var(--tikama-primary)]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">تحلیلگر استاتیک فایل ZIP افزونه (بدون اجرا روی سرور)</h3>
            </div>
            <p className="text-slate-500">
              فایل ZIP افزونه پرداخت یا پیامک را برای استخراج استاتیک آدرس‌های API، سرویس‌دهنده، هوک‌ها و هشدارهای احتمالی آپلود کنید. هیچ کدی روی سرور اجرا نمی‌شود.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => setZipFile(e.target.files?.[0] || null)}
                className="text-xs file:mr-0 file:ml-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-white/10 file:text-xs file:font-semibold"
              />
              <button
                type="submit"
                disabled={!zipFile || busyId === 'zip'}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyId === 'zip' ? 'در حال بررسی...' : 'تحلیل استاتیک ZIP'}
              </button>
            </div>

            {lastReport && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  نام افزونه: {lastReport.pluginName} · سرویس شناسایی‌شده: {lastReport.detectedProvider || 'نامشخص'} ({lastReport.detectedKind})
                </div>
                {lastReport.endpointsFound?.length > 0 && (
                  <div>
                    <span className="text-slate-500">آدرس‌های API: </span>
                    <span className="font-data" dir="ltr">
                      {lastReport.endpointsFound.join(' , ')}
                    </span>
                  </div>
                )}
                {lastReport.warnings?.length > 0 && (
                  <div className="text-amber-600 dark:text-amber-400">
                    هشدارها: {lastReport.warnings.join(' | ')}
                  </div>
                )}
              </div>
            )}

            {pluginReports.length > 0 && (
              <div className="pt-2 space-y-2">
                <div className="font-semibold text-slate-600 dark:text-slate-300">گزارش‌های اخیر تحلیل ZIP</div>
                <div className="divide-y divide-slate-100 dark:divide-white/5">
                  {pluginReports.map((r) => (
                    <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-data">{r.filename}</span>
                      <span>
                        {r.detected_provider || 'نامشخص'} ({r.detected_kind})
                      </span>
                      <span className="text-slate-400 tabular-nums">{formatJalaliFromIso(r.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
