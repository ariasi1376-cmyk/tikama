import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Palette, Save, Sparkles } from 'lucide-react';
import { apiRequest, downloadAuthPdf, formatNumberFa } from '../../lib/api';
import { extractPosterPalette } from '../../lib/posterColors';
import type { BrandSettings, EventItem, IssuedTicket, TicketTemplate } from '../../types/tikama';
import { OfficialTicketCard } from '../OfficialTicketCard';

interface Props {
  brand: BrandSettings;
  events: EventItem[];
  initialEventId?: number | null;
}

const COLOR_PRESETS = [
  { name: 'طلایی کلاسیک تیکاما', primary: '#B45309', secondary: '#0F172A', accent: '#10B981', bg: '#FFFFFF', text: '#0F172A' },
  { name: 'بنفش صحنه و تئاتر', primary: '#6D28D9', secondary: '#1E1B4B', accent: '#F59E0B', bg: '#FFFFFF', text: '#111827' },
  { name: 'زمردی کنسرت', primary: '#047857', secondary: '#064E3B', accent: '#0284C7', bg: '#FFFFFF', text: '#0F172A' },
  { name: 'زرشکی سینما و جشنواره', primary: '#BE123C', secondary: '#1C1917', accent: '#D97706', bg: '#FFFFFF', text: '#1C1917' },
];

