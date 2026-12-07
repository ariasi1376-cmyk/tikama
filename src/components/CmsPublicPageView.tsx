import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  ExternalLink,
  HelpCircle,
  Mail,
  MapPin,
  Phone,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { formatJalaliFromIso, formatNumberFa } from '../lib/api';
import type { CmsAboutSection, CmsContactInfo, CmsPageDetail, FaqItem } from '../types/tikama';
import { RichContentRenderer } from './RichContentRenderer';

interface CmsPublicPageViewProps {
  page: CmsPageDetail & { faqItems?: FaqItem[] };
  onBack: () => void;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export const CmsPublicPageView: React.FC<CmsPublicPageViewProps> = ({ page, onBack }) => {
  const [openFaqId, setOpenFaqId] = useState<number | null>(() => page.faqItems?.[0]?.id ?? null);

  const contactInfo = useMemo(
    () =>
      parseJson<CmsContactInfo>(page.contact_info_json, {
        phone: '',
        email: '',
        address: '',
        working_hours: '',
        support_info: '',
        intro_text: '',
        socials: [],
      }),
    [page.contact_info_json]
  );

  const aboutSections = useMemo(
    () => parseJson<CmsAboutSection[]>(page.about_sections_json, []),
    [page.about_sections_json]
  );

  const faqItems = useMemo(
    () => (Array.isArray(page.faqItems) ? page.faqItems.filter((f) => Boolean(f.is_active)) : []),
    [page.faqItems]
  );

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به صفحه اصلی</span>
        </button>

        {page.slug === 'terms' && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold font-data">
            <Scale className="w-3.5 h-3.5" />
            <span>نسخه {formatNumberFa(page.current_version || 1)}</span>
            {page.published_at && <span>· انتشار: {formatJalaliFromIso(page.published_at)}</span>}
          </div>
        )}
      </div>

      {/* Page Header */}
      <header className="space-y-2 border-b border-slate-200 dark:border-white/10 pb-6">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-tight">
          {page.title}
        </h1>
        {page.slug === 'contact' && contactInfo.intro_text && (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
            {contactInfo.intro_text}
          </p>
        )}
      </header>

      {/* Structured Contact Cards */}
      {page.slug === 'contact' && (
        <section className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {contactInfo.phone && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-600 shrink-0">
                  <Phone className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">تلفن پشتیبانی</div>
                  <a
                    href={`tel:${contactInfo.phone.replace(/\s+/g, '')}`}
                    dir="ltr"
                    className="text-base font-extrabold text-slate-900 dark:text-white font-data hover:text-rose-600 mt-1 block"
                  >
                    {contactInfo.phone}
                  </a>
                </div>
              </div>
            )}

            {contactInfo.email && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-600 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">ایمیل رسمی</div>
                  <a
                    href={`mailto:${contactInfo.email}`}
                    dir="ltr"
                    className="text-base font-extrabold text-slate-900 dark:text-white font-data hover:text-sky-600 mt-1 block break-all"
                  >
                    {contactInfo.email}
                  </a>
                </div>
              </div>
            )}

            {contactInfo.address && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-start gap-3.5 sm:col-span-2">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 shrink-0">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">نشانی دفتر</div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1 leading-relaxed">
                    {contactInfo.address}
                  </p>
                </div>
              </div>
            )}

            {contactInfo.working_hours && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">ساعات پاسخگویی</div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-1">
                    {contactInfo.working_hours}
                  </p>
                </div>
              </div>
            )}

            {contactInfo.support_info && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-violet-500/10 text-violet-600 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-400">راهنمای پشتیبانی</div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                    {contactInfo.support_info}
                  </p>
                </div>
              </div>
            )}
          </div>

          {Array.isArray(contactInfo.socials) && contactInfo.socials.filter((s) => s.label && s.url).length > 0 && (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 flex flex-wrap items-center gap-3">
              <span className="text-xs font-extrabold text-slate-500 ml-2">شبکه‌های اجتماعی رسمی:</span>
              {contactInfo.socials
                .filter((s) => s.label && /^https?:\/\//i.test(s.url))
                .map((s, idx) => (
                  <a
                    key={idx}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-rose-500 transition"
                  >
                    <span>{s.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-60" />
                  </a>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Main Rich Text Content */}
      {page.content && page.content.trim() && (
        <section className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
          <RichContentRenderer
            html={page.content}
            styleConfig={page.content_style_json}
            className="text-sm text-slate-700 dark:text-slate-200"
          />
        </section>
      )}

      {/* Interactive FAQ Accordions */}
      {page.slug === 'faq' && faqItems.length > 0 && (
        <section className="space-y-3" aria-label="پرسش‌های متداول">
          {faqItems.map((item, idx) => {
            const isOpen = openFaqId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 overflow-hidden transition"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                  className="w-full px-5 py-4 text-right flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-white/5 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-rose-500/10 text-rose-600 text-xs font-black font-data flex items-center justify-center shrink-0">
                      {formatNumberFa(idx + 1)}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                      {item.question}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-rose-600' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 pt-1 border-t border-slate-100 dark:border-white/5">
                    <RichContentRenderer
                      html={item.answer_html}
                      className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {page.slug === 'faq' && faqItems.length === 0 && !page.content?.trim() && (
        <div className="p-10 rounded-2xl bg-slate-50 dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-center space-y-2">
          <HelpCircle className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز سوال متداولی منتشر نشده است.</p>
        </div>
      )}

      {/* Structured About Sections */}
      {page.slug === 'about' && aboutSections.length > 0 && (
        <section className="space-y-6">
          {aboutSections.map((sec, idx) => (
            <article
              key={sec.id || idx}
              className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center"
            >
              <div className={sec.image_url ? 'md:col-span-7 space-y-3' : 'md:col-span-12 space-y-3'}>
                {sec.title && (
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">{sec.title}</h2>
                )}
                {sec.body && (
                  <p className="text-sm leading-8 text-slate-600 dark:text-slate-300 whitespace-pre-line">
                    {sec.body}
                  </p>
                )}
              </div>
              {sec.image_url && (
                <div className="md:col-span-5">
                  <img
                    src={sec.image_url}
                    alt={sec.title || 'درباره تیکاما'}
                    referrerPolicy="no-referrer"
                    className="w-full h-56 object-cover rounded-xl border border-slate-200 dark:border-white/10"
                  />
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
};
