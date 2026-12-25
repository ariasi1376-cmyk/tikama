import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { gregorianToJalali, pad2 } from './jalali';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const PRIVATE_SUPPORT_UPLOADS_DIR = path.join(DATA_DIR, 'private_support_uploads');
if (!fs.existsSync(PRIVATE_SUPPORT_UPLOADS_DIR)) {
  fs.mkdirSync(PRIVATE_SUPPORT_UPLOADS_DIR, { recursive: true });
}

export const DB_PATH = process.env.TIKAMA_DB_PATH ? path.resolve(process.env.TIKAMA_DB_PATH) : path.join(DATA_DIR, 'tikama.sqlite');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

// Server-side symmetric encryption key for storing gateway credentials safely at rest
const rawEncKey = process.env.DATA_ENCRYPTION_KEY || process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ENC_KEY = crypto.createHash('sha256').update(rawEncKey).digest();

export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(encoded: string): string {
  if (!encoded || !encoded.includes(':')) return '';
  try {
    const [ivHex, tagHex, dataHex] = encoded.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plain: string): string {
  if (!plain) return '';
  if (plain.length <= 6) return '••••••';
  return `${plain.slice(0, 3)}••••${plain.slice(-3)}`;
}

// Convert Gregorian Date to deterministic Persian Jalali string YYYY/MM/DD (Tehran timezone, no OS ICU dependency)
export function toJalaliDate(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '1405/09/12';
  const tehranMs = d.getTime() + 210 * 60 * 1000;
  const td = new Date(tehranMs);
  const { jy, jm, jd } = gregorianToJalali(td.getUTCFullYear(), td.getUTCMonth() + 1, td.getUTCDate());
  return `${jy}/${pad2(jm)}/${pad2(jd)}`;
}

// Non-destructive helper: adds a column only if missing, returns true if newly added
function ensureColumn(table: string, column: string, definition: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  }
  return false;
}

export function normalizeCoordinate(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).trim());
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Number(n.toFixed(6));
}

export function sanitizeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let candidate = s;
  if (/^(neshan\.org|nshn\.ir|maps\.neshan\.org)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

export function extractCoordsFromNeshanUrl(rawUrl: string): { lat: number; lng: number } | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  const atMatch = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = normalizeCoordinate(atMatch[1], -90, 90);
    const lng = normalizeCoordinate(atMatch[2], -180, 180);
    if (lat !== null && lng !== null) return { lat, lng };
  }
  try {
    const u = new URL(sanitizeHttpUrl(s));
    const lat = normalizeCoordinate(u.searchParams.get('lat'), -90, 90);
    const lng = normalizeCoordinate(u.searchParams.get('lng') || u.searchParams.get('lon'), -180, 180);
    if (lat !== null && lng !== null) return { lat, lng };
  } catch {
    // ignore
  }
  return null;
}

export function resolveSafeNeshanUrl(input: {
  neshan_url?: unknown;
  neshan_code?: unknown;
  geo_lat?: unknown;
  geo_lng?: unknown;
}): string {
  const directUrl = sanitizeHttpUrl(input.neshan_url);
  if (directUrl) return directUrl;

  const rawCode = String(input.neshan_code || '').trim();
  if (rawCode) {
    const codeAsUrl = sanitizeHttpUrl(rawCode);
    if (codeAsUrl) return codeAsUrl;
    if (/^[a-zA-Z0-9_-]{3,40}$/.test(rawCode)) {
      return `https://nshn.ir/${encodeURIComponent(rawCode)}`;
    }
    return `https://neshan.org/maps/search?term=${encodeURIComponent(rawCode)}`;
  }

  const lat = normalizeCoordinate(input.geo_lat, -90, 90);
  const lng = normalizeCoordinate(input.geo_lng, -180, 180);
  if (lat !== null && lng !== null) {
    return `https://neshan.org/maps/@${lat},${lng},16z`;
  }
  return '';
}

export interface VenueSnapshotData {
  venue_source: 'saved' | 'manual';
  hall_map_id: number | null;
  venue_name: string;
  complex_name: string;
  province: string;
  city: string;
  district: string;
  address: string;
  postal_code: string;
  venue_phone: string;
  venue_description: string;
  neshan_code: string;
  neshan_url: string;
  geo_lat: number | null;
  geo_lng: number | null;
  neshan_resolved_url: string;
  captured_at: string;
}

export function buildVenueSnapshot(input: Record<string, unknown>, fallback?: Record<string, unknown>): VenueSnapshotData {
  const srcRaw = input.venue_source ?? fallback?.venue_source ?? (input.hall_map_id || fallback?.hall_map_id ? 'saved' : 'manual');
  const venue_source: 'saved' | 'manual' = srcRaw === 'saved' ? 'saved' : 'manual';
  const hallMapRaw = input.hall_map_id !== undefined ? input.hall_map_id : fallback?.hall_map_id;
  const hall_map_id = hallMapRaw ? Number(hallMapRaw) || null : null;

  const venue_name = String(input.venue_name ?? fallback?.venue_name ?? '').trim();
  const complex_name = String(input.complex_name ?? fallback?.complex_name ?? '').trim();
  const province = String(input.province ?? fallback?.province ?? '').trim();
  const city = String(input.city ?? fallback?.city ?? '').trim();
  const district = String(input.district ?? fallback?.district ?? '').trim();
  const address = String(input.address ?? fallback?.address ?? venue_name).trim();
  const postal_code = String(input.postal_code ?? fallback?.postal_code ?? '').trim();
  const venue_phone = String(input.venue_phone ?? input.phone ?? fallback?.venue_phone ?? fallback?.phone ?? '').trim();
  const venue_description = String(input.venue_description ?? fallback?.venue_description ?? '').trim();
  const neshan_code = String(input.neshan_code ?? fallback?.neshan_code ?? '').trim();
  const neshan_url = sanitizeHttpUrl(input.neshan_url !== undefined ? input.neshan_url : fallback?.neshan_url);

  let geo_lat = normalizeCoordinate(input.geo_lat !== undefined ? input.geo_lat : fallback?.geo_lat, -90, 90);
  let geo_lng = normalizeCoordinate(input.geo_lng !== undefined ? input.geo_lng : fallback?.geo_lng, -180, 180);
  if ((geo_lat === null || geo_lng === null) && neshan_url) {
    const parsedCoords = extractCoordsFromNeshanUrl(neshan_url);
    if (parsedCoords) {
      geo_lat = parsedCoords.lat;
      geo_lng = parsedCoords.lng;
    }
  }
  if (geo_lat === null || geo_lng === null) {
    geo_lat = null;
    geo_lng = null;
  }

  const neshan_resolved_url = resolveSafeNeshanUrl({ neshan_url, neshan_code, geo_lat, geo_lng });
  return {
    venue_source,
    hall_map_id,
    venue_name,
    complex_name,
    province,
    city,
    district,
    address,
    postal_code,
    venue_phone,
    venue_description,
    neshan_code,
    neshan_url,
    geo_lat,
    geo_lng,
    neshan_resolved_url,
    captured_at: String(input.captured_at || new Date().toISOString()),
  };
}

export type SessionAccessStatus = 'draft' | 'reps_only' | 'public';
export type SessionOnlineSaleStatus = 'disabled' | 'scheduled' | 'active' | 'paused' | 'sold_out';

