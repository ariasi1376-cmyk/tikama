import React, { useMemo, useState } from 'react';
import { Compass, ExternalLink, MapPin, Navigation, RotateCcw } from 'lucide-react';
import { extractCoordsFromNeshanUrl, resolveSafeNeshanUrl } from '../../lib/api';

export interface VenueFormValue {
  venue_name: string;
  complex_name: string;
  province: string;
  city: string;
  district: string;
  address: string;
  postal_code: string;
  phone: string;
  venue_description: string;
  neshan_code: string;
  neshan_url: string;
  geo_lat: number | null;
  geo_lng: number | null;
}

export const EMPTY_VENUE_FORM: VenueFormValue = {
  venue_name: '',
  complex_name: '',
  province: '',
  city: 'تهران',
  district: '',
  address: '',
  postal_code: '',
  phone: '',
  venue_description: '',
  neshan_code: '',
  neshan_url: '',
  geo_lat: null,
  geo_lng: null,
};

const IRAN_CITY_PRESETS: { label: string; province: string; city: string; lat: number; lng: number }[] = [
  { label: 'تهران', province: 'تهران', city: 'تهران', lat: 35.6997, lng: 51.3381 },
  { label: 'مشهد', province: 'خراسان رضوی', city: 'مشهد', lat: 36.2972, lng: 59.6067 },
  { label: 'اصفهان', province: 'اصفهان', city: 'اصفهان', lat: 32.6546, lng: 51.668 },
  { label: 'شیراز', province: 'فارس', city: 'شیراز', lat: 29.5926, lng: 52.5836 },
  { label: 'تبریز', province: 'آذربایجان شرقی', city: 'تبریز', lat: 38.0792, lng: 46.2887 },
  { label: 'کرج', province: 'البرز', city: 'کرج', lat: 35.84, lng: 50.9391 },
  { label: 'رشت', province: 'گیلان', city: 'رشت', lat: 37.2808, lng: 49.5832 },
  { label: 'اهواز', province: 'خوزستان', city: 'اهواز', lat: 31.3183, lng: 48.6706 },
  { label: 'کیش', province: 'هرمزگان', city: 'کیش', lat: 26.5326, lng: 53.9803 },
];

const PROVINCE_LIST = [
  'تهران',
  'البرز',
  'اصفهان',
  'خراسان رضوی',
  'فارس',
  'آذربایجان شرقی',
  'گیلان',
  'مازندران',
  'خوزستان',
  'قم',
  'یزد',
  'کرمان',
  'هرمزگان',
  'آذربایجان غربی',
  'کردستان',
  'کرمانشاه',
  'گلستان',
  'سمنان',
  'مرکزی',
  'همدان',
  'زنجان',
  'قزوین',
  'اردبیل',
  'لرستان',
  'بوشهر',
  'سیستان و بلوچستان',
  'چهارمحال و بختیاری',
  'ایلام',
  'کهگیلویه و بویراحمد',
  'خراسان شمالی',
  'خراسان جنوبی',
];

interface AdminVenueFormFieldsProps {
  value: VenueFormValue;
  onChange: (next: VenueFormValue) => void;
  title?: string;
  compact?: boolean;
  readOnlyHint?: string;
}

