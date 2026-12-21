import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CatalogCache, type ModelCatalog } from '../server/providers/catalog-cache.ts';

const catalog = (): ModelCatalog => ({ models: [], warnings: [] });
const refresh = { providerId: 'studio', refresh: true };
const unrelated = { providerId: 'second', query: 'studio|clip' };

for (const [label, query] of [
  ['filtered aggregate', { modality: 'video', query: 'First | Last' }],
  ['filtered provider', { modality: 'audio', providerId: 'studio', query: 'Voice' }],
] as const) {
  test('provider refresh invalidates the ' + label + ' snapshot without evicting other providers', async () => {
    const cache = new CatalogCache();
    const old = await cache.load(query, async () => catalog());
    const other = await cache.load(unrelated, async () => catalog());
    const updated = await cache.load(refresh, async () => catalog());
    assert.equal(await cache.load({ providerId: refresh.providerId }, async () => catalog()), updated);
    assert.equal(await cache.load(unrelated, async () => catalog()), other);
    assert.notEqual(await cache.load(query, async () => catalog()), old);
  });

  for (const retry of ['automatic', 'background'] as const) {
    test('a provider refresh detaches ' + retry + ' lookups for the ' + label, async () => {
      const cache = new CatalogCache();
      const delayed = Promise.withResolvers<ModelCatalog>();
      const pending = cache.load({ ...query, retry }, () => delayed.promise);
      await cache.load(refresh, async () => catalog());
      const fresh = catalog();
      let collected = false;
      const next = cache.load({ ...query, retry }, async () => { collected = true; return fresh; });
      delayed.resolve(catalog());
      await pending;
      assert.equal(collected, true);
      assert.equal(await next, fresh);
      assert.equal(await cache.load(query, async () => catalog()), fresh);
    });
  }

  test('a ' + label + ' lookup started during refresh cannot republish stale rows', async () => {
    const cache = new CatalogCache();
    const refreshing = Promise.withResolvers<ModelCatalog>();
    const pending = cache.load(refresh, () => refreshing.promise);
    const delayed = Promise.withResolvers<ModelCatalog>();
    const stale = cache.load(query, () => delayed.promise);
    refreshing.resolve(catalog());
    await pending;
    delayed.resolve(catalog());
    assert.notEqual(await stale, await cache.load(query, async () => catalog()));
  });
}
