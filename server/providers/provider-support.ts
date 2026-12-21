import type { ProviderConfig, ProviderEndpointExpectation, ModelDescriptor, ModelModality } from '../../shared/types.ts';
import { compatibleCatalog } from '../../shared/compatible-capabilities.ts';
import { compatibleVideoProtocol } from '../../shared/compatible-provider.ts';
import { currentGeneration } from '../generation-tracking.ts';
import { MissingProviderCredentialsError, ModelUnavailableError } from './errors.ts';
import { detectLocalVideoEngine } from './local-video.ts';
import { providerH3Model } from './local-video-models.ts';
import { LocalImageError, unavailableLocalImage } from './local-image.ts';
import { localFailure } from './local-diagnostics.ts';

// This is a preflight check only. Non-Ark models still need an exact video
// catalog or custom model match before dispatch.
export function canResolveCompatibleVideo(provider: ProviderConfig, model: string) {
  const protocol = compatibleVideoProtocol(provider.id, provider.baseUrl ?? '', model);
  if (protocol === 'runway-video-upscale' || protocol === 'openrouter-video-upscale') return Boolean(provider.apiKey?.trim());
  return protocol !== 'unsupported' && (protocol !== 'openai-videos' || Boolean(provider.apiKey?.trim()));
}

// An unavailable catalog cannot establish a generic sender. Only exact pinned
// native IDs have a known protocol without a row. Manual overrides still win.
export function pinnedCompatibleVideo(provider: ProviderConfig | undefined, id: string, models: ModelDescriptor[]) {
  if (provider?.kind !== 'openai-compatible' || !provider.apiKey?.trim() || !provider.baseUrl) return;
  const listed = models.find(m => m.providerId === provider.id && m.id === id);
  if (listed) return listed.modality === 'video' && listed.available !== false ? listed : undefined;
  const protocol = compatibleVideoProtocol(provider.id, provider.baseUrl, id);
  if (protocol !== 'agnes-video' && protocol !== 'ark-video') return;
  const channel = { providerId: provider.id, baseUrl: provider.baseUrl, customModels: provider.customModels };
  return compatibleCatalog(channel, new Map([[id, {}]])).find(m => m.id === id && m.modality === 'video' && m.available !== false);
}

// Known incompatibilities are preflight failures. Marking a request as dispatched
// before these checks would leave the node waiting for a job that never existed.
export function checkProviderSupport(provider: ProviderConfig, modality: ModelModality, modelId = '') {
  const engine = provider.kind === 'local-video' ? detectLocalVideoEngine(provider) : undefined;
  const trace = currentGeneration();
  if (trace && engine) trace.localEngine = engine;
  if (engine && !provider.enabled && modality === 'image' && !modelId) unavailableLocalImage(provider.id);
  const local = providerH3Model(provider, modelId);
  const unsupported = provider.kind === 'imagineart' ? modality === 'text' || modality === 'audio'
    : provider.kind === 'local-video'
    ? modality === 'audio' || modality === 'text' ||
      (modality === 'image' && (engine === 'h3c' || engine === 'h3-ncnn')) ||
      Boolean(local && local.modality !== modality)
    : provider.kind === 'openai-compatible' && modality === 'video' && !canResolveCompatibleVideo(provider, modelId);
  if (unsupported) {
    const error = new MissingProviderCredentialsError(`Provider "${provider.id}" does not support ${modality} generation.`);
    if (engine) {
      trace?.resolved(modelId, provider.id, provider.kind);
      if (modality === 'image' && (!modelId || local?.modality === 'image')) throw new LocalImageError('endpoint_unsupported');
      throw localFailure(error, 'unsupported');
    }
    throw error;
  }
  if (provider.kind === 'openai-compatible' && !provider.baseUrl) {
    throw new MissingProviderCredentialsError(`Provider "${provider.id}" is missing baseUrl.`);
  }
}

// Count the payload before reading any files or marking a job as dispatched.
// The frame inputs can also be present in the reference list.
export function checkCompatibleLimits(model: ModelDescriptor, input: {
  image?: string | Buffer; lastImage?: string | Buffer; referenceImages?: (string | Buffer)[]; video?: string | Buffer;
}) {
  const limits = model.compatible?.declared;
  if (model.providerKind !== 'openai-compatible' || !limits) return;
  const { image, lastImage, referenceImages = [], video } = input;
  const count = Number(!!image) + Number(!!lastImage) +
    referenceImages.filter(ref => ref !== image && ref !== lastImage).length;
  if (limits.maxInputImages !== undefined && count > limits.maxInputImages) {
    throw new ModelUnavailableError(model.id, `${model.id} supports at most ${limits.maxInputImages} input images.`);
  }
  if (video && limits.maxInputVideos === 0) {
    throw new ModelUnavailableError(model.id, `${model.id} does not support input videos.`);
  }
}

export function localFallback(provider: ProviderConfig, id: string, modality: ModelModality): ModelDescriptor {
  return {
    id, name: id, displayName: `${id} (Local · Free)`,
    providerId: provider.id, providerKind: 'local-video', modality,
    categories: ['local', 'free'], costTier: 'budget-10x', priceUsd: 0, priceLabel: 'Local · Free',
  };
}

export function isConfigured(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function maskApiKey(key?: string): string | undefined {
  const trimmed = key?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}***`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export function endpointChanged(provider: ProviderConfig | undefined, input: ProviderEndpointExpectation): boolean {
  return input.expectedKind !== undefined &&
    (input.expectedKind !== provider?.kind || input.expectedBaseUrl !== provider?.baseUrl);
}

export function withDefaultKey(provider: ProviderConfig, fallback?: ProviderConfig): ProviderConfig {
  if (provider.credentialError || provider.apiKey?.trim() || !fallback?.apiKey || provider.kind !== fallback.kind ||
    (provider.baseUrl && provider.baseUrl.trim() !== fallback.baseUrl)) return provider;
  return { ...provider, apiKey: fallback.apiKey };
}

export function sanitizeProviderForClient(provider: ProviderConfig): ProviderConfig {
  const { apiKey, ...rest } = provider;
  const hasApiKey = Boolean(apiKey?.trim());
  const apiKeyPreview = maskApiKey(apiKey);
  return {
    ...rest,
    hasApiKey,
    ...(apiKeyPreview ? { apiKeyPreview } : {}),
  };
}

