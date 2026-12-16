import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from '../../server/index.ts';
import { cacheDirectory, pruneOldCaches } from '../src/compile-cache.ts';
import { isFuseMount } from '../src/prewarm.ts';
import { readSidecarRss, waitForSidecar } from '../src/sidecar-ipc.ts';
import { createDesktopUpdates } from '../src/updates.ts';
import { checkBudgets } from './budgets.cjs';

async function temporary(t) {
  const home = await mkdtemp(join(tmpdir(), 'opentv-startup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test('only matching IPC readiness unblocks startup, without HTTP', async t => {
  const child = new EventEmitter();
  const origin = 'http://127.0.0.1:1234';
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected poll'));
  const ready = waitForSidecar(child, origin);
  child.emit('message', { type: 'other' });
  assert.equal(child.listenerCount('message'), 1);
  child.emit('message', { type: 'opentv:ready', url: origin });
  await ready;
  assert.equal(fetch.mock.callCount(), 0);
  for (const [event, data] of [['message', { type: 'opentv:ready', url: origin + '0' }],
    ['exit', 1], ['error', Error('spawn')], ['disconnect']]) {
    const rejected = waitForSidecar(child, origin);
    child.emit(event, data);
    await assert.rejects(rejected);
    assert.deepEqual(child.eventNames(), []);
  }
  await assert.rejects(waitForSidecar(child, origin, 5), /timed out/);
  assert.deepEqual(child.eventNames(), []);
});

test('reads only a numeric sidecar RSS response and releases the listener', async () => {
  const child = Object.assign(new EventEmitter(), { connected: true, send() {} });
  const sample = readSidecarRss(child);
  child.emit('message', { type: 'opentv:rss', rss: 'private' });
  child.emit('message', { type: 'opentv:rss', rss: 321 });
  assert.equal(await sample, 321);
  assert.deepEqual(child.eventNames(), []);
  assert.equal(await readSidecarRss(null), undefined);
});

test('AppImage warming respects nested and escaped mount points and skips drifting caches', async t => {
  const mounts = String.raw`dev / ext4
dev /mnt/Open\040TV fuse.AppImage
dev /mnt/Open\040TV/local ext4`;
  assert.equal(isFuseMount('/mnt/Open TV/server', mounts), true);
  assert.equal(isFuseMount('/mnt/Open TV/local', mounts), false);
  assert.equal(isFuseMount('/mnt/Open TV2', mounts), false);
  const profile = await temporary(t);
  assert.equal(cacheDirectory(profile, '1.2.3', 'app'), undefined);
  const cache = cacheDirectory(profile, '1.2.3', '');
  for (const version of ['1.2.3', '1.2.2', 'other']) {
    await mkdir(join(profile, 'compile-cache', version), { recursive: true });
  }
  await pruneOldCaches(cache);
  assert.deepEqual((await readdir(join(profile, 'compile-cache'))).sort(), ['1.2.3', 'other']);
});

test('manual checks skip the delayed startup timer and reuse macOS signature verification', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let verifies = 0;
  const notices = [];
  const updates = createDesktopUpdates({
    packaged: true, platform: 'darwin', signed: async () => { verifies++; return false; },
    notify: async notice => { notices.push(notice); },
  });
  const stop = updates.start(new EventEmitter());
  await updates.check('manual');
  t.mock.timers.tick(12_000);
  await updates.check('manual');
  assert.equal(verifies, 1);
  assert.deepEqual(notices, ['unsupported', 'unsupported']);
  stop();
});

test('desktop listen and projects work while startup watcher sync is blocked', async t => {
  const home = await temporary(t);
  const previous = process.env.OPENTV_DESKTOP_APP;
  process.env.OPENTV_DESKTOP_APP = '1';
  t.after(() => {
    if (previous === undefined) delete process.env.OPENTV_DESKTOP_APP;
    else process.env.OPENTV_DESKTOP_APP = previous;
  });
  const server = await createServer({ projectsDir: join(home, 'projects'), configPath: join(home, 'config.json') });
  const sync = Promise.withResolvers();
  const entered = Promise.withResolvers();
  server.watcher.syncProjects = async () => { entered.resolve(); return sync.promise; };
  t.after(async () => { sync.resolve(false); if (server.server.listening) await server.close(); });
  const { url } = await server.listen(0);
  await entered.promise;
  const health = await (await fetch(url + '/api/health?media=0')).json();
  assert.equal(health.ok, true);
  assert.ok(!('ffmpegPath' in health));
  assert.equal((await fetch(url + '/api/projects')).status, 200);
  const closing = server.close();
  const retry = await server.app.request('/api/events');
  assert.equal(retry.status, 204);
  assert.equal(retry.headers.get('connection'), 'close');
  sync.resolve(false);
  await closing;
});

test('media revalidation honors validator precedence, modifications, and byte ranges', async t => {
  const home = await temporary(t);
  const server = await createServer({ projectsDir: join(home, 'projects'), configPath: join(home, 'config.json'), enableWatcher: false });
  t.after(() => server.close());
  const { project } = await server.store.createProject({ name: 'Test' });
  const file = join(project.rootDir, 'assets', 'clip.mp4');
  await writeFile(file, '1234');
  const url = '/api/projects/' + project.id + '/assets/file?path=assets/clip.mp4';
  const get = headers => server.app.request(url, { headers });
  const first = await get();
  assert.equal(await first.text(), '1234');
  const etag = first.headers.get('etag');
  const date = first.headers.get('last-modified');
  assert.match(etag, /^W\//);
  const cached = await get({ 'if-none-match': '"other", ' + etag });
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), '');
  assert.equal((await get({ 'if-modified-since': date })).status, 304);
  const head = await server.app.request(url, { method: 'HEAD', headers: { range: 'bytes=1-2' } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '4');
  assert.equal(head.body, null);
  const full = await get({ range: 'bytes=1-2', 'if-range': etag });
  assert.equal(full.status, 200);
  assert.equal(await full.text(), '1234');
  const range = await get({ range: 'bytes=1-2' });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), '23');
  await writeFile(file, 'changed');
  const updated = await get({ 'if-none-match': etag, 'if-modified-since': date });
  assert.equal(updated.status, 200);
  assert.equal(await updated.text(), 'changed');
});

test('missing samples and regressions fail budgets', () => {
  checkBudgets('normal', { homeMs: 500 });
  for (const value of [0, NaN, 9001]) assert.throws(() => checkBudgets('invalid', { homeMs: value }));
});
