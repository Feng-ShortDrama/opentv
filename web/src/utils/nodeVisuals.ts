import { useAppStore } from '@/store/useAppStore';
import type { AspectRatio, ModelDescriptor } from '@shared/types';

export interface MediaPreviewPayload {
  kind: 'image' | 'video';
  url: string;
  title?: string;
  subtitle?: string;
}

export function openMediaLightbox(payload: MediaPreviewPayload): void {
  useAppStore.getState().uiEvents.dispatchEvent(new CustomEvent<MediaPreviewPayload>('opentv:preview-media', { detail: payload }));
}

export function formatShortModelName(modelId?: string, models?: ModelDescriptor[]): string {
  if (!modelId) return '';
  const matched = models?.find((m) => m.id === modelId);
  if (matched?.displayName) {
    return matched.displayName.replace(/\s*·.*$/, '').trim();
  }
  const stripped = modelId.replace(/^(opendesign|fal|wavespeed):/i, '');
  const parts = stripped.split('/').filter(Boolean);
  // Drop generic trailing task segment like text-to-image / image-to-video
  const meaningful =
    parts.length >= 2 && /^(text-to-|image-to-|first-last-|reference-to-|video-)/i.test(parts[parts.length - 1])
      ? parts[parts.length - 2]
      : parts[parts.length - 1] ?? stripped;

  return meaningful
    .replace(/[-_]+/g, ' ')
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bH3\b/gi, 'H3')
    .replace(/\bGpt\b/gi, 'GPT')
    .replace(/\bTts\b/gi, 'TTS')
    .replace(/\bSfx\b/gi, 'SFX')
    .replace(/\bMagi\b/gi, 'MAGI')
    .trim();
}

export function getMediaNodeDimensions(aspectRatio?: AspectRatio): { width: number; cssAspect: string } {
  switch (aspectRatio) {
    case '16:9':
      return { width: 344, cssAspect: '16 / 9' };
    case '4:3':
      return { width: 312, cssAspect: '4 / 3' };
    case '1:1':
      return { width: 280, cssAspect: '1 / 1' };
    case '3:4':
      return { width: 256, cssAspect: '3 / 4' };
    case '9:16':
      return { width: 236, cssAspect: '9 / 16' };
    default:
      return { width: 288, cssAspect: '16 / 10' };
  }
}
