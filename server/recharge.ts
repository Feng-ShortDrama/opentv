import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { isTrustedStripeCheckoutUrl } from '../shared/link-billing.ts';
import { DEFAULT_MIN_CUSTOM_USD, type PricingCheckoutMode } from '../shared/prism-pricing.ts';
import { getOpenTvPricingConfig } from './pricing-cms.ts';
import { getRechargeCredentials, resolveAmrProfile, fetchOpenDesignJson } from './providers/opendesign.ts';
import { readRechargeWallet } from './recharge-wallet.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT_HTTP_ORIGIN_RE = /^https?:\/\/[^\s,/@?#\\]+$/i;
const DIRECT_RECHARGE_TIMEOUT_MS = 15_000;
const STATUS_POLL_TIMEOUT_MS = 8_000;

const selection = z.object({
  workspaceId: z.string().min(1),
  amountUsd: z.number().int().min(DEFAULT_MIN_CUSTOM_USD).max(Math.floor(Number.MAX_SAFE_INTEGER / 100)),
  expectedBonusCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  clientOperationId: z.string().regex(UUID_RE).optional(),
  previousOperationId: z.string().regex(UUID_RE).optional(),
  locale: z.string().trim().min(1).max(32).optional(),
}).strict();

const directRechargeResponse = z.object({
  operation: z.object({
    operationId: z.string().regex(UUID_RE),
  }),
  checkoutUrl: z.string().min(1),
});

const rechargeStatusOperation = z.object({
  operationId: z.string().regex(UUID_RE),
  paymentStatus: z.string().min(1),
  entitlementStatus: z.string().min(1).nullable().optional(),
});

type AccountReader = () => Promise<{
  signedIn: boolean;
  accountScope?: string;
  workspaceId?: string;
  workspaceConfirmationRequired?: boolean;
}>;

type CredentialsReader = (expectedScope: string) => Promise<{
  apiUrl: string;
  token: string;
  userId?: string;
}>;

type CheckoutModeReader = (locale?: string) => Promise<PricingCheckoutMode>;

function mapCheckoutLocale(locale?: string): string | undefined {
  const normalized = locale?.trim().toLowerCase().replaceAll('_', '-');
  if (!normalized) return undefined;
  if (normalized === 'zh-cn' || normalized === 'zh-hans' || normalized === 'zh') return 'zh-CN';
  if (normalized === 'zh-tw' || normalized === 'zh-hk' || normalized === 'zh-hant') return 'zh-TW';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en-US';
  if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja';
  return undefined;
}

function readStringField(payload: unknown, key: string): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readNonNegativeIntField(payload: unknown, key: string): number | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function expectedUserHeaders(userId?: string): Record<string, string> | undefined {
  const trimmed = userId?.trim();
  return trimmed ? { 'X-Expected-App-User-Id': trimmed } : undefined;
}

function hasTrustedOrigin(originHeader: string, requestHostHeader: string | undefined, requestUrl: string): boolean {
  const trimmed = originHeader.trim();
  if (!STRICT_HTTP_ORIGIN_RE.test(trimmed)) return false;
  const parsedOrigin = URL.parse(trimmed);
  if (!parsedOrigin || parsedOrigin.pathname !== '/' || parsedOrigin.search || parsedOrigin.hash ||
      parsedOrigin.username || parsedOrigin.password) {
    return false;
  }
  const parsedRequest = URL.parse(requestUrl);
  if (!parsedRequest || parsedOrigin.protocol !== parsedRequest.protocol) return false;
  const rawHost = requestHostHeader?.trim() || parsedRequest.host;
  if (!rawHost) return false;
  const normalizedHost = URL.parse(`${parsedOrigin.protocol}//${rawHost}`)?.host;
  if (!normalizedHost) return false;
  return parsedOrigin.host.toLowerCase() === normalizedHost.toLowerCase();
}

