import type {
  FridayOfficerItem,
  KhgtBundleResponse,
  KhgtDaySchedule,
  MainPrayerKey,
  MosqueConfig,
  PrayerKey,
  PrayerPhase,
  SundaySyuruqItem,
} from '../types/mosque';

export interface PrayerDisplayItem {
  key: PrayerKey;
  label: string;
  timeStr: string; // HH:MM
  minutesFromMidnight: number;
  isMainPrayer: boolean;
}

export interface PrayerCycleState {
  phase: PrayerPhase;
  isFriday: boolean;
  isRamadhanTarawih: boolean;
  activePrayerKey: MainPrayerKey | null;
  activePrayerLabel: string;
  nextPrayerKey: PrayerKey;
  nextPrayerLabel: string;
  nextPrayerTimeStr: string;
  countdownToNextSec: number;
  phaseRemainingSec: number;
  phaseTotalSec: number;
  todayItems: PrayerDisplayItem[];
  isSimulated: boolean;
}

export function formatLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSecondsHms(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatSecondsMs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseTimeToMinutes(hhmm: string, offsetMinutes = 0): number {
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    return 0;
  }
  const raw = parts[0] * 60 + parts[1] + offsetMinutes;
  return ((raw % 1440) + 1440) % 1440;
}

function minutesToHhmm(totalMin: number): string {
  const normalized = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildPrayerItems(
  schedule: KhgtDaySchedule | undefined,
  config: MosqueConfig,
  isFriday: boolean
): PrayerDisplayItem[] {
  const raw = schedule?.jadwal || {
    imsak: '04:05',
    shubuh: '04:15',
    terbit: '05:30',
    dhuha: '05:58',
    dhuhur: '11:42',
    ashar: '15:02',
    sunset: '17:50',
    magrib: '17:50',
    isya: '19:02',
  };

  const defs: Array<{ key: PrayerKey; label: string; isMain: boolean }> = [
    { key: 'imsak', label: 'Imsak', isMain: false },
    { key: 'shubuh', label: 'Subuh', isMain: true },
    { key: 'terbit', label: 'Syuruq', isMain: false },
    { key: 'dhuhur', label: isFriday ? "Jum'at" : 'Dzuhur', isMain: true },
    { key: 'ashar', label: 'Ashar', isMain: true },
    { key: 'magrib', label: 'Maghrib', isMain: true },
    { key: 'isya', label: 'Isya', isMain: true },
  ];

  const items = defs
    .filter((d) => config.automation.showImsakCard || d.key !== 'imsak')
    .map((d) => {
      const adj = config.adjustments[d.key] || 0;
      const mins = parseTimeToMinutes(raw[d.key], adj);
      return {
        key: d.key,
        label: d.label,
        timeStr: minutesToHhmm(mins),
        minutesFromMidnight: mins,
        isMainPrayer: d.isMain,
      };
    });

  return items;
}

const HIJRI_OFFLINE_FALLBACK = 'Kalender Hijriah Global Tunggal (Mode Offline)';

function isRamadhanMonthName(month?: string): boolean {
  return /ramad/i.test(String(month || '').trim());
}

export function isRamadhanTarawihNight(
  now: Date,
  khgtBundle?: KhgtBundleResponse | null
): boolean {
  const tomorrowHijri = khgtBundle?.tomorrowHijri;
  if (tomorrowHijri && tomorrowHijri.hijri_formatted !== HIJRI_OFFLINE_FALLBACK) {
    return isRamadhanMonthName(tomorrowHijri.hijri_date?.month);
  }

  const todayHijri = khgtBundle?.todayHijri;
  if (todayHijri && todayHijri.hijri_formatted !== HIJRI_OFFLINE_FALLBACK) {
    return isRamadhanMonthName(todayHijri.hijri_date?.month);
  }

  try {
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(now.getDate() + 1);
    const hijriMonthNum = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      month: 'numeric',
    }).format(tomorrowDate);
    return hijriMonthNum === '9';
  } catch {
    return false;
  }
}

export function isFridayKhutbahCompleted(
  now: Date,
  todayItems: PrayerDisplayItem[],
  config: MosqueConfig
): boolean {
  if (now.getDay() !== 5) return false;
  const dhuhurItem = todayItems.find((item) => item.key === 'dhuhur');
  if (!dhuhurItem) return false;
  const startSec = dhuhurItem.minutesFromMidnight * 60;
  const adzanDurSec = Math.min(
    180,
    Math.max(60, config.automation.adzanAlertSeconds || 120)
  );
  const khutbahDimSec =
    Math.min(45, Math.max(10, config.automation.fridayKhutbahDimMinutes || 35)) * 60;
  const endSec = startSec + adzanDurSec + khutbahDimSec;
  const nowSecOfDay =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  return nowSecOfDay >= endSec;
}

