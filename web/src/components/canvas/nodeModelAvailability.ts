import {
  accountModality,
  accountVideoMode,
  missingAccountRequirement,
} from '../../../../shared/account-models.ts';
import { compatibleImageSpec } from '../../../../shared/ark-image.ts';
import {
  compatibleMediaFallback,
  isArkProvider,
  KEY_REQUIRED_PRESETS,
} from '../../../../shared/compatible-provider.ts';
import {
  isModelAvailable,
  matchOpenDesignModel,
  openDesignModelSupportsRequest,
  pickPreferredOpenDesignModel,
} from '../../../../shared/model-capabilities.ts';
import { resolveModelAlias } from '../../../../shared/model-presets.ts';
import {
  normalizeAudioMode,
  normalizeImageMode,
  normalizeVideoMode,
} from '../../../../shared/node-validation.ts';
import type {
  AccountStatus,
  CanvasNode,
  ModelCatalogWarning,
  ModelDescriptor,
  ModelModality,
  ProviderConfig,
} from '../../../../shared/types.ts';

export type CatalogLoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type CatalogAvailabilityState = 'loading' | 'error' | 'ready';

export type NodeModelUnavailableKind =
  | 'missing_account_modality'
  | 'missing_account_specialized'
  | 'account_model_not_in_catalog'
  | 'account_model_disabled'
  | 'account_model_mode_unsupported'
  | 'account_sign_in_required'
  | 'byok_model_unavailable'
  | 'model_disabled';

export type NodeModelAvailability =
  | {
      ready: true;
      catalogState: CatalogAvailabilityState;
    }
  | {
      ready: false;
      catalogState: CatalogAvailabilityState;
      kind: NodeModelUnavailableKind;
      reason: string;
      suggestedModel?: ModelDescriptor;
      canSwitchWorkspace?: boolean;
      requiresSignIn?: boolean;
    };

export interface EvaluateNodeModelAvailabilityInput {
  node: CanvasNode;
  nodeModality: ModelModality;
  modelId?: string;
  currentModel?: ModelDescriptor;
  mappedOpenDesignModel?: ModelDescriptor;
  models: readonly ModelDescriptor[];
  textModels?: readonly ModelDescriptor[];
  selectedTextModelId?: string;
  providers: readonly ProviderConfig[];
  accountStatus: AccountStatus | null | undefined;
  standalone?: boolean;
  modelsLoaded: boolean;
  modelsStatus?: CatalogLoadStatus;
  modelWarnings: readonly ModelCatalogWarning[];
  isZh: boolean;
}

const MODALITY_ZH: Record<ModelModality, string> = {
  text: '文本',
  image: '图片',
  video: '视频',
  audio: '音频',
};

export function getModalityForNode(type: CanvasNode['type']): ModelModality {
  if (type === 'image') return 'image';
  if (type === 'video') return 'video';
  if (type === 'audio') return 'audio';
  return 'text';
}

export function canQuoteAudioModel(
  { model, providerId }: Pick<CanvasNode['data'], 'model' | 'providerId'>,
  selected: ModelDescriptor,
  models: readonly ModelDescriptor[],
) {
  if (!model || !isModelAvailable(selected) || (providerId && providerId !== selected.providerId)) return false;
  const matches = (item: ModelDescriptor) => item.id === model || item.aliases?.some(alias => alias.toLowerCase() === model.toLowerCase());
  if (model.startsWith('opendesign:')) return selected.providerKind === 'opendesign-account' && selected.id === model;
  if (!matches(selected) && selected.id !== `opendesign:${model}`) return false;
  return Boolean(providerId) || !models.some(item => item.modality === 'audio' && item.providerId !== selected.providerId &&
    isModelAvailable(item) && matches(item));
}

