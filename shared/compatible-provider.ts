import type { ModelModality, ProviderConfig } from './types.ts';

export const KEY_REQUIRED_PRESETS = new Set(['openrouter', 'openai', 'gemini', 'deepseek', 'new-api']);

// Compatible providers support image generation and speech, but not video.
// Never send an explicit account request to a different endpoint.
export function compatibleMediaFallback(
  providers: readonly ProviderConfig[],
  modality: ModelModality,
  model?: string,
  providerId?: string,
): ProviderConfig | undefined {
  if (modality !== 'image' && modality !== 'audio') return;
  if (model?.startsWith('opendesign:') || (providerId && providerId !== 'atlascloud')) return;
  return providers.find(p => {
    if (p.kind !== 'openai-compatible' || !p.enabled || !p.baseUrl?.trim()) return false;
    if (KEY_REQUIRED_PRESETS.has(p.id) && !p.hasApiKey && !p.apiKey?.trim()) return false;
    return Boolean((modality === 'image' ? p.defaultImageModel : p.defaultAudioModel)?.trim());
  });
}
