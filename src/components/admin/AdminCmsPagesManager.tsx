import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  EyeOff,
  FileText,
  Globe,
  HelpCircle,
  History,
  Info,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, getAuthToken } from '../../lib/api';
import type {
  CmsAboutSection,
  CmsContactInfo,
  CmsPageDetail,
  CmsPageVersion,
  FaqItem,
  RichTextStyle,
} from '../../types/tikama';
import { RichTextEditor } from './RichTextEditor';

interface AdminCmsPagesManagerProps {
  onChanged?: () => void;
}

type ManagedSlug = 'faq' | 'contact' | 'terms' | 'about' | 'sections';

const PAGE_TABS: { slug: ManagedSlug; label: string; icon: React.ElementType; path?: string }[] = [
  { slug: 'faq', label: 'سوالات متداول', icon: HelpCircle, path: '/faq' },
  { slug: 'contact', label: 'تماس با ما', icon: Phone, path: '/contact' },
  { slug: 'terms', label: 'قوانین و مقررات خرید بلیت', icon: Scale, path: '/terms' },
  { slug: 'about', label: 'درباره تیکاما', icon: Info, path: '/about' },
  { slug: 'sections', label: 'بخش‌های صفحه اصلی', icon: Globe },
];

const DEFAULT_CONTACT: CmsContactInfo = {
  phone: '',
  email: '',
  address: '',
  working_hours: '',
  support_info: '',
  intro_text: '',
  socials: [],
};

const DEFAULT_STYLE: RichTextStyle = {
  text_color: '#1e293b',
  bg_color: 'transparent',
  font_size: 15,
  font_family: 'Vazirmatn, sans-serif',
  line_height: 1.95,
  paragraph_gap: 12,
  text_align: 'right',
  display_mode: 'plain',
};

