import React, { useMemo, useRef, useState } from 'react';
import { CheckSquare, Copy, Lock, Maximize2, RotateCcw, Tag, Unlock, X, ZoomIn, ZoomOut } from 'lucide-react';
import { formatNumberFa, formatToman } from '../../lib/api';
import type {
  EventPricingRules,
  HallMapAisle,
  HallMapRecord,
  HallMapRow,
  HallMapSeat,
  HallMapSection,
} from '../../types/tikama';

interface ResolvedSeatNode {
  id: string;
  seat_code: string;
  row_id: string;
  row_name: string;
  section_id: string;
  section_name: string;
  section_color: string;
  seat_number: number;
  x: number;
  y: number;
  size: number;
  rotation: number;
}

function legacyRowLabel(startLabel: string, offset: number): string {
  const code = (startLabel || 'A').toUpperCase().charCodeAt(0);
  if (code >= 65 && code <= 90) {
    return String.fromCharCode(65 + ((code - 65 + offset) % 26));
  }
  return `R${offset + 1}`;
}

export function extractVisualHallData(hallMap: HallMapRecord | null | undefined) {
  if (!hallMap) {
    return {
      sections: [] as HallMapSection[],
      rows: [] as HallMapRow[],
      seats: [] as ResolvedSeatNode[],
      aisles: [] as HallMapAisle[],
      stageLabel: 'صحنه اجرا / STAGE',
      canvasWidth: 960,
      canvasHeight: 620,
    };
  }

  const sections: HallMapSection[] = JSON.parse(hallMap.sections_json || '[]');
  const rawRows: HallMapRow[] = JSON.parse(hallMap.rows_json || '[]');
  const rawSeats: HallMapSeat[] = JSON.parse(hallMap.seats_json || '[]');
  const aisles: HallMapAisle[] = JSON.parse(hallMap.aisles_json || '[]');
  const disabled: string[] = JSON.parse(hallMap.disabled_seats_json || '[]');
  const disabledSet = new Set(disabled);

  const secMap = new Map(sections.map((s) => [s.id, s]));
  const rowMap = new Map(rawRows.map((r) => [r.id, r]));

  const seats: ResolvedSeatNode[] = [];
  const rows: HallMapRow[] = [...rawRows];

  if (rawSeats.length > 0) {
    for (const s of rawSeats) {
      const seatNum = Number(s.seat_number);
      if (!Number.isFinite(seatNum) || seatNum < 1 || s.is_active === false) continue;
      const r = rowMap.get(s.row_id);
      if (r && r.is_active === false) continue;
      const sec = secMap.get(s.section_id || r?.section_id || '');
      const rowName = r?.name || s.row_label || 'A';
      const code = s.seat_code || `${rowName}-${seatNum}`;
      if (disabledSet.has(code)) continue;
      seats.push({
        id: s.id || code,
        seat_code: code,
        row_id: s.row_id || rowName,
        row_name: rowName,
        section_id: s.section_id || sec?.id || 'sec',
        section_name: sec?.name || s.section_name || 'سالن اصلی',
        section_color: s.color || sec?.color || '#10B981',
        seat_number: seatNum,
        x: Number(s.x || 0),
        y: Number(s.y || 0),
        size: Number(s.size || r?.seat_size || 28),
        rotation: Number(s.rotation ?? r?.rotation ?? 0),
      });
    }
  } else {
    sections.forEach((sec, secIdx) => {
      const rCount = Math.max(1, Number(sec.rows || 1));
      const cCount = Math.max(1, Number(sec.cols || 1));
      const rowGap = Number(sec.row_gap || 40);
      const seatGap = Number(sec.seat_gap || 36);
      const baseX = Number(sec.x || 100);
      const baseY = Number(sec.y || 120);

      for (let r = 0; r < rCount; r++) {
        const rName = legacyRowLabel(sec.start_row_label || 'A', r);
        const rId = `legacy_${sec.id}_${r}`;
        const rowY = baseY + r * rowGap;
        rows.push({
          id: rId,
          section_id: sec.id,
          name: rName,
          x: baseX,
          y: rowY,
          rotation: 0,
          seat_gap: seatGap,
          seat_size: 28,
          is_active: true,
          sort_order: secIdx * 100 + r,
        });
        for (let c = 1; c <= cCount; c++) {
          const seatNum = sec.numbering_mode === 'reverse' ? cCount - c + 1 : c;
          const code = `${rName}-${seatNum}`;
          if (disabledSet.has(code)) continue;
          const aisleShift = sec.aisle_after_col && c > sec.aisle_after_col ? 26 : 0;
          seats.push({
            id: code,
            seat_code: code,
            row_id: rId,
            row_name: rName,
            section_id: sec.id,
            section_name: sec.name,
            section_color: sec.color || '#10B981',
            seat_number: seatNum,
            x: baseX + (c - 1) * seatGap + aisleShift,
            y: rowY,
            size: 28,
            rotation: 0,
          });
        }
      }
    });
  }

  return {
    sections,
    rows: rows.filter((r) => r.is_active !== false),
    seats,
    aisles,
    stageLabel: hallMap.stage_label || 'صحنه اجرا / STAGE',
    canvasWidth: Math.max(640, hallMap.canvas_width || 960),
    canvasHeight: Math.max(420, hallMap.canvas_height || 620),
  };
}

