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
  await saves.schedule(async () => assert.fail('superseded save'), false);
  await saves.schedule(async (signal) => {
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

test('a failed or superseded save keeps leave protection until every canvas is saved', async () => {
  const changes: boolean[] = [];
  const saves = createCanvasSaves(dirty => changes.push(dirty));
  const pending = Promise.withResolvers<boolean>();
  const older = saves.schedule(() => pending.promise, true, 'one');
  const newer = saves.schedule(async () => false, true, 'one');
  pending.resolve(true);
  await Promise.all([older, newer]);
  await saves.schedule(async () => true, true, 'two');
  assert.ok(changes.length && changes.every(Boolean));
  await saves.schedule(async () => true, true, 'one');
  assert.equal(changes.at(-1), false);
});

test('teardown saves both canvases and waits for a write already started by its timer', async () => {
  const dirty: boolean[] = [];
  const saves = createCanvasSaves(value => dirty.push(value));
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  await saves.schedule(async () => { started.resolve(); await finish.promise; }, false, 'A');
  let second = 0;
  await saves.schedule(async () => { second++; }, false, 'B');
  await started.promise;
  let done = false;
  const disposing = saves.dispose().then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(second, 1);
  assert.equal(done, false);
  assert.equal(dirty.at(-1), true);
  finish.resolve();
  await disposing;
  assert.equal(dirty.at(-1), false);
});

test('unmount bounds slow saves and aborts their requests', async () => {
  const saves = createCanvasSaves();
  let request: AbortSignal | undefined;
  await saves.schedule(async signal => { request = signal; await new Promise(() => {}); }, false);
  await saves.dispose();
  assert.equal(request?.aborted, true);
});
