import { compatibleMediaFallback } from '../../shared/compatible-provider.ts';
import { accountCandidates, accountModality, matchAccountPreset, missingAccountModelMessage } from '../../shared/account-models.ts';
import { reconcileNodeParamsForModel } from '../../shared/model-capabilities.ts';
import { findCuratedModel } from '../../shared/model-presets.ts';
import type { CanvasNode, CanvasNodeData, ModelModality, NodeType } from '../../shared/types.ts';
import type { ProviderService } from '../providers/store.ts';

export interface BlockedNode {
  nodeId: string;
  label: string;
  modality: ModelModality;
  reason: string;
}

// Take one snapshot before entering a canvas mutation. Never run or change existing nodes.
export async function loadGraphModels(service: ProviderService) {
  const providers = await service.listProviders();
  if (providers.some(p => p.kind === 'atlascloud' && p.enabled && p.hasApiKey) ||
      !providers.some(p => p.kind === 'opendesign-account' && p.enabled) ||
      !(await service.getAccountStatus()).signedIn) return;

  const { models, warnings } = await service.listModelsWithWarnings({ providerId: 'opendesign-account' });
  const defaults = (await service.getUserSettings()).defaultModels;

  function bind(type: NodeType, data: Partial<CanvasNodeData>, allowAlternative = true) {
    const modality = accountModality(type, data);
    if (!modality) return;
    const candidates = accountCandidates(models, modality);
    const requested = data.model ?? '';
    const match = matchAccountPreset(requested, modality, candidates);
    // Only substitute a different family for new Atlas presets, never an explicit custom model.
    if (!match && !allowAlternative) return;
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
      const modality = accountModality(type, data);
      if (!modality || accountCandidates(models, modality).length) continue;
      if (compatibleMediaFallback(providers, modality, data.model, data.providerId)) continue;
      const warning = warnings.find(w => modality === 'text' ? w.code !== 'media_catalog_failed' : w.code === 'media_catalog_failed');
      blockedNodes.push({ nodeId: id, label: data.label, modality,
        reason: warning?.message ?? missingAccountModelMessage(modality, false) });
    }
    return blockedNodes.length ? { blockedNodes } : {};
  }
  return { bind, report };
}
