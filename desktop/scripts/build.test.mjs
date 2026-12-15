import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { findPiMetadata } from './pi-metadata.mjs';

const require = createRequire(import.meta.url);

async function fixture(t, file) {
  const root = await mkdtemp(path.join(import.meta.dirname, '../.opentv-test-tmp-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  if (!file) return root;
  await mkdir(path.join(root, 'scripts'));
  await copyFile(path.join(import.meta.dirname, file), path.join(root, 'scripts', file));
  return root;
}

test('media preflight uses its own directory and explains missing or mismatched builds', async t => {
  const root = await fixture(t, 'check-media.cjs');
  const check = require(path.join(root, 'scripts', 'check-media.cjs'));
  const target = { electronPlatformName: 'linux', arch: require('electron-builder').Arch.x64 };
  assert.throws(() => check(target), /Missing desktop media tools.*npm --prefix desktop run media/);
  await mkdir(path.join(root, '.media'));
  const marker = path.join(root, '.media', 'platform');
  await writeFile(marker, 'darwin-arm64');
  assert.throws(() => check(target), /darwin-arm64.*linux-x64/);
  await writeFile(marker, 'linux-x64\n');
  check(target);
});

test('a corrupt download never reaches the cache and the next run retries',
  { skip: process.platform === 'win32' }, async t => {
    const root = await fixture(t, 'media.sh');
    await writeFile(path.join(root, 'curl'), `#!/bin/sh
echo called >> "$PWD/requests"
while [ "$1" != "--output" ]; do shift; done
echo corrupt > "$2"
`, { mode: 0o755 });
    for (let i = 0; i < 2; i++) {
      const result = spawnSync('bash', ['scripts/media.sh'], {
        cwd: root, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', PATH: root + ':' + process.env.PATH },
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stdout + result.stderr, /FAILED/);
      assert.equal(existsSync(path.join(root, '.media-src', 'ffmpeg-8.1.4.tar.xz')), false);
    }
    assert.equal(await readFile(path.join(root, 'requests'), 'utf8'), 'called\ncalled\n');
  });

const config = '../node_modules/@earendil-works/pi-coding-agent/dist/config.js';

test('pi metadata follows emitted config code across output directories', () => {
  const emitted = { inputs: { [config]: { bytesInOutput: 42 } } };
  const result = findPiMetadata({
    inputs: { [config]: {} },
    outputs: {
      '.stage/shared/a.mjs': emitted,
      '.stage/shared/b.mjs': emitted,
      '.stage/server/index.mjs': emitted,
      '.stage/chunks/unused.mjs': { inputs: { [config]: { bytesInOutput: 0 } } },
    },
  });
  assert.equal(result.source, path.normalize('../node_modules/@earendil-works/pi-coding-agent/package.json'));
  assert.deepEqual(result.directories, new Set([path.join('.stage', 'shared'), path.join('.stage', 'server')]));
});

test('pi metadata lookup rejects missing or tree-shaken config code', () => {
  const missing = /Cannot locate bundled pi-coding-agent/;
  assert.throws(() => findPiMetadata({ inputs: {}, outputs: {} }), missing);
  assert.throws(() => findPiMetadata({
    inputs: { [config]: {} },
    outputs: { 'index.mjs': { inputs: { [config]: { bytesInOutput: 0 } } } },
  }), missing);
});

const smoke = path.join(import.meta.dirname, 'smoke-pi.cjs');

test('smoke exports the afterPack hook and reports missing CLI arguments', () => {
  assert.equal(typeof require(smoke), 'function');
  const result = spawnSync(process.execPath, [smoke], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: .*smoke-pi\.cjs .*OpenTV\.app/);
});

test('smoke refuses a temporary directory inside the checkout', async t => {
  const root = await fixture(t);
  const result = spawnSync(process.execPath, [smoke, path.join(root, 'OpenTV.app')], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /temporary directory outside the checkout/);
});

async function smokeFixture(t, useHook = process.platform === 'win32') {
  const root = await fixture(t);
  if (useHook) {
    // Exercise the Windows hook without requiring symlink privileges on Windows.
    const binary = path.join(root, 'OpenTV.exe');
    if (process.platform === 'win32') await copyFile(process.execPath, binary);
    else await symlink(process.execPath, binary);
    const context = {
      appOutDir: root, electronPlatformName: 'win32',
      packager: { appInfo: { productFilename: 'OpenTV' } },
    };
    return {
      server: path.join(root, 'resources', 'app-server'),
      args: ['-e', 'require(process.argv[1])(JSON.parse(process.argv[2]))', smoke, JSON.stringify(context)],
    };
  }
  // Only the Helper exists, so the signed-app CLI must prefer it.
  const app = path.join(root, 'OpenTV.app');
  const contents = path.join(app, 'Contents');
  const helper = path.join(contents, 'Frameworks', 'OpenTV Helper.app', 'Contents', 'MacOS');
  await mkdir(helper, { recursive: true });
  await symlink(process.execPath, path.join(helper, 'OpenTV Helper'));
  return { server: path.join(contents, 'Resources', 'app-server'), args: [smoke, app] };
}

test('packaged smoke calls runPiSmoke from a relocated sidecar', async t => {
  const { server, args } = await smokeFixture(t);
  await mkdir(path.join(server, 'server', 'agents'), { recursive: true });
  await mkdir(path.join(server, 'mcp'));
  for (const entry of ['server', 'mcp']) {
    await writeFile(path.join(server, entry, 'index.mjs'), `console.log('${entry} imported')`);
  }
  await writeFile(path.join(server, 'server', 'agents', 'pi-smoke.mjs'), `
    import assert from 'node:assert/strict';
    import { resolve } from 'node:path';
    export function runPiSmoke() {
      assert.equal(process.env.PATH, '');
      assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');
      assert.equal(resolve(import.meta.dirname, '../..'), resolve('app-server'));
      console.log('probe called');
    }
  `);
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /server imported.*mcp imported.*probe called/s);
});

test('packaged smoke exits non-zero when a sidecar entry throws', async t => {
  const { server, args } = await smokeFixture(t, true);
  await mkdir(path.join(server, 'server'), { recursive: true });
  await writeFile(path.join(server, 'server', 'index.mjs'), "throw new Error('broken server entry')");
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /broken server entry/);
  assert.doesNotMatch(result.stdout, /Packaged .* OK/);
});
