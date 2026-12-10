import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import type {
  MosqueConfig,
  KhgtDaySchedule,
  KhgtCalendarToday,
  KhgtBundleResponse,
} from './src/types/mosque.ts';
import { INDONESIA_CITIES } from './src/data/indonesiaCities.ts';
import type { CityCoordinate } from './src/data/indonesiaCities.ts';

dotenv.config();

const portArgIdx = process.argv.indexOf('--port');
const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
const envPort = Number(process.env.PORT);
const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : process.env.NODE_ENV === 'production' && Number.isFinite(envPort) && envPort > 0
      ? envPort
      : 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const STORE_BACKUP_PATH = path.join(DATA_DIR, 'store.backup.json');
const CACHE_PATH = path.join(DATA_DIR, 'khgt-cache.json');
const KHGT_API_BASE = 'https://api-khgt.muhammadiyah.or.id';
const DEFAULT_PIN = '1912';

interface PersistedStore {
  pinHash: string;
  isDefaultPin: boolean;
  pinLength?: number;
  config: MosqueConfig;
}

const PIN_MAX_ATTEMPTS = 3;
const PIN_LOCKOUT_MS = 30_000;
const pinAttemptGuard = {
  failedCount: 0,
  lockedUntilMs: 0,
};

interface KhgtCacheEntry {
  key: string;
  lat: number;
  lng: number;
  syncedAt: string;
  schedules: KhgtDaySchedule[];
}

interface KhgtCacheStore {
  scheduleEntries: Record<string, KhgtCacheEntry>;
  hijriByDate: Record<string, { data: KhgtCalendarToday; syncedAt: string }>;
}

function hashPin(pin: string): string {
  return crypto.createHash('sha256').update(`khgt_mosque_${pin}`).digest('hex');
}

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatDateYmd(dt);
}

function getUpcomingFridays(): Array<{ date: string; label: string }> {
  const result: Array<{ date: string; label: string }> = [];
  const cursor = new Date();
  while (cursor.getDay() !== 5) {
    cursor.setDate(cursor.getDate() + 1);
  }
  for (let i = 0; i < 4; i++) {
    const dt = new Date(cursor);
    dt.setDate(cursor.getDate() + i * 7);
    result.push({
      date: formatDateYmd(dt),
      label: `Jum'at ${i + 1}`,
    });
  }
  return result;
}

function getUpcomingSundays(): Array<{ date: string; label: string }> {
  const result: Array<{ date: string; label: string }> = [];
  const cursor = new Date();
  while (cursor.getDay() !== 0) {
    cursor.setDate(cursor.getDate() + 1);
  }
  for (let i = 0; i < 4; i++) {
    const dt = new Date(cursor);
    dt.setDate(cursor.getDate() + i * 7);
    result.push({
      date: formatDateYmd(dt),
      label: `Ahad ${i + 1}`,
    });
  }
  return result;
}

function buildDefaultSundaySyuruqRoster(): MosqueConfig['sundaySyuruqRoster'] {
  const sundays = getUpcomingSundays();
  return [
    {
      id: 'sun-1',
      date: sundays[0].date,
      studyType: 'Kajian Syuruq',
      speaker: 'Ustadz Dr. H. Haedar Pratama, M.Ag.',
      topic: 'Tadabbur QS. Ali Imran: Membangun Ketahanan Keluarga',
    },
    {
      id: 'sun-2',
      date: sundays[1].date,
      studyType: 'Kajian Syuruq',
      speaker: 'Ustadz Prof. Dr. Syamsul Hidayat',
      topic: 'Fikih Ibadah Harian Menurut HPT Muhammadiyah',
    },
    {
      id: 'sun-3',
      date: sundays[2].date,
      studyType: 'Kajian Syuruq',
      speaker: 'Ustadz H. Ridwan Kamiluddin, Lc.',
      topic: 'Siroh Nabawiyah: Keteladanan Dakwah di Madinah',
    },
    {
      id: 'sun-4',
      date: sundays[3].date,
      studyType: 'Kajian Syuruq',
      speaker: 'Ustadz Adi Nugroho, M.Pd.',
      topic: 'Menjaga Kebersihan Hati dan Adab Bermuamalah',
    },
  ];
}

function buildDefaultConfig(): MosqueConfig {
  const fridays = getUpcomingFridays();
  return {
    mosque: {
      name: 'MASJID AL MUTTAQIN',
      subtitle: 'PRM Waringinsari',
      address: 'Jl. Raya Waringinsari, Waringinsari Barat',
      logoUrl: 'builtin:emblem',
      logoSizePx: 96,
      logoAlign: 'left',
      showLogo: true,
      showName: true,
      showSubtitle: true,
      showAddress: true,
    },
    location: {
      cityName: 'Kab. Pringsewu',
      province: 'Lampung',
      districtName: 'Kec. Sukoharjo',
      lat: -5.2748,
      lng: 104.9832,
      timezoneLabel: 'WIB',
      timezoneOffset: 7,
    },
    appearance: {
      themeId: 'oled-black',
      backgrounds: [
        {
          id: 'bg-arch',
          label: 'Interior Mihrab & Kisi Cahaya',
          source: 'builtin:arch',
          mediaType: 'image',
          isBuiltin: true,
          enabled: true,
        },
        {
          id: 'bg-courtyard',
          label: 'Pelataran Masjid Senja',
          source: 'builtin:courtyard',
          mediaType: 'image',
          isBuiltin: true,
          enabled: true,
        },
        {
          id: 'bg-geometric',
          label: 'Ornamen Geometris Zamrud',
          source: 'builtin:geometric',
          mediaType: 'image',
          isBuiltin: true,
          enabled: true,
        },
        {
          id: 'bg-dawn',
          label: 'Siluet Kubah Fajar',
          source: 'builtin:dawn',
          mediaType: 'image',
          isBuiltin: true,
          enabled: true,
        },
        {
          id: 'bg-video-mihrab',
          label: 'Video Mihrab & Kisi Cahaya',
          source: 'builtin:video-mihrab',
          mediaType: 'video',
          isBuiltin: true,
          enabled: false,
        },
        {
          id: 'bg-video-courtyard',
          label: 'Video Pelataran Masjid Senja',
          source: 'builtin:video-courtyard',
          mediaType: 'video',
          isBuiltin: true,
          enabled: false,
        },
        {
          id: 'bg-video-geometric',
          label: 'Video Ornamen Geometris Zamrud',
          source: 'builtin:video-geometric',
          mediaType: 'video',
          isBuiltin: true,
          enabled: false,
        },
        {
          id: 'bg-video-dawn',
          label: 'Video Siluet Kubah Fajar',
          source: 'builtin:video-dawn',
          mediaType: 'video',
          isBuiltin: true,
          enabled: false,
        },
      ],
      backgroundIntervalSec: 18,
      scrimOpacity: 0.62,
      kenBurnsEnabled: true,
      slideIntervalSec: 12,
    },
    automation: {
      preAdzanMinutes: 3,
      adzanAlertSeconds: 120,
      iqamahMinutes: {
        shubuh: 12,
        dhuhur: 10,
        ashar: 10,
        magrib: 7,
        isya: 10,
      },
      shalatDimMinutes: 12,
      fridayKhutbahDimMinutes: 35,
      tarawihDimMinutes: 45,
      audioEnabled: true,
      audioVolume: 80,
      adzanSoundId: 'preset:alarm-adzan',
      syuruqSoundId: 'preset:alarm-syuruq',
      iqamahSoundId: 'preset:alarm-iqamah',
      customSounds: [],
      showImsakCard: false,
    },
    adjustments: {
      imsak: 0,
      shubuh: 0,
      terbit: 0,
      dhuha: 0,
      dhuhur: 0,
      ashar: 0,
      magrib: 0,
      isya: 0,
    },
    fridayRoster: [
      {
        id: 'fri-1',
        date: fridays[0].date,
        khatib: 'Ustadz Dr. H. Haedar Pratama, M.Ag.',
        imam: 'Ustadz Ahmad Fauzi, S.Pd.I.',
        muadzin: 'Sdr. Muhammad Irfan',
      },
      {
        id: 'fri-2',
        date: fridays[1].date,
        khatib: 'Ustadz Prof. Dr. Syamsul Hidayat',
        imam: 'Ustadz Ahmad Fauzi, S.Pd.I.',
        muadzin: 'Sdr. Rizky Ramadhan',
      },
      {
        id: 'fri-3',
        date: fridays[2].date,
        khatib: 'Ustadz H. Ridwan Kamiluddin, Lc.',
        imam: 'Ustadz Luqman Hakim, Al-Hafidz',
        muadzin: 'Sdr. Muhammad Irfan',
      },
      {
        id: 'fri-4',
        date: fridays[3].date,
        khatib: 'Ustadz Adi Nugroho, M.Pd.',
        imam: 'Ustadz Luqman Hakim, Al-Hafidz',
        muadzin: 'Sdr. Farhan Abdullah',
      },
    ],
    sundaySyuruqRoster: buildDefaultSundaySyuruqRoster(),
    infoSlides: [
      {
        id: 'slide-1',
        category: 'Pengajian Rutin',
        title: 'KAJIAN SYURUQ',
        body: "Dilaksanakan setiap hari Ahad ba'da Sholat Subuh",
        enabled: true,
      },
      {
        id: 'slide-3',
        category: 'Kutipan Ayat',
        title: 'Keutamaan Memakmurkan Masjid',
        arabicText: 'إِنَّمَا يَعْمُرُ مَسَاجِدَ اللَّهِ مَنْ آمَنَ بِاللَّهِ وَالْيَوْمِ الْآخِرِ',
        body: 'Hanya yang memakmurkan masjid-masjid Allah ialah orang-orang yang beriman kepada Allah dan hari kemudian, serta tetap mendirikan shalat.',
        reference: 'QS. At-Taubah: 18',
        enabled: true,
      },
    ],
    treasury: {
      balance: 0,
      weeklyIncome: 0,
      weeklyExpense: 0,
      lastUpdated: formatDateYmd(new Date()),
      note: '',
    },
    runningTexts: [
      'SELAMAT DATANG DI MASJID AL MUTTAQIN · Jadwal Shalat Masjid ini tersinkronisasi dengan Sistem Hisab Resmi Muhammadiyah — Satu API, Global Tunggal',
      'PERHATIAN : Harap senyapkan nada dering alat komunikasi Anda',
      'INFAQ YU... Salurkan Infaq terbaik Anda untuk kemakmuran dan Dakwah Umat, melalui rekening BSI  7320 4554 07 a.n. MASJID AL MUTTAQIN',
      "KAJIAN SYURUQ : Setiap Ahad ba'da Sholat Subuh · Terbuka untuk umum",
    ],
    marqueeDurationSec: 75,
  };
}

