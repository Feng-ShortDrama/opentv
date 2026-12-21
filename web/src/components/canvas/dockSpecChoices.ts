import { compatibleImageCount } from '../../../../shared/compatible-image-inputs.ts';
import { customGptSize } from '../../../../shared/image-ratios.ts';
import {
  canonicalizeImageMode, getAllowedAspectRatios, getAllowedDurations, getAllowedResolutions, reconcileNodeParamsForModel,
} from '../../../../shared/model-capabilities.ts';
import type { CanvasDocument, CanvasNode, ModelDescriptor, StoryEntity } from '../../../../shared/types.ts';

export function dockSpecChoices(node: CanvasNode, model?: ModelDescriptor, canvas?: CanvasDocument, entities?: StoryEntity[]) {
  const gptSizes = node.type === 'image' && model?.providerKind === 'openai-compatible' &&
    model.compatible?.protocol !== 'ark-images' && customGptSize(model.id);
  const autoSize = gptSizes && node.data.aspectRatio === 'auto';
  const specMode = gptSizes && (canonicalizeImageMode(node.data.mode) === 'image-to-image' ||
    compatibleImageCount(node, canvas, undefined, model.supportsReferenceImages ? entities : undefined))
    ? 'image-to-image' : node.data.mode;
  return {
    autoSize, specMode,
    allowedAspectRatios: getAllowedAspectRatios(node.type, model, specMode),
    allowedResolutions: autoSize ? [] : getAllowedResolutions(node.type, model, node.data.aspectRatio, specMode),
    allowedDurations: getAllowedDurations(model),
  };
}

export function reconcileDockSelection(node: CanvasNode, model?: ModelDescriptor, effectiveModel?: ModelDescriptor,
  canvas?: CanvasDocument, entities?: StoryEntity[]) {
  const { data } = node;
  const { specMode } = dockSpecChoices(node, model, canvas, entities);
  const patch = reconcileNodeParamsForModel(node.type, { ...data, mode: specMode }, model);
  // Keep saved settings visible until the user switches models, chooses replacements or confirms a run.
  if (node.type === 'video' && model?.providerKind === 'opendesign-account' && model.id === effectiveModel?.id) {
    if (data.durationSec !== undefined) delete patch.durationSec;
    if (data.resolution !== undefined) delete patch.resolution;
  }
  return patch;
}
