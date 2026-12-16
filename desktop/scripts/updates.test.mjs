import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createClient } from 'electron-updater/out/providerFactory.js';
import { parse } from 'yaml';
import { guardCanvasLeave } from '../src/canvasLeave.ts';
import { DesktopSidecarManager } from '../src/sidecar.ts';
import { checkDesktopUpdate, createShutdown } from '../src/updates.ts';

const stable = 'https://releases.open-design.ai/opentv/desktop/stable/';

test('the packaged provider checks stable R2 feeds and resolves both Mac blockmaps', async () => {
  const { publish } = parse(await readFile(new URL('../electron-builder.yml', import.meta.url), 'utf8'));
  assert.deepEqual(publish, { provider: 'generic', url: stable, channel: 'latest', useMultipleRangeRequest: false });
  const zip = version => `${version}/OpenTV-${version}-mac-arm64.zip`;
  for (const [platform, manifest] of [['win32', 'latest.yml'], ['darwin', 'latest-mac.yml']]) {
    const provider = createClient(publish, {}, {
      platform,
      executor: {
        async request({ protocol, hostname, path }) {
          assert.equal(protocol + '//' + hostname + path, stable + manifest);
          const url = platform === 'darwin' ? zip('0.1.0') : '0.1.0/OpenTV-0.1.0-win-x64-setup.exe';
          return JSON.stringify({ version: '0.1.0', files: [{ url, sha512: 'digest' }] });
        },
      },
    });
    const info = await provider.getLatestVersion();
    if (platform === 'darwin') {
      const [file] = provider.resolveFiles(info);
      assert.equal(file.url.href, stable + zip('0.1.0'));
      assert.equal(provider.isUseMultipleRangeRequest, false);
      const maps = await provider.getBlockMapFiles(file.url, '0.0.9', info.version);
      assert.deepEqual(maps.map(url => url.href), ['0.0.9', '0.1.0'].map(v => stable + zip(v) + '.blockmap'));
    }
  }
});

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
    const installer = platform === 'win32' ? 'OpenTV-win-x64-setup.exe' : 'OpenTV-linux-x86_64.AppImage';
    assert.deepEqual(await simulate(options), [...prompt, stable + 'latest/' + installer]);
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

function leaveFixture(flush, confirmDiscard) {
  const win = new EventEmitter();
  const web = new EventEmitter();
  let destroyed = false;
  let closed = 0;
  let shutdown = false;
  const veto = () => {
    let overridden = false;
    web.emit('will-prevent-unload', { preventDefault() { overridden = true; } });
    return overridden;
  };
  Object.assign(win, {
    webContents: Object.assign(web, { executeJavaScript: flush }),
    isDestroyed: () => destroyed,
    destroy: () => { destroyed = true; },
    close: () => {
      let cancelled = false;
      win.emit('close', { preventDefault() { cancelled = true; } });
      if (!cancelled && veto()) closed++;
    },
  });
  const leave = guardCanvasLeave(win, () => shutdown, confirmDiscard);
  return { win, web, veto, leave, closed: () => closed, shutdown() { shutdown = true; } };
}

test('native close serializes checks, respects Stay, and overrides the renderer only after discard', async () => {
  let prompts = 0;
  const f = leaveFixture(async () => false, async () => ++prompts === 2);
  f.win.close();
  f.win.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts, 1);
  assert.equal(f.veto(), false);
  assert.equal(f.closed(), 0);
  f.win.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.closed(), 1);
  assert.ok(f.veto(), 'approval persists through asynchronous close events');
});

test('renderer timeout releases the guard and a confirmed fallback can destroy a stuck window', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let prompts = 0;
  const f = leaveFixture(() => new Promise(() => {}), async () => ++prompts === 2);
  for (let i = 1; i <= 2; i++) {
    f.win.close();
    t.mock.timers.tick(7500);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(prompts, i);
    assert.equal(f.win.isDestroyed(), i === 2);
  }
});

test('quit and update start shutdown only after approval, reload approval expires on load', async () => {
  for (const install of [false, true]) {
    const calls = [];
    const shutdown = createShutdown(async () => { calls.push('stop'); }, () => calls.push('quit'), assert.fail);
    let allow = false;
    const f = leaveFixture(async () => { throw new Error('renderer unavailable'); }, async () => allow);
    const proceed = () => install
      ? shutdown.restartAndInstall({ on() {}, quitAndInstall() { calls.push('install'); } })
      : shutdown.beforeQuit({ preventDefault() {} });
    await f.leave('quit', proceed);
    assert.deepEqual(calls, []);
    allow = true;
    await f.leave('quit', proceed);
    assert.deepEqual(calls, ['stop', install ? 'install' : 'quit']);
    assert.ok(f.veto());
  }
  const f = leaveFixture(async () => true, assert.fail);
  await f.leave('reload', () => assert.ok(f.veto()));
  f.web.emit('did-finish-load');
  assert.equal(f.veto(), false);
  f.shutdown();
  assert.equal(f.veto(), true);
});