async function ensureDirectories(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

function sanitizeConfig(config: MosqueConfig): MosqueConfig {
  const rawAuto = config.automation;
  const audioVolume =
    typeof rawAuto?.audioVolume === 'number' && Number.isFinite(rawAuto.audioVolume)
      ? Math.min(100, Math.max(0, Math.round(rawAuto.audioVolume)))
      : 80;

  const rawCustomColors = config.appearance?.customThemeColors;
  const sanitizedCustomColors: Partial<Record<string, [string, string, string]>> = {};
  if (rawCustomColors && typeof rawCustomColors === 'object') {
    for (const [k, tuple] of Object.entries(rawCustomColors)) {
      if (
        k === 'oled-black' &&
        Array.isArray(tuple) &&
        tuple.length === 3 &&
        tuple.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim()))
      ) {
        sanitizedCustomColors[k] = [
          tuple[0].trim(),
          tuple[1].trim(),
          tuple[2].trim(),
        ];
      }
    }
  }

  const rawLogoSize = config.mosque?.logoSizePx;
  const logoSizePx =
    typeof rawLogoSize === 'number' && Number.isFinite(rawLogoSize)
      ? Math.min(180, Math.max(40, Math.round(rawLogoSize)))
      : 96;
  const rawLogoUrl =
    typeof config.mosque?.logoUrl === 'string' && config.mosque.logoUrl.trim()
      ? config.mosque.logoUrl.trim()
      : 'builtin:emblem';
  const showLogo =
    typeof config.mosque?.showLogo === 'boolean'
      ? config.mosque.showLogo
      : rawLogoUrl !== 'none';
  const rawLogoAlign = config.mosque?.logoAlign;
  const logoAlign =
    rawLogoAlign === 'center' || rawLogoAlign === 'right' || rawLogoAlign === 'left'
      ? rawLogoAlign
      : 'left';

  const builtinVideos: MosqueConfig['appearance']['backgrounds'] = [
    {
      id: 'bg-video-mihrab',
      label: 'Video Mihrab & Kisi Cahaya',
      source: 'builtin:video-mihrab',
      mediaType: 'video',
      isBuiltin: true,
      enabled: false,
    },
    {
      id: 'bg-video-courtyard',
      label: 'Video Pelataran Masjid Senja',
      source: 'builtin:video-courtyard',
      mediaType: 'video',
      isBuiltin: true,
      enabled: false,
    },
    {
      id: 'bg-video-geometric',
      label: 'Video Ornamen Geometris Zamrud',
      source: 'builtin:video-geometric',
      mediaType: 'video',
      isBuiltin: true,
      enabled: false,
    },
    {
      id: 'bg-video-dawn',
      label: 'Video Siluet Kubah Fajar',
      source: 'builtin:video-dawn',
      mediaType: 'video',
      isBuiltin: true,
      enabled: false,
    },
  ];

  const existingBackgrounds: MosqueConfig['appearance']['backgrounds'] = Array.isArray(
    config.appearance?.backgrounds
  )
    ? config.appearance.backgrounds.map((bg) => {
        const src = String(bg.source || '').toLowerCase();
        const inferredType: 'image' | 'video' =
          bg.mediaType === 'video' ||
          src.startsWith('builtin:video-') ||
          /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(src)
            ? 'video'
            : 'image';
        return {
          ...bg,
          mediaType: inferredType,
        };
      })
    : [];

  for (const bv of builtinVideos) {
    if (!existingBackgrounds.some((bg) => bg.id === bv.id || bg.source === bv.source)) {
      existingBackgrounds.push(bv);
    }
  }

  return {
    ...config,
    mosque: {
      ...config.mosque,
      logoUrl: rawLogoUrl,
      logoSizePx,
      logoAlign,
      showLogo,
      showName: config.mosque?.showName !== false,
      showSubtitle: config.mosque?.showSubtitle !== false,
      showAddress: config.mosque?.showAddress !== false,
    },
    appearance: {
      ...config.appearance,
      backgrounds: existingBackgrounds,
      customThemeColors: sanitizedCustomColors as MosqueConfig['appearance']['customThemeColors'],
    },
    automation: {
      ...rawAuto,
      preAdzanMinutes:
        typeof rawAuto?.preAdzanMinutes === 'number' &&
        Number.isFinite(rawAuto.preAdzanMinutes)
          ? Math.min(5, Math.max(1, Math.round(rawAuto.preAdzanMinutes)))
          : 3,
      adzanAlertSeconds:
        typeof rawAuto?.adzanAlertSeconds === 'number' &&
        Number.isFinite(rawAuto.adzanAlertSeconds)
          ? Math.min(180, Math.max(60, Math.round(rawAuto.adzanAlertSeconds / 60) * 60))
          : 120,
      iqamahMinutes: {
        shubuh:
          typeof rawAuto?.iqamahMinutes?.shubuh === 'number' &&
          Number.isFinite(rawAuto.iqamahMinutes.shubuh)
            ? Math.min(15, Math.max(1, Math.round(rawAuto.iqamahMinutes.shubuh)))
            : 12,
        dhuhur:
          typeof rawAuto?.iqamahMinutes?.dhuhur === 'number' &&
          Number.isFinite(rawAuto.iqamahMinutes.dhuhur)
            ? Math.min(15, Math.max(1, Math.round(rawAuto.iqamahMinutes.dhuhur)))
            : 10,
        ashar:
          typeof rawAuto?.iqamahMinutes?.ashar === 'number' &&
          Number.isFinite(rawAuto.iqamahMinutes.ashar)
            ? Math.min(15, Math.max(1, Math.round(rawAuto.iqamahMinutes.ashar)))
            : 10,
        magrib:
          typeof rawAuto?.iqamahMinutes?.magrib === 'number' &&
          Number.isFinite(rawAuto.iqamahMinutes.magrib)
            ? Math.min(15, Math.max(1, Math.round(rawAuto.iqamahMinutes.magrib)))
            : 7,
        isya:
          typeof rawAuto?.iqamahMinutes?.isya === 'number' &&
          Number.isFinite(rawAuto.iqamahMinutes.isya)
            ? Math.min(15, Math.max(1, Math.round(rawAuto.iqamahMinutes.isya)))
            : 10,
      },
      shalatDimMinutes:
        typeof rawAuto?.shalatDimMinutes === 'number' &&
        Number.isFinite(rawAuto.shalatDimMinutes)
          ? Math.min(15, Math.max(1, Math.round(rawAuto.shalatDimMinutes)))
          : 12,
      fridayKhutbahDimMinutes:
        typeof rawAuto?.fridayKhutbahDimMinutes === 'number' &&
        Number.isFinite(rawAuto.fridayKhutbahDimMinutes)
          ? Math.min(45, Math.max(10, Math.round(rawAuto.fridayKhutbahDimMinutes)))
          : 35,
      tarawihDimMinutes:
        typeof rawAuto?.tarawihDimMinutes === 'number' &&
        Number.isFinite(rawAuto.tarawihDimMinutes)
          ? Math.min(60, Math.max(1, Math.round(rawAuto.tarawihDimMinutes)))
          : 45,
      audioVolume,
      adzanSoundId: rawAuto?.adzanSoundId || 'preset:alarm-adzan',
      syuruqSoundId: rawAuto?.syuruqSoundId || 'preset:alarm-syuruq',
      iqamahSoundId: rawAuto?.iqamahSoundId || 'preset:alarm-iqamah',
      customSounds: Array.isArray(rawAuto?.customSounds)
        ? rawAuto.customSounds.filter(
            (s) => s && typeof s.id === 'string' && typeof s.source === 'string'
          )
        : [],
    },
    fridayRoster: Array.isArray(config.fridayRoster)
      ? config.fridayRoster.map((item) => ({
          id: item.id,
          date: item.date,
          khatib: item.khatib,
          imam: item.imam,
          muadzin: item.muadzin,
        }))
      : [],
    sundaySyuruqRoster: Array.isArray(config.sundaySyuruqRoster)
      ? config.sundaySyuruqRoster.map((item) => ({
          id: String(item.id || `sun-${Date.now()}`),
          date: String(item.date || ''),
          studyType: String(item.studyType || 'Kajian Syuruq'),
          speaker: String(item.speaker || ''),
          topic: String(item.topic || ''),
        }))
      : buildDefaultSundaySyuruqRoster(),
    marqueeDurationSec:
      typeof config.marqueeDurationSec === 'number' &&
      Number.isFinite(config.marqueeDurationSec)
        ? Math.min(120, Math.max(15, Math.round(config.marqueeDurationSec)))
        : 75,
  };
}

