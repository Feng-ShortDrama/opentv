import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DesktopSidecarManager } from '../src/sidecar.ts';
import { checkDesktopUpdate, createShutdown } from '../src/updates.ts';

async function simulate({ packaged = true, platform = 'linux', env = { APPIMAGE: '/tmp/OpenTV' },
  signed = true, choice = 'open', accept = true, failure, version = '1.2.3', userData }) {
  const calls = [];
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    async downloadUpdate() {
      calls.push('download');
      if (failure === 'download') throw new Error('offline');
      return ['installer'];
    },
    async checkForUpdates() {
      calls.push('check');
      if (failure === 'check') {
        this.emit('error', new Error('404'));
        throw new Error('404');
      }
      return {
        isUpdateAvailable: true,
        updateInfo: { version, releaseUrl: 'https://example.invalid/download' },
        downloadPromise: this.autoDownload ? this.downloadUpdate() : null,
      };
    },
    quitAndInstall() {
      calls.push('install');
      if (failure === 'install') throw new Error('install failed');
      if (failure === 'async') setImmediate(() => this.emit('error', new Error('install failed')));
      if (failure === 'both') {
        this.emit('error', new Error('install failed'));
        throw new Error('install failed');
      }
    },
  });
  const shutdown = createShutdown(
    async () => {
      calls.push('shutdown');
      await new Promise(resolve => setImmediate(resolve));
      if (failure === 'stop') throw new Error('sidecar not stopped');
      calls.push('stopped');
    },
    () => calls.push('quit'),
    () => calls.push('show error'),
  );
  await checkDesktopUpdate({
    packaged, platform, env, userData,
    signed: async () => signed,
    load: async () => { calls.push('load'); return updater; },
    promptRelease: async v => { calls.push('prompt ' + v); return choice; },
    openExternal: async url => { calls.push(url); },
    confirmRestart: async v => { calls.push('confirm ' + v); return accept; },
    restartAndInstall: shutdown.restartAndInstall,
  });
  await new Promise(resolve => setImmediate(resolve));
  if (calls.includes('check')) {
    assert.equal(updater.autoDownload, platform === 'darwin');
    assert.equal(updater.autoInstallOnAppQuit, false);
  }
  return calls;
}

test('skip dev, unsigned macOS, unpacked Linux and portable Windows', async () => {
  for (const options of [{ packaged: false }, { platform: 'darwin', signed: false },
    { env: {} }, { platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'app.exe' } }]) {
    assert.deepEqual(await simulate(options), []);
  }
});

for (const platform of ['linux', 'win32']) {
  test(`${platform} only prompts, never downloads or installs, and remembers a skipped version`, async t => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'opentv-updates-'));
    t.after(() => rm(userData, { recursive: true, force: true }));
    const options = { platform, userData };
    const checked = ['load', 'check'];
    const prompt = [...checked, 'prompt 1.2.3'];
    assert.deepEqual(await simulate(options), [...prompt, 'https://github.com/nexu-io/opentv/releases']);
    assert.deepEqual(await simulate({ ...options, choice: 'later' }), prompt);
    assert.deepEqual(await simulate({ ...options, choice: 'skip' }), prompt);
    assert.deepEqual(await simulate(options), checked);
    assert.deepEqual(await simulate({ ...options, choice: 'later', version: '1.2.4' }),
      [...checked, 'prompt 1.2.4']);
  });
}

test('signed Mac waits for download, consent and sidecar shutdown before install', async () => {
  const options = { platform: 'darwin' };
  const ready = ['load', 'check', 'download', 'confirm 1.2.3'];
  assert.deepEqual(await simulate(options), [...ready, 'shutdown', 'stopped', 'install']);
  assert.deepEqual(await simulate({ ...options, accept: false }), ready);
  assert.deepEqual(await simulate({ ...options, failure: 'stop' }), [...ready, 'shutdown', 'show error', 'quit']);
  for (const failure of ['install', 'async', 'both']) {
    assert.deepEqual(await simulate({ ...options, failure }),
      [...ready, 'shutdown', 'stopped', 'install', 'show error', 'quit']);
  }
});

test('repeated quits wait for the same stop and allow the final quit through', async () => {
  const calls = [];
  const event = { preventDefault: () => calls.push('prevent') };
  const shutdown = createShutdown(async () => {
    calls.push('stop');
    await new Promise(resolve => setImmediate(resolve));
    calls.push('stopped');
  }, () => {
    calls.push('quit');
    shutdown.beforeQuit(event);
  }, () => assert.fail('unexpected install error'));
  shutdown.beforeQuit(event);
  shutdown.beforeQuit(event);
  assert.deepEqual(calls, ['prevent', 'stop', 'prevent']);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['prevent', 'stop', 'prevent', 'stopped', 'quit']);
});

test('both prompts only display bounded version labels', async t => {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'opentv-updates-'));
  t.after(() => rm(userData, { recursive: true, force: true }));
  for (const platform of ['linux', 'darwin']) {
    const options = { platform, userData, accept: false, choice: 'later' };
    const checked = platform === 'darwin' ? ['load', 'check', 'download'] : ['load', 'check'];
    const prompt = platform === 'darwin' ? 'confirm ' : 'prompt ';
    for (const version of ['1.2.3-rc.1+build-2', '1.2.3-' + 'a'.repeat(58)]) {
      assert.deepEqual(await simulate({ ...options, version }), [...checked, prompt + version]);
    }
    for (const version of [null, '', 'Click-here', '1.2.3\nInstall now', '1.2.3-\u202eabc', '1.2.3-' + 'a'.repeat(59)]) {
      assert.deepEqual(await simulate({ ...options, version }), checked);
    }
  }
});

test('private feed and failed downloads stay silent', async () => {
  for (const platform of ['linux', 'win32', 'darwin']) {
    assert.deepEqual(await simulate({ platform, failure: 'check' }), ['load', 'check']);
  }
  assert.deepEqual(await simulate({ platform: 'darwin', failure: 'download' }), ['load', 'check', 'download']);
});

test('a broken shutdown channel falls back to SIGTERM without waiting for SIGKILL', async () => {
  for (const asyncError of [false, true]) {
    const signals = [];
    const manager = new DesktopSidecarManager({ appRoot: '/', projectsDir: '/' });
    manager.child = Object.assign(new EventEmitter(), {
      connected: true, exitCode: null,
      send(_message, callback) {
        if (asyncError) queueMicrotask(() => callback(new Error('channel closed')));
        else throw new Error('channel closed');
      },
      kill(signal) {
        signals.push(signal);
        queueMicrotask(() => this.emit('exit'));
      },
    });
    await manager.stop(100);
    assert.deepEqual(signals, ['SIGTERM']);
  }
});
