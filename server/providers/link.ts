import { createHash } from 'node:crypto';
import { z } from 'zod';

const catalog = z.object({
  data: z.array(z.object({ id: z.string().min(1), name: z.string().optional() })),
});

export function linkRoot(baseUrl: string): string {
  const url = new URL(baseUrl);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) throw new Error('Invalid Link URL');
  return url.href.replace(/\/+$/, '').replace(/\/v1$/, '');
}

export class LinkError extends Error {
  constructor(status?: number) {
    const messages: Record<number, string> = {
      401: 'Sign in to OpenDesign again. 请重新登录 OpenDesign。',
      402: 'Insufficient credits or plan allowance. Top up or upgrade your plan. 余额或套餐额度不足，请充值或升级套餐。',
      429: 'Rate limit reached. Try again later. 请求过于频繁，请稍后重试。',
    };
    super(`OpenDesign Link${status ? ' HTTP ' + status : ''}: ${messages[status ?? 0] ?? 'Request failed. Please retry. 请求失败，请重试。'}`);
  }
}

export function createLinkCatalog() {
  let cache: { key: string; expires: number; data: z.infer<typeof catalog>['data'] } | undefined;
  return async (baseUrl: string, apiKey: string, refresh = false) => {
    const linkBaseUrl = linkRoot(baseUrl);
    const key = createHash('sha256').update(JSON.stringify([linkBaseUrl, apiKey])).digest('hex');
    if (refresh || cache?.key !== key || cache.expires <= Date.now()) {
      const response = await fetch(linkBaseUrl + '/v1/models', {
        headers: { Authorization: 'Bearer ' + apiKey },
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (!response.ok) throw new LinkError(response.status);
      const { data } = catalog.parse(await response.json());
      cache = { key, expires: Date.now() + 60_000, data };
    }
    return { linkBaseUrl, data: cache.data };
  };
}
