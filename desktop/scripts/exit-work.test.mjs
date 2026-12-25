import assert from 'node:assert/strict';
import { test } from 'node:test';

const tick = () => new Promise(resolve => setImmediate(resolve));

export function sidecarFixture(startup, readiness, actions, proxyCalls, started, created) {
  return { DesktopSidecarManager: class {
    origin = 'http://localhost'; runtimeConfig = startup.runtimeConfig;
    constructor(options) {
      created(options);
      this.resolveProxy = url => options.proxyOptions.ready.then(() => options.resolveProxy(url));
      startup.onSpawn?.(options.onSpawn);
      startup.onFocus?.(options.onFocusStudio);
    }
    async stop() {
      actions.push('stop');
      startup.sidecar?.reject(new Error('Stopped before healthy'));
      startup.load?.reject(new Error('Connection closed'));
      await startup.stopping?.promise;
    }
    async quiesce(interrupt) {
      if (startup.quiesce) return startup.quiesce(interrupt);
      return { state: interrupt ? 'idle' : readiness.shift() ?? 'idle', resume() {} };
    }
    async archive() { return undefined; }
    refreshProjects() {}
    refreshProxy() { proxyCalls.push('refresh'); }
    async healthy() { return true; }
    isRunning() { return startup.exited !== true || this.restarted; }
    async start() {
      this.restarted = started() > 1;
      void this.resolveProxy('https://example.invalid/');
      if (!this.restarted && startup.sidecar) return startup.sidecar.promise;
      return { appUrl: this.origin, managed: true };
    }
  } };
}

export function exitWorkTests(desktopFixture) {
  for (const platform of ['win32', 'linux']) {
    test(platform + ' close keeps the editor alive until interruption is explicit', async t => {
      const f = await desktopFixture(t, platform, false, 'silent', {}, 'system', {
        readiness: ['busy', 'busy'], responses: ['escape', 1],
      });
      f.window.close();
      f.window.close();
      await tick();
      assert.equal(f.dialogs.length, 1);
      assert.equal(f.dialogs[0].defaultId, 0);
      assert.equal(f.dialogs[0].cancelId, 0);
      assert.equal(f.window.isDestroyed(), false);
      assert.ok(f.window.isVisible());
      assert.deepEqual(f.actions, ['save']);
      f.window.close();
      await tick();
      assert.deepEqual(f.actions, ['save', 'save', 'hide', 'flush:1000', 'stop', 'quit']);
    });
  }

  test('a Mac close leaves jobs running, then Quit guards even without an editor', async t => {
    const f = await desktopFixture(t, 'darwin', false, 'silent', {}, 'system', {
      readiness: ['busy', 'busy'], responses: [0, 1],
    });
    f.window.close();
    await tick();
    await tick();
    assert.ok(f.window.isDestroyed());
    assert.equal(f.dialogs.length, 0);
    f.app.quit();
    await tick();
    assert.equal(f.dialogs.length, 1);
    assert.deepEqual(f.actions, ['save']);
    f.app.quit();
    await tick();
    assert.deepEqual(f.actions.slice(-2), ['stop', 'quit']);
  });

  test('relaunch with unknown work is cancellable and never leaks a restart into later quit', async t => {
    const f = await desktopFixture(t, 'linux', false, 'silent', {}, 'system', {
      readiness: ['unavailable'], responses: ['escape'],
    });
    assert.equal(await f.bridge.relaunchApp(), false);
    assert.match(f.dialogs[0].message, /could not|cannot/i);
    assert.deepEqual(f.actions, ['save']);
    f.app.quit();
    await tick();
    assert.ok(!f.actions.includes('relaunch'));
    assert.deepEqual(f.actions.slice(-2), ['stop', 'quit']);
  });
}

test('a timed-out pause is released in IPC order and cannot consume the next reply', async t => {
  const { EventEmitter } = await import('node:events');
  const { quiesce } = await import('../src/sidecarQuiesce.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const messages = [];
  const child = Object.assign(new EventEmitter(), { connected: true, send: message => messages.push(message) });
  const pending = quiesce(child, false);
  t.mock.timers.tick(3000);
  assert.equal((await pending).state, 'unavailable');
  assert.deepEqual(messages[1], { type: 'opentv:resume', id: messages[0].id });
  const next = quiesce(child, false);
  child.emit('message', { ...messages[0], idle: true });
  child.emit('message', { ...messages[2], idle: false });
  assert.equal((await next).state, 'busy');
  assert.equal(child.listenerCount('message'), 0);
});

test('the desktop IPC pause rejects late submissions, then a withdrawn restart resumes the same sidecar', async t => {
  const { fork } = await import('node:child_process');
  const { once } = await import('node:events');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { quiesce } = await import('../src/sidecarQuiesce.ts');
  const { waitForSidecar } = await import('../src/sidecar-ipc.ts');
  const { createShutdown } = await import('../src/shutdown.ts');
  const home = await mkdtemp(join(tmpdir(), 'opentv-work-'));
  const child = fork(new URL('../../server/index.ts', import.meta.url), [], {
    cwd: home, execArgv: ['--experimental-strip-types'], timeout: 15000,
    env: {
      HOME: home, USERPROFILE: home, OPENTV_HOME: home, TMPDIR: home, TMP: home, TEMP: home, PORT: '0',
      SystemRoot: process.env.SystemRoot, PATH: '', CI: 'true', OPENTV_TELEMETRY: '0',
      OPENTV_DESKTOP_APP: '1', OPENTV_PROJECTS_DIR: join(home, 'projects'), OPENTV_CONFIG_PATH: join(home, 'config.json'),
    },
  });
  const closed = once(child, 'close');
  t.after(async () => {
    if (child.connected) child.send('opentv:shutdown');
    await closed;
    await rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const { url, apiToken } = await waitForSidecar(child, '', 10000);
  const headers = { 'Content-Type': 'application/json', ...(apiToken && { 'X-OpenTV-Token': apiToken }) };
  const patch = () => fetch(url + '/api/settings', { method: 'PATCH', headers, body: '{"theme":"light"}' });
  const statuses = [];
  const shutdown = createShutdown(assert.fail, assert.fail, reason => assert.equal(reason, 'withdrawn'), undefined,
    async () => {
      statuses.push((await patch()).status);
      return { status: 'withdrawn' };
    }, async () => {
      const pause = await quiesce(child, false);
      assert.equal(pause.state, 'idle');
      return pause.resume;
    });
  await shutdown.restartAndInstall({}, '1.2.3');
  assert.deepEqual(statuses, [503]);
  assert.equal(shutdown.active, false);
  assert.equal((await patch()).status, 200);
});

export function lateWorkTests(readyFixture, readyOffer) {
  test('manual restart rechecks work after the save and releases the window on veto', async t => {
    const f = await readyFixture(t, 'win32', 'show', { readiness: ['idle', 'busy'] });
    f.result.resolve(readyOffer);
    await f.updates.check('startup');
    await tick();
    await f.bridge.updateReadyAction('restart', '0.1.1', 'banner');
    await tick();
    assert.deepEqual(f.actions, ['notify', 'save', 'error']);
    assert.equal(f.window.enabled, true);
    assert.match(f.errors[0], /Wait for generation/);
    f.app.quit();
    await tick();
    assert.deepEqual(f.actions.slice(-2), ['stop', 'quit']);
  });
}
