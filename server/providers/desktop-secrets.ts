import { randomUUID } from 'node:crypto';
import type { ProviderConfig } from '../../shared/types.ts';
import { API_ENV } from '../../shared/api-environment.ts';

export type SecretBox = (operation: 'seal' | 'open', data: string) => Promise<string>;

const pending = new Map<string, (value?: string) => void>();
function ipcSecret(operation: 'seal' | 'open', data: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const done = (value?: string) => {
      clearTimeout(timer);
      pending.delete(id);
      if (typeof value === 'string') resolve(value);
      else reject(new Error('Cannot access protected OpenTV credentials. Unlock the OS keychain and retry.'));
    };
    const timer = setTimeout(done, 30_000);
    pending.set(id, done);
    if (!process.connected || !process.send) return done();
    process.send({ type: 'opentv:secret', operation, id, data }, error => { if (error) done(); });
  });
}

// Capture once. Losing the channel must never revert a running desktop to plaintext.
export const desktopSecrets = process.env.OPENTV_SAFE_STORAGE === '1' ? ipcSecret : undefined;
if (desktopSecrets) {
  // Do not opt unrelated subprocesses into this sidecar's private transport.
  delete process.env.OPENTV_SAFE_STORAGE;
  process.on('message', message => {
    if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'opentv:secret-result') return;
    const { id, result } = message as { id?: string; result?: string };
    if (id) pending.get(id)?.(result);
  });
  process.on('disconnect', () => { for (const done of pending.values()) done(); });
}

export async function sealVerified(box: SecretBox, value: string) {
  const encrypted = await box('seal', value);
  if (!encrypted || await box('open', encrypted) !== value) throw new Error('Cannot verify protected credentials.');
  return encrypted;
}

type StoredProvider = ProviderConfig & { encryptedApiKey?: string };

export function hasEncryptedKey(provider?: StoredProvider) {
  return provider?.encryptedApiKey !== undefined;
}

function scope(provider: ProviderConfig) {
  return JSON.stringify(['opentv-provider-v1', API_ENV, provider.id, provider.kind, provider.baseUrl ?? '']);
}

export async function sealProvider(provider: StoredProvider, box: SecretBox): Promise<StoredProvider> {
  if (!provider?.apiKey) return provider;
  const { apiKey, ...rest } = provider;
  const encryptedApiKey = await sealVerified(box, JSON.stringify({ scope: scope(provider), apiKey }));
  return { ...rest, encryptedApiKey };
}

export async function openProvider(provider: StoredProvider, box?: SecretBox): Promise<ProviderConfig> {
  if (!hasEncryptedKey(provider)) return provider;
  const { encryptedApiKey, ...rest } = provider;
  if (!box) return rest; // CLI can use environment keys but never sees ciphertext as an API key.
  const decoded = JSON.parse(await box('open', encryptedApiKey!));
  if (decoded?.scope !== scope(provider) || typeof decoded.apiKey !== 'string') {
    throw new Error('Protected provider credentials do not match this endpoint.');
  }
  return { ...rest, apiKey: decoded.apiKey };
}
