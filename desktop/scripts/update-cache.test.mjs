import assert from 'node:assert/strict';
import { test } from 'node:test';

export function testUpdateCache(nsisFixture) {
  test('cache cleanup and update checks exclude each other and preserve the staged installer', async t => {
    const { updates, checks } = await nsisFixture(t);
    const release = updates.reserveCache();
    assert.throws(() => updates.reserveCache(), /busy/);
    const waiting = updates.check('startup');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(checks, []);
    release();
    await waiting;
    assert.equal(updates.staged.target, '1.2.3');
    assert.throws(() => updates.reserveCache(), /busy/);
    assert.equal(updates.staged.updater.autoInstallOnAppQuit, true);
  });

  test('an in-flight update prevents cleanup even before the installer is staged', async t => {
    const { updates } = await nsisFixture(t);
    const check = updates.check('manual');
    try {
      assert.throws(() => updates.reserveCache(), /busy/);
    } finally {
      await check;
    }
  });
}