export function rechargeRoutes(
  account: AccountReader,
  credentials: CredentialsReader = getRechargeCredentials,
  readCheckoutMode: CheckoutModeReader = async (locale) => (await getOpenTvPricingConfig({ locale })).checkoutMode,
) {
  const routes = new Hono();
  routes.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
      const fetchSite = c.req.header('Sec-Fetch-Site')?.trim().toLowerCase();
      if (fetchSite === 'cross-site') {
        return c.json({ error: 'cross_origin_forbidden' }, 403);
      }
      const origin = c.req.header('Origin');
      if (origin !== undefined && !hasTrustedOrigin(origin, c.req.header('Host'), c.req.url)) {
        return c.json({ error: 'cross_origin_forbidden' }, 403);
      }
      const mediaType = c.req.header('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
      if (mediaType !== 'application/json') {
        return c.json({ error: 'unsupported_media_type' }, 415);
      }
    }
    await next();
  });
  routes.onError((error, c) => {
    const status = 'status' in error ? error.status : 502;
    switch (status) {
      case 401: case 403: case 409: case 429: case 503: case 504:
        return c.json({ error: 'wallet_unavailable' }, status);
      default: return c.json({ error: 'wallet_unavailable' }, 502);
    }
  });

  async function resolveSession(scope: string) {
    const current = await account();
    if (!current.signedIn || !scope) throw Object.assign(new Error('Sign in required'), { status: 401 });
    if (current.workspaceConfirmationRequired || current.accountScope !== scope || !current.workspaceId) {
      throw Object.assign(new Error('Account changed'), { status: 409 });
    }
    const { apiUrl, token, userId } = await credentials(scope);
    return { workspaceId: current.workspaceId, apiUrl, token, userId };
  }

  async function resolve(scope: string) {
    const { workspaceId, apiUrl, token, userId } = await resolveSession(scope);
    const wallet = await readRechargeWallet(apiUrl, token);
    if (wallet.workspaceId !== workspaceId) {
      throw Object.assign(new Error('Workspace changed'), { status: 409 });
    }
    const after = await credentials(scope);
    if (userId && after.userId && after.userId !== userId) {
      throw Object.assign(new Error('Account changed'), { status: 409 });
    }
    return { wallet, apiUrl, token, userId: after.userId ?? userId };
  }

  routes.get('/balance', async c => {
    const { wallet } = await resolve(c.req.header('X-OpenTV-Account-Scope') ?? '');
    return c.json(wallet);
  });

  routes.get('/recharge/:operationId', async c => {
    const operationId = c.req.param('operationId');
    if (!UUID_RE.test(operationId)) return c.json({ error: 'invalid_operation_id' }, 400);
    const scope = c.req.header('X-OpenTV-Account-Scope') ?? '';
    const { workspaceId, apiUrl, token, userId } = await resolveSession(scope);
    const activeProfile = resolveAmrProfile();
    if (apiUrl !== activeProfile.apiUrl) return c.json({ error: 'unknown_cloud_origin' }, 503);
    const signal = AbortSignal.timeout(STATUS_POLL_TIMEOUT_MS);
    const response = await fetchOpenDesignJson(
      `${apiUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/billing/desktop-recharges/${encodeURIComponent(operationId)}`,
      token,
      { method: 'GET', headers: expectedUserHeaders(userId), signal },
    );
    if (!response.ok) {
      if (response.status === 404) return c.json({ error: 'not_found' }, 404);
      if (response.status === 409) {
        if (readStringField(response.errorData, 'error') === 'account_changed') {
          return c.json({ error: 'account_changed' }, 409);
        }
        return c.json({ error: 'wallet_unavailable' }, 502);
      }
      if (response.networkError) {
        throw Object.assign(new Error('Recharge status unavailable'), { status: signal.aborted ? 504 : 502 });
      }
      throw Object.assign(new Error('Recharge status unavailable'), { status: response.status });
    }
    const rawOperation = response.data && typeof response.data === 'object' && 'operation' in response.data
      ? (response.data as { operation?: unknown }).operation
      : response.data;
    const parsedOp = rechargeStatusOperation.safeParse(rawOperation);
    if (!parsedOp.success || parsedOp.data.operationId.toLowerCase() !== operationId.toLowerCase()) {
      return c.json({ error: 'wallet_unavailable' }, 502);
    }
    await credentials(scope);
    return c.json({
      operationId: parsedOp.data.operationId,
      paymentStatus: parsedOp.data.paymentStatus,
      entitlementStatus: parsedOp.data.entitlementStatus ?? 'pending',
    });
  });

  routes.post('/recharge', async c => {
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_selection' }, 400);
    }
    const parsed = selection.safeParse(input);
    if (!parsed.success) return c.json({ error: 'invalid_selection' }, 400);
    const scope = c.req.header('X-OpenTV-Account-Scope') ?? '';
    const { wallet, apiUrl, token, userId } = await resolve(scope);
    if (parsed.data.workspaceId !== wallet.workspaceId) return c.json({ error: 'workspace_changed' }, 409);
    if (!wallet.canRecharge) return c.json({ error: 'owner_required' }, 403);
    // Never forward a checkout request across AMR environments or to an untrusted origin.
    const activeProfile = resolveAmrProfile();
    if (apiUrl !== activeProfile.apiUrl) return c.json({ error: 'unknown_cloud_origin' }, 503);

    const checkoutMode = await readCheckoutMode(parsed.data.locale).catch(() => 'direct' as const);
    if (checkoutMode === 'console') {
      const query = new URLSearchParams({
        workspaceId: wallet.workspaceId, billing: 'recharge', rechargeAmount: String(parsed.data.amountUsd),
      });
      const response = await fetchOpenDesignJson(`${apiUrl}/api/v1/auth/intents`, token, {
        intent: { target: '/api-keys?' + query },
      });
      if (!response.ok) throw Object.assign(new Error('Intent unavailable'), { status: response.status });
      const intent = z.object({ intentId: z.string().trim().min(1) }).safeParse(response.data);
      if (!intent.success) return c.json({ error: 'invalid_intent' }, 502);
      await credentials(scope);
      return c.json({
        mode: 'intent',
        intentId: intent.data.intentId,
        ...(activeProfile.profileName !== 'prod' ? { loginBaseUrl: activeProfile.loginUrl } : {}),
      });
    }

    const cloudHeaders = expectedUserHeaders(userId);
    const wsSegment = encodeURIComponent(wallet.workspaceId);

    if (parsed.data.previousOperationId) {
      const prevOpId = parsed.data.previousOperationId;
      const cancelSignal = AbortSignal.timeout(DIRECT_RECHARGE_TIMEOUT_MS);
      const cancelRes = await fetchOpenDesignJson(
        `${apiUrl}/api/v1/workspaces/${wsSegment}/billing/desktop-recharges/${encodeURIComponent(prevOpId)}/cancel`,
        token,
        { method: 'POST', body: {}, headers: cloudHeaders, signal: cancelSignal },
      );
      if (cancelRes.ok) {
        const cancelStatus = readStringField(cancelRes.data, 'status');
        if (cancelStatus === 'already_completed') {
          await credentials(scope);
          return c.json({ mode: 'already_paid', operationId: prevOpId });
        }
        if (cancelStatus !== 'cancelled' && cancelStatus !== 'already_expired') {
          return c.json({ error: 'wallet_unavailable' }, 502);
        }
      } else if (cancelRes.status !== 404) {
        if (cancelRes.status === 409) {
          if (readStringField(cancelRes.errorData, 'error') === 'account_changed') {
            return c.json({ error: 'account_changed' }, 409);
          }
          return c.json({ error: 'order_conflict' }, 409);
        }
        if (cancelRes.networkError) {
          throw Object.assign(new Error('Cancel unavailable'), { status: cancelSignal.aborted ? 504 : 502 });
        }
        throw Object.assign(new Error('Cancel unavailable'), { status: cancelRes.status });
      }
    }

    const clientOperationId = parsed.data.clientOperationId ?? randomUUID();
    const mappedLocale = mapCheckoutLocale(parsed.data.locale);
    const createSignal = AbortSignal.timeout(DIRECT_RECHARGE_TIMEOUT_MS);
    const createRes = await fetchOpenDesignJson(
      `${apiUrl}/api/v1/workspaces/${wsSegment}/billing/desktop-recharges`,
      token,
      {
        method: 'POST',
        body: {
          amountUsd: String(parsed.data.amountUsd),
          clientOperationId,
          ...(parsed.data.expectedBonusCents !== undefined ? { expectedBonusCents: parsed.data.expectedBonusCents } : {}),
          ...(mappedLocale ? { locale: mappedLocale } : {}),
          source: 'opentv',
          entry: 'desktop_pricing',
        },
        headers: cloudHeaders,
        signal: createSignal,
      },
    );
    if (!createRes.ok) {
      if (createRes.status === 409) {
        const errorCode = readStringField(createRes.errorData, 'error');
        if (errorCode === 'offer_changed') {
          const actualBonusCents = readNonNegativeIntField(createRes.errorData, 'actualBonusCents');
          return c.json({
            error: 'offer_changed',
            ...(actualBonusCents !== undefined ? { actualBonusCents } : {}),
          }, 409);
        }
        if (errorCode === 'account_changed') {
          return c.json({ error: 'account_changed' }, 409);
        }
        return c.json({ error: 'order_conflict' }, 409);
      }
      if (createRes.status === 400) return c.json({ error: 'invalid_selection' }, 400);
      if (createRes.networkError) {
        throw Object.assign(new Error('Direct recharge unavailable'), { status: createSignal.aborted ? 504 : 502 });
      }
      throw Object.assign(new Error('Direct recharge unavailable'), { status: createRes.status });
    }

    const direct = directRechargeResponse.safeParse(createRes.data);
    if (!direct.success || !isTrustedStripeCheckoutUrl(direct.data.checkoutUrl)) {
      return c.json({ error: 'invalid_checkout_url' }, 502);
    }
    await credentials(scope);
    return c.json({
      mode: 'direct',
      operationId: direct.data.operation.operationId,
      checkoutUrl: direct.data.checkoutUrl,
    });
  });
  return routes;
}
