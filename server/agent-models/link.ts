import { createLinkCatalog } from '../providers/link.ts';
import { getAgentLinkProfile } from '../providers/opendesign.ts';
import { SwitchError } from './error.ts';
import type { AgentId } from './types.ts';

const recommended: Record<AgentId, string> = {
  codex: 'gpt-5.4',
  claude: 'claude-sonnet-4-6',
  antigravity: 'gemini-3.1-pro-preview',
  opencode: 'gpt-5.4',
  hermes: 'gpt-5.4',
};

export function createLink(profile = getAgentLinkProfile) {
  const loadCatalog = createLinkCatalog();
  return {
    profile,
    async load(agent: AgentId) {
      const account = await profile();
      if (!account) throw new SwitchError('not_signed_in');
      const apiKey = account.runtimeKey;
      if (!apiKey) throw new SwitchError('key_missing');
      try {
        const { linkBaseUrl, data } = await loadCatalog(account.linkBaseUrl, apiKey);
        const models = data.map(({ id, name }) => ({
          id, name: name || id, recommended: recommended[agent] === id,
        }));
        return { linkBaseUrl, apiKey, models };
      } catch {
        throw new SwitchError('link_failed');
      }
    },
  };
}