export function resolveAccountCatalogState(params: {
  modelsLoaded: boolean;
  modelsStatus?: CatalogLoadStatus;
  modelWarnings: readonly ModelCatalogWarning[];
  modality: ModelModality;
}): CatalogAvailabilityState {
  const { modelsLoaded, modelsStatus, modelWarnings, modality } = params;
  if (modelsStatus === 'error') return 'error';
  if (modelsStatus === 'loading' || !modelsLoaded) return 'loading';
  const hasFailureWarning = modelWarnings.some((warning) => {
    if (warning.providerId && warning.providerId !== 'opendesign-account') return false;
    return modality === 'text'
      ? warning.code === 'text_catalog_failed' || warning.code === 'missing_runtime_key'
      : warning.code === 'media_catalog_failed';
  });
  return hasFailureWarning ? 'error' : 'ready';
}

export function nodeUsesOpenDesignAccount(
  node: CanvasNode,
  accountStatus: AccountStatus | null | undefined,
  providers: readonly ProviderConfig[],
): boolean {
  if (!accountStatus?.signedIn) return false;
  if (!providers.some((p) => p.kind === 'opendesign-account' && p.enabled)) return false;
  const atlasHasApiKey = providers.some((p) => p.kind === 'atlascloud' && p.enabled && p.hasApiKey);
  if (atlasHasApiKey && !node.data.model?.startsWith('opendesign:')) return false;
  return Boolean(accountModality(node.type, node.data));
}

function isPlainTextOrManualScript(node: CanvasNode): boolean {
  const mode = (node.data.mode ?? '').trim().toLowerCase();
  if (node.type === 'text' && !node.data.model?.trim() && mode !== 'llm') return true;
  if (node.type === 'script' && mode === 'manual' && (node.data.scriptShots?.length ?? 0) > 0) {
    return true;
  }
  return false;
}

function providerSatisfiesNodeWithoutAccount(
  node: CanvasNode,
  modelId: string | undefined,
  currentModel: ModelDescriptor | undefined,
  providers: readonly ProviderConfig[],
): boolean {
  if (!modelId) return false;
  if (isLocalVideoModelId(modelId)) return true;
  if (
    (node.type === 'text' || node.type === 'script' || node.type === 'director') &&
    !modelId.startsWith('opendesign:') &&
    hasConfiguredCompatibleTextProvider(providers)
  ) {
    return true;
  }
  if (currentModel && currentModel.providerKind !== 'opendesign-account' && isModelAvailable(currentModel)) {
    const provider = providers.find((p) => p.id === currentModel.providerId);
    if (provider?.enabled) return true;
  }
  const providerId = node.data.providerId || currentModel?.providerId;
  const provider = providerId
    ? providers.find((p) => p.id === providerId)
    : undefined;
  if (!provider?.enabled) return false;
  if (provider.kind === 'local-video') return true;
  if (provider.kind === 'opendesign-account') return false;
  if (provider.kind === 'openai-compatible') {
    if (!provider.baseUrl?.trim()) return false;
    if (KEY_REQUIRED_PRESETS.has(provider.id) && !provider.hasApiKey && !provider.apiKey?.trim()) return false;
    return true;
  }
  return Boolean(provider.hasApiKey || provider.apiKey?.trim());
}

export function shouldShowCatalogErrorNotice(params: {
  node: CanvasNode;
  availability: NodeModelAvailability;
  accountStatus: AccountStatus | null | undefined;
  providers: readonly ProviderConfig[];
  modelId?: string;
  currentModel?: ModelDescriptor;
  modelsStatus?: CatalogLoadStatus;
}): boolean {
  const { node, availability, accountStatus, providers, modelId, currentModel, modelsStatus } = params;
  if (!availability.ready || availability.catalogState !== 'error') return false;
  if (node.type === 'editor' || node.type === 'stage3d' || isPlainTextOrManualScript(node)) {
    return false;
  }
  if (nodeUsesOpenDesignAccount(node, accountStatus, providers)) return true;
  const effectiveModelId = modelId ?? node.data.model;
  if (effectiveModelId?.startsWith('opendesign:')) return true;
  if (modelsStatus === 'error') {
    return !providerSatisfiesNodeWithoutAccount(node, effectiveModelId, currentModel, providers);
  }
  return false;
}