let configVersion = 1;
let lastKnownStoreMtimeMs = 0;
let writeStoreQueue: Promise<void> = Promise.resolve();
const configSseClients = new Set<Response>();

function buildStoreStreamPayload(store: PersistedStore) {
  return {
    type: 'config-updated',
    version: configVersion,
    config: store.config,
    isDefaultPin: store.isDefaultPin,
    pinLength: store.pinLength ?? (store.isDefaultPin ? DEFAULT_PIN.length : null),
  };
}

function broadcastStoreUpdate(store: PersistedStore): void {
  if (configSseClients.size === 0) return;
  const serialized = `data: ${JSON.stringify(buildStoreStreamPayload(store))}\n\n`;
  for (const client of configSseClients) {
    try {
      client.write(serialized);
    } catch {
      configSseClients.delete(client);
    }
  }
}

async function tryLoadStoreFile(filePath: string): Promise<PersistedStore | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as PersistedStore;
    if (parsed && parsed.config && parsed.pinHash) {
      parsed.config = sanitizeConfig(parsed.config);
      return parsed;
    }
  } catch {
    // Try fallback
  }
  return null;
}

async function readStore(): Promise<PersistedStore> {
  await ensureDirectories();
  const primary = await tryLoadStoreFile(STORE_PATH);
  if (primary) {
    const expectedDefaultHash = hashPin(DEFAULT_PIN);
    if (primary.isDefaultPin && primary.pinHash !== expectedDefaultHash) {
      primary.pinHash = expectedDefaultHash;
      primary.pinLength = DEFAULT_PIN.length;
      await writeStore(primary);
    }
    return primary;
  }

  const backup = await tryLoadStoreFile(STORE_BACKUP_PATH);
  if (backup) {
    const expectedDefaultHash = hashPin(DEFAULT_PIN);
    if (backup.isDefaultPin && backup.pinHash !== expectedDefaultHash) {
      backup.pinHash = expectedDefaultHash;
      backup.pinLength = DEFAULT_PIN.length;
    }
    await writeStore(backup);
    return backup;
  }

  const initial: PersistedStore = {
    pinHash: hashPin(DEFAULT_PIN),
    isDefaultPin: true,
    pinLength: DEFAULT_PIN.length,
    config: buildDefaultConfig(),
  };
  await writeStore(initial);
  return initial;
}

async function writeStore(store: PersistedStore): Promise<void> {
  const runWrite = async () => {
    await ensureDirectories();
    const jsonText = JSON.stringify(store, null, 2);
    const uniqueSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    const tempPrimary = `${STORE_PATH}.${uniqueSuffix}`;
    const tempBackup = `${STORE_BACKUP_PATH}.${uniqueSuffix}`;

    await fs.writeFile(tempPrimary, jsonText, 'utf8');
    await fs.rename(tempPrimary, STORE_PATH);

    await fs.writeFile(tempBackup, jsonText, 'utf8');
    await fs.rename(tempBackup, STORE_BACKUP_PATH);

    try {
      const stat = await fs.stat(STORE_PATH);
      lastKnownStoreMtimeMs = stat.mtimeMs;
    } catch {
      // Ignore stat error
    }

    configVersion += 1;
    broadcastStoreUpdate(store);
  };

  const next = writeStoreQueue.then(runWrite, runWrite);
  writeStoreQueue = next.catch(() => {});
  await next;
}

async function readCache(): Promise<KhgtCacheStore> {
  await ensureDirectories();
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as KhgtCacheStore;
    if (parsed && parsed.scheduleEntries && parsed.hijriByDate) {
      return parsed;
    }
  } catch {
    // Fresh cache
  }
  return { scheduleEntries: {}, hijriByDate: {} };
}

