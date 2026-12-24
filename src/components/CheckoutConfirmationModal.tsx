import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Smartphone,
  Tag,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatNumberFa, formatToman, setAuthToken, toPersianDigits } from '../lib/api';
import type { AuthUser, EventItem, EventSession, HallSeat, IssuedTicket, OrderRecord } from '../types/tikama';

interface CheckoutConfirmationModalProps {
  isOpen: boolean;
  event: EventItem;
  session: EventSession;
  hasSeatMap: boolean;
  selectedSeats: HallSeat[];
  quantity: number;
  user: AuthUser | null;
  gateways: { id: number; name: string; provider_code: string; adapter_type: string; is_default: number }[];
  prePaymentWarningText: string;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onOrderPaid: (payload: { order: OrderRecord; tickets: IssuedTicket[]; refId: string }) => void;
  onPaymentFailed: (message: string) => void;
  onSeatConflict?: () => void;
}

function normalizeDigits(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function normalizeIranMobileClient(input: string): string {
  const digits = normalizeDigits(input).replace(/[\s\-()]/g, '');
  let n = digits;
  if (n.startsWith('+98')) n = '0' + n.slice(3);
  else if (n.startsWith('0098')) n = '0' + n.slice(4);
  else if (n.startsWith('98') && n.length === 12) n = '0' + n.slice(2);
  else if (n.startsWith('9') && n.length === 10) n = '0' + n;
  return /^09\d{9}$/.test(n) ? n : '';
}

function resolveDisplayName(u?: AuthUser | null): string {
  if (!u) return '';
  const combined = `${u.first_name || ''} ${u.last_name || ''}`.trim();
  return (u.full_name || combined || '').trim();
}

export const CheckoutConfirmationModal: React.FC<CheckoutConfirmationModalProps> = ({
  isOpen,
  event,
  session,
  hasSeatMap,
  selectedSeats,
  quantity,
  user,
  gateways,
  prePaymentWarningText,
  onClose,
  onAuthenticated,
  onOrderPaid,
  onPaymentFailed,
  onSeatConflict,
}) => {
  const [fullName, setFullName] = useState(resolveDisplayName(user));
  const [mobile, setMobile] = useState(user?.mobile || '');

  // OTP state
  const [otpSentForMobile, setOtpSentForMobile] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');
  const [otpResendTimer, setOtpResendTimer] = useState(0);
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);

  // Discount state (always backend-verified, strict mutual exclusivity with session discount)
  const [discountInput, setDiscountInput] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{
    code: string;
    subtotalToman: number;
    discountToman: number;
    finalTotalToman: number;
    discountType?: 'none' | 'session' | 'promo_code';
    sessionDiscountPercent?: number;
    sessionDiscountToman?: number;
    promoDiscountToman?: number;
  } | null>(null);
  const [discountBusy, setDiscountBusy] = useState(false);

  // Gateway & offline staff channel
  const [selectedGatewayId, setSelectedGatewayId] = useState<number | null>(
    gateways.find((g) => g.is_default)?.id || gateways[0]?.id || null
  );
  const [channel, setChannel] = useState<'online' | 'representative' | 'box_office'>('online');
  const [paymentMethod, setPaymentMethod] = useState<'online_gateway' | 'cash' | 'pos_terminal' | 'rep_credit'>('online_gateway');

  // Pending order / Gateway verification step
  const [pendingOrder, setPendingOrder] = useState<OrderRecord | null>(null);
  const [paymentMeta, setPaymentMeta] = useState<{
    mode?: 'external_redirect' | 'dev_sandbox_fallback';
    authority: string;
    resNum?: string;
    gatewayName: string;
    providerCode?: string;
    amountToman: number;
    redirectUrl?: string;
    redirectMethod?: 'GET' | 'POST';
    formFields?: Record<string, string>;
  } | null>(null);
  const [redirectingToBank, setRedirectingToBank] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const canSellOffline = Boolean(user && (user.role === 'super_admin' || user.permissions.includes('create_order')));

  // Reset modal internal flow when opened fresh
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setInfoMsg('');
    setPendingOrder(null);
    setPaymentMeta(null);
    setRedirectingToBank(false);
    setAppliedDiscount(null);
    setDiscountInput('');
    if (gateways.length > 0) {
      const defGw = gateways.find((g) => g.is_default) || gateways[0];
      setSelectedGatewayId((prev) => prev || defGw.id);
    }
    if (user) {
      const resolved = resolveDisplayName(user);
      setFullName((prev) => prev || resolved);
      setMobile((prev) => prev || user.mobile || '');
    }
  }, [isOpen, user, gateways]);

  useEffect(() => {
    if (otpResendTimer <= 0) return;
    const t = setInterval(() => setOtpResendTimer((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(t);
  }, [otpResendTimer > 0]);

  const normalizedMobile = useMemo(() => normalizeIranMobileClient(mobile), [mobile]);
  const userNormalizedMobile = useMemo(() => normalizeIranMobileClient(user?.mobile || ''), [user?.mobile]);
  const isMobileVerified = Boolean(
    user &&
      normalizedMobile &&
      (userNormalizedMobile === normalizedMobile || (canSellOffline && channel !== 'online'))
  );

  const seatIdsKey = useMemo(() => selectedSeats.map((s) => s.id).join(','), [selectedSeats]);

  // Reset applied discount automatically whenever selection changes so totals stay exact
  useEffect(() => {
    setAppliedDiscount(null);
  }, [session.id, seatIdsKey, quantity]);

  const ticketCount = hasSeatMap ? selectedSeats.length : quantity;
  const localSubtotalToman = useMemo(() => {
    if (hasSeatMap) return selectedSeats.reduce((sum, s) => sum + Number(s.price_toman || 0), 0);
    return Number(session.price_toman || 0) * quantity;
  }, [hasSeatMap, selectedSeats, session.price_toman, quantity]);

  const sessionDiscountPercent = useMemo(() => {
    const pct = Number(session.discount_percent || 0);
    return Number(session.discount_enabled || 0) === 1 && pct > 0 ? Math.min(100, pct) : 0;
  }, [session.discount_enabled, session.discount_percent]);

  const localSessionDiscountToman = useMemo(() => {
    if (sessionDiscountPercent <= 0) return 0;
    return Math.round((localSubtotalToman * sessionDiscountPercent) / 100);
  }, [localSubtotalToman, sessionDiscountPercent]);

  const hasValidPromo = Boolean(appliedDiscount && appliedDiscount.code && appliedDiscount.discountType !== 'session');
  const displayedSubtotal = appliedDiscount ? appliedDiscount.subtotalToman : localSubtotalToman;
  const displayedSessionDiscount = hasValidPromo ? 0 : localSessionDiscountToman;
  const displayedPromoDiscount = hasValidPromo ? appliedDiscount!.discountToman : 0;
  const displayedDiscount = hasValidPromo ? displayedPromoDiscount : displayedSessionDiscount;
  const displayedFinalTotal = hasValidPromo
    ? appliedDiscount!.finalTotalToman
    : Math.max(0, localSubtotalToman - localSessionDiscountToman);

  if (!isOpen) return null;

  async function handleRequestOtp() {
    setErrorMsg('');
    setOtpStatusMsg('');
    if (!fullName.trim()) {
      setErrorMsg('لطفاً ابتدا نام خود را وارد کنید.');
      return;
    }
    if (!normalizedMobile) {
      setErrorMsg('شماره تلفن همراه معتبر ایران وارد کنید (مثال: ۰۹۱۲۳۴۵۶۷۸۹).');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await apiRequest<{ message: string; mobile: string; previewOtpCode?: string }>('/api/auth/otp-request', {
        method: 'POST',
        body: JSON.stringify({ mobile: normalizedMobile }),
      });
      setOtpSentForMobile(res.mobile || normalizedMobile);
      setOtpCode('');
      setPreviewOtp(res.previewOtpCode || '');
      setOtpResendTimer(60);
      setOtpStatusMsg(res.message);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleVerifyOtp() {
    setErrorMsg('');
    const cleanCode = normalizeDigits(otpCode).replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMsg('لطفاً کد تأیید ۶ رقمی ارسال‌شده را کامل وارد کنید.');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: AuthUser;
        accountCreated: boolean;
        existingAccount: boolean;
      }>('/api/auth/otp-verify', {
        method: 'POST',
        body: JSON.stringify({
          mobile: otpSentForMobile || normalizedMobile,
          code: cleanCode,
          full_name: fullName.trim(),
          first_name: fullName.trim(),
          last_name: '',
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      setOtpSentForMobile('');
      setPreviewOtp('');
      setOtpCode('');
      if (res.existingAccount) {
        const existingName = resolveDisplayName(res.user);
        if (existingName) setFullName(existingName);
      }
      setInfoMsg(
        res.accountCreated
          ? 'شماره موبایل تأیید و حساب کاربری تیکاما به‌صورت خودکار برای شما ایجاد شد.'
          : 'مالکیت شماره موبایل تأیید و حساب کاربری موجود شما متصل شد.'
      );
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleApplyDiscount() {
    const cleanCode = normalizeDigits(discountInput).trim().toUpperCase();
    if (!cleanCode) return;
    setErrorMsg('');
    setInfoMsg('');
    setDiscountBusy(true);
    try {
      const res = await apiRequest<{
        valid?: boolean;
        message?: string;
        code?: string;
        subtotalToman?: number;
        discountToman?: number;
        finalTotalToman?: number;
        subtotal_toman?: number;
        discount_toman?: number;
        final_toman?: number;
        discountType?: 'none' | 'session' | 'promo_code';
        sessionDiscountPercent?: number;
        sessionDiscountToman?: number;
        promoDiscountToman?: number;
      }>('/api/discounts/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: cleanCode,
          eventId: event.id,
          sessionId: session.id,
          seatIds: hasSeatMap ? selectedSeats.map((s) => s.id) : undefined,
          quantity: hasSeatMap ? undefined : quantity,
          subtotal: localSubtotalToman,
          buyerMobile: normalizedMobile || undefined,
        }),
      });
      if (res.valid === false) {
        setAppliedDiscount(null);
        setErrorMsg(res.message || 'کد تخفیف معتبر نیست. تخفیف دائمی سانس حفظ می‌شود.');
        return;
      }
      const subtotalToman = Number(res.subtotalToman ?? res.subtotal_toman ?? localSubtotalToman);
      const promoDiscountToman = Number(res.promoDiscountToman ?? res.discountToman ?? res.discount_toman ?? 0);
      const finalTotalToman = Math.max(
        0,
        Number(res.finalTotalToman ?? res.final_toman ?? subtotalToman - promoDiscountToman)
      );
      const resolvedCode = String(res.code || cleanCode).toUpperCase();
      setAppliedDiscount({
        code: resolvedCode,
        subtotalToman,
        discountToman: promoDiscountToman,
        finalTotalToman,
        discountType: res.discountType || 'promo_code',
        sessionDiscountPercent: Number(res.sessionDiscountPercent ?? 0),
        sessionDiscountToman: Number(res.sessionDiscountToman ?? 0),
        promoDiscountToman,
      });
      setDiscountInput(resolvedCode);
      setInfoMsg(
        sessionDiscountPercent > 0
          ? `کد تخفیف ${resolvedCode} روی مبلغ اصلی اعمال شد (${formatToman(promoDiscountToman)}). تخفیف دائمی سانس با کد تخفیف جمع نمی‌شود.`
          : `کد تخفیف ${resolvedCode} با موفقیت اعمال شد (${formatToman(promoDiscountToman)} تخفیف).`
      );
    } catch (err: any) {
      setAppliedDiscount(null);
      setErrorMsg(err.message);
    } finally {
      setDiscountBusy(false);
    }
  }

  function launchExternalGatewayRedirect(meta: NonNullable<typeof paymentMeta>) {
    if (!meta.redirectUrl) return;
    if (meta.redirectMethod === 'POST' && meta.formFields) {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = meta.redirectUrl;
      form.style.display = 'none';
      for (const [k, v] of Object.entries(meta.formFields)) {
        const inp = document.createElement('input');
        inp.type = 'hidden';
        inp.name = k;
        inp.value = String(v);
        form.appendChild(inp);
      }
      document.body.appendChild(form);
      form.submit();
      return;
    }
    window.location.assign(meta.redirectUrl);
  }

  async function handleProceedToGateway(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!fullName.trim()) {
      setErrorMsg('وارد کردن نام الزامی است.');
      return;
    }
    if (!normalizedMobile) {
      setErrorMsg('شماره تلفن همراه واردشده معتبر نیست (فرمت صحیح: ۰۹XXXXXXXXX).');
      return;
    }
    if (!isMobileVerified) {
      setErrorMsg('برای امنیت حساب و ثبت بلیت، ابتدا مالکیت شماره موبایل را با کد یک‌بارمصرف (OTP) تأیید کنید.');
      return;
    }

    setBusy(true);
    try {
      const idempotencyKey = `ord-${session.id}-${normalizedMobile}-${selectedSeats.map((s) => s.id).join('_') || quantity}-${Date.now()}`;
      const res = await apiRequest<{
        ok?: boolean;
        paid?: boolean;
        order: OrderRecord;
        payment?: NonNullable<typeof paymentMeta>;
        tickets?: IssuedTicket[];
        refId?: string;
      }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: session.id,
          seatIds: hasSeatMap ? selectedSeats.map((s) => s.id) : undefined,
          quantity: hasSeatMap ? undefined : quantity,
          buyerFirstName: fullName.trim(),
          buyerLastName: '',
          buyerName: fullName.trim(),
          buyerMobile: normalizedMobile,
          discountCode: appliedDiscount?.code || undefined,
          gatewayId: selectedGatewayId,
          channel: canSellOffline ? channel : 'online',
          paymentMethod: canSellOffline ? paymentMethod : 'online_gateway',
          idempotencyKey,
        }),
      });

      // Handle 100%-discount (0-toman) orders settled immediately on the server without gateway redirect
      if (
        res.paid ||
        (res.order &&
          Number(res.order.total_toman) <= 0 &&
          (res.order.status === 'paid' || res.order.status === 'completed'))
      ) {
        onOrderPaid({
          order: res.order,
          tickets: res.tickets || [],
          refId: res.refId || res.order.order_number || '',
        });
        onClose();
        return;
      }

      setPendingOrder(res.order);
      if (res.payment) {
        setPaymentMeta(res.payment);
        if (res.payment.mode === 'external_redirect' && res.payment.redirectUrl) {
          setRedirectingToBank(true);
          setInfoMsg(`سفارش ${toPersianDigits(res.order.order_number)} ثبت شد. در حال انتقال امن به درگاه ${res.payment.gatewayName}...`);
          window.setTimeout(() => launchExternalGatewayRedirect(res.payment!), 250);
          return;
        }
      }
      setInfoMsg(`سفارش ${toPersianDigits(res.order.order_number)} با مبلغ نهایی محاسبه‌شده توسط سرور ثبت شد.`);
    } catch (err: any) {
      setErrorMsg(err.message);
      if (String(err?.message || '').includes('صندلی')) {
        onSeatConflict?.();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGatewayAction(action: 'approve' | 'cancel') {
    if (!pendingOrder || !paymentMeta) return;
    setBusy(true);
    setErrorMsg('');
    try {
      // Offline box-office / rep direct settlement
      if (pendingOrder.payment_method !== 'online_gateway') {
        const res = await apiRequest<{ failed: boolean; refId?: string; order: OrderRecord; tickets: IssuedTicket[] }>(
          `/api/orders/${pendingOrder.id}/pay`,
          {
            method: 'POST',
            body: JSON.stringify({ outcome: action === 'approve' ? 'success' : 'fail', authority: paymentMeta.authority }),
          }
        );
        if (res.failed) {
          onPaymentFailed('سفارش لغو شد و صندلی‌ها بلافاصله آزاد شدند.');
          onClose();
        } else {
          onOrderPaid({ order: res.order, tickets: res.tickets || [], refId: res.refId || '' });
          onClose();
        }
        return;
      }

      // Online Gateway Flow: Step 1 -> Bank Gateway Settlement (server-signed HMAC) -> Step 2 -> Authoritative Backend Verify
      await apiRequest('/api/payments/gateway-simulate', {
        method: 'POST',
        body: JSON.stringify({ authority: paymentMeta.authority, action }),
      });

      const verifyRes = await apiRequest<{
        verified: boolean;
        failed: boolean;
        refId?: string;
        order: OrderRecord;
        tickets: IssuedTicket[];
      }>('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({ authority: paymentMeta.authority }),
      });

      if (verifyRes.failed || !verifyRes.verified) {
        onPaymentFailed('پرداخت ناموفق بود یا توسط کاربر لغو شد. تمام صندلی‌های رزروشده بلافاصله آزاد شدند.');
        onClose();
      } else {
        onOrderPaid({ order: verifyRes.order, tickets: verifyRes.tickets || [], refId: verifyRes.refId || '' });
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="تأیید اطلاعات خرید"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-4 shrink-0">
          <div className="space-y-0.5">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {pendingOrder ? 'درگاه پرداخت امن و استعلام تراکنش' : 'تأیید اطلاعات خرید و رزرو بلیت'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {event.title} · {toPersianDigits(session.jalali_date)} ساعت {toPersianDigits(session.start_time)}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {infoMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* STEP 1: Confirmation + Buyer Form + OTP + Discount + Warning */}
          {!pendingOrder ? (
            <form onSubmit={handleProceedToGateway} className="space-y-6">
              {/* Full Event, Session & Seat Price Breakdown */}
              <div className="rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 p-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-3 border-b border-slate-200 dark:border-white/10">
                  <div>
                    <span className="text-slate-500">نام رویداد: </span>
                    <strong className="text-slate-900 dark:text-white">{event.title}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">نام سالن: </span>
                    <strong className="text-slate-900 dark:text-white">
                      {event.venue_name} ({event.city})
                    </strong>
                  </div>
                  <div className="font-data">
                    <span className="text-slate-500">تاریخ سانس: </span>
                    <strong className="text-slate-900 dark:text-white">{toPersianDigits(session.jalali_date)}</strong>
                  </div>
                  <div className="font-data">
                    <span className="text-slate-500">ساعت سانس: </span>
                    <strong className="text-slate-900 dark:text-white">
                      {toPersianDigits(session.start_time)}
                      {session.end_time ? ` تا ${toPersianDigits(session.end_time)}` : ''}
                    </strong>
                  </div>
                </div>

                {/* Selected Seats & Per-Ticket Prices */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      تعداد بلیت: {formatNumberFa(ticketCount)} عدد
                    </span>
                    <span>مبلغ هر بلیت</span>
                  </div>
                  {hasSeatMap ? (
                    <div className="divide-y divide-slate-200/70 dark:divide-white/5 max-h-36 overflow-y-auto">
                      {selectedSeats.map((s) => (
                        <div key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-200 font-data">
                            جایگاه {s.section_name} · ردیف {toPersianDigits(s.row_label)} · صندلی <strong>{toPersianDigits(s.seat_code)}</strong>
                          </span>
                          <span className="font-data font-semibold text-slate-900 dark:text-white shrink-0">
                            {formatToman(s.price_toman)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-1.5 flex items-center justify-between">
                      <span className="text-slate-700 dark:text-slate-200">
                        بلیت ورودی آزاد ({formatNumberFa(quantity)} عدد)
                      </span>
                      <span className="font-data font-semibold text-slate-900 dark:text-white">
                        {formatToman(session.price_toman)} × {formatNumberFa(quantity)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Discount Code Input */}
                <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2">
                  <label className="text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    <span>کد تخفیف (اختیاری)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      placeholder="کد تخفیف را وارد کنید..."
                      dir="ltr"
                      disabled={Boolean(appliedDiscount)}
                      className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/15 text-xs font-data uppercase text-slate-900 dark:text-white disabled:opacity-60"
                    />
                    {appliedDiscount ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedDiscount(null);
                          setDiscountInput('');
                        }}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 cursor-pointer shrink-0"
                      >
                        حذف کد
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={discountBusy || !discountInput.trim()}
                        onClick={handleApplyDiscount}
                        className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {discountBusy ? 'بررسی...' : 'اعمال تخفیف'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Financial Totals (Strict Mutual Exclusivity) */}
                <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>جمع اولیه ({formatNumberFa(ticketCount)} بلیت)</span>
                    <span className="font-data font-semibold text-slate-900 dark:text-white">{formatToman(displayedSubtotal)}</span>
                  </div>
                  {sessionDiscountPercent > 0 && (
                    <div
                      className={`flex items-center justify-between ${
                        hasValidPromo ? 'text-slate-400 line-through' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      <span>تخفیف دائمی سانس ({toPersianDigits(sessionDiscountPercent)}٪)</span>
                      <span className="font-data font-semibold">
                        {hasValidPromo ? 'غیرفعال (کد تخفیف اعمال شد)' : `− ${formatToman(displayedSessionDiscount)}`}
                      </span>
                    </div>
                  )}
                  {hasValidPromo && (
                    <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                      <span>کد تخفیف ({appliedDiscount!.code}) روی مبلغ اصلی</span>
                      <span className="font-data font-semibold">− {formatToman(displayedPromoDiscount)}</span>
                    </div>
                  )}
                  {sessionDiscountPercent === 0 && !hasValidPromo && (
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>مبلغ تخفیف</span>
                      <span className="font-data font-semibold">۰ تومان</span>
                    </div>
                  )}
                  {sessionDiscountPercent > 0 && hasValidPromo && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 pt-0.5">
                      تخفیف سانس و کد تخفیف هم‌زمان قابل استفاده نیستند؛ با حذف کد تخفیف، تخفیف سانس مجدداً فعال می‌شود.
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10 text-sm font-extrabold text-slate-900 dark:text-white">
                    <span>مبلغ قابل پرداخت</span>
                    <span className="font-data text-[var(--tikama-primary)]">{formatToman(displayedFinalTotal)}</span>
                  </div>
                </div>
              </div>

              {/* Mandatory Buyer Information + Mobile OTP Verification */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">اطلاعات ضروری خریدار و تأیید شماره همراه</h3>
                  {isMobileVerified && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      شماره تأییدشده
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    نام <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثلاً: آرش کاظمی"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[var(--tikama-primary)]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    شماره تلفن همراه (الزامی برای صدور بلیت و حساب کاربری) <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      required
                      dir="ltr"
                      type="tel"
                      inputMode="numeric"
                      value={mobile}
                      onChange={(e) => {
                        setMobile(e.target.value);
                        if (otpSentForMobile && normalizeIranMobileClient(e.target.value) !== otpSentForMobile) {
                          setOtpSentForMobile('');
                          setOtpCode('');
                        }
                      }}
                      placeholder="09123456789"
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-sm font-data text-slate-900 dark:text-white focus:outline-none focus:border-[var(--tikama-primary)]"
                    />
                    {!isMobileVerified && (
                      <button
                        type="button"
                        disabled={otpBusy || !normalizedMobile || otpResendTimer > 0}
                        onClick={handleRequestOtp}
                        style={{ backgroundColor: 'var(--tikama-primary)' }}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-white hover:opacity-95 transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>
                          {otpBusy
                            ? 'در حال ارسال...'
                            : otpResendTimer > 0
                              ? `ارسال مجدد (${formatNumberFa(otpResendTimer)})`
                              : 'دریافت کد تأیید (OTP)'}
                        </span>
                      </button>
                    )}
                  </div>
                  {mobile.trim().length > 0 && !normalizedMobile && (
                    <p className="text-[11px] text-rose-500">شماره موبایل ایران باید ۱۱ رقم بوده و با 09 شروع شود.</p>
                  )}
                </div>

                {/* Inline OTP Verification Box */}
                {!isMobileVerified && otpSentForMobile && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 space-y-3">
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      <div>{otpStatusMsg || `کد تأیید ۶ رقمی به شماره ${toPersianDigits(otpSentForMobile)} ارسال شد.`}</div>
                      {previewOtp && (
                        <div className="font-data font-extrabold text-sm text-emerald-600 dark:text-emerald-400">
                          کد تأیید آزمایشی: {toPersianDigits(previewOtp)}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        dir="ltr"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="کد ۶ رقمی (مثلاً 123456)"
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/15 text-sm font-data tracking-widest text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={otpBusy || normalizeDigits(otpCode).trim().length < 6}
                        onClick={handleVerifyOtp}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {otpBusy ? 'در حال تأیید...' : 'تأیید کد و احراز مالکیت'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Offline Staff Channel Selector (Super Admin / Sales Rep only) */}
                {canSellOffline && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 space-y-2">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">کانال فروش پرسنلی (نماینده / گیشه)</div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={channel}
                        onChange={(e) => setChannel(e.target.value as any)}
                        className="px-3 py-2 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-xs"
                      >
                        <option value="online">فروش آنلاین</option>
                        <option value="representative">فروش نماینده</option>
                        <option value="box_office">فروش گیشه حضوری</option>
                      </select>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as any)}
                        className="px-3 py-2 rounded-lg bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 text-xs"
                      >
                        <option value="online_gateway">درگاه پرداخت آنلاین</option>
                        <option value="pos_terminal">کارت‌خوان</option>
                        <option value="cash">نقدی</option>
                        <option value="rep_credit">اعتبار نماینده</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Gateway Selector */}
                {gateways.length > 0 && paymentMethod === 'online_gateway' && (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">درگاه پرداخت بانکی</label>
                    <select
                      value={selectedGatewayId || ''}
                      onChange={(e) => setSelectedGatewayId(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
                    >
                      {gateways.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Mandatory Pre-Payment Warning Notice (Admin-Editable) */}
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-900 dark:text-amber-200 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-[13px] font-bold leading-7 whitespace-pre-line">
                  {prePaymentWarningText}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !isMobileVerified || !fullName.trim() || !normalizedMobile}
                style={{ backgroundColor: 'var(--tikama-button)' }}
                className="w-full py-3.5 rounded-xl text-sm font-bold text-white hover:opacity-95 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                <span>
                  {!isMobileVerified
                    ? 'ابتدا شماره موبایل خود را با کد OTP تأیید کنید'
                    : busy
                      ? 'در حال ثبت سفارش...'
                      : displayedFinalTotal === 0
                        ? 'تکمیل خرید و دریافت فوری بلیت (رایگان / تخفیف ۱۰۰٪)'
                        : `انتقال به درگاه پرداخت (${formatToman(displayedFinalTotal)})`}
                </span>
              </button>
            </form>
          ) : (
            /* STEP 2: Secure Payment Gateway & Authoritative Server Verification */
            <div className="space-y-5">
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                  <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span>{paymentMeta?.gatewayName || 'درگاه پرداخت امن تیکاما'}</span>
                  </span>
                  <span className="font-data text-slate-500">{toPersianDigits(pendingOrder.order_number)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">خریدار</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {pendingOrder.buyer_name} ({toPersianDigits(pendingOrder.buyer_mobile)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">تعداد بلیت</span>
                  <span className="font-data font-semibold text-slate-900 dark:text-white">
                    {formatNumberFa(pendingOrder.ticket_count)} عدد
                  </span>
                </div>
                {pendingOrder.discount_toman > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>تخفیف اعمال‌شده ({pendingOrder.discount_code})</span>
                    <span className="font-data font-semibold">− {formatToman(pendingOrder.discount_toman)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-white/10 text-sm font-extrabold">
                  <span className="text-slate-900 dark:text-white">مبلغ نهایی قابل پرداخت</span>
                  <span className="font-data text-emerald-600 dark:text-emerald-400">
                    {formatToman(pendingOrder.total_toman)}
                  </span>
                </div>
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 leading-6">
                پس از تکمیل عملیات در درگاه بانکی، نتیجه تراکنش به‌صورت مستقیم از سمت سرور تیکاما استعلام و تأیید شده و بلیت‌های رسمی دارای QR Code اختصاصی به حساب کاربری شما متصل می‌شوند.
              </div>

              {paymentMeta?.mode === 'external_redirect' && paymentMeta.redirectUrl ? (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-900 dark:text-sky-200 flex items-center gap-2.5">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-500 shrink-0" />
                    <span>
                      {redirectingToBank
                        ? `در حال انتقال به صفحه امن درگاه ${paymentMeta.gatewayName}... اگر به‌صورت خودکار منتقل نشدید، دکمه زیر را کلیک کنید.`
                        : `آماده انتقال به درگاه بانکی ${paymentMeta.gatewayName}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => launchExternalGatewayRedirect(paymentMeta)}
                    className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>ورود به صفحه پرداخت بانکی ({paymentMeta.gatewayName})</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleGatewayAction('approve')}
                    className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4" />}
                    <span>تکمیل پرداخت و استعلام صدور بلیت</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleGatewayAction('cancel')}
                    className="w-full py-3 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 border border-rose-500/35 hover:bg-rose-500/10 transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>انصراف / پرداخت ناموفق (آزادسازی فوری صندلی‌ها)</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
