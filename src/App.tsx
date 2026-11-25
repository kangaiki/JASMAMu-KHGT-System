import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  KhgtBundleResponse,
  MainPrayerKey,
  MosqueConfig,
  PrayerPhase,
} from './types/mosque';
import {
  computePrayerCycleState,
  filterActiveFridayRoster,
  filterActiveSundaySyuruqRoster,
  formatLocalYmd,
  type SimulationOverride,
} from './lib/prayerEngine';
import {
  playConfiguredAlertSound,
  playIqamahTick,
} from './lib/audioAlert';
import { TvDisplay } from './components/TvDisplay';
import { PrayerPhaseOverlays } from './components/PrayerPhaseOverlays';
import { PinModal } from './components/PinModal';
import { BackPanelModal, type AdminTab } from './components/BackPanelModal';
import {
  loadCachedAppearance,
  resolveThemeTokens,
  saveCachedAppearance,
  type CachedAppearance,
} from './lib/themes';

const PIN_LOCKOUT_STORAGE_KEY = 'khgt_pin_lockout_until_v1';
const BACK_PANEL_IDLE_RELOCK_MS = 60_000;

function readStoredPinLockout(): number {
  try {
    const raw = window.localStorage.getItem(PIN_LOCKOUT_STORAGE_KEY);
    if (!raw) return 0;
    const ts = Number(raw);
    if (Number.isFinite(ts) && ts > Date.now()) {
      return ts;
    }
    window.localStorage.removeItem(PIN_LOCKOUT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return 0;
}

export default function App() {
  const [config, setConfig] = useState<MosqueConfig | null>(null);
  const [cachedAppearance, setCachedAppearance] = useState<CachedAppearance | null>(() =>
    loadCachedAppearance()
  );
  const [isDefaultPin, setIsDefaultPin] = useState(true);
  const [expectedPinLength, setExpectedPinLength] = useState<number | null>(null);
  const [pinFailedAttempts, setPinFailedAttempts] = useState(0);
  const [pinLockoutUntilMs, setPinLockoutUntilMs] = useState<number>(() =>
    readStoredPinLockout()
  );
  const [lockoutNoticeVisible, setLockoutNoticeVisible] = useState(false);
  const lockoutToastTimerRef = useRef<number | null>(null);
  const [khgtBundle, setKhgtBundle] = useState<KhgtBundleResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  // Auth & Panel modals
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [backPanelOpen, setBackPanelOpen] = useState(false);
  const [backPanelTab, setBackPanelTab] = useState<AdminTab>('identity');
  const [verifiedPin, setVerifiedPin] = useState('');
  const [backPanelClosedAtMs, setBackPanelClosedAtMs] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Simulation override
  const [simulation, setSimulation] = useState<SimulationOverride | null>(null);

  const loadKhgtBundle = useCallback(async (dateStr: string) => {
    try {
      const res = await fetch(`/api/khgt/bundle?date=${encodeURIComponent(dateStr)}`);
      if (!res.ok) return;
      const bundle = (await res.json()) as KhgtBundleResponse;
      if (bundle.success) {
        setKhgtBundle(bundle);
      }
    } catch {
      // Keep existing bundle if network temporarily drops
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    try {
      setLoadError(null);
      const todayStr = formatLocalYmd(new Date());
      const [cfgRes, khgtRes] = await Promise.all([
        fetch('/api/config', { cache: 'no-store' }),
        fetch(`/api/khgt/bundle?date=${encodeURIComponent(todayStr)}`, {
          cache: 'no-store',
        }),
      ]);
      if (!cfgRes.ok) {
        throw new Error('Gagal memuat konfigurasi masjid dari server.');
      }
      const cfgJson = (await cfgRes.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        isDefaultPin?: boolean;
        pinLength?: number | null;
        pinLockoutRemainingSec?: number;
      };
      if (cfgJson.config) {
        setConfig(cfgJson.config);
        setIsDefaultPin(Boolean(cfgJson.isDefaultPin));
        setExpectedPinLength(
          typeof cfgJson.pinLength === 'number' ? cfgJson.pinLength : null
        );
        if (
          typeof cfgJson.pinLockoutRemainingSec === 'number' &&
          cfgJson.pinLockoutRemainingSec > 0
        ) {
          const until = Date.now() + cfgJson.pinLockoutRemainingSec * 1000;
          setPinLockoutUntilMs((prev) => Math.max(prev, until));
          try {
            window.localStorage.setItem(PIN_LOCKOUT_STORAGE_KEY, String(until));
          } catch {
            // Ignore storage errors
          }
        }
      }
      if (khgtRes.ok) {
        const bundleJson = (await khgtRes.json()) as KhgtBundleResponse;
        if (bundleJson.success) {
          setKhgtBundle(bundleJson);
        }
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal terhubung ke server lokal.'
      );
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Real-time server config sync (SSE stream + focus refresh) so saved changes apply immediately to TV
  const lastLocationKeyRef = useRef<string>('');
  useEffect(() => {
    if (!config?.location) return;
    const nextKey = `${config.location.lat.toFixed(4)},${config.location.lng.toFixed(4)}`;
    if (lastLocationKeyRef.current && lastLocationKeyRef.current !== nextKey) {
      void loadKhgtBundle(formatLocalYmd(new Date()));
    }
    lastLocationKeyRef.current = nextKey;
  }, [config?.location, loadKhgtBundle]);

  useEffect(() => {
    let disposed = false;

    const refreshLatestConfig = async () => {
      try {
        const res = await fetch('/api/config', { cache: 'no-store' });
        if (!res.ok || disposed) return;
        const json = (await res.json()) as {
          success?: boolean;
          config?: MosqueConfig;
          isDefaultPin?: boolean;
          pinLength?: number | null;
        };
        if (!disposed && json.success && json.config) {
          setConfig(json.config);
          if (typeof json.isDefaultPin === 'boolean') {
            setIsDefaultPin(json.isDefaultPin);
          }
          if (typeof json.pinLength === 'number' || json.pinLength === null) {
            setExpectedPinLength(json.pinLength);
          }
        }
      } catch {
        // Ignore transient network errors
      }
    };

    const evtSource = new EventSource('/api/config/stream');
    evtSource.onmessage = (event) => {
      if (disposed) return;
      try {
        const payload = JSON.parse(event.data) as {
          type?: string;
          config?: MosqueConfig;
          isDefaultPin?: boolean;
          pinLength?: number | null;
        };
        if (payload.config) {
          setConfig(payload.config);
          if (typeof payload.isDefaultPin === 'boolean') {
            setIsDefaultPin(payload.isDefaultPin);
          }
          if (typeof payload.pinLength === 'number' || payload.pinLength === null) {
            setExpectedPinLength(payload.pinLength);
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshLatestConfig();
      }
    };
    const onFocus = () => {
      void refreshLatestConfig();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      disposed = true;
      evtSource.close();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!config?.appearance) return;
    const next: CachedAppearance = {
      themeId: config.appearance.themeId,
      customThemeColors: config.appearance.customThemeColors,
    };
    setCachedAppearance(next);
    saveCachedAppearance(next);
  }, [config?.appearance]);

  // 1-second precision clock tick + midnight KHGT refresh
  const lastDateRef = useRef<string>(formatLocalYmd(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = new Date();
      setNow(current);
      const ymd = formatLocalYmd(current);
      if (ymd !== lastDateRef.current) {
        lastDateRef.current = ymd;
        void loadKhgtBundle(ymd);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loadKhgtBundle]);

  // Periodic KHGT refresh every 6 hours
  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadKhgtBundle(formatLocalYmd(new Date()));
    }, 6 * 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [loadKhgtBundle]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const showLockoutToast = useCallback(() => {
    setLockoutNoticeVisible(true);
    if (lockoutToastTimerRef.current !== null) {
      window.clearTimeout(lockoutToastTimerRef.current);
    }
    lockoutToastTimerRef.current = window.setTimeout(() => {
      setLockoutNoticeVisible(false);
      lockoutToastTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (lockoutToastTimerRef.current !== null) {
        window.clearTimeout(lockoutToastTimerRef.current);
      }
    };
  }, []);

  const pinLockoutRemainingSec =
    pinLockoutUntilMs > now.getTime()
      ? Math.ceil((pinLockoutUntilMs - now.getTime()) / 1000)
      : 0;

  useEffect(() => {
    if (pinLockoutUntilMs > 0 && now.getTime() >= pinLockoutUntilMs) {
      setPinLockoutUntilMs(0);
      setPinFailedAttempts(0);
      setLockoutNoticeVisible(false);
      try {
        window.localStorage.removeItem(PIN_LOCKOUT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, [pinLockoutUntilMs, now]);

  // Auto-lock Back Panel session if closed and idle for 1 minute (paused while simulation is active)
  useEffect(() => {
    if (backPanelOpen || simulation || !verifiedPin || backPanelClosedAtMs <= 0) return;
    const elapsed = Date.now() - backPanelClosedAtMs;
    const remaining = BACK_PANEL_IDLE_RELOCK_MS - elapsed;
    if (remaining <= 0) {
      setVerifiedPin('');
      setBackPanelClosedAtMs(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setVerifiedPin('');
      setBackPanelClosedAtMs(0);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [backPanelOpen, simulation, verifiedPin, backPanelClosedAtMs]);

  const openSettingsFlow = useCallback(() => {
    if (pinLockoutUntilMs > Date.now()) {
      setPinModalOpen(false);
      showLockoutToast();
      return;
    }
    setBackPanelTab('identity');
    const isSessionExpired =
      backPanelClosedAtMs > 0 &&
      Date.now() - backPanelClosedAtMs >= BACK_PANEL_IDLE_RELOCK_MS;
    if (verifiedPin && !isSessionExpired) {
      setBackPanelClosedAtMs(0);
      setBackPanelOpen(true);
    } else {
      if (isSessionExpired) {
        setVerifiedPin('');
        setBackPanelClosedAtMs(0);
      }
      setPinModalOpen(true);
    }
  }, [pinLockoutUntilMs, verifiedPin, backPanelClosedAtMs, showLockoutToast]);

  const stopSimulationAndReturnToPanel = useCallback(() => {
    setSimulation(null);
    setBackPanelTab('security');
    if (pinLockoutUntilMs > Date.now()) {
      showLockoutToast();
      return;
    }
    if (verifiedPin) {
      setBackPanelClosedAtMs(0);
      setBackPanelOpen(true);
    } else {
      setPinModalOpen(true);
    }
  }, [pinLockoutUntilMs, verifiedPin, showLockoutToast]);

  // Keyboard shortcuts: Ctrl+K or Alt+S opens settings, Escape closes simulation and returns to PIN & Simulasi
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'k') || (e.altKey && e.key.toLowerCase() === 's')) {
        e.preventDefault();
        openSettingsFlow();
      } else if (e.key === 'Escape' && simulation && !backPanelOpen && !pinModalOpen) {
        stopSimulationAndReturnToPanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSettingsFlow, stopSimulationAndReturnToPanel, simulation, backPanelOpen, pinModalOpen]);

  const cycleState = useMemo(() => {
    if (!config) return null;
    return computePrayerCycleState(now, khgtBundle?.schedules || [], config, simulation, khgtBundle);
  }, [now, khgtBundle, config, simulation]);

  // Auto-advance Friday Jumat Adzan simulation into SHALAT_DIM; stop simulation once final phase hits 0
  useEffect(() => {
    if (!simulation || !cycleState || cycleState.phaseRemainingSec > 0) return;
    if (
      simulation.phase === 'ADZAN_ALERT' &&
      cycleState.isFriday &&
      simulation.prayerKey === 'dhuhur'
    ) {
      setSimulation({
        phase: 'SHALAT_DIM',
        prayerKey: simulation.prayerKey,
        startedAtMs: Date.now(),
      });
      return;
    }
    setSimulation(null);
  }, [simulation, cycleState]);

  // Auto-remove completed Friday schedules when Khutbah Jum'at / Layar Gelap Khutbah Jum'at finishes
  const lastPrunedKeyRef = useRef<string>('');
  useEffect(() => {
    if (!config || !cycleState) return;
    const activeRoster = filterActiveFridayRoster(
      config.fridayRoster,
      now,
      cycleState.todayItems,
      config
    );
    if (activeRoster.length === config.fridayRoster.length) return;

    const removedKey = config.fridayRoster
      .filter((item) => !activeRoster.some((a) => a.id === item.id))
      .map((item) => `${item.id}:${item.date}`)
      .join('|');

    setConfig((prev) => (prev ? { ...prev, fridayRoster: activeRoster } : prev));

    if (removedKey && lastPrunedKeyRef.current !== removedKey) {
      lastPrunedKeyRef.current = removedKey;
      void fetch('/api/friday-roster/prune', { method: 'POST' }).catch(() => {});
    }
  }, [config, cycleState, now]);

  // Auto-remove expired Kajian schedules when entering a new Gregorian date
  const lastPrunedKajianKeyRef = useRef<string>('');
  useEffect(() => {
    if (!config) return;
    const currentRoster = config.sundaySyuruqRoster || [];
    if (currentRoster.length === 0) return;

    const activeRoster = filterActiveSundaySyuruqRoster(currentRoster, now);
    if (activeRoster.length === currentRoster.length) return;

    const removedKey = currentRoster
      .filter((item) => !activeRoster.some((a) => a.id === item.id))
      .map((item) => `${item.id}:${item.date}`)
      .join('|');

    setConfig((prev) =>
      prev ? { ...prev, sundaySyuruqRoster: activeRoster } : prev
    );

    if (removedKey && lastPrunedKajianKeyRef.current !== removedKey) {
      lastPrunedKajianKeyRef.current = removedKey;
      void fetch('/api/kajian-roster/prune', { method: 'POST' }).catch(() => {});
    }
  }, [config, now]);

  // Audio alert transitions (Adzan, Iqamah, and Syuruq entry)
  const prevPhaseRef = useRef<PrayerPhase | null>(null);
  const prevNowSecRef = useRef<number | null>(null);
  const lastSyuruqTriggeredYmdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!cycleState || !config) return;
    const prev = prevPhaseRef.current;
    const current = cycleState.phase;
    prevPhaseRef.current = current;

    const nowSecOfDay =
      now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const prevSecOfDay = prevNowSecRef.current;
    prevNowSecRef.current = nowSecOfDay;

    if (!config.automation.audioEnabled) return;

    const vol = config.automation.audioVolume ?? 80;
    const customSounds = config.automation.customSounds || [];

    if (prev !== current) {
      if (current === 'ADZAN_ALERT') {
        playConfiguredAlertSound(
          config.automation.adzanSoundId || 'preset:alarm-adzan',
          customSounds,
          vol
        );
      } else if (current === 'SHALAT_DIM' && prev === 'IQAMAH_COUNTDOWN') {
        playConfiguredAlertSound(
          config.automation.iqamahSoundId || 'preset:alarm-iqamah',
          customSounds,
          vol
        );
      } else if (current === 'SYURUQ_DIM' && cycleState.isSimulated) {
        playConfiguredAlertSound(
          config.automation.syuruqSoundId || 'preset:alarm-syuruq',
          customSounds,
          vol
        );
      }
    }

    if (!cycleState.isSimulated) {
      const syuruqItem = cycleState.todayItems.find((item) => item.key === 'terbit');
      if (syuruqItem) {
        const syuruqStartSec = syuruqItem.minutesFromMidnight * 60;
        const todayYmd = formatLocalYmd(now);
        const crossedIntoSyuruq =
          (prevSecOfDay !== null &&
            prevSecOfDay < syuruqStartSec &&
            nowSecOfDay >= syuruqStartSec &&
            nowSecOfDay < syuruqStartSec + 10) ||
          (prevSecOfDay === null && nowSecOfDay === syuruqStartSec);

        if (crossedIntoSyuruq && lastSyuruqTriggeredYmdRef.current !== todayYmd) {
          lastSyuruqTriggeredYmdRef.current = todayYmd;
          playConfiguredAlertSound(
            config.automation.syuruqSoundId || 'preset:alarm-syuruq',
            customSounds,
            vol
          );
        }
      }
    }

    if (
      current === 'IQAMAH_COUNTDOWN' &&
      cycleState.phaseRemainingSec > 0 &&
      cycleState.phaseRemainingSec <= 5
    ) {
      playIqamahTick(vol);
    }
  }, [cycleState, config, now]);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if fullscreen denied by iframe policy
    }
  }

  const activeAppearance = config?.appearance || cachedAppearance;
  const splashTheme = resolveThemeTokens(
    activeAppearance?.themeId || 'oled-black',
    activeAppearance?.customThemeColors
  );

  if (loadError) {
    return (
      <div
        className="h-screen w-screen font-mono-tabular flex flex-col items-center justify-center p-6 text-center transition-colors duration-200"
        style={{
          backgroundColor: splashTheme.canvasBg,
          color: splashTheme.textPrimary,
        }}
      >
        <h1
          className="font-syne text-2xl font-extrabold uppercase mb-2"
          style={{ color: splashTheme.accent }}
        >
          Gagal Memuat Aplikasi Jam Masjid
        </h1>
        <p className="text-sm mb-5 max-w-md" style={{ color: splashTheme.textMuted }}>
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => void loadInitialData()}
          className="px-4 py-2 text-sm font-bold cursor-pointer hover:opacity-90 transition-opacity"
          style={{
            backgroundColor: splashTheme.accent,
            color: splashTheme.accentTextOn,
          }}
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  if (!config || !cycleState) {
    return (
      <div
        className="h-screen w-screen font-mono-tabular flex flex-col items-center justify-center p-6 text-center transition-colors duration-200"
        style={{
          backgroundColor: splashTheme.canvasBg,
          color: splashTheme.textPrimary,
        }}
      >
        <div
          className="font-syne text-xl font-extrabold uppercase tracking-tight"
          style={{ color: splashTheme.accent }}
        >
          Menyiapkan JASMATV Muhammadiyah KHGT System...
        </div>
        <div className="mt-2 text-xs" style={{ color: splashTheme.textMuted }}>
          Menghubungkan jadwal shalat resmi api-khgt.muhammadiyah.or.id
        </div>
      </div>
    );
  }

  return (
    <>
      <TvDisplay
        now={now}
        config={config}
        khgtBundle={khgtBundle}
        cycleState={cycleState}
        onOpenSettings={openSettingsFlow}
      />

      <PrayerPhaseOverlays
        now={now}
        config={config}
        cycleState={cycleState}
        onStopSimulation={stopSimulationAndReturnToPanel}
        onOpenSettings={openSettingsFlow}
      />

      <PinModal
        isOpen={pinModalOpen}
        isDefaultPin={isDefaultPin}
        expectedPinLength={expectedPinLength}
        initialFailedAttempts={pinFailedAttempts}
        appearance={config.appearance}
        onClose={() => setPinModalOpen(false)}
        onSuccess={(pin) => {
          setPinFailedAttempts(0);
          setPinLockoutUntilMs(0);
          setLockoutNoticeVisible(false);
          try {
            window.localStorage.removeItem(PIN_LOCKOUT_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
          setVerifiedPin(pin);
          setBackPanelClosedAtMs(0);
          setPinModalOpen(false);
          setBackPanelOpen(true);
        }}
        onPinMismatch={(attempts) => {
          setPinFailedAttempts(attempts);
        }}
        onLockout={(retryAfterSec) => {
          const until = Date.now() + Math.max(1, retryAfterSec) * 1000;
          setPinLockoutUntilMs(until);
          setPinFailedAttempts(0);
          setPinModalOpen(false);
          try {
            window.localStorage.setItem(PIN_LOCKOUT_STORAGE_KEY, String(until));
          } catch {
            // Ignore storage errors
          }
          showLockoutToast();
        }}
      />

      {lockoutNoticeVisible && pinLockoutRemainingSec > 0 && (
        <div
          role="status"
          aria-live="polite"
          onClick={() => setLockoutNoticeVisible(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm border px-6 py-5 shadow-2xl font-mono-tabular text-center leading-relaxed"
            style={{
              backgroundColor: splashTheme.surfaceBg,
              borderColor: splashTheme.accent,
              color: splashTheme.textPrimary,
            }}
          >
            <div
              className="text-sm font-bold uppercase tracking-wider mb-2"
              style={{ color: splashTheme.accent }}
            >
              Akses Back Panel Ditunda
            </div>
            <div className="text-xs" style={{ color: splashTheme.textSecondary }}>
              Terlalu banyak percobaan PIN salah. Silakan tunggu{' '}
              <span className="font-bold tabular-nums" style={{ color: splashTheme.textPrimary }}>
                {pinLockoutRemainingSec} detik
              </span>{' '}
              sebelum mencoba lagi.
            </div>
          </div>
        </div>
      )}

      {backPanelOpen && (
        <BackPanelModal
          isOpen={backPanelOpen}
          initialTab={backPanelTab}
          adminPin={verifiedPin}
          config={config}
          khgtBundle={khgtBundle}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => void toggleFullscreen()}
          onClose={() => {
            setBackPanelOpen(false);
            setBackPanelClosedAtMs(Date.now());
          }}
          onConfigSaved={(nextConfig, newPin) => {
            setConfig(nextConfig);
            if (newPin) {
              setVerifiedPin(newPin);
              setIsDefaultPin(false);
              setExpectedPinLength(newPin.length);
            }
          }}
          onKhgtSynced={(bundle) => {
            setKhgtBundle(bundle);
          }}
          onTriggerSimulation={(phase, prayerKey, forceTarawih) => {
            setSimulation({
              phase,
              prayerKey,
              startedAtMs: Date.now(),
              forceTarawih,
            });
          }}
        />
      )}
    </>
  );
}
