import { arkImageFeatures, compatibleImageSpec } from './ark-image.ts';
import copy from './compatible-failure.json' with { type: 'json' };
import { compatibleVideoProtocol, isArkProvider, requiresCompatibleKey } from './compatible-provider.ts';
import { canonicalizeAudioRequest, canonicalizeImageMode, canonicalizeVideoMode } from './model-capabilities.ts';
import type { CanvasNodeData, ModelCatalogWarning, ModelDescriptor, ModelModality, ProviderConfig } from './types.ts';

export type CompatibleFailure =
  | { code: 'image_limit'; limit: number }
  | { code: 'unsupported_scale'; scale: number }
  | { code: 'unconfirmed' | 'missing_endpoint' | 'editing_unsupported' | 'missing_source'
      | 'disabled' | 'missing_key' | 'stale_catalog' | 'unsupported_spec' };

export const compatibleFailureCopy = { ...copy, 'ja-JP': copy['en-US'], 'ko-KR': copy['en-US'] };

export function compatibleFailureMessage(failure: CompatibleFailure, messages: typeof copy['en-US'], name = '') {
  if (failure.code === 'image_limit') return failure.limit === 1 ? messages.single_image
    : messages.image_limit.replace('{limit}', String(failure.limit));
  if (failure.code === 'unsupported_scale') return messages.unsupported_scale.replace('{scale}', String(failure.scale));
  return messages[failure.code].replace('{name}', () => name);
}

// Only the resolved protocol is authoritative. An unknown alias can claim edits
// in /models without having a sender configured for it.
export function editFailure(model: ModelDescriptor): CompatibleFailure {
  const info = model.compatible;
  const declared = info?.declared;
  if (declared?.supportsImageEdits === false || declared?.supportsReferenceImages === false ||
      declared?.maxInputImages === 0 || info?.protocol === 'ark-images') return { code: 'editing_unsupported' };
  if (info?.source === 'manual' || info?.source === 'known' || info?.protocol?.startsWith('openai-images-edit')) {
    return { code: 'missing_endpoint' };
  }
  return { code: 'unconfirmed' };
}

// These messages are produced by catalog discovery before a key is saved.
export function isCompatibleKeyDisable(reason?: string) {
  return /API key is missing|requires? an API key/i.test(reason ?? '');
}

function bareId(providerId: string, modelId: string) {
  const raw = modelId.trim();
  return raw.startsWith(providerId + '/') ? raw.slice(providerId.length + 1).trim() : raw;
}

function nativeVideo(provider: ProviderConfig, id: string, entry?: ModelDescriptor) {
  const protocol = entry?.compatible?.protocol;
  const resolved = entry && (protocol === 'ark-video' || protocol === 'agnes-video') ? entry.id : id;
  const sender = compatibleVideoProtocol(provider.id, provider.baseUrl ?? '', resolved);
  return sender === 'ark-video' || sender === 'agnes-video';
}

export function compatibleFailure(input: {
  provider: ProviderConfig;
  model?: ModelDescriptor;
  modality: ModelModality;
  data: Partial<CanvasNodeData>;
  images?: number;
  warnings: readonly ModelCatalogWarning[];
  catalogError?: boolean;
}): CompatibleFailure | undefined {
  const { provider, model, modality, data, images, warnings } = input;
  const { id, baseUrl = '' } = provider;
  const info = model?.compatible;
  if (provider.credentialError) return { code: 'missing_key' };
  const keyedAudio = info?.protocol === 'elevenlabs-music' || info?.protocol === 'elevenlabs-sfx';
  const needsKey = requiresCompatibleKey(id, baseUrl) || modality === 'video' || keyedAudio;
  const hasKey = Boolean(provider.hasApiKey || provider.apiKey?.trim());
  const missingKey = needsKey && !hasKey;
  if (!provider.enabled && !missingKey) return { code: 'disabled' };
  if (!baseUrl.trim()) return { code: 'missing_endpoint' };
  if (missingKey) return { code: 'missing_key' };
  // Retained models can still explain a block more precisely than a discovery failure.
  let catalogFailure: CompatibleFailure | undefined;
  if (info?.source !== 'manual' && (input.catalogError || warnings.some(w => w.providerId === id &&
      (!w.modality || w.modality === modality) && (w.code === 'provider_catalog_failed' || w.code === 'media_catalog_failed')))) {
    // Native video senders can resolve a pinned ID offline. Keep any cached row's restrictions.
    if (modality !== 'video' || data.providerId !== id || !data.model ||
        !nativeVideo(provider, bareId(id, data.model), model)) catalogFailure = { code: 'stale_catalog' };
  }
  if (!model) return catalogFailure;
  if (info?.declared?.available === false) return { code: 'disabled' };
  if (info && (info.protocol === 'unsupported' || !model.supportedModes?.length)) return { code: 'missing_endpoint' };
  if (model.available === false && !(hasKey && isCompatibleKeyDisable(model.disabledReason))) return { code: 'disabled' };
  const mode = canonicalizeImageMode(data.mode);
  if (modality === 'image' && mode !== 'upscale' && (images || mode === 'image-to-image') &&
      info && !model.supportedModes?.includes('image-to-image')) return editFailure(model);

  if (modality !== 'image') {
    // Do not guess a video mode from an incomplete graph.
    const requested = modality === 'video' ? canonicalizeVideoMode(data.mode)
      : canonicalizeAudioRequest(data.mode, data.audioTrackKind);
    if (info && requested && !model.supportedModes?.includes(requested)) return { code: 'missing_endpoint' };
    const limit = info?.declared?.maxInputImages;
    if (requested === 'reference-to-video' && images && limit && images > limit) return { code: 'image_limit', limit };
    return catalogFailure;
  }
  const ark = isArkProvider(id, baseUrl);
  const features = ark ? arkImageFeatures(model.id, model) : undefined;
  if (mode === 'upscale' && !features?.supportedModes.includes('upscale')) return { code: 'missing_endpoint' };

  // Ignore only the stale credential flag. The sender still checks mode, image count and size.
  const entry = model.available === false ? { ...model, available: true } : model;
  const { error, inputError } = compatibleImageSpec(id, baseUrl, entry, data, images);
  if (!error && inputError) return { code: 'missing_source' };
  const scales = model.capabilities?.outscales;
  if (mode === 'upscale' && data.outscale !== undefined && scales?.length && !scales.includes(data.outscale)) {
    return { code: 'unsupported_scale', scale: data.outscale };
  }
  if (!error) return catalogFailure;
  const limit = mode === 'upscale' ? 1 : ark ? features?.capabilities.maxInputImages
    : Math.min(16, model.capabilities?.maxInputImages ?? 16);
  if (images && limit && images > limit) return { code: 'image_limit', limit };
  if (!ark && mode !== 'upscale' && (images || mode === 'image-to-image')) return editFailure(model);
  const required = mode === 'upscale' ? mode : images || mode === 'image-to-image' ? 'image-to-image' : 'text-to-image';
  if (info && !model.supportedModes?.includes(required)) return { code: 'missing_endpoint' };
  return { code: 'unsupported_spec' };
}
