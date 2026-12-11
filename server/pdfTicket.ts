import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { db } from './db.ts';
import { formatJalaliSessionDate, toPersianDigits } from './jalali.ts';

export interface TicketTemplateSnapshot {
  name: string;
  bg_color: string;
  card_color: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  text_color: string;
  font_family: string;
  show_poster: number;
  show_logo: number;
  header_note: string;
  footer_note: string;
  layout_style: 'poster_hero' | 'classic' | 'minimal' | 'modern' | 'cinema';
  version: number;
}

export interface PdfTicketPayload {
  id: number;
  ticket_number?: string;
  ticket_code: string;
  reservation_code?: string;
  order_number?: string;
  qr_token: string;
  event_id: number;
  event_title: string;
  category_name?: string;
  category_slug?: string;
  event_has_seat_map?: number;
  poster_image?: string;
  cover_image?: string;
  venue_name: string;
  complex_name?: string;
  province?: string;
  district?: string;
  venue_address?: string;
  venue_phone?: string;
  city?: string;
  pre_show_notice_html?: string;
  pre_show_notice_style_json?: string;
  session_title: string;
  session_date?: string;
  jalali_date: string;
  start_time: string;
  sale_type?: string;
  section_name: string;
  row_label?: string;
  seat_number?: string;
  seat_label: string;
  buyer_name: string;
  buyer_mobile: string;
  price_toman: number;
  is_guest?: number;
  status: string;
  template_version?: number;
  template_snapshot_json?: string;
}

interface NoticeStyleConfig {
  text_color: string;
  font_size: number;
  line_height: number;
  paragraph_gap: number;
  text_align: 'right' | 'center' | 'left';
}

interface NoticeParagraph {
  text: string;
  color?: string;
  bold?: boolean;
  isBullet?: boolean;
}

// =========================================================================
// TRUE OPENTYPE PERSIAN + BIDI VISUAL RUN ENGINE FOR PDFKIT
// =========================================================================

const HAS_PERSIAN_ARABIC_LETTER = /[\u0621-\u064A\u0671-\u06D5\u06EE-\u06EF\u06FA-\u06FF]/;

const MIRROR_BRACKETS: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '«': '»',
  '»': '«',
};

type LogicalTokenType = 'AR' | 'PNUM' | 'LTR' | 'SPACE' | 'PUNCT';
interface LogicalToken {
  type: LogicalTokenType;
  text: string;
}

function normalizePersianText(input: string): string {
  return String(input || '')
    .replace(/\u0643/g, '\u06A9') // Arabic Kaf -> Persian ک
    .replace(/\u064A/g, '\u06CC') // Arabic Yeh -> Persian ی
    .replace(/\u0649/g, '\u06CC') // Alef Maksura -> ی
    .replace(/\u200F|\u200E/g, '') // Strip stray directional marks
    .replace(/[\r\t]+/g, ' ');
}

