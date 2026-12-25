// Exact Jalali (Solar Hijri) <-> Gregorian conversion utilities (zero external dependencies)
// Standard JDN algorithm verified for 1300-1500 SH.

export const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const JALALI_WEEKDAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

function div(a: number, b: number): number {
  return ~~(a / b);
}

function mod(a: number, b: number): number {
  return a - ~~(a / b) * b;
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): { gy: number; gm: number; gd: number } {
  const jdn = jalaliToJdn(jy, jm, jd);
  return jdnToGregorian(jdn);
}

export function gregorianToJalali(gy: number, gm: number, gd: number): { jy: number; jm: number; jd: number } {
  const jdn = gregorianToJdn(gy, gm, gd);
  return jdnToJalali(jdn);
}

function jalCal(jy: number) {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const bl = breaks.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jm = 0;
  let jump = 0;
  for (let i = 1; i < bl; i += 1) {
    jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

function gregorianToJdn(gy: number, gm: number, gd: number): number {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function jdnToGregorian(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function jalaliToJdn(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return gregorianToJdn(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function jdnToJalali(jdn: number): { jy: number; jm: number; jd: number } {
  const gy = jdnToGregorian(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = gregorianToJdn(gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm = 0;
  let jd = 0;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

export function isJalaliLeapYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatJalaliString(jy: number, jm: number, jd: number): string {
  return `${jy}/${pad2(jm)}/${pad2(jd)}`;
}

export function jalaliToGregorianIsoDate(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  return `${gy}-${pad2(gm)}-${pad2(gd)}`;
}

function normalizeTimestampDigits(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

// Parse ISO-8601 (Z / ±HH:mm) OR naive SQL DATETIME (YYYY-MM-DD HH:mm:ss) strictly using Asia/Tehran (+03:30) for naive strings
export function parseTimestampToTehranMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const raw = normalizeTimestampDigits(String(iso)).trim();
  if (!raw || raw.startsWith('0000-00-00')) return null;
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  const isoLike = raw.replace(/\//g, '-').replace(' ', 'T');
  const m = isoLike.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (!m) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  const yyyy = m[1];
  const mm = m[2].padStart(2, '0');
  const dd = m[3].padStart(2, '0');
  const hh = (m[4] || '00').padStart(2, '0');
  const mi = (m[5] || '00').padStart(2, '0');
  const ss = (m[6] || '00').padStart(2, '0');
  const ms = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`);
  return Number.isFinite(ms) ? ms : null;
}

// Convert YYYY-MM-DD + HH:mm (Asia/Tehran +03:30) to explicit Tehran ISO-8601 string (zero UTC double conversion)
export function tehranLocalToIso(gregorianDate: string, timeHHmm: string): string {
  const gClean = normalizeTimestampDigits(gregorianDate || '').trim().replace(/\//g, '-');
  const tClean = normalizeTimestampDigits(timeHHmm || '').trim();
  if (!gClean || !tClean) return '';
  const gm = gClean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const tm = tClean.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!gm || !tm) return '';
  const yyyy = gm[1];
  const mm = gm[2].padStart(2, '0');
  const dd = gm[3].padStart(2, '0');
  const hh = pad2(Math.min(23, Math.max(0, Number(tm[1]))));
  const mi = pad2(Math.min(59, Math.max(0, Number(tm[2]))));
  const ss = pad2(Math.min(59, Math.max(0, Number(tm[3] ?? 0))));
  const out = `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`;
  return Number.isNaN(Date.parse(out)) ? '' : out;
}

// Convert YYYY-MM-DD + HH:mm (Asia/Tehran +03:30) to standard UTC ISO string for accurate server comparisons
export function tehranLocalToUtcIso(gregorianDate: string, timeHHmm: string): string {
  const tehranIso = tehranLocalToIso(gregorianDate, timeHHmm);
  if (!tehranIso) return '';
  const d = new Date(tehranIso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}

export function utcIsoToTehranParts(iso: string | null | undefined): { gregorianDate: string; jalaliDate: string; time: string } {
  const ms = parseTimestampToTehranMs(iso);
  if (ms === null) return { gregorianDate: '', jalaliDate: '', time: '10:00' };
  const tehran = new Date(ms + 3.5 * 60 * 60 * 1000);
  const gy = tehran.getUTCFullYear();
  const gm = tehran.getUTCMonth() + 1;
  const gd = tehran.getUTCDate();
  const hh = pad2(tehran.getUTCHours());
  const mm = pad2(tehran.getUTCMinutes());
  const j = gregorianToJalali(gy, gm, gd);
  return {
    gregorianDate: `${gy}-${pad2(gm)}-${pad2(gd)}`,
    jalaliDate: formatJalaliString(j.jy, j.jm, j.jd),
    time: `${hh}:${mm}`,
  };
}

export function getTodayJalali(): { jy: number; jm: number; jd: number } {
  const now = new Date();
  // Shift to Asia/Tehran (+03:30)
  const tehran = new Date(now.getTime() + 3.5 * 60 * 60 * 1000);
  return gregorianToJalali(tehran.getUTCFullYear(), tehran.getUTCMonth() + 1, tehran.getUTCDate());
}

export const JALALI_WEEKDAYS_FULL = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

export function getJalaliWeekday(jy: number, jm: number, jd: number): number {
  // 0 = Saturday (شنبه), 6 = Friday (جمعه)
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const jsDay = new Date(Date.UTC(gy, gm - 1, gd, 12, 0, 0)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 1) % 7;
}

function toFaDigits(v: string | number): string {
  return String(v ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function toEnDigits(v: string | number): string {
  return String(v ?? '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function formatJalaliWeekdayDate(
  sessionDate?: string | null,
  jalaliDate?: string | null
): { weekdayFa: string; fullDateFa: string; shortDateFa: string } {
  const gRaw = toEnDigits(sessionDate || '').trim();
  const gMatch = gRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (gMatch) {
    const gy = Number(gMatch[1]);
    const gm = Number(gMatch[2]);
    const gd = Number(gMatch[3]);
    const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
    const jsDay = new Date(Date.UTC(gy, gm - 1, gd, 12, 0, 0)).getUTCDay();
    const weekdayFa = JALALI_WEEKDAYS_FULL[(jsDay + 1) % 7] || 'شنبه';
    const monthName = JALALI_MONTHS[Math.max(0, Math.min(11, jm - 1))] || '';
    const shortDateFa = `${toFaDigits(jd)} ${monthName}`;
    return { weekdayFa, fullDateFa: `${shortDateFa} ${toFaDigits(jy)}`, shortDateFa };
  }

  const jRaw = toEnDigits(jalaliDate || '').trim();
  const jMatch = jRaw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (jMatch) {
    const jy = Number(jMatch[1]);
    const jm = Number(jMatch[2]);
    const jd = Number(jMatch[3]);
    const weekdayFa = JALALI_WEEKDAYS_FULL[getJalaliWeekday(jy, jm, jd)] || 'شنبه';
    const monthName = JALALI_MONTHS[Math.max(0, Math.min(11, jm - 1))] || '';
    const shortDateFa = `${toFaDigits(jd)} ${monthName}`;
    return { weekdayFa, fullDateFa: `${shortDateFa} ${toFaDigits(jy)}`, shortDateFa };
  }

  const fallback = jalaliDate ? toFaDigits(jalaliDate) : '—';
  return { weekdayFa: '', fullDateFa: fallback, shortDateFa: fallback };
}
