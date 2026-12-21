import { usesRunway } from '../../shared/runway.ts';
import type { ProviderGatewayLike } from './executor.ts';
import { assertValidMediaInputs, type MediaInputCheckItem } from '../media/validate-media.ts';
import { NodeValidationError } from '../../shared/node-validation.ts';
import type { NodeModelValidationContext as InputContext } from './image-inputs.ts';
import type { CanvasNode } from '../../shared/types.ts';
import type { ExecutionOptions } from './execution-guard.ts';

// Use the same provider for preflight and generation without mutating the stored node.
function hasPriorAtlasCloudTake(node: CanvasNode): boolean {
  if (node.data.providerId !== 'atlascloud') return false;
  if (node.data.model?.trim().startsWith('opendesign:')) return false;
  return Boolean(node.data.takeHistory?.some((take) => take.providerId === 'atlascloud'));
}

export function bindExecutionProvider(node: CanvasNode, options: ExecutionOptions) {
  const type = node.type;
  const isMedia = type === 'image' || type === 'video' || type === 'audio';
  let required = isMedia
    ? options.requiredProviderIds?.[type] ?? options.requiredProviderId
    : undefined;
  // Preserve explicit AtlasCloud BYOK billing boundary when a node already ran on AtlasCloud
  // so clearing the BYOK key blocks instead of silently switching to platform OpenDesign credits.
  if (!required && isMedia && hasPriorAtlasCloudTake(node)) {
    required = 'atlascloud';
  }
  const requiredProviderId = required === 'opendesign' ? 'opendesign-account' : required;
  if (requiredProviderId !== undefined && !requiredProviderId.trim()) {
    throw new NodeValidationError('An explicit provider ID cannot be empty.');
  }
  return {
    node: requiredProviderId ? { ...node, data: { ...node.data, providerId: requiredProviderId } } : node,
    requiredProviderId,
  };
}

export function requireUpscaleReview(node: CanvasNode, options: ExecutionOptions) {
  if (node.type === 'image' && usesRunway(node.data) && (!options.upscales?.has(node.id) || (node.data.batchCount ?? 1) !== 1)) {
    throw new NodeValidationError('Review the Runway upscale before running.');
  }
}

export interface GeneratedMediaOutput {
  buffer: Buffer;
  filename?: string;
  mimeType?: string;
  url?: string;
}

export interface NodeModelValidationContext extends InputContext {
  videoEditInputs?: VideoEditInputs;
  lockChecks?: MediaInputCheckItem[];
}

export interface VideoEditInputs {
  videos: number;
  audio: boolean;
  styles: string[];
  missingStyle: boolean;
}

// Lock-only files are optional on compatible edits. Defer their health checks until the normal binding is known.
export async function validateBindings(gateway: ProviderGatewayLike, nodes: CanvasNode[], signal: AbortSignal | undefined,
  contexts: ReadonlyMap<string, NodeModelValidationContext>, workflowPreflight = false) {
  const bindings = await gateway.validateMediaBindings?.(nodes, signal, contexts, workflowPreflight);
  for (const [id, context] of contexts) {
    const edit = bindings?.get(id);
    if (context.lockChecks?.length && !edit) {
      await assertValidMediaInputs(context.lockChecks, { signal });
    }
  }
  return bindings;
}
