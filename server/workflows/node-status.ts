import type { CanvasNodeData } from '../../shared/types.ts';

export const transientExecutionKeys = new Set([
  'status', 'lastJobId', 'lastDurationMs', 'errorMessage', 'errorCode', 'rejectedImage',
  'stale', 'staleReason', 'staleSince',
]);

export function classifyNodeStatusPatch(extra: Partial<CanvasNodeData>) {
  for (const key of Object.keys(extra)) {
    if (key !== 'adaptFrameReview' && !transientExecutionKeys.has(key)) return 'node_output';
  }
  return 'transient';
}
