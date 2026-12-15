import { createHash } from 'node:crypto';
import { z } from 'zod';
import { safeRechargeUrl, type LinkBilling } from '../../shared/link-billing.ts';
import { readErrorBody } from './error-body.ts';

const catalog = z.object({
  data: z.array(z.object({
    id: z.string().min(1),
    name: z.string().optional(),
    context_length: z.number().int().positive().optional().catch(undefined),
    max_completion_tokens: z.number().int().positive().optional().catch(undefined),
    supports_reasoning: z.boolean().optional().catch(undefined),
    architecture: z.object({
      input_modalities: z.array(z.string()).optional().catch(undefined),
      output_modalities: z.array(z.string()).optional().catch(undefined),
    }).optional().catch(undefined),
    default: z.boolean().optional().catch(undefined),
    enabled: z.boolean().optional().catch(undefined),
  })),
});

export function linkRoot(baseUrl: string): string {
  const url = new URL(baseUrl);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) throw new Error('Invalid Link URL');
  return url.href.replace(/\/+$/, '').replace(/\/v1$/, '');
}

const linkFailure = z.object({
  error: z.object({
    code: z.enum(['insufficient_balance', 'tier_limit_exceeded']).optional().catch(undefined),
    details: z.object({
      reset_at: z.string().max(40).datetime({ offset: true })
        .refine(value => Number.isFinite(Date.parse(value))).optional().catch(undefined),
      recharge_url: z.unknown(),
    }).optional().catch(undefined),
  }),
});

const messages: Record<number, string> = {
  401: 'Sign in to OpenDesign again. 请重新登录 OpenDesign。',
  402: 'Insufficient credits or plan allowance. Top up or upgrade your plan. 余额或套餐额度不足，请充值或升级套餐。',
  429: 'Rate limit reached. Try again later. 请求过于频繁，请稍后重试。',
  503: 'Service unavailable. Try again later. 服务暂不可用，请稍后重试。',
};

export class LinkError extends Error {
  readonly billing?: LinkBilling;

  constructor(status?: number, body?: unknown) {
    const failure = linkFailure.safeParse(body).data?.error;
    const code = failure?.code ?? (status === 402 ? 'insufficient_balance' : undefined);
    const message = code === 'tier_limit_exceeded'
      ? 'Plan limit reached. Upgrade your plan or retry later. 已达到套餐限额，请升级套餐或稍后重试。'
      : messages[code === 'insufficient_balance' ? 402 : status ?? 0] ?? 'Request failed. Please retry. 请求失败，请重试。';
    super(`OpenDesign Link${status ? ' HTTP ' + status : ''}: ${message}`);
    if (code) {
      this.billing = {
        code,
        resetAt: failure?.details?.reset_at,
        rechargeUrl: safeRechargeUrl(failure?.details?.recharge_url),
      };
    }
  }
}

export function createLinkCatalog() {
  let cache: { key: string; expires: number; data: z.infer<typeof catalog>['data'] } | undefined;
  return async (baseUrl: string, apiKey: string, options: { refresh?: boolean; signal?: AbortSignal } = {}) => {
    const { refresh, signal } = options;
    signal?.throwIfAborted();
    const linkBaseUrl = linkRoot(baseUrl);
    const key = createHash('sha256').update(JSON.stringify([linkBaseUrl, apiKey])).digest('hex');
    if (refresh || cache?.key !== key || cache.expires <= Date.now()) {
      const timeout = AbortSignal.timeout(10_000);
      const response = await fetch(linkBaseUrl + '/v1/models', {
        headers: { Authorization: 'Bearer ' + apiKey },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error',
      });
      if (!response.ok) throw new LinkError(response.status, await readErrorBody(response));
      const { data } = catalog.parse(await response.json());
      cache = { key, expires: Date.now() + 60_000, data };
    }
    return { linkBaseUrl, data: cache.data };
  };
}
