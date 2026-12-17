import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { LOCKED_TICKER_CREDIT, type KhgtBundleResponse, type MosqueConfig } from '../types/mosque';
import { resolveThemeTokens } from '../lib/themes';
import {
  resolveBackgroundMediaType,
  resolveBackgroundUrl,
} from '../lib/defaultBackgrounds';
import {
  filterActiveFridayRoster,
  filterActiveSundaySyuruqRoster,
  formatLocalYmd,
  formatSecondsMs,
  type PrayerCycleState,
} from '../lib/prayerEngine';
import { MosqueLogoMark } from './MosqueLogoMark';

interface BackgroundVideoLayerProps {
  src: string;
  isCurrent: boolean;
  onError: () => void;
}

const BackgroundVideoLayer = memo(function BackgroundVideoLayer({
  src,
  isCurrent,
  onError,
}: BackgroundVideoLayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const enforceSilence = (el: HTMLVideoElement | null) => {
    if (!el) return;
    el.defaultMuted = true;
    el.muted = true;
    el.volume = 0;
  };

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    enforceSilence(el);
    if (isCurrent) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [isCurrent, src]);

  return (
    <video
      ref={(el) => {
        videoRef.current = el;
        enforceSilence(el);
      }}
      src={src}
      autoPlay={isCurrent}
      loop
      muted
      playsInline
      preload="auto"
      onLoadedMetadata={(e) => enforceSilence(e.currentTarget)}
      onPlay={(e) => enforceSilence(e.currentTarget)}
      onVolumeChange={(e) => enforceSilence(e.currentTarget)}
      onError={onError}
      className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-1000 ${
        isCurrent ? 'opacity-100' : 'opacity-0'
      }`}
    />
  );
});

interface TvDisplayProps {
  now: Date;
  config: MosqueConfig;
  khgtBundle: KhgtBundleResponse | null;
  cycleState: PrayerCycleState;
  onOpenSettings: () => void;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatIndonesianDate(date: Date): string {
  const formatted = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
    .format(date)
    .replace(/\bJumat\b/g, "Jum'at")
    .replace(/\bJUMAT\b/g, "JUM'AT");
  return `${formatted} M`;
}

function formatCompactDateId(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

function formatWeekdayAndDateId(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(dt)
    .replace(/\bMinggu\b/g, 'Ahad')
    .replace(/\bJumat\b/g, "Jum'at");
}

function resolveActiveHijriLabel(
  now: Date,
  todayItems: PrayerCycleState['todayItems'],
  khgtBundle: KhgtBundleResponse | null
): string {
  const magribItem = todayItems.find((item) => item.key === 'magrib');
  const nowSecOfDay =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const isAfterMagrib = magribItem
    ? nowSecOfDay >= magribItem.minutesFromMidnight * 60
    : false;

  const todayFormatted = khgtBundle?.todayHijri?.hijri_formatted || '';
  const tomorrowFormatted = khgtBundle?.tomorrowHijri?.hijri_formatted || '';
  const offlineFallback = 'Kalender Hijriah Global Tunggal (Mode Offline)';

  let rawLabel = todayFormatted;
  if (isAfterMagrib) {
    if (tomorrowFormatted && tomorrowFormatted !== offlineFallback) {
      rawLabel = tomorrowFormatted;
    } else if (
      khgtBundle?.todayHijri?.hijri_date &&
      khgtBundle.todayHijri.hijri_date.day > 0 &&
      khgtBundle.todayHijri.hijri_date.day < 29 &&
      khgtBundle.todayHijri.hijri_date.month
    ) {
      const { day, month, year } = khgtBundle.todayHijri.hijri_date;
      rawLabel = `${day + 1} ${month} ${year}`;
    } else {
      rawLabel = tomorrowFormatted || todayFormatted;
    }
  }

  const cleaned = (rawLabel || 'Kalender Hijriah')
    .replace(/\s*\bKHGT\b/gi, '')
    .trim();
  return cleaned.replace(/\b(\d{3,4})(?:\s*H)?$/i, '$1 H');
}

interface RunningTextTickerProps {
  items: string[];
  durationSec: number;
  textColor: string;
  accentColor: string;
}

const RunningTextTicker = memo(function RunningTextTicker({
  items,
  durationSec,
  textColor,
  accentColor,
}: RunningTextTickerProps) {
  const normalizedLocked = LOCKED_TICKER_CREDIT.trim().toLowerCase();
  const cleanItems = items
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s.toLowerCase() !== normalizedLocked);
  const effectiveItems =
    cleanItems.length > 0
      ? [...cleanItems, LOCKED_TICKER_CREDIT]
      : [LOCKED_TICKER_CREDIT];

  const singleItems = Array.from(
    {
      length: Math.max(
        1,
        Math.ceil(360 / Math.max(1, effectiveItems.join(' • ').length))
      ),
    },
    () => effectiveItems
  ).flat();

  return (
    <div className="flex-1 min-w-0 overflow-hidden relative" style={{ color: textColor }}>
      <div
        className="animate-marquee text-[16px] font-normal"
        style={
          {
            '--marquee-duration': `${Math.max(15, durationSec)}s`,
          } as CSSProperties
        }
      >
        <div className="flex items-center shrink-0">
          {singleItems.map((text, idx) => (
            <span key={`a-${idx}`} className="inline-flex items-center shrink-0">
              <span
                style={text === LOCKED_TICKER_CREDIT ? { color: accentColor } : undefined}
              >
                {text}
              </span>
              <span className="mx-5 opacity-45" aria-hidden="true">
                ·
              </span>
            </span>
          ))}
        </div>
        <div className="flex items-center shrink-0" aria-hidden="true">
          {singleItems.map((text, idx) => (
            <span key={`b-${idx}`} className="inline-flex items-center shrink-0">
              <span
                style={text === LOCKED_TICKER_CREDIT ? { color: accentColor } : undefined}
              >
                {text}
              </span>
              <span className="mx-5 opacity-45">·</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
});

export function TvDisplay({
  now,
  config,
  khgtBundle,
  cycleState,
  onOpenSettings,
}: TvDisplayProps) {
  const theme = resolveThemeTokens(
    config.appearance.themeId,
    config.appearance.customThemeColors
  );
  const [bgIndex, setBgIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [slideIndex, setSlideIndex] = useState(0);
  const [rosterView, setRosterView] = useState<'friday' | 'sunday'>('friday');

  const activeBackgrounds = useMemo(
    () => config.appearance.backgrounds.filter((b) => b.enabled),
    [config.appearance.backgrounds]
  );

  // Rotate background images
  useEffect(() => {
    if (activeBackgrounds.length <= 1) return;
    const ms = Math.max(5, config.appearance.backgroundIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      setBgIndex((prev) => (prev + 1) % activeBackgrounds.length);
    }, ms);
    return () => window.clearInterval(timer);
  }, [activeBackgrounds.length, config.appearance.backgroundIntervalSec]);

  // Closest upcoming Friday from active roster (auto-excludes completed Friday Khutbah)
  const upcomingFriday = useMemo(() => {
    const active = filterActiveFridayRoster(
      config.fridayRoster,
      now,
      cycleState.todayItems,
      config
    );
    const sorted = [...active].sort((a, b) => a.date.localeCompare(b.date));
    return sorted[0] || null;
  }, [config, cycleState.todayItems, now]);

  // Closest upcoming Sunday Kajian Syuruq
  const upcomingSunday = useMemo(() => {
    const active = filterActiveSundaySyuruqRoster(
      config.sundaySyuruqRoster || [],
      now,
      cycleState.todayItems
    );
    const sorted = [...active].sort((a, b) => a.date.localeCompare(b.date));
    return sorted[0] || null;
  }, [config.sundaySyuruqRoster, cycleState.todayItems, now]);

  // Alternate between Petugas Jum'at and Kajian Syuruq Ahad
  useEffect(() => {
    if (!upcomingFriday || !upcomingSunday) return;
    const ms = Math.max(5, config.appearance.slideIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      setRosterView((prev) => (prev === 'friday' ? 'sunday' : 'friday'));
    }, ms);
    return () => window.clearInterval(timer);
  }, [upcomingFriday, upcomingSunday, config.appearance.slideIntervalSec]);

  const activeRosterMode: 'friday' | 'sunday' =
    upcomingFriday && upcomingSunday
      ? rosterView
      : upcomingSunday
        ? 'sunday'
        : 'friday';

  const enabledInfoSlides = useMemo(
    () => config.infoSlides.filter((s) => s.enabled),
    [config.infoSlides]
  );

  useEffect(() => {
    if (enabledInfoSlides.length <= 1) return;
    const ms = Math.max(5, config.appearance.slideIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % enabledInfoSlides.length);
    }, ms);
    return () => window.clearInterval(timer);
  }, [enabledInfoSlides.length, config.appearance.slideIntervalSec]);

  const safeBgIdx = activeBackgrounds.length > 0 ? bgIndex % activeBackgrounds.length : 0;
  const safeSlideIdx =
    enabledInfoSlides.length > 0 ? slideIndex % enabledInfoSlides.length : 0;
  const currentInfoSlide = enabledInfoSlides[safeSlideIdx] || null;

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  const scrimAlpha = Math.min(0.96, Math.max(0.45, config.appearance.scrimOpacity));

  const combinedLocation = [
    config.mosque.address,
    config.location.districtName,
    config.location.cityName,
  ]
    .filter(Boolean)
    .join(', ');

  const logoSizePx = Math.min(
    180,
    Math.max(40, Math.round(config.mosque.logoSizePx ?? 96))
  );
  const logoAlign = config.mosque.logoAlign || 'left';
  const showLogo =
    config.mosque.showLogo !== false && config.mosque.logoUrl !== 'none';
  const showName =
    config.mosque.showName !== false && Boolean(config.mosque.name.trim());
  const showSubtitle =
    config.mosque.showSubtitle !== false && Boolean(config.mosque.subtitle.trim());
  const showAddress =
    config.mosque.showAddress !== false && Boolean(combinedLocation.trim());
  const hasIdentityContent = showLogo || showName || showSubtitle || showAddress;

  // Show giant countdown during Sorot Menjelang Adzan window (default 3 minutes = 180 seconds)
  const preAdzanTotalSec = Math.min(5, Math.max(1, config.automation.preAdzanMinutes ?? 3)) * 60;
  const showAdzanCountdown =
    cycleState.countdownToNextSec > 0 && cycleState.countdownToNextSec <= preAdzanTotalSec;

  return (
    <div
      onClick={() => {
        onOpenSettings();
      }}
      className="relative min-h-screen lg:h-screen w-screen overflow-y-auto lg:overflow-hidden select-none flex flex-col lg:grid lg:grid-cols-[380px_1fr] lg:grid-rows-[1fr_auto]"
      style={{
        backgroundColor: theme.canvasBg,
        color: theme.textPrimary,
      }}
    >
      {/* Background Photography & Measured Contrast Scrim */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        {activeBackgrounds.map((bg, idx) => {
          const isCurrent = idx === safeBgIdx;
          const url = resolveBackgroundUrl(bg.source);
          const mediaType = resolveBackgroundMediaType(bg);
          const hasFailed = failedImages[bg.id];
          if (hasFailed) return null;

          if (mediaType === 'video') {
            return (
              <BackgroundVideoLayer
                key={bg.id}
                src={url}
                isCurrent={isCurrent}
                onError={() =>
                  setFailedImages((prev) => ({
                    ...prev,
                    [bg.id]: true,
                  }))
                }
              />
            );
          }

          return (
            <img
              key={bg.id}
              src={url}
              alt={bg.label}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedImages((prev) => ({
                  ...prev,
                  [bg.id]: true,
                }))
              }
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-1000 ${
                isCurrent ? 'opacity-100' : 'opacity-0'
              } ${isCurrent && config.appearance.kenBurnsEnabled ? 'animate-ken-burns' : ''}`}
            />
          );
        })}

        <div
          className="absolute inset-0"
          style={{
            backgroundColor: `rgba(${theme.scrimColorRgb}, ${Math.min(0.96, scrimAlpha + 0.22)})`,
          }}
        />

        {/* Radial Accent Glow */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(circle at 70% 30%, ${theme.accentSoftBg} 0%, transparent 60%)`,
          }}
        />
      </div>

      {/* Left Sidebar (380px) */}
      <aside
        className="relative z-10 border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] p-5 xl:p-6 flex flex-col gap-3 xl:gap-4 backdrop-blur-sm min-h-0"
        style={{
          backgroundColor: theme.surfaceBg,
          borderColor: theme.borderColor,
        }}
      >
        {/* Identity Block */}
        {hasIdentityContent && (
          <div className="border-b pb-3.5 xl:pb-4" style={{ borderColor: theme.borderColor }}>
            {showLogo && (
              <div
                className={`mb-2.5 flex ${
                  logoAlign === 'center'
                    ? 'justify-center'
                    : logoAlign === 'right'
                      ? 'justify-end'
                      : 'justify-start'
                }`}
              >
                <div
                  className="shrink-0"
                  style={{ width: `${logoSizePx}px`, height: `${logoSizePx}px` }}
                >
                  <MosqueLogoMark
                    logoUrl={config.mosque.logoUrl}
                    alt={`Logo ${config.mosque.name}`}
                    accentColor={theme.accent}
                    className="w-full h-full"
                  />
                </div>
              </div>
            )}
            {showName && (
              <h1
                className="text-lg xl:text-2xl font-bold uppercase leading-[1.1] tracking-tight mb-1"
                style={{ color: theme.textPrimary }}
              >
                {config.mosque.name}
              </h1>
            )}
            {showSubtitle && (
              <div
                className="text-[17px] font-semibold mb-1.5"
                style={{ color: theme.accent }}
              >
                {config.mosque.subtitle}
              </div>
            )}
            {showAddress && (
              <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                {combinedLocation}
              </p>
            )}
          </div>
        )}

        {/* Digital Clock (moved above Date Block, right-aligned) */}
        <div
          className="border-b pb-3.5 xl:pb-4 text-right"
          style={{ borderColor: theme.borderColor }}
        >
          <div
            className="flex items-baseline justify-end gap-2 leading-none"
            style={{ color: theme.accent }}
          >
            <span className="font-syne font-extrabold tracking-[-0.04em] leading-[0.9] text-4xl xl:text-[2.85rem] tabular-nums">
              {hh}:{mm}
            </span>
            <span className="font-mono-tabular text-base xl:text-lg font-normal opacity-70 tabular-nums text-[#ffffff]">
              {ss}
            </span>
          </div>
        </div>

        {/* Date Block (right-aligned) */}
        <div className="flex flex-col gap-1.5 text-right">
          <div
            className="font-semibold leading-snug"
            style={{ color: theme.textPrimary, fontSize: '16px' }}
          >
            {formatIndonesianDate(now)}
          </div>
          <div
            className="font-mono-tabular text-xs xl:text-sm font-bold pt-1.5 border-t"
            style={{
              color: theme.accent,
              borderColor: theme.borderColor,
            }}
          >
            {resolveActiveHijriLabel(now, cycleState.todayItems, khgtBundle)}
          </div>
        </div>

        {/* Prayer Grid */}
        <div className="grid gap-1.5 mt-auto">
          {cycleState.todayItems.map((item) => {
            const isNext = item.key === cycleState.nextPrayerKey;
            return (
              <div
                key={item.key}
                className="flex justify-between items-center px-3.5 py-2 xl:py-2.5 border rounded-[4px] transition-colors"
                style={{
                  borderColor: isNext ? theme.accent : theme.borderColor,
                  backgroundColor: isNext ? theme.accentSoftBg : 'transparent',
                }}
              >
                <span
                  className="text-xs uppercase font-semibold tracking-wider"
                  style={{ color: isNext ? theme.accent : theme.textPrimary }}
                >
                  {item.label}
                </span>
                <span
                  className="font-mono-tabular text-sm xl:text-base font-bold"
                  style={{ color: isNext ? theme.accent : theme.textPrimary }}
                >
                  {item.timeStr}
                </span>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Content Stage */}
      <main className="relative z-10 p-6 xl:p-11 flex flex-col justify-between gap-6 min-h-0 flex-1">
        {/* Center Stage: Show countdown only within 3 minutes before Adzan; otherwise showcase rotating Info & Ayat slides */}
        <div className="my-auto flex flex-col items-center justify-center text-center py-4 w-full max-w-4xl mx-auto">
          {showAdzanCountdown ? (
            <div className="w-full max-w-2xl mx-auto flex flex-col items-center">
              <div
                className="font-syne text-2xl sm:text-3xl xl:text-5xl uppercase tracking-[0.12em] font-extrabold leading-tight mb-4 flex flex-col items-center"
                style={{ color: theme.accent }}
              >
                <span className="text-[#ffffff]">ADZAN</span>
                <span className="text-[35px]">DALAM</span>
              </div>
              <div className="font-syne font-extrabold tracking-[-0.04em] leading-[0.9] tabular-nums text-[clamp(5rem,11.5vw,11rem)] text-white mb-6">
                {formatSecondsMs(cycleState.countdownToNextSec)}
              </div>
              <div
                className="w-full max-w-xl mx-auto h-2.5 border overflow-hidden"
                style={{
                  backgroundColor: theme.surfaceElevatedBg,
                  borderColor: theme.borderColor,
                }}
              >
                <div
                  className="h-full transition-all duration-500"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        0,
                        ((preAdzanTotalSec - Math.min(preAdzanTotalSec, cycleState.countdownToNextSec)) /
                          preAdzanTotalSec) *
                          100
                      )
                    )}%`,
                    backgroundColor: theme.accent,
                  }}
                />
              </div>
            </div>
          ) : currentInfoSlide ? (
            <div className="w-full space-y-4">
              <div className="flex items-center justify-center">
                <span
                  className="font-mono-tabular text-[11px] uppercase tracking-[0.18em] font-medium"
                  style={{ color: theme.accent }}
                >
                  {currentInfoSlide.category}
                  {currentInfoSlide.reference ? ` · ${currentInfoSlide.reference}` : ''}
                </span>
              </div>

              {currentInfoSlide.arabicText && (
                <p
                  dir="rtl"
                  className="font-arabic text-3xl sm:text-4xl xl:text-5xl leading-relaxed"
                  style={{ color: theme.accent }}
                >
                  {currentInfoSlide.arabicText}
                </p>
              )}

              <h2
                className="font-syne font-extrabold tracking-[-0.02em] text-2xl sm:text-3xl xl:text-4xl leading-tight"
                style={{ color: theme.textPrimary }}
              >
                {currentInfoSlide.title}
              </h2>

              <p
                className="text-sm sm:text-base xl:text-lg max-w-2xl mx-auto leading-relaxed"
                style={{ color: theme.textSecondary }}
              >
                {currentInfoSlide.body}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {config.mosque.subtitle && (
                <div
                  className="font-mono-tabular text-xs uppercase tracking-[0.2em]"
                  style={{ color: theme.accent }}
                >
                  {config.mosque.subtitle}
                </div>
              )}
              <h2
                className="font-syne font-extrabold tracking-[-0.03em] text-3xl sm:text-4xl xl:text-5xl uppercase"
                style={{ color: theme.textPrimary }}
              >
                {config.mosque.name}
              </h2>
            </div>
          )}
        </div>

        {/* Bottom Content Sections: Laporan Kas Masjid (1.5fr, hidden if 0) & Petugas Jumat (1fr) */}
        <section
          className={`grid grid-cols-1 ${
            (Number(config.treasury.balance) || 0) > 0
              ? 'xl:grid-cols-[1.5fr_1fr]'
              : ''
          } gap-5 xl:gap-7 border-t-[1.5px] pt-5 xl:pt-7 shrink-0`}
          style={{ borderColor: theme.borderColor }}
        >
          {/* Left Card (1.5fr): Laporan Kas Masjid */}
          {(Number(config.treasury.balance) || 0) > 0 && (
            <div
              className="border p-5 xl:p-6 flex flex-col justify-between min-h-[144px]"
              style={{
                borderColor: theme.borderColor,
                backgroundColor: theme.surfaceElevatedBg,
              }}
            >
              <div
                className="font-mono-tabular text-[10.5px] uppercase tracking-[0.15em] font-medium mb-3"
                style={{ color: theme.textMuted }}
              >
                Laporan Kas Masjid
              </div>
              <div className="my-auto">
                <div
                  className="font-mono-tabular text-2xl sm:text-3xl xl:text-[2.35rem] font-bold leading-tight tabular-nums"
                  style={{ color: theme.accent }}
                >
                  {formatRupiah(config.treasury.balance)}
                </div>
                <div
                  className="text-xs xl:text-sm mt-2 flex flex-wrap items-center gap-x-4 gap-y-1"
                  style={{ color: theme.textMuted }}
                >
                  <span>
                    Pemasukan Pekan Ini:{' '}
                    <span className="font-semibold" style={{ color: theme.accent }}>
                      +{formatRupiah(config.treasury.weeklyIncome)}
                    </span>
                  </span>
                  <span>
                    Pengeluaran:{' '}
                    <span className="font-mono-tabular" style={{ color: theme.textSecondary }}>
                      -{formatRupiah(config.treasury.weeklyExpense)}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Right Card (1fr): Bergantian antara Petugas Jum'at & Kajian Syuruq Ahad */}
          <div
            className="border p-5 xl:p-6 flex flex-col justify-between min-h-[144px]"
            style={{
              borderColor: theme.borderColor,
              backgroundColor: theme.surfaceElevatedBg,
            }}
          >
            {activeRosterMode === 'sunday' && upcomingSunday ? (
              <>
                <div className="flex items-center justify-between gap-2 mb-3 text-[16px]">
                  <div
                    className="font-mono-tabular text-[16px] uppercase tracking-[0.15em] font-bold"
                    style={{ color: theme.textMuted }}
                  >
                    Jadwal Kajian
                  </div>
                  <div
                    className="font-mono-tabular text-[16px] font-bold uppercase tracking-wider text-right"
                    style={{ color: theme.accent }}
                  >
                    {formatWeekdayAndDateId(upcomingSunday.date)}
                  </div>
                </div>

                <div className="grid gap-2.5">
                  <div
                    className="flex justify-between items-baseline gap-3 text-xs xl:text-sm border-b pb-1.5"
                    style={{ borderColor: theme.borderColor }}
                  >
                    <span
                      className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                      style={{ color: theme.textMuted }}
                    >
                      Jenis
                    </span>
                    <span
                      className="font-bold text-[15px] text-right truncate"
                      style={{ color: theme.textPrimary }}
                    >
                      {upcomingSunday.studyType || 'Kajian Syuruq'}
                    </span>
                  </div>
                  <div
                    className="flex justify-between items-baseline gap-3 text-xs xl:text-sm border-b pb-1.5"
                    style={{ borderColor: theme.borderColor }}
                  >
                    <span
                      className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                      style={{ color: theme.textMuted }}
                    >
                      Pemateri
                    </span>
                    <span
                      className="font-bold text-[15px] text-right truncate"
                      style={{ color: theme.textPrimary }}
                    >
                      {upcomingSunday.speaker}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline gap-3 text-xs xl:text-sm">
                    <span
                      className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                      style={{ color: theme.textMuted }}
                    >
                      Tema
                    </span>
                    <span
                      className="font-bold text-[15px] text-right leading-snug line-clamp-2"
                      style={{ color: theme.textPrimary }}
                    >
                      {upcomingSunday.topic}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 mb-3 text-[16px]">
                  <div
                    className="font-mono-tabular text-[16px] uppercase tracking-[0.15em] font-bold"
                    style={{ color: theme.textMuted }}
                  >
                    Petugas Jum&apos;at Mendatang
                  </div>
                  {upcomingFriday && (
                    <div
                      className="font-mono-tabular text-[16px] font-bold uppercase tracking-wider"
                      style={{ color: theme.accent }}
                    >
                      {formatCompactDateId(upcomingFriday.date)}
                    </div>
                  )}
                </div>

                {upcomingFriday ? (
                  <div className="grid gap-2.5">
                    <div
                      className="flex justify-between items-baseline gap-3 text-xs xl:text-sm border-b pb-1.5"
                      style={{ borderColor: theme.borderColor }}
                    >
                      <span
                        className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                        style={{ color: theme.textMuted }}
                      >
                        Khatib
                      </span>
                      <span
                        className="font-bold text-[15px] text-right truncate"
                        style={{ color: theme.textPrimary }}
                      >
                        {upcomingFriday.khatib}
                      </span>
                    </div>
                    <div
                      className="flex justify-between items-baseline gap-3 text-xs xl:text-sm border-b pb-1.5"
                      style={{ borderColor: theme.borderColor }}
                    >
                      <span
                        className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                        style={{ color: theme.textMuted }}
                      >
                        Imam
                      </span>
                      <span
                        className="font-bold text-[15px] text-right truncate"
                        style={{ color: theme.textPrimary }}
                      >
                        {upcomingFriday.imam}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline gap-3 text-xs xl:text-sm">
                      <span
                        className="uppercase text-[16px] tracking-[0.05em] shrink-0"
                        style={{ color: theme.textMuted }}
                      >
                        Muadzin
                      </span>
                      <span
                        className="font-bold text-[15px] text-right truncate"
                        style={{ color: theme.textPrimary }}
                      >
                        {upcomingFriday.muadzin}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs my-auto" style={{ color: theme.textMuted }}>
                    Belum ada jadwal petugas Shalat Jum&apos;at maupun Jadwal Kajian terdaftar.
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {/* Bottom Broadcast Footer */}
      <footer
        className="relative z-10 lg:col-span-2 border-t-[1.5px] px-6 xl:px-8 py-[10px] flex items-center gap-6 shrink-0"
        style={{
          backgroundColor: theme.tickerBg,
          borderColor: theme.borderColor,
        }}
      >
        <span
          className="px-3 py-1 text-[13px] font-extrabold uppercase tracking-wider rounded-[2px] shrink-0"
          style={{
            backgroundColor: theme.accent,
            color: theme.accentTextOn,
          }}
        >
          Info
        </span>

        <RunningTextTicker
          items={config.runningTexts}
          durationSec={config.marqueeDurationSec}
          textColor={theme.textMuted}
          accentColor={theme.accent}
        />
      </footer>
    </div>
  );
}
