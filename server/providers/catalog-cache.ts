import type { ModelCatalogWarning, ModelDescriptor } from '../../shared/types.ts';
import type { CatalogQuery } from './catalog-query.ts';

const MODEL_CATALOG_CACHE_TTL_MS = 30_000;
const aggregate = '||';

export type ModelCatalog = { models: ModelDescriptor[]; warnings: ModelCatalogWarning[] };

type CatalogSnapshot = { fetchedAt: number; result: ModelCatalog; retries: Array<() => number>; request: number };

export function catalogFresh(snapshot: CatalogSnapshot, now: number, background = false) {
  return now - snapshot.fetchedAt < MODEL_CATALOG_CACHE_TTL_MS &&
    (background || snapshot.retries.every(deadline => now < deadline()));
}

export class CatalogCache {
  private readonly snapshots = new Map<string, CatalogSnapshot>();
  private readonly inFlight = new Map<string, Promise<ModelCatalog>>();
  private epoch = 0;
  private aggregateEpoch = 0;
  private refreshingProviders = 0;
  private request = 0;

  clear() {
    this.epoch++;
    this.refreshingProviders = 0;
    this.snapshots.clear();
    this.inFlight.clear();
  }

  get(key: string) {
    return this.snapshots.get(key);
  }

  private invalidateAggregate() {
    this.aggregateEpoch++;
    this.snapshots.delete(aggregate);
    this.inFlight.delete('active:' + aggregate);
    this.inFlight.delete('hidden:' + aggregate);
  }

  async load(opts: CatalogQuery, collect: (retries: Array<() => number>) => Promise<ModelCatalog>) {
    const key = [opts.modality, opts.providerId, opts.query?.trim().toLowerCase()].join('|');
    const flightKey = (opts.retry === 'background' ? 'hidden:' : 'active:') + key;
    const reuse = !opts.refresh && !opts.signal;
    if (reuse) {
      const cached = this.snapshots.get(key);
      if (cached && catalogFresh(cached, Date.now(), opts.retry === 'background')) return cached.result;
      const pending = this.inFlight.get(flightKey);
      if (pending) return pending;
    }

    // A provider refresh supersedes aggregate lookups started before or during it.
    const refreshingProvider = opts.refresh && opts.providerId;
    if (refreshingProvider) {
      this.refreshingProviders++;
      this.invalidateAggregate();
    }
    const epoch = this.epoch;
    const aggregateEpoch = this.aggregateEpoch;
    const request = ++this.request;
    const retries: Array<() => number> = [];
    const pending = collect(retries);
    if (reuse) this.inFlight.set(flightKey, pending);
    try {
      const result = await pending;
      if (epoch !== this.epoch || (this.snapshots.get(key)?.request ?? 0) > request) return result;
      if (key === aggregate && (this.refreshingProviders || aggregateEpoch !== this.aggregateEpoch)) return result;
      if (!result.warnings.some(w => w.code === 'KEYCHAIN_UNAVAILABLE' || w.code === 'API_KEY_UNREADABLE')) {
        this.snapshots.set(key, { request, fetchedAt: Date.now(), result, retries });
      }
      return result;
    } finally {
      if (refreshingProvider && epoch === this.epoch) {
        this.refreshingProviders--;
        this.invalidateAggregate();
      }
      if (this.inFlight.get(flightKey) === pending) this.inFlight.delete(flightKey);
    }
  }
}
