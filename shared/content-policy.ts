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
export const inputImageMessage = inputImageCode + ': Replace the input image before generating again.';

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | undefined {
  if (value && typeof value === 'object') return value as Fields;
}

export function hasInputImageMarker(field: Fields) {
  return [field.param, field.field, field.target, field.source, field.type, field.subject, field.category]
    .some(value => typeof value === 'string' && /^input[._ -]?images?(?:\[\d+\])?$/i.test(value)) ||
    field.input_type === 'image' || field.inputType === 'image' ||
    (field.stage === 'input' && (field.modality === 'image' || field.type === 'image'));
}

const imageSignal = /(?<![a-z0-9])(?:InputImageSensitiveContentDetected|input_image_rejected\b)/i;

export function isInputImageRejection(text: string) {
  if (!text.trimStart().startsWith('{')) return imageSignal.test(text);
  let body: Fields;
  try {
    body = JSON.parse(text);
  } catch {
    return imageSignal.test(text);
  }
  const error = fields(body.error) ?? body;
  const details = fields(error.details);
  if ([error, details, body].some(part => part &&
    [part.code, part.message, part.type, part.error, part.error_code, part.provider_code, part.upstream_code]
      .some(value => typeof value === 'string' && imageSignal.test(value)))) return true;
  const code = error.code ?? error.error ?? error.type;
  return typeof code === 'string' && code.toLowerCase() === 'content_policy_violation' &&
    [error, details, body].some(part => part && hasInputImageMarker(part));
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

// Closing an accepted order allows a new paid submission. Ignore policy words in
// diagnostics and echoed request data unless the response identifies a rejection.
export function confirmedPollRejection(status: number, text: string) {
  if (![400, 403, 422].includes(status)) return;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = text.trim();
  }
  const body = fields(payload);
  const error = fields(body?.error) ?? body;
  const details = fields(error?.details);
  const code = error?.code ?? error?.type ?? error?.error ?? payload;
  const codes = [code, error?.provider_code, error?.upstream_code, error?.error_code, details?.code];
  if (codes.some(value => typeof value === 'string' && /^InputImageSensitiveContentDetected/i.test(value))) {
    return inputImageCode;
  }
  if (typeof code !== 'string') return;
  if (/^content_policy_violation$/i.test(code)) {
    return isInputImageRejection(text) ? inputImageCode : 'content_policy_violation';
  }
  const side = /^(input|output)(?:_policy(?:_rejected)?|(?:image|text|prompt|audio|video)?sensitivecontentdetected(?:\..*)?)$/i.exec(code);
  if (side) return side[1].toLowerCase() + '_policy_rejected';
}