export function computeSeatPrice(
  seat: Pick<ResolvedSeatNode, 'seat_code' | 'row_id' | 'row_name' | 'section_id' | 'section_name'>,
  rules: EventPricingRules
): { price: number; source: 'seat' | 'row' | 'section' | 'base' } {
  if (rules.seat_prices?.[seat.seat_code] != null && Number(rules.seat_prices[seat.seat_code]) >= 0) {
    return { price: Math.round(Number(rules.seat_prices[seat.seat_code])), source: 'seat' };
  }
  if (rules.row_prices?.[seat.row_id] != null && Number(rules.row_prices[seat.row_id]) >= 0) {
    return { price: Math.round(Number(rules.row_prices[seat.row_id])), source: 'row' };
  }
  if (rules.row_prices?.[seat.row_name] != null && Number(rules.row_prices[seat.row_name]) >= 0) {
    return { price: Math.round(Number(rules.row_prices[seat.row_name])), source: 'row' };
  }
  if (rules.section_prices?.[seat.section_id] != null && Number(rules.section_prices[seat.section_id]) >= 0) {
    return { price: Math.round(Number(rules.section_prices[seat.section_id])), source: 'section' };
  }
  if (rules.section_prices?.[seat.section_name] != null && Number(rules.section_prices[seat.section_name]) >= 0) {
    return { price: Math.round(Number(rules.section_prices[seat.section_name])), source: 'section' };
  }
  return { price: Math.max(0, Math.round(Number(rules.base_price_toman || 0))), source: 'base' };
}

interface Props {
  hallMap: HallMapRecord | null | undefined;
  rules: EventPricingRules;
  onChange: (next: EventPricingRules) => void;
  disabled?: boolean;
  allowPermanentLockEdit?: boolean;
}

const PERMANENT_LOCK_PRESET_REASONS = [
  'پشت دوربین / تجهیزات فنی',
  'دید نامناسب',
  'رزرو دائمی سالن',
  'مسدود توسط مدیریت',
];

