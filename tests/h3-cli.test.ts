import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { probeH3cWeights, resolveH3cExecutable } from '../server/providers/h3-cli.ts';

const isWindows = process.platform === 'win32';

async function fakeExecutable(dir: string, name: string, marker: string) {
  const file = path.join(dir, isWindows ? `${name}.cmd` : name);
  const body = isWindows ? `@echo off\necho ${marker}\n` : `#!/bin/sh\necho ${marker}\n`;
  await writeFile(file, body);
  if (!isWindows) await chmod(file, 0o755);
  return file;
}

test('probe keeps bare h3 names for PATH lookup', { skip: isWindows }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-probe-'));
  const oldPath = process.env.PATH;
  await mkdir(path.join(root, 'bin'), { recursive: true });
  const pathBin = await fakeExecutable(path.join(root, 'bin'), 'h3', 'path-h3');
  await fakeExecutable(root, 'h3', 'cwd-hijack');
  const modelDir = path.join(root, 'models');
  await mkdir(modelDir, { recursive: true });
  await writeFile(path.join(modelDir, 'weights.bin'), 'fixture');
  process.env.PATH = `${path.dirname(pathBin)}:${oldPath ?? ''}`;
  const previous = process.cwd();
  process.chdir(root);
  try {
    assert.equal(await probeH3cWeights('h3', modelDir), true);
    assert.equal(resolveH3cExecutable('h3'), 'h3');
  } finally {
    process.chdir(previous);
    process.env.PATH = oldPath;
    await rm(root, { recursive: true, force: true });
  }
});

test('relative h3 path resolves once and is shared by probe and generation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-h3-relative-'));
  const previous = process.cwd();
  try {
    await mkdir(path.join(root, 'sub'), { recursive: true });
    const executable = await fakeExecutable(path.join(root, 'sub'), 'h3', 'relative-h3');
    const modelDir = path.join(root, 'models');
    await mkdir(modelDir, { recursive: true });
    await writeFile(path.join(modelDir, 'weights.bin'), 'fixture');
    process.chdir(root);
    assert.equal(await probeH3cWeights(isWindows ? 'sub/h3.cmd' : 'sub/h3', modelDir), true);
    assert.equal(resolveH3cExecutable(isWindows ? 'sub/h3.cmd' : 'sub/h3'), executable);
    assert.notEqual(resolveH3cExecutable(isWindows ? 'sub/h3.cmd' : 'sub/h3'), path.resolve(root, 'sub', 'sub', 'h3'));
  } finally {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
});
