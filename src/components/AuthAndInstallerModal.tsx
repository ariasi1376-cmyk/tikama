import { KeyRound, ShieldAlert, Smartphone, UserPlus, X } from 'lucide-react';
import React, { useState } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthUser, SystemStatus } from '../types/tikama';

interface AuthAndInstallerModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'otp' | 'register' | 'setup_admin';
  systemStatus: SystemStatus | null;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, installedNow?: boolean) => void;
}

export const AuthAndInstallerModal: React.FC<AuthAndInstallerModalProps> = ({
  isOpen,
  initialMode = 'login',
  systemStatus,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'otp' | 'register' | 'setup_admin'>(
    systemStatus?.needsSuperAdminSetup && initialMode === 'setup_admin' ? 'setup_admin' : initialMode
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // OTP fields
  const [otpMobile, setOtpMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpName, setOtpName] = useState('');
  const [previewOtp, setPreviewOtp] = useState('');

  // Register fields
  const [regName, setRegName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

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
      const res = await apiRequest<{ message: string; previewOtpCode?: string }>('/api/auth/otp-request', {
        method: 'POST',
        body: JSON.stringify({ mobile: otpMobile }),
      });
      setOtpSent(true);
      setNotice(res.message);
      if (res.previewOtpCode) setPreviewOtp(res.previewOtpCode);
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
        body: JSON.stringify({ mobile: otpMobile, code: otpCode, full_name: otpName }),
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

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ full_name: regName, mobile: regMobile, email: regEmail, password: regPassword }),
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
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {mode === 'setup_admin' ? 'راه‌اندازی مدیر اصلی تیکاما (نصب اولیه)' : 'ورود و عضویت در تیکاما'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'setup_admin'
                ? 'حساب Super Admin فقط یک‌بار ایجاد شده و پس از آن نصب قفل می‌شود.'
                : 'احراز هویت امن برای مشتریان، نمایندگان فروش و مدیر سیستم'}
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

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-xs">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); }}
            className={`py-2 rounded-lg font-medium transition cursor-pointer ${
              mode === 'login' ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
            }`}
          >
            ورود با رمز
          </button>
          <button
            type="button"
            onClick={() => { setMode('otp'); setError(''); }}
            className={`py-2 rounded-lg font-medium transition cursor-pointer ${
              mode === 'otp' ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
            }`}
          >
            ورود با OTP
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); }}
            className={`py-2 rounded-lg font-medium transition cursor-pointer ${
              mode === 'register' ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white' : 'text-slate-500'
            }`}
          >
            ثبت‌نام مشتری
          </button>
        </div>

        {systemStatus?.needsSuperAdminSetup && mode !== 'setup_admin' && (
          <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-between gap-3 text-xs">
            <span className="text-violet-700 dark:text-violet-300">
              مدیر اصلی سیستم هنوز ایجاد نشده است.
            </span>
            <button
              type="button"
              onClick={() => setMode('setup_admin')}
              className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              راه‌اندازی Super Admin
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-300 space-y-1">
            <div>{notice}</div>
            {previewOtp && (
              <div className="font-data font-bold text-sm">کد ورود تولیدشده: {previewOtp}</div>
            )}
          </div>
        )}

        {/* Password Login */}
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">نام کاربری، شماره موبایل یا ایمیل</label>
              <input
                required
                dir="ltr"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin یا 0912..."
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">رمز عبور</label>
              <input
                required
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <KeyRound className="w-4 h-4" />
              <span>{busy ? 'در حال بررسی...' : 'ورود به حساب کاربری'}</span>
            </button>
          </form>
        )}

        {/* Mobile OTP Login */}
        {mode === 'otp' && (
          <form onSubmit={otpSent ? handleOtpVerify : handleOtpRequest} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">شماره موبایل</label>
              <input
                required
                dir="ltr"
                value={otpMobile}
                onChange={(e) => setOtpMobile(e.target.value)}
                placeholder="09123456789"
                disabled={otpSent}
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data text-slate-900 dark:text-white"
              />
            </div>
            {otpSent && (
              <>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">کد ۶ رقمی پیامک‌شده</label>
                  <input
                    required
                    dir="ltr"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data tracking-widest text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-500 dark:text-slate-400">نام و نام خانوادگی (برای کاربران جدید)</label>
                  <input
                    value={otpName}
                    onChange={(e) => setOtpName(e.target.value)}
                    placeholder="اختیاری برای اعضای فعلی"
                    className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Smartphone className="w-4 h-4" />
              <span>{otpSent ? 'تأیید کد و ورود' : 'ارسال کد یک‌بارمصرف'}</span>
            </button>
          </form>
        )}

        {/* Customer Registration */}
        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">نام و نام خانوادگی</label>
              <input
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-500 dark:text-slate-400">شماره موبایل</label>
                <input
                  required
                  dir="ltr"
                  value={regMobile}
                  onChange={(e) => setRegMobile(e.target.value)}
                  placeholder="09123456789"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm font-data text-slate-900 dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500 dark:text-slate-400">ایمیل (اختیاری)</label>
                <input
                  type="email"
                  dir="ltr"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-500 dark:text-slate-400">رمز عبور (حداقل ۶ کاراکتر)</label>
              <input
                required
                minLength={6}
                type="password"
                dir="ltr"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#090B14] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: 'var(--tikama-button)' }}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white hover:opacity-95 transition cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>ایجاد حساب کاربری</span>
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
