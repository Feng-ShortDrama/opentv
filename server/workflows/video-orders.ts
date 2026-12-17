import { videoOrderInputKey, videoOrderInputsChanged } from '../../shared/video-order-inputs.ts';
import type { CanvasDocument, CanvasNode, ProjectMetadata, VideoOrder } from '../../shared/types.ts';

export { videoOrderInputKey, videoOrderInputsChanged };

// A superseded order stays recoverable from Jobs, but runs no longer check it.
export function outstandingVideoOrder(project: ProjectMetadata, canvasId: string, nodeId: string) {
  return project.videoOrders?.findLast(order => order.canvasId === canvasId && order.nodeId === nodeId &&
    !order.supersededBy && (order.status === 'pending' || order.status === 'succeeded'));
}

// A run only checks the outstanding order while the node requests the same video.
export function restoreOnlyVideoOrder(project: ProjectMetadata, canvas: CanvasDocument, node: CanvasNode) {
  const order = node.type === 'video' ? outstandingVideoOrder(project, canvas.id, node.id) : undefined;
  return order && !videoOrderInputsChanged(order, project, canvas, node) ? order : undefined;
}

// Keep the existing manual recovery requirement for settled guarded downloads.
// A timeout can also be settled if a previous status check failed to download.
export function recoveringJobId(order?: VideoOrder) {
  return order && (order.status === 'pending' || order.waitTimedOut) ? order.jobId ?? order.id : undefined;
}
