import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Monitor,
  Save,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { HomepageIntroSettings } from '../../types/tikama';

interface AdminHomepageIntroManagerProps {
  onChanged?: () => void;
}

const FONT_OPTIONS = [
  { label: 'وزیرمتن (پیش‌فرض سایت)', value: 'Vazirmatn, sans-serif' },
  { label: 'تاهوما', value: 'Tahoma, sans-serif' },
  { label: 'ساده (Sans-Serif)', value: 'sans-serif' },
  { label: 'کلاسیک (Serif)', value: 'serif' },
];

const DEFAULT_INTRO: HomepageIntroSettings = {
  id: 1,
  is_active: 1,
  use_adaptive_theme: 1,
  title: 'تیکاما؛ بلیت تجربه‌های تازه',
  description: 'مرجع خرید آنلاین بلیت تئاتر، کنسرت، سینما و رویدادهای فرهنگی سراسر ایران با انتخاب آنلاین صندلی.',
  title_color: '#0f172a',
  text_color: '#475569',
  title_size: 36,
  text_size: 16,
  font_family: 'Vazirmatn, sans-serif',
  text_align: 'right',
  bg_color: '#ffffff',
  bg_image_url: '',
  padding_y: 44,
  min_height: 0,
  search_enabled: 1,
  search_placeholder: 'جست‌وجوی نام رویداد، سالن یا شهر...',
  search_bg_color: '#ffffff',
  search_text_color: '#0f172a',
  search_font_size: 14,
  search_button_text: 'جست‌وجو',
  search_button_bg: '#3B6BFF',
  search_button_text_color: '#ffffff',
  search_radius: 14,
};