async function writeCache(cache: KhgtCacheStore): Promise<void> {
  await ensureDirectories();
  const tempPath = `${CACHE_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(cache, null, 2), 'utf8');
  await fs.rename(tempPath, CACHE_PATH);
}

function buildFallbackHijri(dateStr: string): KhgtCalendarToday {
  return {
    query_date: dateStr,
    hijri_formatted: 'Kalender Hijriah Global Tunggal (Mode Offline)',
    masehi_formatted: dateStr,
    hijri_date: {
      day: 1,
      month: 'Jumadil Akhir',
      year: 1448,
    },
  };
}

async function fetchKhgtSchedulesLive(
  lat: number,
  lng: number,
  startDate: string,
  endDate: string,
  timeoutMs = 9000
): Promise<KhgtDaySchedule[]> {
  const url = new URL(`${KHGT_API_BASE}/api/schedules`);
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lng', String(lng));
  url.searchParams.set('start_date', startDate);
  url.searchParams.set('end_date', endDate);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`KHGT schedules HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      success?: boolean;
      data?: KhgtDaySchedule[];
      message?: string;
    };
    if (!json.success || !Array.isArray(json.data) || json.data.length === 0) {
      throw new Error(json.message || 'Data jadwal KHGT kosong');
    }
    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchKhgtTodayLive(dateStr: string): Promise<KhgtCalendarToday> {
  const url = new URL(`${KHGT_API_BASE}/api/calendar/today`);
  url.searchParams.set('date', dateStr);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`KHGT calendar HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      success?: boolean;
      data?: KhgtCalendarToday;
      message?: string;
    };
    if (!json.success || !json.data) {
      throw new Error(json.message || 'Data kalender KHGT kosong');
    }
    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

interface KhgtCalendarMonthDay {
  gregorian_date: number;
  gregorian_month: number; // 0-indexed (0=Jan, 11=Dec)
  gregorian_year: number;
  day_index: number;
  hijri_date: number;
  pasaran?: string;
}

interface KhgtCalendarMonthEntry {
  hijri_month?: string;
  hijri_month_name?: string;
  hijri_year: number;
  tanggal_masehi?: string;
  days?: Array<KhgtCalendarMonthDay | null>;
}

async function fetchKhgtYearCalendarLive(
  gregorianYear: number
): Promise<KhgtCalendarMonthEntry[]> {
  const url = `${KHGT_API_BASE}/api/calendar/${gregorianYear}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`KHGT calendar year HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      success?: boolean;
      data?: KhgtCalendarMonthEntry[];
      message?: string;
    };
    if (!json.success || !Array.isArray(json.data)) {
      throw new Error(json.message || 'Data kalender tahunan KHGT tidak valid');
    }
    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

async function getKhgtBundle(
  config: MosqueConfig,
  targetDate: string,
  forceRefresh = false
): Promise<KhgtBundleResponse> {
  const { lat, lng, cityName } = config.location;
  const cacheKey = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cache = await readCache();

  const existingEntry = cache.scheduleEntries[cacheKey];
  const hasTodayInCache =
    existingEntry &&
    existingEntry.schedules.some((item) => item.tanggal === targetDate) &&
    existingEntry.schedules.some((item) => item.tanggal === addDays(targetDate, 1));

  const cacheAgeMs = existingEntry
    ? Date.now() - new Date(existingEntry.syncedAt).getTime()
    : Infinity;
  const isCacheFresh = Boolean(hasTodayInCache && cacheAgeMs < 12 * 60 * 60 * 1000);

  let schedules: KhgtDaySchedule[] = [];
  let source: 'live' | 'cache' | 'fallback' = 'cache';
  let syncedAt = existingEntry?.syncedAt || new Date().toISOString();
  let errorMessage: string | undefined;

  if (!forceRefresh && isCacheFresh && existingEntry) {
    schedules = existingEntry.schedules;
    source = 'cache';
  } else {
    try {
      const endDate = addDays(targetDate, 30);
      const liveSchedules = await fetchKhgtSchedulesLive(lat, lng, targetDate, endDate);
      schedules = liveSchedules;
      source = 'live';
      syncedAt = new Date().toISOString();
      cache.scheduleEntries[cacheKey] = {
        key: cacheKey,
        lat,
        lng,
        syncedAt,
        schedules: liveSchedules,
      };
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : 'Gagal menghubungi API KHGT';
      if (existingEntry && existingEntry.schedules.length > 0) {
        schedules = existingEntry.schedules;
        source = 'cache';
      } else {
        source = 'fallback';
        schedules = [
          {
            timezone: `+${config.location.timezoneOffset}`,
            tanggal: targetDate,
            jadwal: {
              imsak: '04:05',
              shubuh: '04:15',
              terbit: '05:30',
              dhuha: '05:58',
              dhuhur: '11:42',
              ashar: '15:02',
              sunset: '17:50',
              magrib: '17:50',
              isya: '19:02',
            },
          },
          {
            timezone: `+${config.location.timezoneOffset}`,
            tanggal: addDays(targetDate, 1),
            jadwal: {
              imsak: '04:05',
              shubuh: '04:15',
              terbit: '05:30',
              dhuha: '05:58',
              dhuhur: '11:42',
              ashar: '15:02',
              sunset: '17:50',
              magrib: '17:50',
              isya: '19:02',
            },
          },
        ];
      }
    }
  }

  async function resolveHijriForDate(dateStr: string): Promise<KhgtCalendarToday> {
    const cachedHijri = cache.hijriByDate[dateStr];
    const hijriAgeMs = cachedHijri
      ? Date.now() - new Date(cachedHijri.syncedAt).getTime()
      : Infinity;

    if (!forceRefresh && cachedHijri && hijriAgeMs < 12 * 60 * 60 * 1000) {
      return cachedHijri.data;
    }
    try {
      const liveHijri = await fetchKhgtTodayLive(dateStr);
      cache.hijriByDate[dateStr] = {
        data: liveHijri,
        syncedAt: new Date().toISOString(),
      };
      return liveHijri;
    } catch {
      return cachedHijri ? cachedHijri.data : buildFallbackHijri(dateStr);
    }
  }

  const [todayHijri, tomorrowHijri] = await Promise.all([
    resolveHijriForDate(targetDate),
    resolveHijriForDate(addDays(targetDate, 1)),
  ]);

  // Persist updated cache silently
  try {
    await writeCache(cache);
  } catch {
    // Non-fatal
  }

  return {
    success: true,
    source,
    lastSyncedAt: syncedAt,
    location: { lat, lng, cityName },
    todayHijri,
    tomorrowHijri,
    schedules,
    errorMessage,
  };
}

async function requireAdminPin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const pin = req.header('x-admin-pin') || '';
  const store = await readStore();
  if (!pin || hashPin(pin) !== store.pinHash) {
    res.status(401).json({ success: false, message: 'PIN Admin tidak valid.' });
    return;
  }
  next();
}

async function createServer(): Promise<void> {
  await ensureDirectories();
  await readStore();

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/locations', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const filtered = q
      ? INDONESIA_CITIES.filter(
          (c) =>
            c.cityName.toLowerCase().includes(q) || c.province.toLowerCase().includes(q)
        )
      : INDONESIA_CITIES;

    const map = new Map<string, CityCoordinate[]>();
    for (const city of filtered) {
      const list = map.get(city.province) || [];
      list.push(city);
      map.set(city.province, list);
    }

    const provinces = Array.from(map.entries()).map(([province, cities]) => ({
      province,
      cities: [...cities].sort((a, b) => a.cityName.localeCompare(b.cityName, 'id')),
    }));

    res.json({
      success: true,
      totalCities: filtered.length,
      provinces,
    });
  });

  interface DistrictRecord {
    id: string;
    regencyId: string;
    name: string;
    lat: number;
    lng: number;
  }

  let cachedDistricts: DistrictRecord[] | null = null;
  function loadDistricts(): DistrictRecord[] {
    if (cachedDistricts) return cachedDistricts;
    const filePath = path.resolve(process.cwd(), 'src/data/indonesiaDistricts.json');
    const raw = fsSync.readFileSync(filePath, 'utf8');
    cachedDistricts = JSON.parse(raw) as DistrictRecord[];
    return cachedDistricts;
  }

  type VillageTuple = [string, string]; // [id, name]
  let cachedVillagesByDistrict: Record<string, VillageTuple[]> | null = null;
  function loadVillagesByDistrict(): Record<string, VillageTuple[]> {
    if (cachedVillagesByDistrict) return cachedVillagesByDistrict;
    const filePath = path.resolve(process.cwd(), 'src/data/indonesiaVillages.json');
    const raw = fsSync.readFileSync(filePath, 'utf8');
    cachedVillagesByDistrict = JSON.parse(raw) as Record<string, VillageTuple[]>;
    return cachedVillagesByDistrict;
  }

  const cityById = new Map<string, CityCoordinate>(
    INDONESIA_CITIES.map((c) => [c.id, c])
  );

  app.get('/api/locations/districts', (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const regencyId =
        typeof req.query.regencyId === 'string' ? req.query.regencyId.trim() : '';

      const all = loadDistricts();
      const matched: DistrictRecord[] = [];

      for (const dist of all) {
        if (regencyId && dist.regencyId !== regencyId) continue;
        const parent = cityById.get(dist.regencyId);
        if (!parent) continue;
        if (q) {
          const hit =
            dist.name.toLowerCase().includes(q) ||
            parent.cityName.toLowerCase().includes(q) ||
            parent.province.toLowerCase().includes(q);
          if (!hit) continue;
        }
        matched.push(dist);
        if (q && !regencyId && matched.length >= 400) break;
      }

      const provinceMap = new Map<
        string,
        Map<
          string,
          {
            regency: CityCoordinate;
            districts: DistrictRecord[];
          }
        >
      >();

      for (const dist of matched) {
        const parent = cityById.get(dist.regencyId);
        if (!parent) continue;
        let regMap = provinceMap.get(parent.province);
        if (!regMap) {
          regMap = new Map();
          provinceMap.set(parent.province, regMap);
        }
        let bucket = regMap.get(parent.id);
        if (!bucket) {
          bucket = { regency: parent, districts: [] };
          regMap.set(parent.id, bucket);
        }
        bucket.districts.push(dist);
      }

      const provinces = Array.from(provinceMap.entries()).map(([province, regMap]) => ({
        province,
        regencies: Array.from(regMap.values())
          .sort((a, b) => a.regency.cityName.localeCompare(b.regency.cityName, 'id'))
          .map(({ regency, districts }) => ({
            id: regency.id,
            cityName: regency.cityName,
            province: regency.province,
            lat: regency.lat,
            lng: regency.lng,
            timezoneLabel: regency.timezoneLabel,
            timezoneOffset: regency.timezoneOffset,
            districts: [...districts].sort((a, b) => a.name.localeCompare(b.name, 'id')),
          })),
      }));

      res.json({
        success: true,
        totalDistricts: matched.length,
        provinces,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message:
          err instanceof Error ? err.message : 'Gagal memuat data kecamatan Indonesia.',
      });
    }
  });

  app.get('/api/locations/villages', (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const districtId =
        typeof req.query.districtId === 'string' ? req.query.districtId.trim() : '';
      const regencyId =
        typeof req.query.regencyId === 'string' ? req.query.regencyId.trim() : '';

      const allDistricts = loadDistricts();
      const villagesMap = loadVillagesByDistrict();
      const isUnscoped = !districtId && !regencyId;
      const limit = isUnscoped ? 400 : 2500;

      const grouped: Array<{
        districtId: string;
        districtName: string;
        regencyId: string;
        cityName: string;
        province: string;
        lat: number;
        lng: number;
        timezoneLabel: string;
        timezoneOffset: number;
        villages: Array<{ id: string; name: string }>;
      }> = [];

      let totalVillages = 0;

      for (const dist of allDistricts) {
        if (districtId && dist.id !== districtId) continue;
        if (regencyId && dist.regencyId !== regencyId) continue;

        const parent = cityById.get(dist.regencyId);
        if (!parent) continue;

        const tuples = villagesMap[dist.id];
        if (!tuples || tuples.length === 0) continue;

        const districtMatches =
          q &&
          (dist.name.toLowerCase().includes(q) ||
            parent.cityName.toLowerCase().includes(q) ||
            parent.province.toLowerCase().includes(q));

        const matchedVillages: Array<{ id: string; name: string }> = [];
        for (const [vid, vname] of tuples) {
          if (!q || districtMatches || vname.toLowerCase().includes(q)) {
            matchedVillages.push({ id: vid, name: vname });
            totalVillages++;
            if (totalVillages >= limit) break;
          }
        }

        if (matchedVillages.length > 0) {
          grouped.push({
            districtId: dist.id,
            districtName: dist.name,
            regencyId: parent.id,
            cityName: parent.cityName,
            province: parent.province,
            lat: dist.lat,
            lng: dist.lng,
            timezoneLabel: parent.timezoneLabel,
            timezoneOffset: parent.timezoneOffset,
            villages: matchedVillages,
          });
        }

        if (totalVillages >= limit) break;
      }

      grouped.sort((a, b) => a.districtName.localeCompare(b.districtName, 'id'));

      res.json({
        success: true,
        totalVillages,
        districts: grouped,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message:
          err instanceof Error ? err.message : 'Gagal memuat data desa/kelurahan Indonesia.',
      });
    }
  });

  function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function normalizeGeoName(raw: string): string {
    return raw
      .toLowerCase()
      .replace(/^(kecamatan|kec\.|kabupaten|kab\.|kota|desa|kelurahan|kel\.|pekon|kampung|nagari|gampong)\s+/i, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function reverseGeocodeIndonesia(
    lat: number,
    lng: number
  ): Promise<{
    villageCandidates: string[];
    districtCandidates: string[];
    regencyCandidates: string[];
  } | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lng));
      url.searchParams.set('zoom', '18');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'id');

      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'JamMasjidKHGT/1.0',
          Accept: 'application/json',
        },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = json.address || {};
      const displayParts = (json.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const rawVillages = [
        addr.village,
        addr.suburb,
        addr.quarter,
        addr.neighbourhood,
        addr.hamlet,
        ...displayParts.slice(0, 4),
      ].filter((v): v is string => Boolean(v && v.trim()));

      const rawDistricts = [
        addr.city_district,
        addr.district,
        addr.municipality,
        addr.subdistrict,
        ...displayParts.slice(1, 5),
      ].filter((v): v is string => Boolean(v && v.trim()));

      const rawRegencies = [
        addr.county,
        addr.city,
        addr.town,
        addr.state_district,
        ...displayParts.slice(1, 5),
      ].filter((v): v is string => Boolean(v && v.trim()));

      return {
        villageCandidates: Array.from(new Set(rawVillages.map(normalizeGeoName).filter(Boolean))),
        districtCandidates: Array.from(new Set(rawDistricts.map(normalizeGeoName).filter(Boolean))),
        regencyCandidates: Array.from(new Set(rawRegencies.map(normalizeGeoName).filter(Boolean))),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  app.get('/api/locations/nearest', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({
          success: false,
          message: 'Parameter lat dan lng tidak valid.',
        });
        return;
      }

      const all = loadDistricts();
      const villagesMap = loadVillagesByDistrict();

      const scoredDistricts = all
        .map((dist) => ({ dist, km: haversineKm(lat, lng, dist.lat, dist.lng) }))
        .sort((a, b) => a.km - b.km);

      const bestEntry = scoredDistricts[0];
      if (!bestEntry) {
        res.status(404).json({
          success: false,
          message: 'Data kecamatan tidak tersedia.',
        });
        return;
      }

      let matchedDist = bestEntry.dist;
      let matchedKm = bestEntry.km;
      let matchedRegency = cityById.get(matchedDist.regencyId);
      let matchedVillage: { id: string; name: string } | null = null;

      const geo = await reverseGeocodeIndonesia(lat, lng);
      if (geo) {
        // 1. Try matching regency within 180 km of GPS
        const nearbyCities = INDONESIA_CITIES.map((city) => ({
          city,
          km: haversineKm(lat, lng, city.lat, city.lng),
        }))
          .filter((entry) => entry.km <= 180)
          .sort((a, b) => a.km - b.km);

        for (const candName of geo.regencyCandidates) {
          const hit = nearbyCities.find(
            ({ city }) => normalizeGeoName(city.cityName) === candName
          );
          if (hit) {
            matchedRegency = hit.city;
            break;
          }
        }

        const scopedDistricts = matchedRegency
          ? scoredDistricts.filter((s) => s.dist.regencyId === matchedRegency!.id)
          : scoredDistricts.slice(0, 30);

        const candidatePool =
          scopedDistricts.length > 0 ? scopedDistricts : scoredDistricts.slice(0, 30);

        // 2. Prefer exact district + village match, or village match inside candidate pool
        let foundDistrictHit: { dist: DistrictRecord; km: number } | null = null;
        for (const candDistName of geo.districtCandidates) {
          const hit = candidatePool.find(
            ({ dist }) => normalizeGeoName(dist.name) === candDistName
          );
          if (hit) {
            foundDistrictHit = hit;
            break;
          }
        }

        const villageSearchPool = foundDistrictHit
          ? [foundDistrictHit, ...candidatePool.filter((c) => c.dist.id !== foundDistrictHit!.dist.id)]
          : candidatePool;

        for (const candVillage of geo.villageCandidates) {
          for (const entry of villageSearchPool) {
            const tuples = villagesMap[entry.dist.id] || [];
            const exact = tuples.find(([, vname]) => normalizeGeoName(vname) === candVillage);
            if (exact) {
              matchedDist = entry.dist;
              matchedKm = entry.km;
              matchedRegency = cityById.get(entry.dist.regencyId) || matchedRegency;
              matchedVillage = { id: exact[0], name: exact[1] };
              break;
            }
          }
          if (matchedVillage) break;
        }

        // If district matched by name but village didn't match exact string, keep matched district
        if (!matchedVillage && foundDistrictHit) {
          matchedDist = foundDistrictHit.dist;
          matchedKm = foundDistrictHit.km;
          matchedRegency = cityById.get(matchedDist.regencyId) || matchedRegency;
        }
      }

      if (!matchedRegency) {
        res.status(404).json({
          success: false,
          message: 'Kabupaten/kota induk tidak ditemukan.',
        });
        return;
      }

      // Fallback village from matched district if reverse geocode didn't find exact name
      if (!matchedVillage) {
        const tuples = villagesMap[matchedDist.id] || [];
        if (tuples.length > 0) {
          const distBase = normalizeGeoName(matchedDist.name);
          const central =
            tuples.find(([, vname]) => normalizeGeoName(vname).startsWith(distBase)) ||
            tuples[0];
          matchedVillage = { id: central[0], name: central[1] };
        }
      }

      res.json({
        success: true,
        distanceKm: Number(matchedKm.toFixed(2)),
        village: matchedVillage,
        district: matchedDist,
        regency: matchedRegency,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message:
          err instanceof Error ? err.message : 'Gagal mencocokkan koordinat GPS.',
      });
    }
  });

  function getMosqueClock(offsetHours: number): {
    ymd: string;
    dayOfWeek: number;
    secOfDay: number;
  } {
    const safeOffset = Number.isFinite(offsetHours) ? offsetHours : 7;
    const shifted = new Date(Date.now() + safeOffset * 3600_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    return {
      ymd: `${y}-${m}-${d}`,
      dayOfWeek: shifted.getUTCDay(),
      secOfDay:
        shifted.getUTCHours() * 3600 +
        shifted.getUTCMinutes() * 60 +
        shifted.getUTCSeconds(),
    };
  }

  function parseHhmmToMinutes(hhmm: string, adjMinutes = 0): number {
    const parts = hhmm.split(':').map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
      return 11 * 60 + 42;
    }
    const raw = parts[0] * 60 + parts[1] + adjMinutes;
    return ((raw % 1440) + 1440) % 1440;
  }

  async function pruneCompletedFridayRoster(store: PersistedStore): Promise<boolean> {
    const roster = store.config.fridayRoster || [];
    if (roster.length === 0) return false;

    const clock = getMosqueClock(store.config.location?.timezoneOffset ?? 7);
    let khutbahDoneToday = false;

    if (clock.dayOfWeek === 5) {
      const cache = await readCache();
      const cacheKey = `${store.config.location.lat.toFixed(3)},${store.config.location.lng.toFixed(3)}`;
      const entry = cache.scheduleEntries[cacheKey];
      let todaySchedule = entry?.schedules?.find((s) => s.tanggal === clock.ymd);
      if (!todaySchedule) {
        for (const ce of Object.values(cache.scheduleEntries)) {
          const match = ce.schedules?.find((s) => s.tanggal === clock.ymd);
          if (match) {
            todaySchedule = match;
            break;
          }
        }
      }
      const rawDhuhur = todaySchedule?.jadwal?.dhuhur || '11:42';
      const dhuhurMins = parseHhmmToMinutes(
        rawDhuhur,
        store.config.adjustments?.dhuhur || 0
      );
      const adzanDurSec = Math.min(
        180,
        Math.max(60, store.config.automation.adzanAlertSeconds || 120)
      );
      const khutbahDimSec =
        Math.min(45, Math.max(10, store.config.automation.fridayKhutbahDimMinutes || 35)) * 60;
      const endSec = dhuhurMins * 60 + adzanDurSec + khutbahDimSec;
      khutbahDoneToday = clock.secOfDay >= endSec;
    }

    const filtered = roster.filter((item) => {
      if (!item.date) return false;
      if (item.date < clock.ymd) return false;
      if (item.date === clock.ymd && khutbahDoneToday) return false;
      return true;
    });

    if (filtered.length !== roster.length) {
      store.config.fridayRoster = filtered;
      await writeStore(store);
      return true;
    }
    return false;
  }

  async function pruneExpiredKajianRoster(store: PersistedStore): Promise<boolean> {
    const roster = store.config.sundaySyuruqRoster || [];
    if (roster.length === 0) return false;

    const clock = getMosqueClock(store.config.location?.timezoneOffset ?? 7);
    const filtered = roster.filter((item) => Boolean(item.date && item.date >= clock.ymd));

    if (filtered.length !== roster.length) {
      store.config.sundaySyuruqRoster = filtered;
      await writeStore(store);
      return true;
    }
    return false;
  }

  app.get('/api/config', async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const store = await readStore();
      await pruneCompletedFridayRoster(store);
      await pruneExpiredKajianRoster(store);
      const nowMs = Date.now();
      if (pinAttemptGuard.lockedUntilMs > 0 && nowMs >= pinAttemptGuard.lockedUntilMs) {
        pinAttemptGuard.failedCount = 0;
        pinAttemptGuard.lockedUntilMs = 0;
      }
      const pinLockoutRemainingSec =
        pinAttemptGuard.lockedUntilMs > nowMs
          ? Math.ceil((pinAttemptGuard.lockedUntilMs - nowMs) / 1000)
          : 0;
      res.json({
        success: true,
        version: configVersion,
        config: store.config,
        isDefaultPin: store.isDefaultPin,
        pinLength: store.pinLength ?? (store.isDefaultPin ? DEFAULT_PIN.length : null),
        pinLockoutRemainingSec,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca konfigurasi',
      });
    }
  });

  app.get('/api/config/stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    configSseClients.add(res);

    try {
      const store = await readStore();
      await pruneCompletedFridayRoster(store);
      await pruneExpiredKajianRoster(store);
      res.write(`data: ${JSON.stringify(buildStoreStreamPayload(store))}\n\n`);
    } catch {
      // Ignore initial stream error
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        configSseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      configSseClients.delete(res);
    });
  });

  setInterval(async () => {
    if (configSseClients.size === 0) return;
    try {
      const stat = await fs.stat(STORE_PATH);
      if (lastKnownStoreMtimeMs > 0 && stat.mtimeMs > lastKnownStoreMtimeMs) {
        lastKnownStoreMtimeMs = stat.mtimeMs;
        const store = await readStore();
        configVersion += 1;
        broadcastStoreUpdate(store);
      } else if (lastKnownStoreMtimeMs === 0) {
        lastKnownStoreMtimeMs = stat.mtimeMs;
      }
    } catch {
      // Ignore stat error
    }
  }, 2500);

  app.post('/api/friday-roster/prune', async (_req: Request, res: Response) => {
    try {
      const store = await readStore();
      const pruned = await pruneCompletedFridayRoster(store);
      res.json({
        success: true,
        pruned,
        fridayRoster: store.config.fridayRoster,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message:
          err instanceof Error ? err.message : 'Gagal membersihkan jadwal petugas Jumat.',
      });
    }
  });

  app.post('/api/kajian-roster/prune', async (_req: Request, res: Response) => {
    try {
      const store = await readStore();
      const pruned = await pruneExpiredKajianRoster(store);
      res.json({
        success: true,
        pruned,
        sundaySyuruqRoster: store.config.sundaySyuruqRoster,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message:
          err instanceof Error ? err.message : 'Gagal membersihkan jadwal kajian.',
      });
    }
  });

  app.post('/api/auth/verify-pin', async (req: Request, res: Response) => {
    const nowMs = Date.now();
    if (pinAttemptGuard.lockedUntilMs > 0 && nowMs >= pinAttemptGuard.lockedUntilMs) {
      pinAttemptGuard.failedCount = 0;
      pinAttemptGuard.lockedUntilMs = 0;
    }
    if (pinAttemptGuard.lockedUntilMs > nowMs) {
      const retryAfterSec = Math.ceil((pinAttemptGuard.lockedUntilMs - nowMs) / 1000);
      res.status(429).json({
        success: false,
        locked: true,
        retryAfterSec,
        message: `Akses Back Panel ditunda selama ${retryAfterSec} detik karena 3 kali salah memasukkan PIN.`,
      });
      return;
    }

    const body = req.body as { pin?: string };
    const pin = String(body.pin || '').trim();
    const store = await readStore();
    if (!pin || hashPin(pin) !== store.pinHash) {
      pinAttemptGuard.failedCount += 1;
      if (pinAttemptGuard.failedCount >= PIN_MAX_ATTEMPTS) {
        pinAttemptGuard.lockedUntilMs = Date.now() + PIN_LOCKOUT_MS;
        pinAttemptGuard.failedCount = 0;
        res.status(429).json({
          success: false,
          locked: true,
          retryAfterSec: Math.ceil(PIN_LOCKOUT_MS / 1000),
          failedAttempts: PIN_MAX_ATTEMPTS,
          message: '3 kali salah memasukkan PIN. Akses Back Panel ditunda selama 30 detik.',
        });
        return;
      }
      res.status(401).json({
        success: false,
        locked: false,
        failedAttempts: pinAttemptGuard.failedCount,
        remainingAttempts: PIN_MAX_ATTEMPTS - pinAttemptGuard.failedCount,
        message: 'PIN salah. Silakan masukkan PIN yang benar.',
      });
      return;
    }

    pinAttemptGuard.failedCount = 0;
    pinAttemptGuard.lockedUntilMs = 0;
    res.json({
      success: true,
      isDefaultPin: store.isDefaultPin,
      pinLength: pin.length,
    });
  });

  app.post('/api/auth/change-pin', requireAdminPin, async (req: Request, res: Response) => {
    const body = req.body as { newPin?: string };
    const newPin = String(body.newPin || '').trim();
    if (!/^\d{4,8}$/.test(newPin)) {
      res.status(400).json({
        success: false,
        message: 'PIN baru harus berupa 4 hingga 8 digit angka.',
      });
      return;
    }
    const store = await readStore();
    store.pinHash = hashPin(newPin);
    store.isDefaultPin = false;
    store.pinLength = newPin.length;
    await writeStore(store);
    res.json({
      success: true,
      pinLength: store.pinLength,
      message: 'PIN Admin berhasil diperbarui.',
    });
  });

  app.post('/api/config', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const body = req.body as { config?: MosqueConfig };
      if (!body.config || !body.config.mosque || !body.config.location) {
        res.status(400).json({ success: false, message: 'Struktur konfigurasi tidak lengkap.' });
        return;
      }
      const store = await readStore();
      store.config = sanitizeConfig(body.config);
      await writeStore(store);
      res.json({ success: true, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi',
      });
    }
  });

  app.post('/api/backgrounds', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const body = req.body as { label?: string; dataUrl?: string };
      const label = (body.label || 'Latar Kustom').trim().slice(0, 60);
      const dataUrl = body.dataUrl || '';
      const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        res.status(400).json({
          success: false,
          message: 'Format gambar tidak didukung. Gunakan PNG, JPG, atau WebP.',
        });
        return;
      }
      const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.byteLength > 10 * 1024 * 1024) {
        res.status(400).json({
          success: false,
          message: 'Ukuran gambar maksimal 10 MB.',
        });
        return;
      }

      const fileName = `bg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      await fs.writeFile(filePath, buffer);

      const store = await readStore();
      const newItem = {
        id: `bg-${Date.now()}`,
        label,
        source: `/uploads/${fileName}`,
        mediaType: 'image' as const,
        isBuiltin: false,
        enabled: true,
      };
      store.config.appearance.backgrounds.push(newItem);
      await writeStore(store);

      res.json({ success: true, item: newItem, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal mengunggah gambar latar',
      });
    }
  });

  app.post(
    '/api/backgrounds/video',
    requireAdminPin,
    express.raw({
      type: [
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'video/ogg',
        'application/octet-stream',
      ],
      limit: '55mb',
    }),
    async (req: Request, res: Response) => {
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buffer || buffer.byteLength === 0) {
          res.status(400).json({
            success: false,
            message: 'File video kosong atau format tidak terbaca.',
          });
          return;
        }
        if (buffer.byteLength > 50 * 1024 * 1024) {
          res.status(400).json({
            success: false,
            message: 'Ukuran video maksimal 50 MB.',
          });
          return;
        }

        const contentType = String(req.header('content-type') || '').toLowerCase();
        const rawExt = typeof req.query.ext === 'string' ? req.query.ext.toLowerCase() : '';
        let ext = '';
        if (contentType.includes('mp4') || rawExt === 'mp4') {
          ext = 'mp4';
        } else if (contentType.includes('webm') || rawExt === 'webm') {
          ext = 'webm';
        } else if (contentType.includes('quicktime') || rawExt === 'mov') {
          ext = 'mov';
        } else if (contentType.includes('ogg') || rawExt === 'ogg') {
          ext = 'ogg';
        }

        if (!ext) {
          res.status(400).json({
            success: false,
            message: 'Format video tidak didukung. Gunakan MP4, WebM, atau MOV.',
          });
          return;
        }

        const rawLabel =
          typeof req.query.label === 'string' ? req.query.label : 'Video Latar Kustom';
        const label = rawLabel.trim().slice(0, 60) || 'Video Latar Kustom';

        const fileName = `bg_video_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
        const filePath = path.join(UPLOADS_DIR, fileName);
        await fs.writeFile(filePath, buffer);

        const store = await readStore();
        const newItem = {
          id: `bg-video-${Date.now()}`,
          label,
          source: `/uploads/${fileName}`,
          mediaType: 'video' as const,
          isBuiltin: false,
          enabled: true,
        };
        store.config.appearance.backgrounds.push(newItem);
        await writeStore(store);

        res.json({ success: true, item: newItem, config: store.config });
      } catch (err) {
        res.status(500).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal mengunggah video latar',
        });
      }
    }
  );

  app.delete('/api/backgrounds/:id', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const store = await readStore();
      const target = store.config.appearance.backgrounds.find((b) => b.id === id);
      if (!target) {
        res.status(404).json({ success: false, message: 'Latar tidak ditemukan.' });
        return;
      }
      if (target.isBuiltin) {
        res.status(400).json({
          success: false,
          message: 'Latar bawaan tidak dapat dihapus, Anda dapat menonaktifkannya saja.',
        });
        return;
      }
      if (target.source.startsWith('/uploads/')) {
        const diskPath = path.join(UPLOADS_DIR, path.basename(target.source));
        if (fsSync.existsSync(diskPath)) {
          await fs.unlink(diskPath);
        }
      }
      store.config.appearance.backgrounds = store.config.appearance.backgrounds.filter(
        (b) => b.id !== id
      );
      await writeStore(store);
      res.json({ success: true, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menghapus latar',
      });
    }
  });

  app.post('/api/logo', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const body = req.body as { dataUrl?: string };
      const dataUrl = body.dataUrl || '';
      const match = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/.exec(
        dataUrl
      );
      if (!match) {
        res.status(400).json({
          success: false,
          message: 'Format logo tidak didukung. Gunakan PNG, JPG, WebP, atau SVG.',
        });
        return;
      }
      const ext =
        match[1] === 'jpeg' ? 'jpg' : match[1] === 'svg+xml' ? 'svg' : match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.byteLength > 2 * 1024 * 1024) {
        res.status(400).json({
          success: false,
          message: 'Ukuran file logo maksimal 2 MB.',
        });
        return;
      }

      const store = await readStore();
      const prevLogo = store.config.mosque.logoUrl;
      if (prevLogo && prevLogo.startsWith('/uploads/logo_')) {
        const prevPath = path.join(UPLOADS_DIR, path.basename(prevLogo));
        if (fsSync.existsSync(prevPath)) {
          await fs.unlink(prevPath);
        }
      }

      const fileName = `logo_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      await fs.writeFile(filePath, buffer);

      store.config.mosque.logoUrl = `/uploads/${fileName}`;
      store.config.mosque.showLogo = true;
      await writeStore(store);

      res.json({ success: true, logoUrl: store.config.mosque.logoUrl, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal mengunggah logo masjid',
      });
    }
  });

  app.delete('/api/logo', requireAdminPin, async (_req: Request, res: Response) => {
    try {
      const store = await readStore();
      const prevLogo = store.config.mosque.logoUrl;
      if (prevLogo && prevLogo.startsWith('/uploads/logo_')) {
        const prevPath = path.join(UPLOADS_DIR, path.basename(prevLogo));
        if (fsSync.existsSync(prevPath)) {
          await fs.unlink(prevPath);
        }
      }
      store.config.mosque.logoUrl = 'builtin:emblem';
      store.config.mosque.showLogo = true;
      await writeStore(store);
      res.json({ success: true, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal mengatur ulang logo',
      });
    }
  });

  app.post('/api/sounds', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const body = req.body as { label?: string; dataUrl?: string };
      const label = (body.label || 'Suara Kustom').trim().slice(0, 60);
      const dataUrl = body.dataUrl || '';
      const match =
        /^data:audio\/(mpeg|mp3|wav|x-wav|wave|ogg|mp4|x-m4a|aac|webm);base64,([A-Za-z0-9+/=]+)$/i.exec(
          dataUrl
        );
      if (!match) {
        res.status(400).json({
          success: false,
          message: 'Format audio tidak didukung. Gunakan MP3, WAV, OGG, atau M4A.',
        });
        return;
      }

      const rawType = match[1].toLowerCase();
      const extMap: Record<string, string> = {
        mpeg: 'mp3',
        mp3: 'mp3',
        wav: 'wav',
        'x-wav': 'wav',
        wave: 'wav',
        ogg: 'ogg',
        mp4: 'm4a',
        'x-m4a': 'm4a',
        aac: 'aac',
        webm: 'webm',
      };
      const ext = extMap[rawType] || 'mp3';
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.byteLength > 6 * 1024 * 1024) {
        res.status(400).json({
          success: false,
          message: 'Ukuran file audio maksimal 6 MB.',
        });
        return;
      }

      const fileName = `sound_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      await fs.writeFile(filePath, buffer);

      const store = await readStore();
      const customSounds = Array.isArray(store.config.automation.customSounds)
        ? store.config.automation.customSounds
        : [];
      const newItem = {
        id: `snd-${Date.now()}`,
        label,
        source: `/uploads/${fileName}`,
      };
      store.config.automation.customSounds = [...customSounds, newItem];
      await writeStore(store);

      res.json({ success: true, item: newItem, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal mengunggah file audio',
      });
    }
  });

  app.delete('/api/sounds/:id', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const store = await readStore();
      const customSounds = Array.isArray(store.config.automation.customSounds)
        ? store.config.automation.customSounds
        : [];
      const target = customSounds.find((s) => s.id === id);
      if (!target) {
        res.status(404).json({ success: false, message: 'Suara penanda tidak ditemukan.' });
        return;
      }

      if (target.source.startsWith('/uploads/')) {
        const diskPath = path.join(UPLOADS_DIR, path.basename(target.source));
        if (fsSync.existsSync(diskPath)) {
          await fs.unlink(diskPath);
        }
      }

      store.config.automation.customSounds = customSounds.filter((s) => s.id !== id);
      if (store.config.automation.adzanSoundId === id) {
        store.config.automation.adzanSoundId = 'preset:alarm-adzan';
      }
      if (store.config.automation.syuruqSoundId === id) {
        store.config.automation.syuruqSoundId = 'preset:alarm-syuruq';
      }
      if (store.config.automation.iqamahSoundId === id) {
        store.config.automation.iqamahSoundId = 'preset:alarm-iqamah';
      }
      await writeStore(store);

      res.json({ success: true, config: store.config });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menghapus file audio',
      });
    }
  });

  app.get('/api/khgt/bundle', async (req: Request, res: Response) => {
    try {
      const dateParam = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : formatDateYmd(new Date());
      const store = await readStore();
      const bundle = await getKhgtBundle(store.config, dateParam, false);
      res.json(bundle);
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal memuat data KHGT',
      });
    }
  });

  app.post('/api/khgt/sync', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const body = req.body as { date?: string };
      const targetDate =
        body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : formatDateYmd(new Date());
      const store = await readStore();
      const bundle = await getKhgtBundle(store.config, targetDate, true);
      res.json(bundle);
    } catch (err) {
      res.status(500).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal sinkronisasi API KHGT',
      });
    }
  });

  app.get('/api/khgt/year', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const currentYear = new Date().getFullYear();
      const rawYear = Number(req.query.year);
      const year =
        Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100 ? rawYear : currentYear;

      const store = await readStore();
      const { lat, lng } = store.config.location;
      const startDate = `${year}-01-01`;
      const endDate = `${year}-12-31`;

      const schedules = await fetchKhgtSchedulesLive(lat, lng, startDate, endDate, 25000);
      res.json({
        success: true,
        year,
        location: store.config.location,
        schedules,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message:
          err instanceof Error
            ? `Gagal mengunduh jadwal 1 tahun dari API KHGT: ${err.message}`
            : 'Gagal mengunduh jadwal 1 tahun dari API KHGT',
      });
    }
  });

  app.get('/api/khgt/ramadhan', requireAdminPin, async (req: Request, res: Response) => {
    try {
      const store = await readStore();
      const { lat, lng } = store.config.location;
      const now = new Date();
      const todayYmd = formatDateYmd(now);
      const currentYear = now.getFullYear();

      const calendarResults = await Promise.allSettled([
        fetchKhgtYearCalendarLive(currentYear),
        fetchKhgtYearCalendarLive(currentYear + 1),
      ]);

      const candidates: Array<{
        hijriYear: number;
        startDate: string;
        endDate: string;
        days: Array<{ hijriDay: number; tanggal: string; pasaran?: string }>;
      }> = [];

      for (const result of calendarResults) {
        if (result.status !== 'fulfilled') continue;
        for (const monthEntry of result.value) {
          const monthName = String(monthEntry.hijri_month || monthEntry.hijri_month_name || '');
          if (!/ramad/i.test(monthName)) continue;
          const validDays = (monthEntry.days || [])
            .filter((d): d is KhgtCalendarMonthDay => Boolean(d && d.hijri_date))
            .sort((a, b) => a.hijri_date - b.hijri_date)
            .map((d) => ({
              hijriDay: d.hijri_date,
              tanggal: `${d.gregorian_year}-${String(d.gregorian_month + 1).padStart(2, '0')}-${String(d.gregorian_date).padStart(2, '0')}`,
              pasaran: d.pasaran,
            }));

          if (validDays.length === 0) continue;
          const startDate = validDays[0].tanggal;
          const endDate = validDays[validDays.length - 1].tanggal;
          if (!candidates.some((c) => c.hijriYear === monthEntry.hijri_year && c.startDate === startDate)) {
            candidates.push({
              hijriYear: monthEntry.hijri_year,
              startDate,
              endDate,
              days: validDays,
            });
          }
        }
      }

      candidates.sort((a, b) => a.startDate.localeCompare(b.startDate));
      if (candidates.length === 0) {
        throw new Error('Data bulan Ramadhan tidak ditemukan di kalender KHGT Muhammadiyah');
      }

      const selected =
        candidates.find((c) => todayYmd >= c.startDate && todayYmd <= c.endDate) ||
        candidates.find((c) => c.endDate >= todayYmd) ||
        candidates[candidates.length - 1];

      const schedules = await fetchKhgtSchedulesLive(
        lat,
        lng,
        selected.startDate,
        selected.endDate,
        15000
      );

      res.json({
        success: true,
        hijriYear: selected.hijriYear,
        startDate: selected.startDate,
        endDate: selected.endDate,
        location: store.config.location,
        calendarDays: selected.days,
        schedules,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message:
          err instanceof Error
            ? `Gagal mengunduh jadwal Ramadhan dari API KHGT: ${err.message}`
            : 'Gagal mengunduh jadwal Ramadhan dari API KHGT',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Jam Masjid KHGT berjalan pada http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
