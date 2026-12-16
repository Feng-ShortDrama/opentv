import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AgentTextTarget } from '../../shared/types.ts';
import { DEFAULT_ATLASCLOUD_BASE_URL } from '../providers/atlascloud.ts';
import { linkRoot } from '../providers/link.ts';
import type { ProviderService } from '../providers/store.ts';

// A local secret makes the public identifiers opaque even for guessable URLs and
// short credentials. Nothing in the project contains an endpoint path or key.
async function localSecret(configPath: string) {
  const file = configPath + '.text-target-key';
  try {
    const secret = await readFile(file);
    if (secret.length !== 32) throw new Error('Invalid local text identity');
    return secret;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await mkdir(dirname(file), { recursive: true });
    const secret = randomBytes(32);
    try {
      await writeFile(file, secret, { flag: 'wx', mode: 0o600 });
      return secret;
    } catch (failure) {
      if ((failure as NodeJS.ErrnoException).code !== 'EEXIST') throw failure;
      return localSecret(configPath);
    }
  }
}

export interface TextRoute {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  workspaceId?: string;
}

export async function describeTextTarget(configPath: string, route: TextRoute, owner?: string): Promise<AgentTextTarget> {
  const url = new URL(route.baseUrl);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid text service');
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '');
  const secret = await localSecret(configPath);
  const digest = (...values: unknown[]) => createHmac('sha256', secret).update(JSON.stringify(values)).digest('hex');
  const endpoint = digest('endpoint', url.href);
  const account = digest('account', route.providerId, owner ?? route.apiKey, route.workspaceId);
  const parts = url.hostname.split('.');
  const host = parts.length > 2 ? '….' + parts.slice(-2).join('.') : url.hostname;
  return {
    id: digest('target', route.providerId, endpoint, account),
    providerId: route.providerId,
    host,
    endpointId: endpoint.slice(0, 12),
    accountAlias: account.slice(0, 12),
  };
}

export async function currentTextTarget(providers: ProviderService, providerId: string, dispatch?: TextRoute): Promise<AgentTextTarget | null> {
  const provider = (await providers.listProviders()).find(p => p.id === providerId && p.enabled);
  if (!provider) return null;
  if (provider.kind === 'opendesign-account') {
    // Reauthorization may rotate the runtime key without changing the recipient.
    // Compare the actual outgoing credential as well as the stable account binding.
    const identity = await providers.getAgentSessionIdentity();
    const profile = await providers.getAgentLinkProfile();
    if (!identity || !profile?.runtimeKey) return null;
    const baseUrl = linkRoot(profile.linkBaseUrl) + '/v1';
    if (dispatch && (dispatch.baseUrl !== baseUrl || dispatch.workspaceId !== profile.workspaceId ||
        dispatch.apiKey !== profile.runtimeKey)) return null;
    return describeTextTarget(providers.configPath, {
      providerId, baseUrl, apiKey: profile.runtimeKey, workspaceId: profile.workspaceId,
    }, identity.owner);
  }
  if (provider.kind !== 'openai-compatible' && provider.kind !== 'atlascloud') return null;
  const apiKey = await providers.getAgentProviderApiKey(provider);
  const baseUrl = provider.kind === 'atlascloud'
    ? (provider.baseUrl || DEFAULT_ATLASCLOUD_BASE_URL).replace(/\/+$/, '') + '/v1'
    : provider.baseUrl;
  return apiKey === undefined || !baseUrl ? null : describeTextTarget(providers.configPath, { providerId, baseUrl, apiKey });
}
