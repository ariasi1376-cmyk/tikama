import React from 'react';
import { toPersianDigits } from '../lib/api';
import type { BrandSettings } from '../types/tikama';
import { EnamadBadge } from './EnamadBadge';

interface PublicFooterProps {
  brand: BrandSettings;
  cmsPages: { slug: string; title: string; page_type: string }[];
  enamadConfig?: {
    enabled: boolean;
    code: string;
  };
  onOpenArchive: () => void;
  onOpenCmsPage: (slug: string) => void;
}

export const PublicFooter: React.FC<PublicFooterProps> = ({
  brand,
  cmsPages,
  enamadConfig,
  onOpenArchive,
  onOpenCmsPage,
}) => {
  return (
    <footer className="mt-auto border-t border-slate-200/80 dark:border-white/[0.08] bg-[#F9FAFC] dark:bg-[#090B10]">
      <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-10 py-10">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="space-y-2 max-w-xl">
            <div className="text-base font-extrabold text-[#0E1320] dark:text-[#F4F6FA]">
              {brand.brand_name}
            </div>
            <p className="text-xs text-[#5A6478] dark:text-[#8F99AD]">
              {brand.slogan}
              {brand.contact_phone ? ` · ${toPersianDigits(brand.contact_phone)}` : ''}
              {brand.contact_email ? ` · ${brand.contact_email}` : ''}
            </p>
            {brand.contact_address && (
              <p className="text-xs text-[#8F99AD] dark:text-[#667085] leading-relaxed">
                {brand.contact_address}
              </p>
            )}
            <p className="text-[11px] text-[#8F99AD]/80 dark:text-[#667085]/80 pt-1">
              تمامی حقوق مادی و معنوی این وب‌سایت متعلق به {brand.brand_name} است.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 lg:gap-8 w-full lg:w-auto justify-between lg:justify-end">
            <div className="flex flex-wrap items-center gap-4 sm:gap-5 text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">
              <button
                type="button"
                onClick={onOpenArchive}
                className="hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
              >
                آرشیو رویدادها
              </button>
              {cmsPages.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => onOpenCmsPage(p.slug)}
                  className="hover:text-[#0E1320] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
                >
                  {p.title}
                </button>
              ))}
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#0E1320] dark:hover:text-white transition whitespace-nowrap"
              >
                نقشه سایت (XML)
              </a>
            </div>

            <EnamadBadge enamadConfig={enamadConfig} />
          </div>
        </div>
      </div>
    </footer>
  );
};
