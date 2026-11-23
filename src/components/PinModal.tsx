import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Delete, Lock } from 'lucide-react';
import type { MosqueConfig } from '../types/mosque';
import { resolveThemeTokens } from '../lib/themes';

interface PinModalProps {
  isOpen: boolean;
  isDefaultPin?: boolean;
  expectedPinLength: number | null;
  initialFailedAttempts: number;
  appearance: MosqueConfig['appearance'];
  onClose: () => void;
  onSuccess: (pin: string) => void;
  onPinMismatch: (failedAttempts: number) => void;
  onLockout: (retryAfterSec: number) => void;
}

export function PinModal({
  isOpen,
  expectedPinLength,
  initialFailedAttempts,
  appearance,
  onClose,
  onSuccess,
  onPinMismatch,
  onLockout,
}: PinModalProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const failedAttemptsRef = useRef(initialFailedAttempts);
  const inFlightRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      setPin('');
      setChecking(false);
      inFlightRef.current = false;
      failedAttemptsRef.current = initialFailedAttempts;
      setError(
        initialFailedAttempts > 0
          ? 'PIN salah. Silakan masukkan PIN yang benar.'
          : ''
      );
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightRef.current = false;
    }
    // Only reset when modal opens/closes; initialFailedAttempts is synced on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const verifyPin = useCallback(
    async (candidate: string) => {
      if (inFlightRef.current) return;
      if (!candidate || candidate.length < 4) {
        setError('Masukkan minimal 4 digit PIN.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      inFlightRef.current = true;
      setChecking(true);
      setError('');
      try {
        const res = await fetch('/api/auth/verify-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: candidate }),
          signal: controller.signal,
        });
        const json = (await res.json()) as {
          success?: boolean;
          locked?: boolean;
          retryAfterSec?: number;
          failedAttempts?: number;
          message?: string;
        };
        if (controller.signal.aborted || !isOpenRef.current) return;
        if (res.ok && json.success) {
          failedAttemptsRef.current = 0;
          onSuccess(candidate);
          return;
        }
        if (res.status === 429 || json.locked) {
          setPin('');
          onLockout(json.retryAfterSec ?? 30);
          return;
        }
        const nextFailed =
          typeof json.failedAttempts === 'number'
            ? json.failedAttempts
            : failedAttemptsRef.current + 1;
        failedAttemptsRef.current = nextFailed;
        setPin('');
        if (nextFailed >= 3) {
          onLockout(30);
          return;
        }
        onPinMismatch(nextFailed);
        setError('PIN salah. Silakan masukkan PIN yang benar.');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setPin('');
        setError('Gagal menghubungi server untuk verifikasi PIN.');
      } finally {
        inFlightRef.current = false;
        if (isOpenRef.current) {
          setChecking(false);
        }
      }
    },
    [onLockout, onPinMismatch, onSuccess]
  );

  // Auto-verify once the expected PIN length is reached (or after a brief typing pause if unknown)
  useEffect(() => {
    if (!isOpen || pin.length < 4 || inFlightRef.current) return;

    if (expectedPinLength !== null) {
      if (pin.length >= expectedPinLength) {
        void verifyPin(pin);
      }
      return;
    }

    if (pin.length >= 8) {
      void verifyPin(pin);
      return;
    }

    const timer = window.setTimeout(() => {
      void verifyPin(pin);
    }, 650);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, pin, expectedPinLength, verifyPin]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (inFlightRef.current || checking) {
        return;
      } else if (/^\d$/.test(e.key)) {
        setPin((prev) => (prev.length < 8 ? prev + e.key : prev));
        setError('');
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
        setError('');
      } else if (e.key === 'Enter' && pin.length >= 4) {
        void verifyPin(pin);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, checking, pin, onClose, verifyPin]);

  if (!isOpen) return null;

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const theme = resolveThemeTokens(appearance.themeId, appearance.customThemeColors);
  const themeVars = {
    '--bp-canvas': theme.canvasBg,
    '--bp-surface': theme.surfaceBg,
    '--bp-input-bg': theme.isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(0, 0, 0, 0.35)',
    '--bp-border': theme.borderColor,
    '--bp-text': theme.textPrimary,
    '--bp-text-secondary': theme.textSecondary,
    '--bp-text-muted': theme.textMuted,
    '--bp-accent': theme.accent,
    '--bp-accent-on': theme.accentTextOn,
    '--bp-accent-soft': theme.accentSoftBg,
  } as CSSProperties;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-dialog-title"
    >
      <div
        style={themeVars}
        className="bp-themed w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 text-slate-100 p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 id="pin-dialog-title" className="font-display text-base font-bold">
                Akses Back Panel Takmir
              </h2>
              <p className="text-xs text-slate-400">
                Otomatis masuk saat PIN benar dimasukkan
              </p>
            </div>
          </div>
        </div>

        {/* Masked PIN indicator */}
        <div className="mb-3 rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-center">
          <div className="font-mono-tabular text-2xl tracking-[0.45em] font-bold min-h-8 text-emerald-400">
            {pin ? (
              '•'.repeat(pin.length)
            ) : (
              <span className="text-slate-600 text-sm tracking-normal font-sans font-normal">
                {error ? 'Masukkan ulang PIN yang benar' : 'Ketik atau sentuh angka PIN'}
              </span>
            )}
          </div>
        </div>

        {/* Touch/Remote Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2">
          {digits.map((d) => (
            <button
              key={d}
              type="button"
              disabled={checking}
              onClick={() => {
                setPin((prev) => (prev.length < 8 ? prev + d : prev));
                setError('');
              }}
              className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono-tabular text-lg font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/70 text-xs font-semibold text-slate-300 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => {
              setPin((prev) => (prev.length < 8 ? prev + '0' : prev));
              setError('');
            }}
            className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono-tabular text-lg font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            0
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => {
              setPin((prev) => prev.slice(0, -1));
              setError('');
            }}
            aria-label="Hapus digit"
            className="h-12 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/70 flex items-center justify-center text-slate-300 cursor-pointer disabled:opacity-60"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-xs text-red-300 text-center">
            {error}
          </div>
        )}

        {(checking || pin.length >= 4) && (
          <div className="text-center text-xs text-slate-400 mt-3 min-h-4">
            {checking
              ? 'Memeriksa PIN...'
              : 'Melanjutkan jika PIN cocok (atau tekan Enter untuk cek manual)'}
          </div>
        )}
      </div>
    </div>
  );
}