export const AdminTicketTemplateEditor: React.FC<Props> = ({ brand, events, initialEventId = null }) => {
  const [selectedEventId, setSelectedEventId] = useState<number | null>(initialEventId);
  const [selectedEventDetail, setSelectedEventDetail] = useState<Partial<EventItem> | null>(null);
  const [previewSeated, setPreviewSeated] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [tpl, setTpl] = useState<TicketTemplate>({
    event_id: null,
    name: 'قالب پیش‌فرض تیکاما',
    version: 1,
    primary_color: '#6D28D9',
    secondary_color: '#0F172A',
    accent_color: '#10B981',
    bg_color: '#FFFFFF',
    text_color: '#0F172A',
    layout_style: 'modern',
    show_poster: 1,
    show_logo: 1,
    header_note: 'بلیت رسمی و معتبر سامانه تیکاما',
    footer_note: 'ارائه کد QR هنگام ورود الزامی است. این بلیت غیرقابل تکثیر است.',
  });

  const selectedEvent = events.find((e) => e.id === selectedEventId) || null;

  useEffect(() => {
    setLoading(true);
    setMsg(null);
    const load = async () => {
      try {
        if (selectedEventId) {
          const res = await apiRequest<{ event?: Partial<EventItem>; template: TicketTemplate }>(
            `/api/admin/events/${selectedEventId}/ticket-template`
          );
          if (res.event) setSelectedEventDetail(res.event);
          if (res.template) {
            setTpl({
              ...res.template,
              secondary_color: res.template.secondary_color || '#0F172A',
              event_id: selectedEventId,
            });
          }
        } else {
          setSelectedEventDetail(null);
          const res = await apiRequest<{ templates: TicketTemplate[] }>('/api/admin/ticket-templates');
          const def = res.templates.find((t) => !t.event_id);
          if (def) {
            setTpl({
              ...def,
              secondary_color: def.secondary_color || '#0F172A',
            });
          }
        }
      } catch (err: any) {
        setMsg({ type: 'err', text: err.message });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [selectedEventId]);

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; version?: number; template?: TicketTemplate }>('/api/admin/ticket-templates', {
        method: 'PUT',
        body: JSON.stringify({
          ...tpl,
          event_id: selectedEventId,
          name: selectedEvent ? `قالب اختصاصی ${selectedEvent.title}` : tpl.name || 'قالب پیش‌فرض تیکاما',
        }),
      });
      const nextVersion = Number(res.version || res.template?.version || (tpl.version || 1) + 1);
      setTpl((prev) => ({ ...prev, version: nextVersion }));
      setMsg({
        type: 'ok',
        text: `نسخه ${formatNumberFa(nextVersion)} قالب بلیت در دیتابیس ذخیره شد. بلیت‌های صادرشده قبلی بدون تغییر باقی می‌مانند.`,
      });
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const posterPreview =
    selectedEventDetail?.poster_image ||
    selectedEventDetail?.cover_image ||
    selectedEvent?.poster_image ||
    selectedEvent?.cover_image ||
    '';

  const handleExtractFromPoster = async () => {
    if (!posterPreview) {
      setMsg({ type: 'err', text: 'برای استخراج رنگ، ابتدا رویدادی دارای پوستر انتخاب کنید.' });
      return;
    }
    setExtracting(true);
    setMsg(null);
    try {
      const palette = await extractPosterPalette(posterPreview);
      if (!palette) {
        setMsg({ type: 'err', text: 'امکان استخراج خودکار رنگ از این تصویر وجود نداشت؛ لطفاً رنگ را دستی انتخاب کنید.' });
      } else {
        setTpl((prev) => ({
          ...prev,
          primary_color: palette.primary_color,
          secondary_color: palette.secondary_color,
          accent_color: palette.accent_color,
        }));
        setMsg({ type: 'ok', text: 'پالت رنگی هماهنگ و خوانا از پوستر رویداد استخراج شد. برای اعمال نهایی روی ذخیره کلیک کنید.' });
      }
    } finally {
      setExtracting(false);
    }
  };

  const handleDownloadSamplePdf = async () => {
    if (!selectedEventId) return;
    setDownloadingPdf(true);
    setMsg(null);
    try {
      await downloadAuthPdf(
        `/api/admin/events/${selectedEventId}/ticket-preview.pdf`,
        `TIKAMA-Preview-Event-${selectedEventId}.pdf`
      );
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const previewTicket: IssuedTicket = {
    id: 0,
    ticket_number: '48291053',
    ticket_code: '48291053',
    qr_token: 'TKM8.48291053.PREVIEW0000.0000000000000000',
    order_id: 0,
    event_id: selectedEventId || 0,
    event_title: selectedEventDetail?.title || selectedEvent?.title || 'عنوان نمایش یا کنسرت رسمی تیکاما',
    poster_image: posterPreview,
    cover_image: posterPreview,
    venue_name: selectedEventDetail?.venue_name || selectedEvent?.venue_name || 'تالار وحدت',
    city: selectedEventDetail?.city || selectedEvent?.city || 'تهران',
    address:
      selectedEventDetail?.address ||
      selectedEvent?.address ||
      'تهران، خیابان حافظ، خیابان استاد شهریار، تالار وحدت — ورودی اصلی',
    pre_show_notice_html: selectedEventDetail?.pre_show_notice_html || selectedEvent?.pre_show_notice_html || '',
    pre_show_notice_style_json:
      selectedEventDetail?.pre_show_notice_style_json || selectedEvent?.pre_show_notice_style_json || '{}',
    session_id: 0,
    session_title: 'سانس اول — اجرای ویژه شامگاهی',
    session_date: '2027-01-16',
    jalali_date: '1405/10/26',
    start_time: '20:30',
    seat_label: previewSeated ? 'الف-12' : 'پذیرش آزاد',
    section_name: previewSeated ? 'همکف اصلی' : 'ورودی آزاد',
    row_label: previewSeated ? 'الف' : '',
    seat_number: previewSeated ? '12' : '',
    sale_type: previewSeated ? 'seated' : 'capacity',
    buyer_name: 'نام خریدار بلیت',
    buyer_mobile: '09120000000',
    price_toman: Number(selectedEvent?.base_price_toman || 450000),
    status: 'valid',
    used_at: null,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Palette className="w-6 h-6 text-amber-500" />
            طراحی بلیت اختصاصی و قالب PDF
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            ساختار رسمی بلیت در موبایل، دسکتاپ و PDF کاملاً یکسان است. برای هر رویداد رنگ‌بندی هماهنگ با پوستر را تنظیم و پیش‌نمایش PDF واقعی دریافت کنید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedEventId ?? ''}
            onChange={(e) => setSelectedEventId(e.target.value ? Number(e.target.value) : null)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold min-w-[240px]"
          >
            <option value="">قالب پیش‌فرض کل سامانه تیکاما</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                بلیت اختصاصی: {ev.title}
              </option>
            ))}
          </select>

          {selectedEventId && (
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadSamplePdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'در حال تولید...' : 'دانلود نمونه PDF رویداد'}</span>
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            msg.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
          }`}
        >
          {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          {msg.text}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-slate-400 text-sm">در حال بارگذاری قالب بلیت...</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="xl:col-span-4 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-slate-900 dark:text-white">تنظیمات رنگ و هویت بلیت</span>
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">نسخه فعلی: {formatNumberFa(tpl.version || 1)}</span>
            </div>

            {posterPreview && (
              <button
                type="button"
                disabled={extracting}
                onClick={handleExtractFromPoster}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <Sparkles className="w-4 h-4" />
                <span>{extracting ? 'در حال تحلیل رنگ‌های پوستر...' : 'استخراج خودکار رنگ هماهنگ از پوستر رویداد'}</span>
              </button>
            )}

            {/* Color Presets */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500">پالت‌های رنگی خوانا و مناسب چاپ:</div>
              <div className="grid grid-cols-2 gap-2">
                {COLOR_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() =>
                      setTpl((prev) => ({
                        ...prev,
                        primary_color: p.primary,
                        secondary_color: p.secondary,
                        accent_color: p.accent,
                        bg_color: p.bg,
                        text_color: p.text,
                      }))
                    }
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 flex items-center gap-2 text-right cursor-pointer"
                  >
                    <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: p.primary }} />
                    <span className="truncate font-semibold">{p.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Color Pickers */}
            <div className="grid grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] text-slate-500">رنگ اصلی</span>
                <input
                  type="color"
                  value={tpl.primary_color}
                  onChange={(e) => setTpl({ ...tpl, primary_color: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-slate-500">رنگ تیترها</span>
                <input
                  type="color"
                  value={tpl.secondary_color}
                  onChange={(e) => setTpl({ ...tpl, secondary_color: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-slate-500">رنگ تاکیدی</span>
                <input
                  type="color"
                  value={tpl.accent_color}
                  onChange={(e) => setTpl({ ...tpl, accent_color: e.target.value })}
                  className="w-full h-9 rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(tpl.show_poster)}
                  onChange={(e) => setTpl({ ...tpl, show_poster: e.target.checked ? 1 : 0 })}
                />
                نمایش پوستر رویداد در بلیت
              </label>
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(tpl.show_logo)}
                  onChange={(e) => setTpl({ ...tpl, show_logo: e.target.checked ? 1 : 0 })}
                />
                نمایش لوگوی تیکاما
              </label>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 leading-5">
              بخش <strong>«پیش از اجرا بخوانید»</strong> و <strong>«نشانی محل اجرا»</strong> به‌صورت اختصاصی از تنظیمات هر رویداد (صفحه ایجاد یا ویرایش رویداد) خوانده می‌شوند. اگر بخش «پیش از اجرا بخوانید» برای رویدادی خالی باشد، روی بلیت و PDF نمایش داده نمی‌شود.
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'در حال ذخیره نسخه جدید...' : 'ذخیره و انتشار نسخه جدید قالب بلیت'}
            </button>
          </div>

          {/* Live Fixed-Layout Ticket Preview (Exact 1:1 with Mobile, Desktop & PDF) */}
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-slate-800 dark:text-slate-200">
                پیش‌نمایش زنده بلیت (ساختار ثابت یکسان در موبایل، دسکتاپ و PDF)
              </span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPreviewSeated(true)}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    previewSeated ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  بلیت صندلی‌دار
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSeated(false)}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    !previewSeated ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  بلیت ظرفیت‌آزاد
                </button>
              </div>
            </div>

            <OfficialTicketCard
              ticket={previewTicket}
              brand={brand}
              templateOverride={tpl}
              isPreview
            />
          </div>
        </div>
      )}
    </div>
  );
};