function parseJsonSafe<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export const AdminCmsPagesManager: React.FC<AdminCmsPagesManagerProps> = ({ onChanged }) => {
  const [activeTab, setActiveTab] = useState<ManagedSlug>('faq');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Active Page State
  const [pageDetail, setPageDetail] = useState<CmsPageDetail | null>(null);
  const [versions, setVersions] = useState<CmsPageVersion[]>([]);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [contentStyle, setContentStyle] = useState<RichTextStyle>(DEFAULT_STYLE);
  const [changeNote, setChangeNote] = useState('');

  // Contact Structured Fields
  const [contactInfo, setContactInfo] = useState<CmsContactInfo>(DEFAULT_CONTACT);

  // About Structured Sections
  const [aboutSections, setAboutSections] = useState<CmsAboutSection[]>([]);
  const [uploadingSectionIdx, setUploadingSectionIdx] = useState<number | null>(null);

  // FAQ Items
  const [faqItems, setFaqItems] = useState<FaqItem[]>([]);
  const [newFaq, setNewFaq] = useState({ question: '', answer_html: '', is_active: true });
  const [editingFaqId, setEditingFaqId] = useState<number | null>(null);
  const [editingFaqDraft, setEditingFaqDraft] = useState({ question: '', answer_html: '', is_active: true });

  // Homepage Sections Toggles
  const [homeSections, setHomeSections] = useState<any[]>([]);

  const loadPage = async (slug: ManagedSlug) => {
    setLoading(true);
    setError('');
    setFeedback('');
    try {
      if (slug === 'sections') {
        const res = await apiRequest<{ sections: any[] }>('/api/admin/cms');
        setHomeSections(res.sections || []);
        return;
      }
      const res = await apiRequest<{ page: CmsPageDetail }>(`/api/admin/cms/pages/${slug}`);
      const p = res.page;
      setPageDetail(p);
      setVersions(p.versions || []);
      setDraftTitle(p.draft_title || p.title || '');
      setDraftContent(p.draft_content || p.content || '');
      setContentStyle({ ...DEFAULT_STYLE, ...parseJsonSafe<RichTextStyle>(p.content_style_json, DEFAULT_STYLE) });
      setContactInfo({ ...DEFAULT_CONTACT, ...parseJsonSafe<CmsContactInfo>(p.contact_info_json, DEFAULT_CONTACT) });
      setAboutSections(parseJsonSafe<CmsAboutSection[]>(p.about_sections_json, []));
      if (slug === 'faq') {
        setFaqItems(p.faqItems || []);
      }
    } catch (err: any) {
      setError(err.message || 'خطا در بارگذاری اطلاعات صفحه');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPage(activeTab);
  }, [activeTab]);

  const buildPayload = () => ({
    title: draftTitle.trim(),
    content: draftContent,
    content_style: contentStyle,
    contact_info: activeTab === 'contact' ? contactInfo : undefined,
    about_sections: activeTab === 'about' ? aboutSections : undefined,
    change_note: changeNote.trim(),
  });

  const handleSaveDraft = async () => {
    if (activeTab === 'sections') return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest(`/api/admin/cms/pages/${activeTab}/draft`, {
        method: 'PUT',
        body: JSON.stringify(buildPayload()),
      });
      setFeedback('پیش‌نویس در دیتابیس ذخیره شد (نسخه عمومی سایت تا زمان انتشار بدون تغییر باقی ماند).');
      await loadPage(activeTab);
    } catch (err: any) {
      setError(err.message || 'خطا در ذخیره پیش‌نویس');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (activeTab === 'sections') return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest<{ versionNumber: number }>(`/api/admin/cms/pages/${activeTab}/publish`, {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setChangeNote('');
      setFeedback(`نسخه ${formatNumberFa(res.versionNumber)} با موفقیت منتشر و در تاریخچه نسخه‌ها ثبت شد.`);
      await loadPage(activeTab);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در انتشار صفحه');
    } finally {
      setSaving(false);
    }
  };

  const handleUnpublish = async () => {
    if (activeTab === 'sections') return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest(`/api/admin/cms/pages/${activeTab}/unpublish`, { method: 'POST' });
      setFeedback('انتشار این صفحه متوقف شد.');
      await loadPage(activeTab);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در توقف انتشار');
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = async (versionId: number) => {
    if (activeTab === 'sections') return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await apiRequest<{ versionNumber: number }>(
        `/api/admin/cms/pages/${activeTab}/revert/${versionId}`,
        { method: 'POST' }
      );
      setFeedback(`بازگشت به نسخه انتخابی انجام شد و نسخه جدید شماره ${formatNumberFa(res.versionNumber)} ثبت گردید.`);
      await loadPage(activeTab);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'خطا در بازگشت نسخه');
    } finally {
      setSaving(false);
    }
  };

  // FAQ CRUD handlers
  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFaq.question.trim() || !newFaq.answer_html.trim()) {
      setError('متن سوال و پاسخ هر دو الزامی هستند.');
      return;
    }
    setError('');
    try {
      const res = await apiRequest<{ items: FaqItem[] }>('/api/admin/faq', {
        method: 'POST',
        body: JSON.stringify(newFaq),
      });
      setFaqItems(res.items || []);
      setNewFaq({ question: '', answer_html: '', is_active: true });
      setFeedback('سوال جدید به لیست سوالات متداول اضافه شد.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdateFaq = async (id: number) => {
    setError('');
    try {
      const res = await apiRequest<{ items: FaqItem[] }>(`/api/admin/faq/${id}`, {
        method: 'PUT',
        body: JSON.stringify(editingFaqDraft),
      });
      setFaqItems(res.items || []);
      setEditingFaqId(null);
      setFeedback('سوال متداول به‌روزرسانی شد.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleToggleFaqActive = async (item: FaqItem) => {
    const res = await apiRequest<{ items: FaqItem[] }>(`/api/admin/faq/${item.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        question: item.question,
        answer_html: item.answer_html,
        is_active: !item.is_active,
      }),
    });
    setFaqItems(res.items || []);
  };

  const handleDeleteFaq = async (id: number) => {
    const res = await apiRequest<{ items: FaqItem[] }>(`/api/admin/faq/${id}`, { method: 'DELETE' });
    setFaqItems(res.items || []);
    setFeedback('سوال از لیست حذف شد.');
  };

  const handleMoveFaq = async (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= faqItems.length) return;
    const reordered = [...faqItems];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    setFaqItems(reordered);
    const res = await apiRequest<{ items: FaqItem[] }>('/api/admin/faq/reorder', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds: reordered.map((x) => x.id) }),
    });
    setFaqItems(res.items || reordered);
  };

  // About section image upload
  const handleUploadAboutSectionImage = async (idx: number, file: File | null) => {
    if (!file) return;
    setUploadingSectionIdx(idx);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name);
      fd.append('folder', 'about');
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', { method: 'POST', body: fd });
      setAboutSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, image_url: res.url } : sec)));
    } catch (err: any) {
      setError(err.message || 'خطا در آپلود تصویر');
    } finally {
      setUploadingSectionIdx(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header + Page Switcher */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-[var(--tikama-primary)]" />
              مدیریت صفحات سایت (CMS حرفه‌ای)
            </h2>
            <p className="text-slate-500 mt-0.5">
              ویرایش بدون کدنویسی سوالات متداول، تماس با ما، قوانین و مقررات (با تاریخچه نسخه‌ها) و درباره تیکاما.
            </p>
          </div>
          {pageDetail && activeTab !== 'sections' && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 rounded-lg font-bold ${
                  pageDetail.is_published
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {pageDetail.is_published
                  ? `منتشرشده · نسخه ${formatNumberFa(pageDetail.current_version || 1)}`
                  : 'پیش‌نویس / منتشرنشده'}
              </span>
              {pageDetail.published_at && (
                <span className="text-[11px] text-slate-500 font-data">
                  آخرین انتشار: {formatJalaliFromIso(pageDetail.published_at)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {PAGE_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.slug;
            return (
              <button
                key={t.slug}
                type="button"
                onClick={() => setActiveTab(t.slug)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--tikama-primary)] text-white shadow-xs'
                    : 'bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.path && <span className="opacity-70 font-mono text-[10px]" dir="ltr">{t.path}</span>}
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

      {loading ? (
        <div className="p-12 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-center text-slate-500 font-bold">
          در حال بارگذاری...
        </div>
      ) : activeTab === 'sections' ? (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">کنترل فعال/غیرفعال‌سازی بخش‌های صفحه اصلی</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {homeSections.map((sec) => (
              <div key={sec.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{sec.title}</div>
                  <div className="text-[11px] text-slate-400 font-data">{sec.section_key}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/admin/homepage-sections/${sec.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({ ...sec, is_active: sec.is_active ? 0 : 1 }),
                    });
                    loadPage('sections');
                    onChanged?.();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    sec.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                  }`}
                >
                  {sec.is_active ? 'فعال' : 'غیرفعال'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Main Editor Column */}
          <div className="xl:col-span-8 space-y-5">
            {activeTab === 'terms' && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-extrabold">نگهداری نسخه‌بندی قانونی خرید بلیت</div>
                <p className="leading-relaxed">
                  هر بار انتشار قوانین جدید، یک نسخه جدید با تاریخ و نام منتشرکننده در دیتابیس ثبت می‌شود. نسخه‌های قبلی هرگز حذف نمی‌شوند و شماره نسخه قوانین پذیرفته‌شده توسط خریدار روی هر سفارش به‌صورت دائمی ثبت می‌گردد.
                </p>
              </div>
            )}

            <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">عنوان صفحه</label>
                <input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] text-sm font-extrabold"
                />
              </div>

              <RichTextEditor
                label={
                  activeTab === 'faq'
                    ? 'متن مقدمه و راهنمای بالای صفحه سوالات متداول'
                    : activeTab === 'contact'
                      ? 'متن تکمیلی و توضیحات صفحه تماس با ما'
                      : activeTab === 'terms'
                        ? 'متن کامل قوانین و مقررات خرید بلیت (با پشتیبانی از جدول و لیست)'
                        : 'متن اصلی درباره تیکاما'
                }
                value={draftContent}
                onChange={setDraftContent}
                styleConfig={contentStyle}
                onStyleChange={setContentStyle}
                showStyleControls
                enableTables
                minHeight={260}
                token={getAuthToken() || undefined}
              />

              {/* Structured Contact Fields */}
              {activeTab === 'contact' && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-4">
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">اطلاعات ساختاریافته تماس با ما</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">شماره تماس پشتیبانی</label>
                      <input
                        dir="ltr"
                        value={contactInfo.phone}
                        onChange={(e) => setContactInfo({ ...contactInfo, phone: e.target.value })}
                        placeholder="021-88901234"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ایمیل پشتیبانی</label>
                      <input
                        dir="ltr"
                        value={contactInfo.email}
                        onChange={(e) => setContactInfo({ ...contactInfo, email: e.target.value })}
                        placeholder="support@tikama.ir"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نشانی دفتر / آدرس</label>
                      <input
                        value={contactInfo.address}
                        onChange={(e) => setContactInfo({ ...contactInfo, address: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ساعات پاسخگویی</label>
                      <input
                        value={contactInfo.working_hours}
                        onChange={(e) => setContactInfo({ ...contactInfo, working_hours: e.target.value })}
                        placeholder="شنبه تا پنج‌شنبه ۹ تا ۲۱"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">توضیح پشتیبانی / پیگیری بلیت</label>
                      <input
                        value={contactInfo.support_info}
                        onChange={(e) => setContactInfo({ ...contactInfo, support_info: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">متن معرفی کوتاه بالای کارت‌های تماس</label>
                      <textarea
                        rows={2}
                        value={contactInfo.intro_text}
                        onChange={(e) => setContactInfo({ ...contactInfo, intro_text: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                      />
                    </div>
                  </div>

                  {/* Social Links */}
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700 dark:text-slate-300">شبکه‌های اجتماعی</span>
                      <button
                        type="button"
                        onClick={() =>
                          setContactInfo((prev) => ({
                            ...prev,
                            socials: [...(prev.socials || []), { label: '', url: 'https://' }],
                          }))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        افزودن شبکه اجتماعی
                      </button>
                    </div>
                    {(contactInfo.socials || []).map((soc, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          value={soc.label}
                          onChange={(e) =>
                            setContactInfo((prev) => ({
                              ...prev,
                              socials: (prev.socials || []).map((s, i) => (i === idx ? { ...s, label: e.target.value } : s)),
                            }))
                          }
                          placeholder="نام (مثلاً اینستاگرام)"
                          className="w-40 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                        />
                        <input
                          dir="ltr"
                          value={soc.url}
                          onChange={(e) =>
                            setContactInfo((prev) => ({
                              ...prev,
                              socials: (prev.socials || []).map((s, i) => (i === idx ? { ...s, url: e.target.value } : s)),
                            }))
                          }
                          placeholder="https://instagram.com/..."
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setContactInfo((prev) => ({
                              ...prev,
                              socials: (prev.socials || []).filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Structured About Sections */}
              {activeTab === 'about' && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                      بخش‌های تصویری و متنی اختصاصی «درباره تیکاما»
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAboutSections((prev) => [
                          ...prev,
                          { id: `sec_${Date.now()}`, title: '', body: '', image_url: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      افزودن بخش جدید
                    </button>
                  </div>
                  {aboutSections.length === 0 ? (
                    <p className="text-slate-500">هیچ بخش اضافه‌ای تعریف نشده است (متن اصلی بالا نمایش داده می‌شود).</p>
                  ) : (
                    aboutSections.map((sec, idx) => (
                      <div key={sec.id || idx} className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-700 dark:text-slate-300">بخش {formatNumberFa(idx + 1)}</span>
                          <button
                            type="button"
                            onClick={() => setAboutSections((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <input
                          value={sec.title}
                          onChange={(e) =>
                            setAboutSections((prev) => prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)))
                          }
                          placeholder="عنوان بخش (مثلاً ماموریت تیکاما)"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14] font-bold"
                        />
                        <textarea
                          rows={3}
                          value={sec.body}
                          onChange={(e) =>
                            setAboutSections((prev) => prev.map((s, i) => (i === idx ? { ...s, body: e.target.value } : s)))
                          }
                          placeholder="توضیحات این بخش..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                        />
                        <div className="flex items-center gap-2">
                          <input
                            dir="ltr"
                            value={sec.image_url || ''}
                            onChange={(e) =>
                              setAboutSections((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, image_url: e.target.value } : s))
                              )
                            }
                            placeholder="تصویر اختیاری بخش (/uploads/...)"
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                          />
                          <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            {uploadingSectionIdx === idx ? '...' : 'آپلود تصویر'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleUploadAboutSectionImage(idx, e.target.files?.[0] || null)}
                            />
                          </label>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Draft / Publish / Unpublish Action Bar */}
              <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                <input
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="یادداشت تغییرات این نسخه (اختیاری، در تاریخچه نسخه‌ها ثبت می‌شود)..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#090B14]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveDraft}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 font-bold hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      ذخیره پیش‌نویس
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handlePublish}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {saving ? 'در حال ذخیره...' : 'انتشار و ثبت نسخه جدید'}
                    </button>
                  </div>
                  {pageDetail?.is_published ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleUnpublish}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 font-bold hover:bg-rose-50 cursor-pointer"
                    >
                      <EyeOff className="w-4 h-4" />
                      توقف انتشار
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Structured FAQ Q&A Manager */}
            {activeTab === 'faq' && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
                <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[var(--tikama-primary)]" />
                  مدیریت پرسش و پاسخ‌های متداول ({formatNumberFa(faqItems.length)} مورد)
                </div>

                {/* Add New FAQ Form */}
                <form onSubmit={handleAddFaq} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 space-y-3">
                  <div className="font-bold text-slate-700 dark:text-slate-200">افزودن سوال و پاسخ جدید</div>
                  <input
                    value={newFaq.question}
                    onChange={(e) => setNewFaq({ ...newFaq, question: e.target.value })}
                    placeholder="متن پرسش (مثلاً چگونه بلیت خریداری‌شده را دریافت کنم؟)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] font-bold"
                  />
                  <textarea
                    rows={3}
                    value={newFaq.answer_html}
                    onChange={(e) => setNewFaq({ ...newFaq, answer_html: e.target.value })}
                    placeholder="متن کامل پاسخ..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                  />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newFaq.is_active}
                        onChange={(e) => setNewFaq({ ...newFaq, is_active: e.target.checked })}
                      />
                      نمایش فعال در صفحه عمومی
                    </label>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white font-bold cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      افزودن به سوالات متداول
                    </button>
                  </div>
                </form>

                {/* Existing FAQ List */}
                <div className="space-y-2.5">
                  {faqItems.length === 0 ? (
                    <p className="text-center py-6 text-slate-500">هنوز سوال متداولی ثبت نشده است.</p>
                  ) : (
                    faqItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#090B14] space-y-2.5"
                      >
                        {editingFaqId === item.id ? (
                          <div className="space-y-2.5">
                            <input
                              value={editingFaqDraft.question}
                              onChange={(e) => setEditingFaqDraft({ ...editingFaqDraft, question: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] font-bold"
                            />
                            <textarea
                              rows={3}
                              value={editingFaqDraft.answer_html}
                              onChange={(e) => setEditingFaqDraft({ ...editingFaqDraft, answer_html: e.target.value })}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524]"
                            />
                            <div className="flex items-center justify-between">
                              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editingFaqDraft.is_active}
                                  onChange={(e) => setEditingFaqDraft({ ...editingFaqDraft, is_active: e.target.checked })}
                                />
                                فعال
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingFaqId(null)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold"
                                >
                                  انصراف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateFaq(item.id)}
                                  className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                                >
                                  ذخیره تغییرات
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 flex-1">
                              <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                                <span className="text-rose-600 font-data">#{formatNumberFa(idx + 1)}</span>
                                <span>{item.question}</span>
                                {!item.is_active && (
                                  <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-[10px] text-slate-500">
                                    غیرفعال
                                  </span>
                                )}
                              </div>
                              <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                {item.answer_html.replace(/<[^>]+>/g, '')}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveFaq(idx, -1)}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 disabled:opacity-30 hover:bg-white cursor-pointer"
                                title="انتقال به بالا"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === faqItems.length - 1}
                                onClick={() => handleMoveFaq(idx, 1)}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 disabled:opacity-30 hover:bg-white cursor-pointer"
                                title="انتقال به پایین"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleFaqActive(item)}
                                className={`px-2 py-1 rounded-lg font-bold cursor-pointer ${
                                  item.is_active ? 'bg-emerald-500/15 text-emerald-700' : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {item.is_active ? 'فعال' : 'مخفی'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFaqId(item.id);
                                  setEditingFaqDraft({
                                    question: item.question,
                                    answer_html: item.answer_html,
                                    is_active: Boolean(item.is_active),
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 font-bold hover:bg-white cursor-pointer"
                              >
                                ویرایش
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFaq(item.id)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="حذف سوال"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Version History Sidebar */}
          <div className="xl:col-span-4 p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
            <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-white/10 pb-2.5">
              <History className="w-4 h-4 text-[var(--tikama-primary)]" />
              تاریخچه نسخه‌های منتشرشده ({formatNumberFa(versions.length)})
            </div>

            {versions.length === 0 ? (
              <p className="text-slate-500 py-4 text-center">هنوز هیچ نسخه‌ای منتشر نشده است.</p>
            ) : (
              <div className="space-y-3 max-h-[640px] overflow-y-auto pl-1">
                {versions.map((ver) => {
                  const isCurrent = pageDetail?.current_version === ver.version_number;
                  return (
                    <div
                      key={ver.id}
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        isCurrent
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B14]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-slate-900 dark:text-white font-data">
                          نسخه {formatNumberFa(ver.version_number)}
                        </span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                            نسخه فعلی سایت
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 space-y-0.5 font-data">
                        <div>تاریخ انتشار: {formatJalaliFromIso(ver.published_at || ver.created_at)}</div>
                        <div>منتشرکننده: {ver.created_by_name || 'مدیر سیستم'}</div>
                        {ver.change_note && <div className="text-slate-700 dark:text-slate-300 font-sans">یادداشت: {ver.change_note}</div>}
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleRevert(ver.id)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#121524] font-bold hover:border-rose-500 hover:text-rose-600 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          بازگشت به این نسخه
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
