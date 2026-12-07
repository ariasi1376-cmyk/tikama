import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileText,
  Megaphone,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { EventAnnouncement, EventContentBlock } from '../../types/tikama';

interface Props {
  eventId: number;
  eventTitle: string;
  onClose: () => void;
}

const ICONS = [
  { key: 'info', label: 'اطلاعات' },
  { key: 'megaphone', label: 'اطلاعیه / بلندگو' },
  { key: 'alert', label: 'هشدار مهم' },
  { key: 'bell', label: 'زنگوله' },
  { key: 'sparkles', label: 'ویژه' },
  { key: 'star', label: 'ستاره' },
  { key: 'shield', label: 'قوانین' },
];

const BLOCK_TYPES = [
  { key: 'about', label: 'درباره نمایش / رویداد' },
  { key: 'story', label: 'خلاصه داستان' },
  { key: 'cast', label: 'بازیگران و هنرمندان' },
  { key: 'crew', label: 'عوامل اجرایی' },
  { key: 'rules', label: 'قوانین و نکات حضور' },
  { key: 'custom', label: 'بلوک دلخواه' },
];

export const AdminEventContentEditor: React.FC<Props> = ({ eventId, eventTitle, onClose }) => {
  const [tab, setTab] = useState<'announcements' | 'blocks'>('announcements');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [announcements, setAnnouncements] = useState<EventAnnouncement[]>([]);
  const [blocks, setBlocks] = useState<EventContentBlock[]>([]);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLoading(true);
    apiRequest<{ announcements: EventAnnouncement[]; contentBlocks: EventContentBlock[] }>(
      `/api/admin/events/${eventId}/page-content`
    )
      .then((res) => {
        setAnnouncements(res.announcements || []);
        setBlocks(res.contentBlocks || []);
      })
      .catch((err) => setMsg({ type: 'err', text: err.message }))
      .finally(() => setLoading(false));
  }, [eventId]);

  const addAnnouncement = () => {
    setAnnouncements((prev) => [
      ...prev,
      {
        title: 'اطلاعیه مهم',
        body: '',
        text_color: '#78350F',
        bg_color: '#FEF3C7',
        font_size: 14,
        font_weight: '600',
        icon: 'megaphone',
        border_color: '#F59E0B',
        border_width: 1,
        border_radius: 14,
        layout_mode: 'full',
        sort_order: prev.length,
        is_active: 1,
      },
    ]);
  };

  const addBlock = () => {
    setBlocks((prev) => [
      ...prev,
      {
        block_type: 'about',
        title: 'درباره رویداد',
        body: '',
        text_color: '#F8FAFC',
        bg_color: '#121524',
        font_family: 'Vazirmatn',
        font_size: 14,
        font_weight: '400',
        padding_px: 20,
        border_color: '#1E293B',
        border_width: 1,
        border_radius: 16,
        icon: 'info',
        image_url: '',
        sort_order: prev.length,
        is_active: 1,
      },
    ]);
  };

  const moveItem = <T,>(arr: T[], idx: number, dir: -1 | 1): T[] => {
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return arr;
    const copy = [...arr];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    return copy;
  };

  const uploadBlockImage = async (file: File, idx: number) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    fd.append('folder', 'content-blocks');
    try {
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', { method: 'POST', body: fd });
      setBlocks((prev) => prev.map((b, i) => (i === idx ? { ...b, image_url: res.url } : b)));
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const saveAll = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await Promise.all([
        apiRequest(`/api/admin/events/${eventId}/announcements`, {
          method: 'PUT',
          body: JSON.stringify({
            announcements: announcements.map((a, idx) => ({ ...a, sort_order: idx })),
          }),
        }),
        apiRequest(`/api/admin/events/${eventId}/content-blocks`, {
          method: 'PUT',
          body: JSON.stringify({
            blocks: blocks.map((b, idx) => ({ ...b, sort_order: idx })),
          }),
        }),
      ]);
      setMsg({ type: 'ok', text: 'اطلاعیه‌ها و بلوک‌های محتوایی صفحه اختصاصی رویداد در دیتابیس ذخیره شدند.' });
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              مدیریت اطلاعیه‌ها و بلوک‌های محتوایی: {eventTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              اطلاعیه‌ها دقیقاً بالای انتخاب سانس و بلوک‌های محتوایی زیر انتخاب سانس در صفحه اختصاصی (/shows/slug) نمایش داده می‌شوند.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('announcements')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                tab === 'announcements'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Megaphone className="w-4 h-4" />
              اطلاعیه‌های بالای سانس ({announcements.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('blocks')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                tab === 'blocks'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-4 h-4" />
              بلوک‌های محتوایی زیر سانس ({blocks.length})
            </button>
          </div>
          <button
            type="button"
            onClick={tab === 'announcements' ? addAnnouncement : addBlock}
            className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            {tab === 'announcements' ? 'افزودن اطلاعیه جدید' : 'افزودن بلوک محتوایی جدید'}
          </button>
        </div>

        {msg && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              msg.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
            }`}
          >
            {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            {msg.text}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">در حال بارگذاری...</div>
        ) : tab === 'announcements' ? (
          <div className="space-y-4">
            {announcements.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                هنوز اطلاعیه‌ای ثبت نشده است. با دکمه «افزودن اطلاعیه جدید» یک یا چند اطلاعیه با رنگ و استایل دلخواه ایجاد کنید.
              </div>
            ) : (
              announcements.map((ann, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400">اطلاعیه #{idx + 1}</span>
                    <div className="flex items-center gap-1.5">
                      <label className="flex items-center gap-1 text-xs cursor-pointer ml-2">
                        <input
                          type="checkbox"
                          checked={Boolean(ann.is_active)}
                          onChange={(e) =>
                            setAnnouncements((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, is_active: e.target.checked ? 1 : 0 } : x))
                            )
                          }
                        />
                        فعال
                      </label>
                      <button type="button" onClick={() => setAnnouncements((p) => moveItem(p, idx, -1))} className="p-1 rounded border border-slate-300 dark:border-slate-700">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setAnnouncements((p) => moveItem(p, idx, 1))} className="p-1 rounded border border-slate-300 dark:border-slate-700">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setAnnouncements((p) => p.filter((_, i) => i !== idx))} className="p-1 rounded text-rose-500 border border-rose-500/30">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Live Preview */}
                  <div
                    style={{
                      backgroundColor: ann.bg_color,
                      color: ann.text_color,
                      borderColor: ann.border_color,
                      borderWidth: `${ann.border_width}px`,
                      borderStyle: 'solid',
                      borderRadius: `${ann.border_radius}px`,
                      fontSize: `${ann.font_size}px`,
                      fontWeight: ann.font_weight,
                    }}
                    className="p-3"
                  >
                    <div className="font-extrabold">{ann.title || 'عنوان اطلاعیه'}</div>
                    <div className="opacity-90 mt-0.5">{ann.body || 'متن پیش‌نمایش اطلاعیه...'}</div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
                    <div className="md:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">عنوان</label>
                      <input
                        value={ann.title}
                        onChange={(e) =>
                          setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">حالت نمایش</label>
                      <select
                        value={ann.layout_mode}
                        onChange={(e) =>
                          setAnnouncements((p) =>
                            p.map((x, i) => (i === idx ? { ...x, layout_mode: e.target.value as 'full' | 'inline' } : x))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="full">تمام‌عرض</option>
                        <option value="inline">کنار هم (دوستونه)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">آیکون</label>
                      <select
                        value={ann.icon}
                        onChange={(e) =>
                          setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x)))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {ICONS.map((ic) => (
                          <option key={ic.key} value={ic.key}>
                            {ic.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-[11px] text-slate-500 mb-1">متن اطلاعیه</label>
                      <textarea
                        rows={2}
                        value={ann.body}
                        onChange={(e) =>
                          setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, body: e.target.value } : x)))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-500">متن:</label>
                      <input type="color" value={ann.text_color} onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, text_color: e.target.value } : x)))} />
                      <label className="text-[11px] text-slate-500">پس‌زمینه:</label>
                      <input type="color" value={ann.bg_color} onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, bg_color: e.target.value } : x)))} />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-500">کادر:</label>
                      <input type="color" value={ann.border_color} onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, border_color: e.target.value } : x)))} />
                      <input
                        type="number"
                        min={0}
                        max={8}
                        value={ann.border_width}
                        onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, border_width: Number(e.target.value) } : x)))}
                        className="w-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        title="ضخامت کادر"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">اندازه فونت / گردی گوشه</label>
                      <div className="flex gap-1.5">
                        <input type="number" min={11} max={24} value={ann.font_size} onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, font_size: Number(e.target.value) } : x)))} className="w-1/2 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" />
                        <input type="number" min={0} max={32} value={ann.border_radius} onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, border_radius: Number(e.target.value) } : x)))} className="w-1/2 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">ضخامت فونت</label>
                      <select
                        value={ann.font_weight}
                        onChange={(e) => setAnnouncements((p) => p.map((x, i) => (i === idx ? { ...x, font_weight: e.target.value } : x)))}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="400">معمولی (400)</option>
                        <option value="500">متوسط (500)</option>
                        <option value="600">نیمه‌ضخیم (600)</option>
                        <option value="700">ضخیم (700)</option>
                        <option value="800">فوق‌ضخیم (800)</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {blocks.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                هنوز بلوک محتوایی ثبت نشده است. با دکمه «افزودن بلوک محتوایی جدید» بخش‌هایی مانند درباره نمایش، بازیگران، عوامل و قوانین اضافه کنید.
              </div>
            ) : (
              blocks.map((blk, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400">بلوک #{idx + 1}</span>
                    <div className="flex items-center gap-1.5">
                      <label className="flex items-center gap-1 text-xs cursor-pointer ml-2">
                        <input
                          type="checkbox"
                          checked={Boolean(blk.is_active)}
                          onChange={(e) =>
                            setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, is_active: e.target.checked ? 1 : 0 } : x)))
                          }
                        />
                        فعال
                      </label>
                      <button type="button" onClick={() => setBlocks((p) => moveItem(p, idx, -1))} className="p-1 rounded border border-slate-300 dark:border-slate-700">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setBlocks((p) => moveItem(p, idx, 1))} className="p-1 rounded border border-slate-300 dark:border-slate-700">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setBlocks((p) => p.filter((_, i) => i !== idx))} className="p-1 rounded text-rose-500 border border-rose-500/30">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Live Preview */}
                  <div
                    style={{
                      backgroundColor: blk.bg_color,
                      color: blk.text_color,
                      borderColor: blk.border_color,
                      borderWidth: `${blk.border_width}px`,
                      borderStyle: 'solid',
                      borderRadius: `${blk.border_radius}px`,
                      padding: `${blk.padding_px}px`,
                      fontSize: `${blk.font_size}px`,
                      fontWeight: blk.font_weight,
                    }}
                  >
                    <div className="font-extrabold">{blk.title || 'عنوان بلوک'}</div>
                    <div className="opacity-90 mt-1 whitespace-pre-line">{blk.body || 'متن پیش‌نمایش بلوک محتوایی...'}</div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">نوع بلوک</label>
                      <select
                        value={blk.block_type}
                        onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, block_type: e.target.value } : x)))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {BLOCK_TYPES.map((bt) => (
                          <option key={bt.key} value={bt.key}>
                            {bt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">عنوان بلوک</label>
                      <input
                        value={blk.title}
                        onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">آیکون</label>
                      <select
                        value={blk.icon}
                        onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x)))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {ICONS.map((ic) => (
                          <option key={ic.key} value={ic.key}>
                            {ic.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-[11px] text-slate-500 mb-1">متن محتوا</label>
                      <textarea
                        rows={3}
                        value={blk.body}
                        onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, body: e.target.value } : x)))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-500">متن:</label>
                      <input type="color" value={blk.text_color} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, text_color: e.target.value } : x)))} />
                      <label className="text-[11px] text-slate-500">پس‌زمینه:</label>
                      <input type="color" value={blk.bg_color} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, bg_color: e.target.value } : x)))} />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-slate-500">کادر:</label>
                      <input type="color" value={blk.border_color} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, border_color: e.target.value } : x)))} />
                      <input type="number" min={0} max={8} value={blk.border_width} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, border_width: Number(e.target.value) } : x)))} className="w-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">فاصله داخلی / فونت / گردی</label>
                      <div className="flex gap-1">
                        <input type="number" min={8} max={48} value={blk.padding_px} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, padding_px: Number(e.target.value) } : x)))} className="w-1/3 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" title="Padding" />
                        <input type="number" min={11} max={24} value={blk.font_size} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, font_size: Number(e.target.value) } : x)))} className="w-1/3 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" title="Font size" />
                        <input type="number" min={0} max={32} value={blk.border_radius} onChange={(e) => setBlocks((p) => p.map((x, i) => (i === idx ? { ...x, border_radius: Number(e.target.value) } : x)))} className="w-1/3 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums" title="Radius" />
                      </div>
                    </div>
                    <div className="flex items-end">
                      <label className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-center font-bold cursor-pointer flex items-center justify-center gap-1">
                        <Upload className="w-3.5 h-3.5" />
                        {blk.image_url ? 'تغییر تصویر' : 'آپلود تصویر'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => e.target.files?.[0] && uploadBlockImage(e.target.files[0], idx)}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
          >
            بستن
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={saveAll}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            {saving ? 'در حال ذخیره...' : 'ذخیره اطلاعیه‌ها و بلوک‌ها'}
          </button>
        </div>
      </div>
    </div>
  );
};
