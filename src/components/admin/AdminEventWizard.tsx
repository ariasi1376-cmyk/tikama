import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, formatNumberFa, formatToman } from '../../lib/api';
import { formatJalaliString, getTodayJalali, jalaliToGregorianIsoDate } from '../../lib/jalali';
import type { Category, HallMapRecord, HallMapSection } from '../../types/tikama';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';

interface WizardSessionDraft {
  uid: string;
  title: string;
  session_date: string;
  jalali_date: string;
  start_time: string;
  end_time: string;
  sale_type: 'seated' | 'capacity';
  capacity: number;
  price_toman: number;
  site_commission_percent: number;
  sale_starts_at: string;
  sale_starts_date: string;
  sale_starts_jalali: string;
  sale_starts_time: string;
  sale_ends_at: string;
  sale_ends_date: string;
  sale_ends_jalali: string;
  sale_ends_time: string;
  badge_text: string;
  badge_color: string;
  badge_active: boolean;
  hall_map_id: number | null;
  price_overrides: Record<string, number>;
  disabled_seats: string[];
}

interface Props {
  categories: Category[];
  onDone: () => void;
  onCancel: () => void;
}

const BADGE_COLORS = [
  { key: 'violet', label: 'بنفش', swatch: 'bg-violet-500' },
  { key: 'rose', label: 'قرمز', swatch: 'bg-rose-500' },
  { key: 'amber', label: 'طلایی', swatch: 'bg-amber-500' },
  { key: 'emerald', label: 'سبز', swatch: 'bg-emerald-500' },
  { key: 'sky', label: 'آبی', swatch: 'bg-sky-500' },
];

