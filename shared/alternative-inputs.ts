import { compatibleImageCount } from './compatible-image-inputs.ts';
import { canonicalizeImageMode, canonicalizeVideoMode } from './model-capabilities.ts';
import { canvasMediaInputs, getOrderedIncomingEntries, resolveFirstLastFrameEntries } from './node-validation.ts';
import type { CanvasDocument, CanvasNode, StoryEntity } from './types.ts';

export type AlternativeGraph = Pick<CanvasDocument, 'nodes' | 'edges' | 'consistencyLock'>;

export function pendingMediaNodes(canvas?: AlternativeGraph) {
  return new Set(canvas?.nodes.filter(({ type, data }) =>
    ['image', 'video', 'audio', 'editor'].includes(type) && !data.outputAssets?.length &&
    (!data.inputAssets?.length || data.prompt?.trim() || data.dialogueText?.trim() ||
      (type === 'image' && canonicalizeImageMode(data.mode) === 'upscale') ||
      (type === 'video' && ['upscale', 'lipsync', 'video-extend'].includes(canonicalizeVideoMode(data.mode) ?? ''))),
  ).map(node => node.id));
}

export function alternativeInputs(
  node: CanvasNode, canvas?: AlternativeGraph, planned?: ReadonlySet<string>, entities?: readonly StoryEntity[],
  includeOptionalLocks = false,
) {
  planned ??= pendingMediaNodes(canvas);
  const media = canvasMediaInputs(node, getOrderedIncomingEntries(canvas, node.id), planned);
  const { firstFrame, lastFrame } = resolveFirstLastFrameEntries(media.imageEntries);
  const common = { videos: media.directVideoCount, audio: media.directAudioCount };
  if (node.type === 'image') {
    const directImages = compatibleImageCount(node, canvas, planned);
    const images = canvas?.consistencyLock?.locked && (directImages || includeOptionalLocks)
      ? compatibleImageCount(node, canvas, planned, entities) : directImages;
    return { ...common, images, directImages };
  }
  let images = media.imageEntries.length;
  if (node.type === 'video' && images && canonicalizeVideoMode(node.data.mode) === 'reference-to-video') {
    images = compatibleImageCount(node, canvas, planned, entities) ?? images;
  }
  return { ...common, images, firstFrame: Boolean(firstFrame), lastFrame: Boolean(lastFrame) };
}
