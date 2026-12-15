import {
  accountCandidates,
  accountModality,
  matchAccountPreset,
  missingAccountModelMessage,
  missingAccountRequirement,
  requiresSpecializedModel,
} from '../../shared/account-models.ts';
import { isModelAvailable, reconcileNodeParamsForModel } from '../../shared/model-capabilities.ts';
import { findCuratedModel } from '../../shared/model-presets.ts';
import type { CanvasNode, CanvasNodeData, ModelDescriptor, ModelModality, NodeType, ProviderConfig } from '../../shared/types.ts';
import { mediaRequest, missingMediaModel, type MediaRequest } from '../providers/media-model.ts';
import type { ProviderService } from '../providers/store.ts';

export interface BlockedNode {
  nodeId: string;
  label: string;
  modality: ModelModality;
  reason: string;
}

async function loadMedia(service: ProviderService, providers: ProviderConfig[], inputs: Partial<CanvasNodeData>[], account?: ModelDescriptor[]) {
  const requests: MediaRequest[] = [];
  for (const data of inputs) {
    if (data?.type !== 'image' && data?.type !== 'video' && data?.type !== 'audio') continue;
    const request = mediaRequest(providers, data.type, data.model, data.providerId);
    if (request) requests.push(request);
  }
  return service.mediaCatalog(requests, undefined, account);
}

export async function normalizeCanvasMedia(service: ProviderService, nodes: CanvasNode[]) {
  const legacy = nodes.filter(({ type, data }) => ['image', 'video', 'audio'].includes(type) &&
    typeof data.model === 'string' && data.model.includes('/') && !findCuratedModel(data.model) &&
    (!data.providerId || data.model.startsWith(`${data.providerId}/`)));
  if (!legacy.length) return;
  const providers = await service.listProviders();
  const prefixed = legacy.flatMap(({ type, data }) => {
    const request = mediaRequest(providers, type, data.model, data.providerId);
    return request?.prefix ? [{ type, data, request }] : [];
  });
  const select = await service.mediaCatalog(prefixed.map(item => item.request));
  for (const { type, data, request } of prefixed) {
    const match = select(type, request);
    if (!match.conflict) Object.assign(data, { providerId: match.providerId, model: match.model });
  }
}

// Take one snapshot before entering a canvas mutation. Never run or change existing nodes.
export async function loadGraphModels(service: ProviderService, inputs: Partial<CanvasNodeData>[] = []) {
  const providers = await service.listProviders();
  const account = !providers.some(p => p.kind === 'atlascloud' && p.enabled && p.hasApiKey) &&
    providers.some(p => p.kind === 'opendesign-account' && p.enabled) && (await service.getAccountStatus()).signedIn;
  if (!account && !inputs.length) return;
  const { models, warnings } = account ? await service.listModelsWithWarnings({ providerId: 'opendesign-account' })
    : { models: [], warnings: [] };
  const select = await loadMedia(service, providers, inputs, account ? models : undefined);
  const defaults = account ? (await service.getUserSettings()).defaultModels : undefined;

  function bind(type: NodeType, data: Partial<CanvasNodeData>, allowAlternative = true) {
    if (!account) return;
    const modality = accountModality(type, data);
    if (!modality) return;
    const candidates = accountCandidates(models, modality);
    const requested = data.model ?? '';
    const match = matchAccountPreset(requested, modality, candidates);
    // Only substitute a different family for new Atlas presets, never an explicit custom model.
    if (!match && (!allowAlternative || requiresSpecializedModel(data))) return;
    if (!match && requested && (modality === 'audio' || (data.providerId !== 'atlascloud' && !findCuratedModel(requested)))) return;
    const target = match ?? candidates.find(m => m.id === defaults?.[modality])
      ?? candidates.find(m => m.isDefault) ?? candidates[0];
    if (!target) return;
    Object.assign(data, { model: target.id, providerId: target.providerId },
      reconcileNodeParamsForModel(type, data, target));
  }

  function report(nodes: CanvasNode[]) {
    const blockedNodes: BlockedNode[] = [];
    for (const { id, type, data } of nodes) {
      const request = (type === 'image' || type === 'video' || type === 'audio') && mediaRequest(providers, type, data.model, data.providerId);
      if (request) {
        const media = select(type, request);
        if (!isModelAvailable(media.entry)) {
          blockedNodes.push({ nodeId: id, label: data.label, modality: type as ModelModality,
            reason: missingMediaModel(media.providerId, type, media.model) });
        }
        continue;
      }
      if (!account) continue;
      const modality = accountModality(type, data);
      if (!modality) continue;
      const missing = missingAccountRequirement(modality, data, models, providers);
      if (!missing) continue;
      const warning = warnings.find(w => modality === 'text' ? w.code !== 'media_catalog_failed' : w.code === 'media_catalog_failed');
      blockedNodes.push({ nodeId: id, label: data.label, modality,
        reason: warning?.message ?? missingAccountModelMessage(missing, false) });
    }
    return blockedNodes.length ? { blockedNodes } : {};
  }
  return { bind, report, select };
}
