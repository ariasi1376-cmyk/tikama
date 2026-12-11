import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Hash,
  MessageSquare,
  RefreshCw,
  Send,
  Settings2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa } from '../../lib/api';
import type { SmsGatewayAdminItem, SmsProviderPatternItem } from '../../types/tikama';

const PROVIDER_DEFAULTS: Record<string, { name: string; endpoint: string; variant: string }> = {
  pino: { name: 'پینو اس‌ام‌اس (Pino SMS)', endpoint: 'https://sms.pinosite.com/v1/api', variant: 'edge' },
  kavenegar: { name: 'کاوه‌نگار (Kavenegar)', endpoint: 'https://api.kavenegar.com/v1', variant: 'default' },
  ippanel: { name: 'فراز اس‌ام‌اس / IPPanel', endpoint: 'https://edge.ippanel.com/v1/api', variant: 'edge' },
  smsir: { name: 'SMS.ir (اس‌ام‌اس.آی‌آر)', endpoint: 'https://api.sms.ir/v1', variant: 'v1' },
  melipayamak: { name: 'ملی‌پیامک (MeliPayamak)', endpoint: 'https://rest.payamak-panel.com/api/SendSMS', variant: 'rest' },
  farapayamak: { name: 'فراپیامک (FaraPayamak)', endpoint: 'https://rest.payamak-panel.com/api/SendSMS', variant: 'rest' },
  wp_sms_bridge: { name: 'افزونه پیامکی وردپرس (WP Bridge)', endpoint: '', variant: 'default' },
};

