import { collectConsumedNodeMediaRefs } from './node-validation.ts';
import type { CanvasDocument, CanvasNode, StoryEntity } from './types.ts';

declare module './types.ts' {
  interface CanvasNodeData {
    rejectedImage?: { key: string; digest?: string };
  }
  interface VideoOrder {
    imageInputs?: CanvasNodeData['rejectedImage'];
  }
}

export function imageInputKey(canvas: CanvasDocument | null | undefined, node: CanvasNode, entities?: readonly StoryEntity[]) {
  const images = collectConsumedNodeMediaRefs(canvas ?? undefined, node, { entities })
    .filter(ref => ref.kind === 'image')
    .map(ref => JSON.stringify([ref.sourceProjectId, ref.relativePath]));
  return JSON.stringify([...new Set(images)].sort());
}

export function unchangedRejectedImage(canvas: CanvasDocument | null | undefined, node: CanvasNode, entities?: readonly StoryEntity[]) {
  return !!node.data.rejectedImage && node.data.rejectedImage.key === imageInputKey(canvas, node, entities);
}
