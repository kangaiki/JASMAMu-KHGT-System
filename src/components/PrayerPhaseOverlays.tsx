import { X } from 'lucide-react';
import type { MosqueConfig } from '../types/mosque';
import { resolveThemeTokens } from '../lib/themes';
import {
  formatSecondsMs,
  type PrayerCycleState,
} from '../lib/prayerEngine';

interface PrayerPhaseOverlaysProps {
  now: Date;
  config: MosqueConfig;
  cycleState: PrayerCycleState;
  onStopSimulation: () => void;
  onOpenSettings: () => void;
}

export function PrayerPhaseOverlays({
  now,
  config,
  cycleState,
  onStopSimulation,
  onOpenSettings,
}: PrayerPhaseOverlaysProps) {
  const theme = resolveThemeTokens(
    config.appearance.themeId,
    config.appearance.customThemeColors
  );
  const phase = cycleState.phase;

  if (
    phase === 'NORMAL' ||
    phase === 'PRE_ADZAN' ||
    (phase === 'IQAMAH_COUNTDOWN' &&
      cycleState.isFriday &&
      cycleState.activePrayerKey === 'dhuhur')
  ) {
    return null;
  }

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  const progressPct =
    cycleState.phaseTotalSec > 0
      ? Math.max(
          0,
          Math.min(100, (cycleState.phaseRemainingSec / cycleState.phaseTotalSec) * 100)
        )
      : 0;

  if (phase === 'SHALAT_DIM') {
    const isJumat = cycleState.isFriday && cycleState.activePrayerKey === 'dhuhur';
    return (
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenSettings();
        }}
        className="fixed inset-0 z-40 flex flex-col items-center justify-center p-8 sm:p-10 text-center select-none font-mono-tabular"
        style={{ backgroundColor: '#0C0C0E', color: '#A1A1AA' }}
      >
        {cycleState.isSimulated && (
          <div className="absolute top-6 right-6 sm:top-8 sm:right-10">
            <button
              type="button"
              onClick={onStopSimulation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-800 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Hentikan Simulasi</span>
            </button>
          </div>
        )}

        <div className="max-w-4xl space-y-6 flex flex-col items-center">
          <div className="font-syne text-[100px] font-extrabold tracking-[-0.04em] leading-none text-[#0054a3] tabular-nums">
            {hh}:{mm}
            <span
              className="ml-2 text-[38px] tracking-normal opacity-45 text-[#ffffff]"
              style={{ fontFamily: 'Verdana' }}
            >
              {ss}
            </span>
          </div>
          <h2 className="font-syne text-3xl sm:text-5xl lg:text-6xl font-extrabold uppercase tracking-tight text-zinc-300">
            {isJumat
              ? "IBADAH JUM'AT"
              : cycleState.isRamadhanTarawih
                ? 'Shalat Isya & Tarawih'
                : `Shalat ${cycleState.activePrayerLabel}`}
          </h2>
        </div>
      </div>
    );
  }

  if (phase === 'SYURUQ_DIM') {
    return (
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenSettings();
        }}
        className="fixed inset-0 z-40 flex flex-col items-center justify-center p-8 sm:p-10 text-center select-none font-mono-tabular"
        style={{ backgroundColor: '#0C0C0E', color: '#A1A1AA' }}
      >
        {cycleState.isSimulated && (
          <div className="absolute top-6 right-6 sm:top-8 sm:right-10">
            <button
              type="button"
              onClick={onStopSimulation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-800 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Hentikan Simulasi</span>
            </button>
          </div>
        )}

        <div className="max-w-3xl w-full space-y-6 flex flex-col items-center">
          <h2 className="font-syne text-3xl sm:text-5xl lg:text-6xl font-extrabold uppercase tracking-tight text-zinc-200">
            Syuruq
          </h2>
          <div
            className="text-7xl sm:text-8xl lg:text-9xl font-bold tracking-tighter leading-none tabular-nums"
            style={{ color: theme.accent }}
          >
            {formatSecondsMs(cycleState.phaseRemainingSec)}
          </div>
          <div
            className="w-full max-w-xl mx-auto h-2 border border-zinc-800 bg-zinc-900 overflow-hidden"
          >
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${progressPct}%`,
                backgroundColor: theme.accent,
              }}
            />
          </div>
          <p className="text-sm sm:text-lg max-w-2xl mx-auto pt-2 leading-relaxed text-zinc-400">
            &ldquo;Waktu Subuh mulai terbit fajar selama matahari belum terbit. Apabila matahari telah terbit,{' '}
            <span className="text-red-500 font-semibold">
              maka jangan kamu lakukan salat, karena matahari itu muncul di antara dua tanduk setan.
            </span>
            &rdquo;
            <span className="block mt-2 text-xs sm:text-sm text-zinc-500 font-semibold">
              (HR Muslim, dari &apos;Abdullah bin &apos;Amr bin al-&apos;Āṣ)
            </span>
          </p>
        </div>
      </div>
    );
  }

  if (phase === 'ADZAN_ALERT') {
    return (
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenSettings();
        }}
        className="fixed inset-0 z-40 flex flex-col justify-between select-none font-mono-tabular"
        style={{
          backgroundColor: theme.canvasBg,
          color: theme.textPrimary,
        }}
      >
        {cycleState.isSimulated && (
          <div className="absolute top-4 right-4 z-10">
            <button
              type="button"
              onClick={onStopSimulation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: theme.surfaceBg,
                borderColor: theme.accent,
                color: theme.accent,
              }}
            >
              <X className="w-3.5 h-3.5" />
              <span>Hentikan Simulasi</span>
            </button>
          </div>
        )}

        {/* Center Panel */}
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <div className="max-w-4xl w-full space-y-6">
            <div
              className="text-5xl sm:text-7xl font-bold tracking-tight leading-none tabular-nums"
              style={{ color: '#343434' }}
            >
              {hh}:{mm}
              <span className="ml-2 text-[0.5em] tracking-normal opacity-35">{ss}</span>
            </div>
            <h2 className="font-syne text-4xl sm:text-6xl lg:text-7xl font-extrabold uppercase tracking-tight">
              Adzan {cycleState.activePrayerLabel}
            </h2>
            <p
              className="text-base sm:text-xl max-w-2xl mx-auto leading-relaxed"
              style={{ color: theme.textSecondary }}
            >
              Tunaikan Shalat Sunnah Qabliyah, dan Perbanyak Doa diantara Adzan dan Iqamah
            </p>
            <div
              className="w-full max-w-xl mx-auto h-2 border overflow-hidden"
              style={{
                backgroundColor: theme.surfaceElevatedBg,
                borderColor: theme.borderColor,
              }}
            >
              <div
                className="h-full transition-all duration-500"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: theme.accent,
                }}
              />
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div
          className="w-full px-6 py-3.5 border-t-[1.5px] text-xs flex items-center justify-start shrink-0"
          style={{
            backgroundColor: theme.tickerBg,
            borderColor: theme.borderColor,
            color: theme.textMuted,
          }}
        >
          <span
            className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            style={{
              backgroundColor: theme.accent,
              color: theme.accentTextOn,
            }}
          >
            Muhammadiyah KHGT System
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        onOpenSettings();
      }}
      className="fixed inset-0 z-40 flex flex-col justify-between select-none font-mono-tabular"
      style={{
        backgroundColor: theme.canvasBg,
        color: theme.textPrimary,
      }}
    >
      {cycleState.isSimulated && (
        <div className="absolute top-4 right-4 z-10">
          <button
            type="button"
            onClick={onStopSimulation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: theme.surfaceBg,
              borderColor: theme.accent,
              color: theme.accent,
            }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Hentikan Simulasi</span>
          </button>
        </div>
      )}

      {/* Center Panel */}
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <div className="max-w-4xl w-full space-y-6">
          <div
            className="text-4xl sm:text-6xl font-bold tracking-tight leading-none tabular-nums"
            style={{ color: '#343434' }}
          >
            {hh}:{mm}
            <span className="ml-2 text-[0.5em] tracking-normal opacity-35" style={{ color: '#343419' }}>{ss}</span>
          </div>
          <h2 className="font-syne text-3xl sm:text-5xl font-extrabold uppercase tracking-tight space-y-2">
            <span className="block">Iqamah {cycleState.activePrayerLabel}</span>
            <span
              className="block text-[45px] font-bold tracking-[0.2em]"
              style={{ color: theme.textSecondary }}
            >
              Dalam
            </span>
          </h2>
          <div
            className="text-7xl sm:text-8xl lg:text-9xl font-bold tracking-tighter leading-none my-4"
            style={{ color: theme.accent }}
          >
            {formatSecondsMs(cycleState.phaseRemainingSec)}
          </div>
          <div
            className="w-full max-w-xl mx-auto h-2 border overflow-hidden"
            style={{
              backgroundColor: theme.surfaceElevatedBg,
              borderColor: theme.borderColor,
            }}
          >
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${progressPct}%`,
                backgroundColor: theme.accent,
              }}
            />
          </div>
          <p
            className="text-base sm:text-xl max-w-2xl mx-auto pt-2 leading-relaxed"
            style={{ color: theme.textSecondary }}
          >
            <span className="block">Luruskan dan rapatkan Shaf</span>
            <span className="block">Harap senyapkan nada dering alat komunikasi Anda</span>
          </p>
        </div>
      </div>

      {/* Bottom Bar */}
      <div
        className="w-full px-6 py-3.5 border-t-[1.5px] text-xs flex items-center justify-start shrink-0"
        style={{
          backgroundColor: theme.tickerBg,
          borderColor: theme.borderColor,
          color: theme.textMuted,
        }}
      >
        <span
          className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
          style={{
            backgroundColor: theme.accent,
            color: theme.accentTextOn,
          }}
        >
          Muhammadiyah KHGT System
        </span>
      </div>
    </div>
  );
}