export function normalizeSaleTimestampTehran(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s0 = String(raw)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .trim();
  if (!s0 || s0.startsWith('0000-00-00')) return null;

  let ms = NaN;
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s0)) {
    ms = Date.parse(s0);
  } else {
    const isoLike = s0.replace(/\//g, '-').replace(' ', 'T');
    const m = isoLike.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (m) {
      const yyyy = m[1];
      const mm = m[2].padStart(2, '0');
      const dd = m[3].padStart(2, '0');
      const hh = (m[4] || '00').padStart(2, '0');
      const mi = (m[5] || '00').padStart(2, '0');
      const ss = (m[6] || '00').padStart(2, '0');
      ms = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+03:30`);
    } else {
      ms = Date.parse(isoLike);
    }
  }
  if (!Number.isFinite(ms)) return null;
  // Format exact instant as Asia/Tehran (+03:30) wall-clock ISO-8601 (zero double-conversion)
  const tehran = new Date(ms + 3.5 * 60 * 60 * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${tehran.getUTCFullYear()}-${pad2(tehran.getUTCMonth() + 1)}-${pad2(tehran.getUTCDate())}T${pad2(tehran.getUTCHours())}:${pad2(tehran.getUTCMinutes())}:${pad2(tehran.getUTCSeconds())}+03:30`;
}

export function normalizeSessionControls(
  input: Record<string, unknown>,
  existing?: Record<string, unknown>
): {
  access_status: SessionAccessStatus;
  rep_access_enabled: number;
  online_sale_status: SessionOnlineSaleStatus;
  timer_enabled: number;
  sale_starts_at: string | null;
  status: 'on_sale' | 'paused' | 'sold_out' | 'cancelled';
} {
  const validAccess = new Set<SessionAccessStatus>(['draft', 'reps_only', 'public']);
  const validOnline = new Set<SessionOnlineSaleStatus>(['disabled', 'scheduled', 'active', 'paused', 'sold_out']);

  const rawStatus = input.status !== undefined ? String(input.status) : String(existing?.status || '');
  const isCancelled = rawStatus === 'cancelled';

  let access_status: SessionAccessStatus = validAccess.has(input.access_status as SessionAccessStatus)
    ? (input.access_status as SessionAccessStatus)
    : validAccess.has(existing?.access_status as SessionAccessStatus)
      ? (existing!.access_status as SessionAccessStatus)
      : 'public';

  let rep_access_enabled: number =
    input.rep_access_enabled !== undefined
      ? input.rep_access_enabled === false || input.rep_access_enabled === 0 || input.rep_access_enabled === '0'
        ? 0
        : 1
      : existing?.rep_access_enabled !== undefined
        ? Number(existing.rep_access_enabled) ? 1 : 0
        : 1;

  const saleStartsRaw =
    input.sale_starts_at !== undefined
      ? normalizeSaleTimestampTehran(input.sale_starts_at)
      : existing?.sale_starts_at
        ? normalizeSaleTimestampTehran(existing.sale_starts_at)
        : null;

  let online_sale_status: SessionOnlineSaleStatus = validOnline.has(input.online_sale_status as SessionOnlineSaleStatus)
    ? (input.online_sale_status as SessionOnlineSaleStatus)
    : validOnline.has(existing?.online_sale_status as SessionOnlineSaleStatus)
      ? (existing!.online_sale_status as SessionOnlineSaleStatus)
      : rawStatus === 'paused'
        ? 'paused'
        : rawStatus === 'scheduled'
          ? 'scheduled'
          : rawStatus === 'sold_out'
            ? 'sold_out'
            : rawStatus === 'closed'
              ? 'disabled'
              : 'active';

  // If legacy status explicitly sent without online_sale_status on update, honor legacy status transitions too
  if (input.online_sale_status === undefined && input.status !== undefined) {
    if (rawStatus === 'paused') online_sale_status = 'paused';
    else if (rawStatus === 'on_sale') online_sale_status = 'active';
    else if (rawStatus === 'scheduled') online_sale_status = 'scheduled';
    else if (rawStatus === 'sold_out') online_sale_status = 'sold_out';
    else if (rawStatus === 'closed') online_sale_status = 'disabled';
  }

  let timer_enabled: number =
    input.timer_enabled !== undefined
      ? input.timer_enabled
        ? 1
        : 0
      : existing?.timer_enabled !== undefined
        ? Number(existing.timer_enabled) ? 1 : 0
        : saleStartsRaw && online_sale_status === 'scheduled'
          ? 1
          : 0;

  if (online_sale_status === 'scheduled' && saleStartsRaw) {
    timer_enabled = 1;
  }
  if (access_status !== 'public') {
    if (online_sale_status === 'active' || online_sale_status === 'scheduled') {
      // Keep admin's pre-configured online state ready OR default reps_only cleanly while public stays blocked by access_status
    }
  }
  if (isCancelled) {
    rep_access_enabled = 0;
    online_sale_status = 'disabled';
  }

  let legacyStatus: 'on_sale' | 'paused' | 'sold_out' | 'cancelled' = 'on_sale';
  if (isCancelled) legacyStatus = 'cancelled';
  else if (online_sale_status === 'sold_out') legacyStatus = 'sold_out';
  else if (
    online_sale_status === 'paused' ||
    access_status === 'draft' ||
    (online_sale_status === 'disabled' && access_status !== 'reps_only')
  ) {
    legacyStatus = 'paused';
  } else {
    legacyStatus = 'on_sale';
  }

  return {
    access_status,
    rep_access_enabled,
    online_sale_status,
    timer_enabled,
    sale_starts_at: saleStartsRaw,
    status: legacyStatus,
  };
}

export interface HallMapSeatSpec {
  id?: string;
  row_id?: string;
  section_id: string;
  seat_code: string;
  section_name: string;
  section_color: string;
  row_label: string;
  seat_number: string | number;
  price_toman: number;
  x: number;
  y: number;
  size?: number;
  rotation?: number;
  disabled?: boolean;
  is_active?: boolean;
  zone_type?: 'standard' | 'vip' | 'guest' | 'balcony';
}

export interface HallMapRowSpec {
  id: string;
  section_id: string;
  name: string;
  x: number;
  y: number;
  rotation: number;
  seat_gap: number;
  seat_size: number;
  is_active: boolean;
}

export interface HallMapAisleSpec {
  id: string;
  label: string;
  orientation: 'vertical' | 'horizontal';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HallMapSectionSpec {
  id: string;
  name: string;
  color: string;
  price_toman?: number;
  zone_type: 'standard' | 'vip' | 'guest' | 'balcony';
  x?: number;
  y?: number;
  rows?: number;
  cols?: number;
  row_gap?: number;
  seat_gap?: number;
  start_row_label?: string;
  aisle_after_col?: number;
  numbering_mode?: 'auto' | 'reverse' | 'custom';
}

export interface EventPricingRules {
  base_price_toman: number;
  section_prices: Record<string, number>;
  row_prices: Record<string, number>;
  seat_prices: Record<string, number>;
  permanent_locked_seats?: string[];
  permanent_lock_reasons?: Record<string, string>;
}

/**
 * Backend authoritative seat price resolver.
 * Priority:
 *  1. Specific Seat Price (seat_code or seat id)
 *  2. Specific Row Price (row_id or row_label)
 *  3. Specific Section Price (section_id or section_name)
 *  4. Event Base Price
 */
export function resolveEventSeatPrice(
  seat: { id?: string; seat_code: string; row_id?: string; row_label: string; section_id?: string; section_name: string; price_toman?: number },
  rules: EventPricingRules
): number {
  const sp = rules.seat_prices || {};
  const rp = rules.row_prices || {};
  const secp = rules.section_prices || {};

  if (sp[seat.seat_code] != null && Number.isFinite(Number(sp[seat.seat_code]))) {
    return Math.max(0, Math.round(Number(sp[seat.seat_code])));
  }
  if (seat.id && sp[seat.id] != null && Number.isFinite(Number(sp[seat.id]))) {
    return Math.max(0, Math.round(Number(sp[seat.id])));
  }
  if (seat.row_id && rp[seat.row_id] != null && Number.isFinite(Number(rp[seat.row_id]))) {
    return Math.max(0, Math.round(Number(rp[seat.row_id])));
  }
  if (rp[seat.row_label] != null && Number.isFinite(Number(rp[seat.row_label]))) {
    return Math.max(0, Math.round(Number(rp[seat.row_label])));
  }
  if (seat.section_id && secp[seat.section_id] != null && Number.isFinite(Number(secp[seat.section_id]))) {
    return Math.max(0, Math.round(Number(secp[seat.section_id])));
  }
  if (secp[seat.section_name] != null && Number.isFinite(Number(secp[seat.section_name]))) {
    return Math.max(0, Math.round(Number(secp[seat.section_name])));
  }
  return Math.max(0, Math.round(Number(rules.base_price_toman || seat.price_toman || 0)));
}

export function buildSeatsFromHallMapLayout(sections: HallMapSectionSpec[], disabledCodes: string[] = []): HallMapSeatSpec[] {
  const seats: HallMapSeatSpec[] = [];
  const disabledSet = new Set(disabledCodes);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  for (const sec of sections) {
    const rowsCount = Number(sec.rows || 0);
    const colsCount = Number(sec.cols || 0);
    if (rowsCount <= 0 || colsCount <= 0) continue;
    const startIdx = Math.max(0, alphabet.indexOf((sec.start_row_label || 'A').toUpperCase()));
    for (let r = 0; r < rowsCount; r++) {
      const rowLabel = alphabet[startIdx + r] || `${sec.start_row_label || 'R'}${r + 1}`;
      for (let c = 1; c <= colsCount; c++) {
        const seatNum = sec.numbering_mode === 'reverse' ? colsCount - c + 1 : c;
        const seatCode = `${rowLabel}-${seatNum}`;
        const aisleOffset = sec.aisle_after_col && c > sec.aisle_after_col ? 28 : 0;
        seats.push({
          id: `${sec.id}-${rowLabel}-${seatNum}`,
          row_id: `${sec.id}-${rowLabel}`,
          seat_code: seatCode,
          section_id: sec.id,
          section_name: sec.name,
          section_color: sec.color,
          row_label: rowLabel,
          seat_number: seatNum,
          price_toman: Number(sec.price_toman || (sec as any).base_price_toman || 350000),
          x: Math.round((sec.x ?? 60) + (c - 1) * (36 + (sec.seat_gap || 6)) + aisleOffset),
          y: Math.round((sec.y ?? 80) + r * (36 + (sec.row_gap || 10))),
          size: 32,
          rotation: 0,
          disabled: disabledSet.has(seatCode),
          is_active: !disabledSet.has(seatCode),
          zone_type: sec.zone_type,
        });
      }
    }
  }
  return seats;
}

/**
 * Extracts ONLY real, valid seats from a v3 (explicit rows/seats/aisles) OR legacy (sections) hall_map record.
 * STRICT RULE: Never generates seat number 0 or dummy seat records for aisles or empty spaces.
 */
export function extractRealSeatsFromHallMap(mapRow: any): HallMapSeatSpec[] {
  const sections: HallMapSectionSpec[] = (() => {
    try { return JSON.parse(mapRow.sections_json || '[]'); } catch { return []; }
  })();
  const rows: HallMapRowSpec[] = (() => {
    try { return JSON.parse(mapRow.rows_json || '[]'); } catch { return []; }
  })();
  const explicitSeats: any[] = (() => {
    if (Array.isArray(mapRow.seats)) return mapRow.seats;
    try { return JSON.parse(mapRow.seats_json || '[]'); } catch { return []; }
  })();
  const disabledSeats: string[] = (() => {
    if (Array.isArray(mapRow.disabled_seats)) return mapRow.disabled_seats;
    try { return JSON.parse(mapRow.disabled_seats_json || '[]'); } catch { return []; }
  })();

  if (explicitSeats.length > 0) {
    const secById = new Map(sections.map((s) => [s.id, s]));
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const disabledSet = new Set(disabledSeats);
    const seenCodes = new Set<string>();
    const out: HallMapSeatSpec[] = [];

    for (const st of explicitSeats) {
      const rawNum = String(st.seat_number ?? '').trim();
      // STRICT RULE: Reject seat number 0 or empty seat numbers (never aisle placeholders)
      if (!rawNum || rawNum === '0') continue;
      const rowObj = st.row_id ? rowById.get(st.row_id) : undefined;
      const secObj = st.section_id ? secById.get(st.section_id) : rowObj?.section_id ? secById.get(rowObj.section_id) : undefined;
      const rowLabel = String(st.row_label || rowObj?.name || 'R').trim();
      let seatCode = String(st.seat_code || `${rowLabel}-${rawNum}`).trim();
      if (seenCodes.has(seatCode)) {
        seatCode = `${rowLabel}-${rawNum}-${out.length + 1}`;
      }
      seenCodes.add(seatCode);
      const isActive = st.is_active !== false && !st.disabled && (rowObj ? rowObj.is_active !== false : true) && !disabledSet.has(seatCode);

      out.push({
        id: String(st.id || seatCode),
        row_id: String(st.row_id || rowObj?.id || rowLabel),
        section_id: String(st.section_id || secObj?.id || 'default'),
        section_name: String(st.section_name || secObj?.name || 'همکف'),
        section_color: String(st.color || st.section_color || secObj?.color || '#7C3AED'),
        row_label: rowLabel,
        seat_number: rawNum,
        seat_code: seatCode,
        price_toman: Number(st.price_toman ?? secObj?.price_toman ?? 0),
        x: Math.round(Number(st.x ?? 0)),
        y: Math.round(Number(st.y ?? 0)),
        size: Number(st.size || rowObj?.seat_size || 32),
        rotation: Number(st.rotation ?? rowObj?.rotation ?? 0),
        disabled: !isActive,
        is_active: isActive,
        zone_type: (st.zone_type || secObj?.zone_type || 'standard') as HallMapSeatSpec['zone_type'],
      });
    }
    return out;
  }

  return buildSeatsFromHallMapLayout(sections, disabledSeats);
}

export function instantiateSessionSeatsFromSnapshot(
  sessionId: number,
  seatsSpec: HallMapSeatSpec[],
  priceOverrides?: Record<string, number>,
  disabledCodes: string[] = [],
  eventPricingRules?: EventPricingRules
) {
  const existing = db.prepare('SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ?').get(sessionId) as { c: number };
  if (existing.c > 0) return;

  const disabledSet = new Set(disabledCodes);
  const permLockedSet = new Set((eventPricingRules?.permanent_locked_seats || []).map((c) => String(c).trim()).filter(Boolean));
  const permReasons = eventPricingRules?.permanent_lock_reasons || {};

  const insertSeat = db.prepare(`
    INSERT INTO hall_seats (
      session_id, section_name, row_label, seat_number, seat_code, price_toman, status,
      pos_x, pos_y, section_color, is_guest_zone, row_id, section_id, seat_size, rotation, permanent_lock_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let activeCount = 0;
  const tx = db.transaction(() => {
    for (const s of seatsSpec) {
      const numStr = String(s.seat_number ?? '').trim();
      if (!numStr || numStr === '0') continue; // Never insert seat #0
      const isPermLocked = permLockedSet.has(s.seat_code);
      const isBlocked = !isPermLocked && Boolean(s.disabled || s.is_active === false || disabledSet.has(s.seat_code));
      let price: number;
      if (eventPricingRules) {
        price = resolveEventSeatPrice(s, eventPricingRules);
      } else {
        const rawPrice = priceOverrides && priceOverrides[s.section_name] != null ? priceOverrides[s.section_name] : s.price_toman;
        price = Math.max(0, Number(rawPrice || 350000));
      }
      const numericSeatNum = /^\d+$/.test(numStr) ? Number(numStr) : 1;
      const seatStatus = isPermLocked ? 'permanent_locked' : isBlocked ? 'blocked' : 'available';
      const lockReason = isPermLocked ? String(permReasons[s.seat_code] || 'قفل دائمی توسط مدیریت') : '';
      insertSeat.run(
        sessionId,
        s.section_name,
        s.row_label,
        numericSeatNum,
        s.seat_code,
        price,
        seatStatus,
        s.x || 0,
        s.y || 0,
        s.section_color || '#7C3AED',
        s.zone_type === 'guest' ? 1 : 0,
        s.row_id || s.row_label,
        s.section_id || s.section_name,
        Number(s.size || 32),
        Number(s.rotation || 0),
        lockReason
      );
      if (!isBlocked && !isPermLocked) activeCount += 1;
    }
    db.prepare('UPDATE event_sessions SET capacity = ? WHERE id = ?').run(activeCount, sessionId);
  });
  tx();
}

export function getEventPricingRules(eventId: number, fallbackBasePrice = 0): EventPricingRules {
  const row = db.prepare('SELECT * FROM event_pricing_rules WHERE event_id = ?').get(eventId) as any;
  if (!row) {
    return {
      base_price_toman: fallbackBasePrice,
      section_prices: {},
      row_prices: {},
      seat_prices: {},
      permanent_locked_seats: [],
      permanent_lock_reasons: {},
    };
  }
  return {
    base_price_toman: Number(row.base_price_toman || fallbackBasePrice),
    section_prices: (() => { try { return JSON.parse(row.section_prices_json || '{}'); } catch { return {}; } })(),
    row_prices: (() => { try { return JSON.parse(row.row_prices_json || '{}'); } catch { return {}; } })(),
    seat_prices: (() => { try { return JSON.parse(row.seat_prices_json || '{}'); } catch { return {}; } })(),
    permanent_locked_seats: (() => {
      try {
        const parsed = JSON.parse(row.permanent_locked_seats_json || '[]');
        return Array.isArray(parsed) ? Array.from(new Set(parsed.map((x) => String(x).trim()).filter(Boolean))) : [];
      } catch {
        return [];
      }
    })(),
    permanent_lock_reasons: (() => {
      try {
        const parsed = JSON.parse(row.permanent_lock_reasons_json || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    })(),
  };
}

/**
 * Applies event-level permanent seat locks across ALL non-cancelled sessions of THIS event ONLY.
 * - Never touches master hall_maps (other events using the same hall map stay completely independent).
 * - Refuses to overwrite seats already sold or issued as guest tickets.
 * - Releases any active rep lock or temporary hold on newly permanently-locked seats.
 * - Records every add/remove change in seat_status_history and audit_logs.
 */
export function syncPermanentSeatLocksForEvent(
  eventId: number,
  nextLockedCodesRaw: string[],
  nextReasonsRaw: Record<string, string> | undefined,
  actorUserId: number | null,
  actorName: string,
  ip = ''
): { added: string[]; removed: string[]; totalLocked: number; affectedSessions: number } {
  const ev = db.prepare('SELECT id, title, base_price_toman FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string; base_price_toman: number }
    | undefined;
  if (!ev) throw new Error('رویداد یافت نشد.');

  const currentRules = getEventPricingRules(eventId, Number(ev.base_price_toman || 0));
  const prevSet = new Set(currentRules.permanent_locked_seats || []);
  const nextClean = Array.from(
    new Set((Array.isArray(nextLockedCodesRaw) ? nextLockedCodesRaw : []).map((c) => String(c).trim()).filter(Boolean))
  );
  const nextSet = new Set(nextClean);

  const added = nextClean.filter((c) => !prevSet.has(c));
  const removed = Array.from(prevSet).filter((c) => !nextSet.has(c));

  const cleanReasons: Record<string, string> = {};
  const mergedReasons = { ...(currentRules.permanent_lock_reasons || {}), ...(nextReasonsRaw || {}) };
  for (const code of nextClean) {
    const r = String(mergedReasons[code] || '').trim().slice(0, 160);
    if (r) cleanReasons[code] = r;
  }

  const sessions = db
    .prepare(`SELECT id, title, status FROM event_sessions WHERE event_id = ? AND sale_type = 'seated' AND status != 'cancelled'`)
    .all(eventId) as { id: number; title: string; status: string }[];

  const tx = db.transaction(() => {
    // 1. Validate none of the newly locked seats are already sold or issued as guest tickets in any active session
    if (added.length > 0 && sessions.length > 0) {
      const ph = added.map(() => '?').join(',');
      for (const s of sessions) {
        const conflict = db
          .prepare(
            `SELECT seat_code, status FROM hall_seats
             WHERE session_id = ? AND seat_code IN (${ph}) AND status IN ('sold', 'guest')
             LIMIT 1`
          )
          .get(s.id, ...added) as { seat_code: string; status: string } | undefined;
        if (conflict) {
          throw new Error(
            `صندلی ${conflict.seat_code} در سانس «${s.title}» قبلاً ${
              conflict.status === 'guest' ? 'به عنوان بلیت مهمان صادر' : 'فروخته'
            } شده و امکان قفل دائمی آن وجود ندارد.`
          );
        }
      }
    }

    // 2. Persist event-level permanent_locked_seats_json + reasons on event_pricing_rules
    db.prepare(
      `INSERT INTO event_pricing_rules (
         event_id, base_price_toman, section_prices_json, row_prices_json, seat_prices_json,
         permanent_locked_seats_json, permanent_lock_reasons_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(event_id) DO UPDATE SET
         permanent_locked_seats_json = excluded.permanent_locked_seats_json,
         permanent_lock_reasons_json = excluded.permanent_lock_reasons_json,
         updated_at = datetime('now')`
    ).run(
      eventId,
      currentRules.base_price_toman,
      JSON.stringify(currentRules.section_prices || {}),
      JSON.stringify(currentRules.row_prices || {}),
      JSON.stringify(currentRules.seat_prices || {}),
      JSON.stringify(nextClean),
      JSON.stringify(cleanReasons)
    );

    const logHist = db.prepare(`
      INSERT INTO seat_status_history (session_id, seat_id, seat_code, from_status, to_status, actor_user_id, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const s of sessions) {
      // Apply added permanent locks
      for (const code of added) {
        const seat = db
          .prepare(`SELECT id, status FROM hall_seats WHERE session_id = ? AND seat_code = ?`)
          .get(s.id, code) as { id: number; status: string } | undefined;
        if (!seat || seat.status === 'sold' || seat.status === 'guest') continue;
        const reasonText = cleanReasons[code] || 'قفل دائمی توسط مدیریت';
        db.prepare(
          `UPDATE hall_seats
           SET status = 'permanent_locked', permanent_lock_reason = ?, issued_by_rep_id = NULL
           WHERE id = ?`
        ).run(reasonText, seat.id);
        logHist.run(s.id, seat.id, code, seat.status, 'permanent_locked', actorUserId, `قفل دائمی رویداد: ${reasonText}`);
      }

      // Update reason for already permanently-locked seats
      for (const code of nextClean) {
        if (added.includes(code)) continue;
        const reasonText = cleanReasons[code] || 'قفل دائمی توسط مدیریت';
        db.prepare(
          `UPDATE hall_seats SET permanent_lock_reason = ? WHERE session_id = ? AND seat_code = ? AND status = 'permanent_locked'`
        ).run(reasonText, s.id, code);
      }

      // Release removed permanent locks (only seats currently in 'permanent_locked')
      for (const code of removed) {
        const seat = db
          .prepare(`SELECT id, status FROM hall_seats WHERE session_id = ? AND seat_code = ? AND status = 'permanent_locked'`)
          .get(s.id, code) as { id: number; status: string } | undefined;
        if (!seat) continue;
        db.prepare(`UPDATE hall_seats SET status = 'available', permanent_lock_reason = '' WHERE id = ?`).run(seat.id);
        logHist.run(s.id, seat.id, code, 'permanent_locked', 'available', actorUserId, 'حذف قفل دائمی توسط سوپر ادمین');
      }

      // Recalculate true sellable capacity & sold_out/on_sale status for this session
      const sellableCount = (
        db
          .prepare(`SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ? AND status NOT IN ('blocked', 'permanent_locked')`)
          .get(s.id) as { c: number }
      ).c;
      const availableCount = (
        db.prepare(`SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ? AND status = 'available'`).get(s.id) as { c: number }
      ).c;
      db.prepare(`UPDATE event_sessions SET capacity = ? WHERE id = ?`).run(sellableCount, s.id);
      if (s.status === 'on_sale' && availableCount === 0) {
        db.prepare(`UPDATE event_sessions SET status = 'sold_out' WHERE id = ?`).run(s.id);
      } else if (s.status === 'sold_out' && availableCount > 0) {
        db.prepare(`UPDATE event_sessions SET status = 'on_sale' WHERE id = ?`).run(s.id);
      }
    }

    if (added.length > 0 || removed.length > 0) {
      writeAuditLog(
        actorUserId,
        actorName,
        'event_permanent_locks_updated',
        'event',
        eventId,
        {
          eventTitle: ev.title,
          added,
          removed,
          totalLocked: nextClean.length,
          affectedSessions: sessions.length,
          reasons: cleanReasons,
        },
        ip
      );
    }
  });

  tx.immediate();
  return { added, removed, totalLocked: nextClean.length, affectedSessions: sessions.length };
}

/**
 * Applies event-level pricing updates to all UNLOCKED future sessions' unsold seats.
 * NEVER modifies past orders, paid tickets, permanently locked seats, or locked sessions!
 */
export function syncFutureSessionPricesForEvent(eventId: number, rules: EventPricingRules): { updatedSeats: number; updatedSessions: number } {
  const sessions = db
    .prepare(
      `SELECT id FROM event_sessions
       WHERE event_id = ? AND sale_type = 'seated' AND COALESCE(pricing_locked, 0) = 0
         AND status NOT IN ('cancelled', 'completed')`
    )
    .all(eventId) as { id: number }[];

  const updSeat = db.prepare(`UPDATE hall_seats SET price_toman = ? WHERE id = ?`);
  let updatedSeats = 0;

  const tx = db.transaction(() => {
    for (const s of sessions) {
      const seats = db
        .prepare(`SELECT id, seat_code, row_id, row_label, section_id, section_name, price_toman FROM hall_seats WHERE session_id = ? AND status = 'available'`)
        .all(s.id) as any[];
      for (const st of seats) {
        const nextPrice = resolveEventSeatPrice(st, rules);
        if (nextPrice !== st.price_toman) {
          updSeat.run(nextPrice, st.id);
          updatedSeats += 1;
        }
      }
      // Update session nominal price_toman to minimum active sellable seat price or base_price
      const minSeat = db
        .prepare(`SELECT MIN(price_toman) as p FROM hall_seats WHERE session_id = ? AND status NOT IN ('blocked', 'permanent_locked')`)
        .get(s.id) as { p: number | null };
      db.prepare(`UPDATE event_sessions SET price_toman = ? WHERE id = ?`).run(minSeat?.p ?? rules.base_price_toman, s.id);
    }
    db.prepare(`UPDATE events SET base_price_toman = ? WHERE id = ?`).run(rules.base_price_toman, eventId);
  });
  tx();
  return { updatedSeats, updatedSessions: sessions.length };
}

export function generateSeatsForSession(sessionId: number, basePrice: number, rows = 6, cols = 10) {
  const existing = db.prepare('SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ?').get(sessionId) as { c: number };
  if (existing.c > 0) return;

  const insertSeat = db.prepare(`
    INSERT INTO hall_seats (session_id, section_name, row_label, seat_number, seat_code, price_toman, status, pos_x, pos_y, section_color, is_guest_zone)
    VALUES (?, ?, ?, ?, ?, ?, 'available', ?, ?, ?, 0)
  `);

  const rowLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const insertBatch = db.transaction(() => {
    for (let r = 0; r < rows; r++) {
      const rowLabel = rowLabels[r] || `R${r + 1}`;
      let sectionName = 'همکف استاندارد';
      let sectionColor = '#38BDF8';
      let multiplier = 1;
      if (r < 2) {
        sectionName = 'جایگاه ویژه VIP';
        sectionColor = '#7C3AED';
        multiplier = 1.45;
      } else if (r >= rows - 1) {
        sectionName = 'بالکن دید پانوراما';
        sectionColor = '#10B981';
        multiplier = 0.8;
      }
      const price = Math.round((basePrice * multiplier) / 10000) * 10000;
      for (let c = 1; c <= cols; c++) {
        const seatCode = `${rowLabel}-${c}`;
        const x = 60 + (c - 1) * 44 + (c > 5 ? 24 : 0);
        const y = 80 + r * 48;
        insertSeat.run(sessionId, sectionName, rowLabel, c, seatCode, price, x, y, sectionColor);
      }
    }
  });
  insertBatch();
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS brand_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      brand_name TEXT NOT NULL DEFAULT 'TIKAMA | تیکاما',
      slogan TEXT NOT NULL DEFAULT 'تیکاما؛ بلیت تجربه‌های تازه',
      domain TEXT DEFAULT '',
      contact_phone TEXT DEFAULT '021-88901234',
      contact_email TEXT DEFAULT 'hello@tikama.ir',
      contact_address TEXT DEFAULT 'تهران، بلوار نلسون ماندلا، پلاک ۱۴۲، خانه فرهنگ تیکاما',
      primary_color TEXT NOT NULL DEFAULT '#3B6BFF',
      secondary_color TEXT NOT NULL DEFAULT '#2754E6',
      accent_color TEXT NOT NULL DEFAULT '#E6A23C',
      bg_dark TEXT NOT NULL DEFAULT '#090B10',
      surface_dark TEXT NOT NULL DEFAULT '#121620',
      text_dark TEXT NOT NULL DEFAULT '#F4F6FA',
      button_color TEXT NOT NULL DEFAULT '#3B6BFF',
      font_family TEXT NOT NULL DEFAULT 'Vazirmatn',
      custom_font_url TEXT DEFAULT '',
      default_theme TEXT NOT NULL DEFAULT 'dark',
      logo_main TEXT DEFAULT '',
      logo_header TEXT DEFAULT '',
      logo_dark TEXT DEFAULT '',
      logo_light TEXT DEFAULT '',
      logo_admin TEXT DEFAULT '',
      logo_rep TEXT DEFAULT '',
      logo_ticket TEXT DEFAULT '',
      logo_pdf TEXT DEFAULT '',
      logo_footer TEXT DEFAULT '',
      favicon TEXT DEFAULT '',
      browser_icon TEXT DEFAULT '',
      pwa_icon TEXT DEFAULT '',
      android_icon TEXT DEFAULT '',
      ios_icon TEXT DEFAULT '',
      shortcut_icon TEXT DEFAULT '',
      asset_version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT UNIQUE,
      mobile TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('super_admin', 'sales_rep', 'scanner', 'customer')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mobile TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permission_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      description TEXT DEFAULT '',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales_representatives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rep_code TEXT UNIQUE NOT NULL,
      permission_group_id INTEGER REFERENCES permission_groups(id),
      custom_permissions_json TEXT NOT NULL DEFAULT '[]',
      allowed_event_ids_json TEXT NOT NULL DEFAULT '[]',
      commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed_per_ticket', 'tiered')),
      commission_rate REAL NOT NULL DEFAULT 8.0,
      fixed_amount_toman INTEGER NOT NULL DEFAULT 0,
      tiered_rules_json TEXT NOT NULL DEFAULT '[]',
      settlement_iban TEXT DEFAULT '',
      settlement_bank TEXT DEFAULT '',
      started_at TEXT DEFAULT (datetime('now')),
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      icon TEXT DEFAULT 'Sparkles',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS hall_maps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      venue_name TEXT NOT NULL DEFAULT '',
      complex_name TEXT DEFAULT '',
      province TEXT DEFAULT '',
      city TEXT DEFAULT 'تهران',
      district TEXT DEFAULT '',
      address TEXT DEFAULT '',
      postal_code TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      venue_description TEXT DEFAULT '',
      neshan_code TEXT DEFAULT '',
      neshan_url TEXT DEFAULT '',
      geo_lat REAL,
      geo_lng REAL,
      canvas_width INTEGER NOT NULL DEFAULT 880,
      canvas_height INTEGER NOT NULL DEFAULT 540,
      stage_label TEXT NOT NULL DEFAULT 'صحنه اجرا / STAGE',
      sections_json TEXT NOT NULL DEFAULT '[]',
      disabled_seats_json TEXT NOT NULL DEFAULT '[]',
      custom_seats_json TEXT NOT NULL DEFAULT '[]',
      total_seats INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      parent_map_id INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      organizer TEXT NOT NULL,
      director TEXT DEFAULT '',
      artists TEXT DEFAULT '',
      cover_image TEXT NOT NULL,
      poster_image TEXT DEFAULT '',
      gallery_json TEXT NOT NULL DEFAULT '[]',
      promo_video_url TEXT DEFAULT '',
      summary TEXT DEFAULT '',
      description TEXT NOT NULL,
      venue_source TEXT NOT NULL DEFAULT 'saved',
      venue_name TEXT NOT NULL,
      complex_name TEXT DEFAULT '',
      province TEXT DEFAULT '',
      city TEXT NOT NULL,
      district TEXT DEFAULT '',
      address TEXT NOT NULL,
      postal_code TEXT DEFAULT '',
      venue_phone TEXT DEFAULT '',
      venue_description TEXT DEFAULT '',
      neshan_code TEXT DEFAULT '',
      neshan_url TEXT DEFAULT '',
      geo_lat REAL,
      geo_lng REAL,
      venue_snapshot_json TEXT DEFAULT '{}',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      jalali_date_label TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 120,
      age_limit TEXT DEFAULT 'همه سنین',
      rules TEXT DEFAULT 'لطفاً ۳۰ دقیقه پیش از آغاز برنامه در سالن حضور داشته باشید.',
      contact_info TEXT DEFAULT '021-88901234',
      total_capacity INTEGER NOT NULL DEFAULT 100,
      base_price_toman INTEGER NOT NULL DEFAULT 450000,
      commission_override_percent REAL,
      has_seat_map INTEGER NOT NULL DEFAULT 1,
      sale_status TEXT NOT NULL DEFAULT 'on_sale' CHECK (sale_status IN ('draft', 'on_sale', 'paused', 'sold_out', 'ended')),
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      is_recommended INTEGER NOT NULL DEFAULT 0,
      is_special_offer INTEGER NOT NULL DEFAULT 0,
      exclude_from_bestsellers INTEGER NOT NULL DEFAULT 0,
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_user_id INTEGER NOT NULL,
      current_step INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      session_date TEXT NOT NULL,
      jalali_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT DEFAULT '',
      capacity INTEGER NOT NULL DEFAULT 60,
      sold_count INTEGER NOT NULL DEFAULT 0,
      guest_count INTEGER NOT NULL DEFAULT 0,
      price_toman INTEGER NOT NULL,
      sale_type TEXT NOT NULL DEFAULT 'seated',
      hall_map_id INTEGER,
      hall_map_snapshot_json TEXT DEFAULT '',
      site_commission_percent REAL NOT NULL DEFAULT 5.0,
      sale_starts_at TEXT,
      sale_ends_at TEXT,
      badge_text TEXT DEFAULT '',
      badge_color TEXT DEFAULT 'violet',
      badge_active INTEGER NOT NULL DEFAULT 0,
      allow_late_rep_sale INTEGER NOT NULL DEFAULT 0,
      access_status TEXT NOT NULL DEFAULT 'public' CHECK (access_status IN ('draft', 'reps_only', 'public')),
      rep_access_enabled INTEGER NOT NULL DEFAULT 1,
      online_sale_status TEXT NOT NULL DEFAULT 'active' CHECK (online_sale_status IN ('disabled', 'scheduled', 'active', 'paused', 'sold_out')),
      timer_enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'on_sale' CHECK (status IN ('on_sale', 'paused', 'sold_out', 'cancelled', 'scheduled', 'closed'))
    );

    CREATE TABLE IF NOT EXISTS session_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'violet',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hall_seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      section_name TEXT NOT NULL,
      row_label TEXT NOT NULL,
      seat_number INTEGER NOT NULL,
      seat_code TEXT NOT NULL,
      price_toman INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'blocked', 'guest', 'permanent_locked')),
      order_id INTEGER,
      pos_x INTEGER DEFAULT 0,
      pos_y INTEGER DEFAULT 0,
      section_color TEXT DEFAULT '#7C3AED',
      is_guest_zone INTEGER DEFAULT 0,
      guest_ticket_id INTEGER,
      issued_by_rep_id INTEGER,
      row_id TEXT DEFAULT '',
      section_id TEXT DEFAULT '',
      seat_size INTEGER DEFAULT 32,
      rotation REAL DEFAULT 0,
      permanent_lock_reason TEXT DEFAULT '',
      UNIQUE(session_id, seat_code)
    );

    CREATE TABLE IF NOT EXISTS ticket_deletion_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      ticket_code TEXT NOT NULL,
      rep_id INTEGER,
      deleted_by_user_id INTEGER,
      event_id INTEGER NOT NULL,
      session_id INTEGER NOT NULL,
      row_label TEXT DEFAULT '',
      seat_number TEXT DEFAULT '',
      seat_label TEXT DEFAULT '',
      buyer_name TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seat_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      seat_id INTEGER,
      seat_code TEXT DEFAULT '',
      from_status TEXT DEFAULT '',
      to_status TEXT NOT NULL,
      actor_user_id INTEGER,
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS capacity_change_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      actor_user_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('percent', 'fixed')),
      value INTEGER NOT NULL,
      max_discount_toman INTEGER NOT NULL DEFAULT 0,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      per_customer_limit INTEGER NOT NULL DEFAULT 1,
      starts_at TEXT,
      ends_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE NOT NULL,
      idempotency_key TEXT UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
      event_id INTEGER NOT NULL REFERENCES events(id),
      session_id INTEGER NOT NULL REFERENCES event_sessions(id),
      buyer_name TEXT NOT NULL,
      buyer_mobile TEXT NOT NULL,
      buyer_email TEXT DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'online' CHECK (channel IN ('online', 'representative', 'box_office', 'guest')),
      payment_method TEXT NOT NULL DEFAULT 'online_gateway' CHECK (payment_method IN ('online_gateway', 'cash', 'pos_terminal', 'rep_credit', 'complimentary')),
      gateway_id INTEGER,
      subtotal_toman INTEGER NOT NULL,
      discount_code TEXT DEFAULT '',
      discount_toman INTEGER NOT NULL DEFAULT 0,
      site_fee_toman INTEGER NOT NULL DEFAULT 0,
      total_toman INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'TOMAN',
      ticket_count INTEGER NOT NULL DEFAULT 1,
      is_guest INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'paid', 'failed', 'cancelled', 'refunded', 'completed')),
      payment_ref TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      seat_id INTEGER REFERENCES hall_seats(id),
      seat_label TEXT NOT NULL,
      section_name TEXT NOT NULL,
      unit_price_toman INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT DEFAULT '',
      actor_user_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT UNIQUE NOT NULL,
      qr_token TEXT UNIQUE NOT NULL,
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id),
      session_id INTEGER NOT NULL REFERENCES event_sessions(id),
      seat_label TEXT NOT NULL,
      section_name TEXT NOT NULL,
      buyer_name TEXT NOT NULL,
      buyer_mobile TEXT NOT NULL,
      price_toman INTEGER NOT NULL,
      is_guest INTEGER NOT NULL DEFAULT 0,
      issued_by_rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'used', 'cancelled', 'refunded')),
      used_at TEXT,
      scanned_by_user_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_gateways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      adapter_type TEXT NOT NULL DEFAULT 'direct_api' CHECK (adapter_type IN ('direct_api', 'wp_bridge')),
      merchant_id TEXT DEFAULT '',
      api_key_enc TEXT DEFAULT '',
      terminal_id TEXT DEFAULT '',
      username TEXT DEFAULT '',
      password_enc TEXT DEFAULT '',
      callback_url TEXT DEFAULT '',
      endpoint_url TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_status TEXT DEFAULT 'configured',
      last_checked_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      gateway_id INTEGER REFERENCES payment_gateways(id),
      amount_toman INTEGER NOT NULL,
      authority TEXT NOT NULL,
      ref_id TEXT DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('initiated', 'verified', 'failed', 'refunded')),
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_gateways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      adapter_type TEXT NOT NULL DEFAULT 'direct_api' CHECK (adapter_type IN ('direct_api', 'wp_bridge')),
      api_key_enc TEXT DEFAULT '',
      username TEXT DEFAULT '',
      password_enc TEXT DEFAULT '',
      sender_number TEXT DEFAULT '',
      endpoint_url TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_status TEXT DEFAULT 'configured',
      last_checked_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gateway_id INTEGER REFERENCES sms_gateways(id),
      recipient_mobile TEXT NOT NULL,
      event_key TEXT NOT NULL,
      message_body TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
      provider_response TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_provider_patterns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_code TEXT NOT NULL,
      gateway_id INTEGER REFERENCES sms_gateways(id) ON DELETE CASCADE,
      event_key TEXT NOT NULL,
      template_code TEXT NOT NULL DEFAULT '',
      param_names_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(provider_code, event_key)
    );

    CREATE TABLE IF NOT EXISTS plugin_inspector_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      detected_kind TEXT NOT NULL DEFAULT 'unknown',
      detected_provider TEXT DEFAULT '',
      findings_json TEXT NOT NULL DEFAULT '{}',
      warnings_json TEXT NOT NULL DEFAULT '[]',
      uploaded_by_user_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wp_bridge_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_enabled INTEGER NOT NULL DEFAULT 0,
      bridge_url TEXT DEFAULT '',
      api_key_enc TEXT DEFAULT '',
      signing_secret_enc TEXT DEFAULT '',
      allowed_plugins_json TEXT NOT NULL DEFAULT '["zarinpal-wp","idpay-wp","kavenegar-wp","melipayamak-wp"]',
      last_ping_status TEXT DEFAULT 'not_configured',
      last_ping_at TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homepage_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_key TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS cms_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      page_type TEXT NOT NULL DEFAULT 'page' CHECK (page_type IN ('page', 'article', 'news', 'faq')),
      content TEXT NOT NULL,
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS media_library (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT DEFAULT 'image/jpeg',
      size_bytes INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS header_menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT 'category',
      target_value TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, event_id)
    );

    CREATE TABLE IF NOT EXISTS event_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      rejection_reason TEXT DEFAULT '',
      is_verified_buyer INTEGER NOT NULL DEFAULT 0,
      moderated_by_user_id INTEGER,
      moderated_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL DEFAULT 'customer' CHECK (sender_role IN ('customer', 'sales_rep')),
      rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
      category TEXT NOT NULL DEFAULT 'general',
      topic TEXT DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting_user', 'answered', 'closed')),
      assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      admin_reply TEXT DEFAULT '',
      unread_by_admin INTEGER NOT NULL DEFAULT 1,
      unread_by_user INTEGER NOT NULL DEFAULT 0,
      last_message_at TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      closed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_name TEXT DEFAULT 'سیستم',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version TEXT NOT NULL,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_pricing_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER UNIQUE NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      base_price_toman INTEGER NOT NULL DEFAULT 0,
      section_prices_json TEXT NOT NULL DEFAULT '{}',
      row_prices_json TEXT NOT NULL DEFAULT '{}',
      seat_prices_json TEXT NOT NULL DEFAULT '{}',
      permanent_locked_seats_json TEXT NOT NULL DEFAULT '[]',
      permanent_lock_reasons_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      text_color TEXT NOT NULL DEFAULT '#F8FAFC',
      bg_color TEXT NOT NULL DEFAULT '#1E1B4B',
      font_size TEXT NOT NULL DEFAULT '14px',
      font_weight TEXT NOT NULL DEFAULT '600',
      icon TEXT NOT NULL DEFAULT 'megaphone',
      border_color TEXT NOT NULL DEFAULT '#7C3AED',
      border_width INTEGER NOT NULL DEFAULT 1,
      border_radius INTEGER NOT NULL DEFAULT 14,
      layout_mode TEXT NOT NULL DEFAULT 'full' CHECK (layout_mode IN ('full', 'inline')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_content_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      text_color TEXT NOT NULL DEFAULT '#E2E8F0',
      bg_color TEXT NOT NULL DEFAULT '#121524',
      font_family TEXT NOT NULL DEFAULT 'Vazirmatn',
      font_size TEXT NOT NULL DEFAULT '14px',
      font_weight TEXT NOT NULL DEFAULT '400',
      padding_px INTEGER NOT NULL DEFAULT 20,
      border_color TEXT NOT NULL DEFAULT '#272C44',
      border_radius INTEGER NOT NULL DEFAULT 16,
      icon TEXT NOT NULL DEFAULT 'file-text',
      image_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hero_banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      button_text TEXT DEFAULT 'مشاهده جزئیات',
      target_url TEXT DEFAULT '',
      desktop_image_url TEXT NOT NULL,
      mobile_image_url TEXT DEFAULT '',
      display_duration_ms INTEGER NOT NULL DEFAULT 5000,
      starts_at TEXT,
      ends_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ticket_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER UNIQUE REFERENCES events(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT 'قالب پیش‌فرض تیکاما',
      bg_color TEXT NOT NULL DEFAULT '#0F172A',
      card_color TEXT NOT NULL DEFAULT '#1E293B',
      primary_color TEXT NOT NULL DEFAULT '#7C3AED',
      accent_color TEXT NOT NULL DEFAULT '#38BDF8',
      text_color TEXT NOT NULL DEFAULT '#F8FAFC',
      font_family TEXT NOT NULL DEFAULT 'Vazirmatn',
      show_poster INTEGER NOT NULL DEFAULT 1,
      show_logo INTEGER NOT NULL DEFAULT 1,
      header_note TEXT DEFAULT 'بلیت رسمی و معتبر سامانه تیکاما',
      footer_note TEXT DEFAULT 'ارائه این بلیت (چاپی یا دیجیتال) با کد QR خوانا در گیت ورودی الزامی است.',
      layout_style TEXT NOT NULL DEFAULT 'poster_hero' CHECK (layout_style IN ('poster_hero', 'classic', 'minimal')),
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homepage_intro_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_active INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL DEFAULT 'تیکاما؛ بلیت تجربه‌های تازه',
      description TEXT NOT NULL DEFAULT 'کشف و رزرو آنلاین بلیت تئاتر، کنسرت، سینما، نمایشگاه و جشنواره‌های رسمی با انتخاب دقیق صندلی و دریافت بلیت PDF با QR معتبر.',
      title_color TEXT NOT NULL DEFAULT '',
      text_color TEXT NOT NULL DEFAULT '',
      title_size INTEGER NOT NULL DEFAULT 30,
      text_size INTEGER NOT NULL DEFAULT 14,
      font_family TEXT NOT NULL DEFAULT 'Vazirmatn',
      text_align TEXT NOT NULL DEFAULT 'right' CHECK (text_align IN ('right', 'center', 'left')),
      bg_color TEXT NOT NULL DEFAULT '',
      bg_image_url TEXT NOT NULL DEFAULT '',
      padding_y INTEGER NOT NULL DEFAULT 36,
      min_height INTEGER NOT NULL DEFAULT 0,
      search_enabled INTEGER NOT NULL DEFAULT 1,
      search_placeholder TEXT NOT NULL DEFAULT 'جست‌وجوی نمایش، کنسرت، سالن یا شهر...',
      search_bg_color TEXT NOT NULL DEFAULT '',
      search_text_color TEXT NOT NULL DEFAULT '',
      search_font_size INTEGER NOT NULL DEFAULT 14,
      search_button_text TEXT NOT NULL DEFAULT 'جست‌وجو',
      search_button_bg TEXT NOT NULL DEFAULT '#7C3AED',
      search_button_text_color TEXT NOT NULL DEFAULT '#FFFFFF',
      search_radius INTEGER NOT NULL DEFAULT 12,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cms_page_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id INTEGER NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
      page_slug TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      meta_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
      change_note TEXT DEFAULT '',
      created_by_user_id INTEGER,
      created_by_name TEXT DEFAULT 'سیستم',
      created_at TEXT DEFAULT (datetime('now')),
      published_at TEXT
    );

    CREATE TABLE IF NOT EXISTS faq_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      answer_html TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

  `);

  runNonDestructiveMigrations();

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_hall_seats_session ON hall_seats(session_id, status);
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_rep ON orders(rep_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_qr ON tickets(qr_token);
    CREATE INDEX IF NOT EXISTS idx_tickets_rep_active ON tickets(issued_by_rep_id, deleted_at);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_ticket_deletions_rep ON ticket_deletion_logs(rep_id, deleted_at);
    CREATE INDEX IF NOT EXISTS idx_reviews_event_status ON event_reviews(event_id, status);
    CREATE INDEX IF NOT EXISTS idx_event_announcements_ev ON event_announcements(event_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_event_content_blocks_ev ON event_content_blocks(event_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_hero_banners_active ON hero_banners(is_active, sort_order);
    CREATE INDEX IF NOT EXISTS idx_cms_versions_page ON cms_page_versions(page_slug, version_number);
    CREATE INDEX IF NOT EXISTS idx_faq_items_sort ON faq_items(is_active, sort_order);
    CREATE INDEX IF NOT EXISTS idx_session_tags_sess ON session_tags(session_id, sort_order, id);
  `);

  seedInitialDefaults();
}

