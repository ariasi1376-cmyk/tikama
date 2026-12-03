import { Check, Palette, Upload } from 'lucide-react';
import React, { useState } from 'react';
import { apiRequest, brandAssetUrl } from '../../lib/api';
import type { BrandSettings } from '../../types/tikama';

interface AdminBrandManagerProps {
  brand: BrandSettings;
  onBrandUpdated: (b: BrandSettings) => void;
}

const LOGO_SLOTS: { key: keyof BrandSettings; label: string }[] = [
  { key: 'logo_main', label: '۱. لوگوی اصلی' },
  { key: 'logo_header', label: '۲. لوگوی هدر' },
  { key: 'logo_dark', label: '۳. لوگوی حالت Dark' },
  { key: 'logo_light', label: '۴. لوگوی حالت Light' },
  { key: 'logo_admin', label: '۵. لوگوی پنل مدیریت' },
  { key: 'logo_rep', label: '۶. لوگوی پنل نمایندگان' },
  { key: 'logo_ticket', label: '۷. لوگوی بلیت دیجیتال' },
  { key: 'logo_pdf', label: '۸. لوگوی PDF' },
  { key: 'logo_footer', label: '۹. لوگوی فوتر' },
];

const ICON_SLOTS: { key: keyof BrandSettings; label: string }[] = [
  { key: 'favicon', label: 'Favicon' },
  { key: 'browser_icon', label: 'Browser Icon' },
  { key: 'pwa_icon', label: 'PWA Icon' },
  { key: 'android_icon', label: 'Android Icon' },
  { key: 'ios_icon', label: 'iOS Icon' },
  { key: 'shortcut_icon', label: 'App Shortcut Icon' },
];

