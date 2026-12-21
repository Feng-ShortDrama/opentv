import { trackingPolicy } from './content-policy.ts';

declare const __OPENTV_MAIN_PROCESS__: boolean;

const SERVER_ERROR_CODES = new Set([
  'provider_error',
  'provider_task_failed',
  'upstream_error',
  'upstream_request_failed',
  'upstream_unavailable',
  'upstream_capacity_unavailable',
  'upstream_response_invalid',
  'server_busy',
  'internal_error',
  'service_unavailable',
]);

const TIMEOUT_ERROR_CODES = new Set([
  'timeout',
  'upstream_timeout',
  'upstream_queue_timeout',
  'expired',
  'task_expired',
]);

const RATE_LIMIT_ERROR_CODES = new Set([
  'rate_limited',
  'rate_limit_exceeded',
  'too_many_requests',
  'upstream_rate_limited',
  'provider_concurrency_exceeded',
  'video_concurrency_limit_exceeded',
  'membership_tpm_limit_exceeded',
]);

const VALIDATION_ERROR_CODES = new Set([
  'invalid_request',
  'invalid_request_error',
  'invalid_model',
  'invalid_json',
]);

// Closed whitelist of privacy-safe, non-PII platform/gateway error codes allowed in telemetry.
// Never emit arbitrary provider strings, messages, URLs, or stack fragments.
const SAFE_TRACKING_ERROR_CODES = new Set([
  ...SERVER_ERROR_CODES,
  ...TIMEOUT_ERROR_CODES,
  ...RATE_LIMIT_ERROR_CODES,
  ...VALIDATION_ERROR_CODES,
  'insufficient_balance',
  'insufficient_credits',
  'tier_limit_exceeded',
  'tier_model_not_entitled',
  'tier_request_kind_not_entitled',
  'plan_required',
  'not_entitled',
  'auth_expired',
  'unauthorized',
  'not_signed_in',
  'auth_error',
  'content_policy_violation',
  'input_policy_rejected',
  'output_policy_rejected',
  'content_policy',
  'model_not_found',
  'asset_not_found',
  'request_state_unknown',
  'cancelled',
  'aborted',
]);

export function extractSafeTrackingErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const rec = error as {
    code?: unknown;
    limitCode?: unknown;
    policyCategory?: unknown;
    billing?: { code?: unknown };
  };
  for (const candidate of [rec.billing?.code, rec.limitCode, rec.code, rec.policyCategory]) {
    if (typeof candidate !== 'string') continue;
    const normalized = candidate.trim().toLowerCase();
    if (SAFE_TRACKING_ERROR_CODES.has(normalized)) {
      return normalized;
    }
  }
  return undefined;
}

export function structuredTrackingError(error: unknown): string | undefined {
  if (error instanceof Error && error.name === 'NodeValidationError') {
    return 'validation';
  }
  if (error && typeof error === 'object') {
    const rec = error as {
      code?: unknown;
      status?: unknown;
      statusCode?: unknown;
      linkStatus?: unknown;
      phase?: unknown;
      authExpired?: unknown;
      billing?: { code?: unknown };
    };
    const billingCode = typeof rec.billing?.code === 'string' ? rec.billing.code.toLowerCase() : '';
    const errCode = typeof rec.code === 'string' ? rec.code.toLowerCase() : '';
    const status = typeof rec.status === 'number' ? rec.status : typeof rec.statusCode === 'number' ? rec.statusCode : undefined;
    if (status === 402 && rec.phase === 'download') return 'runtime';
    if (billingCode === 'insufficient_balance' || errCode === 'insufficient_balance' || status === 402) {
      return 'insufficient_balance';
    }
    if (billingCode === 'tier_limit_exceeded' || errCode === 'tier_limit_exceeded') {
      return 'tier_limit_exceeded';
    }
    if (rec.authExpired === true || errCode === 'not_signed_in' || errCode === 'auth_error' || status === 401) {
      return 'auth_expired';
    }
    if (errCode === 'aborted' || errCode === 'cancelled') return 'cancelled';
    // AgentTurnError uses rate_limited for both 429 and 503 but retains the HTTP status.
    const httpStatus = status ?? rec.linkStatus;
    if (typeof httpStatus === 'number' && Number.isInteger(httpStatus) && httpStatus >= 500 && httpStatus < 600) {
      return 'server_error';
    }
    if (RATE_LIMIT_ERROR_CODES.has(errCode) || status === 429) return 'rate_limit';
    if (typeof __OPENTV_MAIN_PROCESS__ === 'undefined' || !__OPENTV_MAIN_PROCESS__) {
      const policy = trackingPolicy(error);
      if (policy) return policy;
    }
    if (status === 403) return 'tier_limit_exceeded';
    if (SERVER_ERROR_CODES.has(errCode)) return 'server_error';
    if (TIMEOUT_ERROR_CODES.has(errCode)) return 'timeout';
    if (VALIDATION_ERROR_CODES.has(errCode)) return 'validation';
  }
  return undefined;
}
