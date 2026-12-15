import { apiFetch, apiUrl } from '../api/transport';
import type { AccountStatus } from '@shared/types';
import {
  OPENTV_PRODUCT,
  parseBrowserTrackingRuntimeConfig,
  readTrackingRuntimeConfigFromDocument,
  sanitizeTrackingProperties,
  type BrowserTrackingRuntimeConfig,
  type TrackingLockReason,
} from '@shared/tracking-config';
import type { Tracert as TracertClient } from '@powerformer/tracert';

export type ClientSurface = 'web' | 'desktop';

export interface WebTrackingStatus {
  readonly configured: boolean;
  readonly locked: boolean;
  readonly reason: TrackingLockReason;
  readonly dntBlocked: boolean;
  readonly active: boolean;
}

interface InitWebTrackingInput {
  readonly telemetryEnabled: boolean;
  readonly locale?: string;
  readonly account?: AccountStatus | null;
}

interface QueuedEvent {
  readonly event: string;
  readonly properties: Record<string, unknown>;
}

const MAX_BOOT_QUEUE = 50;

let runtimeConfig: BrowserTrackingRuntimeConfig | null = null;
let runtimeConfigPromise: Promise<BrowserTrackingRuntimeConfig | null> | null = null;
let tracertClient: TracertClient | null = null;
let initPromise: Promise<TracertClient | null> | null = null;
let consentEnabled: boolean | null = null;
let currentLocale = 'zh';
let latestAccount: AccountStatus | null = null;
let lastIdentifiedUserId: string | null = null;
let bootQueue: QueuedEvent[] = [];
const statusListeners = new Set<() => void>();
let cachedStatusSnapshot: WebTrackingStatus | null = null;

function buildStatusSnapshot(): WebTrackingStatus {
  const cfg = runtimeConfig ?? readTrackingRuntimeConfigFromDocument();
  if (cfg && !runtimeConfig) {
    runtimeConfig = cfg;
  }
  const dntBlocked = isBrowserDntEnabled();
  const configured = Boolean(cfg?.enabled && cfg.tracert);
  const locked = Boolean(cfg?.locked);
  return Object.freeze({
    configured,
    locked,
    reason: cfg?.reason ?? 'unconfigured',
    dntBlocked,
    active: configured && !locked && consentEnabled === true && !dntBlocked,
  });
}

function notifyStatusListeners(): void {
  cachedStatusSnapshot = buildStatusSnapshot();
  for (const listener of statusListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors.
    }
  }
}

export function subscribeTrackingStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function detectClientSurface(): ClientSurface {
  try {
    if (typeof window !== 'undefined' && '__OPENTV_DESKTOP__' in window) {
      return 'desktop';
    }
  } catch {
    // Ignore restricted global access.
  }
  return 'web';
}

export function isBrowserDntEnabled(): boolean {
  try {
    if (typeof navigator === 'undefined') return false;
    return navigator.doNotTrack === '1' || (window as { doNotTrack?: string }).doNotTrack === '1';
  } catch {
    return false;
  }
}

