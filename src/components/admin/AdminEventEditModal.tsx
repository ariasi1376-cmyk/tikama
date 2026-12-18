import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Download, Eye, Image as ImageIcon, Plus, Save, Search, Ticket, Trash2, Upload, X } from 'lucide-react';
import {
  apiRequest,
  downloadAuthPdf,
  formatNumberFa,
  getAuthToken,
  normalizeCustomSlugClient,
  normalizeMediaUrl,
  toPersianDigits,
  validateCustomSlugClient,
} from '../../lib/api';
import type { Category, EventItem, HallMapRecord, IssuedTicket, RichTextStyle, TicketTemplate } from '../../types/tikama';
import { OfficialTicketCard } from '../OfficialTicketCard';
import { AdminVenueFormFields, EMPTY_VENUE_FORM, type VenueFormValue } from './AdminVenueFormFields';
import { RichTextEditor } from './RichTextEditor';

interface AdminEventEditModalProps {
  eventId: number;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
  onCategoryCreated?: (cat: Category) => void;
}

const DEFAULT_SUMMARY_STYLE: RichTextStyle = {
  text_color: '#1e293b',
  bg_color: 'transparent',
  font_size: 15,
  font_family: 'Vazirmatn, sans-serif',
  line_height: 1.9,
  paragraph_gap: 10,
  text_align: 'right',
  display_mode: 'plain',
};

const DEFAULT_DESC_STYLE: RichTextStyle = {
  text_color: '#334155',
  bg_color: 'transparent',
  font_size: 15,
  font_family: 'Vazirmatn, sans-serif',
  line_height: 1.95,
  paragraph_gap: 12,
  text_align: 'right',
  display_mode: 'plain',
};

const DEFAULT_NOTICE_STYLE: RichTextStyle = {
  text_color: '#334155',
  bg_color: 'transparent',
  font_size: 13,
  font_family: 'Vazirmatn, sans-serif',
  line_height: 1.8,
  paragraph_gap: 8,
  text_align: 'right',
  display_mode: 'plain',
};