export const AdminBrandManager: React.FC<AdminBrandManagerProps> = ({ brand, onBrandUpdated }) => {
  const [form, setForm] = useState<BrandSettings>(brand);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ brand: BrandSettings }>('/api/admin/brand', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(res.brand);
      onBrandUpdated(res.brand);
      setFeedback({ type: 'ok', text: `تنظیمات هویت بصری ذخیره و نسخه Cache Busting به v${res.brand.asset_version} ارتقا یافت.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleUpload(slot: string, file: File | undefined) {
    if (!file) return;
    setUploadingSlot(slot);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('slot', slot);
      fd.append('file', file);
      const res = await apiRequest<{ brand: BrandSettings }>('/api/admin/brand/upload', {
        method: 'POST',
        body: fd,
      });
      setForm(res.brand);
      onBrandUpdated(res.brand);
      setFeedback({ type: 'ok', text: 'فایل برند با موفقیت آپلود و در تمام بخش‌های سایت به‌روزرسانی شد.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setUploadingSlot('');
    }
  }

  const activeHeaderLogo = form.logo_header || form.logo_main;
  const activeTicketLogo = form.logo_ticket || form.logo_main;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">هویت بصری و برندینگ TIKAMA</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            مدیریت کامل لوگوها، آیکون‌ها، رنگ‌بندی و فونت با پیش‌نمایش زنده و Cache Busting خودکار (فقط Super Admin)
          </p>
        </div>
        <span className="text-xs font-data text-slate-400">Asset Version: v{form.asset_version}</span>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Live Multi-Context Preview */}
      <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-4">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">پیش‌نمایش زنده پیش از ذخیره در ۵ بستر</div>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          {[
            { title: 'هدر دسکتاپ', logo: activeHeaderLogo, bg: '#090B14', text: '#F8FAFC' },
            { title: 'هدر موبایل', logo: activeHeaderLogo, bg: '#121524', text: '#F8FAFC' },
            { title: 'پنل مدیریت', logo: form.logo_admin || form.logo_main, bg: '#0F172A', text: '#F8FAFC' },
            { title: 'پنل نمایندگان', logo: form.logo_rep || form.logo_main, bg: '#111827', text: '#F8FAFC' },
            { title: 'بلیت دیجیتال', logo: activeTicketLogo, bg: '#FFFFFF', text: '#0F172A' },
          ].map((box) => (
            <div
              key={box.title}
              style={{ backgroundColor: box.bg, color: box.text }}
              className="p-3.5 rounded-xl border border-slate-200/20 flex flex-col justify-between gap-3 min-h-[96px]"
            >
              <span className="text-[10px] opacity-70">{box.title}</span>
              <div className="flex items-center justify-between gap-2">
                {box.logo ? (
                  <img src={brandAssetUrl(box.logo, form.asset_version)} alt={box.title} className="h-6 object-contain" />
                ) : (
                  <span className="font-bold text-xs truncate">{form.brand_name}</span>
                )}
                <span className="w-5 h-5 rounded-md shrink-0" style={{ backgroundColor: form.primary_color }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Colors, Typography & Contact Form */}
      <form onSubmit={handleSave} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-6">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Palette className="w-4 h-4 text-[var(--tikama-primary)]" />
          <span>اطلاعات برند، رنگ‌بندی و فونت</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs text-slate-500">نام رسمی برند</label>
            <input
              value={form.brand_name}
              onChange={(e) => setForm({ ...form, brand_name: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">شعار برند</label>
            <input
              value={form.slogan}
              onChange={(e) => setForm({ ...form, slogan: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">دامنه رسمی</label>
            <input
              dir="ltr"
              value={form.domain || ''}
              onChange={(e) => setForm({ ...form, domain: e.target.value })}
              placeholder="tikama.ir"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">تلفن پشتیبانی</label>
            <input
              dir="ltr"
              value={form.contact_phone || ''}
              onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">ایمیل رسمی</label>
            <input
              dir="ltr"
              value={form.contact_email || ''}
              onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-500">فونت اصلی رابط کاربری</label>
            <select
              value={form.font_family}
              onChange={(e) => setForm({ ...form, font_family: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
            >
              <option value="Vazirmatn">Vazirmatn (وزیرمتن مدرن)</option>
              <option value="Estedad">Estedad (استعداد)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { key: 'primary_color', label: 'رنگ اصلی (Primary)' },
            { key: 'secondary_color', label: 'رنگ مکمل (Secondary)' },
            { key: 'accent_color', label: 'رنگ تأکیدی (Accent)' },
            { key: 'button_color', label: 'رنگ دکمه‌ها (CTA)' },
          ].map((c) => (
            <div key={c.key} className="space-y-1.5">
              <label className="text-xs text-slate-500">{c.label}</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={String((form as any)[c.key] || '#7C3AED')}
                  onChange={(e) => setForm({ ...form, [c.key]: e.target.value })}
                  className="h-10 w-10 rounded-lg cursor-pointer bg-transparent"
                />
                <input
                  dir="ltr"
                  value={String((form as any)[c.key] || '')}
                  onChange={(e) => setForm({ ...form, [c.key]: e.target.value })}
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-data"
                />
              </div>
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          style={{ backgroundColor: form.button_color }}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'در حال ذخیره...' : 'ذخیره و انتشار آنی هویت بصری'}</span>
        </button>
      </form>

      {/* Logo Upload Grid (All 9 Required Slots) */}
      <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">مدیریت ۹ جایگاه لوگو (PNG، WebP، JPG، ICO)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {LOGO_SLOTS.map((slot) => {
            const current = String(form[slot.key] || '');
            return (
              <div key={slot.key} className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{slot.label}</div>
                  {current ? (
                    <img src={brandAssetUrl(current, form.asset_version)} alt={slot.label} className="h-7 object-contain mt-1" />
                  ) : (
                    <div className="text-[11px] text-slate-400">تایپوگرافی پیش‌فرض</div>
                  )}
                </div>
                <label className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingSlot === slot.key ? '...' : 'آپلود'}</span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg,image/x-icon"
                    className="hidden"
                    onChange={(e) => handleUpload(String(slot.key), e.target.files?.[0])}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </div>

      {/* Icons Grid (Favicon, PWA, Android, iOS, Browser, Shortcut) */}
      <div className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">مدیریت آیکون‌های مرورگر، موبایل و PWA</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {ICON_SLOTS.map((slot) => {
            const current = String(form[slot.key] || '');
            return (
              <div key={slot.key} className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {current ? (
                    <img src={brandAssetUrl(current, form.asset_version)} alt={slot.label} className="w-8 h-8 rounded object-contain bg-white/5 p-1" />
                  ) : (
                    <div className="w-8 h-8 rounded bg-slate-200 dark:bg-white/5 flex items-center justify-center text-[10px] font-data text-slate-400">ICO</div>
                  )}
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{slot.label}</span>
                </div>
                <label className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-white/15 cursor-pointer shrink-0">
                  {uploadingSlot === slot.key ? '...' : 'انتخاب'}
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg,image/x-icon"
                    className="hidden"
                    onChange={(e) => handleUpload(String(slot.key), e.target.files?.[0])}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