function isLocalVideoModelId(modelId: string): boolean {
  const lower = modelId.trim().toLowerCase();
  return lower.startsWith('local/') || lower.startsWith('local-') || lower === 'minimax-h3-local';
}

function byokModelMatchesNodeMode(
  model: ModelDescriptor,
  node: CanvasNode,
  modality: ModelModality,
): boolean {
  if (!model.supportedModes?.length) return true;
  if (modality === 'audio') {
    const requested = normalizeAudioMode(node.data.mode, node.data.audioTrackKind, node.data.model);
    return model.supportedModes.some((sm) => normalizeAudioMode(sm) === requested);
  }
  if (modality === 'image') {
    if (!node.data.mode) return true;
    const requested = normalizeImageMode(node.data.mode);
    return model.supportedModes.some((sm) => normalizeImageMode(sm) === requested);
  }
  if (modality === 'video') {
    if (!node.data.mode) return true;
    const requested = normalizeVideoMode(node.data.mode);
    return model.supportedModes.some((sm) => normalizeVideoMode(sm) === requested);
  }
  return true;
}

function pickAvailableByokModel(
  models: readonly ModelDescriptor[],
  node: CanvasNode,
  modality: ModelModality,
  opts?: { excludeModelId?: string; requireModeMatch?: boolean },
): ModelDescriptor | undefined {
  const available = models.filter(
    (m) =>
      m.modality === modality &&
      m.providerKind !== 'opendesign-account' &&
      isModelAvailable(m) &&
      (!opts?.excludeModelId || m.id !== opts.excludeModelId),
  );
  if (available.length === 0) return undefined;
  const matchingMode = available.find((m) => byokModelMatchesNodeMode(m, node, modality));
  if (matchingMode) return matchingMode;
  return opts?.requireModeMatch ? undefined : available[0];
}

function hasConfiguredCompatibleTextProvider(providers: readonly ProviderConfig[]): boolean {
  return providers.some((p) => {
    if (p.kind !== 'openai-compatible' || !p.enabled || !p.baseUrl?.trim()) return false;
    if (KEY_REQUIRED_PRESETS.has(p.id) && !p.hasApiKey && !p.apiKey?.trim()) return false;
    return true;
  });
}

export function resolveMappedOpenDesignModel(params: {
  node: CanvasNode;
  nodeModality: ModelModality;
  modelId?: string;
  currentModel?: ModelDescriptor;
  odModelsForModality: readonly ModelDescriptor[];
  providers: readonly ProviderConfig[];
  accountStatus: AccountStatus | null | undefined;
}): ModelDescriptor | undefined {
  const { node, nodeModality, modelId, currentModel, odModelsForModality, providers, accountStatus } = params;
  if (!accountStatus?.signedIn || !modelId || nodeModality === 'text') return undefined;
  if (!providers.some((p) => p.kind === 'opendesign-account' && p.enabled)) return undefined;
  const atlasHasApiKey = providers.some((p) => p.kind === 'atlascloud' && p.enabled && p.hasApiKey);
  if (atlasHasApiKey) return undefined;
  if (currentModel?.providerKind === 'openai-compatible') return undefined;
  if (
    isLocalVideoModelId(modelId) ||
    /^(?:fal:|wavespeed:)/i.test(modelId) ||
    (node.data.providerId && !['atlascloud', 'opendesign-account'].includes(node.data.providerId))
  ) {
    return undefined;
  }
  if (modelId.startsWith('opendesign:')) {
    return odModelsForModality.find(
      (m) => m.id === modelId || m.aliases?.some((alias) => alias.toLowerCase() === modelId.toLowerCase()),
    );
  }
  const resolved = resolveModelAlias(modelId);
  return matchOpenDesignModel(
    modelId,
    resolved,
    nodeModality,
    odModelsForModality as ModelDescriptor[],
    {
      mode: nodeModality === 'video' ? accountVideoMode(node.data.mode, resolved) : node.data.mode,
      audioTrackKind: node.data.audioTrackKind,
    },
  );
}

