import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { desktopRecovery } from '../src/desktopRecovery.ts';
import { guardRenderer, RendererCrashLoopBreaker } from '../src/rendererGuard.ts';
import { superviseSidecar } from '../src/sidecarSupervisor.ts';
import { DesktopSidecarManager } from '../src/sidecar.ts';

test('a managed exit notifies once, reuses its fallback port and ignores a requested stop', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-supervisor-'));
  const busy = createServer((_, res) => res.writeHead(503).end());
  busy.listen(0, '127.0.0.1');
  await once(busy, 'listening');
  const manager = new DesktopSidecarManager({
    appRoot: root, projectsDir: root, packaged: true, preferredPort: busy.address().port,
  });
  t.after(async () => {
    await manager.stop();
    busy.close();
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(path.join(root, 'server'));
  await writeFile(path.join(root, 'server/index.mjs'), `
    import { createServer } from 'node:http';
    process.on('message', () => process.exit(0));
    createServer((req, res) => res.end(JSON.stringify({ok: true, pid: process.pid})))
      .listen(+process.env.PORT, '127.0.0.1');
  `);
  const exits = [];
  manager.onUnexpectedExit = () => exits.push('exit');
  const { appUrl } = await manager.start();
  const child = manager.child;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  assert.deepEqual(exits, ['exit']);
  assert.equal((await manager.start()).appUrl, appUrl);
  await Promise.all([manager.stop(), manager.stop()]);
  assert.deepEqual(exits, ['exit']);
});

test('shutdown during async port allocation cancels the pending spawn', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-stop-'));
  const manager = new DesktopSidecarManager({ appRoot: root, projectsDir: root, packaged: true });
  t.after(async () => {
    await manager.stop();
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(path.join(root, 'server'));
  await writeFile(path.join(root, 'server/index.mjs'), 'process.exit(1)');
  const starting = manager.start();
  await manager.stop();
  await assert.rejects(starting, /cancelled/);
  assert.equal(manager.isRunning(), false);
});

const settle = () => new Promise(resolve => setImmediate(resolve));

function supervise(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const trace = [];
  const manager = {
    async start() { trace.push('start'); return { managed: true, appUrl: 'http://localhost' }; },
    async stop() { trace.push('stop'); },
    async healthy() { return false; },
    isRunning: () => true,
    ...overrides,
  };
  const service = superviseSidecar(manager, {
    recovered: url => trace.push(url),
    offline: reason => trace.push(reason),
    exhausted: () => trace.push('paused'),
  });
  const tick = async ms => {
    await settle();
    t.mock.timers.tick(ms);
    await settle();
  };
  return { manager, service, trace, tick };
}

test('three consecutive missed probes restart once and ignore stale exit/probe races', async t => {
  const pending = Promise.withResolvers();
  const results = [false, false, true, false, false, false, pending.promise];
  const { manager, service, trace, tick } = supervise(t, { async healthy() { return results.shift(); } });
  await service.start();
  for (let n = 0; n < 5; n++) await tick(15_000);
  assert.deepEqual(trace, ['start']);
  await tick(15_000);
  manager.onUnexpectedExit();
  await tick(999);
  assert.deepEqual(trace, ['start', 'health', 'stop']);
  await tick(1);
  assert.deepEqual(trace.slice(-2), ['start', 'http://localhost']);
  await tick(15_000);
  manager.onUnexpectedExit();
  await tick(2_000);
  pending.resolve(false);
  await tick(15_000);
  assert.deepEqual(trace.slice(5), ['exit', 'stop', 'start', 'http://localhost']);
  await service.stop();
});

test('backoff uses a rolling restart budget and explicit retry rearms supervision', async t => {
  const { service, trace, tick, manager } = supervise(t);
  await service.start();
  for (const ms of [1_000, 2_000, 4_000]) {
    manager.onUnexpectedExit();
    await tick(ms - 1);
    assert.equal(trace.at(-1), 'stop');
    await tick(1);
    assert.equal(trace.at(-1), 'http://localhost');
  }
  manager.onUnexpectedExit();
  await tick(70_000);
  assert.equal(trace.at(-1), 'paused');
  assert.equal(service.url, undefined);
  await Promise.all([service.retry(), service.retry()]);
  assert.equal(trace.filter(item => item === 'start').length, 5);
  manager.onUnexpectedExit();
  await service.stop();
  await tick(120_000);
  assert.equal(trace.filter(item => item === 'start').length, 5);
});

test('replacement failures exhaust the budget and shutdown cancels a pending backoff', async t => {
  const { manager, service, trace, tick } = supervise(t);
  await service.start();
  const start = manager.start;
  manager.start = async () => { trace.push('failed'); throw new Error('boot'); };
  manager.onUnexpectedExit();
  for (const ms of [1_000, 2_000, 4_000]) await tick(ms);
  assert.deepEqual(trace, ['start', 'exit', 'stop', 'failed', 'failed', 'failed', 'paused']);
  manager.start = start;
  await service.retry();
  manager.onUnexpectedExit();
  await tick(500);
  await service.stop();
  await tick(60_000);
  assert.equal(trace.filter(item => item === 'start').length, 2);
});

test('no respawn while stop is pending, after shutdown or with an external dev server', async t => {
  const stopped = Promise.withResolvers();
  const { manager, service, tick, trace } = supervise(t, { stop: () => stopped.promise });
  await service.start();
  manager.onUnexpectedExit();
  await tick(120_000);
  assert.deepEqual(trace, ['start', 'exit']);
  const closing = service.stop();
  stopped.resolve();
  await closing;
  await tick(120_000);
  assert.deepEqual(trace, ['start', 'exit']);
  manager.start = async () => ({ managed: false, appUrl: 'dev' });
  manager.healthy = assert.fail;
  const dev = superviseSidecar(manager, { offline: assert.fail, recovered: assert.fail, exhausted: assert.fail });
  await dev.start();
  manager.onUnexpectedExit();
  await tick(120_000);
  assert.equal(dev.url, 'dev');
  await dev.stop();
});

test('the renderer breaker only counts recent crashes and suppresses repeats until cooldown', () => {
  const breaker = new RendererCrashLoopBreaker();
  assert.deepEqual([0, 1, 60_000, 60_001, 60_002, 99_000, 399_000].map(t => breaker.record(t)),
    ['reload', 'reload', 'reload', 'reload', 'pause', 'suppress', 'reload']);
});

test('responsive cancels timers and stale dialogs, a hung reload goes through the save guard', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const trace = [];
  const webContents = Object.assign(new EventEmitter(), {
    reload: () => trace.push('reload'), forcefullyCrashRenderer: () => trace.push('force'),
  });
  const win = Object.assign(new EventEmitter(), { webContents });
  const prompt = Promise.withResolvers();
  guardRenderer(win, {
    active: () => true, chinese: () => false, hung: () => trace.push('hung'), reload: webContents.reload,
    dialogs: { showMessageBox: () => prompt.promise },
    afterCanvasSave: async (action, next) => { trace.push('guard ' + action); next(); },
    crashed: (reason, code, paused) => trace.push({ reason, code, paused }),
  });
  win.emit('unresponsive');
  t.mock.timers.tick(9_999);
  win.emit('responsive');
  t.mock.timers.tick(10_000);
  assert.deepEqual(trace, []);
  win.emit('unresponsive');
  t.mock.timers.tick(10_000);
  win.emit('responsive');
  prompt.resolve({ response: 1 });
  await settle();
  assert.deepEqual(trace, ['hung']);
  win.emit('unresponsive');
  t.mock.timers.tick(10_000);
  await settle();
  webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.deepEqual(trace.slice(1), ['hung', 'guard reload', 'force', 'reload']);
  trace.length = 0;
  for (const reason of ['killed', 'clean-exit', 'crashed', 'oom', 'launch-failed', 'crashed']) {
    webContents.emit('render-process-gone', {}, { reason, exitCode: 1 });
  }
  assert.deepEqual(trace, [
    { reason: 'crashed', code: 1, paused: false }, { reason: 'oom', code: 1, paused: false },
    { reason: 'launch-failed', code: 1, paused: true },
  ]);
});

test('same-port recovery preserves the canvas, a moved origin uses the save guard and retains the route', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const app = Object.assign(new EventEmitter(), { getPath: () => os.tmpdir(), getVersion: () => '1.0.0' });
  const trace = [];
  let url = 'http://127.0.0.1:41730';
  const manager = {
    async start() { return { managed: true, appUrl: url }; },
    async stop() {}, isRunning: () => true,
  };
  const recovery = desktopRecovery({
    app, manager, dialogs: {}, Window: class {}, chinese: () => false,
    shuttingDown: () => false, publish() {}, ready() {},
  });
  const webContents = Object.assign(new EventEmitter(), {
    getURL: () => 'http://127.0.0.1:41730/projects/abc/canvas/def?panel=1',
    send: channel => trace.push(channel),
  });
  const win = Object.assign(new EventEmitter(), {
    webContents, isDestroyed: () => false, async loadURL(destination) { trace.push(destination); },
  });
  let saved = false;
  await recovery.open(win, async (action, next) => {
    trace.push('guard ' + action);
    if (saved) next();
  });
  const crash = async ms => {
    manager.onUnexpectedExit();
    await settle();
    t.mock.timers.tick(ms);
    await settle();
  };
  await crash(1_000);
  assert.deepEqual(trace, [url + '/', 'opentv:service-recovered']);
  url = 'http://127.0.0.1:50000';
  await crash(2_000);
  assert.equal(trace.at(-1), 'guard reload');
  saved = true;
  recovery.reload();
  await settle();
  assert.deepEqual(trace.slice(-3), ['guard reload', url + '/projects/abc/canvas/def?panel=1', 'opentv:service-recovered']);
  let blocked = 0;
  for (const target of ['http://127.0.0.1:41730', url]) {
    webContents.emit('will-navigate', { url: target, preventDefault() { blocked++; } });
  }
  assert.equal(blocked, 1);
  await recovery.stop();
});
