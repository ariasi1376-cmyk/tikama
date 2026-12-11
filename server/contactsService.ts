import { normalizeDigitsToAscii, normalizeIranMobile } from './auth.ts';
import { db, writeAuditLog } from './db.ts';

export type ContactRelationType = 'purchase' | 'guest_ticket' | 'rep_sale' | 'manual';

export interface ContactLinkInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  mobile: string;
  email?: string;
  source?: string;
  smsConsent?: boolean;
  consentSource?: string;
  notes?: string;
  eventId?: number | null;
  sessionId?: number | null;
  orderId?: number | null;
  ticketId?: number | null;
  relationType?: ContactRelationType;
  eventTitleSnapshot?: string;
  sessionTitleSnapshot?: string;
  sessionJalaliSnapshot?: string;
  restoreIfDeleted?: boolean;
}

export interface ContactsQueryFilters {
  search?: string;
  eventId?: number | null;
  eventIds?: number[];
  sessionIds?: number[];
  consentOnly?: boolean;
  deduplicate?: boolean;
  limit?: number;
  offset?: number;
}

export interface ContactEventDetail {
  event_id: number | null;
  event_title: string;
  session_id: number | null;
  session_title: string;
  jalali_date: string;
  relation_type: string;
}

export interface ContactRecord {
  id: number;
  first_name: string;
  last_name: string;
  full_name: string;
  mobile: string;
  email: string;
  sms_consent: number;
  consent_source: string;
  consent_updated_at: string;
  source: string;
  notes: string;
  created_at: string;
  updated_at: string;
  records_count: number;
  event_id?: number | null;
  event_title?: string;
  session_id?: number | null;
  session_title?: string;
  jalali_date?: string;
  relation_type?: string;
  events: ContactEventDetail[];
}

export function splitNameParts(fullNameRaw?: string, firstNameRaw?: string, lastNameRaw?: string): {
  firstName: string;
  lastName: string;
  fullName: string;
} {
  let firstName = String(firstNameRaw || '').trim();
  let lastName = String(lastNameRaw || '').trim();
  let fullName = String(fullNameRaw || '').trim();

  if (!fullName && (firstName || lastName)) {
    fullName = `${firstName} ${lastName}`.trim();
  }
  if ((!firstName || !lastName) && fullName) {
    const parts = fullName.split(/\s+/).filter(Boolean);
    if (!firstName && parts.length > 0) {
      firstName = parts[0];
    }
    if (!lastName && parts.length > 1) {
      lastName = parts.slice(1).join(' ');
    }
  }
  if (!fullName) {
    fullName = `${firstName} ${lastName}`.trim();
  }
  return { firstName, lastName, fullName };
}

function isSyntheticPlaceholderMobile(mobile: string): boolean {
  return !mobile || mobile === '09000000000';
}

