import { runwayModel } from '@shared/runway';
import { atlasUpscalerId } from '@shared/atlas-upscaler';
import type { CanvasNode, CanvasNodeData } from '@shared/types';

export function upscalePatch(existingNode: CanvasNode, dataPatch: Partial<CanvasNodeData>) {
  if (dataPatch.model && dataPatch.model !== existingNode.data.model) {
    const previous = atlasUpscalerId(existingNode.type, existingNode.data);
    const upscaler = atlasUpscalerId(existingNode.type, { ...existingNode.data, ...dataPatch });
    if (dataPatch.model === runwayModel.id) {
      dataPatch = { ...dataPatch, batchCount: 1, resolution: undefined, outscale: 2 };
    } else if (upscaler && !previous && dataPatch.resolution === undefined) {
      dataPatch = existingNode.type === 'image'
        ? { ...dataPatch, resolution: undefined, outscale: dataPatch.outscale ?? 2 }
        : { ...dataPatch, resolution: '1080p' };
    } else if (!upscaler && existingNode.data.outscale !== undefined) {
      dataPatch = { ...dataPatch, outscale: undefined };
    }
  }
  return dataPatch;
}
