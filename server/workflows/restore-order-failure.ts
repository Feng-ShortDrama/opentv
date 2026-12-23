import { inputImageCode, inputImageMessage } from '../../shared/content-policy.ts';
import type { CanvasDocument, CanvasNode, NodeStatus, ProjectMetadata, VideoOrder } from '../../shared/types.ts';
import type { ProjectAccess } from '../projects/source-access.ts';
import { CanvasRevisionConflictError, type ProjectStore } from '../projects/store.ts';
import { ExecutionRevision } from './execution-guard.ts';
import { videoOrderOwner } from '../../shared/video-order-inputs.ts';
import { recoveryWarning } from './failure-summary.ts';
import { settledIdleStatus } from './node-status.ts';
import { matchesOrderImages } from './run-review.ts';

type WriteStatus = (projectId: string, canvasId: string, nodeId: string, status: NodeStatus,
  extra: (node: CanvasNode) => Partial<CanvasNode['data']>, expectedJobId: string | undefined | ((node: CanvasNode) => string), revision: ExecutionRevision) => Promise<CanvasDocument>;

export async function restoreOrderFailure(store: ProjectStore, original: ProjectMetadata, order: VideoOrder,
  message: string, revision: ExecutionRevision, write: WriteStatus, canAccessProject?: ProjectAccess,
  workflow?: { jobId: string; continueAfterFailure: boolean }) {
  const { canvasId, nodeId, imageInputs } = order;
  const projectId = original.id;
  const status = order.status;
  const code = message === inputImageCode ? inputImageCode : undefined;
  const patch = (existing: CanvasNode): Partial<CanvasNode['data']> => ({
    batchWarning: recoveryWarning(order, original.videoOrders, !!code && !order.actualCostUsd, existing.data),
    ...(code && { errorCode: code, ...(imageInputs && { rejectedImage: imageInputs }) }),
    errorMessage: code ? inputImageMessage : message,
  });
  for (let attempt = 0; ; attempt++) {
    const project = await store.getProject(projectId);
    if (!project.canvases.some(c => c.id === canvasId)) return { status, code, detached: true };
    const current = project.videoOrders?.find(item => item.id === order.id);
    const superseded = !current || !!current.supersededBy;
    if (!superseded && (!code || !imageInputs)) {
      const canvas = await write(projectId, canvasId, nodeId, 'error', patch, node => videoOrderOwner(order, node.data), revision);
      return { status, canvas, code };
    }
    const canvas = await store.getCanvas(projectId, canvasId);
    const node = canvas.nodes.find(n => n.id === nodeId);
    if (node?.type !== 'video' || node.data.lastJobId !== (workflow?.jobId ?? videoOrderOwner(order, node.data))) {
      return { status, canvas, code, detached: true };
    }
    const detached = superseded || !await matchesOrderImages(store, project, canvas, node, order, canAccessProject);
    if (detached && (!workflow || workflow.continueAfterFailure || node.data.status !== 'queued')) {
      return { status, canvas, code, detached: true };
    }
    try {
      const saved = await write(projectId, canvasId, nodeId, detached ? settledIdleStatus(node) : 'error',
        detached ? () => ({ errorMessage: undefined }) : patch,
        node.data.lastJobId, revision.current === undefined ? new ExecutionRevision(canvas.revision) : revision);
      return { status, canvas: saved, code, detached };
    } catch (error) {
      // Recheck a concurrent canvas edit without polling the provider again.
      if (!(error instanceof CanvasRevisionConflictError) || revision.current !== undefined || attempt >= 15) throw error;
    }
  }
}
