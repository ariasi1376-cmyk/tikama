import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Link2,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, formatNumberFa, normalizeMediaUrl } from '../../lib/api';
import type { EventItem, HeroBanner } from '../../types/tikama';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';

interface Props {
  events: EventItem[];
  onChanged?: () => void;
}

export const AdminBannersManager: React.FC<Props> = ({ events, onChanged }) => {
  const [banners, setBanners] = useState<HeroBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [brokenThumbs, setBrokenThumbs] = useState<Record<number, boolean>>({});
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [form, setForm] = useState({
    title: '',
    subtitle: '',
    desktop_image: '',
    mobile_image: '',
    link_url: '',
    cta_label: '',
    display_duration_ms: 5000,
    focal_x: 50,
    focal_y: 50,
    mobile_focal_x: 50,
    mobile_focal_y: 50,
    starts_date: '',
    starts_time: '00:00',
    ends_date: '',
    ends_time: '23:59',
    is_active: true,
  });

  const loadBanners = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ banners: HeroBanner[] }>('/api/admin/banners');
      setBanners(res.banners || []);
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBanners();
  }, []);

  const resetForm = () => {
    setEditingId(0);
    setForm({
      title: '',
      subtitle: '',
      desktop_image: '',
      mobile_image: '',
      link_url: '',
      cta_label: '',
      display_duration_ms: 5000,
      focal_x: 50,
      focal_y: 50,
      mobile_focal_x: 50,
      mobile_focal_y: 50,
      starts_date: '',
      starts_time: '00:00',
      ends_date: '',
      ends_time: '23:59',
      is_active: true,
    });
    setMsg(null);
  };

  const startEdit = (b: HeroBanner) => {
    setEditingId(b.id);
    setForm({
      title: b.title || '',
      subtitle: b.subtitle || '',
      desktop_image: b.desktop_image || '',
      mobile_image: b.mobile_image || '',
      link_url: b.link_url || '',
      cta_label: b.cta_label || '',
      display_duration_ms: b.display_duration_ms || 5000,
      focal_x: typeof b.focal_x === 'number' ? b.focal_x : 50,
      focal_y: typeof b.focal_y === 'number' ? b.focal_y : 50,
      mobile_focal_x: typeof b.mobile_focal_x === 'number' ? b.mobile_focal_x : typeof b.focal_x === 'number' ? b.focal_x : 50,
      mobile_focal_y: typeof b.mobile_focal_y === 'number' ? b.mobile_focal_y : typeof b.focal_y === 'number' ? b.focal_y : 50,
      starts_date: b.starts_at ? b.starts_at.slice(0, 10) : '',
      starts_time: b.starts_at ? b.starts_at.slice(11, 16) : '00:00',
      ends_date: b.ends_at ? b.ends_at.slice(0, 10) : '',
      ends_time: b.ends_at ? b.ends_at.slice(11, 16) : '23:59',
      is_active: Boolean(b.is_active),
    });
    setMsg(null);
  };

  const uploadBannerImage = async (file: File, field: 'desktop_image' | 'mobile_image') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    fd.append('folder', 'banners');
    try {
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', { method: 'POST', body: fd });
      setForm((prev) => ({ ...prev, [field]: res.url }));
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const handleSave = async () => {
    if (!form.desktop_image.trim() && !form.mobile_image.trim()) {
      setMsg({ type: 'err', text: 'حداقل تصویر دسکتاپ یا موبایل بنر الزامی است.' });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      const payload = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim(),
        desktop_image: form.desktop_image.trim(),
        mobile_image: form.mobile_image.trim() || form.desktop_image.trim(),
        link_url: form.link_url.trim(),
        cta_label: form.cta_label.trim(),
        display_duration_ms: Math.max(2000, Number(form.display_duration_ms || 5000)),
        focal_x: Math.max(0, Math.min(100, Math.round(form.focal_x))),
        focal_y: Math.max(0, Math.min(100, Math.round(form.focal_y))),
        mobile_focal_x: Math.max(0, Math.min(100, Math.round(form.mobile_focal_x))),
        mobile_focal_y: Math.max(0, Math.min(100, Math.round(form.mobile_focal_y))),
        starts_at: form.starts_date ? `${form.starts_date}T${form.starts_time || '00:00'}:00` : null,
        ends_at: form.ends_date ? `${form.ends_date}T${form.ends_time || '23:59'}:00` : null,
        is_active: form.is_active ? 1 : 0,
      };
      if (editingId && editingId > 0) {
        await apiRequest(`/api/admin/banners/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'ok', text: 'بنر با موفقیت به‌روزرسانی شد.' });
      } else {
        const res = await apiRequest<{ id: number }>('/api/admin/banners', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setEditingId(res.id);
        setMsg({ type: 'ok', text: 'بنر جدید با موفقیت در دیتابیس ثبت شد.' });
      }
      await loadBanners();
      onChanged?.();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/admin/banners/${id}`, { method: 'DELETE' });
      if (editingId === id) setEditingId(null);
      setMsg({ type: 'ok', text: 'بنر حذف شد.' });
      await loadBanners();
      onChanged?.();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const reorderBanner = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= banners.length) return;
    const copy = [...banners];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setBanners(copy);
    try {
      await apiRequest('/api/admin/banners/reorder', {
        method: 'PUT',
        body: JSON.stringify({ ids: copy.map((b) => b.id) }),
      });
      onChanged?.();
    } catch {
      await loadBanners();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ImageIcon className="w-6 h-6 text-amber-500" />
            مدیریت بنرها و اسلایدر صفحه اصلی
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            بنرهای فعال به ترتیب اولویت در بالاترین بخش صفحه اصلی نمایش داده می‌شوند. حذف بنر تنها اسلایدر صفحه اصلی را پاک می‌کند و تصویر رویداد دست‌نخورده می‌ماند.
          </p>
        </div>
        <button
          type="button"
          onClick={resetForm}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          افزودن بنر جدید
        </button>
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

      {/* Existing Banners List */}
      <div className="space-y-3">
        {loading ? (
          <div className="py-10 text-center text-slate-400 text-sm">در حال بارگذاری بنرها...</div>
        ) : banners.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
            هنوز بنری برای صفحه اصلی ثبت نشده است. با دکمه «افزودن بنر جدید» اولین اسلاید را بسازید.
          </div>
        ) : (
          banners.map((b, idx) => {
            const thumbSrc = normalizeMediaUrl(b.desktop_image || b.mobile_image);
            const showThumb = Boolean(thumbSrc && !brokenThumbs[b.id]);
            return (
            <div
              key={b.id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3">
                {showThumb ? (
                  <img
                    src={thumbSrc}
                    alt={b.title}
                    onError={() => setBrokenThumbs((prev) => ({ ...prev, [b.id]: true }))}
                    className="w-28 h-16 object-cover rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                  />
                ) : (
                  <div className="w-28 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      {b.title || `بنر شماره ${formatNumberFa(idx + 1)}`}
                    </span>
                    {b.event_id ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/10 border border-violet-500/25 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                        <Link2 className="w-3 h-3" />
                        متصل به رویداد: {b.event_title || `#${formatNumberFa(b.event_id)}`}
                        {b.event_slug ? ` (/shows/${b.event_slug})` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                    <span>{b.is_active ? 'فعال' : 'غیرفعال'}</span>
                    <span>·</span>
                    <span className="tabular-nums">{formatNumberFa((b.display_duration_ms || 5000) / 1000)} ثانیه</span>
                    {b.link_url && (
                      <>
                        <span>·</span>
                        <span dir="ltr" className="truncate max-w-[200px]">
                          {b.link_url}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => reorderBanner(idx, -1)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  title="انتقال به بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => reorderBanner(idx, 1)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  title="انتقال به پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(b)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold"
                >
                  ویرایش
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(b.id)}
                  className="p-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            );
          })
        )}
      </div>

      {/* Editor + Live Preview */}
      {editingId !== null && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {editingId > 0 ? 'ویرایش بنر' : 'ایجاد بنر جدید'}
            </h3>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode('desktop')}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 ${
                  previewMode === 'desktop' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> دسکتاپ
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mobile')}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 ${
                  previewMode === 'mobile' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> موبایل
              </button>
            </div>
          </div>

          {/* Live 16:9 Preview with interactive focal point picker */}
          {(form.desktop_image || form.mobile_image) && (
            <div className="space-y-3 bg-slate-100 dark:bg-slate-950 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span>
                  نسبت استاندارد <strong>16:9</strong> · ابعاد پیشنهادی آپلود: <strong>1920×1080 پیکسل</strong>
                </span>
                <span>
                  برای تنظیم نقطه تمرکز تصویر ({previewMode === 'desktop' ? 'دسکتاپ' : 'موبایل'})، روی پیش‌نمایش کلیک کنید.
                </span>
              </div>
              <div className="flex justify-center">
                <div
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
                    const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
                    if (previewMode === 'desktop') {
                      setForm((prev) => ({ ...prev, focal_x: x, focal_y: y }));
                    } else {
                      setForm((prev) => ({ ...prev, mobile_focal_x: x, mobile_focal_y: y }));
                    }
                  }}
                  title="کلیک برای تنظیم نقطه تمرکز"
                  className={`relative aspect-[16/9] rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-900 border border-slate-300/60 dark:border-white/10 cursor-crosshair ${
                    previewMode === 'desktop' ? 'w-full max-w-2xl' : 'w-80'
                  }`}
                >
                  <img
                    src={normalizeMediaUrl(
                      previewMode === 'desktop' ? form.desktop_image || form.mobile_image : form.mobile_image || form.desktop_image
                    )}
                    alt="پیش‌نمایش"
                    style={{
                      objectPosition: `${previewMode === 'desktop' ? form.focal_x : form.mobile_focal_x}% ${
                        previewMode === 'desktop' ? form.focal_y : form.mobile_focal_y
                      }%`,
                    }}
                    className="w-full h-full object-cover select-none"
                  />
                  {/* Focal point crosshair */}
                  <span
                    style={{
                      left: `${previewMode === 'desktop' ? form.focal_x : form.mobile_focal_x}%`,
                      top: `${previewMode === 'desktop' ? form.focal_y : form.mobile_focal_y}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-amber-400 bg-black/35 shadow pointer-events-none"
                  />
                  {(form.title || form.subtitle) && (
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-12 pb-5 pt-10 pointer-events-none text-right">
                      <div className="text-white font-extrabold text-sm sm:text-base line-clamp-1">{form.title}</div>
                      <div className="text-slate-200 text-[11px] line-clamp-1">{form.subtitle}</div>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-4 text-[11px]">
                <label className="flex items-center gap-2">
                  <span>افقی (X):</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={previewMode === 'desktop' ? form.focal_x : form.mobile_focal_x}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setForm((prev) => (previewMode === 'desktop' ? { ...prev, focal_x: v } : { ...prev, mobile_focal_x: v }));
                    }}
                  />
                  <span className="tabular-nums w-9 text-center">
                    {formatNumberFa(previewMode === 'desktop' ? form.focal_x : form.mobile_focal_x)}%
                  </span>
                </label>
                <label className="flex items-center gap-2">
                  <span>عمودی (Y):</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={previewMode === 'desktop' ? form.focal_y : form.mobile_focal_y}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setForm((prev) => (previewMode === 'desktop' ? { ...prev, focal_y: v } : { ...prev, mobile_focal_y: v }));
                    }}
                  />
                  <span className="tabular-nums w-9 text-center">
                    {formatNumberFa(previewMode === 'desktop' ? form.focal_y : form.mobile_focal_y)}%
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) =>
                      previewMode === 'desktop'
                        ? { ...prev, focal_x: 50, focal_y: 50 }
                        : { ...prev, mobile_focal_x: 50, mobile_focal_y: 50 }
                    )
                  }
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-[10px] font-bold"
                >
                  بازنشانی به مرکز
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">عنوان بنر</label>
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">زیرعنوان / توضیح کوتاه</label>
              <input
                value={form.subtitle}
                onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">تصویر دسکتاپ * (16:9 — 1920×1080)</label>
              <div className="flex gap-2">
                <input
                  value={form.desktop_image}
                  onChange={(e) => setForm({ ...form, desktop_image: e.target.value })}
                  placeholder="/uploads/..."
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <label className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold cursor-pointer flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadBannerImage(e.target.files[0], 'desktop_image')} />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">تصویر موبایل (اختیاری — 16:9)</label>
              <div className="flex gap-2">
                <input
                  value={form.mobile_image}
                  onChange={(e) => setForm({ ...form, mobile_image: e.target.value })}
                  placeholder="/uploads/..."
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <label className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold cursor-pointer flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadBannerImage(e.target.files[0], 'mobile_image')} />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">مدت نمایش خودکار (میلی‌ثانیه)</label>
              <input
                type="number"
                min={2000}
                step={500}
                value={form.display_duration_ms}
                onChange={(e) => setForm({ ...form, display_duration_ms: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">لینک مقصد (تمام سطح بنر قابل کلیک است و به این صفحه هدایت می‌شود)</label>
              <div className="flex gap-2">
                <input
                  value={form.link_url}
                  onChange={(e) => setForm({ ...form, link_url: e.target.value })}
                  placeholder="/shows/..."
                  dir="ltr"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <select
                  value=""
                  onChange={(e) => e.target.value && setForm({ ...form, link_url: `/shows/${e.target.value}` })}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 max-w-[220px]"
                >
                  <option value="">لینک سریع به رویداد...</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.slug}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <JalaliDateTimePicker
              label="شروع انتشار بنر (اختیاری)"
              gregorianDate={form.starts_date}
              time={form.starts_time}
              optional
              onChange={({ gregorianDate, time }) => setForm({ ...form, starts_date: gregorianDate, starts_time: time })}
            />
            <JalaliDateTimePicker
              label="پایان انتشار بنر (اختیاری)"
              gregorianDate={form.ends_date}
              time={form.ends_time}
              optional
              onChange={({ gregorianDate, time }) => setForm({ ...form, ends_date: gregorianDate, ends_time: time })}
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              بنر فعال و قابل نمایش در صفحه اصلی
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                بستن
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                {saving ? 'در حال ذخیره...' : 'ذخیره بنر'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
