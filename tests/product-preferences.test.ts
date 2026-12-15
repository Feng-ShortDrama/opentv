import assert from 'node:assert/strict';
import { test } from 'node:test';
import manifest from '../packages/opentv/open-design.json' with { type: 'json' };
import { createCanvasSaves } from '../web/src/store/canvasSaves.ts';
import { localPreferences } from '../web/src/store/preferences.ts';

test('standalone migrates each legacy preference once using the product schema', () => {
  const values = new Map<string, string>();
  const preferences = localPreferences({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  });
  const { schemaVersion, legacyKeys } = manifest.od.storage;
  assert.deepEqual(legacyKeys.map(({ key }) => key), [
    'canvasMinimapVisible', 'agent.favorites.v1', 'agent.memory.v1',
    'theme', 'locale', 'userPresets', 'canvasInputMode', 'canvasScrollbarMode',
  ]);
  for (const { key, legacy } of legacyKeys) {
    const destination = `od.${manifest.name}.v${schemaVersion}.${key}`;
    values.set(legacy, 'old');
    assert.equal(preferences.get(key), 'old');
    assert.equal(values.get(destination), 'old');
    assert.ok(!values.has(legacy));
    preferences.set(key, 'new');
    values.set(legacy, 'stale');
    assert.equal(preferences.get(key), 'new');
    assert.equal(values.get(destination), 'new');
  }
});

test('standalone can still read the original value if migration cannot write', () => {
  const preferences = localPreferences({
    getItem: (key) => key === 'opentv.theme' ? 'light' : null,
    setItem() { throw new Error('quota exceeded'); },
    removeItem() { assert.fail('must not discard a preference before writing it'); },
  });
  assert.equal(preferences.get('theme'), 'light');
});

test('unmount flushes only the latest edit and waits for its bounded save', async () => {
  const saves = createCanvasSaves();
  const pending = Promise.withResolvers<void>();
  let calls = 0;
  await saves.schedule('canvas', async () => assert.fail('superseded save'), false);
  await saves.schedule('canvas', async (signal) => {
    assert.ok(signal instanceof AbortSignal);
    calls++;
    await pending.promise;
  }, false);
  let disposed = false;
  const done = saves.flush().then(() => { disposed = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(disposed, false);
  pending.resolve();
  await done;
  await saves.flush();
  assert.equal(calls, 1);
  assert.equal(disposed, true);
});

test('deleting a canvas cancels only its own pending save, including on unmount', async () => {
  const saves = createCanvasSaves();
  const saved: string[] = [];
  await saves.schedule('keep', async () => { saved.push('keep'); }, false);
  assert.equal(saves.cancel('other'), false);
  await saves.flush();
  await saves.schedule('delete', async () => { saved.push('delete'); }, false);
  assert.equal(saves.cancel('delete'), true);
  await saves.flush();
  assert.deepEqual(saved, ['keep']);
});