function formatMissingModalityReason(
  missing: ModelModality | 'specialized',
  isZh: boolean,
): string {
  if (missing === 'specialized') {
    return isZh
      ? '当前 OpenDesign 账号或工作区没有与此模式匹配的模型。可以换一个可用模型、切换有权限的工作区，或在设置里配置自带 Key。'
      : 'No OpenDesign model in this workspace matches this mode. Switch to an available model, switch workspaces, or configure your own API key in Settings.';
  }
  return isZh
    ? `当前 OpenDesign 账号没有可用的${MODALITY_ZH[missing]}模型。可以换一个可用模型、切换有权限的工作区，或在设置里配置自带 Key。`
    : `Your OpenDesign account has no available ${missing} models in this workspace. Switch to an available model, switch workspaces, or configure your own API key in Settings.`;
}

export function evaluateNodeModelAvailability(
  input: EvaluateNodeModelAvailabilityInput,
): NodeModelAvailability {
  const {
    node,
    nodeModality,
    modelId,
    currentModel,
    mappedOpenDesignModel,
    models,
    textModels = [],
    selectedTextModelId,
    providers,
    accountStatus,
    standalone = true,
    modelsLoaded,
    modelsStatus,
    modelWarnings,
    isZh,
  } = input;

  const catalogState = resolveAccountCatalogState({
    modelsLoaded,
    modelsStatus,
    modelWarnings,
    modality: nodeModality,
  });

  if (node.type === 'editor' || node.type === 'stage3d' || isPlainTextOrManualScript(node)) {
    return { ready: true, catalogState };
  }

  const channel = providers.find((item) => item.id === node.data.providerId);
  if (node.type === 'image' && currentModel?.providerKind === 'openai-compatible') {
    const baseUrl = providers.find(item => item.id === currentModel.providerId)?.baseUrl ?? '';
    const { error } = compatibleImageSpec(currentModel.providerId, baseUrl, currentModel, node.data);
    if (error) return { ready: false, catalogState, kind: 'model_disabled', reason: error };
  }
  if (node.type === 'audio' && isArkProvider(node.data.providerId ?? '', channel?.baseUrl ?? '')) {
    return {
      ready: false,
      catalogState,
      kind: 'model_disabled',
      reason: isZh
        ? '火山方舟当前没有可用的语音合成（TTS）模型。台词已保留，请选择支持配音的渠道和模型。'
        : 'Volcengine Ark has no compatible TTS model. Your dialogue is saved. Select a speech provider and model.',
    };
  }

  const signedIn = Boolean(accountStatus?.signedIn);
  const confirmedSignedOut = accountStatus != null && !accountStatus.signedIn && !accountStatus.error;
  const odProvider = providers.find((p) => p.kind === 'opendesign-account');
  const odEnabled = signedIn && Boolean(odProvider?.enabled);
  const atlasHasApiKey = providers.some((p) => p.kind === 'atlascloud' && p.enabled && p.hasApiKey);
  const canSwitchWorkspace = Boolean(
    standalone && signedIn && (accountStatus?.workspaces?.length ?? 0) > 1,
  );
  const odModelsForModality = models.filter(
    (m) => m.providerKind === 'opendesign-account' && m.modality === nodeModality && isModelAvailable(m),
  );

  const pickSuggestedModel = (opts?: {
    includeByokFallback?: boolean;
    requireModeMatch?: boolean;
  }): ModelDescriptor | undefined => {
    if (nodeModality === 'text') {
      return (
        textModels.find((m) => m.id === selectedTextModelId && m.id !== modelId && isModelAvailable(m)) ??
        textModels.find((m) => m.id !== modelId && isModelAvailable(m)) ??
        odModelsForModality.find((m) => m.id !== modelId)
      );
    }
    const odPool = odModelsForModality.filter((m) => m.id !== modelId);
    const odPicked = pickPreferredOpenDesignModel(nodeModality, odPool, {
      mode: node.data.mode,
      audioTrackKind: node.data.audioTrackKind,
    });
    if (odPicked) return odPicked;
    const hasModeConstraint = Boolean(node.data.mode || node.data.audioTrackKind);
    const odFallback = odPool[0];
    if (
      odFallback &&
      (!hasModeConstraint ||
        openDesignModelSupportsRequest(odFallback, nodeModality, {
          mode: node.data.mode,
          audioTrackKind: node.data.audioTrackKind,
        }))
    ) {
      return odFallback;
    }
    if (opts?.includeByokFallback) {
      return pickAvailableByokModel(models, node, nodeModality, {
        excludeModelId: modelId,
        requireModeMatch: opts.requireModeMatch || hasModeConstraint,
      });
    }
    return undefined;
  };

  // 1. Confirmed workspace/account modality or specialized-mode gap (HTTP 200 catalog only).
  const acctModality = accountModality(node.type, node.data);
  const currentModelProvider = currentModel
    ? providers.find((p) => p.id === currentModel.providerId)
    : undefined;
  const currentModelUsesConfiguredByok = Boolean(
    currentModel &&
      currentModel.providerKind !== 'opendesign-account' &&
      currentModelProvider?.enabled &&
      (isModelAvailable(currentModel) ||
        (currentModelProvider.kind === 'openai-compatible' &&
          hasConfiguredCompatibleTextProvider([currentModelProvider]))),
  );
  const hasConfiguredCompatibleText =
    acctModality === 'text' && hasConfiguredCompatibleTextProvider(providers);
  const skipOpenDesignModalityForByok =
    !node.data.model?.startsWith('opendesign:') &&
    (currentModelUsesConfiguredByok || hasConfiguredCompatibleText);
  if (
    odEnabled &&
    catalogState === 'ready' &&
    !skipOpenDesignModalityForByok &&
    !(atlasHasApiKey && !node.data.model?.startsWith('opendesign:'))
  ) {
    if (acctModality) {
      const missing = missingAccountRequirement(
        acctModality,
        node.data,
        models as ModelDescriptor[],
        providers as ProviderConfig[],
      );
      if (missing) {
        const suggestedModel =
          missing !== 'specialized' && node.data.model?.startsWith('opendesign:')
            ? pickAvailableByokModel(models, node, nodeModality, {
                excludeModelId: modelId,
                requireModeMatch: true,
              })
            : undefined;
        return {
          ready: false,
          catalogState: 'ready',
          kind: missing === 'specialized' ? 'missing_account_specialized' : 'missing_account_modality',
          reason: formatMissingModalityReason(missing, isZh),
          suggestedModel,
          canSwitchWorkspace,
        };
      }
    }
  }

  if (!modelId || isLocalVideoModelId(modelId)) {
    return { ready: true, catalogState };
  }

  // 2. Explicit `opendesign:*` pinned models across audio, image, video, and text.
  if (modelId.startsWith('opendesign:')) {
    const modelLabel = currentModel?.displayName ?? modelId;
    if (!signedIn) {
      // Never falsely lock during cold-start bootstrap or transient account probe errors.
      if (!confirmedSignedOut) {
        return {
          ready: true,
          catalogState: accountStatus == null ? 'loading' : 'error',
        };
      }
      return {
        ready: false,
        catalogState,
        kind: 'account_sign_in_required',
        requiresSignIn: true,
        reason: isZh
          ? `当前模型「${modelLabel}」需要登录 OpenDesign 账号后才能运行。`
          : `Model "${modelLabel}" requires signing in to OpenDesign first.`,
      };
    }
    if (odProvider && !odProvider.enabled) {
      return {
        ready: false,
        catalogState,
        kind: 'account_model_disabled',
        suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
        reason: isZh
          ? `当前模型「${modelLabel}」所属 OpenDesign 渠道已停用，请在设置中启用或切换其他可用模型。`
          : `OpenDesign is disabled for model "${modelLabel}". Re-enable OpenDesign in Settings or switch to another model.`,
      };
    }
    // Strictly distinguish loading / transient catalog error from confirmed unavailable.
    if (catalogState !== 'ready') {
      return { ready: true, catalogState };
    }
    const odEntry = models.find(
      (m) =>
        m.providerKind === 'opendesign-account' &&
        m.modality === nodeModality &&
        (m.id === modelId || m.aliases?.some((alias) => alias.toLowerCase() === modelId.toLowerCase())),
    );
    if (odEntry && !isModelAvailable(odEntry)) {
      return {
        ready: false,
        catalogState: 'ready',
        kind: 'account_model_disabled',
        suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
        canSwitchWorkspace,
        reason: isZh
          ? `当前工作区中的模型「${odEntry.displayName}」暂不可用${odEntry.disabledReason ? `（${odEntry.disabledReason}）` : ''}。请切换为其他可用模型、切换有权限的工作区，或在设置里配置自带 Key。`
          : `Model "${odEntry.displayName}" is currently unavailable in this workspace${odEntry.disabledReason ? ` (${odEntry.disabledReason})` : ''}. Switch to an available model, switch workspaces, or configure your own API key in Settings.`,
      };
    }
    if (!odEntry) {
      return {
        ready: false,
        catalogState: 'ready',
        kind: 'account_model_not_in_catalog',
        suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
        canSwitchWorkspace,
        reason: isZh
          ? `当前工作区的 OpenDesign 目录中不含模型「${modelLabel}」。可以换一个可用模型、切换有权限的工作区，或在设置里配置自带 Key。`
          : `Model "${modelLabel}" is not available in the current OpenDesign workspace catalog. Switch to an available model, switch workspaces, or configure your own API key in Settings.`,
      };
    }
    const declaresCapabilities =
      odEntry.categories.length > 0 || (odEntry.supportedModes?.length ?? 0) > 0;
    if (
      nodeModality !== 'text' &&
      declaresCapabilities &&
      !openDesignModelSupportsRequest(odEntry, nodeModality, {
        mode: node.data.mode,
        audioTrackKind: node.data.audioTrackKind,
        allowUnadvertisedImageModes: true,
      })
    ) {
      const modeLabel = node.data.mode || node.data.audioTrackKind || nodeModality;
      return {
        ready: false,
        catalogState: 'ready',
        kind: 'account_model_mode_unsupported',
        suggestedModel: pickSuggestedModel({ includeByokFallback: true, requireModeMatch: true }),
        canSwitchWorkspace,
        reason: isZh
          ? `当前模型「${odEntry.displayName}」不支持「${modeLabel}」模式。可以换一个可用模型、切换模式，或在设置里配置自带 Key。`
          : `Model "${odEntry.displayName}" does not support "${modeLabel}". Switch to a compatible model, change the mode, or configure your own API key in Settings.`,
      };
    }
    return { ready: true, catalogState: 'ready' };
  }

  // 3. Non-credential-gated model marked unavailable.
  const isCredentialGatedByokModel = Boolean(
    currentModel &&
      currentModel.providerKind !== 'opendesign-account' &&
      (['atlascloud', 'fal', 'wavespeed'].includes(currentModel.providerKind) ||
        (!signedIn &&
          currentModel.providerKind === 'openai-compatible' &&
          KEY_REQUIRED_PRESETS.has(currentModel.providerId))),
  );
  if (currentModel && !isModelAvailable(currentModel) && !isCredentialGatedByokModel) {
    return {
      ready: false,
      catalogState,
      kind: 'model_disabled',
      suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
      reason: isZh
        ? `当前模型「${currentModel.displayName}」暂不可用${currentModel.disabledReason ? `（${currentModel.disabledReason}）` : ''}，请切换为其他可用模型。`
        : `Model "${currentModel.displayName}" is currently unavailable${currentModel.disabledReason ? ` (${currentModel.disabledReason})` : ''}. Switch to an available model.`,
    };
  }

  // 4. Credential-gated BYOK models (AtlasCloud / Fal / Wavespeed).
  const providerId = node.data.providerId || currentModel?.providerId || 'atlascloud';
  const provider = providers.find((p) => p.id === providerId);
  if (!provider || provider.kind === 'local-video' || provider.kind === 'openai-compatible') {
    return { ready: true, catalogState };
  }
  const missingKey =
    ['atlascloud', 'fal', 'wavespeed'].includes(provider.kind) &&
    (!provider.enabled || !provider.hasApiKey);
  if (!missingKey) {
    return { ready: true, catalogState };
  }
  if (odEnabled) {
    const modelLabel = currentModel?.displayName ?? modelId;
    // Fal / Wavespeed models never fall back to OpenDesign; require their API key or switching model.
    if (provider.kind === 'fal' || provider.kind === 'wavespeed') {
      return {
        ready: false,
        catalogState,
        kind: 'byok_model_unavailable',
        suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
        canSwitchWorkspace,
        reason: isZh
          ? `当前模型「${modelLabel}」尚未配置 ${provider.name} API Key，请配置自带 Key 或换一个可用模型。`
          : `Model "${modelLabel}" requires a ${provider.name} API key. Configure your own API key in Settings or switch to an available model.`,
      };
    }
    // Do not falsely lock normal preset AtlasCloud nodes while workspace catalog is loading or failed.
    if (catalogState !== 'ready') {
      return { ready: true, catalogState };
    }
    if (
      !odModelsForModality.length &&
      compatibleMediaFallback(providers, nodeModality, modelId, node.data.providerId)
    ) {
      return { ready: true, catalogState: 'ready' };
    }
    if (
      nodeModality === 'text' &&
      (odModelsForModality.length > 0 || hasConfiguredCompatibleTextProvider(providers))
    ) {
      return { ready: true, catalogState: 'ready' };
    }
    if (mappedOpenDesignModel) {
      return { ready: true, catalogState: 'ready' };
    }
    return {
      ready: false,
      catalogState: 'ready',
      kind: 'byok_model_unavailable',
      suggestedModel: pickSuggestedModel({ includeByokFallback: true }),
      canSwitchWorkspace,
      reason: isZh
        ? `当前模型「${modelLabel}」不在当前 OpenDesign 工作区目录中，且尚未配置 ${provider.name} API Key。`
        : `Model "${modelLabel}" is not available in your current OpenDesign workspace catalog and ${provider.name} has no API key configured.`,
    };
  }
  return { ready: true, catalogState };
}