export const SeatPricingVisualEditor: React.FC<Props> = ({
  hallMap,
  rules,
  onChange,
  disabled = false,
  allowPermanentLockEdit = true,
}) => {
  const visual = useMemo(() => extractVisualHallData(hallMap), [hallMap]);
  const [selectedSeatCodes, setSelectedSeatCodes] = useState<string[]>([]);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [bulkPriceInput, setBulkPriceInput] = useState<number>(rules.base_price_toman || 350000);
  const [copySourceSecId, setCopySourceSecId] = useState<string>('');
  const [copyTargetSecId, setCopyTargetSecId] = useState<string>('');
  const [lockReasonInput, setLockReasonInput] = useState<string>('رزرو دائمی سالن');
  const mapViewportRef = useRef<HTMLDivElement | null>(null);

  const permanentLockedList = useMemo(
    () => (Array.isArray(rules.permanent_locked_seats) ? rules.permanent_locked_seats : []),
    [rules.permanent_locked_seats]
  );
  const permanentLockedSet = useMemo(() => new Set(permanentLockedList), [permanentLockedList]);
  const permanentLockReasons = useMemo(
    () => rules.permanent_lock_reasons || {},
    [rules.permanent_lock_reasons]
  );

  const priceSummary = useMemo(() => {
    const sellable = visual.seats.filter((s) => !permanentLockedSet.has(s.seat_code));
    if (sellable.length === 0) return { min: 0, max: 0, sellableCount: 0, tiers: [] as number[] };
    const vals = sellable.map((s) => computeSeatPrice(s, rules).price);
    const unique = Array.from(new Set(vals)).sort((a, b) => a - b);
    return { min: unique[0] || 0, max: unique[unique.length - 1] || 0, sellableCount: sellable.length, tiers: unique };
  }, [visual.seats, rules, permanentLockedSet]);

  const setSectionPrice = (secId: string, val: string) => {
    const next = { ...rules.section_prices };
    if (val === '') delete next[secId];
    else next[secId] = Math.max(0, Math.round(Number(val)));
    onChange({ ...rules, section_prices: next });
  };

  const setRowPrice = (rowId: string, val: number | null) => {
    const next = { ...rules.row_prices };
    if (val === null) delete next[rowId];
    else next[rowId] = Math.max(0, Math.round(val));
    onChange({ ...rules, row_prices: next });
  };

  const applyPriceToSelectedSeats = (price: number | null) => {
    if (selectedSeatCodes.length === 0) return;
    const next = { ...rules.seat_prices };
    selectedSeatCodes.forEach((code) => {
      if (price === null) delete next[code];
      else next[code] = Math.max(0, Math.round(price));
    });
    onChange({ ...rules, seat_prices: next });
  };

  const applyPermanentLockToCodes = (codes: string[], lock: boolean) => {
    if (codes.length === 0) return;
    const nextSet = new Set(permanentLockedList);
    const nextReasons: Record<string, string> = { ...permanentLockReasons };
    const cleanReason = lockReasonInput.trim() || 'قفل دائمی توسط مدیریت';
    codes.forEach((code) => {
      if (lock) {
        nextSet.add(code);
        nextReasons[code] = cleanReason;
      } else {
        nextSet.delete(code);
        delete nextReasons[code];
      }
    });
    onChange({
      ...rules,
      permanent_locked_seats: Array.from(nextSet),
      permanent_lock_reasons: nextReasons,
    });
  };

  const selectWholeRow = (rowId: string) => {
    setSelectedRowId(rowId);
    const rowCodes = visual.seats.filter((s) => s.row_id === rowId).map((s) => s.seat_code);
    setSelectedSeatCodes(rowCodes);
  };

  const fitMapToViewport = () => {
    const vp = mapViewportRef.current;
    if (!vp) {
      setZoom(1);
      return;
    }
    const availW = Math.max(260, vp.clientWidth - 28);
    const scale = Math.min(1.1, Math.max(0.35, availW / visual.canvasWidth));
    setZoom(Number(scale.toFixed(2)));
  };

  const copySectionPricing = () => {
    if (!copySourceSecId || !copyTargetSecId || copySourceSecId === copyTargetSecId) return;
    const srcPrice = rules.section_prices[copySourceSecId] ?? rules.base_price_toman;
    onChange({
      ...rules,
      section_prices: {
        ...rules.section_prices,
        [copyTargetSecId]: srcPrice,
      },
    });
  };

  if (!hallMap) {
    return (
      <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-center text-sm text-slate-500">
        ابتدا نقشه سالن را انتخاب کنید تا قیمت‌گذاری بصری صندلی‌ها فعال شود.
      </div>
    );
  }

  const selectedRowObj = visual.rows.find((r) => r.id === selectedRowId) || null;

  return (
    <div className="space-y-4">
      {/* Priority Rules Header */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            ۴. قیمت پایه کل رویداد (تومان)
          </label>
          <input
            type="number"
            min={0}
            step={10000}
            disabled={disabled}
            value={rules.base_price_toman}
            onChange={(e) => onChange({ ...rules, base_price_toman: Math.max(0, Number(e.target.value)) })}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-sm tabular-nums"
          />
        </div>

        <div className="md:col-span-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
              اولویت محاسبه قیمت در سرور: ۱) صندلی ← ۲) ردیف ← ۳) بخش ← ۴) قیمت پایه
            </div>
            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
              محدوده قیمت فعلی: <strong className="text-emerald-600 dark:text-emerald-400">{formatToman(priceSummary.min)}</strong> تا{' '}
              <strong className="text-amber-600 dark:text-amber-400">{formatToman(priceSummary.max)}</strong> ({formatNumberFa(priceSummary.sellableCount)} صندلی قابل فروش
              {permanentLockedList.length > 0 ? ` · ${formatNumberFa(permanentLockedList.length)} صندلی قفل دائمی` : ''})
            </div>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  base_price_toman: rules.base_price_toman,
                  section_prices: {},
                  row_prices: {},
                  seat_prices: {},
                  permanent_locked_seats: permanentLockedList,
                  permanent_lock_reasons: permanentLockReasons,
                })
              }
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              بازنشانی به قیمت پایه
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls sidebar */}
        <div className="lg:col-span-4 space-y-3">
          {/* 3. Section Prices */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">۳. قیمت‌گذاری بر اساس بخش</div>
            {visual.sections.map((sec) => (
              <div key={sec.id} className="flex items-center gap-2 text-xs">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sec.color }} />
                <span className="flex-1 font-bold text-slate-700 dark:text-slate-300 truncate">{sec.name}</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  disabled={disabled}
                  placeholder={String(rules.base_price_toman)}
                  value={rules.section_prices[sec.id] ?? ''}
                  onChange={(e) => setSectionPrice(sec.id, e.target.value)}
                  className="w-28 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold tabular-nums text-xs"
                />
              </div>
            ))}

            {visual.sections.length > 1 && !disabled && (
              <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500">کپی قیمت بین بخش‌ها</div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={copySourceSecId}
                    onChange={(e) => setCopySourceSecId(e.target.value)}
                    className="flex-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                  >
                    <option value="">از بخش...</option>
                    {visual.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={copyTargetSecId}
                    onChange={(e) => setCopyTargetSecId(e.target.value)}
                    className="flex-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                  >
                    <option value="">به بخش...</option>
                    {visual.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={copySectionPricing}
                    className="p-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950"
                    title="کپی قیمت"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 2. Row Price */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">۲. قیمت‌گذاری ردیف</div>
            {selectedRowObj ? (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-amber-600 dark:text-amber-400">ردیف انتخاب‌شده: {selectedRowObj.name}</div>
                  <button
                    type="button"
                    onClick={() => selectWholeRow(selectedRowObj.id)}
                    className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold"
                  >
                    انتخاب کل ردیف
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    disabled={disabled}
                    value={rules.row_prices[selectedRowObj.id] ?? bulkPriceInput}
                    onChange={(e) => setRowPrice(selectedRowObj.id, Number(e.target.value))}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold tabular-nums"
                  />
                  {rules.row_prices[selectedRowObj.id] != null && !disabled && (
                    <button
                      type="button"
                      onClick={() => setRowPrice(selectedRowObj.id, null)}
                      className="px-2.5 py-1.5 rounded-lg text-rose-500 border border-rose-500/30 font-bold"
                    >
                      حذف
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">روی نام هر ردیف در نقشه کلیک کنید تا قیمت یا قفل کل ردیف را تنظیم کنید.</p>
            )}
          </div>

          {/* 1. Selected Seats Price */}
          <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                ۱. قیمت صندلی(های) انتخاب‌شده ({formatNumberFa(selectedSeatCodes.length)})
              </span>
              {selectedSeatCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSeatCodes([])}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  لغو انتخاب
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                step={10000}
                disabled={disabled}
                value={bulkPriceInput}
                onChange={(e) => setBulkPriceInput(Math.max(0, Number(e.target.value)))}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-xs tabular-nums"
              />
              <button
                type="button"
                disabled={disabled || selectedSeatCodes.length === 0}
                onClick={() => applyPriceToSelectedSeats(bulkPriceInput)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 disabled:opacity-40 text-white font-bold text-xs"
              >
                اعمال قیمت
              </button>
            </div>
            {selectedSeatCodes.length > 0 && !disabled && (
              <button
                type="button"
                onClick={() => applyPriceToSelectedSeats(null)}
                className="w-full py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300"
              >
                حذف قیمت اختصاصی صندلی‌های انتخاب‌شده (بازگشت به ردیف/بخش)
              </button>
            )}
            <p className="text-[11px] text-slate-500">
              نکته: در موبایل دکمه «انتخاب چندتایی لمسی» را فعال کنید یا در دسکتاپ کلید Shift را نگه دارید و کلیک کنید.
            </p>
          </div>

          {/* Permanent Seat Lock Control Card (Event-Scoped, Solid Black #09090B) */}
          <div className="p-4 rounded-xl bg-zinc-950 text-zinc-100 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold flex items-center gap-1.5 text-white">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                قفل دائمی صندلی (مخصوص این رویداد)
              </span>
              <span className="text-[11px] font-bold text-zinc-400 tabular-nums">
                {formatNumberFa(permanentLockedList.length)} قفل دائمی
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              صندلی‌های قفل دائمی با رنگ <strong className="text-white">مشکی</strong> در تمام سانس‌های این رویداد نمایش داده می‌شوند و برای کاربران عادی، نمایندگان فروش و مهمان کاملاً غیرقابل انتخاب هستند (نقشه اصلی سالن تغییری نمی‌کند).
            </p>

            {allowPermanentLockEdit && (
              <>
                <div className="space-y-1.5">
                  <label className="block text-[11px] text-zinc-400">دلیل قفل دائمی (اختیاری)</label>
                  <input
                    value={lockReasonInput}
                    onChange={(e) => setLockReasonInput(e.target.value)}
                    placeholder="مثلاً: پشت دوربین، دید نامناسب، رزرو سالن..."
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white"
                  />
                  <div className="flex flex-wrap gap-1">
                    {PERMANENT_LOCK_PRESET_REASONS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLockReasonInput(preset)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                          lockReasonInput === preset
                            ? 'bg-amber-500 text-zinc-950 border-amber-500'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-zinc-500'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={selectedSeatCodes.length === 0}
                    onClick={() => applyPermanentLockToCodes(selectedSeatCodes, true)}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-35 text-xs font-extrabold flex items-center justify-center gap-1"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    قفل دائمی ({formatNumberFa(selectedSeatCodes.length)})
                  </button>
                  <button
                    type="button"
                    disabled={selectedSeatCodes.length === 0}
                    onClick={() => applyPermanentLockToCodes(selectedSeatCodes, false)}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-zinc-600 text-zinc-200 hover:bg-zinc-800 disabled:opacity-35 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    حذف قفل دائمی
                  </button>
                </div>
              </>
            )}

            {permanentLockedList.length > 0 && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                <div className="text-[11px] font-bold text-zinc-400">صندلی‌های قفل دائمی این رویداد:</div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {permanentLockedList.map((code) => (
                    <span
                      key={code}
                      title={permanentLockReasons[code] || 'قفل دائمی توسط مدیریت'}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-700 text-[11px] font-bold text-zinc-100"
                    >
                      <Lock className="w-2.5 h-2.5 text-amber-400" />
                      {code}
                      {allowPermanentLockEdit && (
                        <button
                          type="button"
                          onClick={() => applyPermanentLockToCodes([code], false)}
                          title="آزادسازی قفل دائمی"
                          className="text-zinc-400 hover:text-rose-400 mr-0.5"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Visual Map with Touch-Friendly Multi-Select & Zoom Bar */}
        <div className="lg:col-span-8 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMultiSelectMode((m) => !m)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  multiSelectMode
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {multiSelectMode ? 'انتخاب چندتایی فعال است' : 'انتخاب چندتایی لمسی'}
              </button>
              {selectedSeatCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSeatCodes([])}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500"
                >
                  پاک کردن انتخاب ({formatNumberFa(selectedSeatCodes.length)})
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1 font-bold text-zinc-900 dark:text-zinc-100">
                  <span className="w-3.5 h-3.5 rounded bg-[#09090B] border border-zinc-500 inline-block" />
                  قفل دائمی
                </span>
              </div>
              <div className="flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-0.5 bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.35, +(z - 0.15).toFixed(2)))}
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  title="کوچک‌نمایی"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold w-9 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  title="بزرگ‌نمایی"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={fitMapToViewport}
                  className="p-1 border-r border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400"
                  title="تناسب با صفحه"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div
            ref={mapViewportRef}
            className="overflow-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-3"
            style={{ maxHeight: 540 }}
          >
            <div
              className="relative origin-top-left"
              style={{
                width: visual.canvasWidth,
                height: visual.canvasHeight,
                transform: `scale(${zoom})`,
                marginBottom: Math.max(0, Math.round(visual.canvasHeight * (zoom - 1))),
              }}
            >
              <div
                className="absolute left-1/2 -translate-x-1/2 top-3 px-14 py-2 rounded-b-3xl bg-amber-500/20 border border-amber-500/40 text-amber-300 font-extrabold text-xs text-center"
                style={{ minWidth: 280 }}
              >
                {visual.stageLabel}
              </div>

              {/* Aisles */}
              {visual.aisles.map((a) => (
                <div
                  key={a.id}
                  className="absolute rounded-xl bg-slate-800/35 border border-dashed border-slate-600/50 flex items-center justify-center pointer-events-none"
                  style={{ left: a.x, top: a.y, width: a.width, height: a.height }}
                >
                  <span
                    className="text-[10px] font-bold text-slate-400 whitespace-nowrap"
                    style={{ transform: a.orientation === 'vertical' ? 'rotate(-90deg)' : 'none' }}
                  >
                    {a.label || 'راهرو'}
                  </span>
                </div>
              ))}

              {/* Row Labels */}
              {visual.rows.map((r) => {
                const hasRowPrice = rules.row_prices[r.id] != null;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      if (multiSelectMode) {
                        selectWholeRow(r.id);
                      } else {
                        setSelectedRowId(r.id);
                      }
                    }}
                    onDoubleClick={() => selectWholeRow(r.id)}
                    title="کلیک: قیمت‌گذاری ردیف | دابل‌کلیک یا حالت چندتایی: انتخاب همه صندلی‌های ردیف"
                    className={`absolute -translate-x-full px-2 py-0.5 rounded-lg text-[11px] font-extrabold transition-colors ${
                      selectedRowId === r.id
                        ? 'bg-amber-500 text-slate-950'
                        : hasRowPrice
                          ? 'bg-emerald-500/30 text-emerald-300 border border-emerald-400/50'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                    style={{ left: Math.max(66, r.x - 10), top: r.y + 2 }}
                  >
                    {r.name}
                  </button>
                );
              })}

              {/* Seats */}
              {visual.seats.map((seat) => {
                const { price, source } = computeSeatPrice(seat, rules);
                const isPermLocked = permanentLockedSet.has(seat.seat_code);
                const isSel = selectedSeatCodes.includes(seat.seat_code);
                const shortK = price >= 1000 ? `${Math.round(price / 1000)}K` : String(price);
                return (
                  <button
                    key={seat.seat_code}
                    type="button"
                    onClick={(e) => {
                      if (multiSelectMode || e.shiftKey || e.ctrlKey || e.metaKey) {
                        setSelectedSeatCodes((prev) =>
                          prev.includes(seat.seat_code)
                            ? prev.filter((c) => c !== seat.seat_code)
                            : [...prev, seat.seat_code]
                        );
                      } else {
                        setSelectedSeatCodes([seat.seat_code]);
                        setBulkPriceInput(price);
                      }
                    }}
                    title={
                      isPermLocked
                        ? `${seat.section_name} · ردیف ${seat.row_name} · صندلی ${seat.seat_number}\nقفل دائمی توسط مدیریت (${permanentLockReasons[seat.seat_code] || 'غیرقابل فروش'})`
                        : `${seat.section_name} · ردیف ${seat.row_name} · صندلی ${seat.seat_number}\nقیمت: ${formatToman(price)} (${
                            source === 'seat' ? 'اختصاصی صندلی' : source === 'row' ? 'قیمت ردیف' : source === 'section' ? 'قیمت بخش' : 'قیمت پایه'
                          })`
                    }
                    className={`absolute rounded-lg flex flex-col items-center justify-center leading-none transition-transform hover:scale-110 ${
                      isSel ? 'ring-2 ring-amber-400 z-20 scale-105' : 'z-10'
                    } ${!isPermLocked && source === 'seat' ? 'ring-1 ring-amber-300' : ''} ${
                      isPermLocked ? 'border border-zinc-500' : ''
                    }`}
                    style={{
                      left: seat.x,
                      top: seat.y,
                      width: Math.max(26, seat.size),
                      height: Math.max(26, seat.size),
                      transform: seat.rotation ? `rotate(${seat.rotation}deg)` : undefined,
                      backgroundColor: isPermLocked ? '#09090B' : seat.section_color,
                      color: '#FFFFFF',
                    }}
                  >
                    <span className="text-[9px] font-extrabold tabular-nums">{seat.seat_number}</span>
                    {isPermLocked ? (
                      <Lock className="w-2.5 h-2.5 text-zinc-300 mt-0.5" />
                    ) : (
                      <span className="text-[7px] opacity-85 tabular-nums">{shortK}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
