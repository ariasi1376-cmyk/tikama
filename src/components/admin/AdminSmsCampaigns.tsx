import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  MessageSquare,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa } from '../../lib/api';
import type { EventItem, SmsCampaignItem, SmsCampaignRecipientItem, SmsGatewayAdminItem, SmsProviderPatternItem } from '../../types/tikama';

interface AdminSmsCampaignsProps {
  events: EventItem[];
}

function calcClientSmsStats(text: string) {
  const gsm7 =
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1BÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
  const gsmExt = '^{}\\[~]|€';
  let isUnicode = false;
  let units = 0;
  for (const ch of text) {
    if (gsm7.includes(ch)) units += 1;
    else if (gsmExt.includes(ch)) units += 2;
    else {
      isUnicode = true;
      break;
    }
  }
  const charCount = isUnicode ? Array.from(text).length : units;
  const single = isUnicode ? 70 : 160;
  const multi = isUnicode ? 67 : 153;
  const segments = charCount === 0 ? 0 : charCount <= single ? 1 : Math.ceil(charCount / multi);
  return { isUnicode, charCount, single, multi, segments };
}

function campaignStatusLabel(status: SmsCampaignItem['status']): { label: string; border: string } {
  switch (status) {
    case 'queued':
      return { label: 'در صف ارسال', border: 'border-amber-500 text-amber-600 dark:text-amber-300' };
    case 'running':
      return { label: 'در حال ارسال', border: 'border-sky-500 text-sky-600 dark:text-sky-300' };
    case 'paused_rate_limit':
      return { label: 'توقف موقت (محدودیت نرخ)', border: 'border-amber-500 text-amber-600 dark:text-amber-300' };
    case 'paused_credit':
      return { label: 'متوقف (کمبود اعتبار)', border: 'border-rose-500 text-rose-600 dark:text-rose-400' };
    case 'completed':
      return { label: 'تکمیل شده', border: 'border-emerald-500 text-emerald-700 dark:text-emerald-300' };
    case 'failed':
      return { label: 'ناموفق', border: 'border-rose-500 text-rose-600 dark:text-rose-400' };
    case 'cancelled':
      return { label: 'لغوشده', border: 'border-slate-400 text-slate-500' };
    default:
      return { label: status, border: 'border-slate-400 text-slate-500' };
  }
}