function tokenizeLogicalLine(line: string): LogicalToken[] {
  const norm = normalizePersianText(line);
  const tokens: LogicalToken[] = [];
  const regex =
    /([\u0621-\u064A\u0671-\u06D5\u06EE-\u06EF\u06FA-\u06FF\u200C\u064B-\u065F\u0670]+)|([۰-۹٠-٩]+(?:[:/.,\-][۰-۹٠-٩]+)*)|([A-Za-z0-9]+(?:[\s:/.,+\-_@#]*[A-Za-z0-9]+)*)|(\s+)|([^\s])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(norm)) !== null) {
    if (match[1]) tokens.push({ type: 'AR', text: match[1] });
    else if (match[2]) tokens.push({ type: 'PNUM', text: match[2] });
    else if (match[3]) tokens.push({ type: 'LTR', text: match[3] });
    else if (match[4]) tokens.push({ type: 'SPACE', text: ' ' });
    else if (match[5]) tokens.push({ type: 'PUNCT', text: match[5] });
  }
  return tokens;
}

function buildVisualRunStrings(logicalLine: string, forceDir?: 'rtl' | 'ltr'): string[] {
  const tokens = tokenizeLogicalLine(logicalLine);
  if (tokens.length === 0) return [];

  const isRtl = forceDir ? forceDir === 'rtl' : HAS_PERSIAN_ARABIC_LETTER.test(logicalLine);
  const ordered = isRtl ? [...tokens].reverse() : tokens;
  const visualStrings: string[] = [];

  for (const tok of ordered) {
    if (tok.type === 'PNUM') {
      const subParts = tok.text.match(/[۰-۹٠-٩]+|[:/.,\-]/g) || [tok.text];
      for (const part of subParts) {
        if (/^[۰-۹٠-٩]+$/.test(part)) {
          visualStrings.push(Array.from(part).reverse().join(''));
        } else {
          visualStrings.push(part);
        }
      }
    } else if (tok.type === 'PUNCT' && isRtl && MIRROR_BRACKETS[tok.text]) {
      visualStrings.push(MIRROR_BRACKETS[tok.text]);
    } else {
      visualStrings.push(tok.text);
    }
  }

  return visualStrings;
}

function measureVisualLine(doc: PDFKit.PDFDocument, logicalLine: string, forceDir?: 'rtl' | 'ltr'): number {
  const runs = buildVisualRunStrings(logicalLine, forceDir);
  let total = 0;
  for (const r of runs) {
    total += doc.widthOfString(r);
  }
  return total;
}

function truncateLogicalToWidth(
  doc: PDFKit.PDFDocument,
  logicalLine: string,
  maxWidth: number,
  forceDir?: 'rtl' | 'ltr'
): string {
  const clean = String(logicalLine || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (measureVisualLine(doc, clean, forceDir) <= maxWidth) return clean;
  const chars = Array.from(clean);
  const ellipsis = '…';
  let lo = 0;
  let hi = chars.length;
  let best = ellipsis;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}${ellipsis}`;
    if (measureVisualLine(doc, candidate, forceDir) <= maxWidth) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function drawVisualBidiLine(
  doc: PDFKit.PDFDocument,
  logicalLine: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: { align?: 'right' | 'center' | 'left'; dir?: 'rtl' | 'ltr'; truncate?: boolean } = {}
): void {
  const align = opts.align || 'right';
  const prepared = opts.truncate !== false ? truncateLogicalToWidth(doc, logicalLine, maxWidth, opts.dir) : logicalLine;
  const runs = buildVisualRunStrings(prepared, opts.dir);
  if (runs.length === 0) return;

  const measured = runs.map((text) => ({ text, w: doc.widthOfString(text) }));
  const totalW = measured.reduce((sum, item) => sum + item.w, 0);

  let curX = x;
  if (align === 'right') {
    curX = x + maxWidth - totalW;
  } else if (align === 'center') {
    curX = x + (maxWidth - totalW) / 2;
  }

  for (const item of measured) {
    doc.text(item.text, curX, y, { lineBreak: false });
    curX += item.w;
  }
}

export function shapePersianForPdf(input: string): string {
  return normalizePersianText(input);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&zwnj;/gi, '\u200c')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

/**
 * Extracts structured paragraphs from sanitized per-event pre-show notice HTML.
 * Returns empty array if there is no visible text -> section is completely omitted.
 */
export function parseNoticeParagraphs(html?: string): NoticeParagraph[] {
  const raw = String(html || '').trim();
  if (!raw) return [];

  const withMarkers = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '\n');

  const rawLines = withMarkers.split(/\n+/);
  const paragraphs: NoticeParagraph[] = [];

  for (const rawLine of rawLines) {
    const colorMatch = rawLine.match(/color\s*:\s*(#[0-9a-f]{3,6})/i);
    const bold = /<(strong|b|h[1-4])\b/i.test(rawLine);
    const plain = decodeHtmlEntities(rawLine.replace(/<[^>]+>/g, ''))
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (!plain) continue;
    const isBullet = plain.startsWith('•');
    paragraphs.push({
      text: plain,
      color: colorMatch ? colorMatch[1] : undefined,
      bold,
      isBullet,
    });
  }
  return paragraphs;
}

function parseNoticeStyleForDark(styleJson?: string): NoticeStyleConfig {
  const defaults: NoticeStyleConfig = {
    text_color: '#E2E8F0',
    font_size: 9.2,
    line_height: 1.68,
    paragraph_gap: 5,
    text_align: 'right',
  };
  if (!styleJson) return defaults;
  try {
    const parsed = JSON.parse(styleJson);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const pxSize = Number(parsed.font_size || 13);
    const ptSize = Math.max(8, Math.min(11.5, Math.round(pxSize * 0.7 * 10) / 10));
    const lh = Math.max(1.4, Math.min(2.0, Number(parsed.line_height || 1.68)));
    const pGap = Math.max(3, Math.min(11, Number(parsed.paragraph_gap ?? 8) * 0.6));
    const align = ['right', 'center', 'left'].includes(parsed.text_align) ? parsed.text_align : 'right';
    return {
      text_color: defaults.text_color,
      font_size: ptSize,
      line_height: lh,
      paragraph_gap: pGap,
      text_align: align,
    };
  } catch {
    return defaults;
  }
}

export function getEffectiveTicketTemplate(eventId: number, snapshotJson?: string): TicketTemplateSnapshot {
  if (snapshotJson) {
    try {
      const parsed = JSON.parse(snapshotJson);
      if (parsed && parsed.primary_color) {
        return {
          name: parsed.name || 'قالب رسمی تیکاما',
          bg_color: parsed.bg_color || '#010105',
          card_color: parsed.card_color || '#020920',
          primary_color: parsed.primary_color || '#3B6BFF',
          secondary_color: parsed.secondary_color || '#0F172A',
          accent_color: parsed.accent_color || '#38BDF8',
          text_color: parsed.text_color || '#FFFFFF',
          font_family: parsed.font_family || 'Vazirmatn',
          show_poster: parsed.show_poster ?? 1,
          show_logo: parsed.show_logo ?? 1,
          header_note: parsed.header_note || 'بلیت رسمی و معتبر سامانه تیکاما',
          footer_note: parsed.footer_note || 'ارائه این بلیت (چاپی یا دیجیتال) با کد QR خوانا در گیت ورودی الزامی است.',
          layout_style: (parsed.layout_style || 'cinema') as TicketTemplateSnapshot['layout_style'],
          version: Number(parsed.version || 1),
        };
      }
    } catch {
      // fall through
    }
  }
  const eventTpl = db.prepare('SELECT * FROM ticket_templates WHERE event_id = ?').get(eventId) as any;
  const defTpl = db.prepare('SELECT * FROM ticket_templates WHERE event_id IS NULL').get() as any;
  const src = eventTpl || defTpl || {};
  return {
    name: src.name || 'قالب رسمی تیکاما',
    bg_color: src.bg_color || '#010105',
    card_color: src.card_color || '#020920',
    primary_color: src.primary_color || '#3B6BFF',
    secondary_color: src.secondary_color || '#0F172A',
    accent_color: src.accent_color || '#38BDF8',
    text_color: src.text_color || '#FFFFFF',
    font_family: src.font_family || 'Vazirmatn',
    show_poster: src.show_poster ?? 1,
    show_logo: src.show_logo ?? 1,
    header_note: src.header_note || 'بلیت رسمی و معتبر سامانه تیکاما',
    footer_note: src.footer_note || 'ارائه این بلیت (چاپی یا دیجیتال) با کد QR خوانا در گیت ورودی الزامی است.',
    layout_style: (src.layout_style || 'cinema') as TicketTemplateSnapshot['layout_style'],
    version: Number(src.version || 1),
  };
}

function getFontPaths(): { regular: string; bold: string } {
  const projectRoot = process.cwd();
  const regCandidates = [
    path.join(projectRoot, 'server', 'fonts', 'Vazirmatn-Regular.ttf'),
    path.join(projectRoot, 'node_modules', 'vazirmatn', 'fonts', 'ttf', 'Vazirmatn-Regular.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  ];
  const boldCandidates = [
    path.join(projectRoot, 'server', 'fonts', 'Vazirmatn-Bold.ttf'),
    path.join(projectRoot, 'node_modules', 'vazirmatn', 'fonts', 'ttf', 'Vazirmatn-Bold.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  const regular = regCandidates.find((p) => fs.existsSync(p)) || '';
  const bold = boldCandidates.find((p) => fs.existsSync(p)) || regular;
  return { regular, bold };
}

function getReferenceTemplatePath(): string {
  const projectRoot = process.cwd();
  const candidates = [
    path.join(projectRoot, 'public', 'assets', 'aistudio', 'TIKAMA_ticket_template_T_logo_40e674a9.png'),
    path.join(projectRoot, 'dist', 'assets', 'aistudio', 'TIKAMA_ticket_template_T_logo_40e674a9.png'),
    path.join(projectRoot, 'public', 'assets', 'aistudio', 'be241964-d152-4b04-8205-a0c594c18112_8d78dbf9.png'),
    path.join(projectRoot, 'dist', 'assets', 'aistudio', 'be241964-d152-4b04-8205-a0c594c18112_8d78dbf9.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

// =========================================================================
// CRISP VECTOR ICONS MATCHING REFERENCE IMAGE 2 PIXEL-FOR-PIXEL
// =========================================================================

function drawCalendarIcon(doc: PDFKit.PDFDocument, cx: number, cy: number, size = 18, color = '#FFFFFF'): void {
  const half = size / 2;
  const x = cx - half;
  const y = cy - half + 1.2;
  const w = size;
  const h = size - 2.2;

  doc.save();
  doc.strokeColor(color).fillColor(color).lineWidth(1.45).lineJoin('round').lineCap('round');
  // Outer rounded frame
  doc.roundedRect(x, y, w, h, 2.8).stroke();
  // Top binder rings
  doc.moveTo(x + w * 0.28, y - 2.2).lineTo(x + w * 0.28, y + 1.8).stroke();
  doc.moveTo(x + w * 0.72, y - 2.2).lineTo(x + w * 0.72, y + 1.8).stroke();
  // Header separator line
  const sepY = y + h * 0.34;
  doc.moveTo(x, sepY).lineTo(x + w, sepY).lineWidth(1.25).stroke();
  // Calendar date dots matching reference
  const dotR = 1.05;
  doc.circle(x + w * 0.30, y + h * 0.60, dotR).fill();
  doc.circle(x + w * 0.50, y + h * 0.60, dotR).fill();
  doc.circle(x + w * 0.70, y + h * 0.60, dotR).fill();
  doc.circle(x + w * 0.30, y + h * 0.80, dotR).fill();
  doc.circle(x + w * 0.50, y + h * 0.80, dotR).fill();
  doc.restore();
}

function drawClockIcon(doc: PDFKit.PDFDocument, cx: number, cy: number, size = 18, color = '#FFFFFF'): void {
  const r = size / 2 - 0.6;
  doc.save();
  doc.strokeColor(color).lineWidth(1.55).lineCap('round').lineJoin('round');
  doc.circle(cx, cy, r).stroke();
  // Hands matching reference (12 o'clock and ~4:30)
  doc.moveTo(cx, cy - r * 0.54).lineTo(cx, cy).lineTo(cx + r * 0.42, cy + r * 0.28).stroke();
  doc.restore();
}

function drawMapPinIcon(doc: PDFKit.PDFDocument, cx: number, cy: number, size = 18, color = '#FFFFFF', holeColor = '#020920'): void {
  const r = size * 0.37;
  const topCy = cy - size * 0.14;
  const tipY = cy + size * 0.52;

  doc.save();
  doc.fillColor(color);
  // Smooth solid teardrop pin
  doc
    .moveTo(cx, tipY)
    .bezierCurveTo(cx - r * 0.32, cy + size * 0.24, cx - r * 1.06, topCy + r * 0.78, cx - r, topCy)
    .bezierCurveTo(cx - r, topCy - r * 1.02, cx + r, topCy - r * 1.02, cx + r, topCy)
    .bezierCurveTo(cx + r * 1.06, topCy + r * 0.78, cx + r * 0.32, cy + size * 0.24, cx, tipY)
    .closePath()
    .fill();
  // Inner hollow dot
  doc.circle(cx, topCy, r * 0.42).fill(holeColor);
  doc.restore();
}

function drawInfoCircleIcon(doc: PDFKit.PDFDocument, cx: number, cy: number, size = 10, color = '#60A5FA'): void {
  const r = size / 2;
  doc.save();
  doc.strokeColor(color).fillColor(color).lineWidth(1.15).lineCap('round');
  doc.circle(cx, cy, r).stroke();
  doc.circle(cx, cy - r * 0.38, 0.85).fill();
  doc.moveTo(cx, cy - r * 0.05).lineTo(cx, cy + r * 0.48).stroke();
  doc.restore();
}

function resolveCategoryLabel(ticket: PdfTicketPayload): string {
  const slug = String(ticket.category_slug || '').trim().toLowerCase();
  const name = String(ticket.category_name || '').trim();
  if (slug === 'theater' || name === 'تئاتر' || name === 'نمایش') return 'نمایش';
  if (name) return name;
  return 'رویداد';
}

function resolveVenuePrimaryLine(ticket: PdfTicketPayload): string {
  const venue = String(ticket.venue_name || '').trim();
  const complex = String(ticket.complex_name || '').trim();
  const city = String(ticket.city || '').trim();

  const base = venue || complex || 'محل اجرا';
  const withComplex = complex && venue && !venue.includes(complex) ? `${venue} (${complex})` : base;
  if (city && !withComplex.includes(city)) {
    return `${withComplex}، ${city}`;
  }
  return withComplex;
}

function resolveFullVenueAddress(ticket: PdfTicketPayload): string {
  const rawAddr = String(ticket.venue_address || '').trim();
  const province = String(ticket.province || '').trim();
  const city = String(ticket.city || '').trim();
  const district = String(ticket.district || '').trim();
  const phone = String(ticket.venue_phone || '').trim();

  // Only show the address block when an explicit address (or district/phone) was configured
  if (!rawAddr && !district && !phone) return '';

  const parts: string[] = [];
  if (province && !rawAddr.includes(province)) parts.push(province);
  if (city && !rawAddr.includes(city) && city !== province) parts.push(city);
  if (district && !rawAddr.includes(district)) parts.push(district);
  if (rawAddr) parts.push(rawAddr);

  let combined = parts.join('، ');
  if (phone) {
    combined = combined ? `${combined} — تلفن: ${toPersianDigits(phone)}` : `تلفن سالن: ${toPersianDigits(phone)}`;
  }
  return combined.trim();
}

/**
 * Authoritative detection of free-seating (پذیرش آزاد) vs seat-map (دارای نقشه سالن)
 * based on the real session/event layout configuration — NOT accidental empty seat strings.
 */
function isTicketFreeSeating(ticket: PdfTicketPayload): boolean {
  if (ticket.sale_type === 'capacity') return true;
  if (ticket.sale_type === 'seated') return false;
  if (typeof ticket.event_has_seat_map === 'number') {
    if (ticket.event_has_seat_map === 0) return true;
  }
  const seatLbl = String(ticket.seat_label || '').trim();
  const rowLbl = String(ticket.row_label || '').trim();
  if (
    !seatLbl ||
    seatLbl === '—' ||
    seatLbl === '-' ||
    seatLbl.includes('آزاد') ||
    seatLbl.includes('ظرفیت')
  ) {
    if (!rowLbl || rowLbl === '—' || rowLbl === '-' || rowLbl.includes('آزاد') || rowLbl.includes('ظرفیت')) {
      return true;
    }
  }
  return false;
}

/**
 * Generates an internal Persian typography verification PDF using the exact same
 * embedded Vazirmatn font and BiDi visual layout engine used for official TIKAMA tickets.
 */
export async function buildPersianVerificationPdfBuffer(testLines: string[]): Promise<Buffer> {
  const fonts = getFontPaths();
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    info: {
      Title: 'TIKAMA Persian Typography Verification',
      Author: 'TIKAMA Ticketing Platform',
    },
  });
  if (fonts.regular) {
    doc.registerFont('VazirRegular', fonts.regular);
    doc.registerFont('VazirBold', fonts.bold);
  }
  const chunks: Buffer[] = [];
  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.font(fonts.regular ? 'VazirBold' : 'Helvetica-Bold').fontSize(15).fillColor('#0F172A');
  drawVisualBidiLine(doc, 'تست استاندارد رندر فارسی و اعداد در PDF تیکاما (TIKAMA)', 40, 40, 515, { align: 'right' });

  doc.font(fonts.regular ? 'VazirRegular' : 'Helvetica').fontSize(13).fillColor('#1E293B');
  let y = 78;
  for (const line of testLines) {
    drawVisualBidiLine(doc, line, 40, y, 515, { align: 'right', truncate: false });
    y += 30;
  }

  doc.end();
  return donePromise;
}

/**
 * Generates the official print-ready TIKAMA PDF matching the exact 1920x819 reference
 * template (2.3443:1 aspect ratio) with dynamic DB fields:
 * - Strictly 1 unified PDF file containing N independent pages for N seats/tickets.
 * - Pixel-exact base artwork from the reference template (dark cinematic theater + blue
 *   spotlight + TIKAMA logo + blue border/notches/perforation + bottom-left row/seat boxes
 *   + right detachable white-blue QR stub with faint TIKAMA watermark).
 * - Embedded Vazirmatn TTF fonts + OpenType BiDi visual run engine for 100% accurate Persian.
 * - Real dynamic event title, category, Jalali weekday + full date, start time, venue name,
 *   authoritative row/seat (or «—» strictly for free-seating events), real scannable QR token,
 *   and real 8-digit ticket/reservation code under «کد رزرو».
 * - Conditional «نشانی محل اجرا» inside the bottom-right of the dark ticket section.
 * - Conditional «پیش از اجرا بخوانید» seamlessly attached beneath the dark section only when set.
 */
export async function buildTicketsPdfBuffer(tickets: PdfTicketPayload[]): Promise<Buffer> {
  if (tickets.length === 0) {
    throw new Error('هیچ بلیتی برای تولید PDF یافت نشد.');
  }

  const fonts = getFontPaths();
  const templateImgPath = getReferenceTemplatePath();

  // Exact 1920 x 819 px reference scale: 0.375 pt/px => 720.000 x 307.125 pt (exact 2.3443:1 ratio, ~192 DPI!)
  const SCALE = 0.375;
  const TICKET_W = 1920 * SCALE; // 720 pt
  const TICKET_H = 819 * SCALE; // 307.125 pt

  const primaryDocNumber = tickets[0]?.ticket_number || tickets[0]?.ticket_code || 'TICKETS';

  const doc = new PDFDocument({
    size: [TICKET_W, TICKET_H],
    margin: 0,
    autoFirstPage: false,
    info: {
      Title: `TIKAMA Official Ticket ${primaryDocNumber}`,
      Author: 'TIKAMA Ticketing Platform',
      Subject: 'Official Print-Ready Event E-Ticket',
    },
  });

  if (fonts.regular) {
    doc.registerFont('VazirRegular', fonts.regular);
    doc.registerFont('VazirBold', fonts.bold);
  }

  const chunks: Buffer[] = [];
  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const setFont = (bold = false, size = 10) => {
    if (fonts.regular) {
      doc.font(bold ? 'VazirBold' : 'VazirRegular').fontSize(size);
    } else {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    }
  };

  const wrapBidiLines = (
    logicalText: string,
    maxWidth: number,
    fontSize: number,
    bold = false,
    maxLines = 20
  ): string[] => {
    const clean = normalizePersianText(logicalText).replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    setFont(bold, fontSize);
    const words = clean.split(' ');
    const lines: string[] = [];
    let current = '';

    for (let idx = 0; idx < words.length; idx += 1) {
      const word = words[idx];
      const candidate = current ? `${current} ${word}` : word;
      const w = measureVisualLine(doc, candidate);
      if (w <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines - 1) {
          const rest = words.slice(idx).join(' ');
          lines.push(truncateLogicalToWidth(doc, rest, maxWidth));
          current = '';
          break;
        }
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(truncateLogicalToWidth(doc, current, maxWidth));
    }
    return lines;
  };

  for (let pageIdx = 0; pageIdx < tickets.length; pageIdx += 1) {
    const ticket = tickets[pageIdx];
    const displayCode = String(ticket.ticket_number || ticket.ticket_code || '').trim();
    const dateParts = formatJalaliSessionDate(ticket.session_date, ticket.jalali_date);
    const freeSeating = isTicketFreeSeating(ticket);

    // Authoritative Row & Seat values
    const derivedRow = freeSeating
      ? '—'
      : String(
          ticket.row_label ||
            (ticket.seat_label && ticket.seat_label.includes('-') ? ticket.seat_label.split('-')[0] : '') ||
            '—'
        ).trim();
    const derivedSeat = freeSeating
      ? '—'
      : String(
          ticket.seat_number ||
            (ticket.seat_label && ticket.seat_label.includes('-')
              ? ticket.seat_label.split('-').slice(1).join('-')
              : ticket.seat_label) ||
            '—'
        ).trim();

    const isRowFree = !derivedRow || derivedRow === '—' || derivedRow === '-' || derivedRow.includes('آزاد') || derivedRow.includes('ظرفیت');
    const isSeatFree = !derivedSeat || derivedSeat === '—' || derivedSeat === '-' || derivedSeat.includes('آزاد') || derivedSeat.includes('ظرفیت');

    // Rule: "برای پذیرش آزاد، ردیف و صندلی هر دو «—» باشند."
    const isEffectivelyFree = freeSeating || (isRowFree && isSeatFree);
    const displayRow = isEffectivelyFree ? '—' : toPersianDigits(derivedRow);
    const displaySeat = isEffectivelyFree ? '—' : toPersianDigits(derivedSeat);

    // Conditional Venue Full Address & Pre-Show Notice
    const fullAddress = resolveFullVenueAddress(ticket);
    const noticeParagraphs = parseNoticeParagraphs(ticket.pre_show_notice_html);
    const noticeStyle = parseNoticeStyleForDark(ticket.pre_show_notice_style_json);

    // Pre-measure Pre-Show Notice («پیش از اجرا بخوانید») BEFORE calling doc.addPage so page height is exact!
    const noticeCardX = 11;
    const noticeCardW = TICKET_W - 22; // 698 pt — aligns with outer blue border of ticket above
    const noticeContentW = noticeCardW - 32; // 666 pt
    const noticeLineStep = noticeStyle.font_size * noticeStyle.line_height;
    const MAX_NOTICE_LINES = 14;

    const preparedNotice: { lines: string[]; bold: boolean }[] = [];
    let totalNoticeLines = 0;
    if (noticeParagraphs.length > 0) {
      for (const p of noticeParagraphs) {
        if (totalNoticeLines >= MAX_NOTICE_LINES) break;
        const remaining = MAX_NOTICE_LINES - totalNoticeLines;
        const wrapped = wrapBidiLines(p.text, noticeContentW, noticeStyle.font_size, Boolean(p.bold), remaining);
        if (wrapped.length > 0) {
          preparedNotice.push({ lines: wrapped, bold: Boolean(p.bold) });
          totalNoticeLines += wrapped.length;
        }
      }
    }

    let noticeCardH = 0;
    if (preparedNotice.length > 0) {
      const textBlockH =
        totalNoticeLines * noticeLineStep + Math.max(0, preparedNotice.length - 1) * noticeStyle.paragraph_gap;
      noticeCardH = Math.ceil(36 + textBlockH + 12);
    }

    const PAGE_W = TICKET_W;
    const PAGE_H = noticeCardH > 0 ? TICKET_H + 4 + noticeCardH + 10 : TICKET_H;

    // Generate high-resolution scannable QR code PNG buffer from the real signed ticket.qr_token
    const qrBuf = await QRCode.toBuffer(String(ticket.qr_token), {
      type: 'png',
      width: 600,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    });

    doc.addPage({ size: [PAGE_W, PAGE_H], margin: 0 });

    // Fill outer canvas with exact corner pixel black (#010105) from reference template
    doc.rect(0, 0, PAGE_W, PAGE_H).fill('#010105');

    // =========================================================================
    // 1. EXACT REFERENCE TEMPLATE BASE LAYER (1920x819 -> 720 x 307.125 pt)
    // =========================================================================
    if (templateImgPath) {
      doc.image(templateImgPath, 0, 0, { width: TICKET_W, height: TICKET_H });
    } else {
      // Safe vector fallback only if image file were ever absent
      doc.roundedRect(10, 10, TICKET_W - 20, TICKET_H - 20, 22).fill('#020920');
      doc.roundedRect(10, 10, TICKET_W - 20, TICKET_H - 20, 22).lineWidth(2).stroke('#385ABA');
    }

    // =========================================================================
    // 2. DARK MAIN SECTION — RIGHT COLUMN: CATEGORY, EVENT TITLE & 3 ICON ROWS
    //    Matches Image 2 pixel coordinates (right edge x=1298px = 486.75pt)
    // =========================================================================
    const infoRightX = 1298 * SCALE; // 486.75 pt
    const infoLeftX = 688 * SCALE; // 258.0 pt (stays cleanly clear of spotlight & logo)
    const infoW = infoRightX - infoLeftX; // 228.75 pt

    // Category label (Image 2: «نمایش» at y = 145..184 px)
    const categoryLabel = resolveCategoryLabel(ticket);
    setFont(false, 13.5);
    doc.fillColor('#E2E8F0');
    drawVisualBidiLine(doc, categoryLabel, infoLeftX, 132 * SCALE, infoW, { align: 'right' });

    // Event Title (Image 2: «ملاقات» at y = 219..316 px) — auto-fits long titles cleanly!
    const cleanTitle = normalizePersianText(ticket.event_title || 'رویداد تیکاما').trim();
    let titleFontSize = 35;
    let titleLines: string[] = [cleanTitle];
    for (const candidateSize of [35, 29, 24, 19.5, 16.5]) {
      setFont(true, candidateSize);
      if (measureVisualLine(doc, cleanTitle) <= infoW) {
        titleFontSize = candidateSize;
        titleLines = [cleanTitle];
        break;
      }
      if (candidateSize === 16.5) {
        titleFontSize = 15.5;
        titleLines = wrapBidiLines(cleanTitle, infoW, titleFontSize, true, 2);
      }
    }

    setFont(true, titleFontSize);
    doc.fillColor('#FFFFFF');
    if (titleLines.length === 1) {
      // Vertically center the single-line title around Image 2's band (y=219..316px -> ~82..118pt)
      const titleY = titleFontSize >= 32 ? 186 * SCALE : titleFontSize >= 26 ? 202 * SCALE : 216 * SCALE;
      drawVisualBidiLine(doc, titleLines[0], infoLeftX, titleY, infoW, { align: 'right' });
    } else {
      let ty = 196 * SCALE;
      for (const ln of titleLines) {
        drawVisualBidiLine(doc, ln, infoLeftX, ty, infoW, { align: 'right' });
        ty += titleFontSize * 1.32;
      }
    }

    // 3 Metadata Rows with Crisp Vector Icons (Exact Image 2 positions!)
    // Icon center X: 1274 px (477.75 pt); Text right edge: 1236 px (463.5 pt)
    const iconCx = 1274 * SCALE; // 477.75 pt
    const metaTextRightX = 1236 * SCALE; // 463.5 pt
    const metaTextLeftX = 688 * SCALE; // 258.0 pt
    const metaTextW = metaTextRightX - metaTextLeftX; // 205.5 pt

    // Shift metadata rows slightly up ONLY when full venue address is also shown so everything breathes cleanly!
    const yShiftPx = fullAddress ? -14 : 0;

    // Row 1: Calendar icon + Full Jalali Weekday & Date (e.g. «چهارشنبه ۱۲ دی ۱۴۰۵»)
    const dateRowCy = (398 + yShiftPx) * SCALE;
    drawCalendarIcon(doc, iconCx, dateRowCy, 17.5, '#FFFFFF');
    const dateLine = `${dateParts.weekdayFa} ${dateParts.fullDateFa}`;
    setFont(true, 12.2);
    doc.fillColor('#F8FAFC');
    drawVisualBidiLine(doc, dateLine, metaTextLeftX, dateRowCy - 9.2, metaTextW, { align: 'right' });

    // Row 2: Clock icon + Start Time (e.g. «ساعت ۲۰:۰۰»)
    const timeRowCy = (480 + yShiftPx) * SCALE;
    drawClockIcon(doc, iconCx, timeRowCy, 17.5, '#FFFFFF');
    const timeLine = `ساعت ${toPersianDigits(ticket.start_time || '—')}`;
    setFont(true, 12.2);
    doc.fillColor('#F8FAFC');
    drawVisualBidiLine(doc, timeLine, metaTextLeftX, timeRowCy - 9.2, metaTextW, { align: 'right' });

    // Row 3: Map-pin icon + Venue Name & City (e.g. «تماشاخانه بهار، مشهد»)
    const venueRowCy = (558 + yShiftPx) * SCALE;
    drawMapPinIcon(doc, iconCx, venueRowCy, 18.5, '#FFFFFF', '#020920');
    const venueLine = resolveVenuePrimaryLine(ticket);
    let venueFontSize = 12.0;
    setFont(true, venueFontSize);
    if (measureVisualLine(doc, venueLine) > metaTextW) {
      venueFontSize = 10.5;
      setFont(true, venueFontSize);
    }
    doc.fillColor('#F8FAFC');
    drawVisualBidiLine(doc, venueLine, metaTextLeftX, venueRowCy - (venueFontSize >= 11.5 ? 9.0 : 8.2), metaTextW, {
      align: 'right',
    });

    // =========================================================================
    // 3. CONDITIONAL «نشانی محل اجرا» INSIDE BOTTOM-RIGHT OF DARK MAIN SECTION
    //    (Sits directly under Venue Name, right of the Row/Seat boxes: x=758..1298px)
    //    Completely omitted when no address exists -> zero change to Image 2!
    // =========================================================================
    if (fullAddress) {
      const addrRightX = 1298 * SCALE; // 486.75 pt
      const addrLeftX = 758 * SCALE; // 284.25 pt (clean gap from Row box ending at 736px = 276pt)
      const addrW = addrRightX - addrLeftX; // 202.5 pt
      const addrTopY = 594 * SCALE; // 222.75 pt

      // Subtle thin divider separating venue info from full street address
      doc
        .save()
        .moveTo(addrLeftX + 18, addrTopY)
        .lineTo(addrRightX, addrTopY)
        .lineWidth(0.6)
        .strokeOpacity(0.32)
        .stroke('#60A5FA')
        .restore();

      // Label with small map-pin icon: «نشانی محل اجرا»
      const labelY = addrTopY + 5;
      drawMapPinIcon(doc, addrRightX - 5, labelY + 6.5, 9.5, '#93C5FD', '#020920');
      setFont(true, 8.2);
      doc.fillColor('#93C5FD');
      drawVisualBidiLine(doc, 'نشانی محل اجرا', addrLeftX, labelY, addrW - 14, { align: 'right' });

      // Multi-line wrapped address (fits up to 3-4 lines cleanly inside bottom dark area up to y=288pt!)
      let addrFontSize = 8.2;
      let addrLines = wrapBidiLines(fullAddress, addrW, addrFontSize, false, 4);
      if (addrLines.length > 3) {
        addrFontSize = 7.6;
        addrLines = wrapBidiLines(fullAddress, addrW, addrFontSize, false, 4);
      }
      setFont(false, addrFontSize);
      doc.fillColor('#CBD5E1');
      let ay = labelY + 13.5;
      const addrStep = addrFontSize * 1.48;
      for (const ln of addrLines) {
        if (ay + addrStep > 772 * SCALE) break;
        drawVisualBidiLine(doc, ln, addrLeftX, ay, addrW, { align: 'right' });
        ay += addrStep;
      }
    }

    // =========================================================================
    // 4. BOTTOM-LEFT SEAT («صندلی») & ROW («ردیف») DYNAMIC VALUES
    //    Image 1 already renders the exact blue rounded boxes, icons, dividers,
    //    and «صندلی» / «ردیف» labels. We place ONLY the dynamic values cleanly
    //    centered directly underneath each label (or «—» for free-seating!).
    // =========================================================================
    // Seat box right text area: x = 278..415 px -> 104.25..155.625 pt (w = 51.375 pt)
    // Row box right text area:  x = 599..730 px -> 224.625..273.75 pt (w = 49.125 pt)
    const seatBoxX = 279 * SCALE;
    const seatBoxW = (415 - 279) * SCALE;
    const rowBoxX = 600 * SCALE;
    const rowBoxW = (730 - 600) * SCALE;

    const drawBoxValue = (val: string, bx: number, bw: number) => {
      let fSize = val === '—' ? 24 : 20;
      setFont(true, fSize);
      while (fSize > 11 && measureVisualLine(doc, val) > bw - 4) {
        fSize -= 1.5;
        setFont(true, fSize);
      }
      doc.fillColor('#FFFFFF');
      // Vertically align beneath «صندلی»/«ردیف» (which ends at y=640px = 240pt; box bottom = 733px = 274.9pt)
      const valY = 640 * SCALE + (val === '—' ? 0.5 : fSize >= 18 ? 1.5 : 5);
      drawVisualBidiLine(doc, val, bx, valY, bw, { align: 'center' });
    };

    drawBoxValue(displaySeat, seatBoxX, seatBoxW);
    drawBoxValue(displayRow, rowBoxX, rowBoxW);

    // =========================================================================
    // 5. RIGHT DETACHABLE WHITE/PALE-BLUE STUB:
    //    «کد رزرو» + Real Ticket/Reservation Code + High-Res Scannable QR Code
    //    Inside Image 1's exact blue rounded QR frame (1462..1821, 206..561 px)
    // =========================================================================
    const stubCenterX = 1641.5 * SCALE; // 615.56 pt
    const stubTextW = 460 * SCALE; // 172.5 pt
    const stubTextX = stubCenterX - stubTextW / 2;

    // Title «کد رزرو» (matching Image 2 top center of white stub)
    setFont(true, 13.8);
    doc.fillColor('#0F172A');
    drawVisualBidiLine(doc, 'کد رزرو', stubTextX, 54 * SCALE, stubTextW, { align: 'center' });

    // Real code directly underneath «کد رزرو» (strictly LTR/ASCII digits — untouched by Persian digit conversion!)
    let codeFontSize = 15.8;
    setFont(true, codeFontSize);
    while (codeFontSize > 10.5 && measureVisualLine(doc, displayCode, 'ltr') > stubTextW - 6) {
      codeFontSize -= 1;
      setFont(true, codeFontSize);
    }
    doc.fillColor('#0F172A');
    drawVisualBidiLine(doc, displayCode, stubTextX, 118 * SCALE, stubTextW, { align: 'center', dir: 'ltr' });

    // Crisp High-Resolution QR Code centered inside Image 1's blue rounded frame
    // Blue rounded frame center: ((1462+1821)/2, (206+561)/2) = (1641.5, 383.5) px = (615.56, 143.81) pt
    const qrCenterX = 1641.5 * SCALE;
    const qrCenterY = 383.5 * SCALE;
    const qrDrawSize = 112; // Fits inside 134.6 x 133.1 pt blue frame with ~11pt clean margin on all 4 sides!
    const qrX = qrCenterX - qrDrawSize / 2;
    const qrY = qrCenterY - qrDrawSize / 2;

    doc.roundedRect(qrX - 3, qrY - 3, qrDrawSize + 6, qrDrawSize + 6, 6).fill('#FFFFFF');
    doc.image(qrBuf, qrX, qrY, { width: qrDrawSize, height: qrDrawSize });

    // =========================================================================
    // 6. CONDITIONAL «پیش از اجرا بخوانید» SECTION
    //    Rendered directly beneath the dark ticket in a seamlessly matched
    //    #020920 dark-navy card with #385ABA blue rounded border ONLY when set!
    // =========================================================================
    if (preparedNotice.length > 0 && noticeCardH > 0) {
      const cardY = TICKET_H + 4;
      doc.roundedRect(noticeCardX, cardY, noticeCardW, noticeCardH, 14).fill('#020920');
      doc.roundedRect(noticeCardX, cardY, noticeCardW, noticeCardH, 14).lineWidth(1.5).stroke('#385ABA');

      // Header row: info icon + exact title «پیش از اجرا بخوانید»
      const hdrY = cardY + 9;
      drawInfoCircleIcon(doc, noticeCardX + noticeCardW - 19, hdrY + 8, 10.5, '#60A5FA');
      setFont(true, 10.2);
      doc.fillColor('#93C5FD');
      drawVisualBidiLine(doc, 'پیش از اجرا بخوانید', noticeCardX + 16, hdrY, noticeCardW - 44, { align: 'right' });

      // Subtle header divider
      doc
        .save()
        .moveTo(noticeCardX + 16, cardY + 29)
        .lineTo(noticeCardX + noticeCardW - 16, cardY + 29)
        .lineWidth(0.7)
        .strokeOpacity(0.35)
        .stroke('#385ABA')
        .restore();

      // Multi-paragraph RTL Persian body preserving paragraph spacing and readability
      let ny = cardY + 35;
      for (const item of preparedNotice) {
        setFont(item.bold, noticeStyle.font_size);
        doc.fillColor(item.bold ? '#FFFFFF' : noticeStyle.text_color);
        for (const ln of item.lines) {
          drawVisualBidiLine(doc, ln, noticeCardX + 16, ny, noticeContentW, { align: noticeStyle.text_align });
          ny += noticeLineStep;
        }
        ny += noticeStyle.paragraph_gap;
      }
    }
  }

  doc.end();
  return donePromise;
}
