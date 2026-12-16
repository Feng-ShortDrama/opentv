import type { IncomingMessage } from 'node:http';
import { isIPv4 } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import { hostedApiPrefix, standaloneApiPrefix } from '../shared/api-prefix.ts';

const localHost = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i;

export function peerSocket(c: Context) {
  return (c.env as { incoming?: IncomingMessage } | undefined)?.incoming?.socket;
}

export type Peer = Pick<IncomingMessage['socket'], 'remoteAddress' | 'localPort'>;

function isLoopback(address = '') {
  const ip = address.replace(/^::ffff:/i, '');
  return ip === '::1' || (ip.startsWith('127.') && isIPv4(ip));
}

export function loopbackPort(host: string) {
  const match = localHost.exec(host);
  if (!match) return;
  const port = Number(match[1] ?? 80);
  return port > 0 && port <= 65535 ? port : undefined;
}

function hostedOrigin(req: Request): string | undefined {
  // The authenticated gateway strips incoming forwarding headers and sets this
  // pair from its public request URL. Standalone must never consult either.
  const host = req.headers.get('x-forwarded-host');
  const proto = req.headers.get('x-forwarded-proto');
  if (host === null && proto === null) return new URL(req.url).origin;
  if (!host || (proto !== 'http' && proto !== 'https')) return;
  const value = `${proto}://${host}`;
  return URL.parse(value)?.origin === value ? value : undefined;
}

export function trustedSource(req: Request, peer: Peer | undefined, hosted: boolean): boolean {
  const site = req.headers.get('sec-fetch-site')?.toLowerCase();
  if (site === 'cross-site') return false;
  const origin = req.headers.get('origin');
  if (origin === null && site === 'same-site') return false;
  if (hosted) return origin === null || origin === hostedOrigin(req);

  const port = loopbackPort(req.headers.get('host') ?? '');
  if (!port || port !== peer?.localPort || !isLoopback(peer.remoteAddress)) return false;
  if (origin === null) return true;
  const suffix = port === 80 ? '' : ':' + port;
  return ['127.0.0.1', 'localhost', '[::1]'].some(name => origin === 'http://' + name + suffix);
}

export function mediaType(req: Request) {
  return req.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
}

// Match Hono's registered patterns, never user-supplied project IDs.
const optionalBodies = new Set([
  '/projects/:id/export', '/jobs/:jid/cancel', '/templates/refresh', '/account/logout',
  '/agents/:id/inspect', '/projects/:id/video-orders/:orderId/recover',
  '/projects/:id/canvases/:cid/nodes/:nid/takes/:index',
  ...['stop', 'undo-deletion', 'abort', 'queue/:qid/send', 'compact'].map(action =>
    '/projects/:id/agent/sessions/:sid/' + action),
]);

const multipartRoutes = new Set([
  'POST /remake/sessions', 'PATCH /remake/sessions/:projectId/roles/:roleId',
  'POST /remake/sessions/:projectId/swap-actor', 'POST /remake/adapt/analyze',
  'POST /remake/adapt/:analysisId/upload-cast',
]);

function acceptsBody(req: Request, route: string) {
  const type = mediaType(req);
  if (type === 'multipart/form-data' && multipartRoutes.has(req.method + ' ' + route)) return true;
  if (req.method === 'POST' && route === '/projects/import') {
    return type === 'multipart/form-data' || type === 'application/zip' || type === 'application/octet-stream';
  }
  if (req.method === 'PUT' && route === '/projects/:id/assets/recovery') return type === 'application/octet-stream';
  if (req.method === 'POST' && route === '/projects/:id/assets') {
    return type === 'multipart/form-data' || type === 'application/octet-stream' ||
      /^(?:image|audio|video|model)\/[\w.+-]+$/.test(type ?? '') || type === 'application/json';
  }
  if (type === undefined && (req.method === 'DELETE' || (req.method === 'POST' && optionalBodies.has(route)))) {
    // Node can represent an empty DELETE as a stream without Content-Length.
    const length = req.headers.get('content-length');
    return !req.headers.has('transfer-encoding') &&
      (length === '0' || (length === null && (req.body === null || req.method === 'DELETE')));
  }
  return type === 'application/json';
}

export function guardApiWrites(hosted: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next();
    if (!trustedSource(c.req.raw, peerSocket(c), hosted)) {
      return c.json({ error: 'Forbidden request source' }, 403);
    }
    const pattern = routePath(c, -1);
    const prefix = pattern.startsWith(hostedApiPrefix + '/') ? hostedApiPrefix : standaloneApiPrefix;
    const route = pattern.slice(prefix.length);
    if (hosted && route.startsWith('/skills/')) {
      return c.json({ error: 'Forbidden in hosted mode' }, 403);
    }
    if (!acceptsBody(c.req.raw, route)) return c.json({ error: 'Unsupported Content-Type' }, 415);
    return next();
  };
}
