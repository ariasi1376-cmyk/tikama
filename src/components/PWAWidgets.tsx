import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);

  useEffect(() => {
    const onOff = () => setOffline(true);
    const onOn = () => setOffline(false);
    window.addEventListener('offline', onOff);
    window.addEventListener('online', onOn);
    return () => {
      window.removeEventListener('offline', onOff);
      window.removeEventListener('online', onOn);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-4 z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-amber-500 text-slate-950 shadow-2xl text-xs font-bold"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>شما در حالت آفلاین هستید. برای مشاهده ظرفیت و خرید بلیت نیاز به اتصال اینترنت است.</span>
    </div>
  );
};

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;
  if (!canPromptInstall && !isIOS) return null;

  const handleClick = async () => {
    if (canPromptInstall) {
      await promptInstall();
    } else if (isIOS) {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="نصب اپلیکیشن تیکاما"
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[#3B6BFF]/35 bg-[#3B6BFF]/10 text-[#3B6BFF] dark:text-[#93B4FF] hover:bg-[#3B6BFF]/20 transition cursor-pointer font-semibold whitespace-nowrap ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'نصب اپ' : 'نصب اپلیکیشن'}</span>
      </button>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowIosGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121620] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-sm">
                <Smartphone className="w-4 h-4 text-[#3B6BFF]" />
                <span>نصب تیکاما در آیفون و آیپد</span>
              </div>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-6 list-decimal list-inside">
              <li>
                در مرورگر Safari دکمه اشتراک‌گذاری <Share className="inline w-3.5 h-3.5 mx-0.5 text-[#3B6BFF]" /> (Share) را لمس کنید.
              </li>
              <li>گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.</li>
              <li>در نهایت روی <strong>Add</strong> بزنید تا تیکاما مثل یک اپلیکیشن نصب شود.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#3B6BFF] text-white text-xs font-bold cursor-pointer"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
