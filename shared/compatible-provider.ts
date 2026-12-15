import type { ModelModality, ProviderConfig } from './types.ts';

export const KEY_REQUIRED_PRESETS = new Set(['openrouter', 'openai', 'gemini', 'deepseek', 'new-api']);

const seedanceId = /^(?:doubao-)?seedance(?:[-.]|$)/i;

export function isSeedanceModel(model: string): boolean {
  return model.trim().replace(/^opendesign:/i, '').split('/').some(part => seedanceId.test(part));
}

export function isArkProvider(providerId: string, baseUrl: string): boolean {
  const endpoint = URL.parse(baseUrl);
  return /^(?:volcengine-)?ark(?:-|$)/i.test(providerId) ||
    Boolean(endpoint && /^ark\.[\w-]+\.volces\.com$/i.test(endpoint.hostname));
}

export function isArkVideoModel(providerId: string, baseUrl: string, model: string): boolean {
  // A catalog prefix or a provider path identifies the family for canvas
  // validation, but does not make that ID a native Ark model.
  return seedanceId.test(model) && isArkProvider(providerId, baseUrl);
}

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
