// This adapter uses the existing consented Tracert channel. Never pass a raw
// exception, stack, request URL, DOM node or resource name to Lens.
type Kind = 'runtime' | 'rejection' | 'resource' | 'http_4xx' | 'http_5xx';
let diagnostics = false;
let report: ((kind: Kind) => void) | undefined;
export function setWebDiagnostics(enabled: boolean) {
  diagnostics = enabled;
}

export function observeApiStatus(status: number) {
  if (status >= 400 && status < 600) report?.(status < 500 ? 'http_4xx' : 'http_5xx');
}

export function webMonitor(
  allowed: () => boolean,
  emit: (name: string, props: Record<string, unknown>) => void,
) {
  const last = new Map<Kind, number>();
  return {
    name: 'opentv-web',
    captureError(kind: unknown) {
      if (!diagnostics || !allowed()) return;
      if (kind !== 'runtime' && kind !== 'rejection' && kind !== 'resource' &&
        kind !== 'http_4xx' && kind !== 'http_5xx') return;
      const now = performance.now();
      if (now - (last.get(kind) ?? -Infinity) < 60_000) return;
      last.set(kind, now);
      emit('web_error', { error_category: kind });
    },
  };
}

export function observeWebErrors(client: { captureError: (kind: Kind) => void }) {
  if (report || typeof window === 'undefined' || !window.addEventListener) return;
  report = kind => {
    if (!diagnostics) return;
    try {
      client.captureError(kind);
    } catch {
      // fail-open: monitoring must not replace an API response or recurse on errors.
    }
  };
  const options = {
    captureResourceErrors: {
      targets: new Set([window.location.origin, 'https://go.open-design.ai', 'https://r.open-design.ai', 'https://releases.open-design.ai']),
    },
  };
  window.addEventListener('error', event => {
    if (event.target === window) report?.('runtime');
    else {
      const node = event.target;
      const src = node instanceof HTMLScriptElement || node instanceof HTMLImageElement ? node.src :
        node instanceof HTMLLinkElement ? node.href : '';
      if (src && URL.canParse(src) && options.captureResourceErrors.targets.has(new URL(src).origin)) report?.('resource');
    }
  }, true);
  window.addEventListener('unhandledrejection', () => report?.('rejection'));
}

export function resourceCounts(props: Record<string, unknown>) {
  return Object.fromEntries(['resource_count', 'total_transfer_bytes', 'cached_count']
    .filter(k => typeof props[k] === 'number' && Number.isSafeInteger(props[k]) && Number(props[k]) >= 0)
    .map(k => [k, props[k]]));
}

export interface InitWebTrackingInput {
  readonly diagnosticsEnabled?: boolean;
  readonly telemetryEnabled: boolean;
  readonly locale?: string;
  readonly account?: import('../../../shared/types.ts').AccountStatus | null;
  /** False when disabling only because /api/settings bootstrap failed transiently (preserve persisted first_touch). */
  readonly clearStoredOnDisable?: boolean;
}

export interface QueuedEvent {
  readonly event: string;
  readonly properties: Record<string, unknown>;
  readonly sendInstantly?: boolean;
}
