import { localH3Model } from './local-video-models.ts';
import { isArkProvider } from '../../shared/compatible-provider.ts';
import type { MediaRequest } from '../../shared/media-model.ts';
import { findCuratedModel } from '../../shared/model-presets.ts';
import type { ProviderConfig } from '../../shared/types.ts';

export { matchMedia, type MediaRequest } from '../../shared/media-model.ts';

export function mediaRequest(providers: ProviderConfig[], modality: string, model?: string, providerId?: string): MediaRequest | undefined {
  const compatible = (id: string) => isArkProvider(id, '') || providers.some(p => p.kind === 'openai-compatible' && p.id === id);
  const raw = typeof model === 'string' ? model.trim() : '';
  if (!raw && !(modality === 'audio' && providerId && compatible(providerId))) return;
  // Graph reports also call this classifier with offline provider placeholders.
  // Leave binding validation to the resolver and keep explicit compatible routes.
  if (localH3Model(raw) && (!providerId || !compatible(providerId))) return;
  const slash = raw.indexOf('/');
  const first = slash > 0 ? raw.slice(0, slash) : '';
  const prefix = first && compatible(first) ? first : undefined;
  if (!providerId || !compatible(providerId)) {
    if (providerId && providerId !== 'atlascloud' && providerId !== 'opendesign-account' && !prefix) return;
    if (findCuratedModel(raw)?.modality === modality || /^(local\/|opendesign:|fal:|wavespeed:|imagineart:)/.test(raw)) return;
  }
  return { model: raw, providerId, prefix };
}

export function missingMediaModel(providerId: string | undefined, modality: string, model: string) {
  const provider = providerId ? `Provider "${providerId}"` : 'The current catalog';
  if (modality === 'audio') return `${provider} has no available TTS model${model ? ` for "${model}"` : ''}. 当前渠道无法合成此配音，请选择支持 TTS 的可用模型。`;
  return `${provider} does not support ${modality} model "${model}". 请在对应渠道中选择可用模型。`;
}
