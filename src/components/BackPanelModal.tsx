import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Film,
  Image as ImageIcon,
  Info,
  Lock,
  Maximize2,
  Megaphone,
  Minimize2,
  Minus,
  Music,
  Navigation,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  LOCKED_TICKER_CREDIT,
  type FridayOfficerItem,
  type InfoSlideItem,
  type KhgtBundleResponse,
  type LogoAlignment,
  type MainPrayerKey,
  type MosqueConfig,
  type PrayerPhase,
  type SundaySyuruqItem,
  type ThemePresetId,
} from '../types/mosque';
import { INDONESIA_CITIES } from '../data/indonesiaCities';
import type { CityCoordinate } from '../data/indonesiaCities';
import { THEME_PRESETS, resolveThemeTokens } from '../lib/themes';
import {
  resolveBackgroundMediaType,
  resolveBackgroundUrl,
} from '../lib/defaultBackgrounds';
import {
  BUILTIN_SOUND_PRESETS,
  playConfiguredAlertSound,
  stopActiveAlertSound,
} from '../lib/audioAlert';
import { formatLocalYmd } from '../lib/prayerEngine';
import {
  downloadFridaySpreadsheetTemplate,
  downloadKajianSpreadsheetTemplate,
  formatYmdToDmy,
  parseFridayRosterSpreadsheet,
  parseKajianRosterSpreadsheet,
} from '../lib/spreadsheetImport';
import { DmyDateInput } from './DmyDateInput';
import { MosqueLogoMark } from './MosqueLogoMark';

export type AdminTab =
  | 'identity'
  | 'appearance'
  | 'automation'
  | 'friday'
  | 'content'
  | 'security'
  | 'about';

interface BackPanelModalProps {
  isOpen: boolean;
  initialTab?: AdminTab;
  adminPin: string;
  config: MosqueConfig;
  khgtBundle: KhgtBundleResponse | null;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onClose: () => void;
  onConfigSaved: (nextConfig: MosqueConfig, newPin?: string) => void;
  onKhgtSynced: (bundle: KhgtBundleResponse) => void;
  onTriggerSimulation: (
    phase: PrayerPhase,
    prayerKey: MainPrayerKey,
    forceTarawih?: boolean
  ) => void;
}

