import { runwayModelId } from './runway-id.ts';
import type { CanvasNodeData, ModelDescriptor } from './types.ts';

export const runwayUrl = 'https://api.dev.runwayml.com/v1';
export { runwayUpscaler } from './runway-id.ts';
export const runwayModel: ModelDescriptor = {
  id: runwayModelId, name: 'Magnific Precision Upscaler v2',
  displayName: 'Runway · Magnific Precision Upscaler v2', modality: 'image',
  providerId: 'runway', providerKind: 'runway', costTier: 'standard',
  categories: ['IMAGE-UPSCALE'], supportedModes: ['upscale'], supportsReferenceImages: true,
  capabilities: { outscales: [2, 4, 8, 16] },
};

export function usesRunway(data: Pick<CanvasNodeData, 'model' | 'providerId'>) {
  return data.providerId?.trim() === 'runway' || data.model?.trim() === runwayModelId;
}

export interface UpscaleReview {
  channel: string;
  host: string;
  scale: number;
  width: number;
  height: number;
  binding: string;
  order: string;
  retry?: string;
}
