import { compatibleImageSpec } from './ark-image.ts';
import type { ModelDescriptor, ProviderConfig } from './types.ts';

export const maskByteLimit = 4 * 1024 * 1024;
export const maskPixelLimit = 16_000_000;

export interface ImageMask {
  relativePath: string;
  source: string;
  sourceProjectId?: string;
  imageCount: number;
  route: string;
}

export function maskDestination(provider?: ProviderConfig, model?: ModelDescriptor) {
  if (!provider?.enabled || provider.kind !== 'openai-compatible' || !model?.capabilities?.supportsImageEdits ||
      !model.compatible || !provider.baseUrl) return;
  const endpoint = URL.parse(provider.baseUrl);
  if (!endpoint || !['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash) return;
  const { edit } = compatibleImageSpec(provider.id, provider.baseUrl, model, { mode: 'image-to-image' }, 1);
  if (!edit) return;
  return {
    host: endpoint.host, name: provider.name,
    route: JSON.stringify([provider.id, provider.name, endpoint.origin, provider.updatedAt, model.id, edit]),
  };
}
