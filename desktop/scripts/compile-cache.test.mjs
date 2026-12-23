import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { cacheController, cachePlan } from '../src/compile-cache.ts';

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'compile cache-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const dist = join(root, 'dist');
  const writer = join(dist, 'cache-writer.mjs');
  const version = '1.2.3';
  for (const dir of [dist, join(root, 'server'), join(root, 'chunks')]) await mkdir(dir);
  await copyFile(new URL('../src/cache-writer.mjs', import.meta.url), writer);
  await writeFile(join(dist, 'cache-id'), 'build');
  const marker = join(root, 'evaluated');
  for (const file of ['dist/main.mjs', 'server/index.mjs', 'chunks/dep.mjs']) {
    await writeFile(join(root, file), "import { createRequire } from 'node:module';\n" +
      "import {writeFileSync} from 'node:fs'; writeFileSync(" + JSON.stringify(marker) + ", 'ran');");
  }
  const plan = () => cachePlan(root, version, dist);
  const run = () => promisify(execFile)(process.execPath, [writer, root, plan().target],
    { env: { HOME: root, USERPROFILE: root }, timeout: 5000 });
  return { plan, run, root, dist, marker, version };
}

test('only a fully populated cache is visible and no bundled code runs', async t => {
  const { plan, run, dist, marker, root, version } = await setup(t);
  assert.equal(plan().ready, false);
  assert.equal(cacheController(root, version, dist, root, {}, assert.fail).sidecar, undefined);
  await run();
  assert.equal(existsSync(marker), false);
  assert.equal(plan().ready, true);
  assert.equal(cacheController(root, version, dist, root, {}, assert.fail).sidecar, plan().target);
  const files = await readdir(plan().target, { recursive: true, withFileTypes: true });
  assert.equal(files.filter(entry => entry.isFile()).length, 3);
  await writeFile(join(dist, 'cache-id'), 'other build');
  assert.equal(plan().ready, false);
});

test('an interrupted, invalid or unwritable cache stays cold and can be retried', async t => {
  const { plan, run, dist, marker } = await setup(t);
  const entry = join(dist, 'main.mjs');
  const body = await readFile(entry);
  await mkdir(plan().target + '.building-123456', { recursive: true });
  assert.equal(plan().ready, false);
  await writeFile(entry, 'throw new Error("not a bundle")');
  await assert.rejects(run);
  assert.equal(plan().ready, false);
  await writeFile(entry, body);
  await rm(plan().directory, { recursive: true });
  await writeFile(plan().directory, 'unwritable');
  await assert.rejects(run);
  assert.equal(plan().ready, false);
  await rm(plan().directory);
  await run();
  assert.equal(plan().ready, true);
  assert.equal(existsSync(marker), false);
});