export const AdminEventWizard: React.FC<Props> = ({ categories, onDone, onCancel }) => {
  const today = useMemo(() => getTodayJalali(), []);
  const defaultGreg = useMemo(() => jalaliToGregorianIsoDate(today.jy, today.jm, Math.min(28, today.jd + 2)), [today]);
  const defaultJal = useMemo(() => formatJalaliString(today.jy, today.jm, Math.min(28, today.jd + 2)), [today]);

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1); // 5 = Final Review
  const [draftId, setDraftId] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');
  const [hallMaps, setHallMaps] = useState<HallMapRecord[]>([]);
  const [mediaLibrary, setMediaLibrary] = useState<{ id: number; title: string; url: string }[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Step 1: Event Metadata
  const [eventForm, setEventForm] = useState({
    title: '',
    slug: '',
    category_id: categories[0]?.id || 1,
    organizer: '',
    director: '',
    artists: '',
    summary: '',
    description: '',
    venue_name: '',
    city: 'تهران',
    address: '',
    duration_minutes: 120,
    age_limit: 'همه سنین',
    rules: 'لطفاً ۳۰ دقیقه پیش از آغاز برنامه در محل اجرا حضور داشته باشید.',
    contact_info: '021-88901234',
    cover_image: '/src/assets/images/hero_concert_stage_1796331385306.jpg',
    poster_image: '',
    gallery: [] as string[],
    promo_video_url: '',
  });

  // Step 2: Sessions List
  const [sessions, setSessions] = useState<WizardSessionDraft[]>([
    {
      uid: `s-${Date.now()}`,
      title: 'سانس اول',
      session_date: defaultGreg,
      jalali_date: defaultJal,
      start_time: '20:00',
      end_time: '22:00',
      sale_type: 'seated',
      capacity: 60,
      price_toman: 650000,
      site_commission_percent: 5,
      sale_starts_at: '',
      sale_starts_date: '',
      sale_starts_jalali: '',
      sale_starts_time: '10:00',
      sale_ends_at: '',
      sale_ends_date: '',
      sale_ends_jalali: '',
      sale_ends_time: '19:30',
      badge_text: '',
      badge_color: 'violet',
      badge_active: false,
      hall_map_id: null,
      price_overrides: {},
      disabled_seats: [],
    },
  ]);

  const hasSeatedSession = useMemo(() => sessions.some((s) => s.sale_type === 'seated'), [sessions]);

  // Load saved draft + hall maps + media library on mount
  useEffect(() => {
    (async () => {
      try {
        const [hmRes, medRes, draftRes] = await Promise.all([
          apiRequest<{ maps: HallMapRecord[] }>('/api/admin/hall-maps'),
          apiRequest<{ items: { id: number; title: string; url: string }[] }>('/api/admin/media'),
          apiRequest<{ draft: { id: number; current_step: number; payload_json: string } | null }>('/api/admin/event-drafts/latest'),
        ]);
        setHallMaps(hmRes.maps || []);
        setMediaLibrary(medRes.items || []);

        if (draftRes.draft) {
          const parsed = JSON.parse(draftRes.draft.payload_json || '{}');
          setDraftId(draftRes.draft.id);
          if (parsed.eventForm) setEventForm((prev) => ({ ...prev, ...parsed.eventForm }));
          if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) setSessions(parsed.sessions);
          const restoredStep = Math.min(5, Math.max(1, Number(draftRes.draft.current_step || 1))) as 1 | 2 | 3 | 4 | 5;
          setStep(restoredStep);
          setDraftSavedAt('پیش‌نویس قبلی به‌صورت خودکار بازیابی شد');
        } else if (hmRes.maps?.[0]) {
          setSessions((prev) => prev.map((s) => ({ ...s, hall_map_id: s.hall_map_id || hmRes.maps[0].id, capacity: hmRes.maps[0].total_seats })));
        }
      } catch {
        // Ignore initial load issues
      }
    })();
  }, []);

  const persistDraft = async (nextStep: number, silent = true) => {
    try {
      const res = await apiRequest<{ id: number }>('/api/admin/event-drafts/save', {
        method: 'POST',
        body: JSON.stringify({
          id: draftId,
          current_step: nextStep,
          payload: { eventForm, sessions },
        }),
      });
      setDraftId(res.id);
      setDraftSavedAt(`پیش‌نویس ذخیره شد (${new Date().toLocaleTimeString('fa-IR')})`);
      if (!silent) setSuccessMsg('پیش‌نویس رویداد در دیتابیس ذخیره شد.');
    } catch (e: any) {
      if (!silent) setError(e.message);
    }
  };

  const goStep = async (target: 1 | 2 | 3 | 4 | 5) => {
    setError('');
    setSuccessMsg('');
    if (target > 1 && (!eventForm.title.trim() || !eventForm.venue_name.trim() || !eventForm.city.trim())) {
      setError('در مرحله اول حداقل عنوان رویداد، نام سالن و شهر را وارد کنید.');
      return;
    }
    if (target > 2 && sessions.length === 0) {
      setError('حداقل یک سانس در مرحله دوم تعریف کنید.');
      return;
    }
    let resolved = target;
    // Auto-skip Step 3 (Hall Map) if all sessions are capacity-based!
    if (resolved === 3 && !hasSeatedSession) {
      resolved = target > step ? 4 : 2;
    }
    await persistDraft(resolved, true);
    setStep(resolved);
  };

  const addSession = () => {
    const firstMap = hallMaps[0] || null;
    setSessions((prev) => [
      ...prev,
      {
        uid: `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `سانس ${prev.length + 1}`,
        session_date: defaultGreg,
        jalali_date: defaultJal,
        start_time: '21:00',
        end_time: '23:00',
        sale_type: 'seated',
        capacity: firstMap?.total_seats || 60,
        price_toman: 650000,
        site_commission_percent: 5,
        sale_starts_at: '',
        sale_starts_date: '',
        sale_starts_jalali: '',
        sale_starts_time: '10:00',
        sale_ends_at: '',
        sale_ends_date: '',
        sale_ends_jalali: '',
        sale_ends_time: '20:30',
        badge_text: '',
        badge_color: 'violet',
        badge_active: false,
        hall_map_id: firstMap?.id || null,
        price_overrides: {},
        disabled_seats: [],
      },
    ]);
  };

  const updateSession = (uid: string, patch: Partial<WizardSessionDraft>) => {
    setSessions((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  };

  const copySession = (s: WizardSessionDraft) => {
    setSessions((prev) => [...prev, { ...s, uid: `s-${Date.now()}`, title: `${s.title} (کپی)` }]);
  };

  const moveSession = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= sessions.length) return;
    setSessions((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const uploadMediaFile = async (file: File, target: 'cover' | 'poster' | 'gallery') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    try {
      const res = await apiRequest<{ item: { id: number; title: string; url: string } }>('/api/admin/media/upload', {
        method: 'POST',
        body: fd,
      });
      setMediaLibrary((prev) => [res.item, ...prev]);
      if (target === 'cover') setEventForm((p) => ({ ...p, cover_image: res.item.url }));
      else if (target === 'poster') setEventForm((p) => ({ ...p, poster_image: res.item.url }));
      else setEventForm((p) => ({ ...p, gallery: [...p.gallery, res.item.url] }));
    } catch (e: any) {
      setError(e.message);
    }
  };

  const commitEvent = async (publishMode: 'draft' | 'publish') => {
    setSubmitting(true);
    setError('');
    try {
      await apiRequest('/api/admin/events/wizard-commit', {
        method: 'POST',
        body: JSON.stringify({
          draftId,
          publishMode,
          event: eventForm,
          sessions: sessions.map((s) => ({
            title: s.title,
            session_date: s.session_date,
            jalali_date: s.jalali_date,
            start_time: s.start_time,
            end_time: s.end_time,
            sale_type: s.sale_type,
            capacity: s.capacity,
            price_toman: s.price_toman,
            site_commission_percent: s.site_commission_percent,
            sale_starts_at: s.sale_starts_at || null,
            sale_ends_at: s.sale_ends_at || null,
            badge_text: s.badge_text.trim(),
            badge_color: s.badge_color,
            badge_active: s.badge_active && Boolean(s.badge_text.trim()),
            hall_map_id: s.sale_type === 'seated' ? s.hall_map_id : null,
            price_overrides: s.price_overrides,
            disabled_seats: s.disabled_seats,
          })),
        }),
      });
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const stepsMeta = [
    { num: 1 as const, label: 'اطلاعات و توضیحات' },
    { num: 2 as const, label: 'مدیریت سانس‌ها' },
    { num: 3 as const, label: hasSeatedSession ? 'نقشه سالن' : 'نقشه سالن (رد شده)' },
    { num: 4 as const, label: 'رسانه و گالری (اختیاری)' },
    { num: 5 as const, label: 'بازبینی و انتشار' },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Top Stepper */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--tikama-primary)]" />
              ویزارد ۴ مرحله‌ای ایجاد رویداد
            </h2>
            {draftSavedAt && <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">{draftSavedAt}</p>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => persistDraft(step, false)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Save className="w-3.5 h-3.5" />
              ذخیره پیش‌نویس
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              انصراف
            </button>
          </div>
        </div>

        {/* Step Progress Bar */}
        <div className="grid grid-cols-5 gap-2">
          {stepsMeta.map((st) => {
            const disabled = st.num === 3 && !hasSeatedSession;
            const active = step === st.num;
            const done = step > st.num && !disabled;
            return (
              <button
                key={st.num}
                type="button"
                disabled={disabled}
                onClick={() => goStep(st.num)}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-right transition ${
                  disabled
                    ? 'opacity-40 cursor-not-allowed border-dashed border-slate-300 dark:border-white/10'
                    : active
                      ? 'border-[var(--tikama-primary)] bg-[var(--tikama-primary)]/10 text-[var(--tikama-primary)] font-bold'
                      : done
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-white/10 text-slate-500'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-xs font-data font-bold flex items-center justify-center shrink-0 ${
                    done ? 'bg-emerald-500 text-white' : active ? 'bg-[var(--tikama-primary)] text-white' : 'bg-slate-200 dark:bg-white/10'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : st.num}
                </span>
                <span className="text-xs truncate">{st.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* STEP 1: EVENT DETAILS */}
      {step === 1 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-6 space-y-4">
          <h3 className="font-black text-slate-900 dark:text-white">مرحله ۱: اطلاعات و توضیحات رویداد</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">عنوان رویداد *</label>
              <input
                value={eventForm.title}
                onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                placeholder="مثال: کنسرت ارکستر سمفونیک تهران"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">نامک انگلیسی (Slug)</label>
              <input
                dir="ltr"
                value={eventForm.slug}
                onChange={(e) => setEventForm({ ...eventForm, slug: e.target.value })}
                placeholder="tehran-symphony-2026"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">دسته‌بندی *</label>
              <select
                value={eventForm.category_id}
                onChange={(e) => setEventForm({ ...eventForm, category_id: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">برگزارکننده</label>
              <input
                value={eventForm.organizer}
                onChange={(e) => setEventForm({ ...eventForm, organizer: e.target.value })}
                placeholder="موسسه فرهنگی هنری..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">کارگردان / رهبر ارکستر</label>
              <input
                value={eventForm.director}
                onChange={(e) => setEventForm({ ...eventForm, director: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">هنرمندان / سخنرانان</label>
              <input
                value={eventForm.artists}
                onChange={(e) => setEventForm({ ...eventForm, artists: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">نام محل / سالن برگزاری *</label>
              <input
                value={eventForm.venue_name}
                onChange={(e) => setEventForm({ ...eventForm, venue_name: e.target.value })}
                placeholder="تالار وحدت"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">شهر *</label>
              <input
                value={eventForm.city}
                onChange={(e) => setEventForm({ ...eventForm, city: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">مدت برنامه (دقیقه) / رده سنی</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={eventForm.duration_minutes}
                  onChange={(e) => setEventForm({ ...eventForm, duration_minutes: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                />
                <input
                  value={eventForm.age_limit}
                  onChange={(e) => setEventForm({ ...eventForm, age_limit: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">آدرس کامل محل برگزاری</label>
            <input
              value={eventForm.address}
              onChange={(e) => setEventForm({ ...eventForm, address: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">توضیح کوتاه (خلاصه)</label>
              <textarea
                rows={3}
                value={eventForm.summary}
                onChange={(e) => setEventForm({ ...eventForm, summary: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">توضیحات کامل و قوانین ورود</label>
              <textarea
                rows={3}
                value={eventForm.description}
                onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => goStep(2)}
              className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white text-sm font-bold hover:opacity-90"
            >
              مرحله بعد: مدیریت سانس‌ها
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: SESSIONS MANAGEMENT WITH JALALI PICKER, SCHEDULE & BADGES */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-slate-900 dark:text-white">مرحله ۲: تعریف و زمان‌بندی سانس‌ها ({formatNumberFa(sessions.length)} سانس)</h3>
            <button
              type="button"
              onClick={addSession}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              افزودن سانس جدید
            </button>
          </div>

          {sessions.map((s, idx) => (
            <div key={s.uid} className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[var(--tikama-primary)]/15 text-[var(--tikama-primary)] font-data font-black text-xs flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <input
                    value={s.title}
                    onChange={(e) => updateSession(s.uid, { title: e.target.value })}
                    className="font-bold text-sm bg-transparent border-b border-dashed border-slate-300 dark:border-white/20 focus:outline-none focus:border-[var(--tikama-primary)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => moveSession(idx, -1)} className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10" title="انتقال به بالا">
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => moveSession(idx, 1)} className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10" title="انتقال به پایین">
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => copySession(s)} className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10" title="کپی سانس">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSessions((prev) => prev.filter((x) => x.uid !== s.uid))}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/20 text-rose-500"
                      title="حذف سانس"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <JalaliDateTimePicker
                  label="تاریخ و ساعت شروع اجرا (شمسی) *"
                  gregorianDate={s.session_date}
                  jalaliDate={s.jalali_date}
                  time={s.start_time}
                  onChange={(v) =>
                    updateSession(s.uid, {
                      session_date: v.gregorianDate,
                      jalali_date: v.jalaliDate,
                      start_time: v.time,
                    })
                  }
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">ساعت پایان اجرا</label>
                  <input
                    value={s.end_time}
                    onChange={(e) => updateSession(s.uid, { end_time: e.target.value })}
                    placeholder="22:00"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-sm font-data"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">نوع فروش سانس</label>
                  <select
                    value={s.sale_type}
                    onChange={(e) => updateSession(s.uid, { sale_type: e.target.value as 'seated' | 'capacity' })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-sm"
                  >
                    <option value="seated">با انتخاب صندلی (نقشه سالن)</option>
                    <option value="capacity">بر اساس ظرفیت (بدون صندلی)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">ظرفیت</label>
                    <input
                      type="number"
                      min={1}
                      value={s.capacity}
                      onChange={(e) => updateSession(s.uid, { capacity: Number(e.target.value) })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">کارمزد سایت (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={s.site_commission_percent}
                      onChange={(e) => updateSession(s.uid, { site_commission_percent: Number(e.target.value) })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">قیمت پایه بلیت (تومان)</label>
                  <input
                    type="number"
                    step={10000}
                    value={s.price_toman}
                    onChange={(e) => updateSession(s.uid, { price_toman: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-sm font-data"
                  />
                </div>
                <JalaliDateTimePicker
                  label="زمان شروع فروش (اختیاری - برای شمارش معکوس)"
                  gregorianDate={s.sale_starts_date}
                  jalaliDate={s.sale_starts_jalali}
                  time={s.sale_starts_time}
                  clearable
                  placeholder="فروش فوری (بدون زمان‌بندی)"
                  onChange={(v) =>
                    updateSession(s.uid, {
                      sale_starts_date: v.gregorianDate,
                      sale_starts_jalali: v.jalaliDate,
                      sale_starts_time: v.time,
                      sale_starts_at: v.utcIso,
                    })
                  }
                  onClear={() =>
                    updateSession(s.uid, {
                      sale_starts_date: '',
                      sale_starts_jalali: '',
                      sale_starts_at: '',
                    })
                  }
                />
                <JalaliDateTimePicker
                  label="زمان پایان فروش (اختیاری - پیش‌فرض ۲۰ دقیقه قبل اجرا)"
                  gregorianDate={s.sale_ends_date}
                  jalaliDate={s.sale_ends_jalali}
                  time={s.sale_ends_time}
                  clearable
                  placeholder="پیش‌فرض: ۲۰ دقیقه قبل شروع سانس"
                  onChange={(v) =>
                    updateSession(s.uid, {
                      sale_ends_date: v.gregorianDate,
                      sale_ends_jalali: v.jalaliDate,
                      sale_ends_time: v.time,
                      sale_ends_at: v.utcIso,
                    })
                  }
                  onClear={() =>
                    updateSession(s.uid, {
                      sale_ends_date: '',
                      sale_ends_jalali: '',
                      sale_ends_at: '',
                    })
                  }
                />
              </div>

              {/* Optional Session Badge */}
              <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-3.5 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={s.badge_active}
                    onChange={(e) => updateSession(s.uid, { badge_active: e.target.checked })}
                  />
                  فعال‌سازی برچسب سانس (اختیاری)
                </label>
                {s.badge_active && (
                  <>
                    <input
                      value={s.badge_text}
                      onChange={(e) => updateSession(s.uid, { badge_text: e.target.value })}
                      placeholder="مثلاً: ظرفیت محدود، سانس ویژه، تمدید شد"
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0f1117] text-xs"
                    />
                    <div className="flex items-center gap-1.5">
                      {BADGE_COLORS.map((bc) => (
                        <button
                          key={bc.key}
                          type="button"
                          onClick={() => updateSession(s.uid, { badge_color: bc.key })}
                          title={bc.label}
                          className={`w-6 h-6 rounded-full ${bc.swatch} transition ${
                            s.badge_color === bc.key ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : 'opacity-60'
                          }`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}

          <div className="flex items-center justify-between pt-3">
            <button
              type="button"
              onClick={() => goStep(1)}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-sm font-bold"
            >
              <ChevronRight className="w-4 h-4" />
              مرحله قبل
            </button>
            <button
              type="button"
              onClick={() => goStep(hasSeatedSession ? 3 : 4)}
              className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white text-sm font-bold"
            >
              {hasSeatedSession ? 'مرحله بعد: انتخاب نقشه سالن' : 'رد کردن نقشه (ظرفیت آزاد) ← رسانه'}
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: HALL MAP SELECTION & SECTION PRICING OVERRIDES */}
      {step === 3 && hasSeatedSession && (
        <div className="space-y-4">
          <h3 className="font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-5 h-5 text-[var(--tikama-primary)]" />
            مرحله ۳: تخصیص نقشه سالن و قیمت‌گذاری بخش‌ها
          </h3>
          {sessions
            .filter((s) => s.sale_type === 'seated')
            .map((s) => {
              const selectedMap = hallMaps.find((m) => m.id === s.hall_map_id) || null;
              const mapSections: HallMapSection[] = selectedMap ? JSON.parse(selectedMap.sections_json || '[]') : [];
              return (
                <div key={s.uid} className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-slate-900 dark:text-white">{s.title}</h4>
                      <p className="text-xs text-slate-500 font-data">
                        {s.jalali_date} · ساعت {s.start_time}
                      </p>
                    </div>
                    <select
                      value={s.hall_map_id || ''}
                      onChange={(e) => {
                        const hmId = Number(e.target.value) || null;
                        const hm = hallMaps.find((m) => m.id === hmId);
                        updateSession(s.uid, {
                          hall_map_id: hmId,
                          capacity: hm ? hm.total_seats : s.capacity,
                        });
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-bold"
                    >
                      <option value="">— انتخاب نقشه سالن ذخیره‌شده —</option>
                      {hallMaps.map((hm) => (
                        <option key={hm.id} value={hm.id}>
                          {hm.name} ({formatNumberFa(hm.total_seats)} صندلی · v{hm.version})
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedMap && mapSections.length > 0 && (
                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-white/10">
                      <p className="text-xs font-semibold text-slate-500">قیمت‌گذاری اختصاصی بخش‌های این سانس (تومان):</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {mapSections.map((sec) => (
                          <div key={sec.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                            <div className="flex items-center gap-2">
                              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sec.color }} />
                              <div>
                                <div className="text-xs font-bold">{sec.name}</div>
                                <div className="text-[11px] text-slate-400 font-data">
                                  {sec.rows}×{sec.cols} صندلی
                                </div>
                              </div>
                            </div>
                            <input
                              type="number"
                              step={10000}
                              value={s.price_overrides[sec.name] ?? sec.price_toman}
                              onChange={(e) =>
                                updateSession(s.uid, {
                                  price_overrides: { ...s.price_overrides, [sec.name]: Number(e.target.value) },
                                })
                              }
                              className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0f1117] text-xs font-data"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

          <div className="flex items-center justify-between pt-3">
            <button type="button" onClick={() => goStep(2)} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-sm font-bold">
              <ChevronRight className="w-4 h-4" />
              مرحله قبل
            </button>
            <button type="button" onClick={() => goStep(4)} className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white text-sm font-bold">
              مرحله بعد: رسانه و گالری
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: OPTIONAL MEDIA & GALLERY */}
      {step === 4 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-[var(--tikama-primary)]" />
                مرحله ۴: رسانه و گالری تصاویر (اختیاری)
              </h3>
              <p className="text-xs text-slate-500 mt-1">در صورت نیاز می‌توانید بدون تغییر تصاویر، این مرحله را رد کنید.</p>
            </div>
            <button
              type="button"
              onClick={() => goStep(5)}
              className="text-xs font-bold text-[var(--tikama-primary)] hover:underline"
            >
              رد کردن و رفتن به بازبینی نهایی ←
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">تصویر کاور اصلی رویداد</label>
              <div className="aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-black/30">
                <img src={eventForm.cover_image} alt="کاور" className="w-full h-full object-cover" />
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-white/10">
                  <Upload className="w-3.5 h-3.5" />
                  آپلود کاور جدید
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadMediaFile(e.target.files[0], 'cover')} />
                </label>
                <input
                  value={eventForm.cover_image}
                  onChange={(e) => setEventForm({ ...eventForm, cover_image: e.target.value })}
                  placeholder="یا آدرس تصویر..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-data"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">لینک ویدیوی معرفی (اختیاری)</label>
                <input
                  dir="ltr"
                  value={eventForm.promo_video_url}
                  onChange={(e) => setEventForm({ ...eventForm, promo_video_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-data"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">گالری تصاویر ({formatNumberFa(eventForm.gallery.length)})</label>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-white/20 text-xs font-bold cursor-pointer hover:border-[var(--tikama-primary)]">
                  <Upload className="w-3.5 h-3.5" />
                  افزودن تصویر به گالری
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadMediaFile(e.target.files[0], 'gallery')} />
                </label>
                {eventForm.gallery.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {eventForm.gallery.map((imgUrl, i) => (
                      <div key={i} className="relative w-20 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-white/10">
                        <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setEventForm((p) => ({ ...p, gallery: p.gallery.filter((_, idx) => idx !== i) }))}
                          className="absolute top-1 left-1 bg-black/70 text-white rounded-full p-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {mediaLibrary.length > 0 && (
                <div>
                  <span className="block text-[11px] font-bold text-slate-400 mb-1.5">انتخاب سریع از کتابخانه رسانه:</span>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {mediaLibrary.slice(0, 8).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEventForm((p) => ({ ...p, cover_image: m.url }))}
                        className="w-16 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-white/15 shrink-0 hover:ring-2 ring-[var(--tikama-primary)]"
                        title={m.title}
                      >
                        <img src={m.url} alt={m.title} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-white/10">
            <button type="button" onClick={() => goStep(hasSeatedSession ? 3 : 2)} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-sm font-bold">
              <ChevronRight className="w-4 h-4" />
              مرحله قبل
            </button>
            <button type="button" onClick={() => goStep(5)} className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-[var(--tikama-primary)] text-white text-sm font-bold">
              بازبینی نهایی قبل از انتشار
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: FINAL REVIEW BEFORE EXPLICIT PUBLISH OR SAVE DRAFT */}
      {step === 5 && (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black text-slate-900 dark:text-white">بازبینی نهایی رویداد</h3>
            <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold">
              رویداد تا زمان کلیک روی «انتشار نهایی» به‌صورت خودکار منتشر نمی‌شود.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-white/10 aspect-video">
              <img src={eventForm.cover_image} alt={eventForm.title} className="w-full h-full object-cover" />
            </div>
            <div className="md:col-span-2 grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                <span className="text-slate-400 block">عنوان رویداد</span>
                <strong className="text-slate-900 dark:text-white text-sm">{eventForm.title}</strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                <span className="text-slate-400 block">محل و شهر</span>
                <strong className="text-slate-900 dark:text-white">{eventForm.venue_name} · {eventForm.city}</strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                <span className="text-slate-400 block">برگزارکننده</span>
                <strong className="text-slate-900 dark:text-white">{eventForm.organizer || 'تیکاما'}</strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                <span className="text-slate-400 block">تعداد سانس‌ها</span>
                <strong className="font-data text-slate-900 dark:text-white">{formatNumberFa(sessions.length)} سانس</strong>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-500">خلاصه سانس‌های تعریف‌شده:</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="text-slate-400 border-b border-slate-200 dark:border-white/10">
                  <tr>
                    <th className="py-2">عنوان سانس</th>
                    <th className="py-2">تاریخ و ساعت</th>
                    <th className="py-2">نوع فروش</th>
                    <th className="py-2">ظرفیت</th>
                    <th className="py-2">قیمت پایه</th>
                    <th className="py-2">برچسب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {sessions.map((s) => (
                    <tr key={s.uid}>
                      <td className="py-2.5 font-bold">{s.title}</td>
                      <td className="py-2.5 font-data">{s.jalali_date} · {s.start_time}</td>
                      <td className="py-2.5">{s.sale_type === 'seated' ? 'انتخاب صندلی' : 'ظرفیت آزاد'}</td>
                      <td className="py-2.5 font-data">{formatNumberFa(s.capacity)}</td>
                      <td className="py-2.5 font-data">{formatToman(s.price_toman)}</td>
                      <td className="py-2.5">{s.badge_active && s.badge_text ? s.badge_text : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => goStep(4)}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-sm font-bold"
            >
              <ChevronRight className="w-4 h-4" />
              بازگشت برای ویرایش
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => commitEvent('draft')}
                className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-white/20 text-sm font-bold hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50"
              >
                ذخیره به عنوان پیش‌نویس
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => commitEvent('publish')}
                className="flex items-center gap-1.5 px-7 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-500 disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'در حال ثبت...' : 'انتشار نهایی رویداد'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