function parseStyle(raw?: string | null, fallback?: RichTextStyle): RichTextStyle {
  if (!raw) return { ...fallback };
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

export const AdminEventEditModal: React.FC<AdminEventEditModalProps> = ({
  eventId,
  categories,
  onClose,
  onSaved,
  onCategoryCreated,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [issuedCount, setIssuedCount] = useState(0);
  const [extraCategories, setExtraCategories] = useState<Category[]>([]);
  const [showInlineCat, setShowInlineCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [savingInlineCat, setSavingInlineCat] = useState(false);

  const mergedCategories = useMemo(() => {
    const map = new Map<number, Category>();
    for (const c of categories) map.set(c.id, c);
    for (const c of extraCategories) map.set(c.id, c);
    return Array.from(map.values());
  }, [categories, extraCategories]);

  const handleQuickCreateCategory = async () => {
    const name = inlineCatName.trim();
    if (!name) return;
    setError('');
    setSavingInlineCat(true);
    try {
      const res = await apiRequest<{ ok: boolean; category?: Category }>('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      if (res.category) {
        setExtraCategories((prev) => [...prev, res.category!]);
        setForm((prev) => ({ ...prev, category_id: res.category!.id }));
        onCategoryCreated?.(res.category);
      }
      setInlineCatName('');
      setShowInlineCat(false);
    } catch (err: any) {
      setError(err?.message || 'خطا در ایجاد دسته‌بندی جدید');
    } finally {
      setSavingInlineCat(false);
    }
  };

  const [hallMaps, setHallMaps] = useState<HallMapRecord[]>([]);
  const [venueSource, setVenueSource] = useState<'saved' | 'manual'>('saved');
  const [venueHallMapId, setVenueHallMapId] = useState<number | null>(null);
  const [venueSearch, setVenueSearch] = useState('');
  const [venueInfo, setVenueInfo] = useState<VenueFormValue>({ ...EMPTY_VENUE_FORM });
  const [venueConfirm, setVenueConfirm] = useState<{ message: string; issuedCount: number } | null>(null);

  const [form, setForm] = useState({
    title: '',
    slug: '',
    category_id: categories[0]?.id || 1,
    duration_minutes: 90,
    age_limit: 'همه سنین',
    rules: '',
    contact_info: '',
    poster_image: '',
    cover_image: '',
    promo_video_url: '',
    sale_status: 'on_sale',
    is_archived: false,
    is_featured: false,
    is_recommended: false,
    is_special_offer: false,
    summary_html: '',
    description_html: '',
    pre_show_notice_html: '',
  });
  const [originalSlug, setOriginalSlug] = useState('');
  const [showInSlider, setShowInSlider] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{ checking: boolean; available: boolean | null; message: string }>({
    checking: false,
    available: null,
    message: '',
  });
  const [gallery, setGallery] = useState<string[]>([]);
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [summaryStyle, setSummaryStyle] = useState<RichTextStyle>(DEFAULT_SUMMARY_STYLE);
  const [descriptionStyle, setDescriptionStyle] = useState<RichTextStyle>(DEFAULT_DESC_STYLE);
  const [preShowNoticeStyle, setPreShowNoticeStyle] = useState<RichTextStyle>(DEFAULT_NOTICE_STYLE);
  const [eventHasSeatMap, setEventHasSeatMap] = useState(true);
  const [eventBasePrice, setEventBasePrice] = useState(450000);
  const [ticketTpl, setTicketTpl] = useState<Partial<TicketTemplate> | null>(null);
  const [showTicketPreview, setShowTicketPreview] = useState(false);
  const [downloadingPreviewPdf, setDownloadingPreviewPdf] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    setVenueConfirm(null);
    Promise.all([
      apiRequest<{ event: EventItem & { issued_tickets_count?: number } }>(`/api/admin/events/${eventId}`),
      apiRequest<{ template?: TicketTemplate }>(`/api/admin/events/${eventId}/ticket-template`).catch(() => ({ template: undefined })),
      apiRequest<{ maps: HallMapRecord[] }>('/api/admin/hall-maps').catch(() => ({ maps: [] })),
    ])
      .then(([res, tplRes, hmRes]) => {
        const ev = res.event;
        if (tplRes.template) setTicketTpl(tplRes.template);
        setHallMaps(hmRes.maps || []);
        setIssuedCount(Number(ev.issued_tickets_count || 0));
        setEventHasSeatMap(Boolean(ev.has_seat_map));
        setEventBasePrice(Number(ev.base_price_toman || 450000));
        setVenueSource(ev.venue_source === 'manual' ? 'manual' : 'saved');
        setVenueHallMapId(ev.hall_map_id || null);
        setVenueInfo({
          venue_name: ev.venue_name || '',
          complex_name: ev.complex_name || '',
          province: ev.province || '',
          city: ev.city || '',
          district: ev.district || '',
          address: ev.address || '',
          postal_code: ev.postal_code || '',
          phone: ev.venue_phone || '',
          venue_description: ev.venue_description || '',
          neshan_code: ev.neshan_code || '',
          neshan_url: ev.neshan_url || '',
          geo_lat: ev.geo_lat ?? null,
          geo_lng: ev.geo_lng ?? null,
        });
        setOriginalSlug(ev.slug || '');
        setShowInSlider(Boolean(ev.show_in_slider));
        setForm({
          title: ev.title || '',
          slug: ev.slug || '',
          category_id: ev.category_id || categories[0]?.id || 1,
          duration_minutes: Number(ev.duration_minutes || 90),
          age_limit: ev.age_limit || 'همه سنین',
          rules: ev.rules || '',
          contact_info: ev.contact_info || '',
          poster_image: ev.poster_image || ev.cover_image || '',
          cover_image: ev.cover_image || ev.poster_image || '',
          promo_video_url: ev.promo_video_url || '',
          sale_status: ev.sale_status || 'on_sale',
          is_archived: Boolean(ev.is_archived),
          is_featured: Boolean(ev.is_featured),
          is_recommended: Boolean(ev.is_recommended),
          is_special_offer: Boolean(ev.is_special_offer),
          summary_html: ev.summary_html || (ev.summary ? `<p>${ev.summary}</p>` : ''),
          description_html: ev.description_html || (ev.description ? `<p>${ev.description}</p>` : ''),
          pre_show_notice_html: ev.pre_show_notice_html || '',
        });
        try {
          const g = JSON.parse(ev.gallery_json || '[]');
          setGallery(Array.isArray(g) ? g : []);
        } catch {
          setGallery([]);
        }
        setSummaryStyle(parseStyle(ev.summary_style_json, DEFAULT_SUMMARY_STYLE));
        setDescriptionStyle(parseStyle(ev.description_style_json, DEFAULT_DESC_STYLE));
        setPreShowNoticeStyle(parseStyle(ev.pre_show_notice_style_json, DEFAULT_NOTICE_STYLE));
      })
      .catch((err: any) => setError(err.message || 'خطا در دریافت اطلاعات رویداد'))
      .finally(() => setLoading(false));
  }, [eventId, categories]);

  useEffect(() => {
    if (loading) return;
    const cleaned = form.slug.trim();
    if (!cleaned) {
      setSlugCheck({ checking: false, available: null, message: '' });
      return;
    }
    const clientErr = validateCustomSlugClient(cleaned);
    if (clientErr) {
      setSlugCheck({ checking: false, available: false, message: clientErr });
      return;
    }
    if (cleaned === originalSlug) {
      setSlugCheck({ checking: false, available: true, message: 'نشانی فعلی رویداد' });
      return;
    }
    let active = true;
    setSlugCheck({ checking: true, available: null, message: 'در حال بررسی در دسترس بودن نشانی...' });
    const t = window.setTimeout(() => {
      apiRequest<{ available: boolean; reason?: string }>(
        `/api/admin/events/check-slug?slug=${encodeURIComponent(cleaned)}&excludeEventId=${eventId}`
      )
        .then((res) => {
          if (!active) return;
          if (res.available) {
            setSlugCheck({ checking: false, available: true, message: 'این نشانی آزاد و قابل ثبت است.' });
          } else {
            setSlugCheck({
              checking: false,
              available: false,
              message: res.reason || 'این نشانی قبلاً استفاده شده یا رزروشده است.',
            });
          }
        })
        .catch((err: any) => {
          if (active) setSlugCheck({ checking: false, available: null, message: err?.message || '' });
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [form.slug, originalSlug, eventId, loading]);

  const filteredSavedVenues = useMemo(() => {
    const q = venueSearch.trim().toLowerCase();
    return hallMaps.filter((m) => {
      if (m.is_active === 0 && m.id !== venueHallMapId) return false;
      if (!q) return true;
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.venue_name || '').toLowerCase().includes(q) ||
        String(m.complex_name || '').toLowerCase().includes(q) ||
        String(m.city || '').toLowerCase().includes(q) ||
        String(m.province || '').toLowerCase().includes(q)
      );
    });
  }, [hallMaps, venueSearch, venueHallMapId]);

  const handleUpload = async (file: File | null, target: 'poster' | 'cover' | 'gallery') => {
    if (!file) return;
    setUploading(target);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name);
      fd.append('folder', 'events');
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', {
        method: 'POST',
        body: fd,
      });
      if (target === 'poster') setForm((p) => ({ ...p, poster_image: res.url }));
      else if (target === 'cover') setForm((p) => ({ ...p, cover_image: res.url }));
      else setGallery((prev) => [...prev, res.url]);
    } catch (err: any) {
      setError(err.message || 'خطا در آپلود تصویر');
    } finally {
      setUploading('');
    }
  };

  const submitUpdate = async (confirmVenueChange = false) => {
    setError('');
    setSuccess('');
    if (!form.title.trim() || !venueInfo.venue_name.trim() || !venueInfo.city.trim()) {
      setError('عنوان، سالن و شهر رویداد الزامی هستند.');
      return;
    }
    if (form.slug.trim()) {
      const slugErr = validateCustomSlugClient(form.slug.trim());
      if (slugErr) {
        setError(slugErr);
        return;
      }
      if (slugCheck.available === false) {
        setError(slugCheck.message || 'نشانی اختصاصی انتخاب‌شده در دسترس نیست.');
        return;
      }
    }
    setSaving(true);
    try {
      await apiRequest(`/api/admin/events/${eventId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          slug: form.slug.trim() || undefined,
          show_in_slider: showInSlider && Boolean(form.poster_image.trim() || form.cover_image.trim()),
          venue_source: venueSource,
          venue_hall_map_id: venueSource === 'saved' ? venueHallMapId : null,
          venue_name: venueInfo.venue_name.trim(),
          complex_name: venueInfo.complex_name.trim(),
          province: venueInfo.province.trim(),
          city: venueInfo.city.trim(),
          district: venueInfo.district.trim(),
          address: venueInfo.address.trim(),
          postal_code: venueInfo.postal_code.trim(),
          venue_phone: venueInfo.phone.trim(),
          venue_description: venueInfo.venue_description.trim(),
          neshan_code: venueInfo.neshan_code.trim(),
          neshan_url: venueInfo.neshan_url.trim(),
          geo_lat: venueInfo.geo_lat,
          geo_lng: venueInfo.geo_lng,
          gallery,
          summary_style: summaryStyle,
          description_style: descriptionStyle,
          pre_show_notice_style: preShowNoticeStyle,
          confirmVenueChange,
        }),
      });
      setVenueConfirm(null);
      setSuccess('تغییرات رویداد با موفقیت در دیتابیس ذخیره شد (سفارش‌ها و بلیت‌های قبلی بدون تغییر حفظ شدند).');
      onSaved();
      window.setTimeout(() => onClose(), 700);
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.requiresVenueConfirmation) {
        setVenueConfirm({
          message: err.message,
          issuedCount: Number(err.data.issuedTicketsCount || issuedCount),
        });
      } else {
        setError(err.message || 'خطا در ذخیره تغییرات رویداد');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    submitUpdate(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-4 bg-slate-50 dark:bg-[#0d101b]">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              ویرایش کامل رویداد منتشرشده
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ویرایش اطلاعات نمایشی، پوستر، گالری و متن‌ها هیچ تغییری در سوابق مالی و بلیت‌های صادرشده ({formatNumberFa(issuedCount)} بلیت) ایجاد نمی‌کند.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-6 text-xs">
          {loading ? (
            <div className="py-16 text-center text-slate-500 font-bold">در حال بارگذاری اطلاعات رویداد...</div>
          ) : (
            <>
              {error && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {success && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{success}</span>
                </div>
              )}

              {venueConfirm && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-500/50 space-y-2.5">
                  <div className="font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    تأیید تغییر اطلاعات محل اجرا برای رویداد دارای بلیت صادرشده ({formatNumberFa(venueConfirm.issuedCount)} بلیت)
                  </div>
                  <p className="text-amber-900/90 dark:text-amber-200 leading-relaxed">{venueConfirm.message}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => submitUpdate(true)}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer"
                    >
                      تأیید تغییر محل اجرا و ذخیره
                    </button>
                    <button
                      type="button"
                      onClick={() => setVenueConfirm(null)}
                      className="px-3.5 py-2 rounded-xl border border-amber-400/50 text-amber-800 dark:text-amber-200 font-bold cursor-pointer"
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              )}

              {/* Basic Details (ZERO organizer/director/artists fields!) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">عنوان رویداد *</label>
                  <input
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm font-bold"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 dark:text-slate-300">دسته‌بندی (ژانر) *</label>
                    <button
                      type="button"
                      onClick={() => setShowInlineCat((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3B6BFF] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      {showInlineCat ? 'بستن' : 'دسته جدید'}
                    </button>
                  </div>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                  >
                    {mergedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {showInlineCat && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={inlineCatName}
                        onChange={(e) => setInlineCatName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQuickCreateCategory();
                          }
                        }}
                        placeholder="نام دسته جدید..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingInlineCat || !inlineCatName.trim()}
                        onClick={handleQuickCreateCategory}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        {savingInlineCat ? '...' : 'ثبت'}
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">وضعیت انتشار</label>
                  <select
                    value={form.sale_status}
                    onChange={(e) => setForm({ ...form, sale_status: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                  >
                    <option value="on_sale">منتشرشده (در حال فروش)</option>
                    <option value="paused">توقف فروش</option>
                    <option value="sold_out">ظرفیت تکمیل</option>
                    <option value="draft">پیش‌نویس</option>
                    <option value="ended">پایان‌یافته</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">مدت اجرا (دقیقه) / رده سنی</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={10}
                      value={form.duration_minutes}
                      onChange={(e) => setForm({ ...form, duration_minutes: Number(e.target.value) })}
                      className="w-24 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                    />
                    <input
                      value={form.age_limit}
                      onChange={(e) => setForm({ ...form, age_limit: e.target.value })}
                      className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">اطلاعات تماس رویداد</label>
                  <input
                    value={form.contact_info}
                    onChange={(e) => setForm({ ...form, contact_info: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    آدرس اختصاصی رویداد
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <div
                      dir="ltr"
                      className="flex-1 flex items-center rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] overflow-hidden focus-within:border-[#3B6BFF]"
                    >
                      <span className="px-3 py-2.5 bg-slate-100 dark:bg-white/5 border-r border-slate-200 dark:border-white/15 text-xs font-data font-bold text-slate-500 select-none shrink-0">
                        /shows/
                      </span>
                      <input
                        dir="ltr"
                        value={form.slug}
                        onChange={(e) => setForm({ ...form, slug: normalizeCustomSlugClient(e.target.value) })}
                        placeholder="custom-event-slug"
                        className="flex-1 px-3 py-2 bg-transparent text-sm font-data text-slate-900 dark:text-white focus:outline-none min-w-0"
                      />
                    </div>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      خالی = ساخت خودکار از عنوان رویداد
                    </span>
                  </div>
                  {slugCheck.message && (
                    <div
                      className={`mt-1 text-[11px] font-bold ${
                        slugCheck.checking
                          ? 'text-slate-500'
                          : slugCheck.available
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {slugCheck.message}
                    </div>
                  )}
                  {form.slug.trim() && originalSlug && form.slug.trim() !== originalSlug && (
                    <div className="mt-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      با تغییر نشانی، آدرس قبلی (<span dir="ltr" className="font-data">/shows/{originalSlug}</span>) با ریدایرکت دائمی HTTP ۳۰۱ به آدرس جدید هدایت می‌شود.
                    </div>
                  )}
                </div>

                <div className="md:col-span-3">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">قوانین و نکات حضور</label>
                  <input
                    value={form.rules}
                    onChange={(e) => setForm({ ...form, rules: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
                  />
                </div>
              </div>

              {/* Venue Snapshot Editor (Saved Venue Picker or Manual Edit) */}
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#090B14] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#3B6BFF]" />
                    تنظیمات محل اجرا و Snapshot رویداد
                  </div>
                  <div className="flex items-center gap-1.5 bg-white dark:bg-[#121524] p-1 rounded-xl border border-slate-200 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => setVenueSource('saved')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        venueSource === 'saved' ? 'bg-[#3B6BFF] text-white' : 'text-slate-500'
                      }`}
                    >
                      بارگذاری از سالن ثبت‌شده
                    </button>
                    <button
                      type="button"
                      onClick={() => setVenueSource('manual')}
                      className={`px-3 py-1 rounded-lg font-bold cursor-pointer ${
                        venueSource === 'manual' ? 'bg-[#3B6BFF] text-white' : 'text-slate-500'
                      }`}
                    >
                      ویرایش دستی محل اجرا
                    </button>
                  </div>
                </div>

                {venueSource === 'saved' && (
                  <div className="space-y-2">
                    <div className="relative max-w-sm">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={venueSearch}
                        onChange={(e) => setVenueSearch(e.target.value)}
                        placeholder="جست‌وجوی سالن برای جایگزینی در Snapshot..."
                        className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {filteredSavedVenues.map((hm) => (
                        <button
                          key={hm.id}
                          type="button"
                          onClick={() => {
                            setVenueConfirm(null);
                            setVenueHallMapId(hm.id);
                            setVenueInfo({
                              venue_name: hm.venue_name || hm.name || '',
                              complex_name: hm.complex_name || '',
                              province: hm.province || '',
                              city: hm.city || 'تهران',
                              district: hm.district || '',
                              address: hm.address || '',
                              postal_code: hm.postal_code || '',
                              phone: hm.phone || '',
                              venue_description: hm.venue_description || '',
                              neshan_code: hm.neshan_code || '',
                              neshan_url: hm.neshan_url || '',
                              geo_lat: hm.geo_lat ?? null,
                              geo_lng: hm.geo_lng ?? null,
                            });
                          }}
                          className={`shrink-0 px-3 py-2 rounded-xl border text-right cursor-pointer ${
                            venueHallMapId === hm.id
                              ? 'border-[#3B6BFF] bg-[#3B6BFF]/10 text-[#3B6BFF] font-bold'
                              : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div>{hm.venue_name || hm.name}</div>
                          <div className="text-[10px] text-slate-400">{[hm.complex_name, hm.city].filter(Boolean).join(' · ')}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <AdminVenueFormFields
                  value={venueInfo}
                  onChange={(next) => {
                    setVenueConfirm(null);
                    setVenueInfo(next);
                  }}
                  compact
                  title="اطلاعات محل اجرای ذخیره شده در این رویداد"
                />
              </div>

              {/* Poster, Cover, Gallery & Video */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-4">
                <div className="font-extrabold text-slate-800 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-rose-500" />
                  تصویر پوستر، کاور، گالری و تیزر ویدیویی
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">پوستر اصلی رویداد</label>
                    <div className="flex items-center gap-2">
                      <input
                        dir="ltr"
                        value={form.poster_image}
                        onChange={(e) => setForm({ ...form, poster_image: e.target.value })}
                        placeholder="/uploads/..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                      <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        {uploading === 'poster' ? '...' : 'آپلود'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUpload(e.target.files?.[0] || null, 'poster')}
                        />
                      </label>
                    </div>
                    {form.poster_image && (
                      <div className="inline-flex rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] p-1.5">
                        <img src={form.poster_image} alt="پوستر" className="max-h-40 w-auto max-w-full object-contain rounded-lg" />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block font-bold text-slate-600 dark:text-slate-300">تصویر کاور افقی</label>
                    <div className="flex items-center gap-2">
                      <input
                        dir="ltr"
                        value={form.cover_image}
                        onChange={(e) => setForm({ ...form, cover_image: e.target.value })}
                        placeholder="/uploads/..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                      <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        {uploading === 'cover' ? '...' : 'آپلود'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUpload(e.target.files?.[0] || null, 'cover')}
                        />
                      </label>
                    </div>
                    {form.cover_image && (
                      <div className="rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] p-1.5">
                        <img src={normalizeMediaUrl(form.cover_image)} alt="کاور" className="max-h-36 w-full object-contain rounded-lg" />
                      </div>
                    )}
                  </div>
                </div>

                {(form.poster_image.trim() || form.cover_image.trim()) && (
                  <div className="p-3.5 rounded-xl bg-[#3B6BFF]/5 border border-[#3B6BFF]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showInSlider}
                        onChange={(e) => setShowInSlider(e.target.checked)}
                      />
                      <span>نمایش در اسلایدر صفحه اصلی</span>
                    </label>
                    <span className="text-[11px] text-slate-500">
                      با فعال‌سازی، بنر متصل به این رویداد به‌صورت خودکار در اسلایدر صفحه اصلی نمایش داده می‌شود.
                    </span>
                  </div>
                )}

                {/* Gallery */}
                <div className="space-y-2">
                  <label className="block font-bold text-slate-600 dark:text-slate-300">گالری تصاویر رویداد</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      dir="ltr"
                      value={newGalleryUrl}
                      onChange={(e) => setNewGalleryUrl(e.target.value)}
                      placeholder="آدرس تصویر جدید..."
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newGalleryUrl.trim()) return;
                        setGallery((prev) => [...prev, newGalleryUrl.trim()]);
                        setNewGalleryUrl('');
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-600 text-white font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      افزودن آدرس
                    </button>
                    <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" />
                      {uploading === 'gallery' ? '...' : 'آپلود به گالری'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUpload(e.target.files?.[0] || null, 'gallery')}
                      />
                    </label>
                  </div>
                  {gallery.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {gallery.map((url, idx) => (
                        <div key={`${url}-${idx}`} className="relative group w-20 h-20 rounded-xl overflow-hidden border border-slate-200">
                          <img src={url} alt="" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setGallery((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute top-1 left-1 p-1 rounded-lg bg-rose-600 text-white opacity-90 hover:opacity-100"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">لینک تیزر / ویدیو معرفی (اختیاری)</label>
                  <input
                    dir="ltr"
                    value={form.promo_video_url}
                    onChange={(e) => setForm({ ...form, promo_video_url: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                  />
                </div>
              </div>

              {/* Rich Text Editors for Summary & Full Description */}
              <RichTextEditor
                label="خلاصه کوتاه رویداد"
                helperText="متن کوتاه نمایش داده‌شده در ابتدای صفحه رویداد با امکان شخصی‌سازی کامل ظاهر."
                value={form.summary_html}
                onChange={(html) => setForm((p) => ({ ...p, summary_html: html }))}
                styleConfig={summaryStyle}
                onStyleChange={setSummaryStyle}
                showStyleControls
                minHeight={130}
                token={getAuthToken() || undefined}
              />

              <RichTextEditor
                label="توضیحات کامل رویداد"
                helperText="توضیحات جامع، پاراگراف‌بندی، فهرست‌ها، تصاویر و تنظیمات رنگ و فونت مستقل."
                value={form.description_html}
                onChange={(html) => setForm((p) => ({ ...p, description_html: html }))}
                styleConfig={descriptionStyle}
                onStyleChange={setDescriptionStyle}
                showStyleControls
                minHeight={220}
                token={getAuthToken() || undefined}
              />

              {/* Per-Event Pre-Show Notice («پیش از اجرا بخوانید») on Ticket & PDF */}
              <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/30 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Ticket className="w-4 h-4 text-amber-500" />
                      بخش «پیش از اجرا بخوانید» (اختصاصی روی بلیت و PDF)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      در صورت خالی بودن این بخش، روی بلیت دیجیتال و فایل PDF نمایش داده نمی‌شود.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowTicketPreview((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{showTicketPreview ? 'بستن پیش‌نمایش بلیت' : 'پیش‌نمایش زنده بلیت رویداد'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingPreviewPdf}
                      onClick={async () => {
                        setDownloadingPreviewPdf(true);
                        try {
                          await downloadAuthPdf(
                            `/api/admin/events/${eventId}/ticket-preview.pdf`,
                            `TIKAMA-Preview-Event-${eventId}.pdf`
                          );
                        } catch (err: any) {
                          setError(err.message);
                        } finally {
                          setDownloadingPreviewPdf(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingPreviewPdf ? '...' : 'نمونه PDF ذخیره شده'}</span>
                    </button>
                  </div>
                </div>

                <RichTextEditor
                  label="متن «پیش از اجرا بخوانید»"
                  helperText="قابل تنظیم با پاراگراف، رنگ، اندازه فونت و فاصله خطوط؛ دقیقاً با همین ساختار روی بلیت چاپ می‌شود."
                  value={form.pre_show_notice_html}
                  onChange={(html) => setForm((p) => ({ ...p, pre_show_notice_html: html }))}
                  styleConfig={preShowNoticeStyle}
                  onStyleChange={setPreShowNoticeStyle}
                  showStyleControls
                  minHeight={130}
                  token={getAuthToken() || undefined}
                />

                {showTicketPreview && (
                  <div className="pt-2 space-y-2">
                    <div className="text-[11px] font-bold text-slate-500">
                      پیش‌نمایش زنده بلیت اختصاصی این رویداد (مطابق چیدمان موبایل، دسکتاپ و PDF):
                    </div>
                    <OfficialTicketCard
                      isPreview
                      templateOverride={ticketTpl}
                      preShowNoticeHtmlOverride={form.pre_show_notice_html}
                      preShowNoticeStyleOverride={preShowNoticeStyle}
                      ticket={
                        {
                          id: 0,
                          ticket_number: '48291053',
                          ticket_code: '48291053',
                          qr_token: 'TKM8.48291053.PREVIEW0000.0000000000000000',
                          order_id: 0,
                          event_id: eventId,
                          event_title: form.title || 'عنوان رویداد',
                          poster_image: form.poster_image || form.cover_image,
                          cover_image: form.cover_image || form.poster_image,
                          venue_name: venueInfo.venue_name || 'سالن اجرا',
                          complex_name: venueInfo.complex_name,
                          province: venueInfo.province,
                          city: venueInfo.city || '',
                          district: venueInfo.district,
                          address: venueInfo.address || venueInfo.venue_name || '',
                          venue_phone: venueInfo.phone,
                          session_id: 0,
                          session_title: 'سانس نمونه اجرا',
                          session_date: '2027-01-16',
                          jalali_date: '1405/10/26',
                          start_time: '20:30',
                          seat_label: eventHasSeatMap ? 'الف-12' : 'پذیرش آزاد',
                          section_name: eventHasSeatMap ? 'همکف اصلی' : 'ورودی آزاد',
                          row_label: eventHasSeatMap ? 'الف' : '',
                          seat_number: eventHasSeatMap ? '12' : '',
                          sale_type: eventHasSeatMap ? 'seated' : 'capacity',
                          buyer_name: 'خریدار نمونه تیکاما',
                          buyer_mobile: '09120000000',
                          price_toman: eventBasePrice,
                          status: 'valid',
                          used_at: null,
                        } as IssuedTicket
                      }
                    />
                  </div>
                )}
              </div>

              {/* Flags */}
              <div className="flex flex-wrap items-center gap-5 p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_featured}
                    onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                  />
                  نمایش در بخش ویژه
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_recommended}
                    onChange={(e) => setForm({ ...form, is_recommended: e.target.checked })}
                  />
                  پیشنهاد تیکاما
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_special_offer}
                    onChange={(e) => setForm({ ...form, is_special_offer: e.target.checked })}
                  />
                  پیشنهاد شگفت‌انگیز
                </label>
                <label className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-400 cursor-pointer mr-auto">
                  <input
                    type="checkbox"
                    checked={form.is_archived}
                    onChange={(e) => setForm({ ...form, is_archived: e.target.checked })}
                  />
                  آرشیو رویداد (مخفی در سایت، حفظ کامل سوابق مالی)
                </label>
              </div>
            </>
          )}

          {/* Sticky Action Footer */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 font-bold text-slate-600 dark:text-slate-300"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={loading || saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'در حال ذخیره...' : 'ذخیره تغییرات رویداد'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
