import { Download, MapPin, Printer, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { brandAssetUrl, formatToman, normalizeMediaUrl, statusLabelFa, toPersianDigits } from '../lib/api';
import { formatJalaliWeekdayDate } from '../lib/jalali';
import { ensureReadableTicketColor, hasVisibleRichText, tintTicketHex } from '../lib/posterColors';
import type { BrandSettings, IssuedTicket, RichTextStyle, TicketTemplate } from '../types/tikama';
import { RichContentRenderer } from './RichContentRenderer';

export interface OfficialTicketCardProps {
  ticket: IssuedTicket;
  brand?: Partial<BrandSettings> | null;
  templateOverride?: Partial<TicketTemplate> | null;
  preShowNoticeHtmlOverride?: string;
  preShowNoticeStyleOverride?: RichTextStyle | string | null;
  isPreview?: boolean;
  hidePrice?: boolean;
  downloadingPdf?: boolean;
  onDownloadPdf?: () => void;
  onOpenQrModal?: () => void;
  onPrint?: () => void;
  /** Optional override for canonical base width (default 780px) */
  canonicalWidth?: number;
}

const CANONICAL_WIDTH = 780;

function parseTemplateSnapshot(snapshotJson?: string): Partial<TicketTemplate> {
  if (!snapshotJson) return {};
  try {
    const parsed = JSON.parse(snapshotJson);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function statusBadgeStyle(status: string, isGuest?: number): { label: string; bg: string; color: string } {
  if (status === 'cancelled') return { label: 'لغوشده', bg: '#FEE2E2', color: '#B91C1C' };
  if (status === 'refunded') return { label: 'مستردشده', bg: '#FEF3C7', color: '#B45309' };
  if (status === 'used') return { label: 'استفاده‌شده', bg: '#E2E8F0', color: '#475569' };
  if (isGuest) return { label: 'بلیت مهمان ویژه', bg: '#EDE9FE', color: '#6D28D9' };
  return { label: statusLabelFa(status || 'valid'), bg: '#D1FAE5', color: '#047857' };
}

/**
 * Unified Fixed-Layout TIKAMA Official Ticket Card.
 *
 * Guarantees IDENTICAL 3-column horizontal layout across mobile, tablet, desktop, and A4 PDF
 * by rendering at a canonical 780px width and proportionally scaling to fit narrower viewports
 * via ResizeObserver without stacking or breaking layout proportions.
 */
export const OfficialTicketCard: React.FC<OfficialTicketCardProps> = ({
  ticket,
  brand,
  templateOverride,
  preShowNoticeHtmlOverride,
  preShowNoticeStyleOverride,
  isPreview = false,
  hidePrice = false,
  downloadingPdf = false,
  onDownloadPdf,
  onOpenQrModal,
  onPrint,
  canonicalWidth = CANONICAL_WIDTH,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [innerHeight, setInnerHeight] = useState(540);
  const [generatedQrUrl, setGeneratedQrUrl] = useState<string>('');

  const effectiveQrUrl = ticket.qrDataUrl || generatedQrUrl;

  useEffect(() => {
    if (ticket.qrDataUrl || isPreview) {
      setGeneratedQrUrl('');
      return;
    }
    const payload = String(ticket.qr_token || ticket.ticket_number || ticket.ticket_code || '').trim();
    if (!payload) {
      setGeneratedQrUrl('');
      return;
    }
    let alive = true;
    QRCode.toDataURL(payload, { width: 280, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (alive) setGeneratedQrUrl(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ticket.qrDataUrl, ticket.qr_token, ticket.ticket_number, ticket.ticket_code, isPreview]);

  const tpl = useMemo(() => {
    const snap = parseTemplateSnapshot(ticket.template_snapshot_json);
    return {
      primary_color: templateOverride?.primary_color || snap.primary_color || brand?.primary_color || '#7C3AED',
      secondary_color: templateOverride?.secondary_color || snap.secondary_color || '#0F172A',
      accent_color: templateOverride?.accent_color || snap.accent_color || '#38BDF8',
      show_poster: templateOverride?.show_poster ?? snap.show_poster ?? 1,
      show_logo: templateOverride?.show_logo ?? snap.show_logo ?? 1,
    };
  }, [ticket.template_snapshot_json, templateOverride, brand?.primary_color]);

  const primary = useMemo(() => ensureReadableTicketColor(tpl.primary_color, '#5B21B6', 0.52), [tpl.primary_color]);
  const secondary = useMemo(() => ensureReadableTicketColor(tpl.secondary_color, '#0F172A', 0.42), [tpl.secondary_color]);
  const primaryTint = useMemo(() => tintTicketHex(primary, 0.93), [primary]);
  const primaryBorder = useMemo(() => tintTicketHex(primary, 0.72), [primary]);

  const noticeHtml = preShowNoticeHtmlOverride !== undefined ? preShowNoticeHtmlOverride : ticket.pre_show_notice_html || '';
  const noticeStyle =
    preShowNoticeStyleOverride !== undefined ? preShowNoticeStyleOverride : ticket.pre_show_notice_style_json || '{}';
  const showNotice = useMemo(() => hasVisibleRichText(noticeHtml), [noticeHtml]);

  const isCapacity = ticket.sale_type === 'capacity';
  const derivedRow = isCapacity
    ? ''
    : ticket.row_label || (ticket.seat_label && ticket.seat_label.includes('-') ? ticket.seat_label.split('-')[0] : '-');
  const derivedSeat = isCapacity
    ? ''
    : ticket.seat_number ||
      (ticket.seat_label && ticket.seat_label.includes('-') ? ticket.seat_label.split('-').slice(1).join('-') : ticket.seat_label || '-');

  const displayTicketNumber = String(ticket.ticket_number || ticket.ticket_code || '').trim();
  const dateInfo = useMemo(() => {
    if (ticket.weekday_fa && ticket.formatted_date_fa) {
      return { weekdayFa: ticket.weekday_fa, fullDateFa: ticket.formatted_date_fa };
    }
    return formatJalaliWeekdayDate(ticket.session_date, ticket.jalali_date);
  }, [ticket.weekday_fa, ticket.formatted_date_fa, ticket.session_date, ticket.jalali_date]);
  const posterSrc = normalizeMediaUrl(ticket.poster_image || ticket.cover_image || '');
  const logoSrc = brand?.logo_ticket || brand?.logo_pdf || brand?.logo_main || '';
  const brandName = brand?.brand_name || 'تیکاما | TIKAMA';
  const brandSlogan = brand?.slogan || 'تیکاما؛ بلیت تجربه‌های تازه';
  const stBadge = statusBadgeStyle(ticket.status, ticket.is_guest);
  const venueHeading = [ticket.venue_name, ticket.complex_name].filter((p) => String(p || '').trim()).join(' — ');
  const venueGeoLine = [
    ticket.province ? `استان ${ticket.province}` : '',
    ticket.city ? `شهر ${ticket.city}` : '',
    ticket.district ? `منطقه ${ticket.district}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const fullAddress = [venueGeoLine, String(ticket.address || '').trim()].filter(Boolean).join(' — ') || venueHeading;
  const venuePhoneText = String(ticket.venue_phone || '').trim();

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const recalc = () => {
      const availW = outer.clientWidth;
      if (availW > 0) {
        const nextScale = Math.min(1, availW / canonicalWidth);
        setScale(nextScale);
      }
      const h = inner.offsetHeight;
      if (h > 0) setInnerHeight(h);
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [canonicalWidth, showNotice, noticeHtml, venueHeading, fullAddress, venuePhoneText, posterSrc]);

  const scaledHeight = Math.ceil(innerHeight * scale);

  return (
    <div className="w-full space-y-2.5" dir="rtl">
      {/* Fluid proportional scaling host — preserves EXACT 3-column layout on mobile & desktop */}
      <div
        ref={outerRef}
        className="w-full overflow-hidden relative"
        style={{ height: `${scaledHeight}px` }}
      >
        <div
          ref={innerRef}
          dir="rtl"
          style={{
            width: `${canonicalWidth}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top right',
            position: 'absolute',
            top: 0,
            right: 0,
            backgroundColor: '#FFFFFF',
            borderColor: '#E2E8F0',
          }}
          className="rounded-2xl border shadow-sm overflow-hidden text-slate-900 select-text"
        >
          {/* Top Poster-Harmonized Accent Bar */}
          <div className="h-2 w-full" style={{ backgroundColor: primary }} />

          {/* 1. HEADER BAR: TIKAMA Logo + Brand Name (Right) | Status + Ticket Code (Left) */}
          <div className="px-6 py-4 flex items-center justify-between border-b border-slate-200 bg-white">
            <div className="flex items-center gap-3">
              {Boolean(tpl.show_logo) && (
                logoSrc ? (
                  <img
                    src={brandAssetUrl(logoSrc, brand?.asset_version || 1)}
                    alt={brandName}
                    className="h-9 w-9 rounded-lg object-contain border border-slate-100 bg-white p-0.5"
                  />
                ) : (
                  <div
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-white font-black text-base shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    T
                  </div>
                )
              )}
              <div>
                <div className="text-sm font-black tracking-tight" style={{ color: secondary }}>
                  {brandName}
                </div>
                <div className="text-[11px] text-slate-500">بلیت رسمی و معتبر رویداد</div>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span
                className="px-3 py-1 rounded-md text-[11px] font-bold"
                style={{ backgroundColor: stBadge.bg, color: stBadge.color }}
              >
                {stBadge.label}
              </span>
              <span className="text-[11px] text-slate-500 font-data">
                شماره بلیت: <strong className="text-slate-800 tracking-wider">{toPersianDigits(displayTicketNumber)}</strong>
              </span>
            </div>
          </div>

          {/* 2. MAIN 3-PART HORIZONTAL BODY (IDENTICAL ON MOBILE, DESKTOP & PDF)
                 Right: Poster | Center: Event/Session/Date/Time/Row/Seat/Buyer/Price | Left: QR + Reservation + Row/Seat */}
          <div className="grid grid-cols-[172px_1fr_204px] bg-white">
            {/* 2A. RIGHT COLUMN: EVENT POSTER */}
            <div className="p-5 pl-3 flex flex-col justify-between gap-3">
              {Boolean(tpl.show_poster) && posterSrc ? (
                <div
                  className="w-full aspect-[3/4] rounded-xl overflow-hidden border bg-slate-50 flex items-center justify-center"
                  style={{ borderColor: primaryBorder }}
                >
                  <img
                    src={posterSrc}
                    alt={ticket.event_title || 'پوستر رویداد'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div
                  className="w-full aspect-[3/4] rounded-xl border flex items-center justify-center p-3 text-center"
                  style={{ backgroundColor: primaryTint, borderColor: primaryBorder, color: primary }}
                >
                  <span className="text-xs font-extrabold leading-6">{ticket.event_title || 'پوستر رویداد'}</span>
                </div>
              )}

              <div
                className="rounded-xl border px-2.5 py-2.5 text-center space-y-1"
                style={{ backgroundColor: primaryTint, borderColor: primaryBorder }}
              >
                <div className="text-[10px] text-slate-500">شماره بلیت</div>
                <div className="font-data text-sm font-black tracking-widest" dir="ltr" style={{ color: primary }}>
                  {toPersianDigits(displayTicketNumber)}
                </div>
                <div className="text-[10px] text-slate-500 truncate">{ticket.section_name || 'سالن اصلی'}</div>
              </div>
            </div>

            {/* 2B. CENTER COLUMN: SHOW DETAILS, SESSION, WEEKDAY + FULL JALALI DATE + TIME, ROW/SEAT, BUYER, PRICE */}
            <div className="py-5 px-4 flex flex-col justify-between gap-3.5">
              <div className="space-y-1">
                <h3 className="text-lg font-black leading-snug line-clamp-2" style={{ color: secondary }}>
                  {ticket.event_title || 'نام نمایش / رویداد'}
                </h3>
                <div className="text-xs font-bold" style={{ color: primary }}>
                  {ticket.session_title || 'سانس اجرا'}
                </div>
              </div>

              <div className="space-y-2.5">
                {/* Jalali Weekday + Full Date & Session Start Time */}
                <div className="grid grid-cols-[1.45fr_1fr] gap-2.5">
                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-3 py-2">
                    <div className="text-[10px] text-slate-500">تاریخ اجرا</div>
                    {dateInfo.weekdayFa && (
                      <div className="text-[11px] font-bold mt-0.5" style={{ color: primary }}>
                        {dateInfo.weekdayFa}
                      </div>
                    )}
                    <div className="text-xs font-extrabold text-slate-900 tabular-nums">
                      {dateInfo.fullDateFa}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-3 py-2 flex flex-col justify-between">
                    <div className="text-[10px] text-slate-500">ساعت اجرا</div>
                    <div className="text-sm font-black text-slate-900 tabular-nums mt-0.5">
                      {toPersianDigits(ticket.start_time || '—')}
                    </div>
                  </div>
                </div>

                {/* Row Name & Seat Number (Highlighted) */}
                {!isCapacity ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div
                      className="rounded-xl border px-3 py-2"
                      style={{ backgroundColor: primaryTint, borderColor: primaryBorder }}
                    >
                      <div className="text-[10px] text-slate-500">نام ردیف</div>
                      <div className="text-sm font-black mt-0.5" style={{ color: primary }}>
                        {toPersianDigits(derivedRow || '—')}
                      </div>
                    </div>
                    <div
                      className="rounded-xl border px-3 py-2"
                      style={{ backgroundColor: primaryTint, borderColor: primaryBorder }}
                    >
                      <div className="text-[10px] text-slate-500">شماره صندلی</div>
                      <div className="text-sm font-black tabular-nums mt-0.5" style={{ color: primary }}>
                        {toPersianDigits(derivedSeat || '—')}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="rounded-xl border px-3 py-2"
                    style={{ backgroundColor: primaryTint, borderColor: primaryBorder }}
                  >
                    <div className="text-[10px] text-slate-500">جایگاه و صندلی</div>
                    <div className="text-xs font-black mt-0.5" style={{ color: primary }}>
                      پذیرش آزاد (بدون شماره صندلی ثابت)
                    </div>
                  </div>
                )}

                {/* Buyer Name */}
                <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 shrink-0">
                    {ticket.is_guest ? 'نام مهمان' : 'نام خریدار'}
                  </span>
                  <span className="text-xs font-extrabold text-slate-900 truncate">{ticket.buyer_name || '—'}</span>
                </div>

                {/* Ticket Price (omitted when hidePrice is set for zero-financial rep panel) */}
                {!hidePrice && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 shrink-0">مبلغ بلیت</span>
                    <span className="text-xs font-black tabular-nums text-slate-900">
                      {ticket.is_guest ? 'بلیت مهمان (رایگان)' : formatToman(ticket.price_toman)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 2C. LEFT COLUMN (PERFORATED STUB): QR CODE + RESERVATION CODE + REPEATED ROW & SEAT */}
            <div className="relative p-5 pr-5 border-r-2 border-dashed border-slate-300 flex flex-col items-center justify-between gap-3 bg-slate-50/40">
              {/* Top & Bottom Perforation Punch Notches */}
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded-full bg-slate-100 border border-slate-200 absolute -top-2 -right-[9px]"
              />
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded-full bg-slate-100 border border-slate-200 absolute -bottom-2 -right-[9px]"
              />

              {/* QR Code Frame */}
              <button
                type="button"
                disabled={!onOpenQrModal || !effectiveQrUrl}
                onClick={onOpenQrModal}
                title={onOpenQrModal ? 'بزرگ‌نمایی QR Code' : undefined}
                className={`p-2 bg-white rounded-xl border border-slate-300 shadow-xs ${
                  onOpenQrModal && effectiveQrUrl ? 'cursor-pointer hover:scale-[1.03] transition' : 'cursor-default'
                }`}
              >
                {effectiveQrUrl ? (
                  <img
                    src={effectiveQrUrl}
                    alt={`QR ${displayTicketNumber}`}
                    className="w-[132px] h-[132px] block"
                  />
                ) : (
                  <div className="w-[132px] h-[132px] flex flex-col items-center justify-center bg-slate-50 rounded-lg text-slate-700 gap-1.5">
                    <QrCode className="w-20 h-20 text-slate-900" strokeWidth={1.5} />
                    <span className="text-[9px] font-data text-slate-400">
                      {isPreview ? 'QR اختصاصی بلیت' : 'QR'}
                    </span>
                  </div>
                )}
              </button>

              {/* Shared 8-Digit Ticket Number (Zero reservation code!) */}
              <div className="w-full rounded-xl bg-white border border-slate-200 px-2.5 py-2 text-center">
                <div className="text-[10px] text-slate-500">شماره بلیت</div>
                <div className="font-data text-sm font-black tracking-widest mt-0.5" dir="ltr" style={{ color: secondary }}>
                  {toPersianDigits(displayTicketNumber)}
                </div>
              </div>

              {/* Prominently Repeated Row & Seat Directly Below QR */}
              <div
                className="w-full rounded-xl px-2 py-2.5 text-white"
                style={{ backgroundColor: primary }}
              >
                {!isCapacity ? (
                  <div className="grid grid-cols-2 divide-x divide-x-reverse divide-white/25 text-center">
                    <div className="px-1">
                      <div className="text-[10px] text-white/80">ردیف</div>
                      <div className="text-base font-black leading-tight mt-0.5">
                        {toPersianDigits(derivedRow || '—')}
                      </div>
                    </div>
                    <div className="px-1">
                      <div className="text-[10px] text-white/80">شماره صندلی</div>
                      <div className="text-base font-black tabular-nums leading-tight mt-0.5">
                        {toPersianDigits(derivedSeat || '—')}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center">
                    <div className="text-[10px] text-white/80">نوع صندلی</div>
                    <div className="text-sm font-black mt-0.5">پذیرش آزاد</div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. INDEPENDENT VENUE ADDRESS SECTION («نشانی محل اجرا») */}
          <div className="px-6 py-4 border-t border-slate-200 bg-white">
            <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-4 relative overflow-hidden">
              <div
                className="absolute right-0 top-3 bottom-3 w-1 rounded-l-full"
                style={{ backgroundColor: primary }}
              />
              <div className="pr-3 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold" style={{ color: primary }}>
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>نشانی محل اجرا</span>
                </div>
                <div className="text-sm font-black" style={{ color: secondary }}>
                  {venueHeading || 'محل برگزاری رویداد'}
                </div>
                <p className="text-xs text-slate-600 leading-6">{toPersianDigits(fullAddress)}</p>
                {venuePhoneText && (
                  <p className="text-[11px] text-slate-500 font-data">تلفن سالن: {toPersianDigits(venuePhoneText)}</p>
                )}
              </div>
            </div>
          </div>

          {/* 4. CONDITIONAL «پیش از اجرا بخوانید» SECTION (OMITTED COMPLETELY IF EMPTY) */}
          {showNotice && (
            <div className="px-6 pb-5 bg-white">
              <div
                className="rounded-xl border overflow-hidden bg-white"
                style={{ borderColor: primaryBorder }}
              >
                <div
                  className="px-4 py-2 border-b text-xs font-extrabold"
                  style={{ backgroundColor: primaryTint, borderColor: primaryBorder, color: primary }}
                >
                  پیش از اجرا بخوانید
                </div>
                <div className="px-4 py-3 text-slate-700">
                  <RichContentRenderer html={noticeHtml} styleConfig={noticeStyle} />
                </div>
              </div>
            </div>
          )}

          {/* 5. MINIMAL PRINT FOOTER (ZERO reservation code) */}
          <div className="px-6 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-[10px] text-slate-500">
            <span>{brandSlogan}</span>
            <span className="font-data" dir="ltr">
              TIKAMA • {toPersianDigits(displayTicketNumber)}
            </span>
          </div>
        </div>
      </div>

      {/* Responsive Action Bar (outside the canonical ticket canvas) */}
      {(onDownloadPdf || onOpenQrModal || onPrint) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2">
            {onDownloadPdf && (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={onDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingPdf ? 'در حال دریافت PDF...' : 'دریافت فایل PDF بلیت'}</span>
              </button>
            )}
            {onOpenQrModal && effectiveQrUrl && (
              <button
                type="button"
                onClick={onOpenQrModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-semibold transition cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>بزرگ‌نمایی QR</span>
              </button>
            )}
            {onPrint && (
              <button
                type="button"
                onClick={onPrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-semibold transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>چاپ</span>
              </button>
            )}
          </div>
          <span className="text-[11px] font-data text-slate-400">
            شماره بلیت: {toPersianDigits(displayTicketNumber)}
          </span>
        </div>
      )}
    </div>
  );
};
