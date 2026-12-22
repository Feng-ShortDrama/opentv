export interface TrackingError {
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  authExpired?: unknown;
  billing?: { code?: unknown };
  message?: unknown;
  policyCategory?: unknown;
}

// Only the sidecar and web handle provider responses. Keep their parser out of Electron startup.
declare const __OPENTV_MAIN_PROCESS__: boolean;
export function trackingPolicy(error: unknown) {
  if (typeof __OPENTV_MAIN_PROCESS__ !== 'undefined' && __OPENTV_MAIN_PROCESS__) return;
  if (typeof error === 'string') return contentPolicyCategory(error);
  const record = error as TrackingError;
  // Provider errors can have a truncated or redacted message by this point.
  const category = record.policyCategory;
  if (category === 'input_policy_rejected' || category === 'output_policy_rejected' || category === 'content_policy') {
    return category;
  }
  // Let the text classifier handle a plain Error after checking cancellation, HTTP status and timeout.
  const message = error instanceof Error && typeof record.status !== 'number' && typeof record.statusCode !== 'number'
    ? undefined : record.message;
  return contentPolicyCategory([record.code, message].filter(v => typeof v === 'string').join(' '));
}

export const inputImageCode = 'input_image_rejected';
export const inputImageMessage = 'input_image_rejected: Replace the input image before generating again.';

export function isInputImageRejection(text: string) {
  if (/(?<![a-z0-9])(?:InputImageSensitiveContentDetected|input_image_rejected\b)/i.test(text)) return true;
  if (!/content_policy_violation/i.test(text)) return false;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    // fail-open: unstructured moderation text cannot identify which input was rejected.
    return false;
  }
  const error = typeof body?.error === 'object' ? body.error : body;
  if (!/^content_policy_violation$/i.test(error?.code ?? error?.error ?? error?.type)) return false;
  return [error, error.details, body].some(field => field && (
    [field.param, field.field, field.target, field.source, field.type, field.subject]
      .some(value => typeof value === 'string' && /^input[._ -]?images?(?:\[\d+\])?$/i.test(value)) ||
    field.input_type === 'image' || (field.stage === 'input' && field.modality === 'image')
  ));
}

// Inspect provider codes before redaction. Never carry the original body into telemetry.
export function contentPolicyCategory(text: string) {
  if (isInputImageRejection(text)) return 'content_policy';
  const sides = new Set(Array.from(text.matchAll(/(?<![a-z0-9])(input|output)(?:[_\s-]*policy|(?:image|text|prompt|audio|video)?sensitivecontentdetected)/gi),
    match => match[1].toLowerCase()));
  if (sides.size === 1) return sides.has('input') ? 'input_policy_rejected' : 'output_policy_rejected';
  if (sides.size || /content[_\s-]*(policy|filter|moderation)|safety[_\s-]*(check|filter|violation|system)|moderation|sensitive[_\s-]*content|nsfw|violates?\s+.*policy/i.test(text)) {
    return 'content_policy';
  }
}
