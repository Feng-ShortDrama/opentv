import { classifyTrackingError } from '../../shared/tracking-config.ts';
import { NodeValidationError } from '../../shared/node-validation.ts';
import { structuredTrackingError } from '../../shared/tracking-error.ts';
import type { CanvasNode, WorkflowJob } from '../../shared/types.ts';
import type { NodeFailure } from '../../shared/workflow-scope.ts';
import { FailedVideoOrderReplayError, VideoPendingError, VideoRecoveryAccessError } from '../providers/errors.ts';
import { OpenDesignMediaError, VideoSubmissionUnknownError } from '../providers/opendesign.ts';

// Both media loops assign the cumulative estimate (including zero) only
// after a generation returns. A later rejection cannot undo that result.
export function batchWarning(node: CanvasNode, possibleCharge: boolean) {
  if (!possibleCharge || (node.type !== 'image' && node.type !== 'video')) return 0;
  const count = Math.min(4, Math.round(node.data.batchCount ?? 1));
  return count > 1 ? count : 0;
}

function reason(error: unknown, taskId?: string): NodeFailure['reason'] {
  if (taskId || error instanceof VideoPendingError || error instanceof VideoSubmissionUnknownError ||
      error instanceof FailedVideoOrderReplayError || error instanceof VideoRecoveryAccessError ||
      (error instanceof OpenDesignMediaError && error.status === 409)) return 'order';
  if (error instanceof NodeValidationError) {
    return error.code?.includes('_missing_') || error.code === 'media_input_missing' ? 'input' : 'other';
  }
  if (structuredTrackingError(error) === 'insufficient_balance') return 'balance';
  switch (classifyTrackingError(error)) {
    case 'network': case 'timeout': return 'network';
    case 'input_policy_rejected': case 'output_policy_rejected': case 'content_policy': return 'policy';
    default: return 'other';
  }
}

// Keep the exact receipt that triggered confirmation. The workflow's initial
// project snapshot may contain an unrelated, already resolved timeout.
export class VideoOrderConfirmationError extends NodeValidationError {
  readonly taskId: string;

  constructor(message: string, taskId: string) {
    super(message);
    this.taskId = taskId;
  }
}

export function nodeFailure(node: CanvasNode, error: unknown, child?: WorkflowJob): NodeFailure {
  const taskId = error instanceof VideoOrderConfirmationError ? error.taskId : child?.videoTask?.taskId;
  return { nodeId: node.id, jobId: child?.id, reason: reason(error, taskId), taskId, batchWarning: child?.batchWarning };
}
