import { getBuiltinModels, getBuiltinProviders } from '@earendil-works/pi-ai/providers/all';
import { createLink } from '../agent-models/link.ts';
import { getAgentLinkProfile } from '../providers/opendesign.ts';
import type { ProviderService } from '../providers/store.ts';
import type { AgentModelInfo, AgentModelSource } from './pi-contract.ts';

export class AgentTurnError extends Error {
  code: string;
  details?: { resetAt?: string | number; rechargeUrl?: string };

  constructor(code: string, message: string, details?: AgentTurnError['details']) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

type LinkModel = Awaited<ReturnType<ReturnType<typeof createLink>['loadCatalog']>>['data'][number];

const catalog = new Map(getBuiltinProviders()
  .flatMap((provider) => getBuiltinModels(provider))
  .map((model) => [model.id, model]));
function modelInfo(row: LinkModel): AgentModelInfo {
  const known = catalog.get(row.id) ?? catalog.get(row.id.split('/').at(-1)!) ?? catalog.get(row.name ?? '');
  const input = row.architecture?.input_modalities ?? known?.input ?? ['text'];
  return {
    id: row.id,
    name: row.name || known?.name || row.id,
    contextWindow: row.context_length ?? known?.contextWindow ?? 32768,
    maxTokens: row.max_completion_tokens ?? known?.maxTokens ?? 4096,
    reasoning: row.supports_reasoning ?? known?.reasoning ?? false,
    input: input.includes('image') ? ['text', 'image'] : ['text'],
    isDefault: row.default === true,
  };
}

// One source per turn. Bind the URL and credential to the same profile snapshot.
export function createVelaModelSource(): AgentModelSource {
  const profile = getAgentLinkProfile();
  const link = createLink(() => profile);
  return {
    id: 'opentv-vela',
    async apiKey() { return (await profile)?.runtimeKey || undefined; },
    async baseUrl() {
      const url = (await profile)?.linkBaseUrl;
      return url && url.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1';
    },
    async listModels(signal) {
      if (!(await profile)?.runtimeKey) throw new AgentTurnError('not_signed_in', '请先登录 Vela。');
      const { data } = await link.loadCatalog(signal);
      return data.filter((row) => row.enabled !== false &&
        (!row.architecture?.output_modalities || row.architecture.output_modalities.includes('text')))
        .map(modelInfo);
    },
  };
}

async function compatibleSources(providers: ProviderService): Promise<AgentModelSource[]> {
  const configs = await providers.listProviders();
  return configs.filter((p) => p.kind === 'openai-compatible' && p.enabled && p.hasApiKey && p.baseUrl)
    .map((p) => {
      let selectedId = p.defaultTextModel;
      return {
        id: 'opentv-byok-' + p.id,
        async listModels() {
          const rows = await providers.listModels({ providerId: p.id, modality: 'text' });
          const models = rows.map((row) => modelInfo({
            id: row.id, name: row.displayName, default: row.id === p.defaultTextModel,
          }));
          if (p.defaultTextModel && !models.some((model) => model.isDefault)) {
            models.unshift(modelInfo({ id: p.defaultTextModel, default: true }));
          }
          selectedId ??= models[0]?.id;
          return models;
        },
        async baseUrl() { return p.baseUrl?.replace(/\/+$/, ''); },
        async apiKey() {
          const { provider } = await providers.resolveModel(selectedId, 'text', p.id);
          if (provider.id === p.id && provider.kind === p.kind && provider.baseUrl === p.baseUrl) {
            return provider.apiKey;
          }
        },
      };
    });
}

export async function selectAgentModel(
  providers: ProviderService, requested: string, signal: AbortSignal,
  account = createVelaModelSource(),
) {
  const signedIn = Boolean(await account.apiKey());
  const accountOnly = requested.startsWith('opendesign:');
  const accountId = requested.replace(/^opendesign:/, '');
  let models: AgentModelInfo[] = [];
  let unavailable = false;
  if (signedIn) {
    try {
      models = await account.listModels(signal);
    } catch {
      signal.throwIfAborted();
      unavailable = true;
    }
  }
  const match = models.find((m) => m.id === accountId);
  if (match) return { source: account, model: match };
  let fallback = models.find((m) => m.isDefault) ?? models[0];
  let source = account;
  if (!accountOnly && (requested || !fallback)) {
    for (const byok of await compatibleSources(providers)) {
      signal.throwIfAborted();
      const choices = await byok.listModels(signal);
      const selected = choices.find((m) => m.id === requested);
      if (selected) return { source: byok, model: selected };
      if (!signedIn && !requested && !fallback && choices.length) {
        fallback = choices.find((m) => m.isDefault) ?? choices[0];
        source = byok;
      }
    }
  }
  if (unavailable) throw new AgentTurnError('model_unavailable', '无法读取账户模型列表。');
  if (fallback) return { source, model: fallback };
  if (!signedIn) throw new AgentTurnError('not_signed_in', '请先登录 Vela。');
  throw new AgentTurnError('model_unavailable', '没有可用的文本模型。');
}
