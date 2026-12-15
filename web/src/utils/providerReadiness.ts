import type { AccountStatus, CanvasNode, ProviderConfig } from '../../../shared/types.ts';

const KEY_REQUIRED_PRESETS = new Set(['openrouter', 'openai', 'gemini', 'deepseek', 'new-api']);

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
    if (provider.kind === 'openai-compatible' && !KEY_REQUIRED_PRESETS.has(provider.id)) {
      return Boolean(provider.baseUrl?.trim());
    }
    return Boolean(provider.hasApiKey || provider.apiKey?.trim());
  });
}

function isCoveredByLocalVideoProvider(
  node: CanvasNode,
  providers: readonly ProviderConfig[],
): boolean {
  if (node.type !== 'video' && node.type !== 'image') return false;
  const modelId = node.data.model?.trim().toLowerCase();
  const providerId = node.data.providerId?.trim().toLowerCase();
  return providers.some((provider) => {
    if (!provider.enabled || provider.kind !== 'local-video') return false;
    if (providerId === provider.id.toLowerCase()) return true;
    if (!modelId) return false;
    // Local H3 accepts local/* IDs as well as short aliases from listLocalVideoModels.
    if (modelId.startsWith('local/') || modelId.startsWith('local-') || modelId === 'minimax-h3-local') {
      return true;
    }
    return provider.customModels?.some((model) =>
      model.id.toLowerCase() === modelId || model.aliases?.some((alias) => alias.toLowerCase() === modelId),
    );
  });
}

export function needsProviderSetupForNode(
  node: CanvasNode | undefined,
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
  bootstrapped: boolean,
): boolean {
  if (!bootstrapped || !node) return false;
  if (LOCAL_ONLY_NODE_TYPES.has(node.type)) return false;
  if (providers.length === 0 || !accountStatus) return false;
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
  if (providers.length === 0 || !accountStatus) return false;

  const targetSet = nodeIds && nodeIds.length > 0 ? new Set(nodeIds) : null;
  const targetNodes = targetSet ? nodes.filter((node) => targetSet.has(node.id)) : nodes;
  const aiNodes = targetNodes.filter((node) => !LOCAL_ONLY_NODE_TYPES.has(node.type));
  if (aiNodes.length === 0) return false;
  if (hasConfiguredRemoteProvider(accountStatus, providers)) return false;

  return aiNodes.some((node) => !isCoveredByLocalVideoProvider(node, providers));
}

export function needsProviderSetupForAgent(
  agentId: string | undefined,
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
  bootstrapped: boolean,
): boolean {
  if (!bootstrapped) return false;
  if (providers.length === 0 || !accountStatus) return false;
  const normalized = (agentId ?? '').trim().toLowerCase();
  const isBuiltInAgent = !normalized || normalized === 'opentv-native' || normalized === 'builtin';
  if (!isBuiltInAgent) return false;
  return !hasConfiguredRemoteProvider(accountStatus, providers);
}
