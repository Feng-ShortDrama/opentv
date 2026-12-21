import { compatibleImageCount } from '../../../../shared/compatible-image-inputs.ts';
import { customGptSize } from '../../../../shared/image-ratios.ts';
import { canonicalizeImageMode, getAllowedAspectRatios, getAllowedDurations, getAllowedResolutions } from '../../../../shared/model-capabilities.ts';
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