export function filterActiveFridayRoster(
  roster: FridayOfficerItem[],
  now: Date,
  todayItems: PrayerDisplayItem[],
  config: MosqueConfig
): FridayOfficerItem[] {
  const todayStr = formatLocalYmd(now);
  const khutbahDoneToday = isFridayKhutbahCompleted(now, todayItems, config);
  return roster.filter((item) => {
    if (!item.date) return false;
    if (item.date < todayStr) return false;
    if (item.date === todayStr && khutbahDoneToday) return false;
    return true;
  });
}

export function filterActiveSundaySyuruqRoster(
  roster: SundaySyuruqItem[],
  now: Date,
  _todayItems?: PrayerDisplayItem[]
): SundaySyuruqItem[] {
  const todayStr = formatLocalYmd(now);
  return roster.filter((item) => {
    if (!item.date) return false;
    if (item.date < todayStr) return false;
    return true;
  });
}

export interface SimulationOverride {
  phase: PrayerPhase;
  prayerKey: MainPrayerKey;
  startedAtMs: number;
  forceTarawih?: boolean;
}

export function computePrayerCycleState(
  now: Date,
  schedules: KhgtDaySchedule[],
  config: MosqueConfig,
  simulation: SimulationOverride | null,
  khgtBundle: KhgtBundleResponse | null = null
): PrayerCycleState {
  const todayStr = formatLocalYmd(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(now.getDate() + 1);
  const tomorrowStr = formatLocalYmd(tomorrowDate);

  const isFriday = now.getDay() === 5;
  const todaySchedule = schedules.find((s) => s.tanggal === todayStr) || schedules[0];
  const tomorrowSchedule = schedules.find((s) => s.tanggal === tomorrowStr) || todaySchedule;

  const todayItems = buildPrayerItems(todaySchedule, config, isFriday);
  const tomorrowItems = buildPrayerItems(
    tomorrowSchedule,
    config,
    tomorrowDate.getDay() === 5
  );

  const nowSecOfDay =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

  // Next prayer calculation (looking at main prayers + Syuruq? Typically 5 main prayers + Syuruq/Imsak; let's target next main prayer or Syuruq/Subuh cleanly: target main prayers for Adzan countdown!)
  const countdownTargets = todayItems.filter((item) => item.isMainPrayer);
  let nextItem = countdownTargets.find((item) => item.minutesFromMidnight * 60 > nowSecOfDay);
  let countdownToNextSec = 0;

  if (nextItem) {
    countdownToNextSec = nextItem.minutesFromMidnight * 60 - nowSecOfDay;
  } else {
    const tomorrowMain = tomorrowItems.filter((item) => item.isMainPrayer);
    nextItem = tomorrowMain[0] || todayItems[0];
    countdownToNextSec = 86400 - nowSecOfDay + nextItem.minutesFromMidnight * 60;
  }

  const tarawihMinutes = Math.min(
    60,
    Math.max(1, config.automation.tarawihDimMinutes ?? 45)
  );
  const ramadhanTarawihNight = isRamadhanTarawihNight(now, khgtBundle);

  // Handle manual simulation override from Back Panel
  if (simulation) {
    const elapsedSec = Math.floor((now.getTime() - simulation.startedAtMs) / 1000);
    if (simulation.phase === 'SYURUQ_DIM') {
      const syuruqTotal = 15 * 60;
      return {
        phase: 'SYURUQ_DIM',
        isFriday,
        isRamadhanTarawih: false,
        activePrayerKey: null,
        activePrayerLabel: 'Syuruq',
        nextPrayerKey: nextItem.key,
        nextPrayerLabel: nextItem.label,
        nextPrayerTimeStr: nextItem.timeStr,
        countdownToNextSec,
        phaseRemainingSec: Math.max(0, syuruqTotal - elapsedSec),
        phaseTotalSec: syuruqTotal,
        todayItems,
        isSimulated: true,
      };
    }

    const labelMap: Record<MainPrayerKey, string> = {
      shubuh: 'Subuh',
      dhuhur: isFriday ? "Jum'at" : 'Dzuhur',
      ashar: 'Ashar',
      magrib: 'Maghrib',
      isya: 'Isya',
    };
    const isSimulatedJumat = isFriday && simulation.prayerKey === 'dhuhur';
    const isSimulatedTarawih =
      Boolean(simulation.forceTarawih) ||
      (simulation.prayerKey === 'isya' && ramadhanTarawihNight);
    const effectivePhase: PrayerPhase =
      simulation.phase === 'IQAMAH_COUNTDOWN' && isSimulatedJumat
        ? 'SHALAT_DIM'
        : simulation.phase;

    const adzanSec = Math.min(
      180,
      Math.max(60, config.automation.adzanAlertSeconds || 120)
    );
    const iqamahSec =
      Math.min(15, Math.max(1, config.automation.iqamahMinutes[simulation.prayerKey] || 10)) * 60;
    const dimSec =
      (isSimulatedJumat
        ? Math.min(45, Math.max(10, config.automation.fridayKhutbahDimMinutes || 35))
        : isSimulatedTarawih
          ? tarawihMinutes
          : Math.min(15, Math.max(1, config.automation.shalatDimMinutes || 12))) * 60;

    let total = adzanSec;
    if (effectivePhase === 'IQAMAH_COUNTDOWN') total = iqamahSec;
    if (effectivePhase === 'SHALAT_DIM') total = dimSec;

    return {
      phase: effectivePhase,
      isFriday,
      isRamadhanTarawih: effectivePhase === 'SHALAT_DIM' && isSimulatedTarawih,
      activePrayerKey: simulation.prayerKey,
      activePrayerLabel: labelMap[simulation.prayerKey],
      nextPrayerKey: nextItem.key,
      nextPrayerLabel: nextItem.label,
      nextPrayerTimeStr: nextItem.timeStr,
      countdownToNextSec,
      phaseRemainingSec: Math.max(0, total - elapsedSec),
      phaseTotalSec: total,
      todayItems,
      isSimulated: true,
    };
  }

  // Evaluate automatic active phase for today's 5 main prayers
  const adzanDurSec = Math.min(
    180,
    Math.max(60, config.automation.adzanAlertSeconds || 120)
  );
  let detectedPhase: PrayerPhase = 'NORMAL';
  let activePrayerKey: MainPrayerKey | null = null;
  let activePrayerLabel = '';
  let isRamadhanTarawih = false;
  let phaseRemainingSec = 0;
  let phaseTotalSec = 0;

  for (const item of countdownTargets) {
    const key = item.key as MainPrayerKey;
    const startSec = item.minutesFromMidnight * 60;
    const isJumatPrayer = isFriday && key === 'dhuhur';
    const isTarawihPrayer = key === 'isya' && ramadhanTarawihNight;

    const iqamahDurSec = isJumatPrayer
      ? 0 // On Friday, Khutbah starts without normal Iqamah delay box
      : Math.min(15, Math.max(1, config.automation.iqamahMinutes[key] || 10)) * 60;

    const dimDurSec =
      (isJumatPrayer
        ? Math.min(45, Math.max(10, config.automation.fridayKhutbahDimMinutes || 35))
        : isTarawihPrayer
          ? tarawihMinutes
          : Math.min(15, Math.max(1, config.automation.shalatDimMinutes || 12))) * 60;

    const adzanEnd = startSec + adzanDurSec;
    const iqamahEnd = adzanEnd + iqamahDurSec;
    const dimEnd = iqamahEnd + dimDurSec;

    if (nowSecOfDay >= startSec && nowSecOfDay < adzanEnd) {
      detectedPhase = 'ADZAN_ALERT';
      activePrayerKey = key;
      activePrayerLabel = item.label;
      phaseTotalSec = adzanDurSec;
      phaseRemainingSec = adzanEnd - nowSecOfDay;
      break;
    }

    if (!isJumatPrayer && nowSecOfDay >= adzanEnd && nowSecOfDay < iqamahEnd) {
      detectedPhase = 'IQAMAH_COUNTDOWN';
      activePrayerKey = key;
      activePrayerLabel = item.label;
      phaseTotalSec = iqamahDurSec;
      phaseRemainingSec = iqamahEnd - nowSecOfDay;
      break;
    }

    if (nowSecOfDay >= iqamahEnd && nowSecOfDay < dimEnd) {
      detectedPhase = 'SHALAT_DIM';
      activePrayerKey = key;
      activePrayerLabel = item.label;
      isRamadhanTarawih = isTarawihPrayer;
      phaseTotalSec = dimDurSec;
      phaseRemainingSec = dimEnd - nowSecOfDay;
      break;
    }
  }

  if (detectedPhase === 'NORMAL') {
    const syuruqItem = todayItems.find((item) => item.key === 'terbit');
    if (syuruqItem) {
      const syuruqStartSec = syuruqItem.minutesFromMidnight * 60;
      const syuruqDimSec = 15 * 60;
      const syuruqEndSec = syuruqStartSec + syuruqDimSec;
      if (nowSecOfDay >= syuruqStartSec && nowSecOfDay < syuruqEndSec) {
        detectedPhase = 'SYURUQ_DIM';
        activePrayerKey = null;
        activePrayerLabel = 'Syuruq';
        phaseTotalSec = syuruqDimSec;
        phaseRemainingSec = syuruqEndSec - nowSecOfDay;
      }
    }
  }

  if (detectedPhase === 'NORMAL') {
    const preAdzanSec = Math.min(5, Math.max(1, config.automation.preAdzanMinutes || 3)) * 60;
    if (countdownToNextSec > 0 && countdownToNextSec <= preAdzanSec) {
      detectedPhase = 'PRE_ADZAN';
      phaseTotalSec = preAdzanSec;
      phaseRemainingSec = countdownToNextSec;
    }
  }

  return {
    phase: detectedPhase,
    isFriday,
    isRamadhanTarawih,
    activePrayerKey,
    activePrayerLabel,
    nextPrayerKey: nextItem.key,
    nextPrayerLabel: nextItem.label,
    nextPrayerTimeStr: nextItem.timeStr,
    countdownToNextSec,
    phaseRemainingSec,
    phaseTotalSec,
    todayItems,
    isSimulated: false,
  };
}
