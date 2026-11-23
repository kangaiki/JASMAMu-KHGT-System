import type { CustomSoundItem } from '../types/mosque';

export interface SoundPresetDefinition {
  id: string;
  label: string;
  description: string;
  audioUrl?: string;
}

export const BUILTIN_SOUND_PRESETS: SoundPresetDefinition[] = [
  {
    id: 'preset:alarm-adzan',
    label: 'Alarm Adzan (Default)',
    description: 'Audio penanda resmi saat masuk waktu Adzan',
    audioUrl: '/assets/aistudio/alarm_adzan_c585cede.mp3',
  },
  {
    id: 'preset:alarm-syuruq',
    label: 'Alarm Syuruq (Default)',
    description: 'Audio penanda resmi saat masuk waktu Syuruq',
    audioUrl: '/assets/aistudio/alarm_syuruq_d0251955.mp3',
  },
  {
    id: 'preset:alarm-iqamah',
    label: 'Alarm Iqamah (Default)',
    description: 'Audio penanda resmi saat selesai jeda Iqamah',
    audioUrl: '/assets/aistudio/alarm_iqomat_5a04e358.mp3',
  },
  {
    id: 'preset:mosque-chime',
    label: 'Genta Harmoni',
    description: '3 nada lembut berurutan (C5 → E5 → G5)',
  },
  {
    id: 'preset:iqamah-bell',
    label: 'Lonceng Iqamah Klasik',
    description: '2 nada tegas dan jernih (D5 → A5)',
  },
  {
    id: 'preset:soft-gong',
    label: 'Gong Lembut Nusantara',
    description: 'Resonansi rendah yang tenang dan khidmat',
  },
  {
    id: 'preset:harp-arpeggio',
    label: 'Petikan Arpeggio Tenang',
    description: '4 nada harmonis menanjak (F4 → A4 → C5 → F5)',
  },
  {
    id: 'preset:digital-beep',
    label: 'Penanda Digital Tegas',
    description: '3 ketukan nada digital berdurasi singkat',
  },
];

let sharedAudioCtx: AudioContext | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function stopActiveAlertSound(): void {
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    activeHtmlAudio = null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine'
): void {
  if (gainPeak <= 0.001) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec);

  const start = ctx.currentTime + startOffsetSec;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

function playPresetSynth(presetId: string, volumeScale: number): void {
  const ctx = getAudioContext();
  if (!ctx || volumeScale <= 0) return;

  switch (presetId) {
    case 'preset:iqamah-bell':
      playTone(ctx, 587.33, 0.0, 0.45, 0.22 * volumeScale, 'triangle');
      playTone(ctx, 880.0, 0.25, 0.95, 0.24 * volumeScale, 'sine');
      break;
    case 'preset:soft-gong':
      playTone(ctx, 196.0, 0.0, 1.9, 0.24 * volumeScale, 'sine');
      playTone(ctx, 392.0, 0.0, 1.5, 0.12 * volumeScale, 'sine');
      playTone(ctx, 587.33, 0.02, 1.1, 0.06 * volumeScale, 'triangle');
      break;
    case 'preset:harp-arpeggio':
      playTone(ctx, 349.23, 0.0, 0.6, 0.16 * volumeScale, 'sine');
      playTone(ctx, 440.0, 0.18, 0.65, 0.16 * volumeScale, 'sine');
      playTone(ctx, 523.25, 0.36, 0.7, 0.18 * volumeScale, 'sine');
      playTone(ctx, 698.46, 0.54, 1.1, 0.2 * volumeScale, 'triangle');
      break;
    case 'preset:digital-beep':
      playTone(ctx, 880.0, 0.0, 0.16, 0.18 * volumeScale, 'square');
      playTone(ctx, 880.0, 0.24, 0.16, 0.18 * volumeScale, 'square');
      playTone(ctx, 1174.66, 0.48, 0.35, 0.2 * volumeScale, 'square');
      break;
    case 'preset:mosque-chime':
    default:
      playTone(ctx, 523.25, 0.0, 0.7, 0.18 * volumeScale, 'sine');
      playTone(ctx, 659.25, 0.32, 0.75, 0.18 * volumeScale, 'sine');
      playTone(ctx, 783.99, 0.68, 1.2, 0.2 * volumeScale, 'triangle');
      break;
  }
}

export function playConfiguredAlertSound(
  soundId: string | undefined,
  customSounds: CustomSoundItem[] = [],
  volumePct = 80
): void {
  const scale = Math.min(1, Math.max(0, volumePct / 100));
  if (scale <= 0) return;

  stopActiveAlertSound();

  const resolvedId = soundId || 'preset:alarm-adzan';
  const custom = customSounds.find((item) => item.id === resolvedId);
  const builtinPreset = BUILTIN_SOUND_PRESETS.find((item) => item.id === resolvedId);
  const audioUrl =
    custom?.source ||
    builtinPreset?.audioUrl ||
    (resolvedId.startsWith('/uploads/') || resolvedId.startsWith('/assets/')
      ? resolvedId
      : null);

  if (audioUrl && typeof Audio !== 'undefined') {
    try {
      const audio = new Audio(audioUrl);
      audio.volume = scale;
      activeHtmlAudio = audio;
      audio.onended = () => {
        if (activeHtmlAudio === audio) {
          activeHtmlAudio = null;
        }
      };
      audio.play().catch(() => {
        playPresetSynth('preset:mosque-chime', scale);
      });
      return;
    } catch {
      // Fallback to built-in synth preset
    }
  }

  playPresetSynth(resolvedId, scale);
}

export function playAdzanChime(volumePct = 80): void {
  playConfiguredAlertSound('preset:alarm-adzan', [], volumePct);
}

export function playIqamahTick(volumePct = 80): void {
  const ctx = getAudioContext();
  const scale = Math.min(1, Math.max(0, volumePct / 100));
  if (!ctx || scale <= 0) return;
  playTone(ctx, 880, 0, 0.12, 0.1 * scale, 'sine');
}

export function playIqamahFinished(volumePct = 80): void {
  playConfiguredAlertSound('preset:alarm-iqamah', [], volumePct);
}
