import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createCanvasSaves } from '../web/src/store/canvasSaves.ts';

test('failed saves retain the document through bounded backoff and manual retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saves = createCanvasSaves();
  const attempts: string[] = [];
  const changes: boolean[] = [];
  const unsubscribe = saves.subscribe(() => changes.push(saves.hasUnsavedChanges()));
  let offline = true;
  saves.enqueue('p:a', async () => {
    attempts.push('QA CHANGED');
    if (offline) throw new Error('503');
  });
  for (const delay of [250, 1000, 2000, 4000]) {
    const before = attempts.length;
    t.mock.timers.tick(delay - 1);
    assert.equal(attempts.length, before);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(attempts.length, before + 1);
    assert.equal(saves.status(), 'error');
    assert.ok(saves.hasUnsavedChanges());
  }
  t.mock.timers.tick(60_000);
  assert.equal(attempts.length, 4);
  offline = false;
  assert.equal(await saves.flushAll(), true);
  assert.deepEqual(attempts, Array(5).fill('QA CHANGED'));
  assert.equal(saves.status(), 'synced');
  assert.equal(changes.at(-1), false);
  assert.ok(changes.slice(0, -1).every(Boolean));
  unsubscribe();
});

test('flush joins in-flight writes and drains only the newest edit per canvas', async () => {
  for (const failed of [false, true]) {
    const saves = createCanvasSaves();
    const writes: string[] = [];
    const first = Promise.withResolvers<void>();
    saves.enqueue('p:a', () => {
      writes.push('first');
      return first.promise;
    });
    void saves.flush('p:a');
    saves.enqueue('p:a', async () => writes.push('obsolete'));
    saves.enqueue('p:a', async () => writes.push('latest'));
    saves.enqueue('q:a', async () => writes.push('independent'));
    const leaving = saves.canLeave(() => assert.fail('successful flush must not prompt'));
    assert.deepEqual(writes, ['first', 'independent']);
    assert.ok(saves.hasUnsavedChanges('p:a'));
    if (failed) first.reject(new Error('503'));
    else first.resolve();
    assert.ok(await leaving);
    assert.deepEqual(writes, ['first', 'independent', 'latest']);
    assert.ok(!saves.hasUnsavedChanges());
  }
});

test('cancel keeps edits protected on navigation and unload until explicit discard', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saves = createCanvasSaves();
  let attempts = 0;
  let prompts = 0;
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    saves.beforeUnload(event as BeforeUnloadEvent);
    return event.defaultPrevented;
  };
  assert.equal(unload(), false);
  saves.enqueue('p:a', async () => { attempts++; throw new Error('503'); });
  assert.equal(unload(), true);
  assert.equal(attempts, 1);
  assert.equal(await saves.canLeave(() => { prompts++; return false; }), false);
  assert.equal(saves.status(), 'error');
  assert.equal(await saves.canLeave(() => { prompts++; return true; }), true);
  assert.equal(prompts, 2);
  t.mock.timers.tick(10_000);
  assert.equal(attempts, 2);
  assert.equal(unload(), false);
});
