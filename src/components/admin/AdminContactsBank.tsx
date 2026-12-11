import {
  CheckSquare,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, getAuthToken } from '../../lib/api';
import type { ContactRecord, EventItem } from '../../types/tikama';

interface AdminContactsBankProps {
  events: EventItem[];
}

export const AdminContactsBank: React.FC<AdminContactsBankProps> = ({ events }) => {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [uniqueMobileCount, setUniqueMobileCount] = useState(0);
  const [filteredRecordCount, setFilteredRecordCount] = useState(0);
  const [loading, setLoading] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedEventIds, setSelectedEventIds] = useState<number[]>([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState<number[]>([]);
  const [deduplicate, setDeduplicate] = useState(true);
  const [consentOnly, setConsentOnly] = useState(false);

  // Feedback
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [syncing, setSyncing] = useState(false);

  // Add / Edit Contact Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    mobile: '',
    email: '',
    sms_consent: true,
    notes: '',
    event_id: 0,
    session_id: 0,
  });
  const [savingForm, setSavingForm] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<ContactRecord | null>(null);

  // Excel Export Modal
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'current_filter' | 'all_site'>('current_filter');
  const [exportMode, setExportMode] = useState<'unique_numbers' | 'with_records'>('unique_numbers');
  const [exporting, setExporting] = useState(false);

  // Available sessions from selected events
  const availableSessions = useMemo(() => {
    if (selectedEventIds.length === 0) return [];
    const out: { id: number; title: string; jalali_date: string; start_time: string; eventTitle: string }[] = [];
    for (const ev of events) {
      if (!selectedEventIds.includes(ev.id)) continue;
      for (const s of ev.sessions || []) {
        out.push({
          id: s.id,
          title: s.title,
          jalali_date: s.jalali_date,
          start_time: s.start_time,
          eventTitle: ev.title,
        });
      }
    }
    return out;
  }, [events, selectedEventIds]);

  const modalEventSessions = useMemo(() => {
    if (!form.event_id) return [];
    const ev = events.find((e) => e.id === Number(form.event_id));
    return ev?.sessions || [];
  }, [events, form.event_id]);

  // Prune orphan session IDs if event selection changes
  useEffect(() => {
    const validIds = new Set(availableSessions.map((s) => s.id));
    setSelectedSessionIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [availableSessions]);

  async function loadContacts() {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (selectedEventIds.length > 0) qs.set('eventIds', selectedEventIds.join(','));
      if (selectedSessionIds.length > 0) qs.set('sessionIds', selectedSessionIds.join(','));
      qs.set('deduplicate', deduplicate ? 'true' : 'false');
      if (consentOnly) qs.set('consentOnly', 'true');
      qs.set('limit', '300');

      const res = await apiRequest<{
        contacts: ContactRecord[];
        totalCount: number;
        uniqueMobileCount: number;
        filteredRecordCount: number;
      }>(`/api/admin/contacts?${qs.toString()}`);

      setContacts(res.contacts || []);
      setTotalCount(Number(res.totalCount || 0));
      setUniqueMobileCount(Number(res.uniqueMobileCount || 0));
      setFilteredRecordCount(Number(res.filteredRecordCount || 0));
    } catch (e: any) {
      setErr(e?.message || 'خطا در بارگذاری بانک مخاطبان');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      loadContacts();
    }, 150);
    return () => clearTimeout(timer);
  }, [search, selectedEventIds, selectedSessionIds, deduplicate, consentOnly]);

  function toggleEventSelection(evId: number) {
    setSelectedEventIds((prev) => (prev.includes(evId) ? prev.filter((id) => id !== evId) : [...prev, evId]));
  }

  function toggleSessionSelection(sessId: number) {
    setSelectedSessionIds((prev) => (prev.includes(sessId) ? prev.filter((id) => id !== sessId) : [...prev, sessId]));
  }

  function openAddModal() {
    setEditingId(null);
    setForm({
      first_name: '',
      last_name: '',
      mobile: '',
      email: '',
      sms_consent: true,
      notes: '',
      event_id: selectedEventIds.length === 1 ? selectedEventIds[0] : 0,
      session_id: selectedSessionIds.length === 1 ? selectedSessionIds[0] : 0,
    });
    setModalOpen(true);
  }

  function openEditModal(c: ContactRecord) {
    setEditingId(c.id);
    setForm({
      first_name: c.first_name || '',
      last_name: c.last_name || '',
      mobile: c.mobile || '',
      email: c.email || '',
      sms_consent: Number(c.sms_consent) === 1,
      notes: c.notes || '',
      event_id: 0,
      session_id: 0,
    });
    setModalOpen(true);
  }

  async function handleSaveContact(e: React.FormEvent) {
    e.preventDefault();
    setSavingForm(true);
    setErr('');
    setMsg('');
    try {
      const payload = {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        full_name: `${form.first_name.trim()} ${form.last_name.trim()}`.trim(),
        mobile: form.mobile.trim(),
        email: form.email.trim(),
        sms_consent: form.sms_consent,
        notes: form.notes.trim(),
        event_id: form.event_id || null,
        session_id: form.session_id || null,
      };
      if (editingId) {
        await apiRequest(`/api/admin/contacts/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg('اطلاعات مخاطب با موفقیت به‌روزرسانی شد.');
      } else {
        await apiRequest('/api/admin/contacts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg('مخاطب جدید به بانک مخاطبان اضافه شد.');
      }
      setModalOpen(false);
      await loadContacts();
    } catch (e: any) {
      setErr(e?.message || 'خطا در ذخیره اطلاعات مخاطب');
    } finally {
      setSavingForm(false);
    }
  }

  async function handleSoftDelete() {
    if (!deleteTarget) return;
    setErr('');
    setMsg('');
    try {
      await apiRequest(`/api/admin/contacts/${deleteTarget.id}`, { method: 'DELETE' });
      setMsg(`مخاطب «${deleteTarget.full_name || deleteTarget.mobile}» از بانک مخاطبان حذف شد (سوابق سفارش‌ها و بلیت‌ها دست‌نخورده باقی ماند).`);
      setDeleteTarget(null);
      await loadContacts();
    } catch (e: any) {
      setErr(e?.message || 'خطا در حذف مخاطب');
    }
  }

  async function handleSyncDatabase() {
    setSyncing(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiRequest<{ syncedOrders: number; syncedTickets: number; syncedUsers: number }>('/api/admin/contacts/sync', {
        method: 'POST',
      });
      setMsg(
        `همگام‌سازی کامل شد: ${formatNumberFa(res.syncedOrders)} سفارش، ${formatNumberFa(res.syncedTickets)} بلیت و ${formatNumberFa(res.syncedUsers)} حساب کاربری بررسی و بدون تکرار ثبت شدند.`
      );
      await loadContacts();
    } catch (e: any) {
      setErr(e?.message || 'خطا در همگام‌سازی مخاطبان');
    } finally {
      setSyncing(false);
    }
  }

  async function handleDownloadXlsx() {
    setExporting(true);
    setErr('');
    try {
      const qs = new URLSearchParams();
      qs.set('mode', exportMode);
      if (exportScope === 'current_filter') {
        if (search.trim()) qs.set('search', search.trim());
        if (selectedEventIds.length > 0) qs.set('eventIds', selectedEventIds.join(','));
        if (selectedSessionIds.length > 0) qs.set('sessionIds', selectedSessionIds.join(','));
        if (consentOnly) qs.set('consentOnly', 'true');
      }

      const token = getAuthToken();
      const res = await fetch(`/api/admin/contacts/export.xlsx?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'خطا در تولید فایل اکسل');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tikama-contacts-${exportMode === 'unique_numbers' ? 'unique' : 'records'}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      setExportModalOpen(false);
      setMsg('فایل اکسل (.xlsx) مخاطبان با پشتیبانی کامل زبان فارسی دانلود شد.');
    } catch (e: any) {
      setErr(e?.message || 'خطا در دانلود فایل اکسل');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[var(--tikama-primary)]" />
            <span>بانک مخاطبان تیکاما</span>
          </h2>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            ذخیره‌سازی یکپارچه خریداران، مهمان‌ها و بلیت‌های نمایندگی بدون تکرار شماره + فیلتر چندسانسه و خروجی اکسل واقعی (.xlsx)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncDatabase}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>همگام‌سازی از سفارش‌ها و بلیت‌ها</span>
          </button>

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 font-bold hover:bg-emerald-600/20 transition cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>خروجی اکسل (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            style={{ backgroundColor: 'var(--tikama-button)' }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white font-bold cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>افزودن مخاطب</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold">
          {err}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
          <div className="text-slate-500 dark:text-slate-400">تعداد شماره‌های یکتای فیلترشده</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 font-data tabular-nums">
            {formatNumberFa(uniqueMobileCount)}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
          <div className="text-slate-500 dark:text-slate-400">مجموع رکوردهای رویداد / سانس</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 font-data tabular-nums">
            {formatNumberFa(filteredRecordCount)}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
          <div className="text-slate-500 dark:text-slate-400">حالت نمایش فعلی</div>
          <div className="text-sm font-bold text-[var(--tikama-primary)] mt-2">
            {deduplicate
              ? `فهرست شماره‌های یکتا (${formatNumberFa(totalCount)} مخاطب)`
              : `تفکیک سابقه رویداد و سانس (${formatNumberFa(totalCount)} ردیف)`}
          </div>
        </div>
      </div>

      {/* Filter & Multi-Event / Dynamic Session Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی نام، نام خانوادگی یا شماره موبایل..."
              className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white outline-none focus:border-[var(--tikama-primary)]"
            />
          </div>

          <div className="lg:col-span-7 flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deduplicate}
                onChange={(e) => setDeduplicate(e.target.checked)}
              />
              <span>حذف شماره‌های تکراری (نمایش یکتا)</span>
            </label>

            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={consentOnly}
                onChange={(e) => setConsentOnly(e.target.checked)}
              />
              <span>فقط دارای اجازه دریافت پیامک</span>
            </label>

            {(selectedEventIds.length > 0 || selectedSessionIds.length > 0 || search.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedEventIds([]);
                  setSelectedSessionIds([]);
                }}
                className="text-rose-600 dark:text-rose-400 font-bold hover:underline cursor-pointer"
              >
                پاک‌سازی فیلترها
              </button>
            )}
          </div>
        </div>

        {/* Multi-Event Selector */}
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-700 dark:text-slate-200">فیلتر بر اساس رویداد (تکی یا چندتایی):</span>
            <span className="text-[11px] text-slate-400">
              {selectedEventIds.length === 0 ? 'همه رویدادها' : `${formatNumberFa(selectedEventIds.length)} رویداد انتخاب‌شده`}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-36 overflow-y-auto pr-1">
            {events.map((ev) => {
              const checked = selectedEventIds.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition ${
                    checked
                      ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-slate-900 dark:text-white font-bold'
                      : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B14] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <input type="checkbox" checked={checked} onChange={() => toggleEventSelection(ev.id)} />
                  <span className="truncate">{ev.title}</span>
                </label>
              );
            })}
            {events.length === 0 && <div className="text-slate-400">رویدادی ثبت نشده است.</div>}
          </div>
        </div>

        {/* Dynamic Multi-Session Checkboxes for Selected Event(s) */}
        {availableSessions.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-[var(--tikama-primary)]" />
                <span>فیلتر سانس‌های رویداد انتخاب‌شده (یک یا چند سانس):</span>
              </span>
              {selectedSessionIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSessionIds([])}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  نمایش همه سانس‌ها
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
              {availableSessions.map((s) => {
                const checked = selectedSessionIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer transition ${
                      checked
                        ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-slate-900 dark:text-white font-bold'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090B14] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input type="checkbox" checked={checked} onChange={() => toggleSessionSelection(s.id)} />
                      <span className="truncate">{s.title}</span>
                    </span>
                    <span className="font-data text-[11px] text-slate-400 shrink-0" dir="ltr">
                      {s.jalali_date} {s.start_time}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Contacts Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
        <table className="w-full text-right">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="p-3.5 w-14">ردیف</th>
              <th className="p-3.5">نام و نام خانوادگی</th>
              <th className="p-3.5">شماره موبایل</th>
              <th className="p-3.5">رویدادها و سانس‌های مرتبط</th>
              <th className="p-3.5">اجازه پیامک</th>
              <th className="p-3.5">منبع / ثبت</th>
              <th className="p-3.5">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {loading && contacts.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-400">
                  در حال بارگذاری مخاطبان...
                </td>
              </tr>
            )}
            {!loading && contacts.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-400">
                  مخاطبی با فیلترهای فعلی یافت نشد.
                </td>
              </tr>
            )}
            {contacts.map((c, idx) => (
              <tr key={`${c.id}-${c.event_id || 0}-${c.session_id || 0}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                <td className="p-3.5 font-data tabular-nums text-slate-400">{formatNumberFa(idx + 1)}</td>
                <td className="p-3.5">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {c.full_name || `${c.first_name} ${c.last_name}`.trim() || 'بدون نام'}
                  </div>
                  {c.email && <div className="text-[11px] text-slate-400 font-data">{c.email}</div>}
                  {c.notes && <div className="text-[11px] text-slate-500 mt-0.5">{c.notes}</div>}
                </td>
                <td className="p-3.5 font-data tabular-nums font-bold text-slate-900 dark:text-white" dir="ltr">
                  {c.mobile}
                </td>
                <td className="p-3.5">
                  {c.events && c.events.length > 0 ? (
                    <div className="space-y-1 max-w-md">
                      {c.events.slice(0, 3).map((ev, eIdx) => (
                        <div key={eIdx} className="text-[11px] text-slate-600 dark:text-slate-300 border-r-2 border-[var(--tikama-primary)] pr-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{ev.event_title || 'رویداد'}</span>
                          {ev.session_title && <span className="text-slate-500"> · {ev.session_title}</span>}
                          {ev.jalali_date && <span className="text-slate-400 font-data"> ({ev.jalali_date})</span>}
                        </div>
                      ))}
                      {c.events.length > 3 && (
                        <div className="text-[11px] text-[var(--tikama-primary)] font-semibold">
                          + {formatNumberFa(c.events.length - 3)} سابقه دیگر
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">مخاطب عمومی (بدون رویداد متصل)</span>
                  )}
                </td>
                <td className="p-3.5">
                  <span
                    className={`inline-block pr-2 border-r-2 font-semibold ${
                      Number(c.sms_consent) === 1
                        ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : 'border-rose-500 text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {Number(c.sms_consent) === 1 ? 'مجاز به ارسال' : 'لغو اشتراک'}
                  </span>
                </td>
                <td className="p-3.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <div>{c.source === 'manual' ? 'ثبت دستی' : c.source === 'guest_ticket' ? 'بلیت مهمان' : c.source === 'rep_sale' ? 'نماینده فروش' : 'خرید بلیت'}</div>
                  <div className="font-data text-slate-400">{formatJalaliFromIso(c.created_at)}</div>
                </td>
                <td className="p-3.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/10 font-semibold cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>ویرایش</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف</span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Contact Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {editingId ? 'ویرایش اطلاعات مخاطب' : 'افزودن مخاطب جدید به بانک'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveContact} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">نام *</label>
                  <input
                    required
                    value={form.first_name}
                    onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  />
                </div>
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">نام خانوادگی</label>
                  <input
                    value={form.last_name}
                    onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">شماره موبایل *</label>
                  <input
                    required
                    dir="ltr"
                    placeholder="09123456789"
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">ایمیل (اختیاری)</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">اتصال به رویداد (اختیاری)</label>
                  <select
                    value={form.event_id}
                    onChange={(e) => setForm({ ...form, event_id: Number(e.target.value), session_id: 0 })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                  >
                    <option value={0}>بدون اتصال جدید</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">اتصال به سانس (اختیاری)</label>
                  <select
                    disabled={!form.event_id}
                    value={form.session_id}
                    onChange={(e) => setForm({ ...form, session_id: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 disabled:opacity-50"
                  >
                    <option value={0}>کل رویداد</option>
                    {modalEventSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.jalali_date})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block mb-1 font-bold text-slate-700 dark:text-slate-300">یادداشت</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10"
                />
              </div>

              <label className="flex items-center gap-2 pt-1 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.sms_consent}
                  onChange={(e) => setForm({ ...form, sms_consent: e.target.checked })}
                />
                <span>مخاطب مجاز به دریافت پیامک اطلاع‌رسانی و رویدادها باشد</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 font-semibold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  style={{ backgroundColor: 'var(--tikama-button)' }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingForm ? 'در حال ذخیره...' : editingId ? 'ذخیره تغییرات' : 'ثبت مخاطب'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Soft Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">تایید حذف مخاطب</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-6">
              آیا از حذف مخاطب «{deleteTarget.full_name || deleteTarget.mobile}» ({deleteTarget.mobile}) از بانک مخاطبان اطمینان دارید؟
              <br />
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                توجه: هیچ سفارش، پرداخت یا بلیت صادرشده‌ای در سیستم حذف نخواهد شد.
              </span>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleSoftDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold cursor-pointer"
              >
                حذف از بانک مخاطبان
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel (.xlsx) Export Modal */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
                <span>خروجی واقعی اکسل (.xlsx)</span>
              </h3>
              <button type="button" onClick={() => setExportModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="font-bold text-slate-900 dark:text-white mb-2">۱. محدوده مخاطبان خروجی:</div>
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 cursor-pointer">
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'current_filter'}
                      onChange={() => setExportScope('current_filter')}
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">محدوده فیلترشده فعلی</div>
                      <div className="text-[11px] text-slate-500">
                        {selectedEventIds.length === 0
                          ? 'مطابق جست‌وجوی فعلی در کل سایت'
                          : `${formatNumberFa(selectedEventIds.length)} رویداد و ${selectedSessionIds.length > 0 ? `${formatNumberFa(selectedSessionIds.length)} سانس انتخاب‌شده` : 'همه سانس‌های رویداد'}`}
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 cursor-pointer">
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'all_site'}
                      onChange={() => setExportScope('all_site')}
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">کل مخاطبان سایت (بدون فیلتر)</div>
                      <div className="text-[11px] text-slate-500">خروجی از تمام مخاطبان ثبت‌شده در پایگاه داده</div>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <div className="font-bold text-slate-900 dark:text-white mb-2">۲. نحوه چیدمان ردیف‌ها:</div>
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 cursor-pointer">
                    <input
                      type="radio"
                      name="exportMode"
                      checked={exportMode === 'unique_numbers'}
                      onChange={() => setExportMode('unique_numbers')}
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">حالت اول: فقط شماره‌های یکتا (پیشنهادی)</div>
                      <div className="text-[11px] text-slate-500">هر شماره موبایل دقیقاً یک ردیف در فایل اکسل دارد و شماره‌های تکراری حذف می‌شوند.</div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-white/10 cursor-pointer">
                    <input
                      type="radio"
                      name="exportMode"
                      checked={exportMode === 'with_records'}
                      onChange={() => setExportMode('with_records')}
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">حالت دوم: با تفکیک سوابق رویداد و سانس</div>
                      <div className="text-[11px] text-slate-500">اگر یک مخاطب در چند رویداد یا سانس شرکت کرده باشد، برای هر سابقه یک ردیف جداگانه ثبت می‌شود.</div>
                    </div>
                  </label>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-[11px] text-slate-500">
                ستون‌های فایل اکسل: ردیف، نام، نام خانوادگی، شماره موبایل، نام رویداد، عنوان سانس، تاریخ سانس (با پشتیبانی کامل از حروف فارسی UTF-8 و چیدمان راست‌به‌چپ در Microsoft Excel).
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleDownloadXlsx}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{exporting ? 'در حال ساخت فایل...' : 'دانلود فایل .xlsx'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
