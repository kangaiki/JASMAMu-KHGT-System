export type ThemePresetId =
  | 'emerald-gold'
  | 'midnight-amber'
  | 'warm-olive'
  | 'oled-black';

export type LogoAlignment = 'left' | 'center' | 'right';

export type PrayerKey =
  | 'imsak'
  | 'shubuh'
  | 'terbit'
  | 'dhuha'
  | 'dhuhur'
  | 'ashar'
  | 'magrib'
  | 'isya';

export type MainPrayerKey = 'shubuh' | 'dhuhur' | 'ashar' | 'magrib' | 'isya';

export type PrayerPhase =
  | 'NORMAL'
  | 'PRE_ADZAN'
  | 'ADZAN_ALERT'
  | 'IQAMAH_COUNTDOWN'
  | 'SHALAT_DIM'
  | 'SYURUQ_DIM';

export type BackgroundMediaType = 'image' | 'video';

export interface BackgroundItem {
  id: string;
  label: string;
  source: string; // 'builtin:arch' | 'builtin:video-mihrab' | '/uploads/...' | external data/url
  mediaType?: BackgroundMediaType;
  isBuiltin: boolean;
  enabled: boolean;
}

export interface FridayOfficerItem {
  id: string;
  date: string; // YYYY-MM-DD
  khatib: string;
  imam: string;
  muadzin: string;
}

export interface SundaySyuruqItem {
  id: string;
  date: string; // YYYY-MM-DD
  studyType: string; // Jenis Kajian
  speaker: string;
  topic: string;
}

export interface InfoSlideItem {
  id: string;
  category: string;
  title: string;
  body: string;
  arabicText?: string;
  reference?: string;
  enabled: boolean;
}

export interface TreasuryInfo {
  balance: number;
  weeklyIncome: number;
  weeklyExpense: number;
  lastUpdated: string;
  note: string;
}

export interface PrayerAdjustments {
  imsak: number;
  shubuh: number;
  terbit: number;
  dhuha: number;
  dhuhur: number;
  ashar: number;
  magrib: number;
  isya: number;
}

export interface IqamahDurations {
  shubuh: number;
  dhuhur: number;
  ashar: number;
  magrib: number;
  isya: number;
}

export interface CustomSoundItem {
  id: string;
  label: string;
  source: string; // '/uploads/...'
}

export interface MosqueConfig {
  mosque: {
    name: string;
    subtitle: string;
    address: string;
    logoUrl?: string; // 'builtin:emblem' | 'none' | '/uploads/...'
    logoSizePx?: number; // 40 - 180, default 96
    logoAlign?: LogoAlignment; // 'left' | 'center' | 'right'
    showLogo?: boolean;
    showName?: boolean;
    showSubtitle?: boolean;
    showAddress?: boolean;
  };
  location: {
    cityName: string;
    province: string;
    districtName?: string;
    villageName?: string;
    lat: number;
    lng: number;
    timezoneLabel: string;
    timezoneOffset: number; // +7, +8, +9
  };
  appearance: {
    themeId: ThemePresetId;
    customThemeColors?: Partial<Record<ThemePresetId, [string, string, string]>>;
    backgrounds: BackgroundItem[];
    backgroundIntervalSec: number;
    scrimOpacity: number; // 0.35 - 0.9
    kenBurnsEnabled: boolean;
    slideIntervalSec: number;
  };
  automation: {
    preAdzanMinutes: number;
    adzanAlertSeconds: number;
    iqamahMinutes: IqamahDurations;
    shalatDimMinutes: number;
    fridayKhutbahDimMinutes: number;
    tarawihDimMinutes?: number;
    audioEnabled: boolean;
    audioVolume?: number; // 0 - 100
    adzanSoundId?: string;
    syuruqSoundId?: string;
    iqamahSoundId?: string;
    customSounds?: CustomSoundItem[];
    showImsakCard: boolean;
  };
  adjustments: PrayerAdjustments;
  fridayRoster: FridayOfficerItem[];
  sundaySyuruqRoster: SundaySyuruqItem[];
  infoSlides: InfoSlideItem[];
  treasury: TreasuryInfo;
  runningTexts: string[];
  marqueeDurationSec: number;
}

export interface KhgtDaySchedule {
  timezone: string;
  tanggal: string; // YYYY-MM-DD
  jadwal: {
    imsak: string;
    shubuh: string;
    terbit: string;
    dhuha: string;
    dhuhur: string;
    ashar: string;
    sunset: string;
    magrib: string;
    isya: string;
  };
}

export interface KhgtCalendarToday {
  query_date: string;
  hijri_formatted: string;
  masehi_formatted: string;
  hijri_date: {
    day: number;
    month: string;
    year: number;
  };
}

export interface KhgtBundleResponse {
  success: boolean;
  source: 'live' | 'cache' | 'fallback';
  lastSyncedAt: string;
  location: {
    lat: number;
    lng: number;
    cityName: string;
  };
  todayHijri: KhgtCalendarToday;
  tomorrowHijri?: KhgtCalendarToday;
  schedules: KhgtDaySchedule[];
  errorMessage?: string;
}

export const LOCKED_TICKER_CREDIT =
  'JASMATV MUHAMMADIYAH KHGT SYSTEM dibuat oleh MUTTAQIN CREATIVE PROJECT | 08562 888 091';