export const AdminHomepageIntroManager: React.FC<AdminHomepageIntroManagerProps> = ({ onChanged }) => {
  const [settings, setSettings] = useState<HomepageIntroSettings>(DEFAULT_INTRO);
  const [showcaseTabs, setShowcaseTabs] = useState({
    showcase_tab_all: '1',
    showcase_tab_featured: '1',
    showcase_tab_popular: '1',
    showcase_tab_special: '1',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingTabs, setSavingTabs] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiRequest<{ intro: HomepageIntroSettings }>('/api/admin/homepage-intro'),
      apiRequest<{ settings: Record<string, string> }>('/api/admin/settings'),
    ])
      .then(([introRes, sysRes]) => {
        if (introRes.intro) setSettings({ ...DEFAULT_INTRO, ...introRes.intro });
        const s = sysRes.settings || {};
        setShowcaseTabs({
          showcase_tab_all: s.showcase_tab_all === '0' ? '0' : '1',
          showcase_tab_featured: s.showcase_tab_featured === '0' ? '0' : '1',
          showcase_tab_popular: s.showcase_tab_popular === '0' ? '0' : '1',
          showcase_tab_special: s.showcase_tab_special === '0' ? '0' : '1',
        });
      })
      .catch((err: any) => setError(err.message || 'خطا در دریافت تنظیمات بخش معرفی'))
      .finally(() => setLoading(false));
  }, []);

  const updateField = <K extends keyof HomepageIntroSettings>(key: K, val: HomepageIntroSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
  };

  const handleBgImageUpload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name);
      fd.append('folder', 'homepage');
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', {
        method: 'POST',
        body: fd,
      });
      updateField('bg_image_url', res.url);
    } catch (err: any) {
      setError(err.message || 'خطا در آپلود تصویر پس‌زمینه');
    } finally {
      setUploading(false);
    }
  };

  const handleClearIntroText = async () => {
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const next = { ...settings, title: '', description: '' };
      const res = await apiRequest<{ intro: HomepageIntroSettings }>('/api/admin/homepage-intro', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      if (res.intro) setSettings({ ...DEFAULT_INTRO, ...res.intro });
      setFeedback('متن و عنوان معرفی صفحه اصلی با موفقیت حذف شد و فضای اضافی آن از صفحه اصلی برداشته شد.');
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در حذف متن معرفی');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleShowcaseTab = async (key: keyof typeof showcaseTabs) => {
    const nextVal = showcaseTabs[key] === '1' ? '0' : '1';
    const nextTabs = { ...showcaseTabs, [key]: nextVal };
    setShowcaseTabs(nextTabs);
    setSavingTabs(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ [key]: nextVal }),
      });
      setFeedback('تنظیمات نمایش تب‌های صفحه اصلی با موفقیت ذخیره شد.');
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در ذخیره تنظیمات تب‌ها');
    } finally {
      setSavingTabs(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest<{ intro: HomepageIntroSettings }>('/api/admin/homepage-intro', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      if (res.intro) setSettings({ ...DEFAULT_INTRO, ...res.intro });
      setFeedback('تنظیمات بخش معرفی صفحه اصلی با موفقیت در دیتابیس ذخیره و روی سایت اعمال شد.');
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در ذخیره تنظیمات');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-center text-xs font-bold text-slate-500">
        در حال بارگذاری تنظیمات بخش معرفی صفحه اصلی...
      </div>
    );
  }

  const alignClass =
    settings.text_align === 'center'
      ? 'items-center text-center'
      : settings.text_align === 'left'
        ? 'items-end text-left'
        : 'items-start text-right';

  return (
    <form onSubmit={handleSave} className="space-y-6 text-xs">
      {/* Header & Master Toggle */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--tikama-primary)]" />
            مدیریت بخش معرفی صفحه اصلی و نوار جست‌وجو
          </h2>
          <p className="text-slate-500 mt-1">
            شخصی‌سازی کامل متن، تایپوگرافی، پس‌زمینه و نوار جست‌وجوی بخش بالای صفحه اصلی یا مخفی‌سازی کامل آن بدون ایجاد فضای خالی.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => updateField('is_active', settings.is_active ? 0 : 1)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold border transition cursor-pointer ${
              settings.is_active
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200 dark:bg-white/10 border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'
            }`}
          >
            {settings.is_active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>{settings.is_active ? 'نمایش در صفحه اصلی: فعال' : 'نمایش در صفحه اصلی: غیرفعال (مخفی کامل)'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleClearIntroText}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 font-extrabold hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>حذف کامل متن معرفی</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره و انتشار تغییرات'}</span>
          </button>
        </div>
      </div>

      {/* Independent Showcase Tabs Manager */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-sm text-slate-900 dark:text-white">
              مدیریت مستقل تب‌های فهرست اجراها در صفحه اصلی
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              هر تب را می‌توانید بدون حذف داده‌ها به‌صورت مستقل فعال یا غیرفعال کنید؛ تب غیرفعال بدون ایجاد فضای خالی از صفحه اصلی مخفی می‌شود.
            </p>
          </div>
          {savingTabs && <span className="text-[11px] text-[#3B6BFF] font-bold">در حال ذخیره...</span>}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(
            [
              { key: 'showcase_tab_all', label: 'همه اجراها' },
              { key: 'showcase_tab_featured', label: 'برگزیده‌ها' },
              { key: 'showcase_tab_popular', label: 'پرمخاطب' },
              { key: 'showcase_tab_special', label: 'پیشنهاد ویژه' },
            ] as const
          ).map((t) => {
            const active = showcaseTabs[t.key] === '1';
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleToggleShowcaseTab(t.key)}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 font-bold transition cursor-pointer ${
                  active
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
                }`}
              >
                <span>{t.label}</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-white/70 dark:bg-black/30">
                  {active ? 'فعال' : 'مخفی'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Preview Panel */}
      <div className="p-5 rounded-2xl bg-slate-100/90 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-2">
            <Eye className="w-4 h-4 text-[var(--tikama-primary)]" />
            پیش‌نمایش زنده بخش معرفی
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] p-0.5">
            <button
              type="button"
              onClick={() => setPreviewMode('desktop')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold ${
                previewMode === 'desktop' ? 'bg-slate-900 text-white' : 'text-slate-500'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              دسکتاپ
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('mobile')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold ${
                previewMode === 'mobile' ? 'bg-slate-900 text-white' : 'text-slate-500'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              موبایل
            </button>
          </div>
        </div>

        <div className={`mx-auto transition-all ${previewMode === 'mobile' ? 'max-w-[390px]' : 'w-full'}`}>
          {!settings.is_active ? (
            <div className="p-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 bg-white/70 dark:bg-white/5 text-center space-y-1">
              <div className="font-extrabold text-slate-700 dark:text-slate-200">بخش معرفی صفحه اصلی غیرفعال است</div>
              <p className="text-[11px] text-slate-500">
                در صفحه اصلی سایت هیچ عنوان، متن، نوار جست‌وجو یا فضای خالی از این بخش نمایش داده نخواهد شد و بخش جست‌وجو در نوار فهرست رویدادها در دسترس باقی می‌ماند.
              </p>
            </div>
          ) : (
            <div
              className={`rounded-2xl overflow-hidden border border-slate-200/80 dark:border-white/10 shadow-xs relative ${
                settings.use_adaptive_theme !== 0 ? 'bg-white dark:bg-[#0D1017]' : ''
              }`}
              style={{
                backgroundColor: settings.use_adaptive_theme === 0 ? settings.bg_color || '#ffffff' : undefined,
                backgroundImage: settings.bg_image_url ? `url(${settings.bg_image_url})` : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                paddingTop: `${settings.padding_y}px`,
                paddingBottom: `${settings.padding_y}px`,
                minHeight: settings.min_height > 0 ? `${settings.min_height}px` : undefined,
                fontFamily: settings.font_family || 'Vazirmatn, sans-serif',
              }}
            >
              <div className={`px-6 sm:px-10 flex flex-col justify-center gap-4 ${alignClass}`}>
                {settings.title?.trim() ? (
                  <h1
                    style={{
                      color: settings.use_adaptive_theme === 0 ? settings.title_color : undefined,
                      fontSize: `${previewMode === 'mobile' ? Math.max(20, Math.round(settings.title_size * 0.72)) : settings.title_size}px`,
                      lineHeight: 1.3,
                    }}
                    className="font-black max-w-3xl text-[#0E1320] dark:text-[#F4F6FA]"
                  >
                    {settings.title}
                  </h1>
                ) : null}
                {settings.description?.trim() && (
                  <p
                    style={{
                      color: settings.use_adaptive_theme === 0 ? settings.text_color : undefined,
                      fontSize: `${settings.text_size}px`,
                      lineHeight: 1.8,
                    }}
                    className="max-w-2xl text-[#5A6478] dark:text-[#8F99AD]"
                  >
                    {settings.description}
                  </p>
                )}
                {!settings.title?.trim() && !settings.description?.trim() && (
                  <div className="text-[11px] text-slate-400">
                    متن معرفی خالی است (بلوک متن در صفحه اصلی نمایش داده نمی‌شود).
                  </div>
                )}
                {Boolean(settings.search_enabled) && (
                  <div
                    className="w-full max-w-2xl flex items-center gap-2 p-1.5 shadow-sm border border-slate-200/80"
                    style={{
                      backgroundColor: settings.search_bg_color,
                      borderRadius: `${settings.search_radius}px`,
                    }}
                  >
                    <Search className="w-4 h-4 mr-2 shrink-0 opacity-50" style={{ color: settings.search_text_color }} />
                    <input
                      readOnly
                      value=""
                      placeholder={settings.search_placeholder}
                      style={{
                        color: settings.search_text_color,
                        fontSize: `${settings.search_font_size}px`,
                      }}
                      className="flex-1 bg-transparent outline-none py-2 px-1"
                    />
                    <span
                      style={{
                        backgroundColor: settings.search_button_bg,
                        color: settings.search_button_text_color,
                        borderRadius: `${Math.max(4, settings.search_radius - 4)}px`,
                        fontSize: `${settings.search_font_size}px`,
                      }}
                      className="px-4 py-2 font-bold shrink-0"
                    >
                      {settings.search_button_text || 'جست‌وجو'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3-Section Form Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Content & Typography */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
          <h3 className="font-black text-sm text-slate-900 dark:text-white border-b border-slate-100 dark:border-white/10 pb-2.5">
            ۱. متن‌ها، رنگ‌ها و تایپوگرافی
          </h3>
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">عنوان اصلی</label>
            <input
              value={settings.title}
              onChange={(e) => updateField('title', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">متن توضیح زیرعنوان</label>
            <textarea
              rows={3}
              value={settings.description}
              onChange={(e) => updateField('description', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">فونت بخش</label>
              <select
                value={settings.font_family}
                onChange={(e) => updateField('font_family', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">چینش (تراز متن)</label>
              <select
                value={settings.text_align}
                onChange={(e) => updateField('text_align', e.target.value as HomepageIntroSettings['text_align'])}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
              >
                <option value="right">راست‌چین</option>
                <option value="center">وسط‌چین</option>
                <option value="left">چپ‌چین</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رنگ عنوان</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={settings.title_color}
                  onChange={(e) => updateField('title_color', e.target.value)}
                  className="h-9 w-12 rounded-lg border border-slate-200 cursor-pointer"
                />
                <input
                  dir="ltr"
                  value={settings.title_color}
                  onChange={(e) => updateField('title_color', e.target.value)}
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رنگ متن توضیح</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={settings.text_color}
                  onChange={(e) => updateField('text_color', e.target.value)}
                  className="h-9 w-12 rounded-lg border border-slate-200 cursor-pointer"
                />
                <input
                  dir="ltr"
                  value={settings.text_color}
                  onChange={(e) => updateField('text_color', e.target.value)}
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-mono"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                اندازه فونت عنوان ({settings.title_size}px)
              </label>
              <input
                type="range"
                min={20}
                max={56}
                value={settings.title_size}
                onChange={(e) => updateField('title_size', Number(e.target.value))}
                className="w-full accent-[#3B6BFF]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                اندازه فونت توضیح ({settings.text_size}px)
              </label>
              <input
                type="range"
                min={12}
                max={24}
                value={settings.text_size}
                onChange={(e) => updateField('text_size', Number(e.target.value))}
                className="w-full accent-[#3B6BFF]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.use_adaptive_theme !== 0}
              onChange={(e) => updateField('use_adaptive_theme', e.target.checked ? 1 : 0)}
            />
            <div>
              <div className="font-bold text-slate-800 dark:text-white">تطبیق خودکار رنگ‌ها با حالت روشن و تاریک (توصیه‌شده)</div>
              <div className="text-[11px] text-slate-500">در صورت فعال بودن، رنگ متن و پس‌زمینه به‌صورت خودکار در Dark Mode و Light Mode با کنتراست استاندارد نمایش داده می‌شود.</div>
            </div>
          </label>
        </div>

        {/* 2. Background, Dimensions & Search Bar */}
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <h3 className="font-black text-sm text-slate-900 dark:text-white border-b border-slate-100 dark:border-white/10 pb-2.5 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#3B6BFF]" />
              ۲. پس‌زمینه و ابعاد بخش
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">رنگ پس‌زمینه</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.bg_color || '#ffffff'}
                    onChange={(e) => updateField('bg_color', e.target.value)}
                    className="h-9 w-12 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    dir="ltr"
                    value={settings.bg_color}
                    onChange={(e) => updateField('bg_color', e.target.value)}
                    className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  فاصله عمودی بالا/پایین ({settings.padding_y}px)
                </label>
                <input
                  type="range"
                  min={12}
                  max={120}
                  value={settings.padding_y}
                  onChange={(e) => updateField('padding_y', Number(e.target.value))}
                  className="w-full accent-[#3B6BFF] mt-2"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                حداقل ارتفاع بخش ({settings.min_height === 0 ? 'خودکار' : `${settings.min_height}px`})
              </label>
              <input
                type="range"
                min={0}
                max={480}
                step={20}
                value={settings.min_height}
                onChange={(e) => updateField('min_height', Number(e.target.value))}
                className="w-full accent-rose-600"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">تصویر پس‌زمینه اختیاری</label>
              <div className="flex items-center gap-2">
                <input
                  dir="ltr"
                  value={settings.bg_image_url || ''}
                  onChange={(e) => updateField('bg_image_url', e.target.value)}
                  placeholder="/uploads/... یا https://..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
                <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? '...' : 'آپلود'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleBgImageUpload(e.target.files?.[0] || null)}
                  />
                </label>
                {settings.bg_image_url && (
                  <button
                    type="button"
                    onClick={() => updateField('bg_image_url', '')}
                    className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                    title="حذف تصویر پس‌زمینه"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-2.5">
              <h3 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Search className="w-4 h-4 text-[#3B6BFF]" />
                ۳. تنظیمات نوار جست‌وجو
              </h3>
              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.search_enabled)}
                  onChange={(e) => updateField('search_enabled', e.target.checked ? 1 : 0)}
                />
                نمایش نوار جست‌وجو در این بخش
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">متن راهنما (Placeholder)</label>
                <input
                  value={settings.search_placeholder}
                  onChange={(e) => updateField('search_placeholder', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">متن دکمه جست‌وجو</label>
                <input
                  value={settings.search_button_text}
                  onChange={(e) => updateField('search_button_text', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="space-y-1">
                <span className="block font-bold text-slate-600 dark:text-slate-300">زمینه فیلد</span>
                <input
                  type="color"
                  value={settings.search_bg_color}
                  onChange={(e) => updateField('search_bg_color', e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-bold text-slate-600 dark:text-slate-300">رنگ متن</span>
                <input
                  type="color"
                  value={settings.search_text_color}
                  onChange={(e) => updateField('search_text_color', e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-bold text-slate-600 dark:text-slate-300">زمینه دکمه</span>
                <input
                  type="color"
                  value={settings.search_button_bg}
                  onChange={(e) => updateField('search_button_bg', e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-bold text-slate-600 dark:text-slate-300">متن دکمه</span>
                <input
                  type="color"
                  value={settings.search_button_text_color}
                  onChange={(e) => updateField('search_button_text_color', e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 cursor-pointer"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  اندازه فونت جست‌وجو ({settings.search_font_size}px)
                </label>
                <input
                  type="range"
                  min={12}
                  max={20}
                  value={settings.search_font_size}
                  onChange={(e) => updateField('search_font_size', Number(e.target.value))}
                  className="w-full accent-rose-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  گردی گوشه‌ها ({settings.search_radius}px)
                </label>
                <input
                  type="range"
                  min={4}
                  max={32}
                  value={settings.search_radius}
                  onChange={(e) => updateField('search_radius', Number(e.target.value))}
                  className="w-full accent-rose-600"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
};
