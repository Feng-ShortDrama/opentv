import { getOpenDesignBearer, videoAccountHash, type GetAccountStatusOptions } from '../providers/opendesign.ts';
import { createHash } from 'node:crypto';
import { MediaNodeBusyError } from '../providers/errors.ts';
import { NodeValidationError } from '../../shared/node-validation.ts';
import type { MediaChoice, MediaRetry } from '../../shared/media-retry.ts';
import type { AssetRef, CanvasNode, ProjectMetadata, VideoOrder } from '../../shared/types.ts';
import { VIDEO_REPLAY_WINDOW_MS } from '../../shared/video-order-inputs.ts';
import type { ProjectAccess } from '../projects/source-access.ts';
import type { ProjectStore } from '../projects/store.ts';
import { imageLedger, reconcile } from './image-batches.ts';
import { captureRunInputs, fingerprint } from './run-review.ts';
import { deliveryOrder } from './video-orders.ts';

export async function mediaOwner(options?: GetAccountStatusOptions) {
  const auth = await getOpenDesignBearer(options);
  if (auth && (auth.userId || auth.email)) return { accountHash: videoAccountHash(auth), workspaceId: auth.workspaceId };
}

type Owner = Pick<VideoOrder, 'accountHash' | 'workspaceId'>;
type Snapshot = Owner & {
  total: number;
  inputFingerprint: string;
  records: unknown;
  prior: AssetRef[];
  saved: number;
  blocked?: boolean;
  pending?: { taskId?: string; firstSubmittedAt?: number };
  video?: VideoOrder;
};
const sameOwner = (a: Owner, b?: Owner) => !!a.accountHash && a.accountHash === b?.accountHash && a.workspaceId === b.workspaceId;

function imageSnapshot(project: ProjectMetadata, canvasId: string, node: CanvasNode): Snapshot | undefined {
  const batch = reconcile(imageLedger(project.rootDir, canvasId, node.id), node);
  if (!batch || batch.total < 2) return;
  const pending = batch.items.filter(i => i.status === 'submitted' || i.status === 'unknown');
  const saved = batch.items.filter(i => i.status === 'saved');
  if (!pending.length && saved.length === batch.total) return;
  return {
    ...batch, records: batch.items, saved: saved.length, pending: pending[0], prior: [],
    blocked: pending.length > 1 || batch.items.length !== batch.total || batch.items.some((item, i) =>
      item.index !== i || (item.status === 'saved' ? i >= saved.length : !['failed', 'unknown', 'submitted', 'unsubmitted'].includes(item.status)) ||
      (pending.length && i === saved.length && item !== pending[0])),
  };
}

function videoSnapshot(project: ProjectMetadata, canvasId: string, node: CanvasNode): Snapshot | undefined {
  const orders = project.videoOrders?.filter(o => o.canvasId === canvasId && o.nodeId === node.id && !o.supersededBy);
  const last = orders?.at(-1);
  const batch = last?.batch;
  if (!orders || !last || last.compatible || !batch || !batch.inputFingerprint || !Number.isInteger(batch.total) ||
      batch.total < 2 || batch.total > 4) return;
  const records = orders.filter(o => o.batch?.id === batch.id);
  const prior: AssetRef[] = [];
  let blocked = false;
  const open = deliveryOrder(project, canvasId, node.id, true);
  const attempts = new Map<number, VideoOrder>();
  for (const order of records) {
    const item = order.batch!;
    const previous = attempts.get(item.index);
    if (!sameOwner(last, order) || order.compatible || item.total !== batch.total || item.inputFingerprint !== batch.inputFingerprint ||
        !Number.isInteger(item.index) || item.index < 0 || item.index >= batch.total ||
        item.attempt !== (previous ? previous.batch!.attempt + 1 : 0) || (previous && previous.status !== 'failed') ||
        (order.status === 'failed' && (order.actualCostUsd ?? 0) !== 0) ||
        (order.status !== 'saved' && order.status !== 'failed' && order !== open)) blocked = true;
    attempts.set(item.index, order);
  }
  for (let index = 0; index < batch.total; index++) {
    const order = attempts.get(index);
    if (!order) continue;
    if (prior.length !== index) blocked = true;
    if (order.status === 'saved') {
      const asset = order.take.outputAssets?.at(-1);
      if (asset) prior.push(asset);
      else blocked = true;
    }
  }
  if (!open && !blocked && prior.length === batch.total) return;
  return {
    ...last, ...batch, records, prior, saved: prior.length, video: last,
    blocked: blocked || !!open && open !== last,
    pending: open && { taskId: open.taskId, firstSubmittedAt: open.batch?.firstSubmittedAt },
  };
}

export type ReadMediaOwner = () => Promise<Owner | undefined>;

export async function mediaRetry(store: ProjectStore, projectId: string, canvasId: string, nodeId: string,
  owner: ReadMediaOwner, access?: ProjectAccess) {
  if (!store.mediaBatches) return;
  const project = await store.getProject(projectId);
  const canvas = await store.getCanvas(projectId, canvasId);
  const node = canvas.nodes.find(n => n.id === nodeId);
  if (!node) throw new NodeValidationError('Check the latest node.');
  const snapshot = node.type === 'image' ? imageSnapshot(project, canvasId, node)
    : node.type === 'video' ? videoSnapshot(project, canvasId, node) : undefined;
  if (!snapshot) return;
  const provider = node.data.providerId;
  if (!snapshot.pending && provider && !['opendesign-account', 'opendesign', 'atlascloud'].includes(provider)) return;
  const inputs = await captureRunInputs(store, project, canvas, node, access).catch(error => {
    if (error instanceof NodeValidationError) return undefined;
    throw error;
  });
  const key = inputs && fingerprint(inputs);
  const total = Math.max(1, Math.min(4, Math.round(node.data.batchCount ?? 1)));
  const same = snapshot.total === total && key === snapshot.inputFingerprint;
  const { pending, saved, prior, video } = snapshot;
  const age = Date.now() - (pending?.firstSubmittedAt ?? NaN);
  let state: MediaRetry['state'] = 'check';
  if (!snapshot.blocked && sameOwner(snapshot, await owner())) {
    if (pending?.taskId) state = 'lookup';
    else if (pending && age >= VIDEO_REPLAY_WINDOW_MS) state = 'expired';
    else if (pending && age >= 0 && same && (!video || video.batch?.requestBody)) state = 'retry';
    else if (!pending && key) state = same ? 'partial' : 'changed';
  }
  const version = createHash('sha256').update(JSON.stringify([projectId, canvasId, nodeId, node.type, key, state, snapshot.records])).digest('hex');
  const view: MediaRetry = { version, state, total, remaining: same ? total - saved : total };
  return { view, key, prior, video, saved };
}

export async function verifyMediaChoice(store: ProjectStore, projectId: string, canvasId: string, nodeId: string,
  access: ProjectAccess | undefined, choice: MediaChoice | undefined, prepared?: string) {
  const current = await mediaRetry(store, projectId, canvasId, nodeId, mediaOwner, access);
  if (!choice && !current) return;
  if (choice && current && current.view.version === choice.version) {
    const { state } = current.view;
    if (choice.action === 'recover' && (state === 'lookup' || (state === 'retry' && (!prepared || prepared === current.key)))) return;
    if (prepared && current.key === prepared) {
      if (state === 'partial' && choice.action === 'fill') return current;
      if ((state === 'partial' || state === 'changed') && choice.action === 'all') return;
    }
  }
  throw new MediaNodeBusyError();
}
