import path from 'node:path';
import { desktopEnvironment } from '../../shared/api-environment.ts';
import type { AmrProfileEndpoints } from '../../shared/link-billing.ts';
import { MissingProviderCredentialsError } from './errors.ts';
import { readConfigBytes } from './private-config.ts';

export interface VelaProfile {
  linkUrl?: string;
  linkBaseUrl?: string;
  apiUrl?: string;
  controlKey?: string;
  controlKeyId?: string;
  runtimeKey?: string;
  pendingLogin?: unknown;
  user?: {
    id?: string;
    email?: string;
    name?: string;
  };
}

interface VelaConfigFile {
  profiles?: Record<string, VelaProfile>;
}

function matchesProfileEndpoint(value: unknown, expected: string, profileName: string) {
  const url = typeof value === 'string' ? value.trim().replace(/\/$/, '') : '';
  if (!url || url === expected) return true;
  // Source tests use local mock upstreams. Packaged clients never honor URL overrides.
  return !desktopEnvironment && profileName === 'prod' && URL.canParse(url) &&
    /^(127\.0\.0\.1|localhost|.*\.invalid)$/.test(new URL(url).hostname);
}

// Keep the normal login fallback, but distinguish an unreadable profile from
// an absent one when deciding whether a draft belongs to the local user.
export async function readVelaProfile(dir: string, endpoints: AmrProfileEndpoints, strict: boolean): Promise<VelaProfile | null> {
  const { profileName, apiUrl, linkUrl } = endpoints;
  try {
    const raw = await readConfigBytes(path.join(dir, 'config.json'));
    if (!raw) return null;
    const parsed: VelaConfigFile = JSON.parse(raw.toString('utf8'));
    const profiles = parsed?.profiles;
    if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) throw new Error('Invalid Vela profiles.');
    const active = profiles[profileName];
    if (active === undefined) return null;
    if (!active || typeof active !== 'object' || Array.isArray(active)) throw new Error('Invalid Vela profile.');
    if (!matchesProfileEndpoint(active.apiUrl, apiUrl, profileName) ||
        !matchesProfileEndpoint(active.linkUrl, linkUrl, profileName) ||
        !matchesProfileEndpoint(active.linkBaseUrl, linkUrl, profileName)) {
      throw new MissingProviderCredentialsError('Vela profile endpoints do not match the API environment.');
    }
    return active;
  } catch (error) {
    if (strict || error instanceof MissingProviderCredentialsError) throw error;
    return null;
  }
}

export async function resolveLegacyVelaIdentity(input: {
  signedIn: boolean;
  token?: string;
  apiUrl: string;
  endpoints: AmrProfileEndpoints;
  email?: string;
  userId?: string;
  fetchMe: (url: string, token: string) => Promise<{ ok: boolean; status: number; data?: unknown }>;
}): Promise<{ email?: string; userId?: string; identityVerified: boolean; identityFailed: boolean }> {
  if (!input.signedIn || !input.token || input.userId || !input.apiUrl.trim() ||
      !matchesProfileEndpoint(input.apiUrl, input.endpoints.apiUrl, input.endpoints.profileName)) {
    return { email: input.email, userId: input.userId, identityVerified: false, identityFailed: false };
  }
  const me = await input.fetchMe(`${input.apiUrl}/api/v1/me`, input.token);
  if (me.ok) {
    const user = me.data as VelaProfile['user'];
    const meEmail = typeof user?.email === 'string' && user.email.trim() ? user.email.trim() : undefined;
    const meUserId = typeof user?.id === 'string' && user.id.trim() ? user.id.trim() : undefined;
    if (meEmail && input.email && meEmail.toLowerCase() !== input.email.toLowerCase()) {
      throw new MissingProviderCredentialsError('OpenDesign account changed during refresh.');
    }
    return {
      email: input.email || meEmail,
      userId: meUserId,
      identityVerified: Boolean(meEmail || meUserId),
      identityFailed: false,
    };
  }
  return { email: input.email, userId: input.userId, identityVerified: false, identityFailed: me.status === 401 || me.status === 403 };
}