// Upgrade any existing v1.0 / v2.0 SQLite database in place without losing a single row!
function runNonDestructiveMigrations() {
  ensureColumn('hall_maps', 'rows_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('hall_maps', 'seats_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('hall_maps', 'aisles_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('hall_maps', 'complex_name', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'province', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'district', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'address', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'postal_code', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'phone', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'venue_description', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'neshan_code', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'neshan_url', "TEXT DEFAULT ''");
  ensureColumn('hall_maps', 'geo_lat', 'REAL');
  ensureColumn('hall_maps', 'geo_lng', 'REAL');

  ensureColumn('events', 'poster_image', "TEXT DEFAULT ''");
  ensureColumn('events', 'exclude_from_bestsellers', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'hall_map_id', 'INTEGER');
  ensureColumn('events', 'hall_map_snapshot_json', "TEXT DEFAULT ''");
  ensureColumn('events', 'pricing_locked', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'ticket_template_id', 'INTEGER');
  ensureColumn('events', 'summary_html', "TEXT DEFAULT ''");
  ensureColumn('events', 'description_html', "TEXT DEFAULT ''");
  ensureColumn('events', 'summary_style_json', "TEXT DEFAULT '{}'");
  ensureColumn('events', 'description_style_json', "TEXT DEFAULT '{}'");
  ensureColumn('events', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('events', 'venue_source', "TEXT NOT NULL DEFAULT 'saved'");
  ensureColumn('events', 'complex_name', "TEXT DEFAULT ''");
  ensureColumn('events', 'province', "TEXT DEFAULT ''");
  ensureColumn('events', 'district', "TEXT DEFAULT ''");
  ensureColumn('events', 'postal_code', "TEXT DEFAULT ''");
  ensureColumn('events', 'venue_phone', "TEXT DEFAULT ''");
  ensureColumn('events', 'venue_description', "TEXT DEFAULT ''");
  ensureColumn('events', 'neshan_code', "TEXT DEFAULT ''");
  ensureColumn('events', 'neshan_url', "TEXT DEFAULT ''");
  const addedVenueSnapshot = ensureColumn('events', 'venue_snapshot_json', "TEXT DEFAULT '{}'");

  ensureColumn('event_sessions', 'end_time', "TEXT DEFAULT ''");
  ensureColumn('event_sessions', 'guest_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_sessions', 'sale_type', "TEXT NOT NULL DEFAULT 'seated'");
  ensureColumn('event_sessions', 'hall_map_id', 'INTEGER');
  ensureColumn('event_sessions', 'hall_map_snapshot_json', "TEXT DEFAULT ''");
  ensureColumn('event_sessions', 'site_commission_percent', 'REAL NOT NULL DEFAULT 5.0');
  ensureColumn('event_sessions', 'badge_text', "TEXT DEFAULT ''");
  ensureColumn('event_sessions', 'badge_color', "TEXT DEFAULT 'violet'");
  ensureColumn('event_sessions', 'badge_active', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_sessions', 'allow_late_rep_sale', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_sessions', 'pricing_locked', 'INTEGER NOT NULL DEFAULT 0');
  const addedAccessStatus = ensureColumn('event_sessions', 'access_status', "TEXT NOT NULL DEFAULT 'public'");
  ensureColumn('event_sessions', 'rep_access_enabled', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('event_sessions', 'online_sale_status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('event_sessions', 'timer_enabled', 'INTEGER NOT NULL DEFAULT 0');

  if (addedAccessStatus) {
    const nowIso = new Date().toISOString();
    const existingSessions = db
      .prepare('SELECT id, status, sale_starts_at FROM event_sessions')
      .all() as { id: number; status: string; sale_starts_at: string | null }[];
    const updSess = db.prepare(
      `UPDATE event_sessions SET access_status = ?, rep_access_enabled = ?, online_sale_status = ?, timer_enabled = ? WHERE id = ?`
    );
    for (const s of existingSessions) {
      const hasFutureStart = Boolean(s.sale_starts_at && new Date(s.sale_starts_at).toISOString() > nowIso);
      if (s.status === 'cancelled') {
        updSess.run('draft', 0, 'disabled', 0, s.id);
      } else if (s.status === 'paused') {
        updSess.run('public', 1, 'paused', 0, s.id);
      } else if (s.status === 'sold_out') {
        updSess.run('public', 1, 'sold_out', 0, s.id);
      } else if (s.status === 'closed') {
        updSess.run('public', 1, 'disabled', 0, s.id);
      } else if (s.status === 'scheduled' || hasFutureStart) {
        updSess.run('public', 1, 'scheduled', 1, s.id);
      } else {
        updSess.run('public', 1, 'active', 0, s.id);
      }
    }
  }

  if (addedVenueSnapshot) {
    const existingEvents = db
      .prepare(
        `SELECT id, hall_map_id, venue_name, complex_name, province, city, district, address,
                postal_code, venue_phone, venue_description, neshan_code, neshan_url, geo_lat, geo_lng, venue_snapshot_json
         FROM events`
      )
      .all() as any[];
    const updEvSnap = db.prepare(`UPDATE events SET venue_snapshot_json = ?, venue_source = ? WHERE id = ?`);
    for (const ev of existingEvents) {
      if (ev.venue_snapshot_json && ev.venue_snapshot_json !== '{}') continue;
      // Avoid inventing a Neshan pin from legacy schema default 35.6892 / 51.3890 when no Neshan link/code was entered
      const isLegacyDefaultCoords =
        Math.abs(Number(ev.geo_lat) - 35.6892) < 0.0001 &&
        Math.abs(Number(ev.geo_lng) - 51.389) < 0.0001 &&
        !ev.neshan_code &&
        !ev.neshan_url;
      const snap = buildVenueSnapshot({
        ...ev,
        geo_lat: isLegacyDefaultCoords ? null : ev.geo_lat,
        geo_lng: isLegacyDefaultCoords ? null : ev.geo_lng,
      });
      updEvSnap.run(JSON.stringify(snap), snap.venue_source, ev.id);
    }
  }

  ensureColumn('orders', 'site_fee_toman', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'site_fee_percent', 'REAL NOT NULL DEFAULT 5.0');
  ensureColumn('orders', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'terms_version_id', 'INTEGER');
  ensureColumn('orders', 'terms_version_number', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('tickets', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('tickets', 'issued_by_rep_id', 'INTEGER');
  ensureColumn('tickets', 'row_label', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'seat_number', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'sale_type', "TEXT DEFAULT 'seated'");
  ensureColumn('tickets', 'template_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('tickets', 'template_snapshot_json', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'deleted_at', 'TEXT');
  ensureColumn('tickets', 'deleted_by_user_id', 'INTEGER');
  ensureColumn('tickets', 'deleted_by_rep_id', 'INTEGER');
  ensureColumn('tickets', 'delete_reason', "TEXT DEFAULT ''");

  ensureColumn('event_reviews', 'status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('event_reviews', 'rejection_reason', "TEXT DEFAULT ''");
  ensureColumn('event_reviews', 'is_verified_buyer', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_reviews', 'moderated_by_user_id', 'INTEGER');
  ensureColumn('event_reviews', 'moderated_at', 'TEXT');

  ensureColumn('cms_pages', 'draft_title', "TEXT DEFAULT ''");
  ensureColumn('cms_pages', 'draft_content', "TEXT DEFAULT ''");
  ensureColumn('cms_pages', 'content_style_json', "TEXT DEFAULT '{}'");
  ensureColumn('cms_pages', 'contact_info_json', "TEXT DEFAULT '{}'");
  ensureColumn('cms_pages', 'about_sections_json', "TEXT DEFAULT '{}'");
  ensureColumn('cms_pages', 'current_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('cms_pages', 'published_at', 'TEXT');
  ensureColumn('cms_pages', 'published_by_user_id', 'INTEGER');
  ensureColumn('cms_pages', 'published_by_name', "TEXT DEFAULT ''");

  ensureColumn('event_pricing_rules', 'permanent_locked_seats_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('event_pricing_rules', 'permanent_lock_reasons_json', "TEXT NOT NULL DEFAULT '{}'");

  // Phase 3: Checkout, OTP ownership, automatic customer account creation, and server-verified payment columns (lossless!)
  ensureColumn('users', 'first_name', "TEXT DEFAULT ''");
  ensureColumn('users', 'last_name', "TEXT DEFAULT ''");
  ensureColumn('otp_codes', 'attempts', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'buyer_first_name', "TEXT DEFAULT ''");
  ensureColumn('orders', 'buyer_last_name', "TEXT DEFAULT ''");
  ensureColumn('orders', 'payment_authority', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'user_id', 'INTEGER');
  ensureColumn('payment_transactions', 'gateway_state', "TEXT DEFAULT 'pending'");
  ensureColumn('payment_transactions', 'gateway_receipt_sig', "TEXT DEFAULT ''");
  ensureColumn('payment_transactions', 'verified_at', 'TEXT');

  // Phase 4: Per-event pre-show ticket notice, independent per-ticket reservation codes, and template secondary color (lossless!)
  ensureColumn('events', 'pre_show_notice_html', "TEXT DEFAULT ''");
  ensureColumn('events', 'pre_show_notice_style_json', "TEXT DEFAULT '{}'");
  ensureColumn('tickets', 'reservation_code', "TEXT DEFAULT ''");
  ensureColumn('ticket_templates', 'secondary_color', "TEXT DEFAULT '#0F172A'");

  // Phase 5: Automatic & manual event archive control (lossless!)
  ensureColumn('events', 'archive_override', "TEXT NOT NULL DEFAULT 'auto'");
  ensureColumn('events', 'archived_at', "TEXT DEFAULT ''");

  // PDF & Ticket Numbering Phase: Shared 8-digit purely numeric ticket number per order/batch + check-in log (lossless!)
  ensureColumn('discounts', 'max_discount_toman', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'ticket_number', "TEXT DEFAULT ''");
  ensureColumn('orders', 'pdf_generated_at', 'TEXT');
  ensureColumn('tickets', 'ticket_number', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'rep_batch_key', "TEXT DEFAULT ''");

  db.exec(`
    CREATE TABLE IF NOT EXISTS ticket_number_registry (
      ticket_number TEXT PRIMARY KEY CHECK (length(ticket_number) = 8 AND ticket_number GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      rep_batch_key TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ticket_checkins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT NOT NULL,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      tickets_count INTEGER NOT NULL DEFAULT 1,
      operator_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      operator_name TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT 'manual',
      checked_in_at TEXT DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_ticket_number ON orders(ticket_number) WHERE COALESCE(ticket_number, '') != '';
    CREATE INDEX IF NOT EXISTS idx_tickets_ticket_number ON tickets(ticket_number) WHERE COALESCE(ticket_number, '') != '';
    CREATE INDEX IF NOT EXISTS idx_ticket_checkins_number ON ticket_checkins(ticket_number);
  `);

  // Preserve legacy index without mutating existing reservation_code values
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_reservation_code ON tickets(reservation_code) WHERE reservation_code != ''`);

  // Losslessly remove temporary seat locks ('held', 'locked', held_by_session, held_until, lock_id, seat_locks table)
  // while 100% preserving sold, guest, blocked, permanent_locked, and available seats!
  const hallSeatsMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='hall_seats'`).get() as { sql: string } | undefined;
  const seatLocksTableExists = Boolean(
    db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='seat_locks'`).get()
  );
  if (
    seatLocksTableExists ||
    (hallSeatsMeta &&
      (hallSeatsMeta.sql.includes("'held'") ||
        hallSeatsMeta.sql.includes("'locked'") ||
        hallSeatsMeta.sql.includes('held_by_session') ||
        hallSeatsMeta.sql.includes('lock_id') ||
        !hallSeatsMeta.sql.includes("'permanent_locked'")))
  ) {
    const existingCols = (db.prepare('PRAGMA table_info(hall_seats)').all() as { name: string }[]).map((c) => c.name);
    const colExpr = (name: string, fallback: string) => (existingCols.includes(name) ? name : `${fallback} AS ${name}`);
    db.pragma('foreign_keys = OFF');
    const migrateNoTempLocks = db.transaction(() => {
      db.exec(`DROP TABLE IF EXISTS seat_locks;`);
      db.exec(`
        CREATE TABLE hall_seats_v4 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
          section_name TEXT NOT NULL,
          row_label TEXT NOT NULL,
          seat_number INTEGER NOT NULL,
          seat_code TEXT NOT NULL,
          price_toman INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'blocked', 'guest', 'permanent_locked')),
          order_id INTEGER,
          pos_x INTEGER DEFAULT 0,
          pos_y INTEGER DEFAULT 0,
          section_color TEXT DEFAULT '#7C3AED',
          is_guest_zone INTEGER DEFAULT 0,
          guest_ticket_id INTEGER,
          issued_by_rep_id INTEGER,
          row_id TEXT DEFAULT '',
          section_id TEXT DEFAULT '',
          seat_size INTEGER DEFAULT 32,
          rotation REAL DEFAULT 0,
          permanent_lock_reason TEXT DEFAULT '',
          UNIQUE(session_id, seat_code)
        );
        INSERT INTO hall_seats_v4 (
          id, session_id, section_name, row_label, seat_number, seat_code, price_toman, status,
          order_id, pos_x, pos_y, section_color, is_guest_zone,
          guest_ticket_id, issued_by_rep_id, row_id, section_id, seat_size, rotation, permanent_lock_reason
        )
        SELECT
          id, session_id, section_name, row_label, seat_number, seat_code, price_toman,
          CASE WHEN status IN ('held', 'locked') THEN 'available' ELSE status END,
          CASE WHEN status IN ('held', 'locked') THEN NULL ELSE ${colExpr('order_id', 'NULL')} END,
          ${colExpr('pos_x', '0')},
          ${colExpr('pos_y', '0')},
          ${colExpr('section_color', "'#7C3AED'")},
          ${colExpr('is_guest_zone', '0')},
          ${colExpr('guest_ticket_id', 'NULL')},
          CASE WHEN status IN ('held', 'locked') THEN NULL ELSE ${colExpr('issued_by_rep_id', 'NULL')} END,
          ${colExpr('row_id', "''")},
          ${colExpr('section_id', "''")},
          ${colExpr('seat_size', '32')},
          ${colExpr('rotation', '0')},
          ${colExpr('permanent_lock_reason', "''")}
        FROM hall_seats;
        DROP TABLE hall_seats;
        ALTER TABLE hall_seats_v4 RENAME TO hall_seats;
        CREATE INDEX IF NOT EXISTS idx_hall_seats_session ON hall_seats(session_id, status);
      `);
    });
    migrateNoTempLocks();
    db.pragma('foreign_keys = ON');
  } else {
    ensureColumn('hall_seats', 'pos_x', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'pos_y', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'section_color', "TEXT DEFAULT '#7C3AED'");
    ensureColumn('hall_seats', 'is_guest_zone', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'guest_ticket_id', 'INTEGER');
    ensureColumn('hall_seats', 'issued_by_rep_id', 'INTEGER');
    ensureColumn('hall_seats', 'row_id', "TEXT DEFAULT ''");
    ensureColumn('hall_seats', 'section_id', "TEXT DEFAULT ''");
    ensureColumn('hall_seats', 'seat_size', 'INTEGER DEFAULT 32');
    ensureColumn('hall_seats', 'rotation', 'REAL DEFAULT 0');
    ensureColumn('hall_seats', 'permanent_lock_reason', "TEXT DEFAULT ''");
  }

  // Clean obsolete temporary-hold settings keys if present
  db.prepare(`DELETE FROM system_config WHERE key IN ('seat_hold_minutes', 'max_rep_lock_minutes', 'seat_color_held', 'seat_color_locked')`).run();

  // Strip obsolete 'lock_seats' permission from all permission_groups & custom rep permissions without altering any other permissions
  const pgRows = db.prepare('SELECT id, slug, permissions_json FROM permission_groups').all() as {
    id: number;
    slug: string;
    permissions_json: string;
  }[];
  for (const pg of pgRows) {
    try {
      const parsed: string[] = JSON.parse(pg.permissions_json || '[]');
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((p) => p !== 'lock_seats');
        // Ensure clean Seller Panel 4-section permissions align cleanly with existing groups on first upgrade
        const nextSet = new Set(cleaned);
        if (cleaned.some((p) => ['issue_ticket', 'issue_guest_ticket', 'sell_ticket'].includes(p))) {
          nextSet.add('rep_issue_ticket');
        }
        if (cleaned.includes('view_own_orders')) {
          nextSet.add('rep_view_tickets');
        }
        if (cleaned.some((p) => ['view_sales', 'view_financial_reports'].includes(p))) {
          nextSet.add('rep_view_online_report');
        }
        if (pg.slug === 'executive_partner' || pg.slug === 'vip_rep' || pg.slug === 'sales_manager') {
          nextSet.add('rep_check_in');
        }
        const nextJson = JSON.stringify(Array.from(nextSet));
        if (nextJson !== pg.permissions_json) {
          db.prepare('UPDATE permission_groups SET permissions_json = ? WHERE id = ?').run(nextJson, pg.id);
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }
  const repRows = db.prepare('SELECT id, custom_permissions_json FROM sales_representatives').all() as {
    id: number;
    custom_permissions_json: string;
  }[];
  for (const r of repRows) {
    try {
      const parsed: string[] = JSON.parse(r.custom_permissions_json || '[]');
      if (Array.isArray(parsed) && parsed.includes('lock_seats')) {
        db.prepare('UPDATE sales_representatives SET custom_permissions_json = ? WHERE id = ?').run(
          JSON.stringify(parsed.filter((p) => p !== 'lock_seats')),
          r.id
        );
      }
    } catch {
      // ignore
    }
  }

  // Safely upgrade tickets table if order_id was NOT NULL (guest tickets don't require payment orders)
  const ticketsMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='tickets'`).get() as { sql: string } | undefined;
  if (ticketsMeta && ticketsMeta.sql.includes('order_id INTEGER NOT NULL')) {
    db.pragma('foreign_keys = OFF');
    const migrateTickets = db.transaction(() => {
      db.exec(`
        CREATE TABLE tickets_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ticket_code TEXT UNIQUE NOT NULL,
          qr_token TEXT UNIQUE NOT NULL,
          order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
          event_id INTEGER NOT NULL REFERENCES events(id),
          session_id INTEGER NOT NULL REFERENCES event_sessions(id),
          seat_label TEXT NOT NULL,
          section_name TEXT NOT NULL,
          buyer_name TEXT NOT NULL,
          buyer_mobile TEXT NOT NULL,
          price_toman INTEGER NOT NULL,
          is_guest INTEGER NOT NULL DEFAULT 0,
          issued_by_rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'used', 'cancelled', 'refunded')),
          used_at TEXT,
          scanned_by_user_id INTEGER,
          created_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO tickets_v2 (id, ticket_code, qr_token, order_id, event_id, session_id, seat_label, section_name, buyer_name, buyer_mobile, price_toman, status, used_at, scanned_by_user_id, created_at)
        SELECT id, ticket_code, qr_token, order_id, event_id, session_id, seat_label, section_name, buyer_name, buyer_mobile, price_toman, status, used_at, scanned_by_user_id, created_at FROM tickets;
        DROP TABLE tickets;
        ALTER TABLE tickets_v2 RENAME TO tickets;
        CREATE INDEX IF NOT EXISTS idx_tickets_qr ON tickets(qr_token);
      `);
    });
    migrateTickets();
    db.pragma('foreign_keys = ON');
  }

  // Ensure existing capacity-only events have sale_type='capacity' on their sessions
  db.exec(`
    UPDATE event_sessions
    SET sale_type = 'capacity'
    WHERE event_id IN (SELECT id FROM events WHERE has_seat_map = 0) AND sale_type = 'seated'
  `);

  // =========================================================================
  // PHASE 2 NON-DESTRUCTIVE MIGRATIONS (Preserving 100% of real data)
  // =========================================================================

  // 1. Representatives: Soft-delete + historical username snapshot columns
  ensureColumn('sales_representatives', 'deleted_at', 'TEXT');
  ensureColumn('sales_representatives', 'deleted_by_user_id', 'INTEGER');
  ensureColumn('sales_representatives', 'original_username', "TEXT DEFAULT ''");
  ensureColumn('orders', 'rep_username_snapshot', "TEXT DEFAULT ''");
  ensureColumn('tickets', 'rep_username_snapshot', "TEXT DEFAULT ''");
  ensureColumn('hall_seats', 'rep_username_snapshot', "TEXT DEFAULT ''");
  ensureColumn('ticket_deletion_logs', 'rep_username_snapshot', "TEXT DEFAULT ''");

  // Backfill original_username & rep_username_snapshot for any pre-existing records
  db.exec(`
    UPDATE sales_representatives
    SET original_username = COALESCE(
      (SELECT COALESCE(NULLIF(u.username, ''), u.full_name, sales_representatives.rep_code) FROM users u WHERE u.id = sales_representatives.user_id),
      rep_code
    )
    WHERE COALESCE(original_username, '') = '';

    UPDATE orders
    SET rep_username_snapshot = COALESCE(
      (SELECT COALESCE(NULLIF(u.username, ''), sr.original_username, sr.rep_code)
       FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = orders.rep_id),
      ''
    )
    WHERE rep_id IS NOT NULL AND COALESCE(rep_username_snapshot, '') = '';

    UPDATE tickets
    SET rep_username_snapshot = COALESCE(
      (SELECT COALESCE(NULLIF(u.username, ''), sr.original_username, sr.rep_code)
       FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = tickets.issued_by_rep_id),
      ''
    )
    WHERE issued_by_rep_id IS NOT NULL AND COALESCE(rep_username_snapshot, '') = '';

    UPDATE hall_seats
    SET rep_username_snapshot = COALESCE(
      (SELECT COALESCE(NULLIF(u.username, ''), sr.original_username, sr.rep_code)
       FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = hall_seats.issued_by_rep_id),
      ''
    )
    WHERE issued_by_rep_id IS NOT NULL AND COALESCE(rep_username_snapshot, '') = '';

    UPDATE ticket_deletion_logs
    SET rep_username_snapshot = COALESCE(
      (SELECT COALESCE(NULLIF(u.username, ''), sr.original_username, sr.rep_code)
       FROM sales_representatives sr JOIN users u ON u.id = sr.user_id WHERE sr.id = ticket_deletion_logs.rep_id),
      ''
    )
    WHERE rep_id IS NOT NULL AND COALESCE(rep_username_snapshot, '') = '';
  `);

  // 2. Safely drop obsolete representative commission tables ONLY if empty (preserving any legacy non-empty financial archive)
  for (const legacyTable of ['commissions', 'commission_settlements']) {
    const exists = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name = ?`).get(legacyTable);
    if (exists) {
      const cnt = (db.prepare(`SELECT COUNT(*) as c FROM ${legacyTable}`).get() as { c: number }).c;
      if (cnt === 0) {
        db.exec(`DROP TABLE IF EXISTS ${legacyTable};`);
      }
    }
  }

  // 3. Discounts: Multi-event junction table + applies_to_all_events flag (0 = unlimited max_uses)
  const addedAppliesAll = ensureColumn('discounts', 'applies_to_all_events', 'INTEGER NOT NULL DEFAULT 1');
  db.exec(`
    CREATE TABLE IF NOT EXISTS discount_events (
      discount_id INTEGER NOT NULL REFERENCES discounts(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      PRIMARY KEY (discount_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_discount_events_event ON discount_events(event_id, discount_id);
  `);
  if (addedAppliesAll) {
    const legacyDiscs = db.prepare(`SELECT id, event_id FROM discounts WHERE event_id IS NOT NULL`).all() as {
      id: number;
      event_id: number;
    }[];
    const insDe = db.prepare(`INSERT OR IGNORE INTO discount_events (discount_id, event_id) VALUES (?, ?)`);
    const updDisc = db.prepare(`UPDATE discounts SET applies_to_all_events = 0 WHERE id = ?`);
    for (const d of legacyDiscs) {
      insDe.run(d.id, d.event_id);
      updDisc.run(d.id);
    }
  }

  // 4. Homepage intro adaptive theme support
  ensureColumn('homepage_intro_settings', 'use_adaptive_theme', 'INTEGER NOT NULL DEFAULT 1');

  // 5. Support Tickets full upgrade (preserving any existing rows & migrating to 5-status + threads + private attachments)
  const stMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='support_tickets'`).get() as
    | { sql: string }
    | undefined;
  if (stMeta && (!stMeta.sql.includes("'waiting_user'") || !stMeta.sql.includes('ticket_code'))) {
    const existingRows = db.prepare(`SELECT * FROM support_tickets`).all() as any[];
    db.pragma('foreign_keys = OFF');
    const migrateSupport = db.transaction(() => {
      db.exec(`
        CREATE TABLE support_tickets_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ticket_code TEXT UNIQUE NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          sender_role TEXT NOT NULL DEFAULT 'customer' CHECK (sender_role IN ('customer', 'sales_rep')),
          rep_id INTEGER REFERENCES sales_representatives(id) ON DELETE SET NULL,
          category TEXT NOT NULL DEFAULT 'general',
          topic TEXT DEFAULT '',
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting_user', 'answered', 'closed')),
          assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          admin_reply TEXT DEFAULT '',
          unread_by_admin INTEGER NOT NULL DEFAULT 1,
          unread_by_user INTEGER NOT NULL DEFAULT 0,
          last_message_at TEXT DEFAULT (datetime('now')),
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now')),
          closed_at TEXT
        );
      `);
      const insSt = db.prepare(`
        INSERT INTO support_tickets_v2 (
          id, ticket_code, user_id, sender_role, rep_id, category, topic, subject, message, status,
          admin_reply, unread_by_admin, unread_by_user, last_message_at, created_at, updated_at, closed_at
        ) VALUES (?, ?, ?, ?, ?, 'general', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of existingRows) {
        const mappedStatus = row.status === 'open' ? 'new' : ['answered', 'closed', 'in_progress', 'waiting_user', 'new'].includes(row.status) ? row.status : 'new';
        const userRec = db.prepare(`SELECT role FROM users WHERE id = ?`).get(row.user_id) as { role?: string } | undefined;
        const senderRole = userRec?.role === 'sales_rep' ? 'sales_rep' : 'customer';
        const repRec =
          senderRole === 'sales_rep'
            ? (db.prepare(`SELECT id FROM sales_representatives WHERE user_id = ?`).get(row.user_id) as { id?: number } | undefined)
            : undefined;
        const tCode = `TKT-${String(100000 + Number(row.id))}`;
        insSt.run(
          row.id,
          tCode,
          row.user_id,
          senderRole,
          repRec?.id || null,
          row.subject || 'درخواست پشتیبانی',
          row.message || '',
          mappedStatus,
          row.admin_reply || '',
          mappedStatus === 'new' ? 1 : 0,
          mappedStatus === 'answered' ? 1 : 0,
          row.created_at || new Date().toISOString(),
          row.created_at || new Date().toISOString(),
          row.created_at || new Date().toISOString(),
          mappedStatus === 'closed' ? row.created_at || new Date().toISOString() : null
        );
      }
      db.exec(`
        DROP TABLE support_tickets;
        ALTER TABLE support_tickets_v2 RENAME TO support_tickets;
      `);
    });
    migrateSupport();
    db.pragma('foreign_keys = ON');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS support_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'sales_rep', 'super_admin')),
      sender_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      message_id INTEGER NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE,
      stored_filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      from_status TEXT DEFAULT '',
      to_status TEXT NOT NULL,
      changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_name TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, last_message_at);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_sender_role ON support_tickets(sender_role, status);
    CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_support_attachments_msg ON support_attachments(message_id);
    CREATE INDEX IF NOT EXISTS idx_event_sessions_event_access ON event_sessions(event_id, access_status, session_date);
    CREATE INDEX IF NOT EXISTS idx_orders_bestsellers ON orders(channel, payment_method, status, is_guest, event_id);
  `);

  // Backfill initial support_messages for any legacy ticket lacking message rows
  const legacyNoMsgs = db
    .prepare(
      `SELECT st.*, u.full_name, u.username
       FROM support_tickets st
       LEFT JOIN users u ON u.id = st.user_id
       WHERE NOT EXISTS (SELECT 1 FROM support_messages sm WHERE sm.ticket_id = st.id)`
    )
    .all() as any[];
  if (legacyNoMsgs.length > 0) {
    const insMsg = db.prepare(
      `INSERT INTO support_messages (ticket_id, sender_user_id, sender_role, sender_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const t of legacyNoMsgs) {
      insMsg.run(t.id, t.user_id, t.sender_role || 'customer', t.full_name || t.username || 'کاربر', t.message, t.created_at);
      if (t.admin_reply) {
        insMsg.run(t.id, null, 'super_admin', 'پشتیبانی تیکاما', t.admin_reply, t.updated_at || t.created_at);
      }
    }
  }

  // =========================================================================
  // TIKAMA CONNECT STAGE 2 NON-DESTRUCTIVE MIGRATIONS
  // =========================================================================
  ensureColumn('payment_gateways', 'mode', "TEXT NOT NULL DEFAULT 'live'");
  ensureColumn('payment_gateways', 'currency_mode', "TEXT NOT NULL DEFAULT 'IRT'");
  ensureColumn('payment_gateways', 'config_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('payment_gateways', 'capabilities_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('payment_gateways', 'is_verified_adapter', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('payment_gateways', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('sms_gateways', 'api_variant', "TEXT NOT NULL DEFAULT 'default'");
  ensureColumn('sms_gateways', 'config_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('sms_gateways', 'capabilities_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('sms_gateways', 'last_credit_amount', 'REAL');
  ensureColumn('sms_gateways', 'last_credit_checked_at', 'TEXT');

  ensureColumn('sms_templates', 'provider_pattern_code', "TEXT DEFAULT ''");
  ensureColumn('sms_templates', 'pattern_params_json', "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn('sms_logs', 'sending_type', "TEXT DEFAULT 'webservice'");
  ensureColumn('sms_logs', 'pattern_code', "TEXT DEFAULT ''");
  ensureColumn('sms_logs', 'client_ref', "TEXT DEFAULT ''");
  ensureColumn('sms_logs', 'provider_message_id', "TEXT DEFAULT ''");
  ensureColumn('sms_logs', 'bulk_id', "TEXT DEFAULT ''");
  ensureColumn('sms_logs', 'delivery_status', "TEXT DEFAULT ''");
  ensureColumn('sms_logs', 'retry_after_seconds', 'INTEGER');
  ensureColumn('sms_logs', 'charge_url', "TEXT DEFAULT ''");

  const ptMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='payment_transactions'`).get() as
    | { sql: string }
    | undefined;
  if (ptMeta && (!ptMeta.sql.includes("'verifying'") || !ptMeta.sql.includes("'reversed'") || !ptMeta.sql.includes('raw_verify_json'))) {
    const existingPtCols = (db.prepare('PRAGMA table_info(payment_transactions)').all() as { name: string }[]).map((c) => c.name);
    const ptExpr = (name: string, fallback: string) => (existingPtCols.includes(name) ? name : `${fallback} AS ${name}`);
    db.pragma('foreign_keys = OFF');
    const migratePt = db.transaction(() => {
      db.exec(`
        CREATE TABLE payment_transactions_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          gateway_id INTEGER REFERENCES payment_gateways(id),
          provider_code TEXT DEFAULT '',
          amount_toman INTEGER NOT NULL,
          paid_amount_rial INTEGER,
          fee_toman INTEGER DEFAULT 0,
          authority TEXT NOT NULL,
          res_num TEXT DEFAULT '',
          callback_token TEXT DEFAULT '',
          idempotency_key TEXT DEFAULT '',
          ref_id TEXT DEFAULT '',
          rrn TEXT DEFAULT '',
          trace_no TEXT DEFAULT '',
          masked_pan TEXT DEFAULT '',
          hashed_pan TEXT DEFAULT '',
          status TEXT NOT NULL CHECK (status IN ('initiated', 'verifying', 'verified', 'failed', 'reversed', 'refunded')),
          gateway_state TEXT DEFAULT 'pending',
          gateway_receipt_sig TEXT DEFAULT '',
          error_message TEXT DEFAULT '',
          raw_callback_json TEXT DEFAULT '{}',
          raw_verify_json TEXT DEFAULT '{}',
          verified_at TEXT,
          reversed_at TEXT,
          created_at TEXT DEFAULT (datetime('now'))
        );
        INSERT INTO payment_transactions_v2 (
          id, order_id, gateway_id, provider_code, amount_toman, paid_amount_rial, fee_toman,
          authority, res_num, callback_token, idempotency_key, ref_id, rrn, trace_no,
          masked_pan, hashed_pan, status, gateway_state, gateway_receipt_sig, error_message,
          raw_callback_json, raw_verify_json, verified_at, reversed_at, created_at
        )
        SELECT
          id, order_id, gateway_id, ${ptExpr('provider_code', "''")}, amount_toman,
          ${ptExpr('paid_amount_rial', 'NULL')}, ${ptExpr('fee_toman', '0')},
          authority, ${ptExpr('res_num', "''")}, ${ptExpr('callback_token', "''")}, ${ptExpr('idempotency_key', "''")},
          ref_id, ${ptExpr('rrn', "''")}, ${ptExpr('trace_no', "''")},
          ${ptExpr('masked_pan', "''")}, ${ptExpr('hashed_pan', "''")},
          status, ${ptExpr('gateway_state', "'pending'")}, ${ptExpr('gateway_receipt_sig', "''")},
          error_message, ${ptExpr('raw_callback_json', "'{}'")}, ${ptExpr('raw_verify_json', "'{}'")},
          ${ptExpr('verified_at', 'NULL')}, ${ptExpr('reversed_at', 'NULL')}, created_at
        FROM payment_transactions;
        DROP TABLE payment_transactions;
        ALTER TABLE payment_transactions_v2 RENAME TO payment_transactions;
      `);
    });
    migratePt();
    db.pragma('foreign_keys = ON');
  } else {
    ensureColumn('payment_transactions', 'provider_code', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'res_num', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'callback_token', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'rrn', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'trace_no', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'masked_pan', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'hashed_pan', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'paid_amount_rial', 'INTEGER');
    ensureColumn('payment_transactions', 'fee_toman', 'INTEGER DEFAULT 0');
    ensureColumn('payment_transactions', 'idempotency_key', "TEXT DEFAULT ''");
    ensureColumn('payment_transactions', 'raw_callback_json', "TEXT DEFAULT '{}'");
    ensureColumn('payment_transactions', 'raw_verify_json', "TEXT DEFAULT '{}'");
    ensureColumn('payment_transactions', 'reversed_at', 'TEXT');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_pt_authority ON payment_transactions(authority);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pt_res_num ON payment_transactions(res_num) WHERE COALESCE(res_num, '') != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pt_idempotency ON payment_transactions(idempotency_key) WHERE COALESCE(idempotency_key, '') != '';
    CREATE INDEX IF NOT EXISTS idx_sms_logs_msg_id ON sms_logs(provider_message_id) WHERE COALESCE(provider_message_id, '') != '';
    CREATE INDEX IF NOT EXISTS idx_sms_patterns_lookup ON sms_provider_patterns(provider_code, event_key);

    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL DEFAULT '',
      mobile TEXT UNIQUE NOT NULL,
      email TEXT DEFAULT '',
      sms_consent INTEGER NOT NULL DEFAULT 1,
      consent_source TEXT NOT NULL DEFAULT 'purchase',
      consent_updated_at TEXT DEFAULT (datetime('now')),
      source TEXT NOT NULL DEFAULT 'purchase',
      notes TEXT DEFAULT '',
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_event_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      session_id INTEGER REFERENCES event_sessions(id) ON DELETE SET NULL,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
      relation_type TEXT NOT NULL DEFAULT 'purchase' CHECK (relation_type IN ('purchase', 'guest_ticket', 'rep_sale', 'manual')),
      event_title_snapshot TEXT DEFAULT '',
      session_title_snapshot TEXT DEFAULT '',
      session_jalali_snapshot TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL DEFAULT '',
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      session_ids_json TEXT NOT NULL DEFAULT '[]',
      gateway_id INTEGER REFERENCES sms_gateways(id) ON DELETE SET NULL,
      sending_type TEXT NOT NULL DEFAULT 'webservice' CHECK (sending_type IN ('webservice', 'pattern')),
      pattern_code TEXT DEFAULT '',
      pattern_params_json TEXT NOT NULL DEFAULT '{}',
      message_body TEXT NOT NULL DEFAULT '',
      sender_number TEXT DEFAULT '',
      total_recipients INTEGER NOT NULL DEFAULT 0,
      queued_count INTEGER NOT NULL DEFAULT 0,
      sent_count INTEGER NOT NULL DEFAULT 0,
      delivered_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'queued', 'running', 'paused_rate_limit', 'paused_credit', 'completed', 'failed', 'cancelled')),
      last_error TEXT DEFAULT '',
      charge_url TEXT DEFAULT '',
      next_retry_at TEXT,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      confirmed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      confirmed_at TEXT,
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_campaign_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL REFERENCES sms_campaigns(id) ON DELETE CASCADE,
      contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
      mobile TEXT NOT NULL,
      full_name TEXT DEFAULT '',
      event_id INTEGER,
      session_id INTEGER,
      sms_log_id INTEGER REFERENCES sms_logs(id) ON DELETE SET NULL,
      provider_message_id TEXT DEFAULT '',
      bulk_id TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'failed', 'skipped_no_consent')),
      delivery_status TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT,
      delivered_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(campaign_id, mobile)
    );

    CREATE INDEX IF NOT EXISTS idx_contacts_mobile_active ON contacts(mobile, deleted_at);
    CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts(last_name, first_name);
    CREATE INDEX IF NOT EXISTS idx_cel_contact ON contact_event_links(contact_id);
    CREATE INDEX IF NOT EXISTS idx_cel_event_session ON contact_event_links(event_id, session_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cel_dedup ON contact_event_links(
      contact_id,
      COALESCE(event_id, 0),
      COALESCE(session_id, 0),
      COALESCE(order_id, 0),
      COALESCE(ticket_id, 0),
      relation_type
    );
    CREATE INDEX IF NOT EXISTS idx_sms_campaigns_status ON sms_campaigns(status, next_retry_at);
    CREATE INDEX IF NOT EXISTS idx_sms_camp_rec_status ON sms_campaign_recipients(campaign_id, status);
  `);

  ensureColumn('hero_banners', 'event_id', 'INTEGER');
  ensureColumn('hero_banners', 'focal_x', 'INTEGER NOT NULL DEFAULT 50');
  ensureColumn('hero_banners', 'focal_y', 'INTEGER NOT NULL DEFAULT 50');
  ensureColumn('hero_banners', 'mobile_focal_x', 'INTEGER NOT NULL DEFAULT 50');
  ensureColumn('hero_banners', 'mobile_focal_y', 'INTEGER NOT NULL DEFAULT 50');

  db.exec(`
    CREATE TABLE IF NOT EXISTS event_slug_redirects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      old_slug TEXT UNIQUE NOT NULL,
      new_slug TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_esr_old ON event_slug_redirects(old_slug);
    CREATE INDEX IF NOT EXISTS idx_esr_event ON event_slug_redirects(event_id);
    CREATE INDEX IF NOT EXISTS idx_hero_banners_event ON hero_banners(event_id);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL DEFAULT 'backend',
      level TEXT NOT NULL DEFAULT 'error',
      request_id TEXT DEFAULT '',
      method TEXT DEFAULT '',
      path TEXT DEFAULT '',
      status_code INTEGER DEFAULT 500,
      user_id INTEGER,
      user_role TEXT DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      stack TEXT DEFAULT '',
      context_json TEXT DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_error_logs_created ON error_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_error_logs_source_level ON error_logs(source, level);
  `);

  // Phase 6: Unlimited independent multi-tags per session (non-destructive migration)
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'violet',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_session_tags_sess ON session_tags(session_id, sort_order, id);
  `);
  const migratedFlag = db
    .prepare(`SELECT value FROM system_config WHERE key = 'session_tags_migrated_v1'`)
    .get() as { value: string } | undefined;
  if (!migratedFlag || migratedFlag.value !== '1') {
    const legacySessions = db
      .prepare(
        `SELECT s.id, s.badge_text, s.badge_color
         FROM event_sessions s
         WHERE s.badge_active = 1
           AND TRIM(COALESCE(s.badge_text, '')) != ''
           AND NOT EXISTS (SELECT 1 FROM session_tags st WHERE st.session_id = s.id)`
      )
      .all() as { id: number; badge_text: string; badge_color: string }[];
    const insTag = db.prepare(`INSERT INTO session_tags (session_id, label, color, sort_order) VALUES (?, ?, ?, 0)`);
    for (const ls of legacySessions) {
      const cleanLabel = String(ls.badge_text || '').trim().slice(0, 64);
      if (cleanLabel) {
        insTag.run(ls.id, cleanLabel, normalizeTagColor(ls.badge_color));
      }
    }
    db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('session_tags_migrated_v1', '1', datetime('now'))`).run();
  }

  // Phase 7 (v44): Permanent per-session discounts, strict exclusive order discount breakdown,
  // customizable hall map stage geometry, and server-revocable persistent sessions.
  ensureColumn('event_sessions', 'discount_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_sessions', 'discount_percent', 'REAL NOT NULL DEFAULT 0');

  ensureColumn('orders', 'discount_type', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('orders', 'session_discount_percent', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('orders', 'session_discount_toman', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'promo_discount_toman', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('hall_maps', 'stage_shape', "TEXT NOT NULL DEFAULT 'rectangle'");
  ensureColumn('hall_maps', 'stage_x', 'REAL');
  ensureColumn('hall_maps', 'stage_y', 'REAL');
  ensureColumn('hall_maps', 'stage_width', 'REAL');
  ensureColumn('hall_maps', 'stage_height', 'REAL');

  ensureColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 1');

  // Phase 8 (v4.5.0): Loyalty Club, Smart Recommendations, Upgraded Reviews/Replies/Reports,
  // Dedicated Per-Event Gallery, and PWA Push Notifications (strictly additive & idempotent)
  db.exec(`
    CREATE TABLE IF NOT EXISTS loyalty_tiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name_fa TEXT NOT NULL,
      min_points INTEGER NOT NULL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      badge_color TEXT NOT NULL DEFAULT '#94A3B8',
      perks_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      points_balance INTEGER NOT NULL DEFAULT 0,
      lifetime_points_earned INTEGER NOT NULL DEFAULT 0,
      lifetime_points_spent INTEGER NOT NULL DEFAULT 0,
      current_tier_id INTEGER REFERENCES loyalty_tiers(id) ON DELETE SET NULL,
      tier_updated_at TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('earn', 'refund_reversal', 'redeem', 'admin_adjust')),
      points_delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL DEFAULT 0,
      amount_toman_basis INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE NOT NULL,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_tier_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_tier_id INTEGER REFERENCES loyalty_tiers(id) ON DELETE SET NULL,
      to_tier_id INTEGER REFERENCES loyalty_tiers(id) ON DELETE SET NULL,
      points_at_change INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      visitor_key TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'direct',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recommendation_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      visitor_key TEXT NOT NULL DEFAULT '',
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      context TEXT NOT NULL DEFAULT 'home' CHECK (context IN ('home', 'similar')),
      action TEXT NOT NULL CHECK (action IN ('impression', 'click')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS review_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL REFERENCES event_reviews(id) ON DELETE CASCADE,
      parent_reply_id INTEGER REFERENCES review_replies(id) ON DELETE CASCADE,
      depth INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      is_admin_reply INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'deleted')),
      rejection_reason TEXT DEFAULT '',
      moderated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      moderated_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS review_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_type TEXT NOT NULL CHECK (target_type IN ('review', 'reply')),
      target_id INTEGER NOT NULL,
      reporter_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL DEFAULT 'inappropriate',
      details TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
      resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(target_type, target_id, reporter_user_id)
    );

    CREATE TABLE IF NOT EXISTS event_gallery_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      alt_text TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT DEFAULT '',
      platform TEXT DEFAULT 'web',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_notification_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      notify_new_events INTEGER NOT NULL DEFAULT 1,
      notify_session_changes INTEGER NOT NULL DEFAULT 1,
      notify_show_reminders INTEGER NOT NULL DEFAULT 1,
      notify_discounts INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      target_url TEXT NOT NULL DEFAULT '/',
      category TEXT NOT NULL DEFAULT 'new_events' CHECK (category IN ('new_events', 'session_changes', 'show_reminders', 'discounts', 'loyalty', 'system')),
      audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'event_buyers', 'tier', 'single_user')),
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      target_tier_slug TEXT DEFAULT '',
      target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      delivery_mode TEXT NOT NULL DEFAULT 'in_app' CHECK (delivery_mode IN ('in_app', 'web_push', 'queued')),
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notification_id INTEGER REFERENCES push_notifications(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      target_url TEXT NOT NULL DEFAULT '/',
      category TEXT NOT NULL DEFAULT 'system',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_loyalty_tx_user ON loyalty_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_loyalty_tx_order ON loyalty_transactions(order_id);
    CREATE INDEX IF NOT EXISTS idx_loyalty_hist_user ON loyalty_tier_history(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_event_views_event ON event_views(event_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_event_views_user ON event_views(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_rec_events_ctx ON recommendation_events(context, action, created_at);
    CREATE INDEX IF NOT EXISTS idx_rec_events_event ON recommendation_events(event_id, action);
    CREATE INDEX IF NOT EXISTS idx_review_replies_review ON review_replies(review_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_review_replies_parent ON review_replies(parent_reply_id);
    CREATE INDEX IF NOT EXISTS idx_review_reports_status ON review_reports(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_event_gallery_event ON event_gallery_images(event_id, sort_order, id);
    CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_user_notif_user ON user_notifications(user_id, is_read, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_notif_dedup ON user_notifications(user_id, notification_id) WHERE notification_id IS NOT NULL;
  `);

  // Idempotently backfill existing events.gallery_json URLs into event_gallery_images
  const eventsWithGallery = db
    .prepare(`SELECT id, title, gallery_json FROM events WHERE COALESCE(gallery_json, '') NOT IN ('', '[]')`)
    .all() as { id: number; title: string; gallery_json: string }[];
  const hasGalleryStmt = db.prepare(`SELECT COUNT(*) as c FROM event_gallery_images WHERE event_id = ?`);
  const insGalleryStmt = db.prepare(
    `INSERT INTO event_gallery_images (event_id, image_url, caption, alt_text, sort_order) VALUES (?, ?, '', ?, ?)`
  );
  for (const ev of eventsWithGallery) {
    const existingCount = Number((hasGalleryStmt.get(ev.id) as { c: number } | undefined)?.c || 0);
    if (existingCount > 0) continue;
    try {
      const parsed = JSON.parse(ev.gallery_json);
      if (Array.isArray(parsed)) {
        parsed.forEach((rawUrl, idx) => {
          const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
          if (url) {
            insGalleryStmt.run(ev.id, url, `${ev.title} — تصویر ${idx + 1}`, idx);
          }
        });
      }
    } catch {
      // ignore invalid legacy JSON
    }
  }
}

export type StageShapeType = 'ellipse' | 'rectangle' | 'square' | 'circle';

export interface StageGeometrySpec {
  stage_shape: StageShapeType;
  stage_x: number | null;
  stage_y: number | null;
  stage_width: number | null;
  stage_height: number | null;
}

export function normalizeStageGeometry(raw: Record<string, unknown> | null | undefined, canvasWidth = 960): StageGeometrySpec {
  const validShapes = new Set<StageShapeType>(['ellipse', 'rectangle', 'square', 'circle']);
  const rawShape = String(raw?.stage_shape ?? 'rectangle').trim().toLowerCase();
  const stage_shape: StageShapeType = validShapes.has(rawShape as StageShapeType) ? (rawShape as StageShapeType) : 'rectangle';

  const toFiniteOrNull = (val: unknown, min: number, max: number): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10;
  };

  let stage_width = toFiniteOrNull(raw?.stage_width, 40, 2400);
  let stage_height = toFiniteOrNull(raw?.stage_height, 28, 1200);
  if (stage_shape === 'square' || stage_shape === 'circle') {
    if (stage_width !== null && stage_height === null) stage_height = stage_width;
    else if (stage_height !== null && stage_width === null) stage_width = stage_height;
    else if (stage_width !== null && stage_height !== null) {
      const side = Math.round(Math.max(stage_width, stage_height));
      stage_width = side;
      stage_height = side;
    }
  }
  const stage_x = toFiniteOrNull(raw?.stage_x, 0, Math.max(2400, canvasWidth * 2));
  const stage_y = toFiniteOrNull(raw?.stage_y, 0, 2400);

  return {
    stage_shape,
    stage_x,
    stage_y,
    stage_width,
    stage_height,
  };
}

export function computeSessionDiscountBreakdown(
  originalSubtotalToman: number,
  session: { discount_enabled?: number | boolean | null; discount_percent?: number | null } | null | undefined,
  promoDiscountToman = 0,
  hasValidPromo = false
): {
  originalSubtotalToman: number;
  discountType: 'none' | 'session' | 'promo_code';
  sessionDiscountPercent: number;
  sessionDiscountToman: number;
  promoDiscountToman: number;
  discountToman: number;
  totalToman: number;
} {
  const subtotal = Math.max(0, Math.round(Number(originalSubtotalToman || 0)));
  const sessEnabled = Boolean(Number(session?.discount_enabled || 0));
  const sessPctRaw = Number(session?.discount_percent || 0);
  const sessPct = sessEnabled && Number.isFinite(sessPctRaw) ? Math.max(0, Math.min(100, Math.round(sessPctRaw * 100) / 100)) : 0;

  // STRICT EXCLUSIVITY RULE:
  // - If a valid promo code is applied -> session discount becomes 0, promo applies strictly to ORIGINAL subtotal.
  // - Otherwise, if session has active permanent discount -> apply session discount automatically.
  if (hasValidPromo) {
    const cleanPromo = Math.max(0, Math.min(subtotal, Math.round(Number(promoDiscountToman || 0))));
    return {
      originalSubtotalToman: subtotal,
      discountType: cleanPromo > 0 ? 'promo_code' : 'none',
      sessionDiscountPercent: 0,
      sessionDiscountToman: 0,
      promoDiscountToman: cleanPromo,
      discountToman: cleanPromo,
      totalToman: Math.max(0, subtotal - cleanPromo),
    };
  }

  if (sessEnabled && sessPct > 0) {
    const sessDiscAmt = Math.max(0, Math.min(subtotal, Math.round((subtotal * sessPct) / 100)));
    return {
      originalSubtotalToman: subtotal,
      discountType: sessDiscAmt > 0 ? 'session' : 'none',
      sessionDiscountPercent: sessPct,
      sessionDiscountToman: sessDiscAmt,
      promoDiscountToman: 0,
      discountToman: sessDiscAmt,
      totalToman: Math.max(0, subtotal - sessDiscAmt),
    };
  }

  return {
    originalSubtotalToman: subtotal,
    discountType: 'none',
    sessionDiscountPercent: 0,
    sessionDiscountToman: 0,
    promoDiscountToman: 0,
    discountToman: 0,
    totalToman: subtotal,
  };
}

function seedInitialDefaults() {
  const setCfg = db.prepare('INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)');
  setCfg.run('app_version', '3.0.0');
  db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('schema_version', '2026.12.19-v4', datetime('now'))`).run();
  setCfg.run('installation_locked', '0');
  setCfg.run('seat_color_available', '#10B981');
  setCfg.run('seat_color_sold', '#EF4444');
  setCfg.run('seat_color_guest', '#8B5CF6');
  setCfg.run('cutoff_minutes', '20');
  setCfg.run('pre_payment_warning_text', 'بعد از پرداخت امکان کنسلی و جابجایی نیست.\n\n● قبل از پرداخت VPN را خاموش کنید.');
  setCfg.run('default_site_fee_percent', '5');
  setCfg.run('timezone', 'Asia/Tehran');
  setCfg.run('bestsellers_enabled', '1');
  setCfg.run('bestsellers_title', 'بیشترین استقبال (پرفروش‌ترین‌های اینترنتی)');
  setCfg.run('bestsellers_limit', '10');
  setCfg.run('bestsellers_mode', 'events');
  setCfg.run('bestsellers_show_image', '1');
  setCfg.run('bestsellers_show_count', '1');
  setCfg.run('showcase_tab_all', '1');
  setCfg.run('showcase_tab_featured', '1');
  setCfg.run('showcase_tab_popular', '1');
  setCfg.run('showcase_tab_special', '1');
  setCfg.run('enamad_enabled', '0');
  setCfg.run('enamad_code', '');
  setCfg.run('loyalty_enabled', '1');
  setCfg.run('loyalty_toman_per_point', '10000');
  setCfg.run('loyalty_points_per_unit', '1');
  setCfg.run('loyalty_min_order_toman', '0');
  setCfg.run('loyalty_allow_tier_discount', '1');
  setCfg.run('recs_enabled', '1');
  setCfg.run('reviews_auto_approve_replies', '0');

  // Seed default Loyalty Club tiers (additive, never overwrites customized tiers)
  const tierCount = (db.prepare('SELECT COUNT(*) as c FROM loyalty_tiers').get() as { c: number }).c;
  if (tierCount === 0) {
    const insTier = db.prepare(`
      INSERT OR IGNORE INTO loyalty_tiers (slug, name_fa, min_points, discount_percent, badge_color, perks_json, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insTier.run('bronze', 'برنزی', 0, 0, '#B87333', JSON.stringify(['کسب امتیاز با هر خرید موفق', 'نمایش نشان سطح کاربری در دیدگاه‌ها']), 1);
    insTier.run('silver', 'نقره‌ای', 500, 3, '#94A3B8', JSON.stringify(['۳٪ تخفیف ویژه اعضای نقره‌ای', 'اطلاع‌رسانی زودهنگام رویدادهای جدید', 'اولویت در پشتیبانی آنلاین']), 2);
    insTier.run('gold', 'طلایی', 1500, 6, '#EAB308', JSON.stringify(['۶٪ تخفیف ویژه اعضای طلایی', 'دسترسی اولویت‌دار به سانس‌های ویژه', 'پیشنهادهای اختصاصی رویدادها']), 3);
    insTier.run('vip', 'VIP', 4000, 10, '#3B6BFF', JSON.stringify(['۱۰٪ تخفیف دائمی VIP', 'پشتیبانی اختصاصی و سریع', 'اطلاع‌رسانی اختصاصی رویدادهای ویژه و جشنواره‌ها']), 4);
  }

  // Update rep notification SMS template if still mentioning commission
  db.prepare(
    `UPDATE sms_templates
     SET body = 'فروش جدید از حساب نمایندگی شما ثبت شد. سفارش: {{order_number}}'
     WHERE event_key = 'rep_notification' AND body LIKE '%پورسانت%'`
  ).run();

  // Bump stored app_version & schema_version on upgrade
  db.prepare(`UPDATE system_config SET value = '4.5.2', updated_at = datetime('now') WHERE key = 'app_version'`).run();
  db.prepare(`INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('schema_version', '2026.12.25-v45-2', datetime('now'))`).run();

  db.prepare(`INSERT OR IGNORE INTO brand_settings (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO wp_bridge_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO homepage_intro_settings (id) VALUES (1)`).run();

  // Phase 5 Palette Upgrade: transition untouched legacy default purple palette to approved Midnight Slate & Royal Cobalt
  db.prepare(`
    UPDATE brand_settings
    SET primary_color = '#3B6BFF',
        secondary_color = '#2754E6',
        accent_color = '#E6A23C',
        bg_dark = '#090B10',
        surface_dark = '#121620',
        text_dark = '#F4F6FA',
        button_color = '#3B6BFF',
        default_theme = 'dark',
        updated_at = datetime('now')
    WHERE id = 1 AND UPPER(primary_color) = '#7C3AED'
  `).run();
  db.prepare(`
    UPDATE homepage_intro_settings
    SET search_button_bg = '#3B6BFF',
        bg_color = CASE WHEN UPPER(COALESCE(bg_color, '')) IN ('#090B14', '#0F172A', '#121524') THEN '#090B10' ELSE bg_color END
    WHERE id = 1 AND UPPER(COALESCE(search_button_bg, '')) = '#7C3AED'
  `).run();

  // Ensure default TIKAMA Ticket Template exists (structural system template, NOT demo data)
  const defTpl = db.prepare(`SELECT id FROM ticket_templates WHERE event_id IS NULL`).get();
  if (!defTpl) {
    db.prepare(`
      INSERT INTO ticket_templates (event_id, name, bg_color, card_color, primary_color, accent_color, text_color, font_family, show_poster, show_logo, layout_style, version)
      VALUES (NULL, 'قالب استاندارد تیکاما', '#0F172A', '#1E293B', '#7C3AED', '#38BDF8', '#F8FAFC', 'Vazirmatn', 1, 1, 'poster_hero', 1)
    `).run();
  }

  // NOTE: Production mode NEVER seeds demo events, demo sessions, demo users, demo banners, demo hall maps, or demo discounts.

  // Categories
  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const categories = [
      ['تئاتر', 'theater', 'Drama', 1],
      ['کنسرت', 'concert', 'Music', 2],
      ['موسیقی زنده', 'live-music', 'Radio', 3],
      ['سینما', 'cinema', 'Film', 4],
      ['نمایشگاه', 'exhibition', 'Palette', 5],
      ['جشنواره', 'festival', 'Sparkles', 6],
      ['همایش', 'conference', 'Mic', 7],
      ['کارگاه آموزشی', 'workshop', 'BookOpen', 8],
      ['فرهنگی و هنری', 'cultural', 'Compass', 9],
      ['تفریحی', 'entertainment', 'Ticket', 10],
      ['سایر رویدادها', 'other', 'Layers', 11],
    ];
    const stmt = db.prepare('INSERT INTO categories (name, slug, icon, sort_order) VALUES (?, ?, ?, ?)');
    for (const row of categories) stmt.run(...row);
  }

  // Permission Groups (RBAC)
  const pgCount = (db.prepare('SELECT COUNT(*) as c FROM permission_groups').get() as { c: number }).c;
  if (pgCount === 0) {
    const groups = [
      [
        'نماینده عادی',
        'standard_rep',
        'صدور بلیت، مشاهده و مدیریت بلیت‌های صادرشده و بررسی فروش اینترنتی رویدادهای منتخب',
        JSON.stringify(['view_selected_events', 'rep_issue_ticket', 'rep_view_tickets', 'rep_view_online_report', 'rep_check_in', 'issue_ticket', 'sell_ticket', 'view_own_orders', 'view_sales']),
      ],
      [
        'نماینده ویژه',
        'vip_rep',
        'دسترسی کامل به تمام رویدادها، صدور و مدیریت بلیت، گزارش فروش اینترنتی و چک بلیت',
        JSON.stringify(['view_all_events', 'rep_issue_ticket', 'rep_view_tickets', 'rep_view_online_report', 'rep_check_in', 'issue_ticket', 'sell_ticket', 'view_own_orders', 'view_sales', 'view_financial_reports']),
      ],
      [
        'مدیر فروش',
        'sales_manager',
        'دسترسی کامل به همه بخش‌های پنل نماینده فروش و گزارش‌های فروش اینترنتی',
        JSON.stringify(['view_all_events', 'rep_issue_ticket', 'rep_view_tickets', 'rep_view_online_report', 'rep_check_in', 'issue_ticket', 'sell_ticket', 'view_own_orders', 'view_sales', 'view_financial_reports']),
      ],
      [
        'اپراتور فروش',
        'sales_operator',
        'صدور مستقیم بلیت و مدیریت بلیت‌های صادرشده خود',
        JSON.stringify(['view_all_events', 'rep_issue_ticket', 'rep_view_tickets', 'issue_ticket', 'sell_ticket', 'view_own_orders']),
      ],
      [
        'همکار اجرایی',
        'executive_partner',
        'چک بلیت در گیت ورودی و مشاهده بلیت‌های صادرشده رویدادهای منتخب',
        JSON.stringify(['view_selected_events', 'rep_view_tickets', 'rep_check_in', 'view_own_orders']),
      ],
    ];
    const stmt = db.prepare('INSERT INTO permission_groups (name, slug, description, permissions_json) VALUES (?, ?, ?, ?)');
    for (const g of groups) stmt.run(...g);
  }

  // Header Menus
  const menuCount = (db.prepare('SELECT COUNT(*) as c FROM header_menus').get() as { c: number }).c;
  if (menuCount === 0) {
    const menus = [
      ['رویدادها', 'view', 'events', 1],
      ['تئاتر', 'category', 'theater', 2],
      ['کنسرت', 'category', 'concert', 3],
      ['نمایشگاه', 'category', 'exhibition', 4],
      ['جشنواره', 'category', 'festival', 5],
    ];
    const stmt = db.prepare('INSERT INTO header_menus (label, target_type, target_value, sort_order) VALUES (?, ?, ?, ?)');
    for (const m of menus) stmt.run(...m);
  }

  // Homepage Sections
  const hsCount = (db.prepare('SELECT COUNT(*) as c FROM homepage_sections').get() as { c: number }).c;
  if (hsCount === 0) {
    const sections = [
      ['hero', 'ویترین ویژه تیکاما', 'تجربه‌های برگزیده فرهنگی و هنری', 1],
      ['bestsellers', 'رویدادهای پرفروش', 'محبوب‌ترین اجراهای این هفته در سراسر ایران', 2],
      ['categories', 'کاوش بر اساس دسته‌بندی', 'از صحنه تئاتر تا سالن‌های کنسرت و گالری‌های معاصر', 3],
      ['featured_cities', 'رویدادهای شهرها و جدیدترین‌ها', 'تازه‌ترین برنامه‌های تهران، اصفهان، شیراز و مشهد', 4],
      ['organizers_newsletter', 'برگزارکنندگان منتخب و خبرنامه', 'همراه با معتبرترین مؤسسات فرهنگی و هنری', 5],
    ];
    const stmt = db.prepare('INSERT INTO homepage_sections (section_key, title, subtitle, sort_order) VALUES (?, ?, ?, ?)');
    for (const s of sections) stmt.run(...s);
  }

  // Payment & SMS Gateways (Non-destructive additive seeding of verified Connect adapters)
  const ensurePaymentGw = (
    name: string,
    provider_code: string,
    adapter_type: string,
    callback_url: string,
    endpoint_url: string,
    is_default: number,
    is_active: number,
    last_status: string,
    currency_mode: string,
    is_verified_adapter: number,
    sort_order: number
  ) => {
    const exists = db.prepare(`SELECT id FROM payment_gateways WHERE provider_code = ?`).get(provider_code) as { id: number } | undefined;
    if (!exists) {
      db.prepare(
        `INSERT INTO payment_gateways (
          name, provider_code, adapter_type, callback_url, endpoint_url, is_default, is_active,
          last_status, mode, currency_mode, is_verified_adapter, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?)`
      ).run(name, provider_code, adapter_type, callback_url, endpoint_url, is_default, is_active, last_status, currency_mode, is_verified_adapter, sort_order);
    }
  };

  const hasAnyPgDefault = Boolean(db.prepare(`SELECT 1 FROM payment_gateways WHERE is_default = 1`).get());
  ensurePaymentGw('زرین‌پال (ZarinPal)', 'zarinpal', 'direct_api', '/api/payments/callback/zarinpal', 'https://payment.zarinpal.com/pg/v4/payment', hasAnyPgDefault ? 0 : 1, 1, 'ready_for_credentials', 'IRT', 1, 1);
  ensurePaymentGw('پی‌پینگ (PayPing)', 'payping', 'direct_api', '/api/payments/callback/payping', 'https://api.payping.ir/v3/pay', 0, 0, 'ready_for_credentials', 'IRT', 1, 2);
  ensurePaymentGw('سامان / سپ (SEP)', 'sep', 'direct_api', '/api/payments/callback/sep', 'https://sep.shaparak.ir/onlinepg/onlinepg', 0, 0, 'ready_for_credentials', 'IRR', 1, 3);
  ensurePaymentGw('پی‌استار (PayStar)', 'paystar', 'direct_api', '/api/payments/callback/paystar', 'https://core.paystar.ir/api/pardakht', 0, 0, 'ready_for_credentials', 'IRR', 1, 4);
  ensurePaymentGw('استارپی (StarPay)', 'starpay', 'direct_api', '/api/payments/callback/starpay', '', 0, 0, 'awaiting_docs', 'IRR', 0, 5);
  ensurePaymentGw('پل پرداخت وردپرس (WP Bridge)', 'wp_payment_bridge', 'wp_bridge', '/api/payments/callback/wp-bridge', '', 0, 0, 'bridge_disabled', 'IRT', 1, 9);

  // Mark unverified legacy placeholders explicitly unless credentials/docs provided
  db.prepare(`UPDATE payment_gateways SET is_verified_adapter = 0, last_status = CASE WHEN last_status = 'ready_for_credentials' THEN 'awaiting_docs' ELSE last_status END WHERE provider_code IN ('behpardakht', 'idpay', 'starpay')`).run();
  db.prepare(`UPDATE payment_gateways SET currency_mode = 'IRR', endpoint_url = CASE WHEN endpoint_url = '' THEN 'https://sep.shaparak.ir/onlinepg/onlinepg' ELSE endpoint_url END WHERE provider_code IN ('sep', 'saman')`).run();
  db.prepare(`UPDATE payment_gateways SET name = 'پی‌استار (PayStar)', currency_mode = 'IRR' WHERE provider_code = 'paystar'`).run();

  const ensureSmsGw = (
    name: string,
    provider_code: string,
    adapter_type: string,
    sender_number: string,
    endpoint_url: string,
    is_default: number,
    is_active: number,
    last_status: string,
    api_variant: string
  ) => {
    const exists = db.prepare(`SELECT id FROM sms_gateways WHERE provider_code = ?`).get(provider_code) as { id: number } | undefined;
    if (!exists) {
      db.prepare(
        `INSERT INTO sms_gateways (
          name, provider_code, adapter_type, sender_number, endpoint_url, is_default, is_active, last_status, api_variant
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(name, provider_code, adapter_type, sender_number, endpoint_url, is_default, is_active, last_status, api_variant);
    }
  };

  const hasAnySmsDefault = Boolean(db.prepare(`SELECT 1 FROM sms_gateways WHERE is_default = 1`).get());
  ensureSmsGw('کاوه‌نگار (Kavenegar)', 'kavenegar', 'direct_api', '10008663', 'https://api.kavenegar.com/v1', hasAnySmsDefault ? 0 : 1, 1, 'ready_for_credentials', 'default');
  ensureSmsGw('پینو اس‌ام‌اس (Pino SMS)', 'pino', 'direct_api', '', 'https://sms.pinosite.com/v1/api', 0, 0, 'ready_for_credentials', 'edge');
  ensureSmsGw('فراز اس‌ام‌اس / IPPanel', 'ippanel', 'direct_api', '3000505', 'https://edge.ippanel.com/v1/api', 0, 0, 'ready_for_credentials', 'edge');
  ensureSmsGw('SMS.ir (اس‌ام‌اس.آی‌آر)', 'smsir', 'direct_api', '', 'https://api.sms.ir/v1', 0, 0, 'ready_for_credentials', 'v1');
  ensureSmsGw('ملی‌پیامک (MeliPayamak)', 'melipayamak', 'direct_api', '50004001', 'https://rest.payamak-panel.com/api/SendSMS', 0, 0, 'ready_for_credentials', 'rest');
  ensureSmsGw('فراپیامک (FaraPayamak)', 'farapayamak', 'direct_api', '', 'https://rest.payamak-panel.com/api/SendSMS', 0, 0, 'ready_for_credentials', 'rest');
  ensureSmsGw('افزونه پیامکی وردپرس (WP Bridge)', 'wp_sms_bridge', 'wp_bridge', '', '', 0, 0, 'bridge_disabled', 'default');

  const tpls = [
    ['otp_login', 'کد ورود یک‌بارمصرف', 'تیکاما: کد ورود شما {{otp_code}} است. این کد تا ۵ دقیقه معتبر می‌باشد.'],
    ['register_welcome', 'خوش‌آمدگویی ثبت‌نام', '{{customer_name}} عزیز، عضویت شما در پلتفرم تیکاما با موفقیت انجام شد.'],
    ['order_created', 'ثبت سفارش جدید', '{{customer_name}} عزیز، سفارش شماره {{order_number}} برای «{{event_title}}» ثبت شد.'],
    ['payment_success', 'پرداخت موفق و صدور بلیت', 'پرداخت سفارش {{order_number}} تأیید شد. کد بلیت: {{ticket_code}} | رویداد: {{event_title}} ({{event_date}} ساعت {{event_time}})'],
    ['payment_failed', 'پرداخت ناموفق', 'پرداخت سفارش {{order_number}} ناموفق بود. صندلی‌های انتخابی شما آزاد شدند.'],
    ['event_reminder', 'یادآوری رویداد', 'یادآوری تیکاما: اجرای «{{event_title}}» فردا ساعت {{event_time}} برگزار می‌شود.'],
    ['order_refunded', 'استرداد وجه', 'سفارش {{order_number}} مسترد شد و مبلغ به حساب شما بازگشت داده می‌شود.'],
    ['rep_notification', 'اطلاع‌رسانی نماینده فروش', 'فروش جدید از کد نمایندگی شما ثبت شد. سفارش: {{order_number}}'],
    ['admin_alert', 'اطلاع‌رسانی مدیر اصلی', 'گزارش سیستم تیکاما: سفارش {{order_number}} به مبلغ {{amount}} تومان تکمیل شد.'],
    ['ticket_pdf_dispatch', 'ارسال لینک دانلود بلیت PDF', 'بلیت PDF سفارش {{order_number}} برای «{{event_title}}» آماده است: {{pdf_url}}'],
    ['support_ticket_reply', 'پاسخ پشتیبانی به تیکت', 'تیکاما: پاسخ جدیدی برای تیکت پشتیبانی {{ticket_code}} ({{subject}}) ثبت شد.'],
    ['session_schedule_changed', 'تغییر زمان/تاریخ سانس', 'اطلاع‌رسانی مهم تیکاما: زمان اجرای «{{event_title}}» به {{new_date}} ساعت {{new_time}} تغییر یافت.'],
  ];
  const tplStmt = db.prepare('INSERT OR IGNORE INTO sms_templates (event_key, title, body) VALUES (?, ?, ?)');
  for (const t of tpls) tplStmt.run(...t);
  db.prepare(`UPDATE system_config SET value = '2026.12.11', updated_at = datetime('now') WHERE key = 'schema_version'`).run();

  // Ensure core CMS static pages exist (non-destructive)
  const corePages: [string, string, string, string, string, string][] = [
    [
      'about',
      'درباره تیکاما',
      'page',
      '<p>تیکاما پلتفرم مستقل و نسل جدید فروش بلیت و مدیریت رویدادهای فرهنگی، هنری و سرگرمی است که با هدف ارتقای تجربه مخاطبان و برگزارکنندگان طراحی شده است.</p>',
      'درباره تیکاما | پلتفرم فروش بلیت',
      'آشنایی با ماموریت و معماری مستقل تیکاما',
    ],
    [
      'terms',
      'قوانین و مقررات خرید بلیت',
      'page',
      '<p>تمامی بلیت‌های صادرشده در تیکاما دارای شناسه یکتا و QR Code اختصاصی هستند. پس از اسکن در گیت ورودی، بلیت مصرف‌شده تلقی می‌شود.</p><p>استرداد بلیت مطابق با قوانین هر رویداد از طریق پنل کاربری قابل پیگیری است.</p>',
      'قوانین و مقررات | تیکاما',
      'شرایط خرید، استرداد و حضور در رویدادهای تیکاما',
    ],
    [
      'contact',
      'تماس با ما',
      'page',
      '<p>تیم پشتیبانی تیکاما همه‌روزه پاسخگوی مخاطبان و برگزارکنندگان رویداد است. از طریق راه‌های ارتباطی زیر می‌توانید با ما در تماس باشید.</p>',
      'تماس با پشتیبانی تیکاما',
      'راه‌های ارتباطی و پشتیبانی تیکاما',
    ],
    [
      'faq',
      'سوالات متداول',
      'faq',
      '<p>در این بخش پاسخ پرسش‌های پرتکرار درباره خرید بلیت، دریافت فایل PDF و ورود به سالن را مطالعه کنید.</p>',
      'سوالات متداول | تیکاما',
      'پاسخ به پرسش‌های پرتکرار خرید بلیت',
    ],
  ];
  const insCms = db.prepare(
    `INSERT OR IGNORE INTO cms_pages (slug, title, page_type, content, draft_title, draft_content, seo_title, seo_description, is_published, current_version, published_at, published_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, datetime('now'), 'سیستم')`
  );
  for (const p of corePages) {
    insCms.run(p[0], p[1], p[2], p[3], p[1], p[3], p[4], p[5]);
  }

  // Ensure initial default contact info JSON on 'contact' page if empty
  const contactPage = db.prepare(`SELECT id, contact_info_json FROM cms_pages WHERE slug = 'contact'`).get() as { id: number; contact_info_json?: string } | undefined;
  if (contactPage && (!contactPage.contact_info_json || contactPage.contact_info_json === '{}')) {
    const defaultContact = {
      phone: '۰۲۱-۸۸۹۰۱۲۳۴',
      email: 'support@tikama.ir',
      address: 'تهران، خیابان ولیعصر، مرکز مدیریت رویدادهای تیکاما',
      working_hours: 'همه‌روزه از ساعت ۹:۰۰ تا ۲۳:۰۰',
      support_info: 'پاسخگویی سریع برای خریداران بلیت و پشتیبانی اختصاصی برگزارکنندگان در روزهای اجرا.',
      intro_text: 'برای هرگونه پرسش درباره سفارش‌ها، استرداد یا همکاری برگزاری رویداد با ما در ارتباط باشید.',
      socials: [
        { label: 'اینستاگرام', url: '' },
        { label: 'تلگرام', url: '' },
      ],
    };
    db.prepare(`UPDATE cms_pages SET contact_info_json = ? WHERE id = ?`).run(JSON.stringify(defaultContact), contactPage.id);
  }

  // Ensure initial version #1 exists in cms_page_versions for every core page
  const allCmsPages = db.prepare(`SELECT * FROM cms_pages`).all() as any[];
  const checkVer = db.prepare(`SELECT COUNT(*) as c FROM cms_page_versions WHERE page_id = ?`);
  const insVer = db.prepare(`
    INSERT INTO cms_page_versions (page_id, page_slug, version_number, title, content, meta_json, status, change_note, created_by_name, published_at)
    VALUES (?, ?, ?, ?, ?, ?, 'published', 'نسخه اولیه سیستم', 'سیستم', COALESCE(?, datetime('now')))
  `);
  for (const cp of allCmsPages) {
    const vc = (checkVer.get(cp.id) as { c: number }).c;
    if (vc === 0) {
      insVer.run(
        cp.id,
        cp.slug,
        cp.current_version || 1,
        cp.title,
        cp.content,
        JSON.stringify({
          content_style_json: cp.content_style_json || '{}',
          contact_info_json: cp.contact_info_json || '{}',
          about_sections_json: cp.about_sections_json || '{}',
        }),
        cp.published_at || cp.updated_at || null
      );
    }
  }

  // No demo events or sample discounts seeded in production!
}

/**
 * Safely removes ONLY confirmed legacy seeded demo records while preserving all real user/order/event data.
 * Any event that has real orders or tickets is NEVER deleted.
 */
export function purgeConfirmedDemoData(): { removedEvents: number; removedDiscounts: number; removedMedia: number; removedHallMaps: number; skippedRealEvents: number } {
  const demoSlugs = [
    'tehran-nocturne-symphony',
    'grey-shadows-theater',
    'silent-nights-piano-cello',
    'prism-digital-light-exhibition',
    'white-frame-film-festival',
    'digital-architecture-summit-1405',
  ];
  const demoMediaUrls = [
    '/src/assets/images/hero_concert_stage_1796331385306.jpg',
    '/src/assets/images/event_theater_stage_1796331389055.jpg',
    '/src/assets/images/event_music_festival_1796331387736.jpg',
    '/src/assets/images/event_art_exhibition_1796331389056.jpg',
    '/src/assets/images/event_cinema_premiere_1796331387288.jpg',
    '/src/assets/images/event_workshop_summit_1796331390681.jpg',
  ];
  const demoHallMapNames = [
    'تالار وحدت — چیدمان ارکسترال',
    'تماشاخانه ایرانشهر — سالن بلک‌باکس',
  ];

  let removedEvents = 0;
  let skippedRealEvents = 0;
  let removedDiscounts = 0;
  let removedMedia = 0;
  let removedHallMaps = 0;

  const tx = db.transaction(() => {
    for (const slug of demoSlugs) {
      const ev = db.prepare('SELECT id FROM events WHERE slug = ?').get(slug) as { id: number } | undefined;
      if (!ev) continue;
      const hasOrders = (db.prepare('SELECT COUNT(*) as c FROM orders WHERE event_id = ?').get(ev.id) as { c: number }).c;
      const hasTickets = (db.prepare('SELECT COUNT(*) as c FROM tickets WHERE event_id = ?').get(ev.id) as { c: number }).c;
      if (hasOrders > 0 || hasTickets > 0) {
        skippedRealEvents += 1;
        continue;
      }
      db.prepare('DELETE FROM events WHERE id = ?').run(ev.id);
      removedEvents += 1;
    }

    // Remove sample discount only if unused
    const disc = db.prepare(`SELECT id, used_count FROM discounts WHERE code = 'TIKAMA15'`).get() as { id: number; used_count: number } | undefined;
    if (disc && disc.used_count === 0) {
      db.prepare('DELETE FROM discounts WHERE id = ?').run(disc.id);
      removedDiscounts += 1;
    }

    // Remove seeded demo media rows
    for (const u of demoMediaUrls) {
      const info = db.prepare('DELETE FROM media_library WHERE url = ?').run(u);
      removedMedia += info.changes;
    }

    // Remove seeded demo hall maps ONLY if unreferenced by any remaining event or session
    for (const name of demoHallMapNames) {
      const hm = db.prepare('SELECT id FROM hall_maps WHERE name = ?').get(name) as { id: number } | undefined;
      if (!hm) continue;
      const refEv = (db.prepare('SELECT COUNT(*) as c FROM events WHERE hall_map_id = ?').get(hm.id) as { c: number }).c;
      const refSes = (db.prepare('SELECT COUNT(*) as c FROM event_sessions WHERE hall_map_id = ?').get(hm.id) as { c: number }).c;
      if (refEv === 0 && refSes === 0) {
        db.prepare('DELETE FROM hall_maps WHERE id = ?').run(hm.id);
        removedHallMaps += 1;
      }
    }
  });
  tx();

  return { removedEvents, removedDiscounts, removedMedia, removedHallMaps, skippedRealEvents };
}

export function writeAuditLog(
  actorUserId: number | null,
  actorName: string,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown>,
  ip = ''
) {
  db.prepare(`
    INSERT INTO audit_logs (actor_user_id, actor_name, action, entity_type, entity_id, details_json, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(actorUserId, actorName || 'سیستم', action, entityType, String(entityId), JSON.stringify(details), ip);
}

const SENSITIVE_KEY_RE = /(password|passwd|pwd|secret|token|authorization|cookie|api[_-]?key|merchant[_-]?id|pin|cvv|otp|code_hash|recovery_code)/i;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.length > 2000) return `${value.slice(0, 2000)}…`;
    return value
      .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
      .replace(/(tikama_token=)[^;\s]+/gi, '$1[REDACTED]');
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 50)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function writeErrorLog(entry: {
  source?: 'backend' | 'frontend' | 'php' | 'installer' | 'payment' | 'sms';
  level?: 'error' | 'warn' | 'critical' | 'info';
  request_id?: string;
  method?: string;
  path?: string;
  status_code?: number;
  user_id?: number | null;
  user_role?: string;
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
  ip_address?: string;
}) {
  const safeMessage = String(redactSensitiveData(entry.message || 'خطای نامشخص')).slice(0, 1500);
  const safeStack = String(redactSensitiveData(entry.stack || '')).slice(0, 4000);
  const safeContext = JSON.stringify(redactSensitiveData(entry.context || {}));
  const payload = {
    source: entry.source || 'backend',
    level: entry.level || 'error',
    request_id: String(entry.request_id || '').slice(0, 64),
    method: String(entry.method || '').slice(0, 12),
    path: String(entry.path || '').slice(0, 300),
    status_code: Number(entry.status_code || 500),
    user_id: entry.user_id ?? null,
    user_role: String(entry.user_role || '').slice(0, 32),
    message: safeMessage,
    stack: safeStack,
    context_json: safeContext,
    ip_address: String(entry.ip_address || '').slice(0, 64),
  };

  try {
    db.prepare(`
      INSERT INTO error_logs (source, level, request_id, method, path, status_code, user_id, user_role, message, stack, context_json, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      payload.source,
      payload.level,
      payload.request_id,
      payload.method,
      payload.path,
      payload.status_code,
      payload.user_id,
      payload.user_role,
      payload.message,
      payload.stack,
      payload.context_json,
      payload.ip_address
    );
  } catch {
    // Never break request flow if DB log write fails
  }

  try {
    const logFile = path.join(DATA_DIR, 'app_errors.log');
    const line = JSON.stringify({ ts: new Date().toISOString(), ...payload }) + '\n';
    fs.appendFileSync(logFile, line, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Never break request flow if file log write fails
  }
}

export function getSystemSettingsMap(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM system_config').all() as { key: string; value: string }[];
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

/**
 * Generates a globally unique, cryptographically random, non-sequential 8-digit purely numeric ticket number (10000000..99999999).
 * Uniqueness is strictly enforced at the database level via ticket_number_registry PRIMARY KEY + retry on collision.
 */
export function generateUnique8DigitTicketNumber(orderId: number | null = null, repBatchKey = ''): string {
  const ins = db.prepare(`INSERT INTO ticket_number_registry (ticket_number, order_id, rep_batch_key) VALUES (?, ?, ?)`);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = String(crypto.randomInt(10000000, 100000000));
    try {
      ins.run(candidate, orderId, repBatchKey || '');
      return candidate;
    } catch (err: any) {
      const msg = String(err?.message || '');
      const code = String(err?.code || '');
      if (msg.includes('UNIQUE') || msg.includes('PRIMARY KEY') || code.includes('CONSTRAINT')) {
        continue;
      }
      throw err;
    }
  }
  throw new Error('امکان تولید شماره بلیت ۸ رقمی یکتا در این لحظه فراهم نشد. لطفاً مجدداً تلاش کنید.');
}

const DISCOUNT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Normalizes Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII 0-9 cleanly.
 */
export function normalizeDigitsToAscii(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

const VALID_TAG_COLORS = new Set(['violet', 'rose', 'amber', 'emerald', 'sky', 'slate']);

export function normalizeTagColor(raw: unknown): string {
  const c = String(raw || 'violet').trim().toLowerCase();
  return VALID_TAG_COLORS.has(c) ? c : 'violet';
}

export interface SessionTagRecord {
  id: number;
  session_id: number;
  label: string;
  color: string;
  sort_order: number;
  created_at?: string;
}

export function getSessionTags(sessionId: number): SessionTagRecord[] {
  return db
    .prepare(
      `SELECT id, session_id, label, color, sort_order, created_at
       FROM session_tags
       WHERE session_id = ? AND TRIM(COALESCE(label, '')) != ''
       ORDER BY sort_order ASC, id ASC`
    )
    .all(sessionId) as SessionTagRecord[];
}

export function attachTagsToSessions<T extends Record<string, any>>(sessions: T[]): (T & { tags: SessionTagRecord[] })[] {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];
  const ids = Array.from(new Set(sessions.map((s) => Number(s.id)).filter((n) => Number.isFinite(n) && n > 0)));
  if (ids.length === 0) return sessions.map((s) => ({ ...s, tags: [] }));
  const ph = ids.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, session_id, label, color, sort_order, created_at
       FROM session_tags
       WHERE session_id IN (${ph}) AND TRIM(COALESCE(label, '')) != ''
       ORDER BY sort_order ASC, id ASC`
    )
    .all(...ids) as SessionTagRecord[];
  const bySess = new Map<number, SessionTagRecord[]>();
  for (const r of rows) {
    const sid = Number(r.session_id);
    const list = bySess.get(sid) || [];
    list.push({
      ...r,
      id: Number(r.id),
      session_id: sid,
      color: normalizeTagColor(r.color),
      sort_order: Number(r.sort_order || 0),
    });
    bySess.set(sid, list);
  }
  return sessions.map((s) => ({ ...s, tags: bySess.get(Number(s.id)) || [] }));
}

export function syncSessionTags(
  sessionId: number,
  rawTags: Array<{ label?: unknown; color?: unknown; sort_order?: unknown }> | undefined | null
): SessionTagRecord[] {
  if (!Array.isArray(rawTags)) return getSessionTags(sessionId);
  db.prepare(`DELETE FROM session_tags WHERE session_id = ?`).run(sessionId);
  const ins = db.prepare(`INSERT INTO session_tags (session_id, label, color, sort_order) VALUES (?, ?, ?, ?)`);
  let idx = 0;
  for (const t of rawTags) {
    if (!t || typeof t !== 'object') continue;
    const label = String(t.label ?? '').trim().slice(0, 64);
    if (!label) continue;
    const color = normalizeTagColor(t.color);
    const sortOrder = t.sort_order !== undefined && t.sort_order !== null ? Number(t.sort_order) : idx;
    ins.run(sessionId, label, color, Number.isFinite(sortOrder) ? sortOrder : idx);
    idx += 1;
  }
  return getSessionTags(sessionId);
}

/**
 * Generates a strictly 6-character alphanumeric random discount code matching /^[A-Za-z0-9]{6}$/
 * verified against existing discounts in the database with automatic collision retry.
 */
export function generateUniqueDiscountCode(prefix = '', length = 6): string {
  const safeLen = Math.max(4, Number(length || 6));
  const existsStmt = db.prepare(`SELECT 1 FROM discounts WHERE UPPER(code) = ?`);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const bytes = crypto.randomBytes(safeLen);
    let body = '';
    for (let i = 0; i < safeLen; i += 1) {
      body += DISCOUNT_ALPHABET[bytes[i] % DISCOUNT_ALPHABET.length];
    }
    const candidate = prefix ? `${prefix}${body}` : body;
    if (/^[A-Za-z0-9]{6}$/.test(candidate) && !existsStmt.get(candidate.toUpperCase())) {
      return candidate;
    }
    if (prefix && !existsStmt.get(candidate.toUpperCase())) {
      return candidate;
    }
  }
  throw new Error('امکان تولید کد تخفیف یکتا در این لحظه فراهم نشد.');
}

/**
 * Generates a unique human-readable support ticket code (e.g. TKT-482913).
 */
export function generateUniqueSupportTicketCode(): string {
  const existsStmt = db.prepare(`SELECT 1 FROM support_tickets WHERE ticket_code = ?`);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = `TKT-${crypto.randomInt(100000, 1000000)}`;
    if (!existsStmt.get(candidate)) {
      return candidate;
    }
  }
  throw new Error('امکان تولید شناسه یکتای تیکت پشتیبانی فراهم نشد.');
}

