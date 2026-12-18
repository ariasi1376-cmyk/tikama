import { normalizeDigitsToAscii } from './auth.ts';
import { db } from './db.ts';

export const RESERVED_EVENT_SLUGS = new Set([
  'api',
  'uploads',
  'assets',
  'install',
  'public',
  'storage',
  'superadmin',
  'salers',
  'scanner',
  'login',
  'account',
  'archive',
  'payment-result',
  'faq',
  'contact',
  'terms',
  'about',
  'shows',
  'sitemap',
  'robots',
]);

export function normalizeCustomSlug(raw: string): string {
  const ascii = normalizeDigitsToAscii(String(raw || '').trim());
  return ascii
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateCustomSlug(slug: string): string | null {
  if (!slug) return null;
  if (slug.length < 2 || slug.length > 120) {
    return 'آدرس اختصاصی رویداد باید بین ۲ تا ۱۲۰ کاراکتر باشد.';
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return 'آدرس اختصاصی فقط می‌تواند شامل حروف کوچک انگلیسی، اعداد و خط تیره (-) باشد و نباید با خط تیره شروع یا تمام شود.';
  }
  if (RESERVED_EVENT_SLUGS.has(slug)) {
    return 'این آدرس جزء مسیرهای رزروشده سیستم است و قابل انتخاب نیست.';
  }
  return null;
}

export function isEventSlugTaken(slug: string, excludeEventId?: number | null): boolean {
  const existingEv = excludeEventId
    ? db.prepare('SELECT id FROM events WHERE slug = ? AND id != ? LIMIT 1').get(slug, excludeEventId)
    : db.prepare('SELECT id FROM events WHERE slug = ? LIMIT 1').get(slug);
  if (existingEv) return true;

  try {
    const existingRedir = excludeEventId
      ? db.prepare('SELECT id FROM event_slug_redirects WHERE old_slug = ? AND event_id != ? LIMIT 1').get(slug, excludeEventId)
      : db.prepare('SELECT id FROM event_slug_redirects WHERE old_slug = ? LIMIT 1').get(slug);
    if (existingRedir) return true;
  } catch {
    // ignore if table absent in partial test db
  }
  return false;
}

export function resolveUniqueEventSlug(rawDesiredOrTitle: string, excludeEventId?: number | null): string {
  let base = normalizeCustomSlug(rawDesiredOrTitle);
  if (!base || RESERVED_EVENT_SLUGS.has(base)) {
    base = `event-${Date.now()}`;
  }
  const candidate = base.slice(0, 110);
  if (!isEventSlugTaken(candidate, excludeEventId)) {
    return candidate;
  }
  for (let i = 2; i <= 50; i += 1) {
    const alt = `${base.slice(0, 100)}-${i}`;
    if (!isEventSlugTaken(alt, excludeEventId)) {
      return alt;
    }
  }
  return `${base.slice(0, 96)}-${Math.floor(100000 + Math.random() * 899999)}`;
}

export function recordEventSlugRedirect(eventId: number, oldSlug: string, newSlug: string): void {
  const oldClean = normalizeCustomSlug(oldSlug);
  const newClean = normalizeCustomSlug(newSlug);
  if (eventId <= 0 || !oldClean || !newClean || oldClean === newClean) return;

  db.prepare('DELETE FROM event_slug_redirects WHERE old_slug = ?').run(newClean);
  db.prepare('UPDATE event_slug_redirects SET new_slug = ? WHERE event_id = ?').run(newClean, eventId);
  db.prepare(
    `INSERT INTO event_slug_redirects (event_id, old_slug, new_slug)
     VALUES (?, ?, ?)
     ON CONFLICT(old_slug) DO UPDATE SET event_id = excluded.event_id, new_slug = excluded.new_slug`
  ).run(eventId, oldClean, newClean);
}

export function syncEventHeroBanner(eventId: number, showInSlider: boolean | null, prevEventTitle = ''): void {
  if (!eventId) return;
  const ev = db
    .prepare('SELECT id, title, slug, cover_image, poster_image FROM events WHERE id = ?')
    .get(eventId) as { id: number; title: string; slug: string; cover_image?: string; poster_image?: string } | undefined;
  if (!ev) return;

  const existingList = db
    .prepare('SELECT * FROM hero_banners WHERE event_id = ? ORDER BY id ASC')
    .all(eventId) as any[];
  const existing = existingList[0] || null;
  if (existingList.length > 1) {
    for (let i = 1; i < existingList.length; i += 1) {
      db.prepare('DELETE FROM hero_banners WHERE id = ?').run(existingList[i].id);
    }
  }

  const desktopImg = String(ev.cover_image || ev.poster_image || '').trim();
  const mobileImg = String(ev.poster_image || desktopImg).trim();
  const targetUrl = `/shows/${ev.slug}`;
  const evTitle = String(ev.title || '').trim();

  if (showInSlider === false) {
    if (existing) {
      db.prepare(
        `UPDATE hero_banners SET is_active = 0, target_url = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(targetUrl, existing.id);
    }
    return;
  }

  if (showInSlider === null) {
    if (existing) {
      const nextTitle =
        !String(existing.title || '').trim() || (prevEventTitle && String(existing.title) === prevEventTitle)
          ? evTitle
          : String(existing.title);
      db.prepare(
        `UPDATE hero_banners
         SET title = ?, target_url = ?, desktop_image_url = ?, mobile_image_url = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nextTitle,
        targetUrl,
        desktopImg || existing.desktop_image_url || '',
        mobileImg || existing.mobile_image_url || '',
        existing.id
      );
    }
    return;
  }

  // showInSlider === true
  if (!desktopImg && !mobileImg) {
    return;
  }

  if (existing) {
    const nextTitle =
      !String(existing.title || '').trim() || (prevEventTitle && String(existing.title) === prevEventTitle)
        ? evTitle
        : String(existing.title);
    db.prepare(
      `UPDATE hero_banners
       SET title = ?, target_url = ?, desktop_image_url = ?, mobile_image_url = ?, is_active = 1, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextTitle, targetUrl, desktopImg, mobileImg, existing.id);
  } else {
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM hero_banners').get() as { m: number }).m;
    db.prepare(
      `INSERT INTO hero_banners (
        event_id, title, subtitle, button_text, target_url, desktop_image_url, mobile_image_url,
        display_duration_ms, sort_order, is_active
      ) VALUES (?, ?, '', 'مشاهده', ?, ?, ?, 5000, ?, 1)`
    ).run(eventId, evTitle, targetUrl, desktopImg, mobileImg, maxOrder + 1);
  }
}

export function attachSessionFillStats(event: any, sessions: any[]): any[] {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];
  const paidStmt = db.prepare(
    `SELECT COUNT(*) as c FROM tickets t
     WHERE t.session_id = ? AND t.deleted_at IS NULL AND t.status IN ('valid', 'used')
       AND (t.order_id IS NULL OR EXISTS (SELECT 1 FROM orders o WHERE o.id = t.order_id AND o.status IN ('paid', 'completed')))`
  );
  const totalSeatsStmt = db.prepare('SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ?');
  const unlockedSeatsStmt = db.prepare("SELECT COUNT(*) as c FROM hall_seats WHERE session_id = ? AND status != 'permanent_locked'");

  return sessions.map((s) => {
    const sid = Number(s.id);
    const soldPaid = Number((paidStmt.get(sid) as { c: number } | undefined)?.c || 0);
    const seatTotal = Number((totalSeatsStmt.get(sid) as { c: number } | undefined)?.c || 0);
    let effCap = Number(s.capacity || 0);
    if (seatTotal > 0 && (s.sale_type === 'seated' || Boolean(event?.has_seat_map) || effCap <= 0)) {
      const unlocked = Number((unlockedSeatsStmt.get(sid) as { c: number } | undefined)?.c || 0);
      if (unlocked > 0) effCap = unlocked;
    }
    const fillPercent = effCap > 0 ? Math.min(100, Math.round((soldPaid / effCap) * 100)) : 0;
    return {
      ...s,
      sold_count_paid: soldPaid,
      capacity_effective: effCap,
      fill_percent: fillPercent,
    };
  });
}
