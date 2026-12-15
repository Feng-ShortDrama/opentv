import { productApiPrefix, type SessionAccount } from '@opendesignai/contracts';
import { shellFetch, type ShellSdk } from '@opendesignai/shell-sdk';
import { hostedApiPrefix, standaloneApiPrefix } from '../../../shared/api-prefix.ts';

interface ApiMount {
  manifest: { name: string };
  sdk: Pick<ShellSdk, 'fetch' | 'session'>;
  account?: SessionAccount;
}

interface HostedApi {
  prefix: string;
  send: typeof shellFetch;
  session: ShellSdk['session'];
  requests: AbortController;
  paused: boolean;
  streams: Set<() => void>;
  disposed: boolean;
}

let mounted: HostedApi | undefined;

function needsLogin(account?: SessionAccount) {
  return account?.state === 'reauth-required' || (account?.state === 'signed-out' && !account.guestMode);
}

// Called by mount after connectShell(ctx.bridge), before rendering the product.
// The shell's router basename is independent of the gateway prefix.
export function mountApi({ manifest, sdk, account }: ApiMount): () => void {
  if (mounted) throw new Error('OpenTV API already mounted');
  const prefix = productApiPrefix(manifest.name);
  if (prefix !== hostedApiPrefix) throw new Error('Unexpected OpenTV product name');
  const host: HostedApi = {
    prefix, send: sdk.fetch ?? shellFetch, session: sdk.session,
    requests: new AbortController(), paused: needsLogin(account), streams: new Set(), disposed: false,
  };
  const off = sdk.session.on('accountChanged', (next) => {
    const previous = host.requests;
    host.requests = new AbortController();
    host.paused = needsLogin(next);
    previous.abort();
    host.streams.forEach(reset => reset());
  });
  mounted = host;
  return () => {
    if (mounted !== host) return;
    host.disposed = true;
    off();
    host.requests.abort();
    host.streams.forEach(reset => reset());
    host.streams.clear();
    mounted = undefined;
  };
}

export function apiUrl(path = ''): string {
  const prefix = mounted?.prefix ?? standaloneApiPrefix;
  for (const base of [hostedApiPrefix, standaloneApiPrefix]) {
    if (path === base || path.startsWith(base + '/')) {
      path = path.slice(base.length);
      break;
    }
  }
  return path && !path.startsWith('/') ? prefix + '/' + path : prefix + path;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const host = mounted;
  const url = apiUrl(path);
  if (!host) return fetch(url, init);
  const signal = init?.signal ? AbortSignal.any([host.requests.signal, init.signal]) : host.requests.signal;
  signal.throwIfAborted();
  const response = await host.send(url, {
    ...init, signal, mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
  });
  signal.throwIfAborted();
  if (response.status === 401 || response.status === 503) {
    const body = await response.clone().json().catch(() => null);
    signal.throwIfAborted();
    const unavailable = (body?.code ?? body?.error?.code ?? body?.error) === 'AUTH_UNAVAILABLE';
    if (response.status === 401 || unavailable) {
      if (!unavailable && !host.paused) {
        host.paused = true;
        host.streams.forEach(reset => reset());
      }
      // Notify the shell, but preserve the original response and never replay a write.
      void host.session.reportAuthFailure({
        status: response.status, ...(unavailable ? { code: 'AUTH_UNAVAILABLE' } : {}),
      }).catch(() => {});
    }
  }
  return response;
}

export function watchApiSession(reset: () => void): () => void {
  const host = mounted;
  host?.streams.add(reset);
  return () => host?.streams.delete(reset);
}

export function canOpenEvents(): boolean {
  return !mounted?.paused && !mounted?.disposed;
}
