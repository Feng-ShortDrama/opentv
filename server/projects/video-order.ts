import { FailedVideoOrderReplayError } from '../providers/errors.ts';
import type { ProjectMetadata, VideoOrder } from '../../shared/types.ts';

// The project lock covers the provisional order, task ID and first settlement.
export function settleVideoOrder(project: ProjectMetadata, order: VideoOrder, deltaUsd: number, conflictMessage: string) {
  const orders = (project.videoOrders ??= []);
  let index = orders.findIndex(o => order.taskId && o.taskId === order.taskId && o.accountHash === order.accountHash
    && o.workspaceId === order.workspaceId);
  if (order.batch && index < 0) {
    index = orders.findIndex(o => o.id === order.id && o.batch?.key === order.batch?.key);
    if (index < 0 && (order.taskId || order.status !== 'pending')) throw new Error('Video reservation changed.');
  }
  const previous = orders[index];
  if (previous && previous.id !== order.id) {
    const Conflict = previous.compatible && previous.status === 'failed' ? FailedVideoOrderReplayError : Error;
    throw new Conflict(conflictMessage);
  }
  if (previous?.batch && order.batch && (previous.batch.key !== order.batch.key ||
      previous.workspaceId !== order.workspaceId || previous.accountHash !== order.accountHash ||
      (previous.taskId && previous.taskId !== order.taskId))) throw new Error('Video task already recorded.');
  if (previous?.status === 'saved' && previous.batch?.awaitingDelivery && order.status === 'saved') {
    delete previous.batch.awaitingDelivery;
    return 0;
  }
  if (previous?.status === 'saved' || previous?.status === 'failed' || (previous?.status === 'succeeded' && order.status === 'pending')) return;
  if (previous?.status === 'succeeded' || order.status !== 'succeeded') deltaUsd = 0;
  if (order.taskId && order.batch?.replaces) {
    const original = orders.find(o => o.id === order.batch?.replaces);
    if (original) original.supersededBy ??= order.jobId ?? order.id;
  }
  if (previous) orders[index] = { ...order, supersededBy: order.supersededBy ?? previous.supersededBy };
  else orders.push(order);
  return deltaUsd;
}
