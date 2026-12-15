import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);

async function fixture(t, file) {
  const root = await mkdtemp(path.join(import.meta.dirname, '../.opentv-test-tmp-'));
  t.after(() => rm(root, { recursive: true, force: true }));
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
while [ "$1" != "--output" ]; do shift; done
echo "$3" >> "$PWD/requests"
echo corrupt > "$2"
`, { mode: 0o755 });
    const expectedRequests = [
      'https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz',
      'https://distfiles.macports.org/ffmpeg/ffmpeg-8.1.4.tar.xz',
    ];
    for (let i = 0; i < 2; i++) {
      const result = spawnSync('bash', ['scripts/media.sh'], {
        cwd: root, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', PATH: root + ':' + process.env.PATH },
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stdout + result.stderr, /FAILED/);
      assert.equal(existsSync(path.join(root, '.media-src', 'ffmpeg-8.1.4.tar.xz')), false);
      const requests = await readFile(path.join(root, 'requests'), 'utf8');
      assert.equal(requests, (expectedRequests.join('\n') + '\n').repeat(i + 1));
    }
  });

test('signed app smoke prefers the Helper and calls runPiSmoke from a relocated sidecar',
  { skip: process.platform === 'win32' }, async t => {
    const root = await fixture(t, 'smoke-pi.cjs');
    const app = path.join(root, 'OpenTV.app');
    const contents = path.join(app, 'Contents');
    const helper = path.join(contents, 'Frameworks', 'OpenTV Helper.app', 'Contents', 'MacOS');
    await mkdir(helper, { recursive: true });
    await symlink(process.execPath, path.join(helper, 'OpenTV Helper'));
    const server = path.join(contents, 'Resources', 'app-server');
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
    const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'smoke-pi.cjs'), app], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /server imported.*mcp imported.*probe called/s);
  });
