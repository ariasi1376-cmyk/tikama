import { CheckCircle2, QrCode, ScanLine, XCircle } from 'lucide-react';
import React, { useState } from 'react';
import { apiRequest, formatJalaliFromIso, formatToman, statusLabelFa } from '../lib/api';

export const EntryScannerView: React.FC = () => {
  const [codeInput, setCodeInput] = useState('');
  const [result, setResult] = useState<{ valid: boolean; ticket: any } | null>(null);
  const [error, setError] = useState('');
  const [confirmedMsg, setConfirmedMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setConfirmedMsg('');
    setResult(null);
    try {
      const res = await apiRequest<{ valid: boolean; ticket: any }>('/api/scanner/verify', {
        method: 'POST',
        body: JSON.stringify({ code: codeInput.trim() }),
      });
      setResult(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmEntry() {
    if (!result?.ticket?.id) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ ticket: any }>('/api/scanner/confirm-entry', {
        method: 'POST',
        body: JSON.stringify({ ticketId: result.ticket.id }),
      });
      setResult({ valid: false, ticket: { ...result.ticket, ...res.ticket } });
      setConfirmedMsg('ورود با موفقیت ثبت و بلیت مصرف‌شده گردید. امکان استفاده مجدد مسدود شد.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 py-12 space-y-6">
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <QrCode className="w-6 h-6 text-[var(--tikama-primary)]" />
          <h1>اسکنر کنترل ورود و اعتبارسنجی بلیت (QR Scanner)</h1>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          کد QR یا شناسه بلیت (مثال: TKM-...) را با بارکدخوان یا به‌صورت دستی وارد کنید تا اعتبار سانس و وضعیت مصرف بررسی شود.
        </p>
      </div>

      <form onSubmit={handleVerify} className="p-6 rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs text-slate-500">شناسه QR یا کد بلیت</label>
          <input
            required
            dir="ltr"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="TIKAMA:TKM-... یا TKM-..."
            className="w-full px-4 py-3.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 font-data text-sm text-slate-900 dark:text-white"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          style={{ backgroundColor: 'var(--tikama-button)' }}
          className="w-full py-3.5 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ScanLine className="w-4 h-4" />
          <span>{busy ? 'در حال استعلام از دیتابیس...' : 'بررسی اعتبار بلیت'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-300 flex items-center gap-2.5">
          <XCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {confirmedMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-600 dark:text-emerald-300 flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{confirmedMsg}</span>
        </div>
      )}

      {result && result.ticket && (
        <div
          className={`p-6 rounded-2xl border space-y-4 ${
            result.valid
              ? 'bg-emerald-500/5 border-emerald-500/40'
              : 'bg-rose-500/5 border-rose-500/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-base font-bold ${result.valid ? 'text-emerald-500' : 'text-rose-500'}`}>
              {result.valid ? 'بلیت معتبر است — مجاز به ورود' : `غیرقابل ورود (${statusLabelFa(result.ticket.status)})`}
            </span>
            <span className="font-data text-xs text-slate-400">{result.ticket.ticket_code}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
              <div className="text-slate-400">رویداد و سالن</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">{result.ticket.event_title}</div>
              <div className="text-slate-500">{result.ticket.venue_name}</div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
              <div className="text-slate-400">سانس و صندلی</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">{result.ticket.session_title}</div>
              <div className="text-slate-500 tabular-nums">
                {result.ticket.jalali_date} ساعت {result.ticket.start_time} · {result.ticket.section_name} ({result.ticket.seat_label})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
              <div className="text-slate-400">دارنده بلیت</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">{result.ticket.buyer_name}</div>
              <div className="font-data text-slate-500">{result.ticket.buyer_mobile}</div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10">
              <div className="text-slate-400">سفارش و مبلغ</div>
              <div className="font-data font-bold text-slate-900 dark:text-white mt-0.5">{result.ticket.order_number}</div>
              <div className="tabular-nums text-slate-500">{formatToman(result.ticket.price_toman)}</div>
            </div>
          </div>

          {result.ticket.used_at && (
            <div className="text-xs text-rose-500 tabular-nums">
              زمان مصرف قبلی: {formatJalaliFromIso(result.ticket.used_at)}
            </div>
          )}

          {result.valid && (
            <button
              onClick={handleConfirmEntry}
              disabled={busy}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition cursor-pointer"
            >
              تأیید ورود به سالن و ابطال استفاده مجدد
            </button>
          )}
        </div>
      )}
    </div>
  );
};