export function BackPanelModal({
  isOpen,
  initialTab = 'identity',
  adminPin,
  config,
  khgtBundle,
  isFullscreen,
  onToggleFullscreen,
  onClose,
  onConfigSaved,
  onKhgtSynced,
  onTriggerSimulation,
}: BackPanelModalProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [draft, setDraft] = useState<MosqueConfig>(() => structuredClone(config));
  const [cityQuery, setCityQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [downloadingYear, setDownloadingYear] = useState(false);
  const [downloadingRamadhan, setDownloadingRamadhan] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingSound, setUploadingSound] = useState(false);
  const [soundUploadLabel, setSoundUploadLabel] = useState('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // PIN change state
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [changingPin, setChangingPin] = useState(false);

  // Simulation selector
  const [simPrayer, setSimPrayer] = useState<MainPrayerKey>('dhuhur');
  const [fridayPage, setFridayPage] = useState(0);
  const [kajianPage, setKajianPage] = useState(0);

  // Keep latest draft ref and debounced theme persistence timer
  const latestDraftRef = useRef<MosqueConfig>(draft);
  latestDraftRef.current = draft;
  const themeSaveTimerRef = useRef<number | null>(null);
  const themeSaveSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (themeSaveTimerRef.current !== null) {
        window.clearTimeout(themeSaveTimerRef.current);
      }
    };
  }, []);

  const filteredCities = useMemo(() => {
    const q = cityQuery.trim().toLowerCase();
    if (!q) return INDONESIA_CITIES;
    return INDONESIA_CITIES.filter(
      (c) =>
        c.cityName.toLowerCase().includes(q) || c.province.toLowerCase().includes(q)
    );
  }, [cityQuery]);

  const groupedCities = useMemo(() => {
    const map = new Map<string, CityCoordinate[]>();
    for (const c of filteredCities) {
      const list = map.get(c.province) || [];
      list.push(c);
      map.set(c.province, list);
    }
    return Array.from(map.entries()).map(([province, cities]) => ({
      province,
      cities: [...cities].sort((a, b) => a.cityName.localeCompare(b.cityName, 'id')),
    }));
  }, [filteredCities]);

  const [districtGroups, setDistrictGroups] = useState<
    Array<{
      province: string;
      regencies: Array<{
        id: string;
        cityName: string;
        province: string;
        lat: number;
        lng: number;
        timezoneLabel: string;
        timezoneOffset: number;
        districts: Array<{
          id: string;
          regencyId: string;
          name: string;
          lat: number;
          lng: number;
        }>;
      }>;
    }>
  >([]);
  const [loadingDistricts, setLoadingDistricts] = useState(false);

  const selectedCityId = useMemo(() => {
    const found = INDONESIA_CITIES.find(
      (c) =>
        c.cityName.toLowerCase() === draft.location.cityName.toLowerCase() &&
        (!draft.location.province ||
          c.province.toLowerCase() === draft.location.province.toLowerCase())
    );
    return found ? found.id : '';
  }, [draft.location.cityName, draft.location.province]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    const q = cityQuery.trim();
    if (q) {
      params.set('q', q);
    } else if (selectedCityId) {
      params.set('regencyId', selectedCityId);
    }
    setLoadingDistricts(true);
    fetch(`/api/locations/districts?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then(
        (json: {
          success?: boolean;
          provinces?: typeof districtGroups;
        }) => {
          if (json.success && Array.isArray(json.provinces)) {
            setDistrictGroups(json.provinces);
          }
        }
      )
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDistricts(false);
      });
    return () => controller.abort();
  }, [isOpen, cityQuery, selectedCityId]);

  const flatDistrictOptions = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      lat: number;
      lng: number;
      cityName: string;
      province: string;
      timezoneLabel: string;
      timezoneOffset: number;
    }> = [];
    for (const prov of districtGroups) {
      for (const reg of prov.regencies) {
        for (const d of reg.districts) {
          list.push({
            id: d.id,
            name: d.name,
            lat: d.lat,
            lng: d.lng,
            cityName: reg.cityName,
            province: reg.province,
            timezoneLabel: reg.timezoneLabel,
            timezoneOffset: reg.timezoneOffset,
          });
        }
      }
    }
    return list;
  }, [districtGroups]);

  const selectedDistrictId = useMemo(() => {
    if (!draft.location.districtName) return '';
    const found = flatDistrictOptions.find(
      (d) =>
        d.name.toLowerCase() === draft.location.districtName?.toLowerCase() &&
        d.cityName.toLowerCase() === draft.location.cityName.toLowerCase()
    );
    return found ? found.id : '';
  }, [flatDistrictOptions, draft.location.districtName, draft.location.cityName]);

  if (!isOpen) return null;

  function applyAppearanceLiveAndPersist(
    updater: (prevAppearance: MosqueConfig['appearance']) => MosqueConfig['appearance'],
    debounceMs = 180
  ) {
    const prevDraft = latestDraftRef.current;
    const nextAppearance = updater(prevDraft.appearance);
    const nextDraft: MosqueConfig = {
      ...prevDraft,
      appearance: nextAppearance,
    };
    latestDraftRef.current = nextDraft;
    setDraft(nextDraft);
    onConfigSaved(nextDraft);

    if (themeSaveTimerRef.current !== null) {
      window.clearTimeout(themeSaveTimerRef.current);
    }
    const seq = ++themeSaveSeqRef.current;
    themeSaveTimerRef.current = window.setTimeout(async () => {
      themeSaveTimerRef.current = null;
      try {
        const res = await fetch('/api/config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-pin': adminPin,
          },
          body: JSON.stringify({ config: nextDraft }),
        });
        const json = (await res.json()) as {
          success?: boolean;
          config?: MosqueConfig;
          message?: string;
        };
        if (seq !== themeSaveSeqRef.current) return;
        if (!res.ok || !json.success || !json.config) {
          setNotice({
            type: 'error',
            text: json.message || 'Gagal menyimpan kustomisasi warna tema.',
          });
          return;
        }
        onConfigSaved(json.config);
      } catch {
        if (seq === themeSaveSeqRef.current) {
          setNotice({
            type: 'error',
            text: 'Koneksi ke server terganggu saat menyimpan warna tema.',
          });
        }
      }
    }, debounceMs);
  }

  async function saveDraftToServer(nextDraft: MosqueConfig = draft): Promise<boolean> {
    if (themeSaveTimerRef.current !== null) {
      window.clearTimeout(themeSaveTimerRef.current);
      themeSaveTimerRef.current = null;
    }
    themeSaveSeqRef.current += 1;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ config: nextDraft }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({
          type: 'error',
          text: json.message || 'Gagal menyimpan pengaturan.',
        });
        return false;
      }
      setDraft(structuredClone(json.config));
      onConfigSaved(json.config);
      setNotice({
        type: 'success',
        text: 'Perubahan tersimpan ke server dan langsung diterapkan ke layar TV.',
      });
      return true;
    } catch {
      setNotice({
        type: 'error',
        text: 'Koneksi ke server terganggu saat menyimpan pengaturan.',
      });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSyncKhgt() {
    setSyncing(true);
    setNotice(null);
    // Save location first so server syncs using latest coordinates
    const saved = await saveDraftToServer(draft);
    if (!saved) {
      setSyncing(false);
      return;
    }
    try {
      const res = await fetch('/api/khgt/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ date: formatLocalYmd(new Date()) }),
      });
      const json = (await res.json()) as KhgtBundleResponse;
      if (!res.ok || !json.success) {
        setNotice({
          type: 'error',
          text: json.errorMessage || 'Gagal sinkronisasi jadwal KHGT Muhammadiyah.',
        });
        return;
      }
      onKhgtSynced(json);
      setNotice({
        type: 'success',
        text: `Jadwal KHGT Muhammadiyah berhasil disinkronkan (${json.todayHijri.hijri_formatted}).`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Tidak dapat terhubung ke server untuk sinkronisasi KHGT.',
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleDownloadYearSchedule() {
    setDownloadingYear(true);
    setNotice(null);
    const saved = await saveDraftToServer(draft);
    if (!saved) {
      setDownloadingYear(false);
      return;
    }

    const targetYear = new Date().getFullYear();

    function applyOffsetHhmm(hhmm: string, offsetMin = 0): string {
      const parts = hhmm.split(':').map(Number);
      if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
        return hhmm;
      }
      const total = (((parts[0] * 60 + parts[1] + offsetMin) % 1440) + 1440) % 1440;
      const h = String(Math.floor(total / 60)).padStart(2, '0');
      const m = String(total % 60).padStart(2, '0');
      return `${h}:${m}`;
    }

    function escapeCsv(value: string): string {
      if (/[",\n\r]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    }

    try {
      const res = await fetch(`/api/khgt/year?year=${targetYear}`, {
        headers: {
          'x-admin-pin': adminPin,
        },
      });
      const json = (await res.json()) as {
        success?: boolean;
        year?: number;
        message?: string;
        schedules?: Array<{
          tanggal: string;
          jadwal: {
            imsak: string;
            shubuh: string;
            terbit: string;
            dhuha: string;
            dhuhur: string;
            ashar: string;
            magrib: string;
            isya: string;
          };
        }>;
      };

      if (!res.ok || !json.success || !Array.isArray(json.schedules) || json.schedules.length === 0) {
        setNotice({
          type: 'error',
          text: json.message || 'Gagal mengunduh jadwal shalat 1 tahun dari API KHGT.',
        });
        return;
      }

      const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jum'at", 'Sabtu'];
      const adj = draft.adjustments;
      const locationParts = [
        draft.location.districtName,
        draft.location.cityName,
        draft.location.province,
      ].filter(Boolean);

      const lines: string[] = [
        `${escapeCsv('Jadwal Shalat KHGT Muhammadiyah')},${escapeCsv(`Tahun ${json.year || targetYear}`)}`,
        `${escapeCsv('Masjid/Mushola')},${escapeCsv(draft.mosque.name)}`,
        `${escapeCsv('Lokasi')},${escapeCsv(locationParts.join(', '))}`,
        `${escapeCsv('Koordinat')},${escapeCsv(`${draft.location.lat}, ${draft.location.lng} (${draft.location.timezoneLabel})`)}`,
        '',
        'Tanggal,Hari,Imsak,Subuh,Syuruq,Dhuha,Dzuhur,Ashar,Maghrib,Isya',
      ];

      for (const item of json.schedules) {
        const [y, m, d] = item.tanggal.split('-').map(Number);
        const dateObj = new Date(y, (m || 1) - 1, d || 1);
        const dayLabel = Number.isNaN(dateObj.getTime()) ? '-' : dayNames[dateObj.getDay()];
        const j = item.jadwal;
        lines.push(
          [
            item.tanggal,
            dayLabel,
            applyOffsetHhmm(j.imsak, adj.imsak || 0),
            applyOffsetHhmm(j.shubuh, adj.shubuh || 0),
            applyOffsetHhmm(j.terbit, adj.terbit || 0),
            applyOffsetHhmm(j.dhuha, adj.dhuha || 0),
            applyOffsetHhmm(j.dhuhur, adj.dhuhur || 0),
            applyOffsetHhmm(j.ashar, adj.ashar || 0),
            applyOffsetHhmm(j.magrib, adj.magrib || 0),
            applyOffsetHhmm(j.isya, adj.isya || 0),
          ].join(',')
        );
      }

      const csvContent = `\uFEFF${lines.join('\r\n')}`;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const blobUrl = URL.createObjectURL(blob);
      const citySlug = (draft.location.cityName || 'lokasi')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `jadwal-shalat-khgt-${citySlug}-${json.year || targetYear}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

      setNotice({
        type: 'success',
        text: `Jadwal shalat KHGT tahun ${json.year || targetYear} (${json.schedules.length} hari) berhasil diunduh.`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Tidak dapat terhubung ke server untuk mengunduh jadwal 1 tahun.',
      });
    } finally {
      setDownloadingYear(false);
    }
  }

  async function handleDownloadRamadhanSchedule() {
    setDownloadingRamadhan(true);
    setNotice(null);
    const saved = await saveDraftToServer(draft);
    if (!saved) {
      setDownloadingRamadhan(false);
      return;
    }

    function applyOffsetHhmm(hhmm: string, offsetMin = 0): string {
      const parts = hhmm.split(':').map(Number);
      if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
        return hhmm;
      }
      const total = (((parts[0] * 60 + parts[1] + offsetMin) % 1440) + 1440) % 1440;
      const h = String(Math.floor(total / 60)).padStart(2, '0');
      const m = String(total % 60).padStart(2, '0');
      return `${h}:${m}`;
    }

    function escapeCsv(value: string): string {
      if (/[",\n\r]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    }

    try {
      const res = await fetch('/api/khgt/ramadhan', {
        headers: {
          'x-admin-pin': adminPin,
        },
      });
      const json = (await res.json()) as {
        success?: boolean;
        hijriYear?: number;
        startDate?: string;
        endDate?: string;
        message?: string;
        calendarDays?: Array<{ hijriDay: number; tanggal: string; pasaran?: string }>;
        schedules?: Array<{
          tanggal: string;
          jadwal: {
            imsak: string;
            shubuh: string;
            terbit: string;
            dhuha: string;
            dhuhur: string;
            ashar: string;
            magrib: string;
            isya: string;
          };
        }>;
      };

      if (!res.ok || !json.success || !Array.isArray(json.schedules) || json.schedules.length === 0) {
        setNotice({
          type: 'error',
          text: json.message || 'Gagal mengunduh jadwal Ramadhan dari API KHGT.',
        });
        return;
      }

      const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', "Jum'at", 'Sabtu'];
      const adj = draft.adjustments;
      const locationParts = [
        draft.location.districtName,
        draft.location.cityName,
        draft.location.province,
      ].filter(Boolean);

      const hijriByDate = new Map(
        (json.calendarDays || []).map((d) => [d.tanggal, d.hijriDay])
      );

      const hijriYear = json.hijriYear || 1448;
      const lines: string[] = [
        `${escapeCsv(`Jadwal Imsakiyah Ramadhan ${hijriYear} H KHGT Muhammadiyah`)},${escapeCsv(`${json.startDate || ''} s.d. ${json.endDate || ''}`)}`,
        `${escapeCsv('Masjid/Mushola')},${escapeCsv(draft.mosque.name)}`,
        `${escapeCsv('Lokasi')},${escapeCsv(locationParts.join(', '))}`,
        `${escapeCsv('Koordinat')},${escapeCsv(`${draft.location.lat}, ${draft.location.lng} (${draft.location.timezoneLabel})`)}`,
        '',
        'Ramadhan Ke,Tanggal,Hari,Imsak,Subuh,Syuruq,Dhuha,Dzuhur,Ashar,Maghrib,Isya',
      ];

      json.schedules.forEach((item, idx) => {
        const [y, m, d] = item.tanggal.split('-').map(Number);
        const dateObj = new Date(y, (m || 1) - 1, d || 1);
        const dayLabel = Number.isNaN(dateObj.getTime()) ? '-' : dayNames[dateObj.getDay()];
        const ramadhanDay = hijriByDate.get(item.tanggal) ?? idx + 1;
        const j = item.jadwal;
        lines.push(
          [
            `${ramadhanDay} Ramadhan ${hijriYear}`,
            item.tanggal,
            dayLabel,
            applyOffsetHhmm(j.imsak, adj.imsak || 0),
            applyOffsetHhmm(j.shubuh, adj.shubuh || 0),
            applyOffsetHhmm(j.terbit, adj.terbit || 0),
            applyOffsetHhmm(j.dhuha, adj.dhuha || 0),
            applyOffsetHhmm(j.dhuhur, adj.dhuhur || 0),
            applyOffsetHhmm(j.ashar, adj.ashar || 0),
            applyOffsetHhmm(j.magrib, adj.magrib || 0),
            applyOffsetHhmm(j.isya, adj.isya || 0),
          ].join(',')
        );
      });

      const csvContent = `\uFEFF${lines.join('\r\n')}`;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const blobUrl = URL.createObjectURL(blob);
      const citySlug = (draft.location.cityName || 'lokasi')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `jadwal-imsakiyah-ramadhan-${hijriYear}h-${citySlug}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

      setNotice({
        type: 'success',
        text: `Jadwal Ramadhan ${hijriYear} H (${json.schedules.length} hari) berhasil diunduh.`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Tidak dapat terhubung ke server untuk mengunduh jadwal Ramadhan.',
      });
    } finally {
      setDownloadingRamadhan(false);
    }
  }

  function handleDetectGps() {
    if (!navigator.geolocation) {
      setNotice({ type: 'error', text: 'Browser tidak mendukung deteksi koordinat GPS.' });
      return;
    }
    setDetectingGps(true);
    setNotice(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lng = Number(pos.coords.longitude.toFixed(4));
        try {
          const res = await fetch(
            `/api/locations/nearest?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
          );
          const json = (await res.json()) as {
            success?: boolean;
            distanceKm?: number;
            district?: { id: string; name: string; lat: number; lng: number };
            regency?: {
              id: string;
              cityName: string;
              province: string;
              timezoneLabel: string;
              timezoneOffset: number;
            };
          };

          setCityQuery('');
          if (res.ok && json.success && json.district && json.regency) {
            const regency = json.regency;
            const district = json.district;
            setDraft((prev) => ({
              ...prev,
              location: {
                cityName: regency.cityName,
                province: regency.province,
                districtName: district.name,
                villageName: undefined,
                lat,
                lng,
                timezoneLabel: regency.timezoneLabel,
                timezoneOffset: regency.timezoneOffset,
              },
            }));
            setNotice({
              type: 'success',
              text: `GPS terdeteksi di ${district.name}, ${regency.cityName} (${regency.province}). Klik Simpan Perubahan atau Sinkronisasi KHGT untuk memperbarui jadwal.`,
            });
          } else {
            setDraft((prev) => ({
              ...prev,
              location: {
                ...prev.location,
                lat,
                lng,
              },
            }));
            setNotice({
              type: 'success',
              text: 'Koordinat GPS terdeteksi. Klik Simpan & Sinkronisasi KHGT untuk memperbarui jadwal.',
            });
          }
        } catch {
          setDraft((prev) => ({
            ...prev,
            location: {
              ...prev.location,
              lat,
              lng,
            },
          }));
          setNotice({
            type: 'success',
            text: 'Koordinat GPS terdeteksi, namun gagal mencocokkan kecamatan otomatis.',
          });
        } finally {
          setDetectingGps(false);
        }
      },
      () => {
        setDetectingGps(false);
        setNotice({
          type: 'error',
          text: 'Izin lokasi GPS ditolak atau tidak tersedia.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleUploadBackgroundMedia(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const extMatch = /\.([a-z0-9]+)$/i.exec(file.name);
    const fileExt = (extMatch?.[1] || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();

    const videoExts = ['mp4', 'webm', 'mov', 'ogg'];
    const isVideo =
      mime.startsWith('video/') || videoExts.includes(fileExt);
    const isImage =
      mime === 'image/png' ||
      mime === 'image/jpeg' ||
      mime === 'image/webp' ||
      ['png', 'jpg', 'jpeg', 'webp'].includes(fileExt);

    if (!isVideo && !isImage) {
      setNotice({
        type: 'error',
        text: 'Format file tidak didukung. Gunakan gambar (PNG/JPG/WebP) atau video (MP4/WebM/MOV).',
      });
      e.target.value = '';
      return;
    }

    const label = uploadLabel.trim() || file.name.replace(/\.[^/.]+$/, '');

    if (isVideo) {
      if (file.size > 50 * 1024 * 1024) {
        setNotice({ type: 'error', text: 'Ukuran video maksimal 50 MB.' });
        e.target.value = '';
        return;
      }
      const inferredExt = mime.includes('webm')
        ? 'webm'
        : mime.includes('quicktime')
          ? 'mov'
          : mime.includes('ogg')
            ? 'ogg'
            : mime.includes('mp4')
              ? 'mp4'
              : videoExts.includes(fileExt)
                ? fileExt
                : '';

      if (!inferredExt) {
        setNotice({
          type: 'error',
          text: 'Format video tidak didukung. Gunakan file MP4, WebM, atau MOV.',
        });
        e.target.value = '';
        return;
      }

      setUploadingBg(true);
      setNotice(null);
      try {
        const params = new URLSearchParams({
          label,
          ext: inferredExt,
        });
        const res = await fetch(`/api/backgrounds/video?${params.toString()}`, {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'x-admin-pin': adminPin,
          },
          body: file,
        });
        const json = (await res.json()) as {
          success?: boolean;
          config?: MosqueConfig;
          message?: string;
        };
        if (!res.ok || !json.success || !json.config) {
          setNotice({ type: 'error', text: json.message || 'Gagal mengunggah video latar.' });
          return;
        }
        setDraft((prev) => ({
          ...prev,
          appearance: {
            ...prev.appearance,
            backgrounds: json.config!.appearance.backgrounds,
          },
        }));
        onConfigSaved(json.config);
        setUploadLabel('');
        setNotice({ type: 'success', text: 'Video latar berhasil diunggah ke server.' });
      } catch {
        setNotice({ type: 'error', text: 'Terjadi kesalahan saat mengunggah video.' });
      } finally {
        setUploadingBg(false);
        e.target.value = '';
      }
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Ukuran gambar maksimal 8 MB.' });
      e.target.value = '';
      return;
    }
    setUploadingBg(true);
    setNotice(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/backgrounds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ label, dataUrl }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal mengunggah gambar.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        appearance: {
          ...prev.appearance,
          backgrounds: json.config!.appearance.backgrounds,
        },
      }));
      onConfigSaved(json.config);
      setUploadLabel('');
      setNotice({ type: 'success', text: 'Gambar latar berhasil diunggah ke server.' });
    } catch {
      setNotice({ type: 'error', text: 'Terjadi kesalahan saat mengunggah gambar.' });
    } finally {
      setUploadingBg(false);
      e.target.value = '';
    }
  }

  async function handleDeleteBackground(id: string) {
    setNotice(null);
    try {
      const res = await fetch(`/api/backgrounds/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-admin-pin': adminPin },
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal menghapus media latar.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        appearance: {
          ...prev.appearance,
          backgrounds: json.config!.appearance.backgrounds,
        },
      }));
      onConfigSaved(json.config);
      setNotice({ type: 'success', text: 'Media latar berhasil dihapus.' });
    } catch {
      setNotice({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  }

  async function handleUploadLogo(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Ukuran file logo maksimal 2 MB.' });
      e.target.value = '';
      return;
    }
    setUploadingLogo(true);
    setNotice(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file logo'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/logo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        logoUrl?: string;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal mengunggah logo masjid.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        mosque: {
          ...prev.mosque,
          logoUrl: json.config!.mosque.logoUrl,
          showLogo: true,
        },
      }));
      onConfigSaved(json.config);
      setNotice({ type: 'success', text: 'Logo masjid berhasil diunggah dan ditampilkan di layar TV.' });
    } catch {
      setNotice({ type: 'error', text: 'Terjadi kesalahan saat mengunggah logo.' });
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  }

  async function handleResetLogo() {
    setNotice(null);
    try {
      const res = await fetch('/api/logo', {
        method: 'DELETE',
        headers: { 'x-admin-pin': adminPin },
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal mengatur ulang logo.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        mosque: { ...prev.mosque, logoUrl: 'builtin:emblem', showLogo: true },
      }));
      onConfigSaved(json.config);
      setNotice({ type: 'success', text: 'Logo dikembalikan ke lambang masjid bawaan.' });
    } catch {
      setNotice({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  }

  async function handleUploadSound(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Ukuran file audio maksimal 6 MB.' });
      e.target.value = '';
      return;
    }
    setUploadingSound(true);
    setNotice(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file audio'));
        reader.readAsDataURL(file);
      });
      const label = soundUploadLabel.trim() || file.name.replace(/\.[^/.]+$/, '');
      const res = await fetch('/api/sounds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ label, dataUrl }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal mengunggah file audio.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        automation: {
          ...prev.automation,
          customSounds: json.config!.automation.customSounds,
        },
      }));
      onConfigSaved(json.config);
      setSoundUploadLabel('');
      setNotice({ type: 'success', text: 'Suara penanda kustom berhasil diunggah ke server.' });
    } catch {
      setNotice({ type: 'error', text: 'Terjadi kesalahan saat mengunggah file audio.' });
    } finally {
      setUploadingSound(false);
      e.target.value = '';
    }
  }

  async function handleDeleteSound(id: string) {
    setNotice(null);
    stopActiveAlertSound();
    try {
      const res = await fetch(`/api/sounds/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-admin-pin': adminPin },
      });
      const json = (await res.json()) as {
        success?: boolean;
        config?: MosqueConfig;
        message?: string;
      };
      if (!res.ok || !json.success || !json.config) {
        setNotice({ type: 'error', text: json.message || 'Gagal menghapus file audio.' });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        automation: {
          ...prev.automation,
          adzanSoundId:
            prev.automation.adzanSoundId === id
              ? 'preset:alarm-adzan'
              : prev.automation.adzanSoundId,
          syuruqSoundId:
            prev.automation.syuruqSoundId === id
              ? 'preset:alarm-syuruq'
              : prev.automation.syuruqSoundId,
          iqamahSoundId:
            prev.automation.iqamahSoundId === id
              ? 'preset:alarm-iqamah'
              : prev.automation.iqamahSoundId,
          customSounds: json.config!.automation.customSounds,
        },
      }));
      onConfigSaved(json.config);
      setNotice({ type: 'success', text: 'Suara penanda kustom berhasil dihapus.' });
    } catch {
      setNotice({ type: 'error', text: 'Gagal menghubungi server.' });
    }
  }

  async function handleChangePin() {
    if (!/^\d{4,8}$/.test(newPin)) {
      setNotice({ type: 'error', text: 'PIN baru harus 4 hingga 8 digit angka.' });
      return;
    }
    if (newPin !== confirmPin) {
      setNotice({ type: 'error', text: 'Konfirmasi PIN baru tidak cocok.' });
      return;
    }
    setChangingPin(true);
    setNotice(null);
    try {
      const res = await fetch('/api/auth/change-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': adminPin,
        },
        body: JSON.stringify({ newPin }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        setNotice({ type: 'error', text: json.message || 'Gagal mengganti PIN.' });
        return;
      }
      onConfigSaved(draft, newPin);
      setNewPin('');
      setConfirmPin('');
      setNotice({ type: 'success', text: 'PIN Admin berhasil diperbarui.' });
    } catch {
      setNotice({ type: 'error', text: 'Gagal menghubungi server.' });
    } finally {
      setChangingPin(false);
    }
  }

  function addFridayOfficer() {
    const todayStr = formatLocalYmd(new Date());
    const sorted = [...draft.fridayRoster].sort((a, b) => a.date.localeCompare(b.date));
    const latestStr = sorted[sorted.length - 1]?.date || '';
    const baseStr = latestStr >= todayStr ? latestStr : todayStr;
    const [y, m, d] = baseStr.split('-').map(Number);
    const nextDate = new Date(y, m - 1, d);
    if (latestStr >= todayStr) {
      nextDate.setDate(nextDate.getDate() + 7);
    }
    while (nextDate.getDay() !== 5) {
      nextDate.setDate(nextDate.getDate() + 1);
    }
    const newItem: FridayOfficerItem = {
      id: `fri-${Date.now()}`,
      date: formatLocalYmd(nextDate),
      khatib: 'Ustadz ...',
      imam: 'Ustadz ...',
      muadzin: 'Sdr. ...',
    };
    setDraft((prev) => {
      const nextRoster = [...prev.fridayRoster, newItem];
      setFridayPage(Math.max(0, Math.ceil(nextRoster.length / 4) - 1));
      return {
        ...prev,
        fridayRoster: nextRoster,
      };
    });
  }

  function formatWeekdayLabelId(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    if (!y || !m || !d) return '';
    const dt = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('id-ID', { weekday: 'long' })
      .format(dt)
      .replace(/\bMinggu\b/g, 'Ahad')
      .replace(/\bJumat\b/g, "Jum'at");
  }

  function addSundaySyuruq() {
    const todayStr = formatLocalYmd(new Date());
    const currentRoster = draft.sundaySyuruqRoster || [];
    const sorted = [...currentRoster].sort((a, b) => a.date.localeCompare(b.date));
    const latestStr = sorted[sorted.length - 1]?.date || '';
    let nextDate: Date;
    if (latestStr && latestStr >= todayStr) {
      const [y, m, d] = latestStr.split('-').map(Number);
      nextDate = new Date(y, m - 1, d);
      nextDate.setDate(nextDate.getDate() + 7);
    } else {
      nextDate = new Date();
    }
    const existingSet = new Set(currentRoster.map((r) => r.date));
    while (existingSet.has(formatLocalYmd(nextDate))) {
      nextDate.setDate(nextDate.getDate() + 1);
    }
    const newItem: SundaySyuruqItem = {
      id: `sun-${Date.now()}`,
      date: formatLocalYmd(nextDate),
      studyType: 'Kajian Syuruq',
      speaker: 'Ustadz ...',
      topic: 'Tema Kajian',
    };
    setDraft((prev) => {
      const nextRoster = [...(prev.sundaySyuruqRoster || []), newItem];
      setKajianPage(Math.max(0, Math.ceil(nextRoster.length / 4) - 1));
      return {
        ...prev,
        sundaySyuruqRoster: nextRoster,
      };
    });
  }

  async function handleFridaySpreadsheetUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const imported = await parseFridayRosterSpreadsheet(file);
      const dedupedMap = new Map<string, FridayOfficerItem>();
      for (const row of imported) {
        dedupedMap.set(row.date, row);
      }
      const sorted = Array.from(dedupedMap.values()).sort((a, b) =>
        a.date.localeCompare(b.date)
      );
      const nextDraft: MosqueConfig = {
        ...latestDraftRef.current,
        fridayRoster: sorted,
      };
      latestDraftRef.current = nextDraft;
      setDraft(nextDraft);
      setFridayPage(0);
      const saved = await saveDraftToServer(nextDraft);
      if (saved) {
        setNotice({
          type: 'success',
          text: `Berhasil mengunggah ${sorted.length} jadwal Petugas Jum'at, tersimpan ke server dan langsung diterapkan ke layar TV.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file spreadsheet.',
      });
    }
  }

  async function handleKajianSpreadsheetUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const imported = await parseKajianRosterSpreadsheet(file);
      const dedupedMap = new Map<string, SundaySyuruqItem>();
      for (const row of imported) {
        dedupedMap.set(row.date, row);
      }
      const sorted = Array.from(dedupedMap.values()).sort((a, b) =>
        a.date.localeCompare(b.date)
      );
      const nextDraft: MosqueConfig = {
        ...latestDraftRef.current,
        sundaySyuruqRoster: sorted,
      };
      latestDraftRef.current = nextDraft;
      setDraft(nextDraft);
      setKajianPage(0);
      const saved = await saveDraftToServer(nextDraft);
      if (saved) {
        setNotice({
          type: 'success',
          text: `Berhasil mengunggah ${sorted.length} jadwal kajian, tersimpan ke server dan langsung diterapkan ke layar TV.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file spreadsheet.',
      });
    }
  }

  function addInfoSlide() {
    const newSlide: InfoSlideItem = {
      id: `slide-${Date.now()}`,
      category: 'Pengumuman Masjid',
      title: 'Judul Informasi Baru',
      body: 'Tuliskan rincian pengumuman atau jadwal kajian masjid di sini.',
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      infoSlides: [...prev.infoSlides, newSlide],
    }));
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Building2 }> = [
    { id: 'identity', label: 'Identitas', icon: Building2 },
    { id: 'appearance', label: 'Tema & Latar Layar', icon: Palette },
    { id: 'automation', label: 'Otomasi Shalat', icon: Clock },
    { id: 'friday', label: "Petugas Jum'at & Kajian", icon: CalendarDays },
    { id: 'content', label: 'Info, Kas & Ticker', icon: Megaphone },
    { id: 'security', label: 'PIN & Simulasi TV', icon: Shield },
    { id: 'about', label: 'Tentang', icon: Info },
  ];

  const activeTheme = resolveThemeTokens(
    draft.appearance.themeId,
    draft.appearance.customThemeColors
  );
  const themeVars = {
    '--bp-canvas': activeTheme.canvasBg,
    '--bp-surface': activeTheme.surfaceBg,
    '--bp-input-bg': activeTheme.isLight
      ? 'rgba(255, 255, 255, 0.85)'
      : 'rgba(0, 0, 0, 0.35)',
    '--bp-border': activeTheme.borderColor,
    '--bp-text': activeTheme.textPrimary,
    '--bp-text-secondary': activeTheme.textSecondary,
    '--bp-text-muted': activeTheme.textMuted,
    '--bp-accent': activeTheme.accent,
    '--bp-accent-on': activeTheme.accentTextOn,
    '--bp-accent-soft': activeTheme.accentSoftBg,
  } as CSSProperties;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Back Panel Pengaturan Jam Masjid"
    >
      <div
        style={themeVars}
        className="bp-themed w-full max-w-6xl h-[90vh] rounded-2xl bg-slate-950 border border-slate-800 text-slate-100 flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-800 bg-slate-900/70 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-white truncate">
              Back Panel Takmir · {draft.mosque.name}
            </h2>
            <p className="text-xs text-slate-400">
              Sumber Jadwal: api-khgt.muhammadiyah.or.id · Penyimpanan Server Aktif
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveDraftToServer()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs sm:text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs sm:text-sm font-medium text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Tutup</span>
            </button>
          </div>
        </header>

        {/* Feedback Banner */}
        {notice && (
          <div
            className={`px-6 py-2.5 text-xs sm:text-sm font-medium border-b shrink-0 ${
              notice.type === 'success'
                ? 'bg-emerald-950/60 border-emerald-800/60 text-emerald-300'
                : 'bg-red-950/60 border-red-800/60 text-red-300'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Body Layout: Left Sidebar + Right Content */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/40 p-3 flex md:flex-col gap-1 overflow-x-auto shrink-0">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                    isActive
                      ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="flex-1 min-h-0 overflow-y-auto p-6 panel-scroll space-y-6">
            {/* TAB 1: IDENTITY & KHGT LOCATION */}
            {activeTab === 'identity' && (
              <div className="space-y-6 max-w-4xl">
                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Identitas Masjid
                  </h3>
                  {(() => {
                    const logoSizePx = Math.min(
                      180,
                      Math.max(40, Math.round(draft.mosque.logoSizePx ?? 96))
                    );
                    const logoAlign: LogoAlignment = draft.mosque.logoAlign || 'left';
                    const isLogoVisible =
                      draft.mosque.showLogo !== false && draft.mosque.logoUrl !== 'none';
                    const previewPx = Math.round(logoSizePx * 0.5);

                    const updateLogoAlign = (nextAlign: LogoAlignment) => {
                      setDraft((p) => ({
                        ...p,
                        mosque: { ...p.mosque, logoAlign: nextAlign },
                      }));
                    };

                    const updateLogoSize = (nextSize: number) => {
                      const clamped = Math.min(180, Math.max(40, Math.round(nextSize)));
                      setDraft((p) => ({
                        ...p,
                        mosque: { ...p.mosque, logoSizePx: clamped },
                      }));
                    };

                    const toggleLogoHidden = (hide: boolean) => {
                      setDraft((p) => ({
                        ...p,
                        mosque: {
                          ...p.mosque,
                          logoUrl:
                            !hide && p.mosque.logoUrl === 'none'
                              ? 'builtin:emblem'
                              : p.mosque.logoUrl,
                          showLogo: !hide,
                        },
                      }));
                    };

                    return (
                      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-4">
                            <div
                              className={`w-24 h-24 rounded-lg border border-slate-700 bg-slate-950 flex items-center p-1.5 shrink-0 overflow-hidden ${
                                !isLogoVisible
                                  ? 'justify-center'
                                  : logoAlign === 'center'
                                    ? 'justify-center'
                                    : logoAlign === 'right'
                                      ? 'justify-end'
                                      : 'justify-start'
                              }`}
                            >
                              {!isLogoVisible ? (
                                <div className="flex flex-col items-center gap-1 text-slate-500">
                                  <EyeOff className="w-5 h-5" />
                                  <span className="text-[10px]">Tersembunyi</span>
                                </div>
                              ) : (
                                <div
                                  className="flex items-center justify-center shrink-0"
                                  style={{ width: `${previewPx}px`, height: `${previewPx}px` }}
                                >
                                  <MosqueLogoMark
                                    logoUrl={draft.mosque.logoUrl}
                                    alt="Pratinjau Logo Masjid"
                                    accentColor={activeTheme.accent}
                                    className="w-full h-full"
                                  />
                                </div>
                              )}
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-white">
                                Logo Masjid
                              </div>
                              <p className="text-xs text-slate-400 mt-0.5">
                                Unggah logo PNG, JPG, WebP, atau SVG (maks. 2 MB), atur ukuran, atau sembunyikan di layar TV.
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{uploadingLogo ? 'Mengunggah...' : 'Unggah Logo'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                disabled={uploadingLogo}
                                onChange={(e) => void handleUploadLogo(e)}
                                className="hidden"
                              />
                            </label>
                            {draft.mosque.logoUrl !== 'builtin:emblem' && (
                              <button
                                type="button"
                                onClick={() => void handleResetLogo()}
                                className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
                              >
                                Logo Bawaan
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleLogoHidden(isLogoVisible)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-300 cursor-pointer"
                            >
                              {isLogoVisible ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>Sembunyikan Logo</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                                  <span>Tampilkan Logo</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-64">
                            <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                              Ukuran Logo:
                            </span>
                            <button
                              type="button"
                              disabled={logoSizePx <= 40}
                              onClick={() => updateLogoSize(logoSizePx - 8)}
                              title="Perkecil logo"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-200 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                              <span>Perkecil</span>
                            </button>
                            <input
                              type="range"
                              min={40}
                              max={180}
                              step={4}
                              value={logoSizePx}
                              onChange={(e) => updateLogoSize(Number(e.target.value))}
                              aria-label="Ukuran logo masjid dalam piksel"
                              className="flex-1 min-w-28 accent-emerald-500 cursor-pointer"
                            />
                            <button
                              type="button"
                              disabled={logoSizePx >= 180}
                              onClick={() => updateLogoSize(logoSizePx + 8)}
                              title="Perbesar logo"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-200 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Perbesar</span>
                            </button>
                            <span className="font-mono-tabular text-xs font-semibold text-emerald-300 w-12 text-right">
                              {logoSizePx} px
                            </span>
                            {logoSizePx !== 96 && (
                              <button
                                type="button"
                                onClick={() => updateLogoSize(96)}
                                title="Kembalikan ukuran default (96 px)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 hover:bg-slate-800 text-[11px] text-slate-300 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Default</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2.5">
                          <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                            Tata Letak Logo:
                          </span>
                          <div className="inline-flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'left', label: 'Rata Kiri', icon: AlignLeft },
                                { id: 'center', label: 'Tengah', icon: AlignCenter },
                                { id: 'right', label: 'Rata Kanan', icon: AlignRight },
                              ] as const
                            ).map(({ id, label, icon: AlignIcon }) => {
                              const active = logoAlign === id;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => updateLogoAlign(id)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500'
                                      : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                                  }`}
                                >
                                  <AlignIcon className="w-3.5 h-3.5" />
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Nama Masjid / Musholla
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={draft.mosque.showName === false}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                mosque: { ...p.mosque, showName: !e.target.checked },
                              }))
                            }
                            className="accent-emerald-500"
                          />
                          <span>Sembunyikan</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={draft.mosque.name}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            mosque: { ...p.mosque, name: e.target.value },
                          }))
                        }
                        className={`w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 ${
                          draft.mosque.showName === false ? 'opacity-55' : ''
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Lembaga / Subjudul
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={draft.mosque.showSubtitle === false}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                mosque: { ...p.mosque, showSubtitle: !e.target.checked },
                              }))
                            }
                            className="accent-emerald-500"
                          />
                          <span>Sembunyikan</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={draft.mosque.subtitle}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            mosque: { ...p.mosque, subtitle: e.target.value },
                          }))
                        }
                        className={`w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 ${
                          draft.mosque.showSubtitle === false ? 'opacity-55' : ''
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-medium text-slate-400">
                          Alamat
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={draft.mosque.showAddress === false}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                mosque: { ...p.mosque, showAddress: !e.target.checked },
                              }))
                            }
                            className="accent-emerald-500"
                          />
                          <span>Sembunyikan</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={draft.mosque.address}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            mosque: { ...p.mosque, address: e.target.value },
                          }))
                        }
                        className={`w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 ${
                          draft.mosque.showAddress === false ? 'opacity-55' : ''
                        }`}
                      />
                    </div>
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Sinkronisasi API KHGT Muhammadiyah
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Status API: {khgtBundle?.source.toUpperCase() || 'MEMUAT'} · Terakhir
                        sinkron:{' '}
                        {khgtBundle?.lastSyncedAt
                          ? new Date(khgtBundle.lastSyncedAt).toLocaleString('id-ID')
                          : '-'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={detectingGps}
                        onClick={handleDetectGps}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        <Navigation
                          className={`w-3.5 h-3.5 text-emerald-400 ${detectingGps ? 'animate-pulse' : ''}`}
                        />
                        <span>{detectingGps ? 'Mendeteksi GPS...' : 'Deteksi GPS'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleSyncKhgt()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs font-semibold text-emerald-300 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                        <span>{syncing ? 'Menyinkronkan...' : 'Sinkronisasi KHGT'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick City & District Picker Grouped by Province & Regency */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1.5">
                          Cari Kota / Kabupaten / Kecamatan Indonesia
                        </label>
                        <input
                          type="text"
                          placeholder="Ketik nama kecamatan, kota, kabupaten, atau provinsi..."
                          value={cityQuery}
                          onChange={(e) => setCityQuery(e.target.value)}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">
                          Kabupaten / Kota
                        </label>
                        <select
                          value={
                            filteredCities.some((c) => c.id === selectedCityId)
                              ? selectedCityId
                              : ''
                          }
                          onChange={(e) => {
                            const found = INDONESIA_CITIES.find((c) => c.id === e.target.value);
                            if (found) {
                              setDraft((p) => ({
                                ...p,
                                location: {
                                  cityName: found.cityName,
                                  province: found.province,
                                  districtName: undefined,
                                  villageName: undefined,
                                  lat: found.lat,
                                  lng: found.lng,
                                  timezoneLabel: found.timezoneLabel,
                                  timezoneOffset: found.timezoneOffset,
                                },
                              }));
                            }
                          }}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                        >
                          <option value="" disabled>
                            Pilih Kota / Kabupaten ({filteredCities.length} wilayah · {groupedCities.length} provinsi)...
                          </option>
                          {groupedCities.map((group) => (
                            <optgroup key={group.province} label={group.province}>
                              {group.cities.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.cityName}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-400 mb-1">
                          Kecamatan
                        </label>
                        <select
                          value={selectedDistrictId}
                          onChange={(e) => {
                            const found = flatDistrictOptions.find(
                              (d) => d.id === e.target.value
                            );
                            if (found) {
                              setDraft((p) => ({
                                ...p,
                                location: {
                                  cityName: found.cityName,
                                  province: found.province,
                                  districtName: found.name,
                                  villageName: undefined,
                                  lat: found.lat,
                                  lng: found.lng,
                                  timezoneLabel: found.timezoneLabel,
                                  timezoneOffset: found.timezoneOffset,
                                },
                              }));
                            }
                          }}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                        >
                          <option value="" disabled>
                            {loadingDistricts
                              ? 'Memuat daftar kecamatan...'
                              : `Pilih Kecamatan (${flatDistrictOptions.length} kecamatan)...`}
                          </option>
                          {districtGroups.map((prov) =>
                            prov.regencies.map((reg) => (
                              <optgroup
                                key={`${prov.province}-${reg.id}`}
                                label={`${prov.province} — ${reg.cityName}`}
                              >
                                {reg.districts.map((dist) => (
                                  <option key={dist.id} value={dist.id}>
                                    {dist.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))
                          )}
                        </select>
                      </div>

                      <p className="text-[11px] text-slate-400">
                        Terpilih:{' '}
                        <span className="text-emerald-300 font-medium">
                          {[
                            draft.location.districtName,
                            draft.location.cityName,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                        {draft.location.province ? ` — ${draft.location.province}` : ''}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Lintang (Latitude)
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={draft.location.lat}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              location: { ...p.location, lat: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Bujur (Longitude)
                        </label>
                        <input
                          type="number"
                          step="0.0001"
                          value={draft.location.lng}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              location: { ...p.location, lng: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs font-medium text-slate-400 mb-1">
                          Zona Waktu
                        </label>
                        <select
                          value={draft.location.timezoneLabel}
                          onChange={(e) => {
                            const tz = e.target.value;
                            const offset = tz === 'WITA' ? 8 : tz === 'WIT' ? 9 : 7;
                            setDraft((p) => ({
                              ...p,
                              location: {
                                ...p.location,
                                timezoneLabel: tz,
                                timezoneOffset: offset,
                              },
                            }));
                          }}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                        >
                          <option value="WIB">WIB (UTC+7)</option>
                          <option value="WITA">WITA (UTC+8)</option>
                          <option value="WIT">WIT (UTC+9)</option>
                        </select>
                      </div>
                      <div className="col-span-2 pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={downloadingYear}
                          onClick={() => void handleDownloadYearSchedule()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 disabled:opacity-50 text-xs font-semibold text-sky-300 cursor-pointer"
                        >
                          <Download
                            className={`w-3.5 h-3.5 ${downloadingYear ? 'animate-bounce' : ''}`}
                          />
                          <span>
                            {downloadingYear ? 'Mengunduh 1 Tahun...' : 'Unduh Jadwal 1 Tahun'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={downloadingRamadhan}
                          onClick={() => void handleDownloadRamadhanSchedule()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600/20 border border-amber-500/40 hover:bg-amber-600/30 disabled:opacity-50 text-xs font-semibold text-amber-300 cursor-pointer"
                        >
                          <Download
                            className={`w-3.5 h-3.5 ${downloadingRamadhan ? 'animate-bounce' : ''}`}
                          />
                          <span>
                            {downloadingRamadhan
                              ? 'Mengunduh Ramadhan...'
                              : 'Unduh Jadwal Ramadhan'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-3">
                  <h3 className="font-display text-base font-bold text-white">
                    Koreksi Waktu Shalat Lokal (± Menit)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Biarkan 0 untuk mengikuti hasil hisab KHGT Muhammadiyah secara murni.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {(
                      [
                        ['imsak', 'Imsak'],
                        ['shubuh', 'Subuh'],
                        ['terbit', 'Syuruq'],
                        ['dhuhur', 'Dzuhur'],
                        ['ashar', 'Ashar'],
                        ['magrib', 'Maghrib'],
                        ['isya', 'Isya'],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key} className="rounded-lg bg-slate-900 border border-slate-800 p-3">
                        <label className="block text-xs text-slate-400 mb-1">{label}</label>
                        <input
                          type="number"
                          min={-30}
                          max={30}
                          value={draft.adjustments[key]}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              adjustments: {
                                ...p.adjustments,
                                [key]: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-sm font-mono-tabular text-white"
                        />
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: THEME & BACKGROUNDS */}
            {activeTab === 'appearance' && (
              <div className="space-y-6 max-w-4xl">
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-white">
                      Preset Tema Layar TV
                    </h3>
                    <span className="text-xs text-slate-400">
                      Pilih preset bawaan, atau klik bulatan warna pada preset Custom untuk menyesuaikan warna
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(Object.keys(THEME_PRESETS) as ThemePresetId[]).map((id) => {
                      const preset = THEME_PRESETS[id];
                      const selected = draft.appearance.themeId === id;
                      const isCustomPreset = id === 'oled-black';
                      const activeSwatches = isCustomPreset
                        ? draft.appearance.customThemeColors?.[id] || preset.previewSwatches
                        : preset.previewSwatches;
                      const isCustomized =
                        isCustomPreset && Boolean(draft.appearance.customThemeColors?.[id]);
                      const swatchLabels = ['Warna Latar', 'Warna Panel', 'Warna Aksen'];

                      const selectPreset = () =>
                        applyAppearanceLiveAndPersist(
                          (prevApp) => ({ ...prevApp, themeId: id }),
                          50
                        );

                      const updateSwatch = (idx: 0 | 1 | 2, hex: string) => {
                        if (!isCustomPreset) return;
                        applyAppearanceLiveAndPersist((prevApp) => {
                          const current =
                            prevApp.customThemeColors?.[id] || preset.previewSwatches;
                          const nextTuple: [string, string, string] = [
                            current[0],
                            current[1],
                            current[2],
                          ];
                          nextTuple[idx] = hex.toUpperCase();
                          return {
                            ...prevApp,
                            themeId: id,
                            customThemeColors: {
                              ...(prevApp.customThemeColors || {}),
                              [id]: nextTuple,
                            },
                          };
                        }, 180);
                      };

                      const resetPresetColors = () => {
                        if (!isCustomPreset) return;
                        applyAppearanceLiveAndPersist((prevApp) => {
                          const nextCustom = { ...(prevApp.customThemeColors || {}) };
                          delete nextCustom[id];
                          return {
                            ...prevApp,
                            customThemeColors: nextCustom,
                          };
                        }, 50);
                      };

                      return (
                        <div
                          key={id}
                          role="button"
                          tabIndex={0}
                          onClick={selectPreset}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectPreset();
                            }
                          }}
                          className={`rounded-xl border p-4 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                            selected
                              ? 'border-emerald-500 bg-emerald-950/30'
                              : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-display text-sm font-bold text-white">
                                {preset.name}
                              </span>
                              {selected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                              {isCustomized && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    resetPresetColors();
                                  }}
                                  className="text-[11px] font-medium text-emerald-300 hover:text-emerald-200 underline cursor-pointer ml-1"
                                >
                                  Reset
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 mt-1">{preset.description}</p>
                          </div>
                          {isCustomPreset ? (
                            <div
                              className="flex items-center gap-1.5 shrink-0 mt-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {([0, 1, 2] as const).map((i) => (
                                <label
                                  key={i}
                                  title={`Klik untuk ubah ${swatchLabels[i]} (${activeSwatches[i]})`}
                                  className="relative w-5 h-5 rounded-full border border-white/70 ring-1 ring-black/25 hover:scale-110 transition-transform cursor-pointer block shadow-sm"
                                  style={{ backgroundColor: activeSwatches[i] }}
                                >
                                  <input
                                    type="color"
                                    aria-label={`${swatchLabels[i]} untuk tema ${preset.name}`}
                                    value={activeSwatches[i]}
                                    onChange={(e) => updateSwatch(i, e.target.value)}
                                    className="sr-only"
                                  />
                                </label>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                              {([0, 1, 2] as const).map((i) => (
                                <span
                                  key={i}
                                  title={`${swatchLabels[i]} bawaan (${activeSwatches[i]})`}
                                  className="w-5 h-5 rounded-full border border-white/50 ring-1 ring-black/20 block shadow-sm"
                                  style={{ backgroundColor: activeSwatches[i] }}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Pengaturan Rotasi Latar & Keterbacaan Teks
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">
                        Interval Ganti Latar (detik)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        value={draft.appearance.backgroundIntervalSec}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appearance: {
                              ...p.appearance,
                              backgroundIntervalSec: Math.max(5, Number(e.target.value) || 18),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">
                        Interval Slide Info (detik)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        value={draft.appearance.slideIntervalSec}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appearance: {
                              ...p.appearance,
                              slideIntervalSec: Math.max(5, Number(e.target.value) || 12),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">
                        Kepekatan Lapisan Gelap ({Math.round(draft.appearance.scrimOpacity * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0.35}
                        max={0.9}
                        step={0.05}
                        value={draft.appearance.scrimOpacity}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            appearance: {
                              ...p.appearance,
                              scrimOpacity: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-emerald-500 mt-2"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.appearance.kenBurnsEnabled}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          appearance: {
                            ...p.appearance,
                            kenBurnsEnabled: e.target.checked,
                          },
                        }))
                      }
                      className="rounded border-slate-600 accent-emerald-500"
                    />
                    <span>Aktifkan efek gerak lambat sinematik (Ken Burns) pada gambar latar</span>
                  </label>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Koleksi Gambar/Video Latar Belakang
                      </h3>
                      <p className="text-xs text-slate-400">
                        Centang gambar atau video yang ingin ikut berotasi di layar TV, atau unggah gambar (PNG/JPG/WebP, maks. 8 MB) maupun video (MP4/WebM/MOV, maks. 50 MB)
                      </p>
                    </div>
                  </div>

                  {/* Unified Image / Video Upload Box */}
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-4 flex flex-wrap items-center gap-3">
                    <ImageIcon className="w-5 h-5 text-emerald-400 shrink-0" />
                    <input
                      type="text"
                      placeholder="Nama label gambar / video (opsional)..."
                      value={uploadLabel}
                      onChange={(e) => setUploadLabel(e.target.value)}
                      className="flex-1 min-w-48 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                    />
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-semibold text-white cursor-pointer whitespace-nowrap">
                      <Upload className="w-4 h-4" />
                      <span>{uploadingBg ? 'Mengunggah...' : 'Unggah Gambar / Video'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
                        disabled={uploadingBg}
                        onChange={(e) => void handleUploadBackgroundMedia(e)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {/* Unified Backgrounds Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {draft.appearance.backgrounds.map((bg) => {
                      const isVideo = resolveBackgroundMediaType(bg) === 'video';
                      return (
                        <div
                          key={bg.id}
                          className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden flex flex-col"
                        >
                          <div className="relative aspect-video bg-slate-950">
                            {isVideo ? (
                              <video
                                ref={(el) => {
                                  if (el) {
                                    el.defaultMuted = true;
                                    el.muted = true;
                                    el.volume = 0;
                                  }
                                }}
                                src={resolveBackgroundUrl(bg.source)}
                                autoPlay
                                loop
                                muted
                                playsInline
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                  e.currentTarget.defaultMuted = true;
                                  e.currentTarget.muted = true;
                                  e.currentTarget.volume = 0;
                                }}
                                onPlay={(e) => {
                                  e.currentTarget.muted = true;
                                  e.currentTarget.volume = 0;
                                }}
                                onVolumeChange={(e) => {
                                  if (!e.currentTarget.muted || e.currentTarget.volume !== 0) {
                                    e.currentTarget.muted = true;
                                    e.currentTarget.volume = 0;
                                  }
                                }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <img
                                src={resolveBackgroundUrl(bg.source)}
                                alt={bg.label}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            )}
                            <span
                              className={`absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950/80 border border-slate-700 text-[10px] font-semibold ${
                                isVideo ? 'text-sky-300' : 'text-emerald-300'
                              }`}
                            >
                              {isVideo ? (
                                <>
                                  <Film className="w-3 h-3" />
                                  VIDEO
                                </>
                              ) : (
                                <>
                                  <ImageIcon className="w-3 h-3" />
                                  GAMBAR
                                </>
                              )}
                            </span>
                          </div>
                          <div className="p-3 flex items-center justify-between gap-3">
                            <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-200 cursor-pointer min-w-0">
                              <input
                                type="checkbox"
                                checked={bg.enabled}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setDraft((p) => ({
                                    ...p,
                                    appearance: {
                                      ...p.appearance,
                                      backgrounds: p.appearance.backgrounds.map((item) =>
                                        item.id === bg.id ? { ...item, enabled: checked } : item
                                      ),
                                    },
                                  }));
                                }}
                                className="accent-emerald-500 shrink-0"
                              />
                              <span className="truncate font-medium">{bg.label}</span>
                            </label>
                            {!bg.isBuiltin && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteBackground(bg.id)}
                                className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 cursor-pointer shrink-0"
                                title={isVideo ? 'Hapus video unggahan' : 'Hapus gambar unggahan'}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 3: PRAYER AUTOMATION */}
            {activeTab === 'automation' && (
              <div className="space-y-6 max-w-4xl">
                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Siklus Otomatis Adzan, Iqamah & Layar Gelap Shalat
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between">
                      <label className="block text-xs text-slate-400 mb-2">
                        Menjelang Adzan (menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={Math.min(5, Math.max(1, draft.automation.preAdzanMinutes || 3))}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              preAdzanMinutes: Math.min(
                                5,
                                Math.max(1, Math.round(Number(e.target.value) || 3))
                              ),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between">
                      <label className="block text-xs text-slate-400 mb-2">
                        Layar Masuk Adzan (menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3}
                        value={Math.min(
                          3,
                          Math.max(1, Math.round((draft.automation.adzanAlertSeconds || 120) / 60))
                        )}
                        onChange={(e) => {
                          const mins = Math.min(
                            3,
                            Math.max(1, Math.round(Number(e.target.value) || 2))
                          );
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              adzanAlertSeconds: mins * 60,
                            },
                          }));
                        }}
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between">
                      <label className="block text-xs text-slate-400 mb-2">
                        Layar Gelap Shalat (menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={Math.min(15, Math.max(1, draft.automation.shalatDimMinutes || 12))}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              shalatDimMinutes: Math.min(
                                15,
                                Math.max(1, Math.round(Number(e.target.value) || 12))
                              ),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between">
                      <label className="block text-xs text-slate-400 mb-2">
                        Layar Gelap Khutbah Jum&apos;at (menit)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={45}
                        value={Math.min(
                          45,
                          Math.max(10, draft.automation.fridayKhutbahDimMinutes || 35)
                        )}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              fridayKhutbahDimMinutes: Math.min(
                                45,
                                Math.max(10, Math.round(Number(e.target.value) || 35))
                              ),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col justify-between">
                      <label className="block text-xs text-slate-400 mb-2">
                        Layar Gelap Shalat Tarawih (menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={Math.min(60, Math.max(1, draft.automation.tarawihDimMinutes ?? 45))}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              tarawihDimMinutes: Math.min(
                                60,
                                Math.max(1, Math.round(Number(e.target.value) || 45))
                              ),
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-3">
                  <h3 className="font-display text-base font-bold text-white">
                    Durasi Jeda Iqamah (Menit)
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {(
                      [
                        ['shubuh', 'Subuh'],
                        ['dhuhur', 'Dzuhur'],
                        ['ashar', 'Ashar'],
                        ['magrib', 'Maghrib'],
                        ['isya', 'Isya'],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                        <label className="block text-xs text-slate-400 mb-1.5">{label}</label>
                        <input
                          type="number"
                          min={1}
                          max={15}
                          value={Math.min(15, Math.max(1, draft.automation.iqamahMinutes[key] || 10))}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              automation: {
                                ...p.automation,
                                iqamahMinutes: {
                                  ...p.automation.iqamahMinutes,
                                  [key]: Math.min(
                                    15,
                                    Math.max(1, Math.round(Number(e.target.value) || 10))
                                  ),
                                },
                              },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                        />
                      </div>
                    ))}
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Visibilitas Waktu Imsak
                  </h3>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                    <label className="inline-flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!draft.automation.showImsakCard}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              showImsakCard: !e.target.checked,
                            },
                          }))
                        }
                        className="accent-emerald-500"
                      />
                      <span className="font-medium">
                        Sembunyikan waktu Imsak
                      </span>
                    </label>
                    <p className="text-xs text-slate-400 pl-6">
                      Status saat ini:{' '}
                      <span className="text-emerald-300 font-medium">
                        {draft.automation.showImsakCard
                          ? 'Waktu Imsak ditampilkan'
                          : 'Waktu Imsak disembunyikan'}
                      </span>
                    </p>
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Suara Penanda Adzan, Syuruq & Iqamah
                  </h3>

                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <label className="inline-flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.automation.audioEnabled}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              automation: {
                                ...p.automation,
                                audioEnabled: e.target.checked,
                              },
                            }))
                          }
                          className="accent-emerald-500"
                        />
                        <span>Aktifkan suara penanda saat masuk waktu Adzan, Syuruq &amp; Iqamah</span>
                      </label>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                        <span>Volume Suara Penanda</span>
                        <span className="font-mono-tabular font-semibold text-emerald-300">
                          {draft.automation.audioVolume ?? 80}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={draft.automation.audioVolume ?? 80}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            automation: {
                              ...p.automation,
                              audioVolume: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Adzan Sound Picker */}
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                          Suara Masuk Waktu Adzan
                        </label>
                        <select
                          value={draft.automation.adzanSoundId || 'preset:alarm-adzan'}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              automation: {
                                ...p.automation,
                                adzanSoundId: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                        >
                          <optgroup label="Preset Nada Bawaan">
                            {BUILTIN_SOUND_PRESETS.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </optgroup>
                          {(draft.automation.customSounds || []).length > 0 && (
                            <optgroup label="Audio Kustom Masjid">
                              {(draft.automation.customSounds || []).map((snd) => (
                                <option key={snd.id} value={snd.id}>
                                  {snd.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          playConfiguredAlertSound(
                            draft.automation.adzanSoundId || 'preset:alarm-adzan',
                            draft.automation.customSounds || [],
                            draft.automation.audioVolume ?? 80
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4 text-emerald-400" />
                        <span>Uji Suara Masuk Adzan</span>
                      </button>
                    </div>

                    {/* Syuruq Sound Picker */}
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                          Suara Masuk Waktu Syuruq
                        </label>
                        <select
                          value={draft.automation.syuruqSoundId || 'preset:alarm-syuruq'}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              automation: {
                                ...p.automation,
                                syuruqSoundId: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                        >
                          <optgroup label="Preset Nada Bawaan">
                            {BUILTIN_SOUND_PRESETS.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </optgroup>
                          {(draft.automation.customSounds || []).length > 0 && (
                            <optgroup label="Audio Kustom Masjid">
                              {(draft.automation.customSounds || []).map((snd) => (
                                <option key={snd.id} value={snd.id}>
                                  {snd.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          playConfiguredAlertSound(
                            draft.automation.syuruqSoundId || 'preset:alarm-syuruq',
                            draft.automation.customSounds || [],
                            draft.automation.audioVolume ?? 80
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4 text-sky-400" />
                        <span>Uji Suara Masuk Syuruq</span>
                      </button>
                    </div>

                    {/* Iqamah Sound Picker */}
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                          Suara Selesai Jeda Iqamah
                        </label>
                        <select
                          value={draft.automation.iqamahSoundId || 'preset:alarm-iqamah'}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              automation: {
                                ...p.automation,
                                iqamahSoundId: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                        >
                          <optgroup label="Preset Nada Bawaan">
                            {BUILTIN_SOUND_PRESETS.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </optgroup>
                          {(draft.automation.customSounds || []).length > 0 && (
                            <optgroup label="Audio Kustom Masjid">
                              {(draft.automation.customSounds || []).map((snd) => (
                                <option key={snd.id} value={snd.id}>
                                  {snd.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          playConfiguredAlertSound(
                            draft.automation.iqamahSoundId || 'preset:alarm-iqamah',
                            draft.automation.customSounds || [],
                            draft.automation.audioVolume ?? 80
                          )
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4 text-amber-400" />
                        <span>Uji Suara Selesai Iqamah</span>
                      </button>
                    </div>
                  </div>

                  {/* Custom Audio Upload */}
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <Music className="w-5 h-5 text-emerald-400 shrink-0" />
                      <input
                        type="text"
                        placeholder="Nama suara penanda (opsional, mis. Bel Masjid)..."
                        value={soundUploadLabel}
                        onChange={(e) => setSoundUploadLabel(e.target.value)}
                        className="flex-1 min-w-48 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                      />
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-semibold text-white cursor-pointer whitespace-nowrap">
                        <Upload className="w-4 h-4" />
                        <span>
                          {uploadingSound ? 'Mengunggah...' : 'Unggah Audio (MP3/WAV/OGG)'}
                        </span>
                        <input
                          type="file"
                          accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,.mp3,.wav,.ogg,.m4a"
                          disabled={uploadingSound}
                          onChange={(e) => void handleUploadSound(e)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {(draft.automation.customSounds || []).length > 0 && (
                      <div className="pt-2 border-t border-slate-800 space-y-2">
                        <div className="text-[11px] font-medium text-slate-400">
                          Daftar Audio Kustom Tersimpan:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(draft.automation.customSounds || []).map((snd) => (
                            <div
                              key={snd.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2"
                            >
                              <span className="text-xs font-medium text-slate-200 truncate">
                                {snd.label}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    playConfiguredAlertSound(
                                      snd.id,
                                      draft.automation.customSounds || [],
                                      draft.automation.audioVolume ?? 80
                                    )
                                  }
                                  className="p-1.5 rounded text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                                  title="Putar pratinjau"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSound(snd.id)}
                                  className="p-1.5 rounded text-red-400 hover:bg-red-500/15 cursor-pointer"
                                  title="Hapus file audio"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 4: FRIDAY ROSTER */}
            {activeTab === 'friday' && (
              <div className="space-y-4 max-w-4xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Jadwal Petugas Jum&apos;at
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={downloadFridaySpreadsheetTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Contoh Format</span>
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-950/60 hover:bg-emerald-900/60 text-xs font-semibold text-emerald-300 cursor-pointer">
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Unggah Excel / Spreadsheet</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.ods,.csv"
                        onChange={handleFridaySpreadsheetUpload}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={addFridayOfficer}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Tambah Jadwal Jum&apos;at</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const FRIDAY_PAGE_SIZE = 4;
                  const totalFriday = draft.fridayRoster.length;
                  const totalPages = Math.max(1, Math.ceil(totalFriday / FRIDAY_PAGE_SIZE));
                  const currentPage = Math.min(fridayPage, totalPages - 1);
                  const startIdx = currentPage * FRIDAY_PAGE_SIZE;
                  const visibleItems = draft.fridayRoster.slice(
                    startIdx,
                    startIdx + FRIDAY_PAGE_SIZE
                  );

                  return (
                    <>
                      <div className="space-y-4">
                        {totalFriday === 0 ? (
                          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400">
                            Belum ada jadwal petugas Jum&apos;at terdaftar. Klik &quot;Tambah Jadwal Jum&apos;at&quot; atau unggah file Excel/spreadsheet.
                          </div>
                        ) : (
                          visibleItems.map((item) => (
                            <div
                              key={item.id}
                              className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                  <label className="text-xs text-slate-400">Tanggal Jum&apos;at:</label>
                                  <DmyDateInput
                                    value={item.date}
                                    onlyFriday
                                    disablePastDates
                                    usedDates={draft.fridayRoster
                                      .filter((r) => r.id !== item.id)
                                      .map((r) => r.date)}
                                    onDuplicateDate={(ymd) =>
                                      setNotice({
                                        type: 'error',
                                        text: `Tanggal ${formatYmdToDmy(ymd)} sudah ditetapkan pada jadwal petugas Jum'at lainnya.`,
                                      })
                                    }
                                    onChange={(nextYmd) =>
                                      setDraft((p) => ({
                                        ...p,
                                        fridayRoster: p.fridayRoster.map((r) =>
                                          r.id === item.id ? { ...r, date: nextYmd } : r
                                        ),
                                      }))
                                    }
                                    className="w-40"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      fridayRoster: p.fridayRoster.filter((r) => r.id !== item.id),
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                  <label className="block text-xs text-slate-400 mb-1">Khatib</label>
                                  <input
                                    type="text"
                                    value={item.khatib}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        fridayRoster: p.fridayRoster.map((r) =>
                                          r.id === item.id ? { ...r, khatib: e.target.value } : r
                                        ),
                                      }))
                                    }
                                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs text-slate-400 mb-1">Imam</label>
                                  <input
                                    type="text"
                                    value={item.imam}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        fridayRoster: p.fridayRoster.map((r) =>
                                          r.id === item.id ? { ...r, imam: e.target.value } : r
                                        ),
                                      }))
                                    }
                                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs text-slate-400 mb-1">Muadzin</label>
                                  <input
                                    type="text"
                                    value={item.muadzin}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        fridayRoster: p.fridayRoster.map((r) =>
                                          r.id === item.id ? { ...r, muadzin: e.target.value } : r
                                        ),
                                      }))
                                    }
                                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                  />
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {totalFriday > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <span className="text-xs text-slate-400">
                            Menampilkan {startIdx + 1}–{Math.min(startIdx + FRIDAY_PAGE_SIZE, totalFriday)} dari {totalFriday} jadwal (Halaman {currentPage + 1} / {totalPages})
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={currentPage <= 0}
                              onClick={() => setFridayPage(Math.max(0, currentPage - 1))}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-200 cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                              <span>Back</span>
                            </button>
                            <button
                              type="button"
                              disabled={currentPage >= totalPages - 1}
                              onClick={() =>
                                setFridayPage(Math.min(totalPages - 1, currentPage + 1))
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-200 cursor-pointer"
                            >
                              <span>Next</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* Jadwal Kajian */}
                <div className="border-t border-slate-800 pt-6 mt-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-white">
                        Jadwal Kajian
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={downloadKajianSpreadsheetTemplate}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Contoh Format</span>
                      </button>
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-950/60 hover:bg-emerald-900/60 text-xs font-semibold text-emerald-300 cursor-pointer">
                        <FileSpreadsheet className="w-4 h-4" />
                        <span>Unggah Excel / Spreadsheet</span>
                        <input
                          type="file"
                          accept=".xlsx,.xls,.ods,.csv"
                          onChange={handleKajianSpreadsheetUpload}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={addSundaySyuruq}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Tambah Jadwal Kajian</span>
                      </button>
                    </div>
                  </div>

                  <datalist id="kajian-type-suggestions">
                    <option value="Kajian Syuruq" />
                    <option value="Kajian Ba'da Subuh" />
                    <option value="Kajian Ba'da Maghrib" />
                    <option value="Kajian Ba'da Isya" />
                    <option value="Kajian Tafsir" />
                    <option value="Kajian Muslimah" />
                    <option value="Pengajian Umum" />
                  </datalist>

                  {(() => {
                    const KAJIAN_PAGE_SIZE = 4;
                    const kajianList = draft.sundaySyuruqRoster || [];
                    const totalKajian = kajianList.length;
                    const totalPages = Math.max(1, Math.ceil(totalKajian / KAJIAN_PAGE_SIZE));
                    const currentPage = Math.min(kajianPage, totalPages - 1);
                    const startIdx = currentPage * KAJIAN_PAGE_SIZE;
                    const visibleKajian = kajianList.slice(
                      startIdx,
                      startIdx + KAJIAN_PAGE_SIZE
                    );

                    return (
                      <>
                        <div className="space-y-4">
                          {totalKajian === 0 ? (
                            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400">
                              Belum ada jadwal kajian terdaftar. Klik &quot;Tambah Jadwal Kajian&quot; untuk menambahkan jadwal.
                            </div>
                          ) : (
                            visibleKajian.map((item) => {
                              const weekdayLabel = formatWeekdayLabelId(item.date);
                              return (
                                <div
                                  key={item.id}
                                  className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <label className="text-xs text-slate-400">Tanggal:</label>
                                      <DmyDateInput
                                        value={item.date}
                                        disablePastDates
                                        usedDates={kajianList
                                          .filter((r) => r.id !== item.id)
                                          .map((r) => r.date)}
                                        onDuplicateDate={(ymd) =>
                                          setNotice({
                                            type: 'error',
                                            text: `Tanggal ${formatYmdToDmy(ymd)} sudah ditetapkan pada jadwal kajian lainnya.`,
                                          })
                                        }
                                        onChange={(nextYmd) =>
                                          setDraft((p) => ({
                                            ...p,
                                            sundaySyuruqRoster: (p.sundaySyuruqRoster || []).map((r) =>
                                              r.id === item.id ? { ...r, date: nextYmd } : r
                                            ),
                                          }))
                                        }
                                        className="w-40"
                                      />
                                      {weekdayLabel && (
                                        <span className="text-xs font-semibold text-emerald-400">
                                          Hari {weekdayLabel}
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          sundaySyuruqRoster: (p.sundaySyuruqRoster || []).filter(
                                            (r) => r.id !== item.id
                                          ),
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Hapus</span>
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                      <label className="block text-xs text-slate-400 mb-1">
                                        Jenis
                                      </label>
                                      <input
                                        type="text"
                                        list="kajian-type-suggestions"
                                        value={item.studyType || ''}
                                        onChange={(e) =>
                                          setDraft((p) => ({
                                            ...p,
                                            sundaySyuruqRoster: (p.sundaySyuruqRoster || []).map((r) =>
                                              r.id === item.id ? { ...r, studyType: e.target.value } : r
                                            ),
                                          }))
                                        }
                                        placeholder="Contoh: Kajian Syuruq, Kajian Ba'da Maghrib"
                                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-xs text-slate-400 mb-1">Pemateri</label>
                                      <input
                                        type="text"
                                        value={item.speaker}
                                        onChange={(e) =>
                                          setDraft((p) => ({
                                            ...p,
                                            sundaySyuruqRoster: (p.sundaySyuruqRoster || []).map((r) =>
                                              r.id === item.id ? { ...r, speaker: e.target.value } : r
                                            ),
                                          }))
                                        }
                                        placeholder="Nama pemateri kajian"
                                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                      />
                                    </div>
                                    <div className="sm:col-span-2">
                                      <label className="block text-xs text-slate-400 mb-1">
                                        Tema
                                      </label>
                                      <input
                                        type="text"
                                        value={item.topic}
                                        onChange={(e) =>
                                          setDraft((p) => ({
                                            ...p,
                                            sundaySyuruqRoster: (p.sundaySyuruqRoster || []).map((r) =>
                                              r.id === item.id ? { ...r, topic: e.target.value } : r
                                            ),
                                          }))
                                        }
                                        placeholder="Judul / tema kajian"
                                        className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        {totalKajian > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <span className="text-xs text-slate-400">
                              Menampilkan {startIdx + 1}–{Math.min(startIdx + KAJIAN_PAGE_SIZE, totalKajian)} dari {totalKajian} jadwal (Halaman {currentPage + 1} / {totalPages})
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={currentPage <= 0}
                                onClick={() => setKajianPage(Math.max(0, currentPage - 1))}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-200 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>Back</span>
                              </button>
                              <button
                                type="button"
                                disabled={currentPage >= totalPages - 1}
                                onClick={() =>
                                  setKajianPage(Math.min(totalPages - 1, currentPage + 1))
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-200 cursor-pointer"
                              >
                                <span>Next</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* TAB 5: INFO SLIDES, TREASURY & RUNNING TEXT */}
            {activeTab === 'content' && (
              <div className="space-y-6 max-w-4xl">
                {/* Treasury */}
                <section className="space-y-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Laporan Kas & Infaq Masjid
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Isi Saldo Kas dengan 0 apabila tidak ingin menampilkan kartu Laporan Kas Masjid di layar TV.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Saldo Kas (Rp)</label>
                      <input
                        type="number"
                        value={draft.treasury.balance}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            treasury: { ...p.treasury, balance: Number(e.target.value) || 0 },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Pemasukan Pekan Ini (Rp)</label>
                      <input
                        type="number"
                        value={draft.treasury.weeklyIncome}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            treasury: {
                              ...p.treasury,
                              weeklyIncome: Number(e.target.value) || 0,
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Pengeluaran Pekan Ini (Rp)</label>
                      <input
                        type="number"
                        value={draft.treasury.weeklyExpense}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            treasury: {
                              ...p.treasury,
                              weeklyExpense: Number(e.target.value) || 0,
                            },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Tanggal Update</label>
                      <DmyDateInput
                        value={draft.treasury.lastUpdated}
                        onChange={(nextYmd) =>
                          setDraft((p) => ({
                            ...p,
                            treasury: { ...p.treasury, lastUpdated: nextYmd },
                          }))
                        }
                        className="w-full [&>input]:py-2 [&>input]:text-sm [&>input]:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="block text-xs text-slate-400 mb-1">Catatan Bendahara</label>
                      <input
                        type="text"
                        value={draft.treasury.note}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            treasury: { ...p.treasury, note: e.target.value },
                          }))
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                      />
                    </div>
                  </div>
                </section>

                <hr className="border-slate-800" />

                {/* Info Slides */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-white">
                      Slide Layar Utama
                    </h3>
                    <button
                      type="button"
                      onClick={addInfoSlide}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Slide</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {draft.infoSlides.map((slide) => (
                      <div
                        key={slide.id}
                        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slide.enabled}
                              onChange={(e) => {
                                const enabled = e.target.checked;
                                setDraft((p) => ({
                                  ...p,
                                  infoSlides: p.infoSlides.map((s) =>
                                    s.id === slide.id ? { ...s, enabled } : s
                                  ),
                                }));
                              }}
                              className="accent-emerald-500"
                            />
                            <span>Tampilkan di Layar TV</span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.filter((s) => s.id !== slide.id),
                              }))
                            }
                            className="text-xs text-red-400 hover:text-red-300 cursor-pointer"
                          >
                            Hapus Slide
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            placeholder="Kategori (mis. Kajian Rutin)"
                            value={slide.category}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.map((s) =>
                                  s.id === slide.id ? { ...s, category: e.target.value } : s
                                ),
                              }))
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                          />
                          <input
                            type="text"
                            placeholder="Judul Informasi"
                            value={slide.title}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.map((s) =>
                                  s.id === slide.id ? { ...s, title: e.target.value } : s
                                ),
                              }))
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                          />
                          <textarea
                            rows={2}
                            placeholder="Isi pengumuman atau terjemahan..."
                            value={slide.body}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.map((s) =>
                                  s.id === slide.id ? { ...s, body: e.target.value } : s
                                ),
                              }))
                            }
                            className="sm:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                          />
                          <input
                            type="text"
                            dir="rtl"
                            placeholder="Teks Arab (opsional)"
                            value={slide.arabicText || ''}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.map((s) =>
                                  s.id === slide.id ? { ...s, arabicText: e.target.value } : s
                                ),
                              }))
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-arabic text-white"
                          />
                          <input
                            type="text"
                            placeholder="Sumber / Referensi (opsional)"
                            value={slide.reference || ''}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                infoSlides: p.infoSlides.map((s) =>
                                  s.id === slide.id ? { ...s, reference: e.target.value } : s
                                ),
                              }))
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs sm:text-sm text-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <hr className="border-slate-800" />

                {/* Running Text */}
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-display text-base font-bold text-white">
                      Teks Berjalan
                    </h3>
                    <div className="flex items-center gap-3">
                      <label className="text-xs text-slate-400">
                        Durasi Putar (detik):
                        <input
                          type="number"
                          min={15}
                          max={120}
                          value={draft.marqueeDurationSec}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              marqueeDurationSec: Math.max(15, Number(e.target.value) || 75),
                            }))
                          }
                          className="ml-2 w-16 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono-tabular text-white"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            runningTexts: [...p.runningTexts, 'Pengumuman baru masjid...'],
                          }))
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Baris</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {draft.runningTexts.map((txt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={txt}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((p) => ({
                              ...p,
                              runningTexts: p.runningTexts.map((t, i) => (i === idx ? val : t)),
                            }));
                          }}
                          className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              runningTexts: p.runningTexts.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-2 rounded-lg text-red-400 hover:bg-red-500/15 cursor-pointer"
                          aria-label="Hapus baris teks berjalan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}

                    <div className="rounded-lg bg-slate-900/60 border border-slate-700/80 px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <p
                            className="text-sm font-medium break-words"
                            style={{ color: activeTheme.accent }}
                          >
                            {LOCKED_TICKER_CREDIT}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Teks tidak dapat diubah atau dihapus melalui Back Panel, silahkan hubungi kontak yang tercantum
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* TAB 6: SECURITY & SIMULATOR */}
            {activeTab === 'security' && (
              <div className="space-y-6 max-w-3xl">
                <section className="space-y-4">
                  <h3 className="font-display text-base font-bold text-white">
                    Ubah PIN Admin Back Panel
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">
                        PIN Baru (4–8 digit angka)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1.5">
                        Ulangi PIN Baru
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-2.5 text-sm font-mono-tabular text-white"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={changingPin}
                    onClick={() => void handleChangePin()}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                  >
                    {changingPin ? 'Menyimpan PIN...' : 'Perbarui PIN Admin'}
                  </button>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Simulasi Tampilan Fase Shalat TV
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Uji tampilan layar penuh Adzan, Jeda Iqamah, dan Layar Gelap Shalat langsung di TV tanpa menunggu waktu masuk shalat.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="text-xs text-slate-400">Pilih Waktu Shalat:</label>
                    <select
                      value={simPrayer}
                      onChange={(e) => setSimPrayer(e.target.value as MainPrayerKey)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                    >
                      <option value="shubuh">Subuh</option>
                      <option value="dhuhur">Dzuhur / Jum&apos;at</option>
                      <option value="ashar">Ashar</option>
                      <option value="magrib">Maghrib</option>
                      <option value="isya">Isya</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerSimulation('ADZAN_ALERT', simPrayer);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs sm:text-sm font-semibold text-emerald-300 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Simulasi Layar Adzan</span>
                    </button>

                    {!(new Date().getDay() === 5 && simPrayer === 'dhuhur') && (
                      <button
                        type="button"
                        onClick={() => {
                          onTriggerSimulation('IQAMAH_COUNTDOWN', simPrayer);
                          onClose();
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600/20 border border-amber-500/40 hover:bg-amber-600/30 text-xs sm:text-sm font-semibold text-amber-300 cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        <span>Simulasi Hitung Mundur Iqamah</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onTriggerSimulation('SHALAT_DIM', simPrayer);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-600 hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-200 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Simulasi Layar Gelap Shalat</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onTriggerSimulation('SYURUQ_DIM', simPrayer);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 border border-sky-500/40 hover:bg-slate-800 text-xs sm:text-sm font-semibold text-sky-300 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Simulasi Layar Gelap Syuruq</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onTriggerSimulation('SHALAT_DIM', 'isya', true);
                        onClose();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 border border-emerald-500/40 hover:bg-slate-800 text-xs sm:text-sm font-semibold text-emerald-300 cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Simulasi Layar Gelap Tarawih</span>
                    </button>
                  </div>
                </section>

                <hr className="border-slate-800" />

                <section className="space-y-3">
                  <h3 className="font-display text-base font-bold text-white">
                    Kontrol Layar TV
                  </h3>
                  <p className="text-xs text-slate-400">
                    Layar utama TV bersih tanpa tombol kontrol. Klik kiri di mana saja pada layar TV (atau tekan Ctrl+K) untuk membuka Back Panel ini.
                  </p>
                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Maximize2 className="w-4 h-4 text-emerald-400" />
                    )}
                    <span>{isFullscreen ? 'Keluar Mode Layar Penuh' : 'Aktifkan Mode Layar Penuh TV'}</span>
                  </button>
                </section>
              </div>
            )}

            {/* TAB 7: ABOUT */}
            {activeTab === 'about' && (
              <div className="space-y-6 max-w-4xl">
                <section className="space-y-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-6 space-y-6">
                    <div className="border-b border-slate-800 pb-4 space-y-1">
                      <h3 className="font-display text-xl font-bold text-white">
                        JASMAMu KHGT System
                      </h3>
                      <p className="text-sm font-semibold text-emerald-400">
                        Sistem Informasi Layar Digital Masjid &amp; Amal Usaha Muhammadiyah
                      </p>
                    </div>

                    <div className="space-y-3 text-sm text-slate-200 leading-relaxed">
                      <p>
                        JASMAMu KHGT System adalah platform informasi layar digital (Smart Digital Signage) yang dirancang untuk mengintegrasikan akurasi waktu ibadah, media syiar dakwah, dan transparansi layanan jamaah dalam satu tampilan visual yang informatif dan elegan.
                      </p>
                      <p>
                        Dikembangkan untuk menjawab kebutuhan modernisasi tata kelola informasi di lingkungan Masjid, Musala, serta Amal Usaha Muhammadiyah (AUM), sistem ini memadukan ketepatan standar penanggalan Persyarikatan dengan keandalan teknologi terkini.
                      </p>
                    </div>

                    <div className="border-t border-slate-800 pt-5 space-y-3">
                      <h4 className="font-display text-sm font-bold text-white">
                        Fitur &amp; Keunggulan Utama:
                      </h4>
                      <ul className="space-y-2.5 text-sm text-slate-300 leading-relaxed list-disc pl-5">
                        <li>
                          <strong className="text-white">Keselarasan Kalender Hijriah Global Tunggal (KHGT):</strong>{' '}
                          Menampilkan penanggalan Hijriah secara otomatis dan akurat sesuai dengan pedoman serta ketetapan Majelis Tarjih dan Tajdid Pimpinan Pusat Muhammadiyah.
                        </li>
                        <li>
                          <strong className="text-white">Jadwal Sholat Presisi &amp; Otomasi Fase Ibadah:</strong>{' '}
                          Menyajikan jadwal waktu sholat berdasarkan koordinat lokasi setempat yang tersinkronisasi langsung dengan API resmi{' '}
                          <a
                            href="https://api-khgt.muhammadiyah.or.id/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono-tabular text-emerald-400 hover:underline break-all"
                          >
                            https://api-khgt.muhammadiyah.or.id/
                          </a>
                          , lengkap dengan pengingat menjelang adzan, hitung mundur (countdown) jeda iqamah yang dapat disesuaikan, serta mode layar hening saat sholat berjamaah berlangsung.
                        </li>
                        <li>
                          <strong className="text-white">Pusat Media Dakwah &amp; Transparansi Takmir:</strong>{' '}
                          Mendukung penayangan slide poster kajian, kutipan ayat Al-Qur&apos;an dan hadis sahih, laporan saldo kas masjid, hingga teks berjalan (running text) untuk pengumuman penting secara dinamis.
                        </li>
                        <li>
                          <strong className="text-white">Performa Stabil &amp; Ramah Pengguna:</strong>{' '}
                          Dibangun dengan arsitektur aplikasi ringan beresolusi tinggi (High-Contrast UI) yang dioptimalkan untuk berjalan 24/7 pada perangkat Smart TV, Android TV Box, maupun Mini PC dengan panel pengaturan yang mudah dioperasikan oleh pengurus.
                        </li>
                      </ul>
                    </div>

                    <div className="border-t border-slate-800 pt-5 space-y-3">
                      <h4 className="font-display text-sm font-bold text-white">
                        Informasi Sistem &amp; Pengembang
                      </h4>
                      <ul className="space-y-2 text-sm text-slate-300 leading-relaxed list-disc pl-5">
                        <li>
                          <strong className="text-white">Nama Aplikasi:</strong> JASMAMu KHGT System
                        </li>
                        <li>
                          <strong className="text-white">Versi Rilis:</strong>{' '}
                          <span className="font-mono-tabular text-emerald-400 font-semibold">
                            Versi 1.0 (2026)
                          </span>
                        </li>
                        <li>
                          <strong className="text-white">Kategori:</strong> Smart Mosque &amp; Institution Signage
                        </li>
                        <li>
                          <strong className="text-white">Standar &amp; Sumber Data:</strong>{' '}
                          Kalender Hijriah Global Tunggal (KHGT) Muhammadiyah (
                          <a
                            href="https://api-khgt.muhammadiyah.or.id/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono-tabular text-emerald-400 hover:underline break-all"
                          >
                            https://api-khgt.muhammadiyah.or.id/
                          </a>
                          )
                        </li>
                        <li>
                          <strong className="text-white">Pengembang:</strong> MUTTAQIN CREATIVE PROJECT - Masjid Al Muttaqin Waringinsari Barat, Sukoharjo, Pringsewu, Lampung
                        </li>
                      </ul>
                    </div>

                    <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 font-medium">
                      &copy; 2026 MUTTAQIN CREATIVE PROJECT &mdash; JASMAMu KHGT System.
                    </div>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
