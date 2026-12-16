import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { parse, stringify } from 'yaml';
import { assemble } from '../scripts/release/assemble.ts';
import { plan, sha256, sums, verify } from '../scripts/release/manifest.ts';
import { candidateCommit } from '../scripts/release/prepare-draft.ts';

const repo = 'nexu-io/opendesign-tv';
const date = '2026-12-16T09:15:10.697Z';

test('only accepts a successful candidate dispatch from this repository', () => {
  const run = {
    id: 123, path: '.github/workflows/desktop-candidate.yml', event: 'workflow_dispatch',
    head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success', head_repository: { full_name: repo },
  };
  assert.equal(candidateCommit(run, repo, '123'), run.head_sha);
  for (const change of [
    { id: 124 }, { path: '.github/workflows/ci.yml' }, { event: 'pull_request' },
    { head_sha: 'main' }, { status: 'in_progress' }, { conclusion: 'failure' },
    { head_repository: { full_name: 'other/fork' } },
  ]) {
    assert.throws(() => candidateCommit({ ...run, ...change }, repo, '123'));
  }
});

function fixture(t: TestContext, prerelease = false) {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-draft-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source');
  const output = join(dir, 'assets');
  const version = prerelease ? '0.1.1-test.3' : '0.1.0';
  const tag = 'v' + version;
  const prefix = 'OpenTV-' + version + '-';
  const options = { tag, prerelease, dryRun: false };
  const expected: string[] = [sums, 'latest-mac.yml'];

  function artifact(runner: string, metadata: string, suffix: string) {
    const path = join(source, 'OpenTV-' + runner);
    mkdirSync(path, { recursive: true });
    const marker = join(path, 'candidate-api-env.txt');
    writeFileSync(marker, prerelease ? 'test' : 'prod');
    const url = prefix + suffix;
    const names = [url];
    if (url.endsWith('.zip')) names.push(url.replace(/zip$/, 'dmg'));
    if (!url.endsWith('.AppImage')) names.push(url + '.blockmap');
    for (const name of names) writeFileSync(join(path, name), name);
    expected.push(...names);
    if (metadata !== 'latest-mac.yml') expected.push(metadata);
    const sha512 = createHash('sha512').update(url).digest('base64');
    const primary = { url, sha512, size: url.length };
    const update = { version, files: [primary], path: url, sha512, releaseDate: date };
    const yaml = join(path, metadata);
    writeFileSync(yaml, stringify(update));
    return { path, marker, yaml, update, primary };
  }

  const arm = artifact('macos-26-arm64', 'latest-mac.yml', 'mac-arm64.zip');
  const intel = artifact('macos-15-intel-x64', 'latest-mac.yml', 'mac-x64.zip');
  const win = artifact('windows-2025-x64', 'latest.yml', 'win-x64-setup.exe');
  const linux = () => artifact('ubuntu-24.04-x64', 'latest-linux.yml', 'linux-x86_64.AppImage');
  return { source, output, arm, intel, win, linux, options, expected, build: () => assemble(source, output, options) };
}

for (const prerelease of [false, true]) {
  test(`assembles a sync-compatible ${prerelease ? 'test release with Linux' : '11-asset stable release'}`, async t => {
    const { output, arm, intel, win, linux, options, expected, build } = fixture(t, prerelease);
    if (prerelease) linux();
    await build();
    const files = readdirSync(output).sort();
    assert.deepEqual(files, expected.sort());
    const mac = parse(readFileSync(join(output, 'latest-mac.yml'), 'utf8'));
    assert.deepEqual(mac, { ...intel.update, files: [intel.primary, arm.primary] });
    assert.deepEqual(readFileSync(join(output, 'latest.yml')), readFileSync(win.yaml));
    const assets = await Promise.all(files.map(async name => ({
      name, size: readFileSync(join(output, name)).length, digest: 'sha256:' + await sha256(join(output, name)),
    })));
    const manifest = plan({ tag_name: options.tag, draft: false, published_at: date, prerelease, assets });
    await verify(manifest, output);
  });
}

test('rejects missing installers, updater payloads and blockmaps', async t => {
  for (const suffix of ['x64.dmg', 'arm64.zip', 'x64.zip.blockmap', 'setup.exe', 'setup.exe.blockmap']) {
    const { source, build } = fixture(t);
    const file = readdirSync(source, { recursive: true, encoding: 'utf8' }).find(name => name.endsWith(suffix))!;
    rmSync(join(source, file));
    await assert.rejects(build(), /Missing/);
  }
  const { intel, build } = fixture(t);
  rmSync(intel.path, { recursive: true });
  await assert.rejects(build(), /mac-x64/);
});

test('verifies both Mac architectures, Windows and Linux against their own files', async t => {
  for (const field of ['size', 'sha512', 'version', 'path', 'url', 'duplicate', 'legacyHash']) {
    const { arm, intel, win, linux, build } = fixture(t);
    const item = { size: arm, sha512: intel, version: win, path: win, url: linux(), duplicate: intel, legacyHash: arm }[field]!;
    if (field === 'size') item.primary.size++;
    if (field === 'sha512') item.update.sha512 = item.primary.sha512 = 'wrong';
    if (field === 'legacyHash') item.update.sha512 = 'wrong';
    if (field === 'version') item.update.version = '1.0.0';
    if (field === 'path') item.update.path = arm.primary.url;
    if (field === 'url') item.primary.url = '../' + item.primary.url;
    if (field === 'duplicate') item.update.files.push(item.primary);
    writeFileSync(item.yaml, stringify(item.update, { aliasDuplicateObjects: false }));
    await assert.rejects(build(), /mismatch|Invalid|Unexpected/);
  }
});

test('enforces tag and channel consistency, allowing unmarked legacy artifacts only for dry runs', async t => {
  const { arm, options, build } = fixture(t);
  options.tag = 'v0.2.0';
  await assert.rejects(build(), /Missing/);
  options.tag = 'v0.1.0-test.1';
  await assert.rejects(build(), /test channel/);
  options.tag = 'v0.1.0';
  writeFileSync(arm.marker, 'test');
  await assert.rejects(build(), /environment mismatch/);
  rmSync(arm.marker);
  await assert.rejects(build(), /Missing candidate-api-env/);
  options.dryRun = true;
  await build();
});