async function resolveRuntimeConfig(): Promise<BrowserTrackingRuntimeConfig | null> {
  if (runtimeConfig) return runtimeConfig;
  const fromDoc = readTrackingRuntimeConfigFromDocument();
  if (fromDoc) {
    runtimeConfig = fromDoc;
    notifyStatusListeners();
    return runtimeConfig;
  }
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = (async () => {
      try {
        const res = await apiFetch('/tracking/config', {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return null;
        const parsed = parseBrowserTrackingRuntimeConfig(await res.json());
        if (parsed) {
          runtimeConfig = parsed;
          notifyStatusListeners();
        }
        return parsed;
      } catch {
        return null;
      } finally {
        runtimeConfigPromise = null;
      }
    })();
  }
  return runtimeConfigPromise;
}

function shouldCollectNow(): boolean {
  return Boolean(
    runtimeConfig?.enabled &&
      runtimeConfig.tracert &&
      !runtimeConfig.locked &&
      consentEnabled === true &&
      !isBrowserDntEnabled(),
  );
}

function applyIdentity(client: TracertClient, account: AccountStatus | null): void {
  const nextUserId =
    account?.signedIn && typeof account.userId === 'string' && account.userId.trim()
      ? account.userId.trim()
      : null;

  if (nextUserId) {
    if (lastIdentifiedUserId !== nextUserId) {
      try {
        client.identify(nextUserId, {
          auth_mode: account?.mode ?? 'hybrid',
        });
        lastIdentifiedUserId = nextUserId;
      } catch {
        // Never break UX on tracking failure.
      }
    }
    return;
  }

  if (lastIdentifiedUserId !== null) {
    try {
      client.reset();
    } catch {
      // Ignore reset errors.
    }
    lastIdentifiedUserId = null;
  }
}

function flushBootQueue(client: TracertClient): void {
  if (bootQueue.length === 0) return;
  const pending = bootQueue;
  bootQueue = [];
  for (const item of pending) {
    try {
      client.capture(item.event, item.properties);
    } catch {
      // Best-effort replay.
    }
  }
}

async function ensureTracertInitialized(): Promise<TracertClient | null> {
  const cfg = await resolveRuntimeConfig();
  if (!cfg || !shouldCollectNow() || !cfg.tracert) {
    bootQueue = [];
    return null;
  }

  if (tracertClient) {
    try {
      const surface = detectClientSurface();
      tracertClient.setConsent('granted');
      tracertClient.setContext('runtime', {
        product: OPENTV_PRODUCT,
        surface,
      });
      tracertClient.setContext('browser', { locale: currentLocale });
      applyIdentity(tracertClient, latestAccount);
      flushBootQueue(tracertClient);
    } catch {
      // Ignore SDK state sync failures.
    }
    return tracertClient;
  }

  if (initPromise) return initPromise;

  const targetTracert = cfg.tracert;
  initPromise = (async () => {
    try {
      const sdk = await import('@powerformer/tracert');
      if (!shouldCollectNow()) {
        bootQueue = [];
        return null;
      }
      const surface = detectClientSurface();
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const plugins = [
        sdk.pageViews({
          mode: 'history',
          engagement: { enabled: true, heartbeatMs: 15_000 },
        }),
        sdk.webPerformance({
          softNavigation: true,
          reportMode: 'load+final',
          longTasks: true,
          resources: false,
        }),
        ...(origin
          ? [
              sdk.httpPropagation({
                targets: [origin],
                exclude: [apiUrl('/events'), apiUrl('/tracking/config')],
              }),
            ]
          : []),
      ];

      const client = new sdk.Tracert().init({
        spmA: targetTracert.spmA,
        endpoint: targetTracert.endpoint,
        environment: targetTracert.environment,
        appVersion: targetTracert.appVersion,
        consent: { initial: 'granted' },
        identity: {
          storage: 'localStorage',
          sessionScope: 'browser',
        },
        queueStorage: surface === 'desktop' ? 'localStorage' : 'sessionStorage',
        plugins,
        beforeSend(draft) {
          const cleaned = sanitizeTrackingProperties({
            product: OPENTV_PRODUCT,
            surface,
            ...(draft.properties ?? {}),
          });
          return {
            ...draft,
            properties: cleaned,
          };
        },
        onReady(readyClient) {
          readyClient.setContext('runtime', {
            product: OPENTV_PRODUCT,
            surface,
          });
          readyClient.setContext('browser', {
            locale: currentLocale,
          });
        },
      });

      tracertClient = client;
      // Override any stale persisted 'denied' consent when OpenTV's authoritative setting is enabled.
      client.setConsent('granted');
      client.setContext('runtime', {
        product: OPENTV_PRODUCT,
        surface,
      });
      client.setContext('browser', {
        locale: currentLocale,
      });
      applyIdentity(client, latestAccount);
      flushBootQueue(client);
      return client;
    } catch {
      bootQueue = [];
      return null;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export async function initWebTracking(input: InitWebTrackingInput): Promise<void> {
  consentEnabled = Boolean(input.telemetryEnabled);
  if (input.locale) currentLocale = input.locale;
  if (input.account !== undefined) latestAccount = input.account;
  notifyStatusListeners();
  await resolveRuntimeConfig();
  if (!shouldCollectNow()) {
    bootQueue = [];
    return;
  }
  await ensureTracertInitialized();
}

export function syncTrackingConsent(enabled: boolean): void {
  consentEnabled = Boolean(enabled);
  notifyStatusListeners();
  if (consentEnabled !== true || isBrowserDntEnabled()) {
    bootQueue = [];
    lastIdentifiedUserId = null;
    if (tracertClient) {
      try {
        tracertClient.setConsent('denied');
      } catch {
        // Ignore consent revoke failures.
      }
    }
    return;
  }
  void ensureTracertInitialized();
}

export function syncTrackingIdentity(account: AccountStatus | null): void {
  latestAccount = account;
  if (tracertClient && shouldCollectNow()) {
    applyIdentity(tracertClient, account);
  }
}

export function syncTrackingLocale(locale: string): void {
  currentLocale = locale;
  if (tracertClient && shouldCollectNow()) {
    try {
      tracertClient.setContext('browser', { locale });
    } catch {
      // Ignore context update failures.
    }
  }
}

export function trackEvent(
  event: string,
  properties?: Record<string, unknown>,
): void {
  if (consentEnabled === false || isBrowserDntEnabled()) return;
  if (runtimeConfig && (!runtimeConfig.enabled || runtimeConfig.locked)) return;

  const surface = detectClientSurface();
  const cleaned = sanitizeTrackingProperties({
    product: OPENTV_PRODUCT,
    surface,
    ...properties,
  });

  if (tracertClient) {
    try {
      tracertClient.capture(event, cleaned);
    } catch {
      // Never throw from analytics.
    }
    return;
  }

  if (bootQueue.length < MAX_BOOT_QUEUE) {
    bootQueue.push({ event, properties: cleaned });
  }
}

export function trackUiClick(
  area: string,
  element: string,
  properties?: Record<string, unknown>,
): void {
  trackEvent('element_clicked', {
    area,
    element,
    ...properties,
  });
}

export function getTrackingRuntimeStatus(): WebTrackingStatus {
  if (!cachedStatusSnapshot) {
    cachedStatusSnapshot = buildStatusSnapshot();
  }
  return cachedStatusSnapshot;
}

export async function flushWebTracking(timeoutMs = 2000): Promise<void> {
  if (!tracertClient || !shouldCollectNow()) return;
  try {
    await tracertClient.flush({ timeoutMs });
  } catch {
    // Best-effort flush.
  }
}
