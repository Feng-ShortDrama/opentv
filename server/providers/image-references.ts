import { compatibleImageSpec } from '../../shared/ark-image.ts';
import { maskDestination } from '../../shared/image-mask.ts';
import { modelMatchesMediaMode } from '../../shared/model-capabilities.ts';
import type { ModelDescriptor, ProviderConfig } from '../../shared/types.ts';

export function checkMaskDestination(provider: ProviderConfig, model: ModelDescriptor, mask?: { route: string }) {
  if (mask && (!mask.route || maskDestination(provider, model)?.route !== mask.route)) {
    throw new Error('Image edit destination changed. Reattach the mask.');
  }
}

export function withConsistencyImages<T extends string | Buffer>(
  model: ModelDescriptor, provider: ProviderConfig, direct: T[] | undefined, locked?: string[],
) {
  if (!locked?.length) return direct;
  const supported = provider.kind === 'openai-compatible'
    ? !compatibleImageSpec(provider.id, provider.baseUrl ?? '', model, {}, 1).error
    : modelMatchesMediaMode(model, 'image', 'image-to-image');
  return supported ? [...(direct ?? []), ...locked] : direct;
}
