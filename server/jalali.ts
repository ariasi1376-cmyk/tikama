// Authoritative server-side Jalali (Solar Hijri) calendar & Persian weekday utilities
// Exact JDN conversion (1300-1500 SH), timezone-safe for Asia/Tehran (+03:30)

export const JALALI_MONTH_NAMES_FA = [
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
] as const;

// 0 = Saturday (شنبه) ... 6 = Friday (جمعه)
export const PERSIAN_WEEKDAYS_FA = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
] as const;

export function toPersianDigits(input: string | number): string {
  return String(input ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

export function toAsciiDigits(input: string | number): string {
  return String(input ?? '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function div(a: number, b: number): number {
  return ~~(a / b);
}

function mod(a: number, b: number): number {
  return a - ~~(a / b) * b;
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

export function gregorianToJalali(gy: number, gm: number, gd: number): { jy: number; jm: number; jd: number } {
  return jdnToJalali(gregorianToJdn(gy, gm, gd));
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): { gy: number; gm: number; gd: number } {
  return jdnToGregorian(jalaliToJdn(jy, jm, jd));
}

export interface FormattedJalaliSessionDate {
  weekdayFa: string;
  day: number;
  month: number;
  year: number;
  monthNameFa: string;
  fullDateFa: string;
  numericJalali: string;
  numericJalaliFa: string;
}

function buildResult(gy: number, gm: number, gd: number, jy: number, jm: number, jd: number): FormattedJalaliSessionDate {
  // Compute weekday using UTC noon of the calendar date so Asia/Tehran date never shifts across midnight
  const jsDay = new Date(Date.UTC(gy, gm - 1, gd, 12, 0, 0)).getUTCDay(); // 0=Sun..6=Sat
  const persianIdx = (jsDay + 1) % 7; // 0=Sat (شنبه)..6=Fri (جمعه)
  const weekdayFa = PERSIAN_WEEKDAYS_FA[persianIdx] || 'شنبه';
  const monthNameFa = JALALI_MONTH_NAMES_FA[Math.max(0, Math.min(11, jm - 1))] || '';
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const numericJalali = `${jy}/${pad2(jm)}/${pad2(jd)}`;
  const numericJalaliFa = toPersianDigits(numericJalali);
  const fullDateFa = `${toPersianDigits(jd)} ${monthNameFa} ${toPersianDigits(jy)}`;
  return {
    weekdayFa,
    day: jd,
    month: jm,
    year: jy,
    monthNameFa,
    fullDateFa,
    numericJalali,
    numericJalaliFa,
  };
}

/**
 * Automatically derives Persian weekday name (e.g. 'شنبه') and full Jalali date (e.g. '۲۷ دی ۱۴۰۵')
 * strictly from the session's authoritative Gregorian session_date (YYYY-MM-DD) or jalali_date (YYYY/MM/DD).
 * Never uses purchase/order date.
 */
export function formatJalaliSessionDate(
  sessionDate?: string | null,
  jalaliDate?: string | null
): FormattedJalaliSessionDate {
  const gRaw = toAsciiDigits(String(sessionDate || '').trim());
  const gMatch = gRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (gMatch) {
    const gy = Number(gMatch[1]);
    const gm = Number(gMatch[2]);
    const gd = Number(gMatch[3]);
    if (gy >= 1900 && gy <= 2200 && gm >= 1 && gm <= 12 && gd >= 1 && gd <= 31) {
      const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
      return buildResult(gy, gm, gd, jy, jm, jd);
    }
  }

  const jRaw = toAsciiDigits(String(jalaliDate || '').trim());
  const jMatch = jRaw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (jMatch) {
    const jy = Number(jMatch[1]);
    const jm = Number(jMatch[2]);
    const jd = Number(jMatch[3]);
    if (jy >= 1300 && jy <= 1550 && jm >= 1 && jm <= 12 && jd >= 1 && jd <= 31) {
      const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
      return buildResult(gy, gm, gd, jy, jm, jd);
    }
  }

  // Fallback to current Asia/Tehran date ONLY if both inputs are completely empty/invalid
  const nowTehran = new Date(Date.now() + 3.5 * 60 * 60 * 1000);
  const gy = nowTehran.getUTCFullYear();
  const gm = nowTehran.getUTCMonth() + 1;
  const gd = nowTehran.getUTCDate();
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
  return buildResult(gy, gm, gd, jy, jm, jd);
}