export function upsertContactAndLink(input: ContactLinkInput): { contactId: number | null; skipped: boolean } {
  const mobile = normalizeIranMobile(String(input.mobile || ''));
  if (!mobile || isSyntheticPlaceholderMobile(mobile)) {
    return { contactId: null, skipped: true };
  }

  const { firstName, lastName, fullName } = splitNameParts(input.fullName, input.firstName, input.lastName);
  const email = String(input.email || '').trim();
  const source = String(input.source || input.relationType || 'purchase').trim() || 'purchase';
  const consentVal = input.smsConsent === false ? 0 : 1;
  const consentSource = String(input.consentSource || source).trim() || source;

  const existing = db
    .prepare(`SELECT id, first_name, last_name, full_name, email, deleted_at FROM contacts WHERE mobile = ?`)
    .get(mobile) as
    | { id: number; first_name: string; last_name: string; full_name: string; email: string; deleted_at: string | null }
    | undefined;

  let contactId: number;
  if (!existing) {
    const ins = db
      .prepare(
        `INSERT INTO contacts (
          first_name, last_name, full_name, mobile, email, sms_consent, consent_source, source, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        firstName,
        lastName,
        fullName,
        mobile,
        email,
        consentVal,
        consentSource,
        source,
        String(input.notes || '').trim()
      );
    contactId = Number(ins.lastInsertRowid);
  } else {
    contactId = existing.id;
    const nextFirst = existing.first_name || firstName;
    const nextLast = existing.last_name || lastName;
    const nextFull = existing.full_name || fullName || `${nextFirst} ${nextLast}`.trim();
    const nextEmail = existing.email || email;

    if (
      nextFirst !== existing.first_name ||
      nextLast !== existing.last_name ||
      nextFull !== existing.full_name ||
      nextEmail !== existing.email ||
      (input.restoreIfDeleted && existing.deleted_at)
    ) {
      db.prepare(
        `UPDATE contacts
         SET first_name = ?,
             last_name = ?,
             full_name = ?,
             email = ?,
             deleted_at = CASE WHEN ? = 1 THEN NULL ELSE deleted_at END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextFirst, nextLast, nextFull, nextEmail, input.restoreIfDeleted ? 1 : 0, contactId);
    }
  }

  if (input.eventId || input.sessionId || input.orderId || input.ticketId) {
    let evTitle = String(input.eventTitleSnapshot || '').trim();
    let sessTitle = String(input.sessionTitleSnapshot || '').trim();
    let sessJalali = String(input.sessionJalaliSnapshot || '').trim();

    if (input.eventId && !evTitle) {
      const ev = db.prepare(`SELECT title FROM events WHERE id = ?`).get(input.eventId) as { title?: string } | undefined;
      evTitle = ev?.title || '';
    }
    if (input.sessionId && (!sessTitle || !sessJalali)) {
      const sess = db
        .prepare(`SELECT title, jalali_date FROM event_sessions WHERE id = ?`)
        .get(input.sessionId) as { title?: string; jalali_date?: string } | undefined;
      sessTitle = sessTitle || sess?.title || '';
      sessJalali = sessJalali || sess?.jalali_date || '';
    }

    const relType: ContactRelationType = input.relationType || 'purchase';
    db.prepare(
      `INSERT OR IGNORE INTO contact_event_links (
        contact_id, event_id, session_id, order_id, ticket_id, relation_type,
        event_title_snapshot, session_title_snapshot, session_jalali_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      contactId,
      input.eventId || null,
      input.sessionId || null,
      input.orderId || null,
      input.ticketId || null,
      relType,
      evTitle,
      sessTitle,
      sessJalali
    );
  }

  return { contactId, skipped: false };
}

export function backfillContactsFromDatabase(): { syncedOrders: number; syncedTickets: number; syncedUsers: number } {
  let syncedOrders = 0;
  let syncedTickets = 0;
  let syncedUsers = 0;

  const tx = db.transaction(() => {
    const orders = db
      .prepare(
        `SELECT o.id, o.event_id, o.session_id, o.buyer_name, o.buyer_first_name, o.buyer_last_name,
                o.buyer_mobile, o.buyer_email, o.channel, o.is_guest,
                e.title as event_title, s.title as session_title, s.jalali_date
         FROM orders o
         LEFT JOIN events e ON e.id = o.event_id
         LEFT JOIN event_sessions s ON s.id = o.session_id
         WHERE o.status NOT IN ('failed', 'cancelled')
         ORDER BY o.id ASC`
      )
      .all() as any[];

    for (const o of orders) {
      const rel: ContactRelationType = o.is_guest
        ? 'guest_ticket'
        : o.channel === 'representative'
          ? 'rep_sale'
          : 'purchase';
      const r = upsertContactAndLink({
        firstName: o.buyer_first_name,
        lastName: o.buyer_last_name,
        fullName: o.buyer_name,
        mobile: o.buyer_mobile,
        email: o.buyer_email,
        source: o.channel || 'purchase',
        consentSource: 'order_backfill',
        eventId: o.event_id,
        sessionId: o.session_id,
        orderId: o.id,
        relationType: rel,
        eventTitleSnapshot: o.event_title,
        sessionTitleSnapshot: o.session_title,
        sessionJalaliSnapshot: o.jalali_date,
        restoreIfDeleted: false,
      });
      if (!r.skipped) syncedOrders += 1;
    }

    const tickets = db
      .prepare(
        `SELECT t.id, t.order_id, t.event_id, t.session_id, t.buyer_name, t.buyer_mobile,
                t.is_guest, t.issued_by_rep_id,
                e.title as event_title, s.title as session_title, s.jalali_date
         FROM tickets t
         LEFT JOIN events e ON e.id = t.event_id
         LEFT JOIN event_sessions s ON s.id = t.session_id
         WHERE t.deleted_at IS NULL AND t.status != 'cancelled'
         ORDER BY t.id ASC`
      )
      .all() as any[];

    for (const t of tickets) {
      const rel: ContactRelationType = t.issued_by_rep_id
        ? 'rep_sale'
        : t.is_guest
          ? 'guest_ticket'
          : 'purchase';
      const r = upsertContactAndLink({
        fullName: t.buyer_name,
        mobile: t.buyer_mobile,
        source: rel,
        consentSource: 'ticket_backfill',
        eventId: t.event_id,
        sessionId: t.session_id,
        orderId: t.order_id || null,
        ticketId: t.id,
        relationType: rel,
        eventTitleSnapshot: t.event_title,
        sessionTitleSnapshot: t.session_title,
        sessionJalaliSnapshot: t.jalali_date,
        restoreIfDeleted: false,
      });
      if (!r.skipped) syncedTickets += 1;
    }

    const users = db
      .prepare(`SELECT id, full_name, first_name, last_name, mobile, email, role FROM users WHERE role = 'customer' AND is_active = 1`)
      .all() as any[];
    for (const u of users) {
      const r = upsertContactAndLink({
        firstName: u.first_name,
        lastName: u.last_name,
        fullName: u.full_name,
        mobile: u.mobile,
        email: u.email,
        source: 'user_account',
        consentSource: 'user_account',
        restoreIfDeleted: false,
      });
      if (!r.skipped) syncedUsers += 1;
    }
  });

  tx();
  return { syncedOrders, syncedTickets, syncedUsers };
}

function buildFilterSql(filters: ContactsQueryFilters) {
  const cleanEventIds = Array.from(
    new Set([
      ...(filters.eventId ? [Number(filters.eventId)] : []),
      ...(Array.isArray(filters.eventIds) ? filters.eventIds.map(Number) : []),
    ].filter((n) => Number.isFinite(n) && n > 0))
  );
  const cleanSessionIds = Array.from(
    new Set((Array.isArray(filters.sessionIds) ? filters.sessionIds.map(Number) : []).filter((n) => Number.isFinite(n) && n > 0))
  );

  const searchRaw = String(filters.search || '').trim();
  const searchDigits = normalizeDigitsToAscii(searchRaw).replace(/[\s\-()]/g, '');

  const contactWhere: string[] = ['c.deleted_at IS NULL'];
  const params: any[] = [];

  if (filters.consentOnly) {
    contactWhere.push('c.sms_consent = 1');
  }

  if (searchRaw) {
    const likeTerm = `%${searchRaw}%`;
    const digitTerm = searchDigits ? `%${searchDigits}%` : likeTerm;
    contactWhere.push(
      `(c.first_name LIKE ? OR c.last_name LIKE ? OR c.full_name LIKE ? OR c.mobile LIKE ? OR c.email LIKE ?)`
    );
    params.push(likeTerm, likeTerm, likeTerm, digitTerm, likeTerm);
  }

  const linkConditions: string[] = [];
  if (cleanEventIds.length > 0) {
    linkConditions.push(`cel.event_id IN (${cleanEventIds.map(() => '?').join(',')})`);
    params.push(...cleanEventIds);
  }
  if (cleanSessionIds.length > 0) {
    linkConditions.push(`cel.session_id IN (${cleanSessionIds.map(() => '?').join(',')})`);
    params.push(...cleanSessionIds);
  }

  return {
    cleanEventIds,
    cleanSessionIds,
    contactWhere,
    linkConditions,
    params,
  };
}

export function queryContacts(filters: ContactsQueryFilters): {
  contacts: ContactRecord[];
  totalCount: number;
  uniqueMobileCount: number;
  filteredRecordCount: number;
  deduplicated: boolean;
} {
  const deduplicated = filters.deduplicate !== false;
  const limit = Math.max(1, Math.min(1000, Number(filters.limit || 200)));
  const offset = Math.max(0, Number(filters.offset || 0));

  const { cleanEventIds, cleanSessionIds, contactWhere, linkConditions, params } = buildFilterSql(filters);
  const hasLinkScope = cleanEventIds.length > 0 || cleanSessionIds.length > 0;

  if (deduplicated) {
    const existsSub = hasLinkScope
      ? `AND EXISTS (
           SELECT 1 FROM contact_event_links cel
           WHERE cel.contact_id = c.id AND ${linkConditions.join(' AND ')}
         )`
      : '';

    const whereSql = contactWhere.join(' AND ') + ' ' + existsSub;

    const totalUnique = (
      db.prepare(`SELECT COUNT(*) as c FROM contacts c WHERE ${whereSql}`).get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT c.*
         FROM contacts c
         WHERE ${whereSql}
         ORDER BY c.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as any[];

    const contactIds = rows.map((r) => Number(r.id));
    const eventsByContact = new Map<number, ContactEventDetail[]>();

    if (contactIds.length > 0) {
      const linkSqlWhere = [`cel.contact_id IN (${contactIds.map(() => '?').join(',')})`];
      const linkParams: any[] = [...contactIds];
      if (cleanEventIds.length > 0) {
        linkSqlWhere.push(`cel.event_id IN (${cleanEventIds.map(() => '?').join(',')})`);
        linkParams.push(...cleanEventIds);
      }
      if (cleanSessionIds.length > 0) {
        linkSqlWhere.push(`cel.session_id IN (${cleanSessionIds.map(() => '?').join(',')})`);
        linkParams.push(...cleanSessionIds);
      }

      const links = db
        .prepare(
          `SELECT DISTINCT cel.contact_id, cel.event_id, cel.session_id, cel.relation_type,
                  COALESCE(e.title, cel.event_title_snapshot, '') as event_title,
                  COALESCE(s.title, cel.session_title_snapshot, '') as session_title,
                  COALESCE(s.jalali_date, cel.session_jalali_snapshot, '') as jalali_date
           FROM contact_event_links cel
           LEFT JOIN events e ON e.id = cel.event_id
           LEFT JOIN event_sessions s ON s.id = cel.session_id
           WHERE ${linkSqlWhere.join(' AND ')}
           ORDER BY cel.id DESC`
        )
        .all(...linkParams) as any[];

      for (const l of links) {
        const cid = Number(l.contact_id);
        const list = eventsByContact.get(cid) || [];
        const dup = list.some(
          (x) => (x.event_id || 0) === (l.event_id || 0) && (x.session_id || 0) === (l.session_id || 0)
        );
        if (!dup) {
          list.push({
            event_id: l.event_id || null,
            event_title: l.event_title || '',
            session_id: l.session_id || null,
            session_title: l.session_title || '',
            jalali_date: l.jalali_date || '',
            relation_type: l.relation_type || 'purchase',
          });
          eventsByContact.set(cid, list);
        }
      }
    }

    const recordCountSql = hasLinkScope
      ? `SELECT COUNT(*) as c FROM (
           SELECT DISTINCT cel.contact_id, COALESCE(cel.event_id, 0), COALESCE(cel.session_id, 0)
           FROM contact_event_links cel
           JOIN contacts c ON c.id = cel.contact_id
           WHERE ${contactWhere.join(' AND ')} AND ${linkConditions.join(' AND ')}
         )`
      : `SELECT COUNT(*) as c FROM contact_event_links cel JOIN contacts c ON c.id = cel.contact_id WHERE ${contactWhere.join(' AND ')}`;

    const filteredRecordCount = (db.prepare(recordCountSql).get(...params) as { c: number }).c;

    const contacts: ContactRecord[] = rows.map((r) => {
      const evs = eventsByContact.get(Number(r.id)) || [];
      return {
        ...r,
        records_count: Math.max(1, evs.length),
        events: evs,
      };
    });

    return {
      contacts,
      totalCount: totalUnique,
      uniqueMobileCount: totalUnique,
      filteredRecordCount: hasLinkScope ? filteredRecordCount : Math.max(totalUnique, filteredRecordCount),
      deduplicated: true,
    };
  }

  // Non-deduplicated mode: 1 row per unique contact + event + session record
  const joinType = hasLinkScope ? 'INNER JOIN' : 'LEFT JOIN';
  const whereParts = [...contactWhere, ...linkConditions];
  const whereSql = whereParts.join(' AND ');

  const groupedSql = `
    SELECT c.id, c.first_name, c.last_name, c.full_name, c.mobile, c.email,
           c.sms_consent, c.consent_source, c.consent_updated_at, c.source, c.notes, c.created_at, c.updated_at,
           cel.event_id, cel.session_id,
           MAX(cel.relation_type) as relation_type,
           COALESCE(e.title, MAX(cel.event_title_snapshot), '') as event_title,
           COALESCE(s.title, MAX(cel.session_title_snapshot), '') as session_title,
           COALESCE(s.jalali_date, MAX(cel.session_jalali_snapshot), '') as jalali_date
    FROM contacts c
    ${joinType} contact_event_links cel ON cel.contact_id = c.id
    LEFT JOIN events e ON e.id = cel.event_id
    LEFT JOIN event_sessions s ON s.id = cel.session_id
    WHERE ${whereSql}
    GROUP BY c.id, COALESCE(cel.event_id, 0), COALESCE(cel.session_id, 0)
  `;

  const totalCount = (db.prepare(`SELECT COUNT(*) as c FROM (${groupedSql})`).get(...params) as { c: number }).c;
  const uniqueMobileCount = (
    db.prepare(`SELECT COUNT(DISTINCT mobile) as c FROM (${groupedSql})`).get(...params) as { c: number }
  ).c;

  const rows = db
    .prepare(`${groupedSql} ORDER BY c.id DESC, cel.event_id DESC, cel.session_id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as any[];

  const contacts: ContactRecord[] = rows.map((r) => ({
    ...r,
    records_count: 1,
    events: r.event_id || r.event_title
      ? [
          {
            event_id: r.event_id || null,
            event_title: r.event_title || '',
            session_id: r.session_id || null,
            session_title: r.session_title || '',
            jalali_date: r.jalali_date || '',
            relation_type: r.relation_type || 'purchase',
          },
        ]
      : [],
  }));

  return {
    contacts,
    totalCount,
    uniqueMobileCount,
    filteredRecordCount: totalCount,
    deduplicated: false,
  };
}

export interface ContactExportRow {
  rowIndex: number;
  firstName: string;
  lastName: string;
  mobile: string;
  eventTitle: string;
  sessionTitle: string;
  sessionDate: string;
}

export function queryContactsForExport(
  filters: ContactsQueryFilters,
  mode: 'unique_numbers' | 'with_records'
): ContactExportRow[] {
  if (mode === 'unique_numbers') {
    const res = queryContacts({ ...filters, deduplicate: true, limit: 100000, offset: 0 });
    return res.contacts.map((c, idx) => {
      const eventTitles = Array.from(new Set(c.events.map((e) => e.event_title).filter(Boolean)));
      const sessionTitles = Array.from(new Set(c.events.map((e) => e.session_title).filter(Boolean)));
      const sessionDates = Array.from(new Set(c.events.map((e) => e.jalali_date).filter(Boolean)));
      const parts = splitNameParts(c.full_name, c.first_name, c.last_name);
      return {
        rowIndex: idx + 1,
        firstName: parts.firstName,
        lastName: parts.lastName,
        mobile: c.mobile,
        eventTitle: eventTitles.join('، '),
        sessionTitle: sessionTitles.join('، '),
        sessionDate: sessionDates.join('، '),
      };
    });
  }

  const res = queryContacts({ ...filters, deduplicate: false, limit: 100000, offset: 0 });
  return res.contacts.map((c, idx) => {
    const parts = splitNameParts(c.full_name, c.first_name, c.last_name);
    return {
      rowIndex: idx + 1,
      firstName: parts.firstName,
      lastName: parts.lastName,
      mobile: c.mobile,
      eventTitle: c.event_title || '',
      sessionTitle: c.session_title || '',
      sessionDate: c.jalali_date || '',
    };
  });
}

export function createManualContact(
  payload: {
    first_name?: string;
    last_name?: string;
    full_name?: string;
    mobile: string;
    email?: string;
    sms_consent?: boolean;
    notes?: string;
    event_id?: number | null;
    session_id?: number | null;
  },
  actor: { id: number; full_name: string },
  ip = ''
) {
  const mobile = normalizeIranMobile(String(payload.mobile || ''));
  if (!mobile || isSyntheticPlaceholderMobile(mobile)) {
    throw Object.assign(new Error('شماره موبایل معتبر ایران (۱۱ رقم با ۰۹) الزامی است.'), { statusCode: 400 });
  }
  const { firstName, lastName, fullName } = splitNameParts(payload.full_name, payload.first_name, payload.last_name);
  if (!firstName && !fullName) {
    throw Object.assign(new Error('نام مخاطب الزامی است.'), { statusCode: 400 });
  }

  const existing = db.prepare(`SELECT id, deleted_at FROM contacts WHERE mobile = ?`).get(mobile) as
    | { id: number; deleted_at: string | null }
    | undefined;

  let contactId: number;
  if (existing && !existing.deleted_at) {
    throw Object.assign(new Error('این شماره موبایل قبلاً در بانک مخاطبان ثبت شده است.'), { statusCode: 409 });
  } else if (existing && existing.deleted_at) {
    db.prepare(
      `UPDATE contacts
       SET first_name = ?, last_name = ?, full_name = ?, email = ?,
           sms_consent = ?, consent_source = 'manual_restore', consent_updated_at = datetime('now'),
           notes = ?, deleted_at = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      firstName,
      lastName,
      fullName,
      String(payload.email || '').trim(),
      payload.sms_consent === false ? 0 : 1,
      String(payload.notes || '').trim(),
      existing.id
    );
    contactId = existing.id;
  } else {
    const ins = db
      .prepare(
        `INSERT INTO contacts (
          first_name, last_name, full_name, mobile, email, sms_consent, consent_source, source, notes
        ) VALUES (?, ?, ?, ?, ?, ?, 'manual', 'manual', ?)`
      )
      .run(
        firstName,
        lastName,
        fullName,
        mobile,
        String(payload.email || '').trim(),
        payload.sms_consent === false ? 0 : 1,
        String(payload.notes || '').trim()
      );
    contactId = Number(ins.lastInsertRowid);
  }

  if (payload.event_id || payload.session_id) {
    upsertContactAndLink({
      mobile,
      firstName,
      lastName,
      fullName,
      eventId: payload.event_id || null,
      sessionId: payload.session_id || null,
      relationType: 'manual',
    });
  }

  writeAuditLog(actor.id, actor.full_name, 'contact_created', 'contact', contactId, { mobile, fullName }, ip);
  return db.prepare(`SELECT * FROM contacts WHERE id = ?`).get(contactId);
}

export function updateManualContact(
  id: number,
  payload: {
    first_name?: string;
    last_name?: string;
    full_name?: string;
    mobile?: string;
    email?: string;
    sms_consent?: boolean;
    notes?: string;
    event_id?: number | null;
    session_id?: number | null;
  },
  actor: { id: number; full_name: string },
  ip = ''
) {
  const current = db.prepare(`SELECT * FROM contacts WHERE id = ? AND deleted_at IS NULL`).get(id) as any;
  if (!current) {
    throw Object.assign(new Error('مخاطب موردنظر یافت نشد.'), { statusCode: 404 });
  }

  const nextMobile = payload.mobile !== undefined ? normalizeIranMobile(String(payload.mobile)) : current.mobile;
  if (!nextMobile || isSyntheticPlaceholderMobile(nextMobile)) {
    throw Object.assign(new Error('شماره موبایل معتبر ایران الزامی است.'), { statusCode: 400 });
  }
  if (nextMobile !== current.mobile) {
    const dup = db.prepare(`SELECT id FROM contacts WHERE mobile = ? AND id != ?`).get(nextMobile, id);
    if (dup) {
      throw Object.assign(new Error('شماره موبایل جدید قبلاً برای مخاطب دیگری ثبت شده است.'), { statusCode: 409 });
    }
  }

  const parts = splitNameParts(
    payload.full_name,
    payload.first_name !== undefined ? payload.first_name : current.first_name,
    payload.last_name !== undefined ? payload.last_name : current.last_name
  );
  const nextEmail = payload.email !== undefined ? String(payload.email || '').trim() : current.email;
  const nextConsent = payload.sms_consent !== undefined ? (payload.sms_consent ? 1 : 0) : current.sms_consent;
  const nextNotes = payload.notes !== undefined ? String(payload.notes || '').trim() : current.notes;

  db.prepare(
    `UPDATE contacts
     SET first_name = ?, last_name = ?, full_name = ?, mobile = ?, email = ?,
         sms_consent = ?,
         consent_updated_at = CASE WHEN ? != sms_consent THEN datetime('now') ELSE consent_updated_at END,
         notes = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(parts.firstName, parts.lastName, parts.fullName, nextMobile, nextEmail, nextConsent, nextConsent, nextNotes, id);

  if (payload.event_id || payload.session_id) {
    upsertContactAndLink({
      mobile: nextMobile,
      firstName: parts.firstName,
      lastName: parts.lastName,
      fullName: parts.fullName,
      eventId: payload.event_id || null,
      sessionId: payload.session_id || null,
      relationType: 'manual',
    });
  }

  writeAuditLog(actor.id, actor.full_name, 'contact_updated', 'contact', id, { mobile: nextMobile, fullName: parts.fullName }, ip);
  return db.prepare(`SELECT * FROM contacts WHERE id = ?`).get(id);
}

export function softDeleteContact(id: number, actor: { id: number; full_name: string }, ip = '') {
  const current = db.prepare(`SELECT id, mobile, full_name FROM contacts WHERE id = ? AND deleted_at IS NULL`).get(id) as any;
  if (!current) {
    throw Object.assign(new Error('مخاطب موردنظر یافت نشد.'), { statusCode: 404 });
  }
  // Soft delete preserves all historical orders, tickets, and contact_event_links untouched!
  db.prepare(`UPDATE contacts SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(id);
  writeAuditLog(actor.id, actor.full_name, 'contact_deleted', 'contact', id, { mobile: current.mobile, fullName: current.full_name }, ip);
  return { ok: true };
}
