export interface LinkBilling {
  code: 'insufficient_balance' | 'tier_limit_exceeded';
  resetAt?: string;
  rechargeUrl: string;
}

export type AmrProfileName = 'prod' | 'test' | 'feature-test';

export interface AmrProfileEndpoints {
  profileName: AmrProfileName;
  apiUrl: string;
  linkUrl: string;
  loginUrl: string;
}

export const AMR_PROFILE_ENDPOINTS: Record<AmrProfileName, AmrProfileEndpoints> = {
  prod: {
    profileName: 'prod',
    apiUrl: 'https://amr-api.open-design.ai',
    linkUrl: 'https://amr-link.open-design.ai',
    loginUrl: 'https://open-design.ai/cloud/login',
  },
  test: {
    profileName: 'test',
    apiUrl: 'https://vela-api.powerformer.net',
    linkUrl: 'https://vela-link.powerformer.net',
    loginUrl: 'https://open-design.powerformer.net/cloud/login',
  },
  'feature-test': {
    profileName: 'feature-test',
    apiUrl: 'https://amr-feature-api.powerformer.net',
    linkUrl: 'https://amr-feature-link.powerformer.net',
    loginUrl: 'https://amr-feature.powerformer.net/login',
  },
};

const TRUSTED_LOGIN_URLS = new Set(
  Object.values(AMR_PROFILE_ENDPOINTS).map((entry) => entry.loginUrl),
);

export function parseAmrProfileName(raw?: string): AmrProfileName {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'test') return 'test';
  if (normalized === 'feature-test') return 'feature-test';
  return 'prod';
}

export function safeRechargeUrl(value: unknown, fallback = 'https://go.open-design.ai/'): string {
  if (typeof value !== 'string' || value.length > 2048) return fallback;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return fallback;
    if (url.hostname === 'open-design.ai' || url.hostname.endsWith('.open-design.ai')) return url.href;
  } catch {
    // fail-open: missing or malformed destinations use the public plans page.
  }
  return fallback;
}

// Authentication intents must not carry marketing parameters or a desktop credential.
export function rechargeIntentUrl(intentId: string, loginBaseUrl?: string): string {
  const base =
    typeof loginBaseUrl === 'string' && TRUSTED_LOGIN_URLS.has(loginBaseUrl)
      ? loginBaseUrl
      : AMR_PROFILE_ENDPOINTS.prod.loginUrl;
  const url = new URL(base);
  url.searchParams.set('intentId', intentId);
  return url.href;
}
