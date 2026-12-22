import { ExecutionReceipt } from './execution-guard.ts';
import type { ProjectMetadata } from '../../shared/types.ts';
import type { VideoOrder } from '../../shared/types.ts';
export async function clearFailedVideoReceipt(project: ProjectMetadata, order: VideoOrder) {
  const jobId = order.jobId ?? order.id;
  if (project.videoOrders?.some(other => (other.jobId ?? other.id) === jobId && other.status !== 'failed')) return;
  await new ExecutionReceipt(project.rootDir, order.canvasId, order.nodeId).clearIfPending(jobId);
}

// A crash between takes leaves no outstanding order to drive recovery.
// Under the video lock, close only this node's fully settled batch. A saved
// take consumes the original operation key even when later takes failed.
export async function finishInterruptedBatch(project: ProjectMetadata, receipt: ExecutionReceipt, canvasId: string, nodeId: string) {
  const pending = await receipt.pendingJob();
  if (!pending) return;
  const orders = project.videoOrders?.filter(o => o.canvasId === canvasId && o.nodeId === nodeId && o.jobId === pending);
  if (!orders?.length || !orders.every(o => o.batch && (o.status === 'saved' || o.status === 'failed'))) return;
  const saved = orders.find(o => o.status === 'saved');
  await receipt.finishRecovered(pending, saved?.completionDigest);
}
