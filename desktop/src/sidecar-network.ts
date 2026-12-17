import http from 'node:http';
import { readableExtraCa } from './extra-ca.ts';
import { endpoints } from '../../shared/api-environment.ts';
import { mergeProxyAwareEnv, proxyUrl, resolveSystemProxyEnv } from './proxy-env.ts';

export type ResolveProxy = (url: string) => Promise<string>;

// A PAC decision is a snapshot for the active API environment. Never
// download or evaluate scripts here. Electron returns an ordered fallback list.
async function resolveRoute(url: string, resolveProxy: ResolveProxy, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      resolveProxy(url),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), timeoutMs); }),
    ]);
    if (!result) return undefined;
    for (const entry of result.split(';').map(part => part.trim())) {
      if (/^DIRECT$/i.test(entry)) return null;
      const match = entry.match(/^(PROXY|HTTP|HTTPS)\s+(\S+)$/i);
      if (match) {
        const proxy = proxyUrl(match[2], match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http');
        if (proxy) return proxy;
      }
    }
    return null;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function matchesSystemBypass(list: string | undefined, host: string, port: number) {
  return list?.toLowerCase().split(/[,;\s]+/).some(token => {
    const suffix = ':' + port;
    const rule = (token.endsWith(suffix) ? token.slice(0, -suffix.length) : token).replace(/^\*\./, '.');
    return rule === '*' || rule === host || (rule.startsWith('.') && host.endsWith(rule));
  });
}

async function proxyEnvironment(
  env: NodeJS.ProcessEnv,
  resolveProxy?: ResolveProxy,
  readSystem = resolveSystemProxyEnv,
  timeoutMs = 2000,
  keepLast = false,
) {
  let system: NodeJS.ProcessEnv = {};
  if (env.OPENTV_NO_SYSTEM_PROXY !== '1') {
    const deadline = Date.now() + timeoutMs;
    // Start each comparison as soon as its API route is known. A stalled
    // lookup for the other protocol must not exhaust the shared deadline.
    const routes = async (protocol: 'http' | 'https') => {
      const url = endpoints.api.replace(/^https:/, protocol + ':');
      const route = resolveProxy && await resolveRoute(url, resolveProxy, timeoutMs);
      const remaining = deadline - Date.now();
      const sample = route === null && resolveProxy && remaining > 0
        ? await resolveRoute(protocol + '://api.openai.com', resolveProxy, remaining) : undefined;
      return { route, sample };
    };
    const [fixed, httpRoutes, httpsRoutes] = await Promise.all([readSystem(), routes('http'), routes('https')]);
    // A timeout during a VPN transition is not a DIRECT decision.
    if (keepLast && (httpRoutes.route === undefined || httpsRoutes.route === undefined)) return;
    system = { ...fixed };
    if (httpRoutes.route) system.HTTP_PROXY = httpRoutes.route;
    if (httpsRoutes.route) system.HTTPS_PROXY = httpsRoutes.route;

    // DIRECT describes the API, not the entire sidecar. Limit a split
    // decision to its port, including Undici's HTTP_PROXY fallback for TLS.
    const explicitHttp = env.http_proxy || env.HTTP_PROXY;
    const explicitHttps = env.https_proxy || env.HTTPS_PROXY || (!system.HTTPS_PROXY && explicitHttp);
    const httpDirect = httpRoutes.route === null && !explicitHttp;
    const httpsDirect = httpsRoutes.route === null && !explicitHttps;
    // DIRECT for the API can still mean a provider proxy. Only replace a
    // working split route after the comparison has also completed.
    if (keepLast && ((httpDirect && httpRoutes.sample === undefined) ||
        (httpsDirect && httpsRoutes.sample === undefined))) return;
    if (httpDirect || httpsDirect) {
      const host = new URL(endpoints.api).hostname;
      const bypass = httpDirect && httpsDirect ? host : host + (httpsDirect ? ':443' : ':80');
      system.NO_PROXY = [fixed.NO_PROXY, bypass].join(',');

      // PAC or WPAD can supersede stale manual settings. Only an OS
      // exception explains two DIRECT results with a valid manual proxy.
      if (httpDirect && httpRoutes.sample !== undefined) {
        system.HTTP_PROXY = httpRoutes.sample ?? (matchesSystemBypass(fixed.NO_PROXY, host, 80) ? fixed.HTTP_PROXY : undefined);
      }
      if (httpsDirect && httpsRoutes.sample !== undefined) {
        system.HTTPS_PROXY = httpsRoutes.sample ?? (matchesSystemBypass(fixed.NO_PROXY, host, 443) ? fixed.HTTPS_PROXY : undefined);
      }
    }
  }
  return mergeProxyAwareEnv(process.platform, system, env);
}

export async function sidecarNetworkEnv(
  env: NodeJS.ProcessEnv,
  resolveProxy?: ResolveProxy,
  readSystem = resolveSystemProxyEnv,
  timeoutMs = 2000,
): Promise<NodeJS.ProcessEnv> {
  const extraCa = readableExtraCa(env);
  const merged = (await proxyEnvironment(env, resolveProxy, readSystem, timeoutMs))!;
  for (const key of Object.keys(merged)) {
    if (/^(NODE|OPENTV)_EXTRA_CA_CERTS$/i.test(key)) delete merged[key];
  }
  const file = await extraCa;
  if (file) {
    merged.NODE_EXTRA_CA_CERTS = file;
    // The hardened Electron helper strips the standard key before server JS.
    merged.OPENTV_EXTRA_CA_CERTS = file;
  }
  merged.NODE_USE_ENV_PROXY ??= '1';
  merged.NODE_USE_SYSTEM_CA = env.OPENTV_NO_SYSTEM_CA === '1' ? '0' : env.NODE_USE_SYSTEM_CA ?? '1';
  return merged;
}

// Share one OS read. Use a PAC answer that arrives during port/path/CA
// setup. Only legacy or external runtimes need the bounded startup snapshot.
export function prepareNetwork(env: NodeJS.ProcessEnv, resolveProxy?: ResolveProxy) {
  const live = !env.OPENTV_NODE_BINARY?.trim() &&
    'setGlobalProxyFromEnv' in http && typeof http.setGlobalProxyFromEnv === 'function';
  const enabled = live && env.OPENTV_NO_SYSTEM_PROXY !== '1' && resolveProxy;
  const fixed = enabled && resolveSystemProxyEnv();
  const read = fixed ? () => fixed : resolveSystemProxyEnv;
  let latest: NodeJS.ProcessEnv | undefined;
  let generation = 0;
  let applied = 0;
  let publish: ((value: NodeJS.ProcessEnv) => void) | undefined;
  async function probe(initial: boolean) {
    if (!enabled) return;
    const current = ++generation;
    const result = await proxyEnvironment(env, enabled, initial ? read : resolveSystemProxyEnv, 2000, !initial);
    // A newer failed probe must not invalidate an earlier working answer.
    if (result && current > applied) {
      applied = current;
      latest = result;
      publish?.(result);
    }
  }
  void probe(true);
  return {
    live,
    startup: sidecarNetworkEnv(env, live ? undefined : resolveProxy, read),
    snapshot(base: NodeJS.ProcessEnv) {
      if (!latest) return base;
      for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy']) {
        if (latest[key] === undefined) delete base[key];
        else base[key] = latest[key];
      }
      return base;
    },
    connect(send: (value: NodeJS.ProcessEnv) => void) {
      publish = send;
      if (latest) send(latest);
    },
    refresh: () => probe(false),
  };
}

// The parent may itself have started with NODE_USE_ENV_PROXY and no bypass.
// A one-off agent keeps managed health checks off its global proxy dispatcher.
export async function checkServerHealth(origin: string, pid?: number): Promise<boolean> {
  try {
    const url = new URL(`${origin}/api/health?media=0`);
    const signal = AbortSignal.timeout(2500);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      // Only an unmanaged development API can be remote.
      if (pid !== undefined) return false;
      const response = await fetch(url, { signal, cache: 'no-store' });
      await response.body?.cancel();
      return response.ok;
    }
    return await new Promise<boolean>((resolve, reject) => {
      http.get(url, { agent: false, signal }, response => {
        response.on('error', reject);
        const ok = response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 300;
        if (!ok || pid === undefined) {
          response.resume();
          return resolve(ok);
        }
        // A different process may have claimed the port between bind and spawn.
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => {
          body += chunk;
          if (body.length > 64 * 1024) {
            resolve(false);
            response.destroy();
          }
        });
        response.on('end', () => {
          try {
            const status = JSON.parse(body);
            resolve(status?.ok === true && status.pid === pid);
          } catch {
            resolve(false);
          }
        });
      }).on('error', reject);
    });
  } catch {
    return false;
  }
}
