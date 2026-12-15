import type { AccountStatus } from '@shared/types';
import {
  buildOpenDesignOutboundUrl,
  buildUtmContextAttribution,
  buildUtmEventProperties,
  buildUtmHeaders,
  generateTrackingUuid,
  hasUtmParams,
  OPENTV_PRODUCT,
  parseBrowserTrackingRuntimeConfig,
  parseUtmFromSearchParams,
  readTrackingRuntimeConfigFromDocument,
  sanitizeTrackingProperties,
  sanitizeUtmTouch,
  type BrowserTrackingRuntimeConfig,
  type BuiltOutboundLink,
  type OutboundAttributionInput,
  type OutboundConversionTarget,
  type TrackingLockReason,
  type UtmAttributionSnapshot,
  type UtmTouch,
} from '@shared/tracking-config';
import type { EventDraft, Tracert as TracertClient } from '@powerformer/tracert';

export type ClientSurface = 'web' | 'desktop';

export const FIRST_TOUCH_STORAGE_KEY = 'opentv.tracking.first_touch' as const;
export const SESSION_UTM_STORAGE_KEY = 'opentv.tracking.session_utm' as const;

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
  /** False when disabling only because /api/settings bootstrap failed transiently (preserve persisted first_touch). */
  readonly clearStoredOnDisable?: boolean;
}

interface QueuedEvent {
  readonly event: string;
  readonly properties: Record<string, unknown>;
}

interface RawLandingSnapshot {
  readonly search: string;
  readonly hostname: string;
  readonly referrer: string;
  readonly capturedAt: string;
}

const MAX_BOOT_QUEUE = 50;

