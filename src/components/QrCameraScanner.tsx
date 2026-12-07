import jsQR from 'jsqr';
import { Camera, CameraOff, RefreshCw, SwitchCamera, Video } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

export function playScanFeedbackTone(kind: 'valid' | 'error') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (kind === 'valid') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(988, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
      window.setTimeout(() => ctx.close().catch(() => {}), 350);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.setValueAtTime(150, now + 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.33);
      window.setTimeout(() => ctx.close().catch(() => {}), 420);
    }
  } catch {
    // Audio playback may be blocked on some environments; ignore gracefully
  }
}

interface QrCameraScannerProps {
  onDetected: (payload: string) => void;
  paused?: boolean;
  autoStart?: boolean;
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  onDetected,
  paused = false,
  autoStart = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const pausedRef = useRef(paused);
  const onDetectedRef = useRef(onDetected);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceIndex, setDeviceIndex] = useState(0);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const scanLoop = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !pausedRef.current) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (vw > 0 && vh > 0) {
        const scale = vw > 720 ? 720 / vw : 1;
        const w = Math.floor(vw * scale);
        const h = Math.floor(vh * scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (decoded && decoded.data) {
            const payload = decoded.data.trim();
            const now = Date.now();
            if (payload && (payload !== lastScanRef.current.text || now - lastScanRef.current.at > 2200)) {
              lastScanRef.current = { text: payload, at: now };
              onDetectedRef.current(payload);
            }
          }
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanLoop);
  }, []);

  const startCamera = useCallback(
    async (explicitDeviceId?: string, explicitFacing?: 'environment' | 'user') => {
      stopCamera();
      setStarting(true);
      setCameraError('');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCameraError('دسترسی به دوربین در این مرورگر یا بستر غیرایمن (غیر HTTPS) پشتیبانی نمی‌شود. لطفاً کد را دستی وارد کنید.');
        return;
      }

      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: explicitDeviceId
            ? { deviceId: { exact: explicitDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: explicitFacing || facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        if (navigator.mediaDevices.enumerateDevices) {
          const allDevs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = allDevs.filter((d) => d.kind === 'videoinput');
          setDevices(cams);
        }

        setCameraActive(true);
        rafRef.current = requestAnimationFrame(scanLoop);
      } catch (err: any) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('اجازه دسترسی به دوربین توسط کاربر مسدود شده است. از تنظیمات مرورگر دسترسی دوربین را فعال کنید یا کد بلیت را دستی وارد کنید.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('دوربین فعالی روی این دستگاه یافت نشد. می‌توانید از کادر ورود دستی کد استفاده کنید.');
        } else {
          setCameraError('امکان راه‌اندازی دوربین وجود ندارد. لطفاً وضعیت دسترسی دوربین یا ورود دستی کد را بررسی کنید.');
        }
      } finally {
        setStarting(false);
      }
    },
    [facingMode, scanLoop, stopCamera]
  );

  useEffect(() => {
    if (autoStart) {
      startCamera(undefined, 'environment');
    }
    return () => stopCamera();
  }, [autoStart, startCamera, stopCamera]);

  const handleSwitchCamera = () => {
    if (devices.length > 1) {
      const nextIdx = (deviceIndex + 1) % devices.length;
      setDeviceIndex(nextIdx);
      startCamera(devices[nextIdx].deviceId);
    } else {
      const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
      setFacingMode(nextFacing);
      startCamera(undefined, nextFacing);
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-[#07090E] aspect-[4/3] sm:aspect-video max-h-[340px] w-full flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
        />
        <canvas ref={canvasRef} className="hidden" />

        {cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative w-52 h-52 sm:w-60 sm:h-60 rounded-2xl border border-white/15 bg-black/5 shadow-[0_0_0_9999px_rgba(6,8,14,0.45)]">
              <span className="absolute -top-0.5 -right-0.5 w-7 h-7 border-t-4 border-r-4 border-[#3B6BFF] rounded-tr-xl" />
              <span className="absolute -top-0.5 -left-0.5 w-7 h-7 border-t-4 border-l-4 border-[#3B6BFF] rounded-tl-xl" />
              <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 border-b-4 border-r-4 border-[#3B6BFF] rounded-br-xl" />
              <span className="absolute -bottom-0.5 -left-0.5 w-7 h-7 border-b-4 border-l-4 border-[#3B6BFF] rounded-bl-xl" />
              {paused ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55 rounded-2xl text-xs font-bold text-white px-3 text-center">
                  اسکن موقتاً متوقف شده — نتیجه را بررسی کنید
                </div>
              ) : (
                <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-[#3B6BFF] to-transparent opacity-80" />
              )}
            </div>
          </div>
        )}

        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-300">
              {starting ? <RefreshCw className="w-6 h-6 animate-spin" /> : <CameraOff className="w-6 h-6" />}
            </div>
            <p className="text-xs leading-relaxed text-slate-300 max-w-sm">
              {starting
                ? 'در حال فعال‌سازی دوربین...'
                : cameraError || 'دوربین اسکن QR متوقف است. برای اسکن زنده روی دکمه روشن کردن دوربین کلیک کنید.'}
            </p>
            {!starting && (
              <button
                type="button"
                onClick={() => startCamera()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B6BFF] hover:bg-[#2754E6] text-white text-xs font-bold cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>روشن کردن دوربین</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620] text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5 text-rose-500" />
              <span>توقف دوربین</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startCamera()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#3B6BFF] text-white font-semibold cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" />
              <span>شروع اسکن با دوربین</span>
            </button>
          )}

          {cameraActive && (
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121620] text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
            >
              <SwitchCamera className="w-3.5 h-3.5 text-[#3B6BFF]" />
              <span>تغییر دوربین</span>
            </button>
          )}
        </div>

        <span className="text-[11px] text-[#5A6478] dark:text-[#8F99AD]">
          کد QR روی بلیت را داخل کادر دوربین قرار دهید
        </span>
      </div>
    </div>
  );
};
