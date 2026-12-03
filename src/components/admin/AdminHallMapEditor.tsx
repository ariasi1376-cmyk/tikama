import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  Grid,
  Move,
  Plus,
  Save,
  Trash2,
  ZoomIn,
  ZoomOut,
  AlertCircle,
  Ban,
} from 'lucide-react';
import { apiRequest, formatNumberFa, formatToman } from '../../lib/api';
import type { HallMapRecord, HallMapSection } from '../../types/tikama';

const ZONE_LABELS: Record<HallMapSection['zone_type'], string> = {
  standard: 'عادی',
  vip: 'ویژه (VIP)',
  guest: 'مهمان',
  balcony: 'بالکن',
};

function getRowLabel(startLabel: string, offset: number): string {
  const code = (startLabel || 'A').toUpperCase().charCodeAt(0);
  if (code >= 65 && code <= 90) {
    return String.fromCharCode(65 + ((code - 65 + offset) % 26));
  }
  return `R${offset + 1}`;
}

export const AdminHallMapEditor: React.FC = () => {
  const [maps, setMaps] = useState<HallMapRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Designer state
  const [name, setName] = useState('');
  const [venueName, setVenueName] = useState('');
  const [city, setCity] = useState('تهران');
  const [stageLabel, setStageLabel] = useState('صحنه اجرا / STAGE');
  const [canvasWidth, setCanvasWidth] = useState(820);
  const [canvasHeight, setCanvasHeight] = useState(520);
  const [sections, setSections] = useState<HallMapSection[]>([]);
  const [disabledSeats, setDisabledSeats] = useState<string[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [zoom, setZoom] = useState(1);

  // Drag state
  const dragRef = useRef<{ secId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const loadMaps = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ maps: HallMapRecord[] }>('/api/admin/hall-maps');
      setMaps(res.maps || []);
    } catch (e: any) {
      setMessage({ type: 'err', text: e.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMaps();
  }, []);

  const openMapForEdit = (m: HallMapRecord) => {
    setEditingId(m.id);
    setName(m.name);
    setVenueName(m.venue_name || m.name);
    setCity(m.city || 'تهران');
    setStageLabel(m.stage_label || 'صحنه اجرا / STAGE');
    setCanvasWidth(m.canvas_width || 820);
    setCanvasHeight(m.canvas_height || 520);
    const parsedSecs: HallMapSection[] = JSON.parse(m.sections_json || '[]');
    setSections(parsedSecs);
    setDisabledSeats(JSON.parse(m.disabled_seats_json || '[]'));
    setSelectedSectionId(parsedSecs[0]?.id || null);
    setPreviewMode(false);
    setMessage(null);
  };

  const startNewMap = () => {
    const defaultSec: HallMapSection = {
      id: `sec-${Date.now()}`,
      name: 'جایگاه VIP',
      zone_type: 'vip',
      color: '#6366F1',
      price_toman: 950000,
      x: 160,
      y: 110,
      rows: 3,
      cols: 10,
      start_row_label: 'A',
      row_gap: 36,
      seat_gap: 44,
      aisle_after_col: 5,
      numbering_mode: 'auto',
    };
    setEditingId(0); // 0 = creating new
    setName('نقشه سالن جدید');
    setVenueName('تالار همایش');
    setCity('تهران');
    setStageLabel('صحنه اجرا / STAGE');
    setCanvasWidth(820);
    setCanvasHeight(520);
    setSections([defaultSec]);
    setDisabledSeats([]);
    setSelectedSectionId(defaultSec.id);
    setPreviewMode(false);
    setMessage(null);
  };

  const addSection = () => {
    const idx = sections.length;
    const newSec: HallMapSection = {
      id: `sec-${Date.now()}`,
      name: idx === 1 ? 'همکف استاندارد' : `بخش ${idx + 1}`,
      zone_type: idx === 1 ? 'standard' : 'balcony',
      color: idx === 1 ? '#10B981' : '#8B5CF6',
      price_toman: 550000,
      x: 150,
      y: Math.min(canvasHeight - 160, 110 + idx * 145),
      rows: 3,
      cols: 10,
      start_row_label: String.fromCharCode(65 + Math.min(20, idx * 4)),
      row_gap: 36,
      seat_gap: 44,
      aisle_after_col: 5,
      numbering_mode: 'auto',
    };
    setSections((prev) => [...prev, newSec]);
    setSelectedSectionId(newSec.id);
  };

  const updateSelectedSection = (patch: Partial<HallMapSection>) => {
    if (!selectedSectionId) return;
    setSections((prev) => prev.map((s) => (s.id === selectedSectionId ? { ...s, ...patch } : s)));
  };

  const deleteSection = (id: string) => {
    setSections((prev) => prev.filter((s) => s.id !== id));
    if (selectedSectionId === id) setSelectedSectionId(null);
  };

  const toggleSeatDisabled = (seatCode: string) => {
    if (previewMode) return;
    setDisabledSeats((prev) => (prev.includes(seatCode) ? prev.filter((c) => c !== seatCode) : [...prev, seatCode]));
  };

  const toggleRowDisabled = (sec: HallMapSection, rIdx: number) => {
    if (previewMode) return;
    const rowLabel = getRowLabel(sec.start_row_label, rIdx);
    const rowCodes: string[] = [];
    for (let c = 0; c < sec.cols; c++) {
      const seatNum = sec.numbering_mode === 'reverse' ? sec.cols - c : c + 1;
      rowCodes.push(`${rowLabel}-${seatNum}`);
    }
    const allDisabled = rowCodes.every((code) => disabledSeats.includes(code));
    setDisabledSeats((prev) =>
      allDisabled ? prev.filter((code) => !rowCodes.includes(code)) : Array.from(new Set([...prev, ...rowCodes]))
    );
  };

  const onSectionPointerDown = (e: React.PointerEvent, sec: HallMapSection) => {
    if (previewMode) return;
    e.stopPropagation();
    setSelectedSectionId(sec.id);
    dragRef.current = {
      secId: sec.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: sec.x,
      origY: sec.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const { secId, startX, startY, origX, origY } = dragRef.current;
    const dx = Math.round((e.clientX - startX) / zoom);
    const dy = Math.round((e.clientY - startY) / zoom);
    setSections((prev) =>
      prev.map((s) =>
        s.id === secId
          ? {
              ...s,
              x: Math.max(12, Math.min(canvasWidth - 120, origX + dx)),
              y: Math.max(70, Math.min(canvasHeight - 60, origY + dy)),
            }
          : s
      )
    );
  };

  const onCanvasPointerUp = () => {
    dragRef.current = null;
  };

  const totalActiveSeats = useMemo(() => {
    let total = 0;
    const disSet = new Set(disabledSeats);
    for (const sec of sections) {
      for (let r = 0; r < sec.rows; r++) {
        const rowLabel = getRowLabel(sec.start_row_label, r);
        for (let c = 0; c < sec.cols; c++) {
          const seatNum = sec.numbering_mode === 'reverse' ? sec.cols - c : c + 1;
          if (!disSet.has(`${rowLabel}-${seatNum}`)) total++;
        }
      }
    }
    return total;
  }, [sections, disabledSeats]);

  const handleSave = async () => {
    if (!name.trim()) {
      setMessage({ type: 'err', text: 'نام نقشه سالن را وارد کنید.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        name: name.trim(),
        venue_name: venueName.trim() || name.trim(),
        city: city.trim() || 'تهران',
        canvas_width: canvasWidth,
        canvas_height: canvasHeight,
        stage_label: stageLabel,
        sections,
        disabled_seats: disabledSeats,
      };
      if (editingId && editingId > 0) {
        await apiRequest(`/api/admin/hall-maps/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        setMessage({ type: 'ok', text: 'نقشه سالن با موفقیت به‌روزرسانی شد (سانس‌های قبلی بدون تغییر حفظ شدند).' });
      } else {
        const res = await apiRequest<{ id: number }>('/api/admin/hall-maps', { method: 'POST', body: JSON.stringify(payload) });
        setEditingId(res.id);
        setMessage({ type: 'ok', text: 'نقشه سالن جدید با موفقیت در دیتابیس ذخیره شد.' });
      }
      await loadMaps();
    } catch (e: any) {
      setMessage({ type: 'err', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async (id: number) => {
    try {
      await apiRequest(`/api/admin/hall-maps/${id}/clone`, { method: 'POST', body: JSON.stringify({}) });
      setMessage({ type: 'ok', text: 'نسخه جدید (کپی) از نقشه سالن ایجاد شد.' });
      await loadMaps();
    } catch (e: any) {
      setMessage({ type: 'err', text: e.message });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/admin/hall-maps/${id}`, { method: 'DELETE' });
      if (editingId === id) setEditingId(null);
      await loadMaps();
    } catch (e: any) {
      setMessage({ type: 'err', text: e.message });
    }
  };

  const activeSec = sections.find((s) => s.id === selectedSectionId) || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Grid className="w-5 h-5 text-[var(--tikama-primary)]" />
            طراح گرافیکی نقشه سالن‌ها (Drag & Drop)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            نقشه‌های سالن به‌صورت مستقل ذخیره می‌شوند و ویرایش آن‌ها هیچ تأثیری بر سانس‌های منتشرشده قبلی نمی‌گذارد.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {editingId !== null && (
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold hover:bg-slate-100 dark:hover:bg-white/10"
            >
              بازگشت به لیست نقشه‌ها
            </button>
          )}
          <button
            type="button"
            onClick={startNewMap}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--tikama-primary)] text-white text-xs font-bold hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            ایجاد نقشه سالن جدید
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold ${
            message.type === 'ok'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
          }`}
        >
          {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* List View */}
      {editingId === null && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {loading ? (
            <div className="col-span-full py-12 text-center text-sm text-slate-400">در حال بارگذاری نقشه‌های سالن...</div>
          ) : maps.length === 0 ? (
            <div className="col-span-full py-12 text-center text-sm text-slate-400">هنوز نقشه سالنی ثبت نشده است.</div>
          ) : (
            maps.map((m) => {
              const secs: HallMapSection[] = JSON.parse(m.sections_json || '[]');
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900 dark:text-white">{m.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {m.venue_name} · {m.city}
                        </p>
                      </div>
                      <span className="font-data text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                        v{m.version}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-4 text-xs">
                      <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-2.5">
                        <span className="text-slate-400 block text-[11px]">تعداد صندلی فعال</span>
                        <span className="font-data font-black text-slate-900 dark:text-white">{formatNumberFa(m.total_seats)}</span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-white/5 p-2.5">
                        <span className="text-slate-400 block text-[11px]">تعداد بخش‌ها</span>
                        <span className="font-data font-black text-slate-900 dark:text-white">{formatNumberFa(secs.length)} بخش</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => openMapForEdit(m)}
                      className="flex-1 py-2 rounded-xl bg-[var(--tikama-primary)] text-white text-xs font-bold hover:opacity-90"
                    >
                      ویرایش گرافیکی
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClone(m.id)}
                      title="ایجاد نسخه جدید (کپی)"
                      className="p-2 rounded-xl border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      title="حذف نقشه"
                      className="p-2 rounded-xl border border-rose-200 dark:border-rose-500/20 text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Visual Designer Workspace */}
      {editingId !== null && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Canvas Column */}
          <div className="lg:col-span-8 space-y-3">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addSection}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-500/20"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن بخش جدید
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode((p) => !p)}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    previewMode
                      ? 'bg-emerald-500 text-white border-emerald-500'
                      : 'border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  {previewMode ? 'خروج از پیش‌نمایش' : 'پیش‌نمایش نهایی'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-data text-slate-500">
                  صندلی فعال: <strong className="text-slate-900 dark:text-white">{formatNumberFa(totalActiveSeats)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(1))))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10"
                  title="کوچک‌نمایی"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-data w-10 text-center">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(1))))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10"
                  title="بزرگ‌نمایی"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--tikama-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'در حال ذخیره...' : 'ذخیره نقشه'}
                </button>
              </div>
            </div>

            {/* Interactive Drag & Drop Canvas */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0b0d14] overflow-auto p-4">
              <div
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                style={{
                  width: canvasWidth,
                  height: canvasHeight,
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top right',
                }}
                className="relative mx-auto rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-white dark:bg-[#111420] select-none"
              >
                {/* Stage Bar */}
                <div className="absolute top-3 left-1/2 -translate-x-1/2 w-2/3 h-10 rounded-xl bg-gradient-to-l from-indigo-600 to-violet-600 text-white flex items-center justify-center text-xs font-black tracking-wide shadow">
                  {stageLabel}
                </div>

                {/* Draggable Sections */}
                {sections.map((sec) => {
                  const isSel = sec.id === selectedSectionId && !previewMode;
                  return (
                    <div
                      key={sec.id}
                      onPointerDown={(e) => onSectionPointerDown(e, sec)}
                      style={{ left: sec.x, top: sec.y }}
                      className={`absolute p-2.5 rounded-xl border transition-shadow ${
                        previewMode ? 'cursor-default border-transparent' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isSel
                          ? 'border-[var(--tikama-primary)] ring-2 ring-[var(--tikama-primary)]/30 bg-slate-50/90 dark:bg-white/5 shadow-lg z-20'
                          : 'border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-[#171b29]/80 z-10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                          {!previewMode && <Move className="w-3 h-3 text-slate-400" />}
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sec.color }} />
                          <span>{sec.name}</span>
                        </div>
                        <span className="text-[10px] font-data text-slate-500">{formatToman(sec.price_toman)}</span>
                      </div>

                      <div className="flex flex-col" style={{ gap: Math.max(4, sec.row_gap - 28) }}>
                        {Array.from({ length: sec.rows }).map((_, rIdx) => {
                          const rowLabel = getRowLabel(sec.start_row_label, rIdx);
                          return (
                            <div key={rowLabel} className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={() => toggleRowDisabled(sec, rIdx)}
                                title="کلیک برای فعال/غیرفعال کردن کل ردیف"
                                className="w-5 h-5 rounded text-[10px] font-data font-bold text-slate-500 hover:bg-slate-200 dark:hover:bg-white/10"
                              >
                                {rowLabel}
                              </button>
                              <div className="flex items-center" style={{ gap: Math.max(3, sec.seat_gap - 34) }}>
                                {Array.from({ length: sec.cols }).map((__, cIdx) => {
                                  const seatNum = sec.numbering_mode === 'reverse' ? sec.cols - cIdx : cIdx + 1;
                                  const code = `${rowLabel}-${seatNum}`;
                                  const isDisabled = disabledSeats.includes(code);
                                  const hasAisle = sec.aisle_after_col && cIdx + 1 === sec.aisle_after_col;
                                  return (
                                    <React.Fragment key={code}>
                                      <button
                                        type="button"
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={() => toggleSeatDisabled(code)}
                                        title={`${code} — کلیک برای غیرفعال/فعال کردن صندلی`}
                                        style={{
                                          backgroundColor: isDisabled ? undefined : sec.color,
                                        }}
                                        className={`w-7 h-7 rounded-lg text-[10px] font-data font-bold flex items-center justify-center transition ${
                                          isDisabled
                                            ? 'bg-slate-200 dark:bg-white/5 text-slate-400 line-through border border-dashed border-slate-400'
                                            : 'text-white shadow-sm hover:opacity-85'
                                        }`}
                                      >
                                        {isDisabled ? <Ban className="w-3 h-3" /> : seatNum}
                                      </button>
                                      {hasAisle && <div className="w-4" />}
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              راهنما: برای جابه‌جایی هر بخش آن را با ماوس بکشید. با کلیک روی هر صندلی آن را غیرفعال (غیرقابل فروش) کنید و با کلیک روی حرف ردیف، کل ردیف را یکجا تغییر وضعیت دهید.
            </p>
          </div>

          {/* Properties Sidebar */}
          <div className="lg:col-span-4 space-y-4">
            {/* Map Metadata */}
            <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-4 space-y-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">مشخصات نقشه سالن</h3>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">نام نقشه</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">نام سالن / مجموعه</label>
                  <input
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">شهر</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">عنوان صحنه (Stage)</label>
                <input
                  value={stageLabel}
                  onChange={(e) => setStageLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">عرض بوم (px)</label>
                  <input
                    type="number"
                    min={500}
                    max={1400}
                    value={canvasWidth}
                    onChange={(e) => setCanvasWidth(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">ارتفاع بوم (px)</label>
                  <input
                    type="number"
                    min={360}
                    max={1000}
                    value={canvasHeight}
                    onChange={(e) => setCanvasHeight(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                  />
                </div>
              </div>
            </div>

            {/* Active Section Inspector */}
            {activeSec ? (
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141720] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">تنظیمات بخش انتخاب‌شده</h3>
                  <button
                    type="button"
                    onClick={() => deleteSection(activeSec.id)}
                    className="text-xs font-bold text-rose-500 hover:underline flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    حذف بخش
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">نام بخش</label>
                  <input
                    value={activeSec.name}
                    onChange={(e) => updateSelectedSection({ name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">نوع جایگاه</label>
                    <select
                      value={activeSec.zone_type}
                      onChange={(e) => updateSelectedSection({ zone_type: e.target.value as HallMapSection['zone_type'] })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                    >
                      {Object.entries(ZONE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">رنگ بخش</label>
                    <input
                      type="color"
                      value={activeSec.color}
                      onChange={(e) => updateSelectedSection({ color: e.target.value })}
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/15 bg-transparent cursor-pointer"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">قیمت پایه (تومان)</label>
                    <input
                      type="number"
                      step={10000}
                      value={activeSec.price_toman}
                      onChange={(e) => updateSelectedSection({ price_toman: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">حرف شروع ردیف</label>
                    <input
                      maxLength={2}
                      value={activeSec.start_row_label}
                      onChange={(e) => updateSelectedSection({ start_row_label: e.target.value.toUpperCase() || 'A' })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">تعداد ردیف</label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={activeSec.rows}
                      onChange={(e) => updateSelectedSection({ rows: Math.max(1, Math.min(15, Number(e.target.value))) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">تعداد صندلی در ردیف</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={activeSec.cols}
                      onChange={(e) => updateSelectedSection({ cols: Math.max(1, Math.min(20, Number(e.target.value))) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">راهرو بعد از ستون</label>
                    <input
                      type="number"
                      min={0}
                      max={activeSec.cols}
                      value={activeSec.aisle_after_col || 0}
                      onChange={(e) => updateSelectedSection({ aisle_after_col: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm font-data"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">الگوی شماره‌گذاری</label>
                    <select
                      value={activeSec.numbering_mode || 'auto'}
                      onChange={(e) => updateSelectedSection({ numbering_mode: e.target.value as 'auto' | 'reverse' })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-sm"
                    >
                      <option value="auto">خودکار (۱ تا N)</option>
                      <option value="reverse">معکوس (N تا ۱)</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-5 text-center text-xs text-slate-400">
                روی یکی از بخش‌های نقشه کلیک کنید تا تنظیمات آن نمایش داده شود.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
