import type { ChildProcess } from 'node:child_process';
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
    // fail-open: a failed lookup must preserve the previous or static route.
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

type Route = { route?: string | null; sample?: string | null; generation: number; effective?: string };
type Routes = Partial<Record<'http' | 'https', Route>>;

async function proxyEnvironment(
  env: NodeJS.ProcessEnv,
  resolveProxy?: ResolveProxy,
  readSystem = resolveSystemProxyEnv,
  timeoutMs = 2000,
  previous?: Routes,
  generation = 0,
) {
  let system: NodeJS.ProcessEnv = {};
  if (env.OPENTV_NO_SYSTEM_PROXY !== '1') {
    // Each protocol gets one startup retry. Only repeat the unanswered
    // question, preserving a working route even if the other protocol stalls.
    const routes = async (protocol: 'http' | 'https') => {
      let deadline = Date.now() + timeoutMs;
      let retry = generation === 1;
      async function query(url: string) {
        if (!resolveProxy) return;
        const remaining = deadline - Date.now();
        const answer = remaining > 0 ? await resolveRoute(url, resolveProxy, remaining) : undefined;
        if (answer !== undefined || !retry) return answer;
        retry = false;
        deadline = Date.now() + timeoutMs;
        return resolveRoute(url, resolveProxy, timeoutMs);
      }
      const route = await query(endpoints.api.replace(/^https:/, protocol + ':'));
      const sample = route === null ? await query(protocol + '://api.openai.com') : undefined;
      return { route, sample, generation };
    };
    const [fixed, plain, secure] = await Promise.all([readSystem(), routes('http'), routes('https')]);
    // Update each protocol independently. A DIRECT decision needs its provider
    // comparison too. Never replace a newer decision with an older reply.
    const accept = (protocol: 'http' | 'https', next: Route) => {
      if (!previous) return next;
      const last = previous[protocol];
      if (last && last.generation > generation) return last;
      if (generation > 1 && (next.route === undefined || (next.route === null && next.sample === undefined))) return last;
      return previous[protocol] = next;
    };
    const httpRoutes = accept('http', plain);
    const httpsRoutes = accept('https', secure);
    if (!httpRoutes || !httpsRoutes || (httpRoutes !== plain && httpsRoutes !== secure)) return;
    system = { ...fixed };
    if (httpRoutes.route) system.HTTP_PROXY = httpRoutes.route;
    if (httpsRoutes.route) system.HTTPS_PROXY = httpsRoutes.route;

    // DIRECT describes the API, not the entire sidecar. Limit a split
    // decision to its port, including Undici's HTTP_PROXY fallback for TLS.
    const explicitHttp = env.http_proxy || env.HTTP_PROXY;
    const explicitHttps = env.https_proxy || env.HTTPS_PROXY || (!system.HTTPS_PROXY && explicitHttp);
    const httpDirect = httpRoutes.route === null && !explicitHttp;
    const httpsDirect = httpsRoutes.route === null && !explicitHttps;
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
    // A route may have used a manual proxy when PAC failed or bypassed the
    // API. Keep that effective endpoint across partial refreshes and OS errors.
    if (httpRoutes === plain) httpRoutes.effective = system.HTTP_PROXY;
    else system.HTTP_PROXY = httpRoutes.effective;
    if (httpsRoutes === secure) httpsRoutes.effective = system.HTTPS_PROXY;
    else system.HTTPS_PROXY = httpsRoutes.effective;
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

export interface ProxyOptions {
  ready?: Promise<void>;
  readSystem?: typeof resolveSystemProxyEnv;
  timeoutMs?: number;
}

export function sendProxy(child: Pick<ChildProcess, 'send'>, { HTTP_PROXY, HTTPS_PROXY, NO_PROXY }: NodeJS.ProcessEnv) {
  const warn = () => console.warn('[opentv-sidecar] proxy IPC failed');
  try {
    child.send({ type: 'opentv:proxy', HTTP_PROXY, HTTPS_PROXY, NO_PROXY }, error => { if (error) warn(); });
  } catch {
    warn();
  }
}

// Share one OS read. Use a PAC answer that arrives during port/path/CA
// setup. Only legacy or external runtimes need the bounded startup snapshot.
export function prepareNetwork(env: NodeJS.ProcessEnv, resolveProxy?: ResolveProxy,
  { ready, readSystem = resolveSystemProxyEnv, timeoutMs = 2000 }: ProxyOptions = {}) {
  const live = !env.OPENTV_NODE_BINARY?.trim() &&
    'setGlobalProxyFromEnv' in http && typeof http.setGlobalProxyFromEnv === 'function';
  const enabled = live && env.OPENTV_NO_SYSTEM_PROXY !== '1' && resolveProxy;
  const fixed = enabled && readSystem();
  const read = fixed ? () => fixed : readSystem;
  let latest: NodeJS.ProcessEnv | undefined;
  const keys = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy'];
  let generation = 0;
  const previous: Routes = {};
  let publish: ((value: NodeJS.ProcessEnv) => void) | undefined;
  async function probe(initial: boolean) {
    if (!enabled) return;
    const current = ++generation;
    if (ready) await ready;
    const result = await proxyEnvironment(env, enabled, initial ? read : readSystem, timeoutMs, previous, current);
    // Re-send complete snapshots after transient delivery/installation errors.
    // The child compares them with the configuration it actually installed.
    const complete = previous.http?.generation === current && previous.https?.generation === current;
    if (result && (complete || !latest || keys.some(key => result[key] !== latest?.[key]))) {
      latest = result;
      publish?.(result);
    }
  }
  void probe(true);
  return {
    live,
    startup: live ? sidecarNetworkEnv(env, undefined, read)
      : Promise.resolve(ready).then(() => sidecarNetworkEnv(env, resolveProxy, read, timeoutMs)),
    snapshot(base: NodeJS.ProcessEnv) {
      delete base.OPENTV_PROXY_PENDING;
      if (!latest) {
        if (enabled) base.OPENTV_PROXY_PENDING = '1';
        return base;
      }
      for (const key of keys) {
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
