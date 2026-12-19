import type { ModelDescriptor } from '../../../../shared/types.ts';

function hasDockAlias(model: ModelDescriptor, lowerId?: string): boolean {
  return Boolean(model.aliases?.some(alias => alias.toLowerCase() === lowerId));
}

export function findDockSelection(
  models: readonly ModelDescriptor[],
  nodeModality: ModelDescriptor['modality'],
  modelId?: string,
  providerId?: string,
): ModelDescriptor | undefined {
  const candidates = models.filter(model => model.modality === nodeModality &&
    (!providerId || model.providerId === providerId));
  return candidates.find(model => model.id === modelId) ??
    candidates.find(model => hasDockAlias(model, modelId?.toLowerCase()));
}

export function matchesDockSearch(m: ModelDescriptor, q: string): boolean {
  return (
    m.displayName.toLowerCase().includes(q) ||
    m.id.toLowerCase().includes(q) ||
    (m.description ?? '').toLowerCase().includes(q) ||
    (m.providerKind === 'local-video' && hasDockAlias(m, q))
  );
}

export function dockModelLabel(model: ModelDescriptor | undefined, label: string, local: string): string {
  return model?.providerKind === 'local-video' ? `${local} ${label}` : label;
}
