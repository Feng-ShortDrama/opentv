import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, rm, symlink, truncate, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { clearRuntimeStateIfOwned, readRuntimeState, writeRuntimeState } from '../server/mcp/runtime-state.ts';
import { bundleBody, findActivation, parseLink } from '../desktop/src/activation.ts';
import { createInventory, storageLayout } from '../desktop/src/storage.ts';
import { pruneCache, readLogTail, reserveH3, rotateH3Log } from '../server/storage-maintenance.ts';
import type { TestContext } from 'node:test';

test('a live runtime owner survives a second writer and its shutdown', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runtime-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'runtime.json');
  const state = { pid: process.pid, host: 'localhost', origin: 'http://localhost:1', port: 1,
    mcpUrl: 'http://localhost:1/mcp', projectsDir: dir, startedAt: '', version: '', managedBy: 'server' as const };
  await writeRuntimeState(state, file);
  const first = await readFile(file, 'utf8');
  await writeRuntimeState({ ...state, pid: 2147483647 }, file);
  assert.equal(await clearRuntimeStateIfOwned(2147483647, file), false);
  assert.equal(await readFile(file, 'utf8'), first);
  await writeFile(file, JSON.stringify({ ...state, pid: 2147483647 }));
  await writeRuntimeState(state, file);
  assert.deepEqual(await readRuntimeState(file), state);
});

test('activation permits only channel-local canvas and preview routes', async t => {
  assert.deepEqual(parseLink('opendesign-tv://open?project=abc-3', false), { route: '/projects/abc-3/canvas' });
  assert.deepEqual(parseLink('opendesign-tv-candidate://template/?id=tpl_a', true), { route: '/?template=tpl_a' });
  assert.equal(parseLink('opendesign-tv://open?project=x', true), undefined);
  for (const input of ['open?project=..', 'open?project=%2f', 'open?project=a&project=b', 'open?project=a#',
    'open?project=abc\n', 'open?project=a&clone=1', 'template?id=..\\foo', 'user@open?project=a',
    'open:80?project=a', 'open/../open?project=a', 'open?project=' + 'a'.repeat(300)]) {
    assert.equal(parseLink('opendesign-tv://' + input, false), undefined, input);
  }
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'activation-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const name of ['a.ODTV', 'a.opentv.zip', 'a.opendesign-tv.zip', 'a.zip']) {
    const file = path.join(cwd, name);
    await writeFile(file, '');
    assert.deepEqual(findActivation(['--', name], false, cwd), name === 'a.zip' ? undefined : { file });
    assert.equal(findActivation(['opendesign-tv://open?project=x%0a', name], false, cwd), undefined);
  }
});

test('desktop imports use a file-backed ZIP and reject oversized archives before upload', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bundle-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'project.odtv');
  await writeFile(file, 'small');
  const body = await bundleBody(file);
  assert.equal(body.type, 'application/zip');
  assert.equal(await body.text(), 'small');
  await truncate(file, 512 * 1024 * 1024 + 1);
  await assert.rejects(bundleBody(file), /512 MiB/);
});

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'inventory-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const paths = {
    home, temp: path.join(home, 'tmp'), profile: path.join(home, 'profile'), projects: path.join(home, 'projects'),
    logs: path.join(home, 'profile', 'logs'), cache: path.join(home, '.opentv', 'cache'),
    runtime: path.join(home, '.opentv', 'runtime.json'),
  };
  const { roots } = storageLayout(paths);
  for (const dir of Object.values(roots).flat()) await mkdir(dir, { recursive: true, mode: 0o700 });
  const manifest = path.join(paths.profile, 'layout.json');
  const inventory = createInventory(paths);
  return { paths, roots, manifest, inventory };
}

const approve = async () => true;
const hash = '0'.repeat(64) + '.zip';

test('inventory never removes projects, unknown files, hard links, or content changed after the prompt', async t => {
  const { roots, paths, manifest, inventory } = await fixture(t);
  assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')), storageLayout(paths));
  const project = path.join(paths.projects, hash);
  const bundle = path.join(roots.templates[0], hash);
  const unknown = path.join(roots.templates[0], 'film.zip');
  await writeFile(project, 'project');
  await writeFile(bundle, 'zip');
  await writeFile(unknown, 'film');
  await link(project, path.join(roots.templates[0], 'a'.repeat(64) + '.zip'));
  const rows = await inventory.scan();
  assert.equal(rows.find(row => row.group === 'projects')?.reclaimable, 0);
  assert.equal(rows.find(row => row.group === 'templates')?.reclaimable, 3);
  await assert.rejects(inventory.clean('projects', approve), /Read-only/);
  await inventory.clean('templates', async () => false);
  assert.equal(await readFile(bundle, 'utf8'), 'zip');
  await assert.rejects(inventory.clean('templates', async () => {
    await writeFile(bundle, 'changed');
    return true;
  }), /changed/);
  await inventory.clean('templates', approve);
  await assert.rejects(readFile(bundle), { code: 'ENOENT' });
  assert.equal(await readFile(unknown, 'utf8'), 'film');
  assert.equal(await readFile(project, 'utf8'), 'project');
});

