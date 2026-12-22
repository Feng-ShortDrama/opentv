import type { AssetRef, NodeTake, VideoOrder } from '../../shared/types.ts';
import { emitEvent } from '../events.ts';
import { ffmpegMedia } from '../media/ffmpeg.ts';
import { toAssetRef } from '../projects/asset-paths.ts';
import type { ProjectStore } from '../projects/store.ts';
import type { GeneratedMediaOutput } from './execution-provider.ts';
import { clearFailedVideoReceipt } from './receipt-protection.ts';

export function extFromMime(mimeType: string | undefined, fallbackExt: string): string {
  if (!mimeType) return fallbackExt;
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('mp4')) return '.mp4';
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('mpeg') || lower.includes('mp3')) return '.mp3';
  if (lower.includes('wav')) return '.wav';
  if (lower.includes('ogg')) return '.ogg';
  return fallbackExt;
}

export async function saveVideoOutputs(
  store: ProjectStore, projectId: string, canvasId: string, nodeId: string,
  take: Pick<NodeTake, 'modelId' | 'prompt' | 'durationSec'>, outputs: GeneratedMediaOutput[],
) {
  const savedRefs: AssetRef[] = [];
  let measured = false;
  for (let i = 0; i < outputs.length; i++) {
    const out = outputs[i];
    const ext = extFromMime(out.mimeType, '.mp4');
    const saved = await store.saveAssetBuffer(projectId, {
      buffer: out.buffer,
      filename: out.filename || `${nodeId}-${i + 1}${ext}`,
      kind: 'video',
      category: 'video',
      role: 'clip',
      mimeType: out.mimeType,
      canvasId,
      nodeId,
      model: take.modelId,
      prompt: take.prompt,
      source: 'generated',
      durationSec: take.durationSec,
    });
    let emittedAsset = saved;
    try {
      const abs = await store.resolveAssetAbsolutePath(
        projectId,
        saved.relativePath,
      );
      const probe = await ffmpegMedia.probeMedia(abs);
      const enriched = await store.registerExistingAsset(
        projectId,
        saved.relativePath,
        {
          ...saved,
          durationSec: probe.hasVideo && probe.durationSec > 0 ? probe.durationSec : take.durationSec,
          width: probe.width || undefined,
          height: probe.height || undefined,
        },
      );
      if (i === 0) measured = probe.hasVideo && probe.durationSec > 0;
      emittedAsset = enriched;
      savedRefs.push(toAssetRef(enriched));
    } catch {
      savedRefs.push(toAssetRef(saved));
    }
    emitEvent({
      type: 'assets:updated',
      projectId,
      canvasId,
      payload: { asset: emittedAsset },
    });
  }
  return { outputAssets: savedRefs, outputMetadataSource: measured ? 'file' as const : undefined };
}

export async function recordVideoOrder(store: ProjectStore, projectId: string, order: VideoOrder) {
  const save = () => store.addProjectCost(projectId, order.take.costUsd ?? 0, order);
  const project = await save().catch(error => {
    if (!order.batch || !order.taskId || order.status !== 'pending' ||
        !['EBUSY', 'ELOCKED', 'EIO', 'EMFILE', 'EPERM'].includes(error?.code)) throw error;
    return save();
  });
  if (order.status === 'failed' && order.taskId) {
    await clearFailedVideoReceipt(project, order);
  }
  emitEvent({ type: 'project:updated', projectId, payload: { project } });
}
