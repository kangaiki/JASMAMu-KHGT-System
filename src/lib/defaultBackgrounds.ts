import bgArch from '../assets/images/mosque_interior_arch_1794794161585.jpg';
import bgCourtyard from '../assets/images/mosque_courtyard_dusk_1794794160557.jpg';
import bgGeometric from '../assets/images/islamic_geometric_stone_1794794160451.jpg';
import bgDawn from '../assets/images/mosque_dome_dawn_1794794160409.jpg';
import type { BackgroundItem, BackgroundMediaType } from '../types/mosque';

const BUILTIN_BACKGROUND_URLS: Record<string, string> = {
  'builtin:arch': bgArch,
  'builtin:courtyard': bgCourtyard,
  'builtin:geometric': bgGeometric,
  'builtin:dawn': bgDawn,
  'builtin:video-mihrab': '/assets/videos/mihrab_ambient.mp4',
  'builtin:video-courtyard': '/assets/videos/pelataran_senja.mp4',
  'builtin:video-geometric': '/assets/videos/geometris_islami.mp4',
  'builtin:video-dawn': '/assets/videos/kubah_fajar.mp4',
};

export function resolveBackgroundUrl(source: string): string {
  return BUILTIN_BACKGROUND_URLS[source] || source;
}

export function resolveBackgroundMediaType(
  item: Pick<BackgroundItem, 'source' | 'mediaType'>
): BackgroundMediaType {
  if (item.mediaType === 'video' || item.mediaType === 'image') {
    return item.mediaType;
  }
  const src = (item.source || '').toLowerCase();
  if (
    src.startsWith('builtin:video-') ||
    /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(src)
  ) {
    return 'video';
  }
  return 'image';
}
