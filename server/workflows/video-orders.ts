import { randomUUID } from 'node:crypto';
import { isVideoEditOrder, outstandingVideoOrder, videoOrderInputKey, videoOrderInputsChanged } from '../../shared/video-order-inputs.ts';
import type { CanvasDocument, CanvasNode, ProjectMetadata, VideoOrder } from '../../shared/types.ts';

export { isVideoEditOrder, outstandingVideoOrder, videoOrderInputKey, videoOrderInputsChanged };

// Workflow runs cannot confirm a replacement edit. Recover it before validating the new draft.
export function restoreOnlyVideoOrder(project: ProjectMetadata, canvas: CanvasDocument, node: CanvasNode) {
  const order = node.type === 'video' ? outstandingVideoOrder(project, canvas.id, node.id) : undefined;
  return order && (isVideoEditOrder(order) || !videoOrderInputsChanged(order, project, canvas, node)) ? order : undefined;
}

// Keep the existing manual recovery requirement for settled guarded downloads.
// A timeout can also be settled if a previous status check failed to download.
export function recoveringJobId(order?: VideoOrder) {
  return order && (order.compatible || order.status === 'pending' || order.waitTimedOut) ? order.jobId ?? order.id : undefined;
}

// Persist the next gateway attempt only after a definite refusal, scoped to the rejecting channel.
export function editReplacement(order: VideoOrder | undefined, save: (order: VideoOrder) => Promise<void>, rotateSync = false) {
  if (!order || !isVideoEditOrder(order)) return;
  return {
    rotateSync, attempts: order.replacementAttempts,
    rejected: (channel: string) => save({ ...order, replacementAttempts: { ...order.replacementAttempts, [channel]: randomUUID() } }),
  };
}
