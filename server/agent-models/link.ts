import { z } from 'zod';
import { getAgentLinkProfile } from '../providers/opendesign.ts';
import { hash } from './engine/io.ts';
import { SwitchError } from './error.ts';
import type { AgentId } from './types.ts';

const recommended: Record<AgentId, string> = {
  codex: 'gpt-5.4',
  claude: 'claude-sonnet-4-6',
  antigravity: 'gemini-3.1-pro-preview',
  opencode: 'gpt-5.4',
  hermes: 'gpt-5.4',
};

const catalog = z.object({
  data: z.array(z.object({ id: z.string().min(1), name: z.string().optional() })),
});

export function createLink(profile = getAgentLinkProfile) {
  let cache: { key: string; expires: number; data: z.infer<typeof catalog>['data'] } | undefined;
  return {
    profile,
    async load(agent: AgentId) {
      const account = await profile();
      if (!account) throw new SwitchError('not_signed_in');
      const apiKey = account.runtimeKey;
      if (!apiKey) throw new SwitchError('key_missing');
      try {
        const url = new URL(account.linkBaseUrl);
        const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
            url.username || url.password || url.search || url.hash) throw new SwitchError('link_failed');
        const linkBaseUrl = url.href.replace(/\/+$/, '').replace(/\/v1$/, '');
        const key = hash(JSON.stringify([linkBaseUrl, apiKey]));
        if (cache?.key !== key || cache.expires <= Date.now()) {
          const response = await fetch(linkBaseUrl + '/v1/models', {
            headers: { Authorization: 'Bearer ' + apiKey },
            signal: AbortSignal.timeout(10_000),
            redirect: 'error',
          });
          if (!response.ok) throw new SwitchError('link_failed');
          const { data } = catalog.parse(await response.json());
          cache = { key, expires: Date.now() + 60_000, data };
        }
        const models = cache.data.map(({ id, name }) => ({
          id, name: name || id, recommended: recommended[agent] === id,
        }));
        return { linkBaseUrl, apiKey, models };
      } catch {
        throw new SwitchError('link_failed');
      }
    },
  };
}
