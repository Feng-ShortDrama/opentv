import type { CanvasNodeData, WorkflowJob } from '../../../../../shared/types.ts';

export function failedBatchCount(data: CanvasNodeData, nodeId: string, jobs: WorkflowJob[],
  projectId?: string | null, canvasId?: string | null) {
  if (!data.lastJobId) return;
  if (data.failedBatch?.jobId === data.lastJobId) return data.failedBatch.count;
  // A workflow finishing later can report an earlier skip. Prefer the
  // specific attempt even when the child aged out of the recent jobs list.
  const child = jobs.find(job => job.id === data.lastJobId);
  if (child?.batchWarning !== undefined) return child.batchWarning;
  let skipped = false;
  for (const job of jobs) {
    if (job.projectId !== projectId || job.canvasId !== canvasId) continue;
    const failure = job.nodeFailures?.find(f => f.nodeId === nodeId);
    if (failure?.jobId === data.lastJobId && failure.batchWarning !== undefined) return failure.batchWarning;
    if (failure?.reason === 'skipped') skipped = true;
  }
  const count = Math.min(4, Math.round(data.batchCount ?? 1));
  return !skipped && count > 1 ? count : undefined;
}