function captureInitialLanding(): RawLandingSnapshot | null {
  try {
    if (typeof window === 'undefined') return null;
    return {
      search: window.location?.search ?? '',
      hostname: window.location?.hostname ?? '',
      referrer: typeof document !== 'undefined' ? (document.referrer ?? '') : '',
      capturedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

let runtimeConfig: BrowserTrackingRuntimeConfig | null = null;
let runtimeConfigPromise: Promise<BrowserTrackingRuntimeConfig | null> | null = null;
let tracertClient: TracertClient | null = null;
let initPromise: Promise<TracertClient | null> | null = null;
let consentEnabled: boolean | null = null;
let currentLocale = 'zh';
let latestAccount: AccountStatus | null = null;
let lastIdentifiedUserId: string | null = null;
let bootQueue: QueuedEvent[] = [];
let pendingInitialLanding: RawLandingSnapshot | null = captureInitialLanding();
let lastSeenLocationSearch: string | null = null;
let utmSyncedOnce = false;
let currentUtmSnapshot: UtmAttributionSnapshot = Object.freeze({
  firstTouch: null,
  sessionUtm: null,
});
const statusListeners = new Set<() => void>();
let cachedStatusSnapshot: WebTrackingStatus | null = null;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function readStoredUtm(storage: Storage | null, key: string): UtmTouch | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return sanitizeUtmTouch(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeStoredUtm(storage: Storage | null, key: string, touch: UtmTouch): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(touch));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function removeStoredUtm(storage: Storage | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

function resetInMemoryUtmAttribution(): void {
  currentUtmSnapshot = Object.freeze({ firstTouch: null, sessionUtm: null });
  pendingInitialLanding = null;
  lastSeenLocationSearch = null;
  utmSyncedOnce = false;
}

function clearStoredUtmAttribution(): void {
  resetInMemoryUtmAttribution();
  removeStoredUtm(safeLocalStorage(), FIRST_TOUCH_STORAGE_KEY);
  removeStoredUtm(safeSessionStorage(), SESSION_UTM_STORAGE_KEY);
}

function applyInboundTouch(
  state: { firstTouch: UtmTouch | null; sessionUtm: UtmTouch | null },
  inbound: UtmTouch | null,
  local: Storage | null,
  session: Storage | null,
): void {
  if (!inbound) return;
  if (!state.firstTouch) {
    state.firstTouch = inbound;
    writeStoredUtm(local, FIRST_TOUCH_STORAGE_KEY, inbound);
  }
  if (hasUtmParams(inbound)) {
    state.sessionUtm = inbound;
    writeStoredUtm(session, SESSION_UTM_STORAGE_KEY, inbound);
  } else if (!state.sessionUtm && inbound.referring_domain) {
    state.sessionUtm = inbound;
    writeStoredUtm(session, SESSION_UTM_STORAGE_KEY, inbound);
  }
}

function syncInboundUtmAttribution(): UtmAttributionSnapshot {
  if (!shouldCollectNow()) {
    return currentUtmSnapshot;
  }
  const currentSearch = typeof window !== 'undefined' ? (window.location?.search ?? '') : '';
  if (utmSyncedOnce && !pendingInitialLanding && currentSearch === lastSeenLocationSearch) {
    return currentUtmSnapshot;
  }

  const local = safeLocalStorage();
  const session = safeSessionStorage();
  const state = {
    firstTouch: readStoredUtm(local, FIRST_TOUCH_STORAGE_KEY),
    sessionUtm: readStoredUtm(session, SESSION_UTM_STORAGE_KEY),
  };

  if (pendingInitialLanding) {
    const landing = pendingInitialLanding;
    pendingInitialLanding = null;
    lastSeenLocationSearch = landing.search;
    const initialTouch = parseUtmFromSearchParams(landing.search, {
      referrer: landing.referrer,
      currentHost: landing.hostname,
      capturedAt: landing.capturedAt,
    });
    applyInboundTouch(state, initialTouch, local, session);
  }

  if (typeof window !== 'undefined' && currentSearch !== lastSeenLocationSearch) {
    lastSeenLocationSearch = currentSearch;
    const currentTouch = parseUtmFromSearchParams(currentSearch, {
      referrer: typeof document !== 'undefined' ? (document.referrer ?? '') : '',
      currentHost: window.location?.hostname ?? '',
      capturedAt: new Date().toISOString(),
    });
    applyInboundTouch(state, currentTouch, local, session);
  }

  if (!state.firstTouch && runtimeConfig?.installUtm) {
    const installTouch = sanitizeUtmTouch(runtimeConfig.installUtm);
    if (installTouch) {
      state.firstTouch = installTouch;
      writeStoredUtm(local, FIRST_TOUCH_STORAGE_KEY, installTouch);
    }
  }

  utmSyncedOnce = true;
  currentUtmSnapshot = Object.freeze({
    firstTouch: state.firstTouch,
    sessionUtm: state.sessionUtm,
  });
  return currentUtmSnapshot;
}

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
    return (
      navigator.doNotTrack === '1' ||
      (window as { doNotTrack?: string }).doNotTrack === '1' ||
      (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true
    );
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
        const res = await fetch('/api/tracking/config', {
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
      syncInboundUtmAttribution();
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
      syncInboundUtmAttribution();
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
                exclude: ['/api/events', '/api/tracking/config'],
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
          const snapshot = syncInboundUtmAttribution();
          const utmProps = buildUtmEventProperties(snapshot);
          const utmContext = buildUtmContextAttribution(snapshot);
          const cleaned = sanitizeTrackingProperties({
            product: OPENTV_PRODUCT,
            surface,
            ...utmProps,
            ...(draft.properties ?? {}),
          });
          const nextAttribution = utmContext
            ? (sanitizeTrackingProperties({
                ...(draft.context.attribution ?? {}),
                ...utmContext,
              }) as EventDraft['context']['attribution'])
            : draft.context.attribution;
          return {
            ...draft,
            ...(nextAttribution
              ? {
                  context: {
                    ...draft.context,
                    attribution: nextAttribution,
                  },
                }
              : {}),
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
  const dntBlocked = isBrowserDntEnabled();
  if (consentEnabled !== true || dntBlocked) {
    bootQueue = [];
    if (dntBlocked || input.clearStoredOnDisable !== false) {
      clearStoredUtmAttribution();
    } else {
      resetInMemoryUtmAttribution();
    }
  }
  notifyStatusListeners();
  await resolveRuntimeConfig();
  if (!shouldCollectNow()) {
    bootQueue = [];
    return;
  }
  syncInboundUtmAttribution();
  await ensureTracertInitialized();
}

export function syncTrackingConsent(enabled: boolean): void {
  consentEnabled = Boolean(enabled);
  if (consentEnabled !== true || isBrowserDntEnabled()) {
    bootQueue = [];
    lastIdentifiedUserId = null;
    clearStoredUtmAttribution();
    if (tracertClient) {
      try {
        tracertClient.setConsent('denied');
      } catch {
        // Ignore consent revoke failures.
      }
    }
    notifyStatusListeners();
    return;
  }
  notifyStatusListeners();
  syncInboundUtmAttribution();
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
  options?: { readonly sendInstantly?: boolean },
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
      tracertClient.capture(
        event,
        cleaned,
        options?.sendInstantly ? { sendInstantly: true } : undefined,
      );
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

export function isOutboundAttributionAllowed(): boolean {
  return getTrackingRuntimeStatus().active;
}

export function createTrackingEntryId(): string {
  return generateTrackingUuid();
}

export function getTrackingAttributionHeaders(): Record<string, string> {
  if (!shouldCollectNow()) return {};
  const snapshot = syncInboundUtmAttribution();
  if (hasUtmParams(snapshot.sessionUtm)) {
    return buildUtmHeaders(snapshot.sessionUtm, 'session');
  }
  if (hasUtmParams(snapshot.firstTouch)) {
    return buildUtmHeaders(snapshot.firstTouch, 'first_touch');
  }
  return {};
}

export function getCurrentUtmSnapshot(): UtmAttributionSnapshot {
  return currentUtmSnapshot;
}

export function buildAttributedOutboundUrl(
  input: Omit<OutboundAttributionInput, 'telemetryEnabled' | 'locale'> & { locale?: string },
): BuiltOutboundLink {
  return buildOpenDesignOutboundUrl({
    ...input,
    locale: input.locale ?? currentLocale,
    telemetryEnabled: isOutboundAttributionAllowed(),
  });
}

export function trackOutboundClick(input: {
  area: string;
  element: string;
  target: OutboundConversionTarget;
  link: BuiltOutboundLink;
}): void {
  // Never emit or queue an entry_id click if the navigated URL was degraded to a clean unattributed URL.
  if (!input.link.attributed) return;
  trackEvent(
    'element_clicked',
    {
      area: input.area,
      element: input.element,
      target: input.target,
      source_product: OPENTV_PRODUCT,
      hook_id: input.link.hookId,
      entry_id: input.link.entryId,
      entry_occurred_at: input.link.entryAt,
      od_entry_source: input.link.entrySource,
      outbound_utm_source: input.link.utmSource,
      outbound_utm_medium: input.link.utmMedium,
      outbound_utm_campaign: input.link.utmCampaign,
    },
    { sendInstantly: true },
  );
}

export async function flushWebTracking(timeoutMs = 2000): Promise<void> {
  if (!tracertClient || !shouldCollectNow()) return;
  try {
    await tracertClient.flush({ timeoutMs });
  } catch {
    // Best-effort flush.
  }
}