export const AdminVenueFormFields: React.FC<AdminVenueFormFieldsProps> = ({
  value,
  onChange,
  title = 'مشخصات کامل محل اجرا و مسیریابی نشان',
  compact = false,
  readOnlyHint,
}) => {
  const [showCoordPicker, setShowCoordPicker] = useState(false);

  const patch = (partial: Partial<VenueFormValue>) => {
    onChange({ ...value, ...partial });
  };

  const resolvedNeshan = useMemo(
    () =>
      resolveSafeNeshanUrl({
        neshan_url: value.neshan_url,
        neshan_code: value.neshan_code,
        geo_lat: value.geo_lat,
        geo_lng: value.geo_lng,
      }),
    [value.neshan_url, value.neshan_code, value.geo_lat, value.geo_lng]
  );

  // Local fine-tune radar grid centered on current coords or selected city center
  const activePreset = useMemo(
    () => IRAN_CITY_PRESETS.find((c) => c.city === value.city) || IRAN_CITY_PRESETS[0],
    [value.city]
  );
  const centerLat = value.geo_lat ?? activePreset.lat;
  const centerLng = value.geo_lng ?? activePreset.lng;

  const handleNeshanUrlChange = (raw: string) => {
    const extracted = extractCoordsFromNeshanUrl(raw);
    if (extracted) {
      patch({ neshan_url: raw, geo_lat: extracted.lat, geo_lng: extracted.lng });
    } else {
      patch({ neshan_url: raw });
    }
  };

  const handleRadarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    // +/- 0.08 deg (~9km) span around active center
    const lat = Number((centerLat + (0.5 - ny) * 0.16).toFixed(6));
    const lng = Number((centerLng + (nx - 0.5) * 0.16).toFixed(6));
    patch({ geo_lat: lat, geo_lng: lng });
  };

  return (
    <div className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0D14] space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[var(--tikama-primary)] shrink-0" />
          <span className="font-extrabold text-slate-900 dark:text-white text-sm">{title}</span>
        </div>
        {resolvedNeshan ? (
          <a
            href={resolvedNeshan}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3B6BFF]/15 text-[#3B6BFF] font-bold hover:bg-[#3B6BFF]/25 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>پیش‌نمایش مسیریابی نشان</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        ) : (
          <span className="text-[11px] text-slate-400">
            بدون لینک یا مختصات نشان (دکمه نشان در صفحه رویداد نمایش داده نمی‌شود)
          </span>
        )}
      </div>

      {readOnlyHint && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
          {readOnlyHint}
        </div>
      )}

      <div className={`grid grid-cols-1 sm:grid-cols-2 ${compact ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3`}>
        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نام سالن *</label>
          <input
            value={value.venue_name}
            onChange={(e) => patch({ venue_name: e.target.value })}
            placeholder="مثلاً: سالن اصلی / تالار وحدت"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نام مجموعه یا مجتمع فرهنگی</label>
          <input
            value={value.complex_name}
            onChange={(e) => patch({ complex_name: e.target.value })}
            placeholder="مثلاً: مجموعه تئاتر شهر / فرهنگسرای نیاوران"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">استان</label>
          <input
            list="tikama-provinces-list"
            value={value.province}
            onChange={(e) => patch({ province: e.target.value })}
            placeholder="مثلاً: تهران"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
          <datalist id="tikama-provinces-list">
            {PROVINCE_LIST.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">شهر *</label>
          <input
            value={value.city}
            onChange={(e) => patch({ city: e.target.value })}
            placeholder="تهران"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">منطقه یا محله</label>
          <input
            value={value.district}
            onChange={(e) => patch({ district: e.target.value })}
            placeholder="مثلاً: منطقه ۱۱ — چهارراه ولیعصر"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نشانی دقیق و کامل محل اجرا</label>
          <input
            value={value.address}
            onChange={(e) => patch({ address: e.target.value })}
            placeholder="خیابان، کوچه، پلاک، طبقه و نشانی کامل..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">کد پستی (اختیاری)</label>
          <input
            dir="ltr"
            value={value.postal_code}
            onChange={(e) => patch({ postal_code: e.target.value })}
            placeholder="1133613111"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">شماره تماس سالن (اختیاری)</label>
          <input
            dir="ltr"
            value={value.phone}
            onChange={(e) => patch({ phone: e.target.value })}
            placeholder="021-66705101"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
          />
        </div>

        <div className={compact ? 'sm:col-span-2 lg:col-span-2' : 'sm:col-span-2 lg:col-span-3'}>
          <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">توضیحات تکمیلی محل اجرا (پارکینگ، مترو، درب ورودی — اختیاری)</label>
          <input
            value={value.venue_description}
            onChange={(e) => patch({ venue_description: e.target.value })}
            placeholder="مثلاً: دسترسی مستقیم از ایستگاه مترو تئاتر شهر · دارای پارکینگ عمومی در ضلع شرقی"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Neshan Navigation & Optional Coordinates */}
      <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-[#3B6BFF]" />
            تنظیمات مسیریابی نشان (Neshan) و مختصات جغرافیایی (اختیاری)
          </div>
          <div className="flex items-center gap-2">
            {(value.geo_lat !== null || value.geo_lng !== null) && (
              <button
                type="button"
                onClick={() => patch({ geo_lat: null, geo_lng: null })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-500 text-[11px] font-bold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                پاک کردن مختصات
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCoordPicker((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
            >
              {showCoordPicker ? 'بستن انتخابگر پین روی محور' : 'تنظیم سریع / پین مختصات'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">کد یا شناسه مکان نشان</label>
            <input
              dir="ltr"
              value={value.neshan_code}
              onChange={(e) => patch({ neshan_code: e.target.value })}
              placeholder="مثلاً: 74a8b21 یا لینک کوتاه"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">لینک مستقیم نقشه نشان (با استخراج خودکار مختصات)</label>
            <input
              dir="ltr"
              value={value.neshan_url}
              onChange={(e) => handleNeshanUrlChange(e.target.value)}
              placeholder="https://neshan.org/maps/@35.6997,51.3381,16z یا https://nshn.ir/..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">عرض (Lat)</label>
              <input
                dir="ltr"
                type="number"
                step="0.000001"
                value={value.geo_lat ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  patch({ geo_lat: raw === '' ? null : Number(raw) });
                }}
                placeholder="35.6997"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">طول (Lng)</label>
              <input
                dir="ltr"
                type="number"
                step="0.000001"
                value={value.geo_lng ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  patch({ geo_lng: raw === '' ? null : Number(raw) });
                }}
                placeholder="51.3381"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-slate-900 dark:text-white font-data"
              />
            </div>
          </div>
        </div>

        {showCoordPicker && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 ml-1">مرکز شهرهای اصلی:</span>
              {IRAN_CITY_PRESETS.map((preset) => (
                <button
                  key={preset.city}
                  type="button"
                  onClick={() =>
                    patch({
                      province: value.province || preset.province,
                      city: preset.city,
                      geo_lat: preset.lat,
                      geo_lng: preset.lng,
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                    value.city === preset.city
                      ? 'bg-[#3B6BFF] text-white border-[#3B6BFF]'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-[#3B6BFF]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div
              onClick={handleRadarClick}
              title="برای ثبت یا تنظیم دقیق مختصات جغرافیایی در محدوده شهر، روی شبکه کلیک کنید"
              className="relative h-36 rounded-xl border border-dashed border-[#3B6BFF]/40 bg-slate-950 overflow-hidden cursor-crosshair select-none"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(59,107,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(59,107,255,0.12) 1px, transparent 1px)',
                backgroundSize: '24px 24px',
              }}
            >
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-32 h-32 rounded-full border border-[#3B6BFF]/25" />
              </div>
              <div
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
                style={{ left: '50%', top: '50%' }}
              >
                <div className="w-4 h-4 rounded-full bg-[#3B6BFF] ring-4 ring-[#3B6BFF]/30 shadow-lg" />
                <span className="mt-1 px-2 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-data whitespace-nowrap">
                  {centerLat.toFixed(4)}, {centerLng.toFixed(4)}
                </span>
              </div>
              <div className="absolute bottom-2 right-3 text-[10px] text-slate-400 pointer-events-none">
                کلیک روی صفحه مختصات، پین را ±۹ کیلومتر حول مرکز تنظیم می‌کند
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
