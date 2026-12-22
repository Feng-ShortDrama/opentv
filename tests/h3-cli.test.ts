import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { probeH3cWeights, resolveH3cExecutable } from '../server/providers/h3-cli.ts';
import { generateLocalVideo } from '../server/providers/local-video.ts';

test('resolveH3cExecutable preserves PATH names and resolves path-bearing names once', () => {
  const root = path.join(os.tmpdir(), 'opentv-h3-cli-root');
  assert.equal(resolveH3cExecutable('h3', root), 'h3');
  assert.equal(resolveH3cExecutable(path.join('sub', 'h3'), root), path.join(root, 'sub', 'h3'));
  assert.equal(resolveH3cExecutable(path.join(root, 'h3')), path.join(root, 'h3'));
});

test('h3.c weight probes preserve executable and cancellation errors', { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const modelDir = path.join(dir, 'models');
  await mkdir(modelDir);
  await writeFile(path.join(modelDir, 'fixture'), 'weights');

  await assert.rejects(
    probeH3cWeights(path.join(dir, 'missing-h3'), modelDir),
    error => error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT',
  );

  const slow = path.join(dir, 'slow-h3');
  await writeFile(slow, '#!/usr/bin/env node\nsetTimeout(() => {}, 30000);\n');
  await chmod(slow, 0o755);
  const controller = new AbortController();
  const pending = probeH3cWeights(slow, modelDir, { signal: controller.signal });
  setTimeout(() => controller.abort(), 25).unref();
  await assert.rejects(pending, error => error instanceof Error && error.name === 'AbortError');
});

test('h3.c probes classify unusable weight directories and signalled info failures as unavailable', { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-cli-errors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'h3');
  await writeFile(bin, '#!/usr/bin/env node\nprocess.exit(0);');
  await chmod(bin, 0o755);
  const modelFile = path.join(dir, 'model-file');
  await writeFile(modelFile, 'not a directory');
  assert.equal(await probeH3cWeights(bin, modelFile), false);
  const loop = path.join(dir, 'loop');
  await symlink(loop, loop);
  assert.equal(await probeH3cWeights(bin, loop), false);
  assert.equal(await probeH3cWeights(bin, path.join(dir, 'x'.repeat(5000))), false);
  const killedBin = path.join(dir, 'h3-killed');
  await writeFile(killedBin, '#!/usr/bin/env node\nprocess.kill(process.pid, "SIGTERM");');
  await chmod(killedBin, 0o755);
  assert.equal(await probeH3cWeights(killedBin, path.join(dir, 'models')), false);
});

test('h3.c probes preserve unexpected Node errors instead of treating them as missing weights', { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-cli-unexpected-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'h3');
  const modelDir = path.join(dir, 'models');
  await mkdir(modelDir);
  await writeFile(path.join(modelDir, 'fixture'), 'weights');
  const originalSpawn = childProcess.spawn;
  const spawnMock = t.mock.method(childProcess, 'spawn', (file: string, args: string[], opts: childProcess.SpawnOptions) => {
    if (file !== bin) return originalSpawn(file, args, opts);
    const child = originalSpawn(process.execPath, ['-e', 'process.exit(0)'], opts);
    queueMicrotask(() => child.emit('error', Object.assign(new Error('unexpected Node failure'), { code: 'ERR_INVALID_ARG_TYPE' })));
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { spawnMock.mock.restore(); syncBuiltinESMExports(); });
  await assert.rejects(probeH3cWeights(bin, modelDir), error => (error as NodeJS.ErrnoException).code === 'ERR_INVALID_ARG_TYPE');
});

for (const engine of ['h3c', 'h3-ncnn']) {
  test(engine + ' respects cancellation before dispatch and before launching generation', async t => {
    const home = await mkdtemp(path.join(os.tmpdir(), 'h3-cancel-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    t.mock.method(os, 'homedir', () => home);
    const bin = path.join(home, 'h3');
    const models = path.join(home, 'models');
    await writeFile(bin, 'fixture');
    for (const name of ['processor/vocab.txt', 'vae/decoder', 'audio_vae/decoder', 'transformer/fl2va/transformer-core']) {
      const file = path.join(models, name);
      await mkdir(path.dirname(file), { recursive: true });
      for (const suffix of name.endsWith('.txt') ? [''] : ['.ncnn.param', '.ncnn.bin']) await writeFile(file + suffix, 'fixture');
    }

    const key = engine === 'h3c' ? 'h3c' : 'h3ncnn';
    const notes = `engine=${engine};${key}Bin=${bin};${key}ModelDir=${models}`;
    const spawn = childProcess.spawn;
    const mock = t.mock.method(childProcess, 'spawn', (file: string, args: string[], opts: childProcess.SpawnOptions) => {
      if (file === bin && args.includes('--info')) return spawn(process.execPath, ['-e', 'process.exit(0)'], opts);
      assert.fail('cancelled generation attempted to launch a process');
    });
    syncBuiltinESMExports();
    t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });

    for (const [phase, expected] of [
      ['reservation', []],
      ['dispatch', ['dispatch']],
      ['progress', ['dispatch', 'progress']],
    ] as const) {
      const controller = new AbortController();
      const events: string[] = [];
      const pending = generateLocalVideo({
        notes, model: 'local/minimax-h3-fl2va', prompt: 'fixture', signal: controller.signal,
        beforeDispatch: async () => {
          events.push('dispatch');
          if (phase === 'dispatch') controller.abort();
        },
        onProgress: () => { events.push('progress'); controller.abort(); },
      });
      if (phase === 'reservation') controller.abort();
      await assert.rejects(pending, error => error === controller.signal.reason);
      assert.deepEqual(events, expected);
    }
  });
}