export function evaluateCanvasNodeAvailability(params: {
  node: CanvasNode;
  models: readonly ModelDescriptor[];
  textModels?: readonly ModelDescriptor[];
  selectedTextModelId?: string;
  providers: readonly ProviderConfig[];
  accountStatus: AccountStatus | null | undefined;
  standalone?: boolean;
  modelsLoaded: boolean;
  modelsStatus?: CatalogLoadStatus;
  modelWarnings: readonly ModelCatalogWarning[];
  isZh: boolean;
}): NodeModelAvailability {
  const { node, models, textModels, selectedTextModelId, providers, accountStatus } = params;
  const nodeModality = getModalityForNode(node.type);
  const modelId = node.data.model || (nodeModality === 'text' ? selectedTextModelId : undefined);
  const currentModel = modelId
    ? models.find(
        (m) =>
          m.modality === nodeModality &&
          (!node.data.providerId || m.providerId === node.data.providerId) &&
          (m.id === modelId || m.aliases?.some((alias) => alias.toLowerCase() === modelId.toLowerCase())),
      )
    : undefined;
  const odModelsForModality = models.filter(
    (m) => m.providerKind === 'opendesign-account' && m.modality === nodeModality && isModelAvailable(m),
  );
  const mappedOpenDesignModel = resolveMappedOpenDesignModel({
    node,
    nodeModality,
    modelId,
    currentModel,
    odModelsForModality,
    providers,
    accountStatus,
  });

  return evaluateNodeModelAvailability({
    ...params,
    nodeModality,
    modelId,
    currentModel,
    mappedOpenDesignModel,
    textModels,
    selectedTextModelId,
  });
}
