import type { AccountStatus, CanvasNode, ProviderConfig } from '../../../shared/types.ts';

const LOCAL_ONLY_NODE_TYPES = new Set<CanvasNode['type']>([
  'editor',
  'stage3d',
]);

export function hasConfiguredRemoteProvider(
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
): boolean {
  if (accountStatus?.signedIn) return true;
  return providers.some((provider) => {
    if (!provider.enabled) return false;
    if (provider.kind === 'opendesign-account') return false;
    if (provider.kind === 'local-video') return false;
    if (provider.id === 'comfyui') return true;
    return Boolean(provider.hasApiKey || provider.apiKey?.trim());
  });
}

function isCoveredByLocalVideoProvider(
  node: CanvasNode,
  providers: readonly ProviderConfig[],
): boolean {
  if (node.type !== 'video') return false;
  const hasEnabledLocalVideo = providers.some(
    (provider) => provider.enabled && provider.kind === 'local-video',
  );
  if (!hasEnabledLocalVideo) return false;

  const modelId = (node.data.model ?? '').toLowerCase();
  const providerId = (node.data.providerId ?? '').toLowerCase();
  return (
    providerId === 'local-minimax-h3' ||
    modelId.startsWith('local/') ||
    modelId.startsWith('local-') ||
    modelId.startsWith('local-video:') ||
    modelId.includes('local-minimax-h3')
  );
}

export function needsProviderSetupForNode(
  node: CanvasNode | undefined,
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
  bootstrapped: boolean,
): boolean {
  if (!bootstrapped || !node) return false;
  if (LOCAL_ONLY_NODE_TYPES.has(node.type)) return false;
  if (providers.length === 0 && accountStatus === null) return false;
  if (hasConfiguredRemoteProvider(accountStatus, providers)) return false;
  if (isCoveredByLocalVideoProvider(node, providers)) return false;
  return true;
}

export function needsProviderSetupForWorkflow(
  nodes: readonly CanvasNode[],
  nodeIds: readonly string[] | undefined,
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
  bootstrapped: boolean,
): boolean {
  if (!bootstrapped) return false;
  if (providers.length === 0 && accountStatus === null) return false;

  const targetSet = nodeIds && nodeIds.length > 0 ? new Set(nodeIds) : null;
  const targetNodes = targetSet ? nodes.filter((node) => targetSet.has(node.id)) : nodes;
  const aiNodes = targetNodes.filter((node) => !LOCAL_ONLY_NODE_TYPES.has(node.type));
  if (aiNodes.length === 0) return false;
  if (hasConfiguredRemoteProvider(accountStatus, providers)) return false;

  return aiNodes.some((node) => !isCoveredByLocalVideoProvider(node, providers));
}
