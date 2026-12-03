import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'tikama.sqlite');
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

// Convert Gregorian Date to Persian Jalali string YYYY/MM/DD
export function toJalaliDate(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '1405/09/12';
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

// Non-destructive helper: adds a column only if missing
function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export interface HallMapSeatSpec {
  seat_code: string;
  section_id: string;
  section_name: string;
  section_color: string;
  row_label: string;
  seat_number: number;
  price_toman: number;
  x: number;
  y: number;
  disabled?: boolean;
  zone_type?: 'standard' | 'vip' | 'guest' | 'balcony';
}

export interface HallMapSectionSpec {
  id: string;
  name: string;
  color: string;
  price_toman: number;
  zone_type: 'standard' | 'vip' | 'guest' | 'balcony';
  x: number;
  y: number;
  rows: number;
  cols: number;
  row_gap: number;
  seat_gap: number;
  start_row_label: string;
  aisle_after_col?: number;
  numbering_mode: 'auto' | 'reverse' | 'custom';
}

export function buildSeatsFromHallMapLayout(sections: HallMapSectionSpec[], disabledCodes: string[] = []): HallMapSeatSpec[] {
  const seats: HallMapSeatSpec[] = [];
  const disabledSet = new Set(disabledCodes);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  for (const sec of sections) {
    const startIdx = Math.max(0, alphabet.indexOf((sec.start_row_label || 'A').toUpperCase()));
    for (let r = 0; r < sec.rows; r++) {
      const rowLabel = alphabet[startIdx + r] || `${sec.start_row_label}${r + 1}`;
      for (let c = 1; c <= sec.cols; c++) {
        const seatNum = sec.numbering_mode === 'reverse' ? sec.cols - c + 1 : c;
        const seatCode = `${rowLabel}-${seatNum}`;
        const aisleOffset = sec.aisle_after_col && c > sec.aisle_after_col ? 28 : 0;
        seats.push({
          seat_code: seatCode,
          section_id: sec.id,
          section_name: sec.name,
          section_color: sec.color,
          row_label: rowLabel,
          seat_number: seatNum,
          price_toman: Number(sec.price_toman || (sec as any).base_price_toman || 350000),
          x: Math.round((sec.x ?? 60) + (c - 1) * (36 + (sec.seat_gap || 6)) + aisleOffset),
          y: Math.round((sec.y ?? 80) + r * (36 + (sec.row_gap || 10))),
          disabled: disabledSet.has(seatCode),
          zone_type: sec.zone_type,
        });
      }
    }
  }
  return seats;
}

export function instantiateSessionSeatsFromSnapshot(
  sessionId: number,
  seatsSpec: HallMapSeatSpec[],
  priceOverrides?: Record<string, number>,
  disabledCodes: string[] = []
) {
  const existing = db.prepare('SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ?').get(sessionId) as { c: number };
  if (existing.c > 0) return;

  const disabledSet = new Set(disabledCodes);
  const insertSeat = db.prepare(`
    INSERT INTO hall_seats (
      session_id, section_name, row_label, seat_number, seat_code, price_toman, status,
      pos_x, pos_y, section_color, is_guest_zone
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let activeCount = 0;
  const tx = db.transaction(() => {
    for (const s of seatsSpec) {
      const isBlocked = Boolean(s.disabled || disabledSet.has(s.seat_code));
      const rawPrice = priceOverrides && priceOverrides[s.section_name] != null ? priceOverrides[s.section_name] : s.price_toman;
      const price = Math.max(0, Number(rawPrice || 350000));
      insertSeat.run(
        sessionId,
        s.section_name,
        s.row_label,
        s.seat_number,
        s.seat_code,
        price,
        isBlocked ? 'blocked' : 'available',
        s.x || 0,
        s.y || 0,
        s.section_color || '#7C3AED',
        s.zone_type === 'guest' ? 1 : 0
      );
      if (!isBlocked) activeCount += 1;
    }
    db.prepare('UPDATE event_sessions SET capacity = ? WHERE id = ?').run(activeCount, sessionId);
  });
  tx();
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
      primary_color TEXT NOT NULL DEFAULT '#7C3AED',
      secondary_color TEXT NOT NULL DEFAULT '#38BDF8',
      accent_color TEXT NOT NULL DEFAULT '#A855F7',
      bg_dark TEXT NOT NULL DEFAULT '#090B14',
      surface_dark TEXT NOT NULL DEFAULT '#121524',
      text_dark TEXT NOT NULL DEFAULT '#F8FAFC',
      button_color TEXT NOT NULL DEFAULT '#7C3AED',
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
      city TEXT DEFAULT 'تهران',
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
      venue_name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      geo_lat REAL DEFAULT 35.6892,
      geo_lng REAL DEFAULT 51.3890,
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
      status TEXT NOT NULL DEFAULT 'on_sale' CHECK (status IN ('on_sale', 'paused', 'sold_out', 'cancelled', 'scheduled', 'closed'))
    );

    CREATE TABLE IF NOT EXISTS hall_seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      section_name TEXT NOT NULL,
      row_label TEXT NOT NULL,
      seat_number INTEGER NOT NULL,
      seat_code TEXT NOT NULL,
      price_toman INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'held', 'sold', 'blocked', 'guest', 'locked')),
      held_by_session TEXT,
      held_until TEXT,
      order_id INTEGER,
      pos_x INTEGER DEFAULT 0,
      pos_y INTEGER DEFAULT 0,
      section_color TEXT DEFAULT '#7C3AED',
      is_guest_zone INTEGER DEFAULT 0,
      guest_ticket_id INTEGER,
      issued_by_rep_id INTEGER,
      lock_id INTEGER,
      UNIQUE(session_id, seat_code)
    );

    CREATE TABLE IF NOT EXISTS seat_locks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
      seat_id INTEGER NOT NULL REFERENCES hall_seats(id) ON DELETE CASCADE,
      seat_code TEXT NOT NULL,
      rep_id INTEGER NOT NULL REFERENCES sales_representatives(id) ON DELETE CASCADE,
      created_by_user_id INTEGER NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'released')),
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      released_at TEXT,
      released_by_user_id INTEGER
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

    CREATE TABLE IF NOT EXISTS commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL REFERENCES sales_representatives(id) ON DELETE CASCADE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      gross_sale_toman INTEGER NOT NULL,
      commission_toman INTEGER NOT NULL,
      calculation_rule TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'calculated' CHECK (status IN ('calculated', 'settled', 'reversed')),
      settlement_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS commission_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL REFERENCES sales_representatives(id) ON DELETE CASCADE,
      amount_toman INTEGER NOT NULL,
      reference_number TEXT NOT NULL,
      note TEXT DEFAULT '',
      settled_by_user_id INTEGER,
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
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
      admin_reply TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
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

  `);

  runNonDestructiveMigrations();

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_hall_seats_session ON hall_seats(session_id, status);
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_rep ON orders(rep_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_qr ON tickets(qr_token);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_seat_locks_active ON seat_locks(session_id, status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_reviews_event_status ON event_reviews(event_id, status);
  `);

  seedInitialDefaults();
}

// Upgrade any existing v1.0 SQLite database in place without losing a single row!
function runNonDestructiveMigrations() {
  ensureColumn('events', 'poster_image', "TEXT DEFAULT ''");
  ensureColumn('events', 'exclude_from_bestsellers', 'INTEGER NOT NULL DEFAULT 0');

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

  ensureColumn('orders', 'site_fee_toman', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('orders', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('tickets', 'is_guest', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('tickets', 'issued_by_rep_id', 'INTEGER');

  ensureColumn('event_reviews', 'status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('event_reviews', 'rejection_reason', "TEXT DEFAULT ''");
  ensureColumn('event_reviews', 'is_verified_buyer', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('event_reviews', 'moderated_by_user_id', 'INTEGER');
  ensureColumn('event_reviews', 'moderated_at', 'TEXT');

  // Safely upgrade hall_seats if old CHECK constraint lacked 'guest' and 'locked'
  const hallSeatsMeta = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='hall_seats'`).get() as { sql: string } | undefined;
  if (hallSeatsMeta && !hallSeatsMeta.sql.includes("'guest'")) {
    db.pragma('foreign_keys = OFF');
    const migrateSeats = db.transaction(() => {
      db.exec(`
        CREATE TABLE hall_seats_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id INTEGER NOT NULL REFERENCES event_sessions(id) ON DELETE CASCADE,
          section_name TEXT NOT NULL,
          row_label TEXT NOT NULL,
          seat_number INTEGER NOT NULL,
          seat_code TEXT NOT NULL,
          price_toman INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'held', 'sold', 'blocked', 'guest', 'locked')),
          held_by_session TEXT,
          held_until TEXT,
          order_id INTEGER,
          pos_x INTEGER DEFAULT 0,
          pos_y INTEGER DEFAULT 0,
          section_color TEXT DEFAULT '#7C3AED',
          is_guest_zone INTEGER DEFAULT 0,
          guest_ticket_id INTEGER,
          issued_by_rep_id INTEGER,
          lock_id INTEGER,
          UNIQUE(session_id, seat_code)
        );
        INSERT INTO hall_seats_v2 (id, session_id, section_name, row_label, seat_number, seat_code, price_toman, status, held_by_session, held_until, order_id)
        SELECT id, session_id, section_name, row_label, seat_number, seat_code, price_toman, status, held_by_session, held_until, order_id FROM hall_seats;
        DROP TABLE hall_seats;
        ALTER TABLE hall_seats_v2 RENAME TO hall_seats;
        CREATE INDEX IF NOT EXISTS idx_hall_seats_session ON hall_seats(session_id, status);
      `);
    });
    migrateSeats();
    db.pragma('foreign_keys = ON');
  } else {
    ensureColumn('hall_seats', 'pos_x', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'pos_y', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'section_color', "TEXT DEFAULT '#7C3AED'");
    ensureColumn('hall_seats', 'is_guest_zone', 'INTEGER DEFAULT 0');
    ensureColumn('hall_seats', 'guest_ticket_id', 'INTEGER');
    ensureColumn('hall_seats', 'issued_by_rep_id', 'INTEGER');
    ensureColumn('hall_seats', 'lock_id', 'INTEGER');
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
}

function seedInitialDefaults() {
  const setCfg = db.prepare('INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)');
  setCfg.run('app_version', '2.0.0');
  setCfg.run('schema_version', '2026.12.03');
  setCfg.run('installation_locked', '0');
  setCfg.run('seat_color_available', '#10B981');
  setCfg.run('seat_color_sold', '#EF4444');
  setCfg.run('seat_color_guest', '#8B5CF6');
  setCfg.run('seat_color_locked', '#F97316');
  setCfg.run('seat_color_held', '#EAB308');
  setCfg.run('max_rep_lock_minutes', '120');
  setCfg.run('cutoff_minutes', '20');
  setCfg.run('default_site_fee_percent', '5');
  setCfg.run('timezone', 'Asia/Tehran');
  setCfg.run('bestsellers_enabled', '1');
  setCfg.run('bestsellers_title', 'بیشترین استقبال (پرفروش‌ترین‌های اینترنتی)');
  setCfg.run('bestsellers_limit', '10');
  setCfg.run('bestsellers_mode', 'events');
  setCfg.run('bestsellers_show_image', '1');
  setCfg.run('bestsellers_show_count', '1');

  db.prepare(`INSERT OR IGNORE INTO brand_settings (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO wp_bridge_config (id) VALUES (1)`).run();

  // Seed reusable Hall Maps if empty
  const hmCount = (db.prepare('SELECT COUNT(*) as c FROM hall_maps').get() as { c: number }).c;
  if (hmCount === 0) {
    const vahdatSections: HallMapSectionSpec[] = [
      { id: 'sec-vip', name: 'جایگاه ویژه VIP', color: '#7C3AED', price_toman: 980000, zone_type: 'vip', x: 110, y: 90, rows: 2, cols: 10, row_gap: 10, seat_gap: 6, start_row_label: 'A', aisle_after_col: 5, numbering_mode: 'auto' },
      { id: 'sec-main', name: 'همکف استاندارد', color: '#38BDF8', price_toman: 720000, zone_type: 'standard', x: 110, y: 205, rows: 3, cols: 10, row_gap: 10, seat_gap: 6, start_row_label: 'C', aisle_after_col: 5, numbering_mode: 'auto' },
      { id: 'sec-guest', name: 'جایگاه مهمانان ویژه', color: '#A855F7', price_toman: 0, zone_type: 'guest', x: 110, y: 365, rows: 1, cols: 8, row_gap: 10, seat_gap: 8, start_row_label: 'G', aisle_after_col: 4, numbering_mode: 'auto' },
    ];
    const blackboxSections: HallMapSectionSpec[] = [
      { id: 'sec-front', name: 'ردیف‌های جلو صحنه', color: '#7C3AED', price_toman: 420000, zone_type: 'vip', x: 130, y: 100, rows: 2, cols: 8, row_gap: 12, seat_gap: 8, start_row_label: 'A', aisle_after_col: 4, numbering_mode: 'auto' },
      { id: 'sec-balcony', name: 'پشت و بالکن', color: '#10B981', price_toman: 300000, zone_type: 'balcony', x: 130, y: 220, rows: 3, cols: 8, row_gap: 12, seat_gap: 8, start_row_label: 'C', aisle_after_col: 4, numbering_mode: 'auto' },
    ];
    const insMap = db.prepare(`
      INSERT INTO hall_maps (name, venue_name, city, canvas_width, canvas_height, stage_label, sections_json, disabled_seats_json, total_seats, version)
      VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, 1)
    `);
    insMap.run('تالار وحدت — چیدمان ارکسترال', 'تالار وحدت تهران', 'تهران', 760, 460, 'صحنه اصلی ارکستر / STAGE', JSON.stringify(vahdatSections), buildSeatsFromHallMapLayout(vahdatSections).length);
    insMap.run('تماشاخانه ایرانشهر — سالن بلک‌باکس', 'تماشاخانه ایرانشهر', 'تهران', 680, 420, 'صحنه تئاتر / STAGE', JSON.stringify(blackboxSections), buildSeatsFromHallMapLayout(blackboxSections).length);
  }

  // Seed Media Library with our generated editorial imagery
  const medCount = (db.prepare('SELECT COUNT(*) as c FROM media_library').get() as { c: number }).c;
  if (medCount === 0) {
    const insMedia = db.prepare(`INSERT INTO media_library (title, url, mime_type, size_bytes) VALUES (?, ?, 'image/jpeg', 240000)`);
    insMedia.run('کنسرت سمفونیک تالار وحدت', '/src/assets/images/hero_concert_stage_1796331385306.jpg');
    insMedia.run('صحنه تئاتر معاصر', '/src/assets/images/event_theater_stage_1796331389055.jpg');
    insMedia.run('رسیتال پیانو و ویولن‌سل', '/src/assets/images/event_music_festival_1796331387736.jpg');
    insMedia.run('نمایشگاه نور و هنر دیجیتال', '/src/assets/images/event_art_exhibition_1796331389056.jpg');
    insMedia.run('اکران جشنواره سینما', '/src/assets/images/event_cinema_premiere_1796331387288.jpg');
    insMedia.run('همایش و کارگاه معماری', '/src/assets/images/event_workshop_summit_1796331390681.jpg');
  }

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
        'فروش بلیت رویدادهای منتخب، صدور بلیت مهمان و قفل صندلی',
        JSON.stringify(['view_selected_events', 'view_prices', 'view_capacity', 'create_order', 'sell_ticket', 'issue_ticket', 'issue_guest_ticket', 'lock_seats', 'view_own_orders', 'view_sales', 'view_commissions']),
      ],
      [
        'نماینده ویژه',
        'vip_rep',
        'دسترسی به تمام رویدادها، صدور بلیت مهمان، قفل صندلی و گزارش مالی شخصی',
        JSON.stringify(['view_all_events', 'view_prices', 'view_capacity', 'create_order', 'sell_ticket', 'issue_ticket', 'issue_guest_ticket', 'lock_seats', 'cancel_order', 'view_own_orders', 'view_sales', 'view_commissions', 'view_financial_reports', 'manage_customers', 'view_customer_contacts']),
      ],
      [
        'مدیر فروش',
        'sales_manager',
        'نظارت کامل بر سفارش‌ها، فروش همه کانال‌ها و گزارش‌های مالی',
        JSON.stringify(['view_all_events', 'view_prices', 'view_capacity', 'create_order', 'sell_ticket', 'issue_ticket', 'issue_guest_ticket', 'lock_seats', 'cancel_order', 'view_own_orders', 'view_other_orders', 'view_sales', 'view_commissions', 'view_financial_reports', 'manage_customers', 'view_customer_contacts']),
      ],
      [
        'اپراتور فروش',
        'sales_operator',
        'ثبت سفارش حضوری و صدور سریع بلیت در گیشه',
        JSON.stringify(['view_all_events', 'view_prices', 'view_capacity', 'create_order', 'sell_ticket', 'issue_ticket', 'view_own_orders']),
      ],
      [
        'همکار اجرایی',
        'executive_partner',
        'مشاهده ظرفیت و رویدادهای منتخب جهت هماهنگی سالن و کنترل ورود',
        JSON.stringify(['view_selected_events', 'view_capacity', 'view_own_orders']),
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

  // Payment & SMS Gateways
  const pgwCount = (db.prepare('SELECT COUNT(*) as c FROM payment_gateways').get() as { c: number }).c;
  if (pgwCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO payment_gateways (name, provider_code, adapter_type, callback_url, endpoint_url, is_default, is_active, last_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run('زرین‌پال (ZarinPal API)', 'zarinpal', 'direct_api', '/api/payments/callback/zarinpal', 'https://payment.zarinpal.com/pg/v4/payment/request.json', 1, 1, 'ready_for_credentials');
    stmt.run('به‌پرداخت ملت (BehPardakht)', 'behpardakht', 'direct_api', '/api/payments/callback/behpardakht', 'https://bpm.shaparak.ir/pgwchannel/services/pgw', 0, 1, 'ready_for_credentials');
    stmt.run('آیدی‌پی (IDPay)', 'idpay', 'direct_api', '/api/payments/callback/idpay', 'https://api.idpay.ir/v1.1/payment', 0, 0, 'ready_for_credentials');
    stmt.run('پل پرداخت وردپرس (WP Bridge)', 'wp_payment_bridge', 'wp_bridge', '/api/payments/callback/wp-bridge', '', 0, 0, 'bridge_disabled');
  }

  const sgwCount = (db.prepare('SELECT COUNT(*) as c FROM sms_gateways').get() as { c: number }).c;
  if (sgwCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO sms_gateways (name, provider_code, adapter_type, sender_number, endpoint_url, is_default, is_active, last_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run('کاوه‌نگار (Kavenegar)', 'kavenegar', 'direct_api', '10008663', 'https://api.kavenegar.com/v1', 1, 1, 'ready_for_credentials');
    stmt.run('ملی‌پیامک (MeliPayamak)', 'melipayamak', 'direct_api', '50004001', 'https://console.melipayamak.com/api/send/simple', 0, 0, 'ready_for_credentials');
    stmt.run('فراز اس‌ام‌اس / IPPanel', 'ippanel', 'direct_api', '3000505', 'https://api2.ippanel.com/api/v1/sms/send/webservice/single', 0, 0, 'ready_for_credentials');
    stmt.run('افزونه پیامکی وردپرس (WP Bridge)', 'wp_sms_bridge', 'wp_bridge', '', '', 0, 0, 'bridge_disabled');
  }

  const tplCount = (db.prepare('SELECT COUNT(*) as c FROM sms_templates').get() as { c: number }).c;
  if (tplCount === 0) {
    const tpls = [
      ['otp_login', 'کد ورود یک‌بارمصرف', 'تیکاما: کد ورود شما {{otp_code}} است. این کد تا ۵ دقیقه معتبر می‌باشد.'],
      ['register_welcome', 'خوش‌آمدگویی ثبت‌نام', '{{customer_name}} عزیز، عضویت شما در پلتفرم تیکاما با موفقیت انجام شد.'],
      ['order_created', 'ثبت سفارش جدید', '{{customer_name}} عزیز، سفارش شماره {{order_number}} برای «{{event_title}}» ثبت شد.'],
      ['payment_success', 'پرداخت موفق و صدور بلیت', 'پرداخت سفارش {{order_number}} تأیید شد. کد بلیت: {{ticket_code}} | رویداد: {{event_title}} ({{event_date}} ساعت {{event_time}})'],
      ['payment_failed', 'پرداخت ناموفق', 'پرداخت سفارش {{order_number}} ناموفق بود. صندلی‌های انتخابی شما آزاد شدند.'],
      ['event_reminder', 'یادآوری رویداد', 'یادآوری تیکاما: اجرای «{{event_title}}» فردا ساعت {{event_time}} برگزار می‌شود.'],
      ['order_refunded', 'استرداد وجه', 'سفارش {{order_number}} مسترد شد و مبلغ به حساب شما بازگشت داده می‌شود.'],
      ['rep_notification', 'اطلاع‌رسانی نماینده فروش', 'فروش جدید از کد نمایندگی شما ثبت شد. سفارش: {{order_number}} | پورسانت در پنل محاسبه گردید.'],
      ['admin_alert', 'اطلاع‌رسانی مدیر اصلی', 'گزارش سیستم تیکاما: سفارش {{order_number}} به مبلغ {{amount}} تومان تکمیل شد.'],
    ];
    const stmt = db.prepare('INSERT INTO sms_templates (event_key, title, body) VALUES (?, ?, ?)');
    for (const t of tpls) stmt.run(...t);
  }

  // CMS Pages
  const cmsCount = (db.prepare('SELECT COUNT(*) as c FROM cms_pages').get() as { c: number }).c;
  if (cmsCount === 0) {
    const pages = [
      ['about', 'درباره تیکاما', 'page', 'تیکاما پلتفرم مستقل و نسل جدید فروش بلیت و مدیریت رویدادهای فرهنگی، هنری و سرگرمی است که با هدف ارتقای تجربه مخاطبان، برگزارکنندگان و نمایندگان فروش طراحی شده است.', 'درباره تیکاما | پلتفرم فروش بلیت', 'آشنایی با ماموریت و معماری مستقل تیکاما'],
      ['terms', 'قوانین و مقررات خرید بلیت', 'page', 'تمامی بلیت‌های صادرشده در تیکاما دارای شناسه یکتا و QR Code اختصاصی هستند. پس از اسکن در گیت ورودی، بلیت مصرف‌شده تلقی می‌شود. استرداد بلیت مطابق با قوانین هر رویداد از طریق پنل کاربری قابل پیگیری است.', 'قوانین و مقررات | تیکاما', 'شرایط خرید، استرداد و حضور در رویدادهای تیکاما'],
      ['contact', 'تماس با ما', 'page', 'پشتیبانی تیکاما همه‌روزه از ساعت ۹ تا ۲۳ پاسخگوی مخاطبان و برگزارکنندگان رویداد است. تلفن: ۰۲۱-۸۸۹۰۱۲۳۴ | ایمیل: hello@tikama.ir', 'تماس با پشتیبانی تیکاما', 'راه‌های ارتباطی و پشتیبانی تیکاما'],
      ['faq', 'سوالات متداول', 'faq', 'چگونه بلیت خود را دریافت کنم؟ بلافاصله پس از پرداخت موفق، بلیت دیجیتال به همراه QR Code اختصاصی در حساب کاربری شما فعال و از طریق پیامک ارسال می‌شود.', 'سوالات متداول | تیکاما', 'پاسخ به پرسش‌های پرتکرار خرید بلیت'],
    ];
    const stmt = db.prepare('INSERT INTO cms_pages (slug, title, page_type, content, seo_title, seo_description) VALUES (?, ?, ?, ?, ?, ?)');
    for (const p of pages) stmt.run(...p);
  }

  // Seed initial catalog events only if DB is brand new
  const evCount = (db.prepare('SELECT COUNT(*) as c FROM events').get() as { c: number }).c;
  if (evCount === 0) {
    const getCat = (slug: string) => (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug) as { id: number }).id;

    const initialEvents = [
      {
        title: 'سمفونی شبانه تهران — ارکستر مجلسی و تلفیقی',
        slug: 'tehran-nocturne-symphony',
        category_id: getCat('concert'),
        organizer: 'بنیاد موسیقی معاصر تهران',
        director: 'شهرام ناظری‌پور',
        artists: 'ارکستر مجلسی تهران، سارا بهرامی (ویولن‌سل)، کیهان رستگار (پیانو)',
        cover_image: '/src/assets/images/hero_concert_stage_1796331385306.jpg',
        summary: 'اجرای باشکوه قطعات منتخب سمفونیک و موسیقی معاصر ایران در تالار وحدت با طراحی نور معماری و صدابرداری اختصاصی.',
        description: 'سمفونی شبانه تهران روایتی موسیقایی از تلاقی سازهای ارکسترال و نغمه‌های مدرن ایرانی است. این اجرا در دو بخش پنجاه‌دقیقه‌ای با رهبری شهرام ناظری‌پور و همراهی ۴۵ نوازنده برجسته روی صحنه می‌رود.',
        venue_name: 'تالار وحدت تهران',
        city: 'تهران',
        address: 'تهران، خیابان حافظ، خیابان استاد شهریار، تالار وحدت',
        start_date: '2026-12-18',
        end_date: '2026-12-20',
        jalali_date_label: '۲۷ تا ۲۹ آذر ۱۴۰۵',
        duration_minutes: 115,
        age_limit: 'بالای ۸ سال',
        total_capacity: 120,
        base_price_toman: 780000,
        has_seat_map: 1,
        is_featured: 1,
        is_bestseller: 1,
        is_recommended: 1,
        is_special_offer: 0,
        sessions: [
          { title: 'سانس اول — پنج‌شنبه ۲۷ آذر', date: '2026-12-18', jalali: '۱۴۰۵/۰۹/۲۷', time: '19:00', end: '21:00', price: 780000, badge: 'سانس ویژه', color: 'violet' },
          { title: 'سانس دوم — پنج‌شنبه ۲۷ آذر', date: '2026-12-18', jalali: '۱۴۰۵/۰۹/۲۷', time: '21:45', end: '23:30', price: 850000, badge: 'تمدید شد', color: 'emerald' },
          { title: 'سانس ویژه — جمعه ۲۸ آذر', date: '2026-12-19', jalali: '۱۴۰۵/۰۹/۲۸', time: '20:30', end: '22:30', price: 920000, badge: 'ظرفیت محدود', color: 'amber' },
        ],
      },
      {
        title: 'نمایش «سایه‌های خاکستری» — تئاتر معاصر',
        slug: 'grey-shadows-theater',
        category_id: getCat('theater'),
        organizer: 'گروه تئاتر پالت',
        director: 'آرش دادگرنیا',
        artists: 'پگاه فرهادی، نیما شریفی، مریم کاظمی',
        cover_image: '/src/assets/images/event_theater_stage_1796331389055.jpg',
        summary: 'درام فلسفی و تجربی با طراحی صحنه مینیمال و نورپردازی نقطه‌ای، برگزیده جشنواره تئاتر مستقل.',
        description: '«سایه‌های خاکستری» به کاوش در حافظه، انتخاب و تکرار در زندگی انسان معاصر می‌پردازد. طراحی صحنه این اثر با تکیه بر فرم‌های سنگی و یک منبع نور متمرکز، تجربه‌ای نزدیک و بی‌واسطه برای تماشاگران خلق می‌کند.',
        venue_name: 'تماشاخانه ایرانشهر — سالن استاد سمندریان',
        city: 'تهران',
        address: 'تهران، خیابان طالقانی، خیابان موسوی شمالی، پارک هنرمندان',
        start_date: '2026-12-14',
        end_date: '2026-12-30',
        jalali_date_label: '۲۳ آذر تا ۹ دی ۱۴۰۵',
        duration_minutes: 85,
        age_limit: 'بالای ۱۵ سال',
        total_capacity: 120,
        base_price_toman: 320000,
        has_seat_map: 1,
        is_featured: 1,
        is_bestseller: 1,
        is_recommended: 1,
        is_special_offer: 1,
        sessions: [
          { title: 'اجرای عصر — سه‌شنبه ۲۵ آذر', date: '2026-12-16', jalali: '۱۴۰۵/۰۹/۲۵', time: '18:30', end: '20:00', price: 320000, badge: 'آخرین فرصت', color: 'rose' },
          { title: 'اجرای شب — چهارشنبه ۲۶ آذر', date: '2026-12-17', jalali: '۱۴۰۵/۰۹/۲۶', time: '20:30', end: '22:00', price: 350000, badge: '', color: 'violet' },
        ],
      },
      {
        title: 'رسیتال پیانو و ویولن‌سل «شب‌های سکوت»',
        slug: 'silent-nights-piano-cello',
        category_id: getCat('live-music'),
        organizer: 'مؤسسه هنری آوای نو',
        director: 'دانیال مهرآیین',
        artists: 'دانیال مهرآیین (پیانو)، الناز طباطبایی (ویولن‌سل)',
        cover_image: '/src/assets/images/event_music_festival_1796331387736.jpg',
        summary: 'اجرای آکوستیک و صمیمی آثار نئوکلاسیک و امبینت در فضایی با آکوستیک معماری بی‌نظیر.',
        description: 'در این رسیتال دوئت، قطعاتی از آلبوم تازه «شب‌های سکوت» به همراه بازآفرینی آثار نئوکلاسیک جهان بدون تقویت‌کننده دیجیتال و با طنین طبیعی سالن اجرا می‌شود.',
        venue_name: 'تالار رودکی',
        city: 'تهران',
        address: 'تهران، خیابان حافظ، خیابان استاد شهریار، تالار رودکی',
        start_date: '2026-12-21',
        end_date: '2026-12-22',
        jalali_date_label: '۳۰ آذر و ۱ دی ۱۴۰۵',
        duration_minutes: 95,
        age_limit: 'بالای ۱۰ سال',
        total_capacity: 120,
        base_price_toman: 540000,
        has_seat_map: 1,
        is_featured: 0,
        is_bestseller: 1,
        is_recommended: 1,
        is_special_offer: 0,
        sessions: [
          { title: 'سانس شب یلدا — ۳۰ آذر', date: '2026-12-21', jalali: '۱۴۰۵/۰۹/۳۰', time: '20:00', end: '21:40', price: 580000, badge: 'سانس فوق‌العاده', color: 'sky' },
          { title: 'سانس دوم — ۱ دی', date: '2026-12-22', jalali: '۱۴۰۵/۱۰/۰۱', time: '19:30', end: '21:10', price: 540000, badge: '', color: 'violet' },
        ],
      },
      {
        title: 'نمایشگاه چیدمان نور و هنر دیجیتال «منشور»',
        slug: 'prism-digital-light-exhibition',
        category_id: getCat('exhibition'),
        organizer: 'موزه هنرهای معاصر و استودیو منشور',
        director: 'کیوریتور: سحر منتظری',
        artists: '۱۲ هنرمند رسانه‌های نوین از تهران، اصفهان و شیراز',
        cover_image: '/src/assets/images/event_art_exhibition_1796331389056.jpg',
        summary: 'چیدمان‌های تعاملی نور، هندسه و صدا در گالری مرکزی با امکان بازدید در بازه‌های زمانی اختصاصی.',
        description: 'نمایشگاه «منشور» جدیدترین آثار مجسمه‌سازی نوری و هنر تعاملی دیجیتال را گرد هم آورده است. برای حفظ کیفیت تجربه بصری، ورود به گالری صرفاً در سانس‌های زمان‌بندی‌شده انجام می‌شود.',
        venue_name: 'مجموعه گالری معاصر آبان',
        city: 'اصفهان',
        address: 'اصفهان، خیابان چهارباغ عباسی، خانه هنر معاصر',
        start_date: '2026-12-10',
        end_date: '2027-01-10',
        jalali_date_label: '۱۹ آذر تا ۲۰ دی ۱۴۰۵',
        duration_minutes: 60,
        age_limit: 'همه سنین',
        total_capacity: 200,
        base_price_toman: 180000,
        has_seat_map: 0,
        is_featured: 1,
        is_bestseller: 0,
        is_recommended: 1,
        is_special_offer: 1,
        sessions: [
          { title: 'بازه بازدید عصر — ۱۶:۰۰ تا ۱۸:۰۰', date: '2026-12-15', jalali: '۱۴۰۵/۰۹/۲۴', time: '16:00', end: '18:00', price: 180000, badge: 'فروش ویژه', color: 'emerald' },
          { title: 'بازه بازدید شب — ۱۸:۳۰ تا ۲۰:۳۰', date: '2026-12-15', jalali: '۱۴۰۵/۰۹/۲۴', time: '18:30', end: '20:30', price: 210000, badge: '', color: 'violet' },
        ],
      },
      {
        title: 'جشنواره فیلم‌های مستقل «قاب سفید»',
        slug: 'white-frame-film-festival',
        category_id: getCat('festival'),
        organizer: 'انجمن سینمای مستقل ایران',
        director: 'بهرام توکلی‌راد',
        artists: 'اکران ۱۸ فیلم کوتاه و بلند به همراه نشست نقد و بررسی',
        cover_image: '/src/assets/images/event_cinema_premiere_1796331387288.jpg',
        summary: 'اکران اختصاصی آثار برگزیده سینمای مستقل با حضور کارگردانان و جلسات پرسش و پاسخ پس از نمایش.',
        description: 'دهمین دوره جشنواره «قاب سفید» میزبان سینماگران مستقل و علاقه‌مندان سینمای هنر و تجربه در پردیس سینمایی شیراز است.',
        venue_name: 'پردیس سینمایی هنر شیراز',
        city: 'شیراز',
        address: 'شیراز، بلوار چمران، مجموعه فرهنگی هنر',
        start_date: '2026-12-19',
        end_date: '2026-12-25',
        jalali_date_label: '۲۸ آذر تا ۴ دی ۱۴۰۵',
        duration_minutes: 130,
        age_limit: 'بالای ۱۲ سال',
        total_capacity: 120,
        base_price_toman: 240000,
        has_seat_map: 1,
        is_featured: 0,
        is_bestseller: 0,
        is_recommended: 1,
        is_special_offer: 0,
        sessions: [
          { title: 'افتتاحیه و اکران اول — ۲۸ آذر', date: '2026-12-19', jalali: '۱۴۰۵/۰۹/۲۸', time: '17:30', end: '19:40', price: 240000, badge: '', color: 'violet' },
          { title: 'بخش مسابقه شب — ۲۹ آذر', date: '2026-12-20', jalali: '۱۴۰۵/۰۹/۲۹', time: '20:00', end: '22:10', price: 240000, badge: '', color: 'violet' },
        ],
      },
      {
        title: 'همایش و کارگاه طراحی تجربه و معماری دیجیتال ۱۴۰۵',
        slug: 'digital-architecture-summit-1405',
        category_id: getCat('conference'),
        organizer: 'انجمن طراحان خلاق ایران',
        director: 'دکتر مهران سروش',
        artists: 'سخنرانان کلیدی از استودیوهای معماری و طراحی محصول',
        cover_image: '/src/assets/images/event_workshop_summit_1796331390681.jpg',
        summary: 'رویداد یک‌روزه تخصصی شامل پنل‌های گفتگو، کارگاه‌های عملی و شبکه‌سازی میان طراحان و مدیران محصول.',
        description: 'این همایش با تمرکز بر پیوند تایپوگرافی مدرن، معماری فضاهای فرهنگی و سیستم‌های طراحی دیجیتال در سالن آمفی‌تئاتر مرکز همایش‌های رازی برگزار می‌شود.',
        venue_name: 'مرکز همایش‌های بین‌المللی رازی',
        city: 'مشهد',
        address: 'مشهد، بلوار وکیل‌آباد، مجتمع فرهنگی و همایشی رازی',
        start_date: '2026-12-24',
        end_date: '2026-12-24',
        jalali_date_label: '۳ دی ۱۴۰۵',
        duration_minutes: 360,
        age_limit: 'بالای ۱۶ سال',
        total_capacity: 180,
        base_price_toman: 650000,
        has_seat_map: 0,
        is_featured: 0,
        is_bestseller: 1,
        is_recommended: 0,
        is_special_offer: 1,
        sessions: [
          { title: 'ثبت‌نام کامل همایش + کارگاه عصر', date: '2026-12-24', jalali: '۱۴۰۵/۱۰/۰۳', time: '09:00', end: '15:00', price: 650000, badge: 'ظرفیت محدود', color: 'amber' },
        ],
      },
    ];

    const insEvent = db.prepare(`
      INSERT INTO events (
        title, slug, category_id, organizer, director, artists, cover_image, summary, description,
        venue_name, city, address, start_date, end_date, jalali_date_label, duration_minutes, age_limit,
        total_capacity, base_price_toman, has_seat_map, sale_status, is_featured, is_bestseller, is_recommended, is_special_offer,
        seo_title, seo_description
      ) VALUES (
        @title, @slug, @category_id, @organizer, @director, @artists, @cover_image, @summary, @description,
        @venue_name, @city, @address, @start_date, @end_date, @jalali_date_label, @duration_minutes, @age_limit,
        @total_capacity, @base_price_toman, @has_seat_map, 'on_sale', @is_featured, @is_bestseller, @is_recommended, @is_special_offer,
        @seo_title, @seo_description
      )
    `);
    const insSession = db.prepare(`
      INSERT INTO event_sessions (
        event_id, title, session_date, jalali_date, start_time, end_time, capacity, price_toman,
        sale_type, badge_text, badge_color, badge_active, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_sale')
    `);

    for (const ev of initialEvents) {
      const info = insEvent.run({
        ...ev,
        seo_title: `${ev.title} | خرید بلیت از تیکاما`,
        seo_description: ev.summary,
      });
      const eventId = Number(info.lastInsertRowid);
      for (const s of ev.sessions) {
        const cap = ev.has_seat_map ? 60 : ev.total_capacity;
        const sInfo = insSession.run(
          eventId,
          s.title,
          s.date,
          s.jalali,
          s.time,
          s.end,
          cap,
          s.price,
          ev.has_seat_map ? 'seated' : 'capacity',
          s.badge || '',
          s.color || 'violet',
          s.badge ? 1 : 0
        );
        if (ev.has_seat_map) {
          generateSeatsForSession(Number(sInfo.lastInsertRowid), s.price, 6, 10);
        }
      }
    }
  }

  const discCount = (db.prepare('SELECT COUNT(*) as c FROM discounts').get() as { c: number }).c;
  if (discCount === 0) {
    db.prepare(`
      INSERT INTO discounts (code, type, value, max_uses, per_customer_limit, is_active)
      VALUES ('TIKAMA15', 'percent', 15, 200, 2, 1)
    `).run();
  }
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

export function getSystemSettingsMap(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM system_config').all() as { key: string; value: string }[];
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
