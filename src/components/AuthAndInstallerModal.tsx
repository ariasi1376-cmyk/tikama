import { KeyRound, ShieldAlert, Smartphone, X } from 'lucide-react';
import React, { useState } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthUser, SystemStatus } from '../types/tikama';

interface AuthAndInstallerModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'otp' | 'setup_admin';
  systemStatus: SystemStatus | null;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, installedNow?: boolean) => void;
}

export const AuthAndInstallerModal: React.FC<AuthAndInstallerModalProps> = ({
  isOpen,
  initialMode = 'otp',
  systemStatus,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'otp' | 'setup_admin'>(
    systemStatus?.needsSuperAdminSetup && initialMode === 'setup_admin' ? 'setup_admin' : initialMode
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Staff/Admin Password Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Mobile-Only OTP Customer Login / Auto-Account fields
  const [otpMobile, setOtpMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpFirstName, setOtpFirstName] = useState('');
  const [otpLastName, setOtpLastName] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');

  // First-Run Super Admin Installer fields
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminMobile, setAdminMobile] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [adminPassConfirm, setAdminPassConfirm] = useState('');
  const [brandName, setBrandName] = useState('TIKAMA | تیکاما');
  const [primaryColor, setPrimaryColor] = useState('#7C3AED');

  React.useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError('');
      setNotice('');
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleOtpRequest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ message: string; mobile?: string; previewOtpCode?: string }>('/api/auth/otp-request', {
        method: 'POST',
        body: JSON.stringify({ mobile: otpMobile }),
      });
      if (res.mobile) setOtpMobile(res.mobile);
      setOtpSent(true);
      setNotice(res.message);
      setPreviewOtp(res.previewOtpCode || '');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleOtpVerify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/otp-verify', {
        method: 'POST',
        body: JSON.stringify({
          mobile: otpMobile,
          code: otpCode,
          first_name: otpFirstName.trim() || undefined,
          last_name: otpLastName.trim() || undefined,
        }),
      });
      setAuthToken(res.token);
      setOtpSent(false);
      setOtpCode('');
      setPreviewOtp('');
      onAuthenticated(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteInstaller(e: React.FormEvent) {
    e.preventDefault();
    if (adminPass !== adminPassConfirm) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/installer/complete', {
        method: 'POST',
        body: JSON.stringify({
          full_name: adminName,
          username: adminUsername,
          mobile: adminMobile,
          email: adminEmail,
          password: adminPass,
          brand_name: brandName,
          primary_color: primaryColor,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, true);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121524] border border-slate-200 dark:border-white/10 p-6 sm:p-8 space-y-6 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#0E1320] dark:text-[#F4F6FA]">
              {mode === 'setup_admin'
                ? 'راه‌اندازی مدیر اصلی تیکاما (نصب اولیه)'
                : mode === 'login'
                  ? 'ورود نمایندگان'
                  : 'ورود کاربران'}
            </h2>
            <p className="text-xs text-[#5A6478] dark:text-[#8F99AD] mt-0.5">
              {mode === 'setup_admin'
                ? 'حساب مدیر اصلی فقط یک‌بار ایجاد شده و پس از آن نصب قفل می‌شود.'
                : mode === 'login'
                  ? 'ویژه نمایندگان فروش و مدیران دارای حساب کاربری معتبر (با نام کاربری و رمز عبور).'
                  : 'ورود کاربران عادی صرفاً از طریق شماره موبایل و کد تأیید یک‌بارمصرف انجام می‌شود.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="بستن"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean 2-Tab Mode Switch (No Google/Social Login) */}
        {mode !== 'setup_admin' && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('otp');
                setError('');
                setNotice('');
              }}
              className={`py-2.5 rounded-lg font-semibold transition cursor-pointer ${
                mode === 'otp' ? 'bg-white dark:bg-[#1A2030] text-[#0E1320] dark:text-white shadow-sm' : 'text-[#5A6478] dark:text-[#8F99AD]'
              }`}
            >
              ورود کاربران
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className={`py-2.5 rounded-lg font-semibold transition cursor-pointer ${
                mode === 'login' ? 'bg-white dark:bg-[#1A2030] text-[#0E1320] dark:text-white shadow-sm' : 'text-[#5A6478] dark:text-[#8F99AD]'
              }`}
            >
              ورود نمایندگان
            </button>
          </div>
        )}

        {systemStatus?.needsSuperAdminSetup && mode !== 'setup_admin' && (
          <div className="p-3.5 rounded-xl bg-[#3B6BFF]/10 border border-[#3B6BFF]/30 flex items-center justify-between gap-3 text-xs">
            <span className="text-[#2754E6] dark:text-[#93B4FF]">مدیر اصلی سیستم هنوز ایجاد نشده است.</span>
            <button
              type="button"
              onClick={() => setMode('setup_admin')}
              className="px-3 py-1.5 rounded-lg bg-[#3B6BFF] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              راه‌اندازی مدیر اصلی
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
            <div>{notice}</div>
            {previewOtp && <div className="font-data font-bold text-sm">کد ورود تولیدشده: {previewOtp}</div>}
          </div>
        )}

        {/* Mobile-Only OTP Login («ورود کاربران») */}
        {mode === 'otp' && (
          <form onSubmit={otpSent ? handleOtpVerify : handleOtpRequest} className="space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">شماره تلفن همراه</label>
                {otpSent && (
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                      setPreviewOtp('');
                      setNotice('');
                    }}
                    className="text-[11px] font-semibold text-[#3B6BFF] cursor-pointer"
                  >
                    تغییر شماره
                  </button>
                )}
              </div>
              <input
                required
                dir="ltr"
                type="tel"
                inputMode="numeric"
                value={otpMobile}
                onChange={(e) => setOtpMobile(e.target.value)}
                placeholder="09123456789"
                disabled={otpSent}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white disabled:opacity-60"
              />
            </div>

            {otpSent && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">کد تأیید ۶ رقمی پیامک‌شده</label>
                  <input
                    required
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data tracking-widest text-[#0E1320] dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">نام (برای کاربران جدید)</label>
                    <input
                      value={otpFirstName}
                      onChange={(e) => setOtpFirstName(e.target.value)}
                      placeholder="اختیاری برای اعضای فعلی"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm text-[#0E1320] dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">نام خانوادگی (کاربران جدید)</label>
                    <input
                      value={otpLastName}
                      onChange={(e) => setOtpLastName(e.target.value)}
                      placeholder="اختیاری برای اعضای فعلی"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm text-[#0E1320] dark:text-white"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Smartphone className="w-4 h-4" />
              <span>{busy ? 'لطفاً صبر کنید...' : otpSent ? 'تأیید کد و ورود به پنل کاربری' : 'دریافت کد یک‌بارمصرف'}</span>
            </button>
          </form>
        )}

        {/* Representatives & Admins Password Login («ورود نمایندگان») */}
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">نام کاربری</label>
              <input
                required
                dir="ltr"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="نام کاربری نماینده یا مدیر"
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#5A6478] dark:text-[#8F99AD]">رمز عبور</label>
              <input
                required
                type="password"
                dir="ltr"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B10] border border-slate-200 dark:border-white/10 text-sm font-data text-[#0E1320] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>{busy ? 'در حال بررسی...' : 'ورود نمایندگان'}</span>
            </button>
          </form>
        )}

        {/* First-Run Super Admin Setup Wizard */}
        {mode === 'setup_admin' && (
          <form onSubmit={handleCompleteInstaller} className="space-y-3.5">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                هیچ رمز پیش‌فرضی در سیستم تعریف نشده است. این فرم حساب مدیر اصلی (Super Admin) را با رمزنگاری امن scrypt ثبت کرده و مسیر نصب اولیه را قفل می‌کند.
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-500">نام و نام خانوادگی مدیر اصلی</label>
                <input
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="آریا سروش"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">نام کاربری</label>
                <input
                  required
                  dir="ltr"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">شماره موبایل</label>
                <input
                  required
                  dir="ltr"
                  value={adminMobile}
                  onChange={(e) => setAdminMobile(e.target.value)}
                  placeholder="09123456789"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">ایمیل مدیر</label>
                <input
                  required
                  type="email"
                  dir="ltr"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@tikama.ir"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">رمز عبور (حداقل ۸ کاراکتر)</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  dir="ltr"
                  value={adminPass}
                  onChange={(e) => setAdminPass(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">تکرار رمز عبور</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  dir="ltr"
                  value={adminPassConfirm}
                  onChange={(e) => setAdminPassConfirm(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">نام برند</label>
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">رنگ اصلی برند</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-10 w-12 rounded cursor-pointer" />
                  <input dir="ltr" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="flex-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs font-data" />
                </div>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: primaryColor }}
              className="w-full py-3.5 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer"
            >
              {busy ? 'در حال ایجاد مدیر و قفل نصب...' : 'ایجاد مدیر اصلی و ورود به پنل مدیریت'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
