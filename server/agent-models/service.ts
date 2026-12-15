import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import os from 'node:os';
import { ADAPTERS } from './adapters/index.ts';
import { decode, readBytes } from './engine/io.ts';
import { locked, Transaction, type Agents } from './engine/transaction.ts';
import * as engine from './engine/index.ts';
import { SwitchError } from './error.ts';
import { createLink } from './link.ts';
import type {
  AgentAdapter, AgentContext, AgentId, AgentModelsStatus, AgentStatus, PreviewResult, RestoreResult,
} from './types.ts';

export function createAgentService({
  home = process.env.HOME || process.env.USERPROFILE || os.homedir(),
  adapters = ADAPTERS,
  link = createLink(),
  now = Date.now,
} = {}) {
  const ctx: AgentContext = {
    home,
    platform: process.platform as AgentContext['platform'],
    env: process.env,
    async readText(file) {
      const bytes = await readBytes(file);
      return bytes === null ? null : decode(bytes);
    },
    exists: file => access(file).then(() => true, () => false),
  };
  const previews = new Map<string, { agent: AgentId; model: string; signature: string; expires: number }>();

  function find(id: AgentId) {
    const adapter = adapters.find(item => item.id === id);
    if (!adapter) throw new SwitchError('unsupported');
    return adapter;
  }

  async function statusFor(adapter: AgentAdapter, agents: Agents): Promise<AgentStatus> {
    const { id, displayName, restartHint } = adapter;
    const { installed, version, unsupportedReason, notes } = await adapter.detect(ctx);
    const saved = agents[id];
    return {
      id, displayName, restartHint, installed, version, model: saved?.model,
      notes: unsupportedReason ? [...notes, unsupportedReason] : notes,
      state: !installed ? 'not-installed' : unsupportedReason ? 'unsupported' : !saved ? 'original'
        : await engine.drifted(saved.files) ? 'drifted' : 'switched',
    };
  }

  const statuses = () => locked(home, (_, agents) => Promise.all(adapters.map(a => statusFor(a, agents))));

  async function prepare(agent: AgentId, model: string) {
    const adapter = find(agent);
    const { models, apiKey, linkBaseUrl } = await link.load(agent);
    if (!models.some(m => m.id === model)) throw new SwitchError('unsupported');
    const target = { apiKey, linkBaseUrl, model, models: models.map(m => m.id) };
    const plan = async () => {
      const info = await adapter.detect(ctx);
      if (!info.installed || info.unsupportedReason) throw new SwitchError('unsupported');
      return adapter.planEnable(ctx, target);
    };
    return { plan, adapter, target };
  }

  return {
    async recover() {
      if (await ctx.exists(new Transaction(home).state)) await locked(home, async () => undefined);
    },
    async status(): Promise<AgentModelsStatus> {
      const account = await link.profile();
      return { signedIn: !!account, keyReady: !!account?.runtimeKey, agents: await statuses() };
    },
    async models(agent: AgentId) {
      find(agent);
      return { models: (await link.load(agent)).models };
    },
    async preview(agent: AgentId, model: string): Promise<PreviewResult> {
      const { plan, target } = await prepare(agent, model);
      const { files, signature } = await engine.preview(home, agent, plan, target.apiKey);
      const previewId = randomUUID();
      for (const [id, saved] of previews) if (saved.expires <= now()) previews.delete(id);
      if (previews.size >= 128) previews.delete(previews.keys().next().value!);
      previews.set(previewId, { agent, model, signature, expires: now() + 120_000 });
      return { previewId, files, warnings: [] };
    },
    async enable(agent: AgentId, model: string, previewId: string) {
      const saved = previews.get(previewId);
      previews.delete(previewId);
      if (!saved || saved.agent !== agent || saved.model !== model || saved.expires <= now()) {
        throw new SwitchError('preview_expired');
      }
      const { plan, adapter, target } = await prepare(agent, model);
      await engine.enable(home, agent, model, plan, target.apiKey, saved.signature,
        async () => (await adapter.verify(ctx, target)).ok);
      return locked(home, (_, agents) => statusFor(adapter, agents));
    },
    async restore(agent: AgentId | 'all'): Promise<RestoreResult> {
      const conflicts = await engine.restore(home, agent);
      return { conflicts, agents: await statuses() };
    },
  };
}
