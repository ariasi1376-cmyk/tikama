import { CheckCircle2, Shield, UserPlus, Wallet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatNumberFa, formatToman } from '../../lib/api';
import type { EventItem } from '../../types/tikama';

interface AdminRepresentativesProps {
  events: EventItem[];
}

export const AdminRepresentatives: React.FC<AdminRepresentativesProps> = ({ events }) => {
  const [reps, setReps] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [allPerms, setAllPerms] = useState<{ key: string; label: string; group: string }[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Create Rep Form
  const [form, setForm] = useState({
    full_name: '',
    mobile: '',
    username: '',
    password: '',
    email: '',
    rep_code: '',
    permission_group_id: 1,
    commission_type: 'percent',
    commission_rate: 8,
    fixed_amount_toman: 25000,
    settlement_iban: '',
    settlement_bank: '',
    notes: '',
    custom_permissions: [] as string[],
    allowed_event_ids: [] as number[],
  });

  // Create Group Form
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
    setSettlements(res.settlements || []);
    setAllPerms(res.allPermissions || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreateRep(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/representatives', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setMsg('نماینده فروش جدید با سطح دسترسی اختصاصی RBAC ایجاد شد.');
      setForm({
        ...form,
        full_name: '',
        mobile: '',
        username: '',
        password: '',
        email: '',
        rep_code: '',
        custom_permissions: [],
        allowed_event_ids: [],
      });
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function toggleRepActive(rep: any) {
    await apiRequest(`/api/admin/representatives/${rep.id}`, {
      method: 'PUT',
      body: JSON.stringify({ is_active: rep.is_active ? 0 : 1 }),
    });
    load();
  }

  async function settleRep(repId: number) {
    setMsg('');
    setErr('');
    try {
      const res = await apiRequest<{ total: number }>(`/api/admin/representatives/${repId}/settle`, {
        method: 'POST',
        body: JSON.stringify({ note: 'تسویه حساب از پنل مدیریت تیکاما' }),
      });
      setMsg(`پورسانت به مبلغ ${formatToman(res.total)} با موفقیت تسویه و در دفتر مالی ثبت شد.`);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return;
    await apiRequest('/api/admin/permission-groups', {
      method: 'POST',
      body: JSON.stringify({ name: groupName, permissions: groupPerms }),
    });
    setGroupName('');
    setMsg('گروه دسترسی جدید ایجاد شد.');
    load();
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">نمایندگان فروش، RBAC و مدیریت پورسانت</h2>
        <p className="text-xs text-slate-500 mt-1">
          کنترل دسترسی سمت سرور، گروه‌های دسترسی قابل سفارشی‌سازی، پورسانت درصدی/ثابت/پلکانی و تسویه حساب مالی
        </p>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">{err}</div>}

      {/* Representatives Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524]">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-slate-200 dark:border-white/10 text-slate-500">
            <tr>
              <th className="p-3.5">کد / نام نماینده</th>
              <th className="p-3.5">گروه دسترسی</th>
              <th className="p-3.5">روش پورسانت</th>
              <th className="p-3.5">فروش کل</th>
              <th className="p-3.5">پورسانت تسویه‌نشده</th>
              <th className="p-3.5">وضعیت</th>
              <th className="p-3.5">عملیات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {reps.map((r) => (
              <tr key={r.id}>
                <td className="p-3.5">
                  <div className="font-bold text-slate-900 dark:text-white">{r.full_name}</div>
                  <div className="font-data text-[11px] text-slate-400">{r.rep_code} · {r.username} · {r.mobile}</div>
                </td>
                <td className="p-3.5">{r.group_name || 'اختصاصی'}</td>
                <td className="p-3.5 tabular-nums">
                  {r.commission_type === 'fixed_per_ticket'
                    ? `${formatToman(r.fixed_amount_toman)} / بلیت`
                    : r.commission_type === 'tiered'
                    ? `پلکانی از ${formatNumberFa(r.commission_rate)}٪`
                    : `${formatNumberFa(r.commission_rate)}٪ فروش`}
                </td>
                <td className="p-3.5 tabular-nums font-semibold">{formatToman(r.total_sales)}</td>
                <td className="p-3.5 tabular-nums font-semibold text-amber-500">{formatToman(r.unsettled_commission)}</td>
                <td className="p-3.5">{r.is_active ? 'فعال' : 'غیرفعال'}</td>
                <td className="p-3.5">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => settleRep(r.id)}
                      disabled={!r.unsettled_commission}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 font-medium disabled:opacity-40 cursor-pointer"
                    >
                      تسویه
                    </button>
                    <button
                      onClick={() => toggleRepActive(r)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 cursor-pointer"
                    >
                      {r.is_active ? 'غیرفعال' : 'فعال‌سازی'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {reps.length === 0 && (
              <tr><td colSpan={7} className="p-8 text-center text-slate-500">هنوز نماینده فروشی تعریف نشده است. از فرم زیر اولین نماینده را ایجاد کنید.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create Representative Form */}
      <form onSubmit={handleCreateRep} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-5 text-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <UserPlus className="w-4 h-4 text-[var(--tikama-primary)]" />
          <span>ایجاد نماینده فروش جدید و تعریف سطح دسترسی</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input required placeholder="نام و نام خانوادگی نماینده" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
          <input required dir="ltr" placeholder="شماره موبایل (09...)" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
          <input required dir="ltr" placeholder="نام کاربری" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
          <input required dir="ltr" type="password" minLength={6} placeholder="رمز عبور (حداقل ۶ کاراکتر)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
          <input dir="ltr" placeholder="کد نمایندگی (اختیاری)" value={form.rep_code} onChange={(e) => setForm({ ...form, rep_code: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data uppercase" />
          <select value={form.permission_group_id} onChange={(e) => setForm({ ...form, permission_group_id: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
          <select value={form.commission_type} onChange={(e) => setForm({ ...form, commission_type: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10">
            <option value="percent">پورسانت درصدی از فروش</option>
            <option value="fixed_per_ticket">مبلغ ثابت به ازای هر بلیت</option>
            <option value="tiered">پورسانت پلکانی (بر اساس حجم ماهانه)</option>
          </select>
          {form.commission_type === 'fixed_per_ticket' ? (
            <input type="number" placeholder="مبلغ ثابت (تومان)" value={form.fixed_amount_toman} onChange={(e) => setForm({ ...form, fixed_amount_toman: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
          ) : (
            <input type="number" step="0.5" placeholder="درصد پورسانت" value={form.commission_rate} onChange={(e) => setForm({ ...form, commission_rate: Number(e.target.value) })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 tabular-nums" />
          )}
          <input dir="ltr" placeholder="شماره شبا (IR...)" value={form.settlement_iban} onChange={(e) => setForm({ ...form, settlement_iban: e.target.value })} className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data" />
        </div>

        {/* Granular Custom Permissions */}
        <div className="space-y-2 pt-2">
          <div className="font-semibold text-slate-700 dark:text-slate-300">دسترسی‌های اختصاصی اضافه بر گروه (RBAC)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {allPerms.map((p) => {
              const checked = form.custom_permissions.includes(p.key);
              return (
                <label key={p.key} className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 cursor-pointer">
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

        {/* Allowed Selected Events */}
        <div className="space-y-2">
          <div className="font-semibold text-slate-700 dark:text-slate-300">رویدادهای منتخب مجاز (در صورت نداشتن دسترسی همه رویدادها)</div>
          <div className="flex flex-wrap gap-2">
            {events.map((ev) => {
              const checked = form.allowed_event_ids.includes(ev.id);
              return (
                <label key={ev.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 cursor-pointer">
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
          </div>
        </div>

        <button type="submit" style={{ backgroundColor: 'var(--tikama-button)' }} className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer">
          ثبت نماینده جدید
        </button>
      </form>

      {/* Permission Groups & Settlement Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <form onSubmit={handleCreateGroup} className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Shield className="w-4 h-4 text-[var(--tikama-primary)]" />
            <span>ساخت گروه دسترسی جدید (Permission Group)</span>
          </div>
          <input required value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="مثلاً: مدیر فروش منطقه‌ای" className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10" />
          <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
            {allPerms.map((p) => (
              <label key={p.key} className="flex items-center gap-1.5 cursor-pointer">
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

        <div className="p-5 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Wallet className="w-4 h-4 text-emerald-500" />
            <span>سوابق مالی تسویه پورسانت</span>
          </div>
          {settlements.length === 0 ? (
            <p className="text-slate-500 py-6 text-center">هنوز تسویه‌ای ثبت نشده است.</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {settlements.map((s) => (
                <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{s.rep_name} ({s.rep_code})</div>
                    <div className="text-[11px] text-slate-400 font-data">{s.reference_number} · {formatJalaliFromIso(s.created_at)}</div>
                  </div>
                  <div className="font-bold text-emerald-500 tabular-nums">{formatToman(s.amount_toman)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