export const AdminSmsPanelsManager: React.FC = () => {
  const [subTab, setSubTab] = useState<'providers' | 'patterns' | 'logs'>('providers');
  const [smsGateways, setSmsGateways] = useState<SmsGatewayAdminItem[]>([]);
  const [smsTemplates, setSmsTemplates] = useState<any[]>([]);
  const [smsPatterns, setSmsPatterns] = useState<SmsProviderPatternItem[]>([]);
  const [smsLogs, setSmsLogs] = useState<any[]>([]);
  const [numbersCache, setNumbersCache] = useState<Record<number, string[]>>({});

  const [busyKey, setBusyKey] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [testResultMeta, setTestResultMeta] = useState<{ retryAfterSeconds?: number; chargeUrl?: string } | null>(null);

  const [smsForm, setSmsForm] = useState({
    id: 0,
    name: 'کاوه‌نگار (Kavenegar)',
    provider_code: 'kavenegar',
    adapter_type: 'direct_api' as 'direct_api' | 'wp_bridge',
    api_variant: 'default',
    api_key: '',
    username: '',
    password: '',
    sender_number: '',
    endpoint_url: 'https://api.kavenegar.com/v1',
    is_default: false,
    is_active: true,
  });

  // Live Test SMS form
  const [testMobile, setTestMobile] = useState('09123456789');
  const [testGatewayId, setTestGatewayId] = useState<number>(0);
  const [testSendingType, setTestSendingType] = useState<'webservice' | 'pattern'>('webservice');
  const [testPatternCode, setTestPatternCode] = useState('');
  const [testCodeValue, setTestCodeValue] = useState('123456');

  // Pattern mapping editor
  const [selectedPatternProvider, setSelectedPatternProvider] = useState('pino');

  async function load() {
    const res = await apiRequest<any>('/api/admin/integrations');
    setSmsGateways(res.smsGateways || []);
    setSmsTemplates(res.smsTemplates || []);
    setSmsPatterns(res.smsPatterns || []);
    setSmsLogs(res.smsLogs || []);
  }

  useEffect(() => {
    load().catch((e: any) => setErr(e.message));
  }, []);

  function selectProvider(providerCode: string) {
    const def = PROVIDER_DEFAULTS[providerCode];
    setSmsForm((prev) => ({
      ...prev,
      provider_code: providerCode,
      adapter_type: providerCode === 'wp_sms_bridge' ? 'wp_bridge' : 'direct_api',
      name: prev.id ? prev.name : def?.name || prev.name,
      endpoint_url: def ? def.endpoint : prev.endpoint_url,
      api_variant: def ? def.variant : prev.api_variant,
    }));
  }

  async function saveSmsGateway(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusyKey('save_sms');
    try {
      await apiRequest('/api/admin/gateways/sms', {
        method: 'POST',
        body: JSON.stringify(smsForm),
      });
      setMsg('تنظیمات پنل پیامکی با رمزنگاری امن ذخیره شد.');
      setSmsForm((prev) => ({ ...prev, id: 0, api_key: '', password: '' }));
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  async function toggleSmsActive(gw: SmsGatewayAdminItem) {
    setMsg('');
    setErr('');
    await apiRequest('/api/admin/gateways/sms', {
      method: 'POST',
      body: JSON.stringify({
        id: gw.id,
        name: gw.name,
        provider_code: gw.provider_code,
        adapter_type: gw.adapter_type,
        api_variant: gw.api_variant,
        username: gw.username,
        sender_number: gw.sender_number,
        endpoint_url: gw.endpoint_url,
        is_default: gw.is_default,
        is_active: !gw.is_active,
      }),
    });
    await load();
  }

  async function testSmsConnection(gwId: number) {
    setMsg('');
    setErr('');
    setBusyKey(`conn:${gwId}`);
    try {
      const res = await apiRequest<{ ok: boolean; message: string; numbers?: string[] }>(`/api/admin/gateways/sms/${gwId}/test-connection`, {
        method: 'POST',
      });
      if (res.numbers?.length) {
        setNumbersCache((prev) => ({ ...prev, [gwId]: res.numbers! }));
      }
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  async function fetchCredit(gwId: number) {
    setMsg('');
    setErr('');
    setBusyKey(`cred:${gwId}`);
    try {
      const res = await apiRequest<{ ok: boolean; message: string; chargeUrl?: string }>(`/api/admin/gateways/sms/${gwId}/credit`);
      setTestResultMeta(res.chargeUrl ? { chargeUrl: res.chargeUrl } : null);
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  async function fetchNumbers(gwId: number) {
    setMsg('');
    setErr('');
    setBusyKey(`num:${gwId}`);
    try {
      const res = await apiRequest<{ ok: boolean; numbers: string[]; message: string }>(`/api/admin/gateways/sms/${gwId}/numbers`);
      if (res.ok && res.numbers?.length) {
        setNumbersCache((prev) => ({ ...prev, [gwId]: res.numbers }));
        setMsg(res.message);
      } else {
        setErr(res.message);
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  async function sendTestSms() {
    setMsg('');
    setErr('');
    setTestResultMeta(null);
    setBusyKey('send_test');
    try {
      const res = await apiRequest<{ ok: boolean; message: string; retryAfterSeconds?: number; chargeUrl?: string }>(
        '/api/admin/gateways/sms/test',
        {
          method: 'POST',
          body: JSON.stringify({
            mobile: testMobile,
            gatewayId: testGatewayId || undefined,
            sendingType: testSendingType,
            patternCode: testPatternCode || undefined,
            testCode: testCodeValue,
          }),
        }
      );
      if (res.retryAfterSeconds || res.chargeUrl) {
        setTestResultMeta({ retryAfterSeconds: res.retryAfterSeconds, chargeUrl: res.chargeUrl });
      }
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  async function saveTemplate(tpl: any) {
    setMsg('');
    setErr('');
    await apiRequest(`/api/admin/sms-templates/${tpl.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        body: tpl.body,
        is_active: tpl.is_active,
        provider_pattern_code: tpl.provider_pattern_code || '',
      }),
    });
    setMsg(`الگوی پیامک «${tpl.title}» ذخیره شد.`);
  }

  async function savePatternMapping(eventKey: string, templateCode: string, paramNamesStr: string, isActive: boolean) {
    setMsg('');
    setErr('');
    const params = paramNamesStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await apiRequest('/api/admin/sms-patterns', {
      method: 'PUT',
      body: JSON.stringify({
        provider_code: selectedPatternProvider,
        event_key: eventKey,
        template_code: templateCode,
        param_names_json: params,
        is_active: isActive,
      }),
    });
    setMsg(`کد پترن رویداد ${eventKey} برای سرویس ${selectedPatternProvider} ذخیره شد.`);
    await load();
  }

  async function refreshDelivery(logId: number) {
    setMsg('');
    setErr('');
    setBusyKey(`dlv:${logId}`);
    try {
      const res = await apiRequest<{ ok: boolean; deliveryStatus: string; message: string }>(`/api/admin/sms/logs/${logId}/refresh-status`, {
        method: 'POST',
      });
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusyKey('');
    }
  }

  const isUserPassProvider = smsForm.provider_code === 'melipayamak' || smsForm.provider_code === 'farapayamak';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">مدیریت پنل‌های پیامکی (Tikama Connect)</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            پینو اس‌ام‌اس، کاوه‌نگار، فراز اس‌ام‌اس / IPPanel، SMS.ir، ملی‌پیامک و فراپیامک با پشتیبانی پترن OTP، استعلام اعتبار و سرشماره‌ها
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs">
          {[
            { id: 'providers', label: 'سرویس‌های پیامکی', icon: MessageSquare },
            { id: 'patterns', label: 'الگوها و کد پترن', icon: Settings2 },
            { id: 'logs', label: 'گزارش ارسال و تحویل', icon: RefreshCw },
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
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 space-y-1">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
          {testResultMeta?.retryAfterSeconds && (
            <div className="text-[11px] font-data">
              محدودیت نرخ ارسال (429): لطفاً {formatNumberFa(testResultMeta.retryAfterSeconds)} ثانیه صبر کنید.
            </div>
          )}
          {testResultMeta?.chargeUrl && (
            <div>
              <a
                href={testResultMeta.chargeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold"
              >
                شارژ فوری اعتبار حساب پیامکی
              </a>
            </div>
          )}
        </div>
      )}

      {subTab === 'providers' && (
        <div className="space-y-6">
          {/* Provider Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {smsGateways.map((gw) => {
              const cachedNums = numbersCache[gw.id] || [];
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
                          {gw.is_default && <span className="text-[11px] text-[var(--tikama-primary)]">(پیش‌فرض)</span>}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          کد: <span className="font-data">{gw.provider_code}</span>
                          {gw.api_variant && gw.api_variant !== 'default' ? ` · نسخه: ${gw.api_variant}` : ''}
                          {' · '}وضعیت: {gw.last_status || 'آماده پیکربندی'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleSmsActive(gw)}
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer ${
                          gw.is_active
                            ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                            : 'border-slate-300 dark:border-white/15 text-slate-500'
                        }`}
                      >
                        {gw.is_active ? 'فعال' : 'غیرفعال'}
                      </button>
                    </div>

                    <div className="text-[11px] font-data text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#090B14] rounded-xl p-3 border border-slate-200/70 dark:border-white/5 space-y-1">
                      <div className="flex justify-between">
                        <span>احراز هویت:</span>
                        <span className="text-slate-800 dark:text-slate-200">
                          {gw.provider_code === 'melipayamak' || gw.provider_code === 'farapayamak'
                            ? gw.username && gw.has_password
                              ? `نام کاربری: ${gw.username} (رمزنگاری‌شده)`
                              : 'نام کاربری / رمز وارد نشده'
                            : gw.has_api_key
                              ? gw.api_key_masked
                              : 'کلید API وارد نشده'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>شماره خط ارسال:</span>
                        <span className="text-slate-800 dark:text-slate-200">{gw.sender_number || '—'}</span>
                      </div>
                      {gw.last_credit_amount !== null && gw.last_credit_amount !== undefined && (
                        <div className="flex justify-between">
                          <span>اعتبار ذخیره‌شده:</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                            {formatNumberFa(gw.last_credit_amount)}
                          </span>
                        </div>
                      )}
                    </div>

                    {cachedNums.length > 0 && (
                      <div className="text-[11px] space-y-1">
                        <div className="text-slate-500">خطوط قابل انتخاب (کلیک برای ثبت در فرم):</div>
                        <div className="flex flex-wrap gap-1.5">
                          {cachedNums.map((num) => (
                            <button
                              key={num}
                              type="button"
                              onClick={() =>
                                setSmsForm((prev) => ({
                                  ...prev,
                                  id: gw.id,
                                  name: gw.name,
                                  provider_code: gw.provider_code,
                                  api_variant: gw.api_variant,
                                  username: gw.username || '',
                                  sender_number: num,
                                  endpoint_url: gw.endpoint_url || '',
                                  is_default: gw.is_default,
                                  is_active: gw.is_active,
                                }))
                              }
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 font-data text-[11px] hover:bg-slate-200 dark:hover:bg-white/20 cursor-pointer"
                            >
                              {num}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
                    <button
                      type="button"
                      disabled={busyKey === `conn:${gw.id}`}
                      onClick={() => testSmsConnection(gw.id)}
                      className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyKey === `conn:${gw.id}` ? 'animate-spin' : ''}`} />
                      <span>تست اتصال</span>
                    </button>
                    {gw.capabilities?.supportsCredit && (
                      <button
                        type="button"
                        disabled={busyKey === `cred:${gw.id}`}
                        onClick={() => fetchCredit(gw.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1"
                      >
                        <Coins className="w-3.5 h-3.5" />
                        <span>استعلام اعتبار</span>
                      </button>
                    )}
                    {gw.capabilities?.supportsNumbers && (
                      <button
                        type="button"
                        disabled={busyKey === `num:${gw.id}`}
                        onClick={() => fetchNumbers(gw.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1"
                      >
                        <Hash className="w-3.5 h-3.5" />
                        <span>سرشماره‌ها</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSmsForm({
                          id: gw.id,
                          name: gw.name,
                          provider_code: gw.provider_code,
                          adapter_type: gw.adapter_type,
                          api_variant: gw.api_variant || 'default',
                          api_key: '',
                          username: gw.username || '',
                          password: '',
                          sender_number: gw.sender_number || '',
                          endpoint_url: gw.endpoint_url || '',
                          is_default: gw.is_default,
                          is_active: gw.is_active,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer mr-auto"
                    >
                      ویرایش
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add / Edit SMS Provider Form */}
          <form onSubmit={saveSmsGateway} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {smsForm.id ? `ویرایش سرویس «${smsForm.name}»` : 'پیکربندی یا افزودن پنل پیامکی'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
              <div className="space-y-1">
                <label className="text-slate-500 font-medium">نام نمایشی پنل</label>
                <input
                  required
                  value={smsForm.name}
                  onChange={(e) => setSmsForm({ ...smsForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-500 font-medium">ارائه‌دهنده پیامک</label>
                <select
                  value={smsForm.provider_code}
                  onChange={(e) => selectProvider(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                >
                  <option value="pino">پینو اس‌ام‌اس (Pino SMS)</option>
                  <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                  <option value="ippanel">فراز اس‌ام‌اس / IPPanel</option>
                  <option value="smsir">SMS.ir (v1)</option>
                  <option value="melipayamak">ملی‌پیامک (MeliPayamak)</option>
                  <option value="farapayamak">فراپیامک (FaraPayamak)</option>
                  <option value="wp_sms_bridge">پل وردپرس (WP Bridge)</option>
                </select>
              </div>
              {smsForm.provider_code === 'ippanel' ? (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">نسخه API فراز / IPPanel</label>
                  <select
                    value={smsForm.api_variant}
                    onChange={(e) =>
                      setSmsForm({
                        ...smsForm,
                        api_variant: e.target.value,
                        endpoint_url:
                          e.target.value === 'legacy'
                            ? 'https://api2.ippanel.com/api/v1'
                            : 'https://edge.ippanel.com/v1/api',
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  >
                    <option value="edge">Edge API جدید (edge.ippanel.com)</option>
                    <option value="legacy">Legacy API v1 (api2.ippanel.com)</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">سرشماره ارسال (خط اختصاصی/عمومی)</label>
                  <input
                    dir="ltr"
                    placeholder="مثلاً 3000505 یا 10008663"
                    value={smsForm.sender_number}
                    onChange={(e) => setSmsForm({ ...smsForm, sender_number: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              {isUserPassProvider ? (
                <>
                  <div className="space-y-1">
                    <label className="text-slate-500 font-medium">نام کاربری پنل</label>
                    <input
                      dir="ltr"
                      value={smsForm.username}
                      onChange={(e) => setSmsForm({ ...smsForm, username: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-500 font-medium">رمز عبور پنل (یا کلید وب‌سرویس)</label>
                    <input
                      dir="ltr"
                      type="password"
                      placeholder={smsForm.id ? 'برای تغییر مقدار جدید وارد کنید' : 'Password'}
                      value={smsForm.password}
                      onChange={(e) => setSmsForm({ ...smsForm, password: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">API Key / Bearer Token</label>
                  <input
                    dir="ltr"
                    type="password"
                    placeholder={smsForm.id ? 'برای تغییر کلید جدید وارد کنید' : 'کلید API (ذخیره رمزنگاری‌شده)'}
                    value={smsForm.api_key}
                    onChange={(e) => setSmsForm({ ...smsForm, api_key: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              {smsForm.provider_code === 'ippanel' && (
                <div className="space-y-1">
                  <label className="text-slate-500 font-medium">سرشماره ارسال</label>
                  <input
                    dir="ltr"
                    placeholder="+983000505"
                    value={smsForm.sender_number}
                    onChange={(e) => setSmsForm({ ...smsForm, sender_number: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              )}

              <div className="space-y-1 md:col-span-2">
                <label className="text-slate-500 font-medium">نشانی Endpoint (HTTPS)</label>
                <input
                  dir="ltr"
                  value={smsForm.endpoint_url}
                  onChange={(e) => setSmsForm({ ...smsForm, endpoint_url: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs pt-2 border-t border-slate-100 dark:border-white/5">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsForm.is_active}
                  onChange={(e) => setSmsForm({ ...smsForm, is_active: e.target.checked })}
                />
                <span>پنل فعال باشد</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsForm.is_default}
                  onChange={(e) => setSmsForm({ ...smsForm, is_default: e.target.checked })}
                />
                <span>تنظیم به‌عنوان پنل پیش‌فرض</span>
              </label>
              <button
                type="submit"
                disabled={busyKey === 'save_sms'}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'save_sms' ? 'در حال ذخیره...' : 'ذخیره تنظیمات پنل'}
              </button>
            </div>
          </form>

          {/* Test SMS Dispatch Widget */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">ارسال پیامک آزمایشی (وب‌سرویس یا پترن OTP)</h3>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
              <select
                value={testGatewayId}
                onChange={(e) => setTestGatewayId(Number(e.target.value))}
                className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
              >
                <option value={0}>پنل پیش‌فرض فعال</option>
                {smsGateways.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                value={testSendingType}
                onChange={(e) => setTestSendingType(e.target.value as 'webservice' | 'pattern')}
                className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
              >
                <option value="webservice">متنی وب‌سرویس (خط اختصاصی)</option>
                <option value="pattern">ارسال سریع با پترن / الگو (OTP)</option>
              </select>
              <input
                dir="ltr"
                value={testMobile}
                onChange={(e) => setTestMobile(e.target.value)}
                placeholder="09123456789"
                className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
              {testSendingType === 'pattern' ? (
                <input
                  dir="ltr"
                  value={testPatternCode}
                  onChange={(e) => setTestPatternCode(e.target.value)}
                  placeholder="کد/نام پترن (اختیاری)"
                  className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                />
              ) : (
                <input
                  dir="ltr"
                  value={testCodeValue}
                  onChange={(e) => setTestCodeValue(e.target.value)}
                  placeholder="کد نمونه (123456)"
                  className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                />
              )}
              <button
                type="button"
                disabled={busyKey === 'send_test'}
                onClick={sendTestSms}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{busyKey === 'send_test' ? 'در حال ارسال...' : 'ارسال تست'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'patterns' && (
        <div className="space-y-6">
          {/* Event Text Templates */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">الگوهای متن پیامک بر اساس رویداد</h3>
            <div className="space-y-3">
              {smsTemplates.map((tpl) => (
                <div key={tpl.id} className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{tpl.title}</span>
                      <span className="font-data text-slate-400 mr-2">({tpl.event_key})</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(tpl.is_active)}
                        onChange={(e) => {
                          const next = smsTemplates.map((item) =>
                            item.id === tpl.id ? { ...item, is_active: e.target.checked ? 1 : 0 } : item
                          );
                          setSmsTemplates(next);
                        }}
                      />
                      <span>فعال</span>
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    value={tpl.body}
                    onChange={(e) => {
                      const next = smsTemplates.map((item) => (item.id === tpl.id ? { ...item, body: e.target.value } : item));
                      setSmsTemplates(next);
                    }}
                    className="w-full p-2.5 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      dir="ltr"
                      placeholder="کد پترن پیش‌فرض (اختیاری)"
                      value={tpl.provider_pattern_code || ''}
                      onChange={(e) => {
                        const next = smsTemplates.map((item) =>
                          item.id === tpl.id ? { ...item, provider_pattern_code: e.target.value } : item
                        );
                        setSmsTemplates(next);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 font-data"
                    />
                    <button
                      type="button"
                      onClick={() => saveTemplate(tpl)}
                      className="px-3.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-200/50 dark:hover:bg-white/10 cursor-pointer"
                    >
                      ذخیره الگو
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Per-Provider Pattern Code Mapping Table */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">نگاشت کد پترن اختصاصی برای هر سرویس‌دهنده</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  کد قالب ثبت‌شده در پنل سرویس‌دهنده را برای ارسال سریع بدون نیاز به متن وب‌سرویس وارد کنید.
                </p>
              </div>
              <select
                value={selectedPatternProvider}
                onChange={(e) => setSelectedPatternProvider(e.target.value)}
                className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
              >
                <option value="pino">پینو اس‌ام‌اس (Pino)</option>
                <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                <option value="ippanel">فراز / IPPanel</option>
                <option value="smsir">SMS.ir</option>
                <option value="melipayamak">ملی‌پیامک (BodyId)</option>
                <option value="farapayamak">فراپیامک (BodyId)</option>
              </select>
            </div>

            <div className="space-y-2.5">
              {smsTemplates.map((tpl) => {
                const matched = smsPatterns.find(
                  (p) => p.provider_code === selectedPatternProvider && p.event_key === tpl.event_key
                );
                const parsedParams = (() => {
                  try {
                    const arr = JSON.parse(matched?.param_names_json || '[]');
                    return Array.isArray(arr) ? arr.join(', ') : '';
                  } catch {
                    return '';
                  }
                })();
                return (
                  <PatternMappingRow
                    key={`${selectedPatternProvider}:${tpl.event_key}`}
                    eventKey={tpl.event_key}
                    eventTitle={tpl.title}
                    initialCode={matched?.template_code || ''}
                    initialParams={parsedParams}
                    initialActive={matched ? Boolean(matched.is_active) : true}
                    onSave={savePatternMapping}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'logs' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">گزارش پیامک‌های ارسالی و استعلام وضعیت تحویل</h3>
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
                  <th className="py-2.5 px-3">شماره گیرنده</th>
                  <th className="py-2.5 px-3">رویداد / نوع</th>
                  <th className="py-2.5 px-3">سرویس‌دهنده</th>
                  <th className="py-2.5 px-3">وضعیت / پاسخ</th>
                  <th className="py-2.5 px-3">زمان</th>
                  <th className="py-2.5 px-3">تحویل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {smsLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-3 font-data">{l.recipient_mobile}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-data">{l.event_key}</div>
                      <div className="text-[11px] text-slate-400">
                        {l.sending_type === 'pattern' ? `پترن: ${l.pattern_code || '—'}` : 'وب‌سرویس'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">{l.gateway_name || 'صف داخلی'}</td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div
                        className={`font-semibold ${
                          l.status === 'sent'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : l.status === 'failed'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {l.status === 'sent' ? 'ارسال‌شده' : l.status === 'failed' ? 'ناموفق' : 'در صف'}
                        {l.delivery_status ? ` · ${l.delivery_status}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate" title={l.provider_response}>
                        {l.provider_response}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{formatJalaliFromIso(l.created_at)}</td>
                    <td className="py-2.5 px-3">
                      {l.gateway_id && (l.provider_message_id || l.bulk_id) ? (
                        <button
                          type="button"
                          disabled={busyKey === `dlv:${l.id}`}
                          onClick={() => refreshDelivery(l.id)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 text-[11px] cursor-pointer"
                        >
                          استعلام
                        </button>
                      ) : (
                        <span className="text-slate-400 text-[11px]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {smsLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      هنوز پیامکی ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

const PatternMappingRow: React.FC<{
  eventKey: string;
  eventTitle: string;
  initialCode: string;
  initialParams: string;
  initialActive: boolean;
  onSave: (eventKey: string, code: string, params: string, isActive: boolean) => Promise<void>;
}> = ({ eventKey, eventTitle, initialCode, initialParams, initialActive, onSave }) => {
  const [code, setCode] = useState(initialCode);
  const [params, setParams] = useState(initialParams);
  const [active, setActive] = useState(initialActive);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCode(initialCode);
    setParams(initialParams);
    setActive(initialActive);
  }, [initialCode, initialParams, initialActive]);

  return (
    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
      <div className="md:col-span-3">
        <div className="font-semibold text-slate-800 dark:text-slate-100">{eventTitle}</div>
        <div className="font-data text-[11px] text-slate-400">{eventKey}</div>
      </div>
      <div className="md:col-span-3">
        <input
          dir="ltr"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="کد پترن / Template ID"
          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 font-data"
        />
      </div>
      <div className="md:col-span-3">
        <input
          dir="ltr"
          value={params}
          onChange={(e) => setParams(e.target.value)}
          placeholder="متغیرها با ویرگول (مثلاً otp_code)"
          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 font-data"
        />
      </div>
      <div className="md:col-span-3 flex items-center justify-end gap-2">
        <label className="inline-flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>فعال</span>
        </label>
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(eventKey, code, params, active);
            } finally {
              setSaving(false);
            }
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 hover:bg-slate-200/50 dark:hover:bg-white/10 cursor-pointer"
        >
          {saving ? '...' : 'ثبت'}
        </button>
      </div>
    </div>
  );
};