export const AdminSmsCampaigns: React.FC<AdminSmsCampaignsProps> = ({ events }) => {
  const [subTab, setSubTab] = useState<'compose' | 'reports'>('compose');
  const [gateways, setGateways] = useState<SmsGatewayAdminItem[]>([]);
  const [patterns, setPatterns] = useState<SmsProviderPatternItem[]>([]);
  const [campaigns, setCampaigns] = useState<SmsCampaignItem[]>([]);

  // Composer State
  const [selectedEventId, setSelectedEventId] = useState<number>(events[0]?.id || 0);
  const [targetMode, setTargetMode] = useState<'all_event' | 'selected_sessions'>('all_event');
  const [selectedSessionIds, setSelectedSessionIds] = useState<number[]>([]);
  const [respectConsent, setRespectConsent] = useState(true);

  const [gatewayId, setGatewayId] = useState<number>(0);
  const [sendingType, setSendingType] = useState<'webservice' | 'pattern'>('webservice');
  const [patternCode, setPatternCode] = useState('');
  const [campaignTitle, setCampaignTitle] = useState('');
  const [messageBody, setMessageBody] = useState('');

  // Preview state
  const [previewData, setPreviewData] = useState<{
    eligibleCount: number;
    totalUniqueMatched: number;
    rawRecordsCount: number;
    skippedNoConsentCount: number;
    recipientsPreview: { contact_id: number; full_name: string; mobile: string }[];
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Test SMS
  const [testMobile, setTestMobile] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  // Final Confirmation Modal
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submittingCampaign, setSubmittingCampaign] = useState(false);

  // Report Detail Drawer/Modal
  const [detailModal, setDetailModal] = useState<{ campaign: SmsCampaignItem; recipients: SmsCampaignRecipientItem[] } | null>(null);
  const [refreshingDeliveryId, setRefreshingDeliveryId] = useState<number | null>(null);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const selectedEvent = useMemo(() => events.find((e) => e.id === Number(selectedEventId)), [events, selectedEventId]);
  const eventSessions = selectedEvent?.sessions || [];
  const smsStats = useMemo(() => calcClientSmsStats(messageBody), [messageBody]);

  useEffect(() => {
    if (!selectedEventId && events.length > 0) {
      setSelectedEventId(events[0].id);
    }
  }, [events, selectedEventId]);

  useEffect(() => {
    setSelectedSessionIds([]);
  }, [selectedEventId]);

  async function loadGatewaysAndCampaigns() {
    const [intRes, campRes] = await Promise.all([
      apiRequest<{ smsGateways: SmsGatewayAdminItem[]; smsPatterns: SmsProviderPatternItem[] }>('/api/admin/integrations'),
      apiRequest<{ campaigns: SmsCampaignItem[] }>('/api/admin/sms-campaigns'),
    ]);
    const gws = intRes.smsGateways || [];
    setGateways(gws);
    setPatterns(intRes.smsPatterns || []);
    setCampaigns(campRes.campaigns || []);
    if (!gatewayId && gws.length > 0) {
      const def = gws.find((g) => g.is_active && g.is_default) || gws.find((g) => g.is_active) || gws[0];
      if (def) setGatewayId(def.id);
    }
  }

  useEffect(() => {
    loadGatewaysAndCampaigns().catch((e: any) => setErr(e?.message || 'خطا در بارگذاری اطلاعات پنل پیامکی'));
  }, []);

  // Poll live campaign progress while any campaign is active in queue
  useEffect(() => {
    const hasActive = campaigns.some((c) => ['queued', 'running', 'paused_rate_limit'].includes(c.status));
    if (!hasActive) return;
    const t = setInterval(() => {
      apiRequest<{ campaigns: SmsCampaignItem[] }>('/api/admin/sms-campaigns')
        .then((res) => setCampaigns(res.campaigns || []))
        .catch(() => {});
      if (detailModal?.campaign?.id) {
        apiRequest<{ campaign: SmsCampaignItem; recipients: SmsCampaignRecipientItem[] }>(
          `/api/admin/sms-campaigns/${detailModal.campaign.id}`
        )
          .then((res) => setDetailModal(res))
          .catch(() => {});
      }
    }, 2500);
    return () => clearInterval(t);
  }, [campaigns, detailModal?.campaign?.id]);

  // Live recipient preview whenever event/sessions/consent change
  useEffect(() => {
    if (!selectedEventId) {
      setPreviewData(null);
      return;
    }
    if (targetMode === 'selected_sessions' && selectedSessionIds.length === 0) {
      setPreviewData({
        eligibleCount: 0,
        totalUniqueMatched: 0,
        rawRecordsCount: 0,
        skippedNoConsentCount: 0,
        recipientsPreview: [],
      });
      return;
    }
    setLoadingPreview(true);
    apiRequest<any>('/api/admin/sms-campaigns/preview', {
      method: 'POST',
      body: JSON.stringify({
        eventId: selectedEventId,
        sessionIds: targetMode === 'selected_sessions' ? selectedSessionIds : [],
        respectConsent,
        messageBody,
      }),
    })
      .then((res) => setPreviewData(res))
      .catch((e: any) => setErr(e?.message || 'خطا در محاسبه گیرندگان'))
      .finally(() => setLoadingPreview(false));
  }, [selectedEventId, targetMode, selectedSessionIds, respectConsent]);

  function toggleSession(id: number) {
    setSelectedSessionIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function insertPlaceholder(token: string) {
    setMessageBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
  }

  async function handleSendTestSms() {
    setErr('');
    setMsg('');
    setSendingTest(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/admin/sms-campaigns/test-send', {
        method: 'POST',
        body: JSON.stringify({
          mobile: testMobile,
          eventId: selectedEventId || null,
          sessionIds: targetMode === 'selected_sessions' ? selectedSessionIds : [],
          gatewayId: gatewayId || null,
          sendingType,
          patternCode,
          messageBody,
        }),
      });
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
    } catch (e: any) {
      setErr(e?.message || 'خطا در ارسال پیامک تست');
    } finally {
      setSendingTest(false);
    }
  }

  async function handleConfirmLaunchCampaign() {
    setErr('');
    setMsg('');
    setSubmittingCampaign(true);
    try {
      const res = await apiRequest<{ ok: boolean; campaign: SmsCampaignItem }>('/api/admin/sms-campaigns', {
        method: 'POST',
        body: JSON.stringify({
          title: campaignTitle.trim(),
          eventId: selectedEventId,
          sessionIds: targetMode === 'selected_sessions' ? selectedSessionIds : [],
          gatewayId: gatewayId || null,
          sendingType,
          patternCode,
          messageBody,
          respectConsent,
          confirmed: true,
        }),
      });
      setConfirmOpen(false);
      setMsg(`کمپین پیامکی با ${formatNumberFa(res.campaign.total_recipients)} مخاطب یکتا در صف ارسال پس‌زمینه قرار گرفت.`);
      setSubTab('reports');
      await loadGatewaysAndCampaigns();
    } catch (e: any) {
      setErr(e?.message || 'خطا در ثبت کمپین پیامکی');
    } finally {
      setSubmittingCampaign(false);
    }
  }

  async function handleControlCampaign(id: number, action: 'resume' | 'cancel') {
    setErr('');
    setMsg('');
    try {
      await apiRequest(`/api/admin/sms-campaigns/${id}/control`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setMsg(action === 'resume' ? 'ارسال کمپین از سر گرفته شد.' : 'کمپین پیامکی لغو شد.');
      await loadGatewaysAndCampaigns();
    } catch (e: any) {
      setErr(e?.message || 'خطا در کنترل کمپین');
    }
  }

  async function handleRefreshDelivery(id: number) {
    setRefreshingDeliveryId(id);
    setErr('');
    setMsg('');
    try {
      const res = await apiRequest<{ message: string; detail?: { campaign: SmsCampaignItem; recipients: SmsCampaignRecipientItem[] } }>(
        `/api/admin/sms-campaigns/${id}/refresh-delivery`,
        { method: 'POST' }
      );
      setMsg(res.message);
      if (res.detail && detailModal?.campaign?.id === id) {
        setDetailModal(res.detail);
      }
      await loadGatewaysAndCampaigns();
    } catch (e: any) {
      setErr(e?.message || 'خطا در استعلام وضعیت تحویل');
    } finally {
      setRefreshingDeliveryId(null);
    }
  }

  async function openCampaignDetail(id: number) {
    const res = await apiRequest<{ campaign: SmsCampaignItem; recipients: SmsCampaignRecipientItem[] }>(
      `/api/admin/sms-campaigns/${id}`
    );
    setDetailModal(res);
  }

  const activeGateway = gateways.find((g) => g.id === Number(gatewayId));
  const activeGatewaysOnly = gateways.filter((g) => g.is_active);
  const canSubmit =
    Boolean(selectedEventId) &&
    (previewData?.eligibleCount || 0) > 0 &&
    (sendingType === 'pattern' ? Boolean(patternCode.trim()) : Boolean(messageBody.trim()));

  return (
    <div className="space-y-5 text-xs">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Send className="w-5 h-5 text-[var(--tikama-primary)]" />
            <span>ارسال پیامک به مخاطبان رویداد و سانس</span>
          </h2>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            ارسال گروهی هوشمند بدون تکرار شماره، با صف غیرمسدودکننده، محاسبه‌گر تعداد پارت فارسی، ارسال تست، تایید نهایی و گزارش واقعی تحویل
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setSubTab('compose')}
            className={`px-4 py-2 rounded-lg font-bold transition cursor-pointer ${
              subTab === 'compose' ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
            }`}
          >
            ارسال پیامک جدید
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('reports');
              loadGatewaysAndCampaigns().catch(() => {});
            }}
            className={`px-4 py-2 rounded-lg font-bold transition cursor-pointer ${
              subTab === 'reports' ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
            }`}
          >
            گزارش کمپین‌ها ({formatNumberFa(campaigns.length)})
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold">
          {err}
        </div>
      )}

      {subTab === 'compose' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left / Main Composer (8 cols) */}
          <div className="xl:col-span-8 space-y-5">
            {/* Step 1: Event & Session Targeting */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="font-black text-sm text-slate-900 dark:text-white">۱. انتخاب رویداد و سانس‌های هدف</div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">رویداد</label>
                  <select
                    value={selectedEventId}
                    onChange={(e) => setSelectedEventId(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  >
                    <option value={0}>یک رویداد انتخاب کنید...</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title} ({ev.city})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">محدوده مخاطبان</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTargetMode('all_event')}
                      className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                        targetMode === 'all_event'
                          ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      همه مخاطبان رویداد
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetMode('selected_sessions')}
                      className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                        targetMode === 'selected_sessions'
                          ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      سانس‌های مشخص
                    </button>
                  </div>
                </div>
              </div>

              {targetMode === 'selected_sessions' && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                  <div className="text-[11px] font-bold text-slate-500">سانس یا سانس‌های موردنظر را انتخاب کنید:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                    {eventSessions.map((s) => {
                      const checked = selectedSessionIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer ${
                            checked
                              ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-slate-900 dark:text-white font-bold'
                              : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B14] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input type="checkbox" checked={checked} onChange={() => toggleSession(s.id)} />
                            <span className="truncate">{s.title}</span>
                          </span>
                          <span className="font-data text-[11px] text-slate-400 shrink-0" dir="ltr">
                            {s.jalali_date} {s.start_time}
                          </span>
                        </label>
                      );
                    })}
                    {eventSessions.length === 0 && (
                      <div className="text-slate-400">برای این رویداد سانسی ثبت نشده است.</div>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={respectConsent}
                  onChange={(e) => setRespectConsent(e.target.checked)}
                />
                <span>رعایت مجوز ارسال پیامک (عدم ارسال به شماره‌هایی که لغو اشتراک کرده‌اند)</span>
              </label>
            </div>

            {/* Step 2: Gateway, Message / Pattern Composer */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div className="font-black text-sm text-slate-900 dark:text-white">۲. تنظیم متن پیامک و پنل ارسال</div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">پنل پیامکی فعال</label>
                  <select
                    value={gatewayId}
                    onChange={(e) => setGatewayId(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  >
                    {activeGatewaysOnly.length === 0 && <option value={0}>هیچ پنل فعالی تنظیم نشده</option>}
                    {activeGatewaysOnly.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.sender_number || 'بدون سرشماره'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">عنوان داخلی کمپین (اختیاری)</label>
                  <input
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    placeholder="مثلاً: یادآوری سانس فردا یا اطلاع‌رسانی مهم"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="radio"
                    name="sendingType"
                    checked={sendingType === 'webservice'}
                    onChange={() => setSendingType('webservice')}
                  />
                  <span>ارسال متن دلخواه (وب‌سرویس)</span>
                </label>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="radio"
                    name="sendingType"
                    checked={sendingType === 'pattern'}
                    onChange={() => setSendingType('pattern')}
                  />
                  <span>ارسال با کد الگو / پترن پنل پیامکی</span>
                </label>
              </div>

              {sendingType === 'pattern' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                  <div>
                    <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">کد پترن ثبت‌شده در پنل *</label>
                    <input
                      dir="ltr"
                      value={patternCode}
                      onChange={(e) => setPatternCode(e.target.value)}
                      placeholder="مثلاً: 145890 یا pattern-code"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 font-data"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">انتخاب از پترن‌های ذخیره‌شده</label>
                    <select
                      onChange={(e) => {
                        if (e.target.value) setPatternCode(e.target.value);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 font-data"
                    >
                      <option value="">انتخاب کنید...</option>
                      {patterns
                        .filter((p) => p.template_code)
                        .map((p) => (
                          <option key={p.id} value={p.template_code}>
                            {p.provider_code} — {p.event_key} ({p.template_code})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-700 dark:text-slate-300">
                    {sendingType === 'pattern' ? 'متن توضیحی / یادداشت الگو' : 'متن پیامک *'}
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">درج متغیر:</span>
                    {[
                      { token: '{{first_name}}', label: 'نام' },
                      { token: '{{full_name}}', label: 'نام کامل' },
                      { token: '{{event_title}}', label: 'عنوان رویداد' },
                      { token: '{{session_title}}', label: 'سانس' },
                      { token: '{{session_date}}', label: 'تاریخ سانس' },
                    ].map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => insertPlaceholder(v.token)}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5 font-semibold cursor-pointer"
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={5}
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  placeholder="متن پیامک خود را اینجا بنویسید..."
                  className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white leading-6"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-data tabular-nums">
                  <span>
                    تعداد کاراکتر: <strong className="text-slate-900 dark:text-white">{formatNumberFa(smsStats.charCount)}</strong> · تعداد پارت پیامک:{' '}
                    <strong className="text-[var(--tikama-primary)]">{formatNumberFa(smsStats.segments)}</strong>
                  </span>
                  <span>
                    نوع رمزنگاری: {smsStats.isUnicode ? 'فارسی / یونیکد (۷۰ / ۶۷ کاراکتر)' : 'لاتین GSM-7 (۱۶۰ / ۱۵۳ کاراکتر)'}
                  </span>
                </div>
              </div>

              {/* Test SMS & Final Launch */}
              <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <input
                    dir="ltr"
                    value={testMobile}
                    onChange={(e) => setTestMobile(e.target.value)}
                    placeholder="09123456789"
                    className="w-40 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                  <button
                    type="button"
                    disabled={sendingTest || !testMobile.trim()}
                    onClick={handleSendTestSms}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 font-bold hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{sendingTest ? 'در حال ارسال...' : 'ارسال پیامک تست'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => setConfirmOpen(true)}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>بررسی نهایی و ارسال گروهی</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right / Audience Preview Panel (4 cols) */}
          <div className="xl:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--tikama-primary)]" />
                <span>پیش‌نمایش مخاطبان هدف</span>
              </h3>
              {loadingPreview && <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-400" />}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <div className="text-[11px] text-slate-500">گیرندگان یکتا (ارسال نهایی)</div>
                <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-data tabular-nums mt-1">
                  {formatNumberFa(previewData?.eligibleCount || 0)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <div className="text-[11px] text-slate-500">حذف‌شده (تکراری / بدون مجوز)</div>
                <div className="text-xl font-black text-slate-700 dark:text-slate-200 font-data tabular-nums mt-1">
                  {formatNumberFa(
                    Math.max(0, (previewData?.rawRecordsCount || 0) - (previewData?.totalUniqueMatched || 0)) +
                      (previewData?.skippedNoConsentCount || 0)
                  )}
                </div>
              </div>
            </div>

            {activeGateway && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-[11px] space-y-1">
                <div className="font-bold text-slate-800 dark:text-slate-200">پنل انتخاب‌شده: {activeGateway.name}</div>
                <div className="text-slate-500 font-data">
                  سرشماره: {activeGateway.sender_number || 'پیش‌فرض'} · وضعیت اعتبارنامه:{' '}
                  {activeGateway.has_required_credentials ? 'کامل' : 'ثبت‌نشده (صف داخلی)'}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500">
                لیست شماره‌های مقصد ({formatNumberFa(previewData?.recipientsPreview?.length || 0)} پیش‌نمایش):
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 border border-slate-200 dark:border-white/10 rounded-xl">
                {(previewData?.recipientsPreview || []).map((r) => (
                  <div key={r.contact_id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{r.full_name}</span>
                    <span className="font-data tabular-nums text-slate-500" dir="ltr">
                      {r.mobile}
                    </span>
                  </div>
                ))}
                {(previewData?.recipientsPreview || []).length === 0 && (
                  <div className="p-5 text-center text-slate-400">
                    {targetMode === 'selected_sessions' && selectedSessionIds.length === 0
                      ? 'حداقل یک سانس را انتخاب کنید.'
                      : 'مخاطبی برای این رویداد/سانس یافت نشد.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Campaign Reports & Delivery Status Tab */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          {campaigns.map((c) => {
            const st = campaignStatusLabel(c.status);
            return (
              <div
                key={c.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="font-black text-sm text-slate-900 dark:text-white">{c.title}</h3>
                      <span className={`pr-2 border-r-2 font-bold ${st.border}`}>{st.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-data">
                      رویداد: {c.event_title || '—'} · پنل: {c.gateway_name || 'پیش‌فرض'} · تاریخ ثبت: {formatJalaliFromIso(c.created_at)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRefreshDelivery(c.id)}
                      disabled={refreshingDeliveryId === c.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 font-semibold hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingDeliveryId === c.id ? 'animate-spin' : ''}`} />
                      <span>استعلام وضعیت تحویل</span>
                    </button>

                    {(c.status === 'paused_credit' || c.status === 'paused_rate_limit') && (
                      <button
                        type="button"
                        onClick={() => handleControlCampaign(c.id, 'resume')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>ادامه ارسال</span>
                      </button>
                    )}

                    {['queued', 'running', 'paused_rate_limit', 'paused_credit'].includes(c.status) && (
                      <button
                        type="button"
                        onClick={() => handleControlCampaign(c.id, 'cancel')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>لغو صف</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openCampaignDetail(c.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--tikama-primary)]/10 text-[var(--tikama-primary)] font-bold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>جزئیات گیرندگان</span>
                    </button>
                  </div>
                </div>

                {c.last_error && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span>{c.last_error}</span>
                    {c.charge_url && (
                      <a
                        href={c.charge_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold underline"
                      >
                        صفحه شارژ اعتبار پنل پیامکی
                      </a>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 font-data tabular-nums">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090B14]">
                    <div className="text-[11px] text-slate-400">کل مخاطبان</div>
                    <div className="font-black text-slate-900 dark:text-white mt-0.5">{formatNumberFa(c.total_recipients)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090B14]">
                    <div className="text-[11px] text-slate-400">در صف ارسال</div>
                    <div className="font-black text-amber-600 dark:text-amber-300 mt-0.5">{formatNumberFa(c.queued_count)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090B14]">
                    <div className="text-[11px] text-slate-400">ارسال‌شده</div>
                    <div className="font-black text-sky-600 dark:text-sky-300 mt-0.5">{formatNumberFa(c.sent_count)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090B14]">
                    <div className="text-[11px] text-slate-400">تحویل واقعی (Delivered)</div>
                    <div className="font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{formatNumberFa(c.delivered_count)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#090B14]">
                    <div className="text-[11px] text-slate-400">ناموفق / ردشده</div>
                    <div className="font-black text-rose-600 dark:text-rose-400 mt-0.5">
                      {formatNumberFa((c.failed_count || 0) + (c.skipped_count || 0))}
                    </div>
                  </div>
                </div>
              </div>
            );
            })}
          {campaigns.length === 0 && (
            <div className="p-10 text-center rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-slate-400">
              هنوز هیچ کمپین ارسال پیامک گروهی ثبت نشده است.
            </div>
          )}
        </div>
      )}

      {/* Final Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-black text-slate-900 dark:text-white">
              <ShieldCheck className="w-5 h-5 text-amber-500" />
              <span>تایید نهایی ارسال پیامک گروهی</span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">رویداد:</span>
                <strong className="text-slate-900 dark:text-white">{selectedEvent?.title}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">محدوده سانس‌ها:</span>
                <strong className="text-slate-900 dark:text-white">
                  {targetMode === 'all_event' ? 'تمام سانس‌های رویداد' : `${formatNumberFa(selectedSessionIds.length)} سانس انتخاب‌شده`}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">تعداد گیرندگان یکتا:</span>
                <strong className="text-emerald-600 dark:text-emerald-400 font-data tabular-nums">
                  {formatNumberFa(previewData?.eligibleCount || 0)} شماره
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">تعداد پارت هر پیامک:</span>
                <strong className="font-data tabular-nums">
                  {sendingType === 'pattern' ? `پترن (${patternCode})` : `${formatNumberFa(smsStats.segments)} پارت (${formatNumberFa(smsStats.charCount)} کاراکتر)`}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">پنل ارسال:</span>
                <strong>{activeGateway?.name || 'پیش‌فرض'}</strong>
              </div>
            </div>

            {messageBody && (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 leading-6 whitespace-pre-wrap">
                {messageBody}
              </div>
            )}

            <div className="flex items-start gap-2 text-[11px] text-amber-600 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>ارسال پیامک به‌صورت صف‌بندی‌شده در پس‌زمینه انجام می‌شود تا سرعت سایت و خرید کاربران تحت تأثیر قرار نگیرد.</span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 font-semibold cursor-pointer"
              >
                بازگشت
              </button>
              <button
                type="button"
                disabled={submittingCampaign}
                onClick={handleConfirmLaunchCampaign}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submittingCampaign ? 'در حال ثبت در صف...' : 'تایید نهایی و شروع ارسال'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Campaign Recipients Detail Modal */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">{detailModal.campaign.title}</h3>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  گزارش وضعیت تک‌تک شماره‌ها ({formatNumberFa(detailModal.recipients.length)} گیرنده)
                </div>
              </div>
              <button type="button" onClick={() => setDetailModal(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 border border-slate-200 dark:border-white/10 rounded-xl">
              <table className="w-full text-right">
                <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 sticky top-0 bg-slate-50 dark:bg-[#090B14]">
                  <tr>
                    <th className="p-3">نام مخاطب</th>
                    <th className="p-3">موبایل</th>
                    <th className="p-3">وضعیت صف</th>
                    <th className="p-3">وضعیت تحویل پنل</th>
                    <th className="p-3">پاسخ / خطا</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {detailModal.recipients.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3 font-semibold text-slate-900 dark:text-white">{r.full_name || 'مخاطب'}</td>
                      <td className="p-3 font-data tabular-nums" dir="ltr">
                        {r.mobile}
                      </td>
                      <td className="p-3 font-semibold">
                        {r.status === 'delivered'
                          ? 'تحویل‌شده'
                          : r.status === 'sent'
                            ? 'ارسال‌شده'
                            : r.status === 'failed'
                              ? 'ناموفق'
                              : r.status === 'skipped_no_consent'
                                ? 'بدون مجوز پیامک'
                                : 'در صف'}
                      </td>
                      <td className="p-3 font-data text-[11px] text-slate-500">{r.delivery_status || '—'}</td>
                      <td className="p-3 text-[11px] text-slate-500 max-w-xs truncate">
                        {r.error_message || r.provider_response || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
