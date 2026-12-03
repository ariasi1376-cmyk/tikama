import { CheckCircle2, CreditCard, MessageSquare, Plug, RefreshCw, Send, Shield, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatToman } from '../../lib/api';

export const AdminIntegrationsCenter: React.FC = () => {
  const [subTab, setSubTab] = useState<'payment' | 'sms' | 'wp_bridge'>('payment');
  const [data, setData] = useState<{
    paymentGateways: any[];
    smsGateways: any[];
    smsTemplates: any[];
    smsLogs: any[];
    paymentTx: any[];
    wpBridge: any;
  }>({ paymentGateways: [], smsGateways: [], smsTemplates: [], smsLogs: [], paymentTx: [], wpBridge: {} });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // New / Edit Payment Gateway
  const [pgForm, setPgForm] = useState({
    id: 0,
    name: '',
    provider_code: 'zarinpal',
    adapter_type: 'direct_api',
    merchant_id: '',
    api_key: '',
    terminal_id: '',
    callback_url: '/api/payments/callback/zarinpal',
    endpoint_url: 'https://payment.zarinpal.com/pg/v4/payment/request.json',
    is_default: false,
    is_active: true,
  });

  // New / Edit SMS Gateway
  const [smsForm, setSmsForm] = useState({
    id: 0,
    name: '',
    provider_code: 'kavenegar',
    adapter_type: 'direct_api',
    api_key: '',
    username: '',
    sender_number: '',
    endpoint_url: 'https://api.kavenegar.com/v1',
    is_default: false,
    is_active: true,
  });
  const [testMobile, setTestMobile] = useState('09123456789');

  // WP Bridge Form
  const [wpForm, setWpForm] = useState({
    is_enabled: false,
    bridge_url: '',
    api_key: '',
    signing_secret: '',
  });

  async function load() {
    const res = await apiRequest<any>('/api/admin/integrations');
    setData(res);
    setWpForm({
      is_enabled: Boolean(res.wpBridge?.is_enabled),
      bridge_url: res.wpBridge?.bridge_url || '',
      api_key: '',
      signing_secret: '',
    });
  }

  useEffect(() => {
    load();
  }, []);

  async function savePaymentGateway(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/gateways/payment', { method: 'POST', body: JSON.stringify(pgForm) });
      setMsg('تنظیمات درگاه پرداخت با رمزنگاری امن کلیدها ذخیره شد.');
      setPgForm({ ...pgForm, id: 0, name: '', merchant_id: '', api_key: '' });
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function testPaymentGateway(id: number) {
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(`/api/admin/gateways/payment/${id}/test`, { method: 'POST' });
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function deletePaymentGateway(id: number) {
    await apiRequest(`/api/admin/gateways/payment/${id}`, { method: 'DELETE' });
    load();
  }

  async function saveSmsGateway(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/gateways/sms', { method: 'POST', body: JSON.stringify(smsForm) });
      setMsg('پنل پیامکی ذخیره شد.');
      setSmsForm({ ...smsForm, id: 0, name: '', api_key: '' });
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function sendTestSms() {
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/gateways/sms/test', {
        method: 'POST',
        body: JSON.stringify({ mobile: testMobile }),
      });
      setMsg(res.message);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function saveSmsTemplate(tpl: any) {
    await apiRequest(`/api/admin/sms-templates/${tpl.id}`, {
      method: 'PUT',
      body: JSON.stringify({ body: tpl.body, is_active: tpl.is_active }),
    });
    setMsg(`الگوی پیامک «${tpl.title}» ذخیره شد.`);
  }

  async function saveWpBridge(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/wp-bridge', {
        method: 'PUT',
        body: JSON.stringify(wpForm),
      });
      setMsg('تنظیمات پل ایزوله وردپرس (WordPress Integration Bridge) ذخیره شد.');
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">مرکز اتصالات، درگاه پرداخت و پیامک</h2>
          <p className="text-xs text-slate-500 mt-1">
            معماری آداپتور مستقل (Direct API) به همراه پل ایزوله و اختیاری وردپرس با امضای دیجیتال HMAC
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs">
          {[
            { id: 'payment', label: 'درگاه‌های پرداخت', icon: CreditCard },
            { id: 'sms', label: 'تنظیمات پیامک', icon: MessageSquare },
            { id: 'wp_bridge', label: 'پل ایزوله وردپرس', icon: Plug },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => { setSubTab(t.id as any); setMsg(''); setErr(''); }}
              className={`px-3.5 py-2 rounded-lg font-medium transition cursor-pointer whitespace-nowrap ${
                subTab === t.id ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">{err}</div>}

      {/* PAYMENT GATEWAY MANAGER */}
      {subTab === 'payment' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.paymentGateways.map((gw) => (
              <div key={gw.id} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">{gw.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      نوع آداپتور: {gw.adapter_type === 'wp_bridge' ? 'پل وردپرس ایزوله' : 'API مستقیم'} · وضعیت: {gw.last_status}
                    </div>
                  </div>
                  <span className={`text-xs font-semibold ${gw.is_active ? 'text-emerald-500' : 'text-slate-400'}`}>
                    {gw.is_default ? 'پیش‌فرض · ' : ''}{gw.is_active ? 'فعال' : 'غیرفعال'}
                  </span>
                </div>
                <div className="text-[11px] font-data text-slate-400 space-y-0.5">
                  <div>Merchant ID: {gw.merchant_id || 'تنظیم نشده'}</div>
                  <div>API Key: {gw.has_api_key ? gw.api_key_masked : 'وارد نشده'}</div>
                  <div>Callback: {gw.callback_url || '/api/payments/callback'}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    onClick={() => testPaymentGateway(gw.id)}
                    className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> تست اتصال
                  </button>
                  <button
                    onClick={() =>
                      setPgForm({
                        id: gw.id,
                        name: gw.name,
                        provider_code: gw.provider_code,
                        adapter_type: gw.adapter_type,
                        merchant_id: gw.merchant_id || '',
                        api_key: '',
                        terminal_id: gw.terminal_id || '',
                        callback_url: gw.callback_url || '',
                        endpoint_url: gw.endpoint_url || '',
                        is_default: Boolean(gw.is_default),
                        is_active: Boolean(gw.is_active),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    ویرایش تنظیمات
                  </button>
                  <button
                    onClick={() => deletePaymentGateway(gw.id)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={savePaymentGateway} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {pgForm.id ? 'ویرایش درگاه پرداخت' : 'افزودن اتصال درگاه پرداخت جدید'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <input required placeholder="نام نمایشی درگاه" value={pgForm.name} onChange={(e) => setPgForm({ ...pgForm, name: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
              <select value={pgForm.provider_code} onChange={(e) => setPgForm({ ...pgForm, provider_code: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <option value="zarinpal">زرین‌پال (ZarinPal)</option>
                <option value="behpardakht">به‌پرداخت ملت</option>
                <option value="idpay">آیدی‌پی (IDPay)</option>
                <option value="saman">سپ / سامان</option>
                <option value="zibal">زیبال</option>
                <option value="wp_payment_bridge">افزونه وردپرسی (از طریق WP Bridge)</option>
              </select>
              <select value={pgForm.adapter_type} onChange={(e) => setPgForm({ ...pgForm, adapter_type: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <option value="direct_api">اتصال مستقیم API / SDK رسمی</option>
                <option value="wp_bridge">اتصال از طریق WordPress Bridge</option>
              </select>
              <input dir="ltr" placeholder="Merchant ID" value={pgForm.merchant_id} onChange={(e) => setPgForm({ ...pgForm, merchant_id: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
              <input dir="ltr" type="password" placeholder="API Key (رمزنگاری AES-256 در سرور)" value={pgForm.api_key} onChange={(e) => setPgForm({ ...pgForm, api_key: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
              <input dir="ltr" placeholder="Endpoint URL (HTTPS)" value={pgForm.endpoint_url} onChange={(e) => setPgForm({ ...pgForm, endpoint_url: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
            </div>
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={pgForm.is_active} onChange={(e) => setPgForm({ ...pgForm, is_active: e.target.checked })} />
                <span>درگاه فعال باشد</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={pgForm.is_default} onChange={(e) => setPgForm({ ...pgForm, is_default: e.target.checked })} />
                <span>انتخاب به‌عنوان درگاه پیش‌فرض</span>
              </label>
              <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer">
                ذخیره تنظیمات درگاه
              </button>
            </div>
          </form>

          {/* Recent Payment Transactions */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">تراکنش‌ها و خطاهای درگاه پرداخت</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">سفارش</th>
                    <th className="py-2.5 px-3">درگاه</th>
                    <th className="py-2.5 px-3">مبلغ</th>
                    <th className="py-2.5 px-3">کد پیگیری</th>
                    <th className="py-2.5 px-3">وضعیت / خطا</th>
                    <th className="py-2.5 px-3">زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {data.paymentTx.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-3 font-data">{tx.order_number}</td>
                      <td className="py-2.5 px-3">{tx.gateway_name || 'پیش‌فرض'}</td>
                      <td className="py-2.5 px-3 tabular-nums">{formatToman(tx.amount_toman)}</td>
                      <td className="py-2.5 px-3 font-data">{tx.ref_id || tx.authority}</td>
                      <td className="py-2.5 px-3">{tx.status === 'verified' ? 'تأییدشده' : tx.error_message || tx.status}</td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-500">{formatJalaliFromIso(tx.created_at)}</td>
                    </tr>
                  ))}
                  {data.paymentTx.length === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-500">هنوز تراکنشی ثبت نشده است.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SMS GATEWAY MANAGER */}
      {subTab === 'sms' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.smsGateways.map((gw) => (
              <div key={gw.id} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-2">
                <div className="flex justify-between">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">{gw.name}</span>
                  <span className={`text-xs ${gw.is_active ? 'text-emerald-500' : 'text-slate-400'}`}>
                    {gw.is_default ? 'پیش‌فرض · ' : ''}{gw.is_active ? 'فعال' : 'غیرفعال'}
                  </span>
                </div>
                <div className="text-xs text-slate-500 font-data">
                  خط ارسال: {gw.sender_number || 'تعریف‌نشده'} · API Key: {gw.has_api_key ? gw.api_key_masked : 'تنظیم‌نشده'}
                </div>
                <button
                  onClick={() =>
                    setSmsForm({
                      id: gw.id,
                      name: gw.name,
                      provider_code: gw.provider_code,
                      adapter_type: gw.adapter_type,
                      api_key: '',
                      username: gw.username || '',
                      sender_number: gw.sender_number || '',
                      endpoint_url: gw.endpoint_url || '',
                      is_default: Boolean(gw.is_default),
                      is_active: Boolean(gw.is_active),
                    })
                  }
                  className="mt-1 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 cursor-pointer"
                >
                  پیکربندی کلید و خط ارسال
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form onSubmit={saveSmsGateway} className="lg:col-span-8 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">افزودن / ویرایش پنل پیامکی</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input required placeholder="نام پنل (مثلاً کاوه‌نگار)" value={smsForm.name} onChange={(e) => setSmsForm({ ...smsForm, name: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
                <select value={smsForm.provider_code} onChange={(e) => setSmsForm({ ...smsForm, provider_code: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                  <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                  <option value="melipayamak">ملی‌پیامک (MeliPayamak)</option>
                  <option value="ippanel">فراز اس‌ام‌اس / IPPanel</option>
                  <option value="wp_sms_bridge">افزونه پیامکی وردپرس (WP Bridge)</option>
                </select>
                <input dir="ltr" type="password" placeholder="API Key" value={smsForm.api_key} onChange={(e) => setSmsForm({ ...smsForm, api_key: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
                <input dir="ltr" placeholder="شماره خط ارسال (مثلاً 10008663)" value={smsForm.sender_number} onChange={(e) => setSmsForm({ ...smsForm, sender_number: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
              </div>
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={smsForm.is_active} onChange={(e) => setSmsForm({ ...smsForm, is_active: e.target.checked })} /> فعال</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={smsForm.is_default} onChange={(e) => setSmsForm({ ...smsForm, is_default: e.target.checked })} /> پیش‌فرض</label>
                <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-4 py-2 rounded-xl text-white font-semibold cursor-pointer">ذخیره پنل پیامک</button>
              </div>
            </form>

            <div className="lg:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">ارسال پیامک آزمایشی</h3>
              <input dir="ltr" value={testMobile} onChange={(e) => setTestMobile(e.target.value)} placeholder="09123456789" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
              <button onClick={sendTestSms} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
                <Send className="w-3.5 h-3.5" /> ارسال تست و ثبت گزارش
              </button>
            </div>
          </div>

          {/* Dynamic SMS Templates */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">الگوهای پیامک خودکار (با متغیرهای پویا)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.smsTemplates.map((tpl, idx) => (
                <div key={tpl.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">{tpl.title}</span>
                    <span className="font-data text-slate-400">{tpl.event_key}</span>
                  </div>
                  <textarea
                    rows={2}
                    value={tpl.body}
                    onChange={(e) => {
                      const next = [...data.smsTemplates];
                      next[idx] = { ...tpl, body: e.target.value };
                      setData({ ...data, smsTemplates: next });
                    }}
                    className="w-full p-2.5 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-xs"
                  />
                  <button
                    onClick={() => saveSmsTemplate(data.smsTemplates[idx])}
                    className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-slate-900 dark:bg-white/10 text-white cursor-pointer"
                  >
                    ذخیره الگو
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* SMS Logs */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">گزارش پیامک‌های ارسال‌شده ({data.smsLogs.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
                  <tr>
                    <th className="py-2 px-3">گیرنده</th>
                    <th className="py-2 px-3">رویداد</th>
                    <th className="py-2 px-3">متن پیامک</th>
                    <th className="py-2 px-3">وضعیت</th>
                    <th className="py-2 px-3">زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {data.smsLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-data">{l.recipient_mobile}</td>
                      <td className="py-2 px-3 font-data text-slate-400">{l.event_key}</td>
                      <td className="py-2 px-3 max-w-md truncate">{l.message_body}</td>
                      <td className="py-2 px-3">{l.status}</td>
                      <td className="py-2 px-3 tabular-nums text-slate-500">{formatJalaliFromIso(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* WORDPRESS INTEGRATION BRIDGE (OPTIONAL & ISOLATED) */}
      {subTab === 'wp_bridge' && (
        <form onSubmit={saveWpBridge} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-sky-700 dark:text-sky-300">
            <Shield className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">معماری ایزوله WordPress Integration Bridge (اختیاری)</div>
              <p className="leading-6">
                هسته تیکاما کاملاً مستقل از وردپرس است. این پل اختیاری صرفاً برای اجرای افزونه‌های پرداخت یا پیامک وردپرس روی یک نصب کوچک و ایزوله طراحی شده است؛ ارتباط از طریق HTTPS، کلید API اختصاصی و امضای HMAC-SHA256 برقرار شده و هیچ افزونه‌ای به دیتابیس اصلی تیکاما دسترسی ندارد. فایل افزونه <code className="font-data">wordpress-bridge/tikama-bridge.php</code> در بسته cPanel موجود است.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={wpForm.is_enabled}
              onChange={(e) => setWpForm({ ...wpForm, is_enabled: e.target.checked })}
            />
            <span>فعال‌سازی پل ایزوله وردپرس</span>
          </label>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <label className="text-slate-500">آدرس HTTPS محیط ایزوله وردپرس</label>
              <input
                dir="ltr"
                value={wpForm.bridge_url}
                onChange={(e) => setWpForm({ ...wpForm, bridge_url: e.target.value })}
                placeholder="https://bridge.tikama.ir/wp-json/tikama-bridge/v1"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
            </div>
            <div className="space-y-1">
              <label className="text-slate-500">API Key اختصاصی Bridge {data.wpBridge?.has_api_key ? '(ثبت‌شده)' : ''}</label>
              <input
                dir="ltr"
                type="password"
                value={wpForm.api_key}
                onChange={(e) => setWpForm({ ...wpForm, api_key: e.target.value })}
                placeholder="برای تغییر، کلید جدید وارد کنید"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
            </div>
            <div className="space-y-1">
              <label className="text-slate-500">HMAC Signing Secret {data.wpBridge?.has_signing_secret ? '(ثبت‌شده)' : ''}</label>
              <input
                dir="ltr"
                type="password"
                value={wpForm.signing_secret}
                onChange={(e) => setWpForm({ ...wpForm, signing_secret: e.target.value })}
                placeholder="کلید امضای دیجیتال درخواست‌ها"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
              />
            </div>
          </div>

          <button
            type="submit"
            style={{ backgroundColor: 'var(--tikama-button)' }}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>ذخیره پیکربندی WordPress Bridge</span>
          </button>
        </form>
      )}
    </div>
  );
};
