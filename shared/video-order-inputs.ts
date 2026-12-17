import { collectConsumedNodeMediaRefs } from './node-validation.ts';
import type { CanvasDocument, CanvasNode, ProjectMetadata, VideoOrder } from './types.ts';

type ProjectInputs = Pick<ProjectMetadata, 'aspectRatio' | 'entities'>;

declare module './types.ts' {
  interface VideoOrder {
    /** Request settings at submission. See `videoOrderInputKey`. */
    inputKey?: string;
    /** Job ID of a new order the user confirmed while this one was still unconfirmed.
     * This order stays recoverable, but runs no longer check it and its video
     * does not replace the newer result. */
    supersededBy?: string;
  }
}

function modelKey(model?: string) {
  return model?.trim().replace(/^opendesign:/i, '').toLowerCase() || undefined;
}

/**
 * Request settings that change what a video order generates: model, mode,
 * duration, resolution, aspect ratio and the consumed frames or reference media.
 * The prompt is excluded, so a rerun with an edited prompt still only checks the
 * original order. The key is stored on the order and compared on the next run.
 */
export function videoOrderInputKey(project: ProjectInputs, canvas: CanvasDocument | undefined, node: CanvasNode): string {
  const { model, mode, durationSec, resolution, aspectRatio } = node.data;
  const media = collectConsumedNodeMediaRefs(canvas, node, { entities: project.entities })
    .map(ref => [ref.sourceProjectId ?? '', ref.kind, ref.relativePath]);
  return JSON.stringify([
    modelKey(model) ?? '', mode ?? '', durationSec ?? 5, resolution ?? '',
    aspectRatio ?? project.aspectRatio ?? '9:16', media,
  ]);
}

/**
 * Whether the node now requests something other than the order. Orders created
 * before the key was stored only compare an explicitly selected model.
 */
export function videoOrderInputsChanged(
  order: Pick<VideoOrder, 'inputKey' | 'take'>,
  project: ProjectInputs,
  canvas: CanvasDocument | undefined,
  node: CanvasNode,
): boolean {
  if (order.inputKey) return order.inputKey !== videoOrderInputKey(project, canvas, node);
  const current = modelKey(node.data.model);
  return Boolean(current && current !== modelKey(order.take?.modelId));
}
