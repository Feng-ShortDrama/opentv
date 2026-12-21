import { localH3Model } from './local-video-models.ts';
import { isArkProvider } from '../../shared/compatible-provider.ts';
import { BAILIAN_VIDEO_SPECS, bailianVideoSpec, isBailianBaseUrl } from '../../shared/bailian.ts';
import { matchOpenDesignModel } from '../../shared/model-capabilities.ts';
import { findCuratedModel } from '../../shared/model-presets.ts';
import type { ModelDescriptor, ProviderConfig } from '../../shared/types.ts';

export interface MediaRequest {
  model: string;
  providerId?: string;
  prefix?: string;
  /** Soft route: use this provider only when its loaded catalog has a matching usable model. */
  preferredProviderId?: string;
}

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
  const readyBailianId = !providerId && !prefix && bailianVideoSpec(raw)
    ? providers.find(p => p.enabled && !p.credentialError && p.kind === 'openai-compatible' &&
      isBailianBaseUrl(p.baseUrl) && (p.hasApiKey || Boolean(p.apiKey?.trim())))?.id
    : undefined;
  // Documented models are always advertised by a ready Bailian provider, so claim
  // those aliases outright. Variants that only exist when a catalog lists them
  // (e.g. AtlasCloud's happywan-prime alias) are a soft preference checked against
  // the loaded models, so a Bailian provider without a matching model cannot win.
  const exactBailianProviderId = readyBailianId && BAILIAN_VIDEO_SPECS.some(spec => spec.id === raw)
    ? readyBailianId : undefined;
  const preferredProviderId = readyBailianId && !exactBailianProviderId ? readyBailianId : undefined;
  if (!providerId || !compatible(providerId)) {
    if (providerId && providerId !== 'atlascloud' && providerId !== 'opendesign-account' && !prefix) return;
    if (findCuratedModel(raw)?.modality === modality || /^(local\/|opendesign:|fal:|wavespeed:)/.test(raw)) {
      if (exactBailianProviderId) return { model: raw, providerId: exactBailianProviderId, prefix };
      return preferredProviderId ? { model: raw, prefix, preferredProviderId } : undefined;
    }
  }
  return {
    model: raw,
    providerId: exactBailianProviderId ?? providerId,
    prefix,
    ...(preferredProviderId ? { preferredProviderId } : {}),
  };
}

export function matchMedia(models: ModelDescriptor[], modality: string, request: MediaRequest, incomplete = false, account: ModelDescriptor[] = []) {
  const { model, prefix } = request;
  let { providerId } = request;
  if (!providerId && request.preferredProviderId) {
    const lower = model.toLowerCase();
    const usable = models.some(entry => entry.providerId === request.preferredProviderId && entry.modality === modality &&
      entry.available !== false && (entry.id === model || entry.aliases?.some(alias => alias.toLowerCase() === lower)));
    if (usable) providerId = request.preferredProviderId;
  }
  if (!providerId && incomplete) return { model, providerId, entry: undefined, conflict: false };
  const candidates = models.filter(entry => entry.modality === modality && (!providerId || entry.providerId === providerId));
  // A keyless compatible endpoint can serve text and images, but cannot own a video job.
  const eligible = (entries: ModelDescriptor[]) => {
    if (modality !== 'video' || providerId || entries.length < 2) return entries;
    return entries.filter(entry => entry.providerKind !== 'openai-compatible' || entry.available !== false);
  };
  const exact = candidates.filter(entry => entry.id === model);
  if (!exact.length && prefix && !models.some(item => item.id === model && (!providerId || item.providerId === providerId))) {
    const bare = model.slice(prefix.length + 1);
    const entry = candidates.find(item => item.providerId === prefix && item.id === bare);
    return { entry, model: bare, providerId: prefix, conflict: !bare || Boolean(providerId && providerId !== prefix) };
  }
  const matches = exact.length ? exact : candidates.filter(entry => entry.aliases?.some(alias => alias.toLowerCase() === model.toLowerCase()));
  const routes = eligible(matches);
  let entry = routes.length === 1 ? routes[0] : undefined;
  if (!matches.length && !prefix && account.length) {
    entry = account.find(item => item.modality === modality && item.id === `opendesign:${model}`);
    if (!entry && modality === 'audio' && model === 'elevenlabs/v3/text-to-speech') {
      entry = matchOpenDesignModel(model, model, modality, account);
    }
  }
  return { entry, model: entry?.id ?? model, providerId: entry?.providerId ?? providerId, conflict: false };
}

export function missingMediaModel(providerId: string | undefined, modality: string, model: string) {
  const provider = providerId ? `Provider "${providerId}"` : 'The current catalog';
  if (modality === 'audio') return `${provider} has no available TTS model${model ? ` for "${model}"` : ''}. 当前渠道无法合成此配音，请选择支持 TTS 的可用模型。`;
  return `${provider} does not support ${modality} model "${model}". 请在对应渠道中选择可用模型。`;
}
