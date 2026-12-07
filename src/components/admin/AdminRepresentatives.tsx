import { AlertTriangle, CheckCircle2, Edit3, KeyRound, Shield, Trash2, UserPlus, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman } from '../../lib/api';
import type { EventItem } from '../../types/tikama';

interface AdminRepresentativesProps {
  events: EventItem[];
}

export const AdminRepresentatives: React.FC<AdminRepresentativesProps> = ({ events }) => {
  const [reps, setReps] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [allPerms, setAllPerms] = useState<{ key: string; label: string; group: string }[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Create Rep Form (STRICTLY 3 sections: username, password, permissions)
  const [form, setForm] = useState({
    username: '',
    password: '',
    permission_group_id: 1,
    custom_permissions: [] as string[],
    allowed_event_ids: [] as number[],
  });

  // Edit Rep Modal State
  const [editingRep, setEditingRep] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({
    username: '',
    password: '',
    permission_group_id: 1,
    is_active: true,
    custom_permissions: [] as string[],
    allowed_event_ids: [] as number[],
  });

  // Soft-Delete Confirmation Modal State
  const [deletingRep, setDeletingRep] = useState<any | null>(null);

  // Create Permission Group Form
  const [groupName, setGroupName] = useState('');
  const [groupPerms, setGroupPerms] = useState<string[]>([
    'view_selected_events',
    'rep_issue_ticket',
    'rep_view_tickets',
    'rep_check_in',
  ]);

  async function load() {
    const res = await apiRequest<any>('/api/admin/representatives');
    setReps(res.reps || []);
    setGroups(res.groups || []);
    setAllPerms(res.allPermissions || []);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleCreateRep(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      await apiRequest('/api/admin/representatives', {
        method: 'POST',
        body: JSON.stringify({
          username: form.username.trim(),
          password: form.password,
          permission_group_id: form.permission_group_id || null,
          custom_permissions: form.custom_permissions,
          allowed_event_ids: form.allowed_event_ids,
        }),
      });
      setMsg(`نماینده فروش «${form.username.trim()}» با موفقیت ایجاد شد.`);
      setForm({
        username: '',
        password: '',
        permission_group_id: groups[0]?.id || 1,
        custom_permissions: [],
        allowed_event_ids: [],
      });
      await load();
    } catch (e: any) {
      setErr(e.message || 'خطا در ایجاد نماینده');
    } finally {
      setBusy(false);
    }
  }

  function openEditModal(r: any) {
    let customPerms: string[] = [];
    let allowedEvents: number[] = [];
    try {
      customPerms = JSON.parse(r.custom_permissions_json || '[]');
    } catch {
      customPerms = [];
    }
    try {
      allowedEvents = JSON.parse(r.allowed_event_ids_json || '[]');
    } catch {
      allowedEvents = [];
    }
    setEditingRep(r);
    setEditForm({
      username: r.username || r.full_name || '',
      password: '',
      permission_group_id: Number(r.permission_group_id || 0),
      is_active: Boolean(r.is_active),
      custom_permissions: Array.isArray(customPerms) ? customPerms : [],
      allowed_event_ids: Array.isArray(allowedEvents) ? allowedEvents : [],
    });
    setMsg('');
    setErr('');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRep) return;
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      await apiRequest(`/api/admin/representatives/${editingRep.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          username: editForm.username.trim(),
          password: editForm.password ? editForm.password : undefined,
          permission_group_id: editForm.permission_group_id || null,
          is_active: editForm.is_active ? 1 : 0,
          custom_permissions: editForm.custom_permissions,
          allowed_event_ids: editForm.allowed_event_ids,
        }),
      });
      setMsg('اطلاعات نماینده با موفقیت ویرایش شد (سوابق تاریخی فروش بدون تغییر حفظ شدند).');
      setEditingRep(null);
      await load();
    } catch (e: any) {
      setErr(e.message || 'خطا در ذخیره ویرایش نماینده');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRepActive(rep: any) {
    setMsg('');
    setErr('');
    try {
      await apiRequest(`/api/admin/representatives/${rep.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: rep.is_active ? 0 : 1 }),
      });
      setMsg(rep.is_active ? `حساب نماینده «${rep.username}» غیرفعال شد.` : `حساب نماینده «${rep.username}» مجدداً فعال شد.`);
      await load();
    } catch (e: any) {
      setErr(e.message || 'خطا در تغییر وضعیت نماینده');
    }
  }

  async function confirmDeleteRep() {
    if (!deletingRep) return;
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<{ message?: string }>(`/api/admin/representatives/${deletingRep.id}`, {
        method: 'DELETE',
      });
      setMsg(res.message || 'حساب نماینده حذف و دسترسی ورود فوراً قطع شد.');
      setDeletingRep(null);
      await load();
    } catch (e: any) {
      setErr(e.message || 'خطا در حذف نماینده');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return;
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/permission-groups', {
        method: 'POST',
        body: JSON.stringify({ name: groupName.trim(), permissions: groupPerms }),
      });
      setGroupName('');
      setMsg('گروه دسترسی جدید ایجاد شد.');
      await load();
    } catch (e: any) {
      setErr(e.message || 'خطا در ساخت گروه دسترسی');
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-[#0E1320] dark:text-[#F4F6FA]">مدیریت نمایندگان فروش و سطح دسترسی (RBAC)</h2>
        <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-1">
          ساخت سریع نماینده فقط با نام کاربری، رمز عبور و مجوزها؛ ویرایش کامل و حذف ایمن بدون آسیب به سوابق فروش و بلیت‌ها
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Representatives Table (Zero Commission Columns) */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620]">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-slate-200 dark:border-white/10 text-[#5A6478] dark:text-[#8F99AD]">
            <tr>
              <th className="p-3.5">نام کاربری نماینده</th>
              <th className="p-3.5">گروه دسترسی</th>
              <th className="p-3.5">بلیت‌های صادرشده</th>
              <th className="p-3.5">گزارش فروش ثبت‌شده</th>
              <th className="p-3.5">تاریخ ایجاد</th>
              <th className="p-3.5">وضعیت</th>
              <th className="p-3.5">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {reps.map((r) => (
              <tr key={r.id}>
                <td className="p-3.5">
                  <div className="font-bold font-data text-[#0E1320] dark:text-white">{r.username || r.full_name}</div>
                  <div className="font-data text-[11px] text-slate-400">شناسه #{r.id} · {r.rep_code}</div>
                </td>
                <td className="p-3.5 text-[#0E1320] dark:text-slate-200">{r.group_name || 'اختصاصی'}</td>
                <td className="p-3.5 tabular-nums font-semibold text-[#0E1320] dark:text-white">
                  {formatNumberFa(r.tickets_issued_count || 0)} بلیت
                </td>
                <td className="p-3.5 tabular-nums font-semibold text-[#0E1320] dark:text-white">
                  {formatToman(r.total_sales || 0)}
                </td>
                <td className="p-3.5 text-[#5A6478] dark:text-[#8F99AD] tabular-nums">{formatJalaliFromIso(r.started_at)}</td>
                <td className="p-3.5">
                  <span
                    className={`inline-flex px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      r.is_active
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {r.is_active ? 'فعال' : 'غیرفعال'}
                  </span>
                </td>
                <td className="p-3.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(r)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#3B6BFF]/10 text-[#3B6BFF] hover:bg-[#3B6BFF]/20 font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>ویرایش</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleRepActive(r)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 text-[#0E1320] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                    >
                      {r.is_active ? 'غیرفعال' : 'فعال‌سازی'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingRep(r)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {reps.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-[#5A6478] dark:text-[#8F99AD]">
                  هنوز نماینده فروشی تعریف نشده است. از فرم زیر اولین نماینده را ایجاد کنید.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create Representative Form — STRICTLY 3 fields: Username, Password, Permissions */}
      <form onSubmit={handleCreateRep} className="p-6 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-5 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0E1320] dark:text-white">
          <UserPlus className="w-4 h-4 text-[#3B6BFF]" />
          <span>ساخت نماینده فروش جدید</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block font-semibold text-[#5A6478] dark:text-[#8F99AD]">۱. نام کاربری (نام نمایشی خودکار)</label>
            <input
              required
              minLength={3}
              dir="ltr"
              placeholder="مثلاً: tehran_rep01"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data text-[#0E1320] dark:text-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block font-semibold text-[#5A6478] dark:text-[#8F99AD]">۲. رمز عبور (حداقل ۶ کاراکتر)</label>
            <input
              required
              dir="ltr"
              type="password"
              minLength={6}
              placeholder="••••••••"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data text-[#0E1320] dark:text-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block font-semibold text-[#5A6478] dark:text-[#8F99AD]">۳. گروه مجوزها</label>
            <select
              value={form.permission_group_id}
              onChange={(e) => setForm({ ...form, permission_group_id: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
            >
              <option value={0}>فقط مجوزهای انتخابی زیر</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Granular Permissions */}
        <div className="space-y-2 pt-1">
          <div className="font-semibold text-[#0E1320] dark:text-slate-200">مجوزهای دسترسی</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {allPerms.map((p) => {
              const checked = form.custom_permissions.includes(p.key);
              return (
                <label
                  key={p.key}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 cursor-pointer text-[#0E1320] dark:text-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setForm({
                        ...form,
                        custom_permissions: checked
                          ? form.custom_permissions.filter((k) => k !== p.key)
                          : [...form.custom_permissions, p.key],
                      })
                    }
                  />
                  <span className="truncate">{p.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Allowed Events */}
        <div className="space-y-2">
          <div className="font-semibold text-[#0E1320] dark:text-slate-200">رویدادهای مجاز (در حالت مشاهده رویدادهای منتخب)</div>
          <div className="flex flex-wrap gap-2">
            {events.map((ev) => {
              const checked = form.allowed_event_ids.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 cursor-pointer text-[#0E1320] dark:text-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setForm({
                        ...form,
                        allowed_event_ids: checked
                          ? form.allowed_event_ids.filter((id) => id !== ev.id)
                          : [...form.allowed_event_ids, ev.id],
                      })
                    }
                  />
                  <span>{ev.title}</span>
                </label>
              );
            })}
            {events.length === 0 && <span className="text-slate-400">هنوز رویدادی ثبت نشده است.</span>}
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          style={{ backgroundColor: 'var(--tikama-button)' }}
          className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
        >
          {busy ? 'در حال ثبت...' : 'ایجاد نماینده فروش'}
        </button>
      </form>

      {/* Permission Groups Management */}
      <form onSubmit={handleCreateGroup} className="p-5 rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0E1320] dark:text-white">
          <Shield className="w-4 h-4 text-[#3B6BFF]" />
          <span>ساخت گروه دسترسی جدید (Permission Group)</span>
        </div>
        <input
          required
          value={groupName}
          onChange={(e) => setGroupName(e.target.value)}
          placeholder="مثلاً: اپراتور گیت و فروش"
          className="w-full max-w-md px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {allPerms.map((p) => (
            <label key={p.key} className="flex items-center gap-1.5 cursor-pointer text-[#0E1320] dark:text-slate-200">
              <input
                type="checkbox"
                checked={groupPerms.includes(p.key)}
                onChange={() =>
                  setGroupPerms((prev) => (prev.includes(p.key) ? prev.filter((k) => k !== p.key) : [...prev, p.key]))
                }
              />
              <span>{p.label}</span>
            </label>
          ))}
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white/10 text-white font-semibold cursor-pointer">
          ایجاد گروه دسترسی
        </button>
      </form>

      {/* Edit Representative Modal */}
      {editingRep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 space-y-5 max-h-[90vh] overflow-y-auto text-xs"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-base font-bold text-[#0E1320] dark:text-white">
                <KeyRound className="w-4 h-4 text-[#3B6BFF]" />
                <span>ویرایش حساب نماینده (#{editingRep.id})</span>
              </div>
              <button
                type="button"
                onClick={() => setEditingRep(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">نام کاربری جدید</label>
                <input
                  required
                  minLength={3}
                  dir="ltr"
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data text-[#0E1320] dark:text-white"
                />
                <p className="text-[11px] text-[#5A6478] dark:text-[#8F99AD]">
                  تغییر نام کاربری، نام ثبت‌شده در سوابق تاریخی فروش را تغییر نمی‌دهد.
                </p>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">رمز عبور جدید (اختیاری)</label>
                <input
                  type="password"
                  minLength={6}
                  dir="ltr"
                  placeholder="در صورت عدم نیاز خالی بگذارید"
                  value={editForm.password}
                  onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 font-data text-[#0E1320] dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#5A6478] dark:text-[#8F99AD]">گروه دسترسی</label>
                <select
                  value={editForm.permission_group_id}
                  onChange={(e) => setEditForm({ ...editForm, permission_group_id: Number(e.target.value) })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-[#0E1320] dark:text-white"
                >
                  <option value={0}>فقط مجوزهای اختصاصی</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  id="edit-rep-active"
                  type="checkbox"
                  checked={editForm.is_active}
                  onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                />
                <label htmlFor="edit-rep-active" className="font-semibold text-[#0E1320] dark:text-white cursor-pointer">
                  حساب نماینده فعال باشد
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[#0E1320] dark:text-slate-200">مجوزهای اختصاصی</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {allPerms.map((p) => {
                  const checked = editForm.custom_permissions.includes(p.key);
                  return (
                    <label key={p.key} className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditForm({
                            ...editForm,
                            custom_permissions: checked
                              ? editForm.custom_permissions.filter((k) => k !== p.key)
                              : [...editForm.custom_permissions, p.key],
                          })
                        }
                      />
                      <span className="truncate">{p.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[#0E1320] dark:text-slate-200">رویدادهای مجاز</div>
              <div className="flex flex-wrap gap-2">
                {events.map((ev) => {
                  const checked = editForm.allowed_event_ids.includes(ev.id);
                  return (
                    <label key={ev.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditForm({
                            ...editForm,
                            allowed_event_ids: checked
                              ? editForm.allowed_event_ids.filter((id) => id !== ev.id)
                              : [...editForm.allowed_event_ids, ev.id],
                          })
                        }
                      />
                      <span>{ev.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setEditingRep(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-[#3B6BFF] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Soft-Delete Confirmation Modal */}
      {deletingRep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121620] border border-rose-500/30 p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold">تأیید حذف نماینده فروش</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#5A6478] dark:text-[#8F99AD]">
              آیا از حذف حساب نماینده <strong className="font-data text-[#0E1320] dark:text-white">{deletingRep.username}</strong> مطمئن هستید؟
            </p>
            <ul className="text-[11px] space-y-1.5 text-[#5A6478] dark:text-[#8F99AD] bg-slate-50 dark:bg-[#090B10] p-3.5 rounded-xl border border-slate-200 dark:border-white/10">
              <li>• دسترسی ورود این نماینده بلافاصله قطع می‌شود.</li>
              <li>• تمام سفارش‌ها، بلیت‌های صادرشده، پرداخت‌ها و سوابق ورود بدون هیچ تغییری حفظ می‌شوند.</li>
              <li>• هیچ صندلی فروخته‌شده یا صادرشده‌ای آزاد نخواهد شد.</li>
            </ul>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingRep(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={confirmDeleteRep}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? 'در حال حذف...' : 'تأیید و حذف نماینده'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
