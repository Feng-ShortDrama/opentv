import { videoUpscaleProtocol, fluxVideo } from '../../../shared/video-upscale.ts';
import { runwayModelId } from '../../../shared/runway-id.ts';
import { atlasUpscalerId } from '../../../shared/atlas-upscaler.ts';
import type { CanvasNode, CanvasNodeData } from '../../../shared/types.ts';

export function upscalePatch(existingNode: CanvasNode, dataPatch: Partial<CanvasNodeData>) {
  if (dataPatch.model && dataPatch.model !== existingNode.data.model) {
    const previous = atlasUpscalerId(existingNode.type, existingNode.data);
    const upscaler = atlasUpscalerId(existingNode.type, { ...existingNode.data, ...dataPatch });
    if (existingNode.type === 'video' && videoUpscaleProtocol(dataPatch.model)) {
      const flux = dataPatch.model === fluxVideo;
      return { ...dataPatch, mode: 'upscale', batchCount: 1, durationSec: undefined, generateAudio: false,
        resolution: flux ? undefined : '720p', outscale: flux ? dataPatch.outscale ?? 2 : undefined };
    }
    if (existingNode.type === 'video' && videoUpscaleProtocol(existingNode.data.model)) {
      dataPatch = { ...dataPatch, outscale: undefined };
    }
    if (dataPatch.model === runwayModelId) {
      dataPatch = { ...dataPatch, batchCount: 1, resolution: undefined, outscale: dataPatch.outscale ?? 2 };
    } else if (upscaler && !previous && dataPatch.resolution === undefined) {
      dataPatch = existingNode.type === 'image'
        ? { ...dataPatch, resolution: undefined, outscale: dataPatch.outscale ?? 2 }
        : { ...dataPatch, resolution: '1080p', outscale: undefined };
    } else if (!upscaler && existingNode.data.outscale !== undefined && !Object.hasOwn(dataPatch, 'outscale')) {
      dataPatch = { ...dataPatch, outscale: undefined };
    }
  }
  return dataPatch;
}
