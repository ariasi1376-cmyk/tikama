import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import {
  formatJalaliString,
  getJalaliWeekday,
  getTodayJalali,
  gregorianToJalali,
  JALALI_MONTHS,
  JALALI_WEEKDAYS_FULL,
  JALALI_WEEKDAYS_SHORT,
  jalaliMonthLength,
  jalaliToGregorianIsoDate,
  pad2,
  tehranLocalToUtcIso,
} from '../lib/jalali';

export interface JalaliDateTimeValue {
  gregorianDate: string; // YYYY-MM-DD
  jalaliDate: string; // YYYY/MM/DD
  time: string; // HH:mm
  utcIso: string; // ISO UTC corresponding to Asia/Tehran +03:30
}

interface Props {
  label?: string;
  gregorianDate: string;
  jalaliDate?: string;
  time?: string;
  showTime?: boolean;
  clearable?: boolean;
  optional?: boolean;
  placeholder?: string;
  onChange: (val: JalaliDateTimeValue) => void;
  onClear?: () => void;
}

function toFa(v: string | number): string {
  return String(v ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

export const JalaliDateTimePicker: React.FC<Props> = ({
  label,
  gregorianDate,
  jalaliDate,
  time = '20:00',
  showTime = true,
  clearable = false,
  optional = false,
  placeholder = 'انتخاب تاریخ و ساعت شمسی',
  onChange,
  onClear,
}) => {
  const initialJalali = useMemo(() => {
    if (gregorianDate && /^\d{4}-\d{2}-\d{2}$/.test(gregorianDate)) {
      const [gy, gm, gd] = gregorianDate.split('-').map(Number);
      return gregorianToJalali(gy, gm, gd);
    }
    return getTodayJalali();
  }, [gregorianDate]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialJalali.jy);
  const [viewMonth, setViewMonth] = useState(initialJalali.jm);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Sync displayed calendar month/year whenever external prop changes
  useEffect(() => {
    setViewYear(initialJalali.jy);
    setViewMonth(initialJalali.jm);
  }, [initialJalali.jy, initialJalali.jm]);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  const [selHour, selMinute] = useMemo(() => {
    const clean = (time || '20:00').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    const parts = clean.split(':');
    return [
      pad2(Math.min(23, Math.max(0, Number(parts[0] ?? 20)))),
      pad2(Math.min(59, Math.max(0, Number(parts[1] ?? 0)))),
    ];
  }, [time]);

  const daysInMonth = jalaliMonthLength(viewYear, viewMonth);
  const firstWeekday = getJalaliWeekday(viewYear, viewMonth, 1);
  const today = getTodayJalali();

  const yearOptions = useMemo(() => {
    const start = Math.min(today.jy - 2, viewYear - 1);
    const end = Math.max(today.jy + 5, viewYear + 2);
    const list: number[] = [];
    for (let y = start; y <= end; y += 1) list.push(y);
    return list;
  }, [today.jy, viewYear]);

  const emitSelection = (jy: number, jm: number, jd: number, h: string, m: string) => {
    const clampedDay = Math.min(jd, jalaliMonthLength(jy, jm));
    const gDate = jalaliToGregorianIsoDate(jy, jm, clampedDay);
    const jDate = formatJalaliString(jy, jm, clampedDay);
    const tStr = `${h}:${m}`;
    const utcIso = tehranLocalToUtcIso(gDate, tStr);
    onChange({ gregorianDate: gDate, jalaliDate: jDate, time: tStr, utcIso });
  };

  const selectDay = (day: number) => {
    emitSelection(viewYear, viewMonth, day, selHour, selMinute);
    if (!showTime) setOpen(false);
  };

  const changeMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m > 12) {
      m = 1;
      y += 1;
    } else if (m < 1) {
      m = 12;
      y -= 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  const selectedWeekdayFa = gregorianDate
    ? JALALI_WEEKDAYS_FULL[getJalaliWeekday(initialJalali.jy, initialJalali.jm, initialJalali.jd)] || ''
    : '';

  const displayText = gregorianDate
    ? `${selectedWeekdayFa ? `${selectedWeekdayFa} ` : ''}${toFa(
        jalaliDate || formatJalaliString(initialJalali.jy, initialJalali.jm, initialJalali.jd)
      )}${showTime ? ` · ساعت ${toFa(selHour)}:${toFa(selMinute)}` : ''}`
    : '';

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
          {label}
        </label>
      )}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0f1117] text-xs sm:text-sm text-right hover:border-[var(--tikama-primary)] transition cursor-pointer"
        >
          <span
            className={`font-data truncate ${
              displayText ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {displayText || placeholder}
          </span>
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
        {(clearable || optional) && gregorianDate && (
          <button
            type="button"
            onClick={() => {
              if (onClear) {
                onClear();
              } else {
                onChange({ gregorianDate: '', jalaliDate: '', time: '', utcIso: '' });
              }
              setOpen(false);
            }}
            title="پاک کردن تاریخ"
            className="p-2.5 rounded-xl border border-slate-200 dark:border-white/15 text-slate-500 hover:text-rose-500 hover:border-rose-300 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute z-50 mt-2 right-0 w-80 max-w-[92vw] rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#161925] shadow-2xl p-4 space-y-3">
          {/* Quick Jalali Day / Month / Year Selectors (Zero Manual Typing) */}
          <div className="grid grid-cols-3 gap-1.5">
            <select
              aria-label="روز"
              value={gregorianDate ? Math.min(initialJalali.jd, daysInMonth) : today.jd}
              onChange={(e) => emitSelection(viewYear, viewMonth, Number(e.target.value), selHour, selMinute)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-bold text-slate-900 dark:text-white font-data focus:outline-none"
            >
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  روز {toFa(d)}
                </option>
              ))}
            </select>

            <select
              aria-label="ماه"
              value={viewMonth}
              onChange={(e) => {
                const nextM = Number(e.target.value);
                setViewMonth(nextM);
                if (gregorianDate) emitSelection(viewYear, nextM, initialJalali.jd, selHour, selMinute);
              }}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-bold text-slate-900 dark:text-white focus:outline-none"
            >
              {JALALI_MONTHS.map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>

            <select
              aria-label="سال"
              value={viewYear}
              onChange={(e) => {
                const nextY = Number(e.target.value);
                setViewYear(nextY);
                if (gregorianDate) emitSelection(nextY, viewMonth, initialJalali.jd, selHour, selMinute);
              }}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-bold text-slate-900 dark:text-white font-data focus:outline-none"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {toFa(y)}
                </option>
              ))}
            </select>
          </div>

          {/* Header Month & Year Navigation */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
              title="ماه قبل"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              {JALALI_MONTHS[viewMonth - 1]} {toFa(viewYear)}
            </div>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
              title="ماه بعد"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {JALALI_WEEKDAYS_SHORT.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: firstWeekday }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const isSelected =
                Boolean(gregorianDate) &&
                initialJalali.jy === viewYear &&
                initialJalali.jm === viewMonth &&
                initialJalali.jd === day;
              const isToday = today.jy === viewYear && today.jm === viewMonth && today.jd === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={`h-8 rounded-lg text-xs font-data transition cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--tikama-primary)] text-white font-bold shadow'
                      : isToday
                        ? 'border border-[var(--tikama-primary)] text-[var(--tikama-primary)] font-bold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  {toFa(day)}
                </button>
              );
            })}
          </div>

          {/* 24-Hour Time Picker (Hour & Minute) */}
          {showTime && (
            <div className="pt-2.5 border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Clock className="w-4 h-4 text-[var(--tikama-primary)]" />
                <span>ساعت و دقیقه (۲۴ ساعته):</span>
              </div>
              <div className="flex items-center gap-1.5 font-data" dir="ltr">
                <select
                  aria-label="ساعت"
                  value={selHour}
                  onChange={(e) => emitSelection(initialJalali.jy, initialJalali.jm, initialJalali.jd, e.target.value, selMinute)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-bold text-slate-900 dark:text-white"
                >
                  {Array.from({ length: 24 }, (_, h) => pad2(h)).map((h) => (
                    <option key={h} value={h}>
                      {toFa(h)}
                    </option>
                  ))}
                </select>
                <span className="font-bold text-slate-700 dark:text-slate-200">:</span>
                <select
                  aria-label="دقیقه"
                  value={selMinute}
                  onChange={(e) => emitSelection(initialJalali.jy, initialJalali.jm, initialJalali.jd, selHour, e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0f1117] text-xs font-bold text-slate-900 dark:text-white"
                >
                  {Array.from({ length: 60 }, (_, m) => pad2(m)).map((m) => (
                    <option key={m} value={m}>
                      {toFa(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Footer Shortcuts */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => {
                setViewYear(today.jy);
                setViewMonth(today.jm);
                emitSelection(today.jy, today.jm, today.jd, selHour, selMinute);
              }}
              className="text-xs font-semibold text-[var(--tikama-primary)] hover:underline cursor-pointer"
            >
              انتخاب امروز
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--tikama-primary)] text-white text-xs font-bold cursor-pointer"
            >
              تأیید و بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
