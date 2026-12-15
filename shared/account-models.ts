import { isModelAvailable, matchOpenDesignModel } from './model-capabilities.ts';
import { resolveModelAlias } from './model-presets.ts';
import type { CanvasNodeData, ModelDescriptor, ModelModality, NodeType } from './types.ts';

export function missingAccountModelMessage(modality: ModelModality, zh: boolean): string {
  const label = { text: '文本', image: '图片', video: '视频', audio: '音频' }[modality];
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

export function accountCandidates(models: ModelDescriptor[], modality: ModelModality) {
  return models.filter(m => m.providerKind === 'opendesign-account' && m.modality === modality && isModelAvailable(m));
}

export function matchAccountPreset(model: string, modality: ModelModality, candidates: ModelDescriptor[]) {
  return matchOpenDesignModel(model, resolveModelAlias(model), modality, candidates);
}
