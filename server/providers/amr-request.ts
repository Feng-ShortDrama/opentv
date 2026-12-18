import { createNodeLens } from '@powerformer/lens/node';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { API_ENDPOINTS } from '../../shared/api-environment.ts';

// No tracker or exporter on this isolated propagation client. Only extract
// traceparent, never send identity or request headers to account services.
const propagation = createNodeLens({ app: 'opentv-amr' });
const sampling = new AsyncLocalStorage<() => boolean>();

// Inherit only a W3C sampling decision. Never forward an inbound identifier.
export function withTraceSampling<T>(parent: string | null, allowed: () => boolean, run: () => T) {
  return parent && /^00-(?!0{32})[a-f0-9]{32}-(?!0{16})[a-f0-9]{16}-[a-f0-9][13579bdf]$/.test(parent)
    ? sampling.run(allowed, run) : run();
}

export function amrHeaders(target: string | URL): Record<string, string> {
  const url = new URL(target);
  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.origin !== API_ENDPOINTS.prod.api && url.origin !== API_ENDPOINTS.prod.link)) return {};
  const flags = sampling.getStore()?.() ? '01' : '00';
  return propagation.withContext({
    traceId: randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex'), traceFlags: flags,
  }, () => ({
    'X-AMR-Client-Source': 'opentv',
    traceparent: propagation.getPropagationHeaders().traceparent,
  }));
}
