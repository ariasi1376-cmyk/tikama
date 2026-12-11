import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiRequest, downloadAuthPdf, formatNumberFa, formatToman } from '../lib/api';
import type { AuthUser, BrandSettings, IssuedTicket, OrderRecord } from '../types/tikama';
import { OfficialTicketCard } from './OfficialTicketCard';

interface PaymentResultViewProps {
  brand: BrandSettings;
  user: AuthUser | null;
  onRequireLogin: () => void;
  onBackHome: () => void;
  onOpenAccount: () => void;
}

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  brand,
  user,
  onRequireLogin,
  onBackHome,
  onOpenAccount,
}) => {
  const params = new URLSearchParams(window.location.search);
  const initialStatus = (params.get('status') || 'verifying') as 'paid' | 'verifying' | 'failed' | 'reversed' | 'not_found';
  const orderNumber = params.get('order') || '';
  const refParam = params.get('ref') || '';
  const txIdParam = Number(params.get('tx') || 0);
  const msgParam = params.get('msg') || '';

  const [status, setStatus] = useState(initialStatus);
  const [message, setMessage] = useState(msgParam);
  const [refId, setRefId] = useState(refParam);
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [tx, setTx] = useState<any>(null);
  const [tickets, setTickets] = useState<IssuedTicket[]>([]);
  const [loading, setLoading] = useState(false);
  const [inquiring, setInquiring] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [err, setErr] = useState('');

  async function fetchOrderResult() {
    if (!user || !orderNumber) return;
    setLoading(true);
    setErr('');
    try {
      const res = await apiRequest<{ order: OrderRecord; transaction: any; tickets: IssuedTicket[] }>(
        `/api/payments/result/${encodeURIComponent(orderNumber)}`
      );
      setOrder(res.order);
      setTx(res.transaction);
      setTickets(res.tickets || []);
      if (res.transaction?.ref_id || res.order?.payment_ref) {
        setRefId(res.transaction?.ref_id || res.order?.payment_ref);
      }
      if (res.order.status === 'paid' || res.order.status === 'completed') {
        setStatus('paid');
      } else if (res.transaction?.status === 'verifying') {
        setStatus('verifying');
      } else if (res.transaction?.status === 'reversed') {
        setStatus('reversed');
      } else if (res.order.status === 'failed' || res.order.status === 'cancelled') {
        setStatus('failed');
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchOrderResult();
  }, [user?.id, orderNumber]);

  async function handleReinquire() {
    const id = tx?.id || txIdParam;
    if (!id) return;
    setInquiring(true);
    setErr('');
    try {
      const res = await apiRequest<{ status: any; message: string; refId?: string }>(
        `/api/payments/transactions/${id}/inquire`,
        { method: 'POST' }
      );
      setMessage(res.message || '');
      if (res.refId) setRefId(res.refId);
      setStatus(res.status);
      await fetchOrderResult();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setInquiring(false);
    }
  }

  const isSuccess = status === 'paid';
  const isPending = status === 'verifying';
  const isReversed = status === 'reversed';

  return (
    <div className="mx-auto max-w-[920px] px-4 sm:px-6 py-10 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به صفحه اصلی</span>
        </button>
        {user && (
          <button
            type="button"
            onClick={onOpenAccount}
            className="text-xs font-bold text-[var(--tikama-primary)] hover:underline cursor-pointer"
          >
            مشاهده همه بلیت‌ها در حساب کاربری
          </button>
        )}
      </div>

      {/* Status Card */}
      <div
        className={`rounded-3xl border p-6 sm:p-8 space-y-4 ${
          isSuccess
            ? 'bg-emerald-500/10 border-emerald-500/35'
            : isPending
              ? 'bg-amber-500/10 border-amber-500/35'
              : isReversed
                ? 'bg-sky-500/10 border-sky-500/35'
                : 'bg-rose-500/10 border-rose-500/35'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {isSuccess ? (
              <CheckCircle2 className="w-7 h-7 text-emerald-500 shrink-0 mt-0.5" />
            ) : isPending ? (
              <Clock className="w-7 h-7 text-amber-500 shrink-0 mt-0.5" />
            ) : isReversed ? (
              <AlertTriangle className="w-7 h-7 text-sky-500 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-7 h-7 text-rose-500 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                {isSuccess
                  ? 'پرداخت شما با موفقیت تأیید و بلیت صادر شد'
                  : isPending
                    ? 'تراکنش در انتظار استعلام نهایی از درگاه بانکی'
                    : isReversed
                      ? 'تراکنش برگشت داده شد و صندلی‌ها آزاد گردیدند'
                      : 'پرداخت ناموفق بود یا لغو شد'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-6">
                {message ||
                  (isSuccess
                    ? 'نتیجه تراکنش به‌صورت مستقیم توسط سرور تیکاما استعلام و تأیید شد.'
                    : 'در صورت کسر وجه از حساب بانکی، مبلغ به‌صورت خودکار طی چرخه بانکی عودت داده می‌شود.')}
              </p>
            </div>
          </div>

          <div className="text-xs font-data space-y-1 bg-white/70 dark:bg-[#090B14]/70 rounded-2xl p-3.5 border border-slate-200/70 dark:border-white/10 shrink-0">
            {orderNumber && (
              <div>
                <span className="text-slate-500">شماره سفارش: </span>
                <strong className="text-slate-900 dark:text-white">{orderNumber}</strong>
              </div>
            )}
            {refId && (
              <div>
                <span className="text-slate-500">کد پیگیری بانکی: </span>
                <strong className="text-slate-900 dark:text-white">{refId}</strong>
              </div>
            )}
            {order && (
              <div>
                <span className="text-slate-500">مبلغ سفارش: </span>
                <strong className="text-slate-900 dark:text-white">{formatToman(order.total_toman)}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Actions for Pending / Unauthenticated */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          {!user && orderNumber && (
            <button
              type="button"
              onClick={onRequireLogin}
              style={{ backgroundColor: 'var(--tikama-primary)' }}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              <span>ورود سریع با موبایل برای مشاهده و دانلود PDF بلیت‌ها</span>
            </button>
          )}

          {user && isPending && (tx?.id || txIdParam > 0) && (
            <button
              type="button"
              disabled={inquiring}
              onClick={handleReinquire}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {inquiring ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>استعلام مجدد وضعیت پرداخت از بانک</span>
            </button>
          )}

          {user && isSuccess && tickets.length > 0 && order && (
            <button
              type="button"
              disabled={pdfDownloading}
              onClick={async () => {
                setPdfDownloading(true);
                setErr('');
                try {
                  const sharedNum = order.ticket_number || tickets[0]?.ticket_number || order.order_number;
                  await downloadAuthPdf(
                    `/api/orders/${encodeURIComponent(order.order_number)}/tickets.pdf`,
                    `TIKAMA-${sharedNum}.pdf`
                  );
                } catch (e: any) {
                  setErr(e.message);
                } finally {
                  setPdfDownloading(false);
                }
              }}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {pdfDownloading
                  ? 'در حال تولید فایل PDF...'
                  : tickets.length > 1
                    ? `دانلود فایل PDF بلیت‌های سفارش (${formatNumberFa(tickets.length)} صفحه)`
                    : 'دانلود فایل PDF رسمی بلیت'}
              </span>
            </button>
          )}
        </div>
      </div>

      {err && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
          {err}
        </div>
      )}

      {loading && (
        <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>در حال بارگذاری اطلاعات بلیت‌های صادرشده...</span>
        </div>
      )}

      {user && !loading && tickets.length > 0 && (
        <div className="space-y-6">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>بلیت‌های رسمی دارای کد QR اختصاصی برای سفارش {order?.order_number}</span>
          </div>
          {tickets.map((t) => (
            <div key={t.id} className="max-w-[820px] mx-auto">
              <OfficialTicketCard ticket={t} brand={brand} onPrint={() => window.print()} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
