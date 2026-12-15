export interface LinkBilling {
  code: 'insufficient_balance' | 'tier_limit_exceeded';
  resetAt?: string;
  rechargeUrl: string;
}

export function safeRechargeUrl(value: unknown): string {
  const fallback = 'https://go.open-design.ai/';
  if (typeof value !== 'string' || value.length > 2048) return fallback;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return fallback;
    if (url.hostname === 'open-design.ai' || url.hostname.endsWith('.open-design.ai')) return url.href;
  } catch {
    // Missing or malformed destinations use the public plans page.
  }
  return fallback;
}
