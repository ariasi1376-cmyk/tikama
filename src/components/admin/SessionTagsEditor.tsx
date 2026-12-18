import React, { useState } from 'react';
import { Plus, Tag as TagIcon, X } from 'lucide-react';
import type { SessionTag } from '../../types/tikama';

export const SESSION_TAG_COLORS: Array<{
  key: SessionTag['color'];
  label: string;
  swatch: string;
  chipClass: string;
}> = [
  {
    key: 'violet',
    label: 'بنفش',
    swatch: 'bg-violet-500',
    chipClass:
      'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25',
  },
  {
    key: 'rose',
    label: 'قرمز',
    swatch: 'bg-rose-500',
    chipClass:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
  {
    key: 'amber',
    label: 'طلایی',
    swatch: 'bg-amber-500',
    chipClass:
      'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
  },
  {
    key: 'emerald',
    label: 'سبز',
    swatch: 'bg-emerald-500',
    chipClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  {
    key: 'sky',
    label: 'آبی',
    swatch: 'bg-sky-500',
    chipClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  {
    key: 'slate',
    label: 'خاکستری',
    swatch: 'bg-slate-500',
    chipClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
  },
];

export function getSessionTagChipClass(color?: string): string {
  const found = SESSION_TAG_COLORS.find((c) => c.key === color);
  return found ? found.chipClass : SESSION_TAG_COLORS[0].chipClass;
}

interface SessionTagsEditorProps {
  tags: SessionTag[];
  onChange: (next: SessionTag[]) => void;
  compact?: boolean;
}

export const SessionTagsEditor: React.FC<SessionTagsEditorProps> = ({
  tags,
  onChange,
  compact = false,
}) => {
  const [draftLabel, setDraftLabel] = useState('');
  const [draftColor, setDraftColor] = useState<SessionTag['color']>('violet');

  const handleAdd = () => {
    const clean = draftLabel.trim().slice(0, 64);
    if (!clean) return;
    const next: SessionTag[] = [
      ...tags,
      {
        label: clean,
        color: draftColor,
        sort_order: tags.length,
      },
    ];
    onChange(next);
    setDraftLabel('');
  };

  const handleUpdateTag = (idx: number, patch: Partial<SessionTag>) => {
    onChange(tags.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const handleRemove = (idx: number) => {
    onChange(
      tags
        .filter((_, i) => i !== idx)
        .map((t, i) => ({ ...t, sort_order: i }))
    );
  };

  return (
    <div
      className={`${compact ? 'p-3' : 'p-3.5'} rounded-xl bg-white dark:bg-[#0f1117] border border-slate-200 dark:border-white/10 space-y-2.5 text-xs`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
          <TagIcon className="w-3.5 h-3.5 text-violet-500" />
          <span>تگ‌های اختیاری سانس (امکان افزودن تعداد نامحدود یا خالی گذاشتن)</span>
        </div>
        {tags.length > 0 && (
          <span className="text-[11px] font-semibold text-slate-500">
            {tags.length.toLocaleString('fa-IR')} تگ فعال
          </span>
        )}
      </div>

      {/* Add new tag bar */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={draftLabel}
          maxLength={64}
          onChange={(e) => setDraftLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="عنوان تگ (مثلاً: سانس فوق‌العاده، تمدید شد، VIP...)"
          className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#141720] text-xs"
        />
        <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-50 dark:bg-[#141720] border border-slate-200 dark:border-white/10">
          {SESSION_TAG_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setDraftColor(c.key)}
              title={c.label}
              className={`w-4 h-4 rounded-full ${c.swatch} cursor-pointer transition ${
                draftColor === c.key
                  ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white scale-110'
                  : 'opacity-70 hover:opacity-100'
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draftLabel.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white font-bold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن تگ
        </button>
      </div>

      {/* Existing tags editable list */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {tags.map((t, idx) => (
            <div
              key={t.id ? `tag-${t.id}` : `new-${idx}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${getSessionTagChipClass(t.color)}`}
            >
              <input
                type="text"
                value={t.label}
                maxLength={64}
                onChange={(e) => handleUpdateTag(idx, { label: e.target.value })}
                aria-label="ویرایش عنوان تگ"
                className="bg-transparent font-bold text-[11px] focus:outline-none min-w-[60px] max-w-[160px]"
                style={{ width: `${Math.max(5, Math.min(20, (t.label || '').length + 1))}ch` }}
              />
              <select
                value={t.color || 'violet'}
                onChange={(e) => handleUpdateTag(idx, { color: e.target.value as SessionTag['color'] })}
                aria-label="تغییر رنگ تگ"
                className="bg-transparent text-[10px] font-semibold focus:outline-none cursor-pointer"
              >
                {SESSION_TAG_COLORS.map((c) => (
                  <option key={c.key} value={c.key} className="text-slate-900 bg-white">
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleRemove(idx)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                title="حذف تگ"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
