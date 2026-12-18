import { loopbackFetch } from './loopback-fetch.ts';
import { randomBytes } from 'node:crypto';
import { OtlpTraceExporter } from '@powerformer/lens/node';
import type { Context, Hono } from 'hono';
import { extractRequestTrackingContext, type OpenTvTracker } from './tracking.ts';

// Optional single-user Studio diagnostics. Never let a generic OTEL variable
// alone enable export, and never include raw route names, headers or errors.
export function localObservability(
  api: Hono, tracker: OpenTvTracker, local: (c: Context) => boolean, env: NodeJS.ProcessEnv,
) {
  const metrics = env.OPENTV_LOCAL_METRICS === '1';
  const endpoint = env.OPENTV_LOCAL_TRACES === '1' && env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  const allowed = () => tracker.isActive() && tracker.isDiagnosticsActive();
  const exporter = endpoint && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/v1\/traces$/.test(endpoint)
    ? new OtlpTraceExporter({
      endpoint, resourceAttributes: { 'service.name': 'opentv-local-api' },
      timeoutMs: 800, fetchImpl: (url, init) => allowed()
        ? loopbackFetch(String(url), init) : Promise.resolve(new Response(null, { status: 204 })),
    }) : undefined;
  if (!metrics && !exporter) return;
  const counters = new Map<string, number>();
  const enabled = (c: Context) => local(c) && !extractRequestTrackingContext(c.req.raw).dnt && allowed();
  if (metrics) api.get('/metrics', c => {
    if (!enabled(c)) return c.notFound();
    c.header('Cache-Control', 'no-store');
    c.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return c.body(['# TYPE lens_http_requests_total counter',
      ...Array.from(counters, ([key, count]) => 'lens_http_requests_total{status_class="' + key + '"} ' + count),
      ''].join('\n'));
  });
  api.use('*', async (c, next) => {
    if (!enabled(c)) return next();
    const start = Date.now();
    await next();
    if (!enabled(c)) return;
    const key = Math.floor(c.res.status / 100) + 'xx';
    if (metrics) counters.set(key, (counters.get(key) ?? 0) + 1);
    exporter?.enqueue({
      traceId: randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex'),
      name: 'opentv.api', kind: 'server',
      startTimeUnixNano: String(BigInt(start) * 1000000n),
      endTimeUnixNano: String(BigInt(Date.now()) * 1000000n),
      attributes: { 'http.response.status_code': c.res.status },
    });
  });
  return exporter;
}