test('future or broken layouts remain untouched and disable cleanup, even for a running instance', async t => {
  const { roots, manifest, inventory, paths } = await fixture(t);
  const cache = path.join(roots.vision[0], 'aaaaaaaaaaaaaaaa');
  await writeFile(cache, 'vision');
  for (const data of ['{', '{"formatVersion":2}']) {
    await writeFile(manifest, data);
    const next = createInventory(paths);
    await assert.rejects(inventory.clean('vision', approve), /Read-only/);
    assert.equal((await next.scan()).find(row => row.group === 'vision')?.reclaimable, 0);
    assert.equal(await readFile(manifest, 'utf8'), data);
    assert.equal(await readFile(cache, 'utf8'), 'vision');
  }
});

test('H3 cleanup requires a completed managed download and idle workers and preserves unrelated assets', async t => {
  const { paths, roots, inventory } = await fixture(t);
  const root = roots.models[0];
  const component = path.join(root, 'FL2VA', 'transformer');
  await mkdir(component, { recursive: true });
  const weight = path.join(component, 'model-00001-of-00013.safetensors');
  const custom = path.join(component, 'custom.safetensors');
  const marker = path.join(root, '.fl2va-complete');
  const log = path.join(roots.logs[1], 'local-h3.log');
  await writeFile(log, 'log');
  await writeFile(weight, 'data');
  await writeFile(custom, 'custom');
  await inventory.clean('models', async () => assert.fail('missing marker'));
  await writeFile(marker, '');
  const done = await reserveH3('use', paths.home);
  await assert.rejects(inventory.clean('models', approve), /busy/);
  await assert.rejects(inventory.clean('logs', approve), /busy/);
  assert.equal(await readFile(weight, 'utf8'), 'data');
  await done();
  await inventory.clean('models', approve);
  await inventory.clean('logs', approve);
  for (const file of [weight, marker, log]) await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.equal(await readFile(custom, 'utf8'), 'custom');
});

test('external aliases and overlapping project roots disable destructive actions', async t => {
  const { paths, roots, inventory } = await fixture(t);
  const bundle = path.join(roots.templates[0], hash);
  await writeFile(bundle, 'protected');
  const overlapping = createInventory({ ...paths, projects: paths.cache });
  await overlapping.clean('templates', async () => assert.fail('overlapping project'));
  const parent = path.dirname(roots.models[0]);
  await rm(parent, { recursive: true });
  await symlink(paths.projects, parent, 'junction');
  await mkdir(path.join(paths.projects, 'MiniMax-H3'));
  assert.equal(await inventory.folder('models'), undefined);
  await inventory.clean('models', async () => assert.fail('external model'));
  assert.equal(await readFile(bundle, 'utf8'), 'protected');
});

test('cache retention respects TTL and budget, keeps the current binary, and never recurses', async t => {
  const { roots } = await fixture(t);
  const dir = roots.vision[0];
  const [current, recent, old, expired, unknown] = ['a', 'b', 'c', 'd', 'z'].map(c => path.join(dir, c.repeat(16)));
  for (const file of [current, recent, old, expired, unknown]) await writeFile(file, 'abc');
  const now = Date.now();
  await utimes(old, new Date(now - 10_000), new Date(now - 10_000));
  await utimes(expired, 0, 0);
  await pruneCache(current, 'vision', 100, now);
  await assert.rejects(readFile(expired), { code: 'ENOENT' });
  await pruneCache(current, 'vision', 6, now);
  await assert.rejects(readFile(old), { code: 'ENOENT' });
  for (const file of [current, recent, unknown]) assert.equal(await readFile(file, 'utf8'), 'abc');
});

test('H3 reads a bounded tail and rotates only oversized logs', async t => {
  const { roots } = await fixture(t);
  const file = path.join(roots.logs[1], 'local-h3.log');
  await writeFile(file, 'first');
  await rotateH3Log(file);
  assert.equal(await readLogTail(file), 'first');
  await truncate(file, 8 * 1024 ** 2);
  assert.equal((await readLogTail(file)).length, 64 * 1024);
  await rotateH3Log(file);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.equal((await readLogTail(file + '.1')).length, 64 * 1024);
});
