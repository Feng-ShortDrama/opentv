import { compatibleMediaFallback } from './compatible-provider.ts';
import { canonicalizeVideoMode, isModelAvailable, matchOpenDesignModel } from './model-capabilities.ts';
import { findCuratedModel, resolveModelAlias } from './model-presets.ts';
import { normalizeAudioMode, normalizeImageMode, normalizeVideoMode } from './node-validation.ts';
import type { CanvasNodeData, ModelDescriptor, ModelModality, NodeType, ProviderConfig } from './types.ts';

export function missingAccountModelMessage(
  modality: ModelModality | 'specialized',
  zh: boolean,
  missingProvider?: string | { name: string; disabled?: boolean },
): string {
  const provider =
    typeof missingProvider === 'string'
      ? { name: missingProvider, disabled: false }
      : missingProvider;
  if (modality === 'specialized') {
    if (provider?.name) {
      if (provider.disabled) {
        return zh
          ? `当前 OpenDesign 账号没有与此模式匹配的模型，且 ${provider.name} 渠道已停用。可以换一个可用模型，或在设置里启用 ${provider.name}。`
          : `No OpenDesign model matches this mode and ${provider.name} is disabled. Switch to an available model or re-enable ${provider.name} in Settings.`;
      }
      return zh
        ? `当前 OpenDesign 账号没有与此模式匹配的模型，且尚未配置 ${provider.name} API Key。可以换一个可用模型，或在设置里配置 ${provider.name} API Key。`
        : `No OpenDesign model matches this mode and ${provider.name} has no API key configured. Switch to an available model or configure a ${provider.name} API key in Settings.`;
    }
    return zh
      ? '当前 OpenDesign 账号没有与此模式匹配的模型。可以换一个可用模型，或在设置里配置自带 Key。'
      : 'No OpenDesign model matches this mode. Switch to an available model or configure your own API key in Settings.';
  }
  const label = { text: '文本', image: '图片', video: '视频', audio: '音频' }[modality];
  if (provider?.name) {
    if (provider.disabled) {
      return zh
        ? `当前 OpenDesign 账号没有可用的${label}模型，且 ${provider.name} 渠道已停用。可以换一个可用模型，或在设置里启用 ${provider.name}。`
        : `Your OpenDesign account has no available ${modality} models and ${provider.name} is disabled. Switch to an available model or re-enable ${provider.name} in Settings.`;
    }
    return zh
      ? `当前 OpenDesign 账号没有可用的${label}模型，且尚未配置 ${provider.name} API Key。可以换一个可用模型，或在设置里配置 ${provider.name} API Key。`
      : `Your OpenDesign account has no available ${modality} models and ${provider.name} has no API key configured. Switch to an available model or configure a ${provider.name} API key in Settings.`;
  }
  return zh
    ? `当前 OpenDesign 账号没有可用的${label}模型。可以换一个可用模型，或在设置里配置自带 Key。`
    : `Your OpenDesign account has no available ${modality} models. Switch to an available model or configure your own API key in Settings.`;
}

// Plain text and manually authored shots don't need inference. Leave other providers' pins alone.
export function accountModality(type: NodeType, data: Partial<CanvasNodeData>): ModelModality | undefined {
  if (type === 'editor' || type === 'stage3d') return;
  if (type === 'text' && !data.model && data.mode !== 'llm') return;
  if (type === 'script' && data.mode === 'manual' && data.scriptShots?.length) return;
  if (data.providerId && !['atlascloud', 'opendesign-account'].includes(data.providerId)) return;
  if (/^(local\/|fal:|wavespeed:)/.test(data.model ?? '')) return;
  return type === 'script' || type === 'director' ? 'text' : type;
}

export function accountCandidates(
  models: ModelDescriptor[],
  modality: ModelModality,
  data?: Partial<CanvasNodeData>,
) {
  const candidates = models.filter(m =>
    m.providerKind === 'opendesign-account' && m.modality === modality && isModelAvailable(m));
  if (modality !== 'audio' || !data) return candidates;
  const hasRole = data.mode || data.audioTrackKind || data.dialogueText || data.voiceId || data.speakerVoice;
  if (!hasRole && data.model) return candidates;
  const mode = normalizeAudioMode(data.mode, data.audioTrackKind, data.model);
  const matching = candidates.filter(model => model.categories.includes(mode.toUpperCase()) ||
    model.supportedModes?.includes(mode) ||
    (mode === 'text-to-sfx' && model.supportedModes?.includes('text-to-sound-effects')));
  return matching.length || hasRole ? matching : candidates;
}

export function matchAccountPreset(model: string, modality: ModelModality, candidates: ModelDescriptor[], mode?: string) {
  const resolved = resolveModelAlias(model);
  const videoMode = modality === 'video' ? accountVideoMode(mode, resolved) : undefined;
  const request = videoMode === 'video-extend' || videoMode === 'video-to-video' ? { mode: videoMode } : undefined;
  return matchOpenDesignModel(model, resolved, modality, candidates, request);
}

export function accountVideoMode(mode: string | undefined, resolvedModel: string) {
  const explicit = canonicalizeVideoMode(mode);
  return !explicit && resolvedModel.endsWith('/video-extend') ? 'video-to-video' : explicit;
}

function isSpecializedMode(mode: string): boolean {
  const videoMode = normalizeVideoMode(mode);
  return videoMode === 'lipsync' || videoMode === 'upscale' || videoMode === 'video-extend' ||
    normalizeImageMode(mode) === 'upscale';
}

export function requiresSpecializedModel(data: Partial<CanvasNodeData>): boolean {
  if (data.mode && isSpecializedMode(data.mode)) return true;
  const preset = data.model && findCuratedModel(data.model);
  if (!preset) return false;
  // The image upscaler also advertises image-to-image as its input format.
  if (preset.categories.includes('IMAGE-UPSCALE')) return true;
  const modes = preset.supportedModes;
  return Boolean(modes?.length && modes.every(isSpecializedMode));
}

export function missingAccountRequirement(
  modality: ModelModality,
  data: Partial<CanvasNodeData>,
  models: ModelDescriptor[],
  providers: ProviderConfig[],
) {
  const candidates = accountCandidates(models, modality, data);
  if (requiresSpecializedModel(data) && !matchAccountPreset(data.model ?? '', modality, candidates, data.mode)) {
    return 'specialized';
  }
  if (candidates.length || compatibleMediaFallback(providers, modality, data.model, data.providerId)) return;
  return modality;
}
