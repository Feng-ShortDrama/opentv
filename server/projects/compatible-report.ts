import { compatibleFailure, compatibleFailureCopy, compatibleFailureMessage } from '../../shared/compatible-failure.ts';
import { compatibleImageCount } from '../../shared/compatible-image-inputs.ts';
import { imageAspectRatio } from '../../shared/image-ratios.ts';
import type { CanvasDocument, CanvasNode, ModelCatalogWarning, ModelDescriptor, ProjectMetadata, ProviderConfig } from '../../shared/types.ts';
import type { BlockedNode } from './account-models.ts';

export function compatibleBlock(
  node: CanvasNode, canvas: Pick<CanvasDocument, 'nodes' | 'edges' | 'consistencyLock'> | undefined,
  provider: ProviderConfig, model: ModelDescriptor | undefined, warnings: readonly ModelCatalogWarning[], catalogError: boolean,
  project?: Pick<ProjectMetadata, 'aspectRatio' | 'entities'>,
): BlockedNode | undefined {
  const { id, type, data } = node;
  if (type !== 'image' && type !== 'video' && type !== 'audio') return;
  const images = compatibleImageCount(node, canvas, undefined, type === 'image' && model?.supportsReferenceImages ? project?.entities : undefined);
  const settings = type === 'image' ? { ...data, aspectRatio: imageAspectRatio(data.aspectRatio, project?.aspectRatio) } : data;
  const failure = compatibleFailure({
    provider, model, modality: type, data: settings, warnings, images, catalogError,
  });
  // Input validation reports unwired sources separately.
  if (!failure || failure.code === 'missing_source') return;
  const name = provider.name?.trim() || provider.id;
  const reason = (['en-US', 'zh-CN'] as const)
    .map(locale => compatibleFailureMessage(failure, compatibleFailureCopy[locale], name)).join(' ');
  const size = failure.code === 'unsupported_spec' && settings.aspectRatio && settings.resolution
    ? `${settings.aspectRatio} ${settings.resolution} ` : '';
  return { nodeId: id, label: data.label, modality: type, failure, reason: size + reason };
}
