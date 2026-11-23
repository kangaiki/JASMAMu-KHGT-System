import type { ThemePresetId } from '../types/mosque';

export interface ThemeTokens {
  id: ThemePresetId;
  name: string;
  description: string;
  isLight: boolean;
  canvasBg: string;
  surfaceBg: string;
  surfaceElevatedBg: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentTextOn: string;
  accentSoftBg: string;
  tickerBg: string;
  scrimColorRgb: string;
  previewSwatches: [string, string, string];
}

export const THEME_PRESETS: Record<ThemePresetId, ThemeTokens> = {
  'emerald-gold': {
    id: 'emerald-gold',
    name: 'Zamrud & Emas',
    description: 'Hijau zamrud arsitektural dengan aksen emas hangat.',
    isLight: false,
    canvasBg: '#061812',
    surfaceBg: 'rgba(10, 34, 26, 0.88)',
    surfaceElevatedBg: 'rgba(14, 46, 35, 0.94)',
    borderColor: 'rgba(212, 175, 55, 0.22)',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    accent: '#D4AF37',
    accentTextOn: '#081812',
    accentSoftBg: 'rgba(212, 175, 55, 0.12)',
    tickerBg: '#D4AF37',
    scrimColorRgb: '4, 18, 13',
    previewSwatches: ['#061812', '#0E2E23', '#D4AF37'],
  },
  'midnight-amber': {
    id: 'midnight-amber',
    name: 'Biru Malam & Amber',
    description: 'Biru malam kontras tinggi dengan sorotan amber.',
    isLight: false,
    canvasBg: '#08101E',
    surfaceBg: 'rgba(15, 26, 46, 0.88)',
    surfaceElevatedBg: 'rgba(22, 38, 66, 0.94)',
    borderColor: 'rgba(245, 158, 11, 0.22)',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    accent: '#F59E0B',
    accentTextOn: '#09111E',
    accentSoftBg: 'rgba(245, 158, 11, 0.12)',
    tickerBg: '#F59E0B',
    scrimColorRgb: '6, 12, 24',
    previewSwatches: ['#08101E', '#162642', '#F59E0B'],
  },
  'warm-olive': {
    id: 'warm-olive',
    name: 'Krem Arsip & Zaitun',
    description: 'Latar terang kertas arsip hangat dengan hijau zaitun tua.',
    isLight: true,
    canvasBg: '#F4F0E6',
    surfaceBg: 'rgba(251, 249, 245, 0.92)',
    surfaceElevatedBg: 'rgba(255, 255, 255, 0.96)',
    borderColor: 'rgba(20, 83, 45, 0.20)',
    textPrimary: '#1C1917',
    textSecondary: '#44403C',
    textMuted: '#78716C',
    accent: '#14532D',
    accentTextOn: '#FFFFFF',
    accentSoftBg: 'rgba(20, 83, 45, 0.10)',
    tickerBg: '#14532D',
    scrimColorRgb: '244, 240, 230',
    previewSwatches: ['#F4F0E6', '#FFFFFF', '#14532D'],
  },
  'oled-black': {
    id: 'oled-black',
    name: 'Custom',
    description: 'Tema kustom — klik 3 bulatan warna untuk menyesuaikan latar, panel, dan aksen.',
    isLight: false,
    canvasBg: '#0C0C0E',
    surfaceBg: 'rgba(21, 21, 24, 0.94)',
    surfaceElevatedBg: 'rgba(255, 255, 255, 0.03)',
    borderColor: 'rgba(242, 242, 242, 0.12)',
    textPrimary: '#F2F2F2',
    textSecondary: 'rgba(242, 242, 242, 0.72)',
    textMuted: 'rgba(242, 242, 242, 0.5)',
    accent: '#00FF9D',
    accentTextOn: '#0C0C0E',
    accentSoftBg: 'rgba(0, 255, 157, 0.05)',
    tickerBg: '#0C0C0E',
    scrimColorRgb: '12, 12, 14',
    previewSwatches: ['#0C0C0E', '#151518', '#00FF9D'],
  },
};

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(clean);
  if (!match) return null;
  const intVal = parseInt(match[1], 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

function getRelativeLuminance(r: number, g: number, b: number): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function resolveThemeTokens(
  themeId: ThemePresetId,
  customThemeColors?: Partial<Record<ThemePresetId, [string, string, string]>>
): ThemeTokens {
  const base = THEME_PRESETS[themeId] || THEME_PRESETS['oled-black'];
  const custom = base.id === 'oled-black' ? customThemeColors?.['oled-black'] : undefined;
  if (!custom || custom.length !== 3) {
    return base;
  }

  const [canvasHex, surfaceHex, accentHex] = custom;
  const canvasRgb = parseHexRgb(canvasHex);
  const surfaceRgb = parseHexRgb(surfaceHex);
  const accentRgb = parseHexRgb(accentHex);

  if (!canvasRgb || !surfaceRgb || !accentRgb) {
    return base;
  }

  const canvasLum = getRelativeLuminance(canvasRgb.r, canvasRgb.g, canvasRgb.b);
  const surfaceLum = getRelativeLuminance(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
  const accentLum = getRelativeLuminance(accentRgb.r, accentRgb.g, accentRgb.b);
  const isLight = surfaceLum > 0.42 || canvasLum > 0.42;

  return {
    ...base,
    isLight,
    canvasBg: canvasHex,
    surfaceBg: `rgba(${surfaceRgb.r}, ${surfaceRgb.g}, ${surfaceRgb.b}, 0.94)`,
    surfaceElevatedBg: isLight ? 'rgba(0, 0, 0, 0.03)' : 'rgba(255, 255, 255, 0.03)',
    borderColor: isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(242, 242, 242, 0.14)',
    textPrimary: isLight ? '#111827' : '#F2F2F2',
    textSecondary: isLight ? 'rgba(17, 24, 39, 0.78)' : 'rgba(242, 242, 242, 0.74)',
    textMuted: isLight ? 'rgba(17, 24, 39, 0.56)' : 'rgba(242, 242, 242, 0.52)',
    accent: accentHex,
    accentTextOn: accentLum > 0.42 ? '#0C0C0E' : '#FFFFFF',
    accentSoftBg: `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.09)`,
    tickerBg: canvasHex,
    scrimColorRgb: `${canvasRgb.r}, ${canvasRgb.g}, ${canvasRgb.b}`,
    previewSwatches: [canvasHex, surfaceHex, accentHex],
  };
}

export const APPEARANCE_CACHE_KEY = 'khgt_cached_appearance_v1';

export interface CachedAppearance {
  themeId: ThemePresetId;
  customThemeColors?: Partial<Record<ThemePresetId, [string, string, string]>>;
}

export function loadCachedAppearance(): CachedAppearance | null {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAppearance>;
    if (
      !parsed ||
      typeof parsed.themeId !== 'string' ||
      !(parsed.themeId in THEME_PRESETS)
    ) {
      return null;
    }
    return {
      themeId: parsed.themeId as ThemePresetId,
      customThemeColors: parsed.customThemeColors,
    };
  } catch {
    return null;
  }
}

export function saveCachedAppearance(appearance: CachedAppearance): void {
  try {
    const payload: CachedAppearance = {
      themeId: appearance.themeId,
      customThemeColors: appearance.customThemeColors,
    };
    window.localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(payload));
    const resolved = resolveThemeTokens(payload.themeId, payload.customThemeColors);
    document.documentElement.style.backgroundColor = resolved.canvasBg;
    document.body.style.backgroundColor = resolved.canvasBg;
  } catch {
    // Ignore storage quota or non-browser errors
  }
}

