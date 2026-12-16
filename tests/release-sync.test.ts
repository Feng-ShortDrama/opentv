import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { parse } from 'yaml';
import { buildCard } from '../scripts/release/feishu-release-card.ts';
import { plan, sums, verify } from '../scripts/release/manifest.ts';
import { installScriptKey, latestKey, publish, type Store } from '../scripts/release/r2.ts';

const installers = [
  'OpenTV-0.1.0-mac-arm64.dmg', 'OpenTV-0.1.0-mac-x64.dmg',
  'OpenTV-0.1.0-win-x64-setup.exe', 'OpenTV-0.1.0-linux-x86_64.AppImage',
];

function fixture(names = installers, checksumCount = names.length) {
  const asset = (name: string, bytes: string) => ({
    name, size: bytes.length, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  });
  const assets = names.map(name => asset(name, name));
  const checksums = assets.slice(0, checksumCount).map(f => f.digest.slice(7) + '  ' + f.name).join('\n');
  const release = {
    tag_name: 'v0.1.0-test.1', draft: false, prerelease: true, published_at: '2026-12-16T01:48:02Z',
    assets: [...assets, asset(sums, checksums)],
  };
  return { release, checksums };
}

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-sync-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('desktop candidates default to signed and notarized Mac builds with Intel and Linux opt-in', () => {
  const workflow = new URL('../.github/workflows/desktop-candidate.yml', import.meta.url);
  const { inputs } = parse(readFileSync(workflow, 'utf8')).on.workflow_dispatch;
  assert.equal(inputs.sign.default, true);
  assert.equal(inputs.notarize.default, true);
  assert.equal(inputs.include_mac_x64.default, false);
  assert.equal(inputs.include_linux.default, false);
});

test('uses the tag for paths and the original filenames for every verified asset', async t => {
  const dir = temp(t);
  const names = [...installers, 'latest-mac.yml', 'OpenTV-0.1.0-mac-arm64.zip.blockmap'];
  const { release, checksums } = fixture(names);
  const manifest = plan(release);
  assert.equal(latestKey(manifest), 'opentv/desktop/test/latest.json');
  assert.equal(manifest.files[0].url, 'https://releases.open-design.ai/opentv/desktop/test/0.1.0-test.1/' + names[0]);
  for (const name of names) writeFileSync(join(dir, name), name);
  writeFileSync(join(dir, sums), checksums);
  await verify(manifest, dir);
  const incomplete = fixture(names, 3);
  writeFileSync(join(dir, sums), incomplete.checksums);
  await assert.rejects(verify(plan(incomplete.release), dir), /Missing checksum/);
  writeFileSync(join(dir, names[0]), names[0].toUpperCase());
  await assert.rejects(verify(manifest, dir), /GitHub asset mismatch/);
});

test('verifies a release without Linux and only shows available downloads', async t => {
  const dir = temp(t);
  const names = installers.filter(name => !name.endsWith('.AppImage'));
  const { release, checksums } = fixture(names);
  const manifest = plan(release);
  for (const name of names) writeFileSync(join(dir, name), name);
  writeFileSync(join(dir, sums), checksums);
  await verify(manifest, dir);

  for (const synced of [true, false]) {
    const { card } = buildCard(manifest, synced);
    const buttons = card.body.elements.filter(e => 'behaviors' in e);
    const expectedButtons = synced ? names.filter(name => !name.includes('-mac-')) : names;
    assert.deepEqual(buttons.map(b => b.behaviors[0].default_url.split('/').at(-1)), expectedButtons);
    const text = JSON.stringify(card);
    for (const name of names) assert.ok(text.includes(`/f/opentv/prerelease/${manifest.version}/${name}`));
    assert.equal(text.includes('opentv/desktop/test/install.sh'), synced);
    assert.doesNotMatch(text, /linux|AppImage|chmod/i);
  }
});

test('allows test channel to omit mac-x64 while keeping it required for stable', async t => {
  const dir = temp(t);
  const armAndWin = installers.filter(name => !name.includes('mac-x64') && !name.endsWith('.AppImage'));
  const { release, checksums } = fixture(armAndWin);
  const testManifest = plan(release);
  for (const name of armAndWin) writeFileSync(join(dir, name), name);
  writeFileSync(join(dir, sums), checksums);
  await verify(testManifest, dir);
  for (const synced of [true, false]) {
    const { card } = buildCard(testManifest, synced);
    const text = JSON.stringify(card);
    for (const name of armAndWin) assert.ok(text.includes(`/f/opentv/prerelease/${testManifest.version}/${name}`));
    assert.doesNotMatch(text, /Intel|mac-x64/i);
  }
  assert.throws(() => plan({ ...release, tag_name: 'v0.1.0', prerelease: false }), /mac-x64/);
});

test('includes signed Mac ZIPs in checksum verification without adding download buttons', async t => {
  const dir = temp(t);
  const zips = ['OpenTV-0.1.0-mac-arm64.zip', 'OpenTV-0.1.0-mac-x64.zip'];
  const names = [...installers, ...zips];
  const { release, checksums } = fixture(names);
  const manifest = plan(release);
  for (const name of names) writeFileSync(join(dir, name), name);
  writeFileSync(join(dir, sums), checksums);
  await verify(manifest, dir);
  assert.deepEqual(manifest.files.filter(f => f.name.endsWith('.zip')).map(f => f.name), zips);
  assert.equal(buildCard(manifest, false).card.body.elements.filter(e => e.tag === 'button').length, 4);
  assert.equal(buildCard(manifest, true).card.body.elements.filter(e => e.tag === 'button').length, 2);
  const missingZip = fixture(names, names.length - 1);
  writeFileSync(join(dir, sums), missingZip.checksums);
  await assert.rejects(verify(plan(missingZip.release), dir), /Missing checksum: OpenTV-0.1.0-mac-x64.zip/);
});

test('rejects incomplete, ambiguous and unsafe releases', () => {
  const { release } = fixture();
  assert.throws(() => plan({ ...release, draft: true }));
  assert.throws(() => plan({ ...release, tag_name: 'v1.0.0/../../' }));
  for (const id of ['mac-arm64', 'win-x64']) {
    const missing = installers.filter(name => !name.includes(id));
    assert.throws(() => plan(fixture(missing).release), new RegExp(id));
  }
  const missingMacIntel = installers.filter(name => !name.includes('mac-x64'));
  assert.throws(() => plan({ ...fixture(missingMacIntel).release, tag_name: 'v0.1.0', prerelease: false }), /mac-x64/);
  assert.throws(() => plan(fixture([...installers, 'OpenTV-other-mac-x64.dmg']).release), /mac-x64/);
  assert.throws(() => plan(fixture([...installers, 'OpenTV-other-linux-x86_64.AppImage']).release), /linux-x64/);
  assert.throws(() => plan(fixture([...installers, '../latest.yml']).release), /Invalid/);
  assert.throws(() => plan(fixture([...installers, installers[0]]).release), /Duplicate/);
  release.assets[0].digest = '';
  assert.throws(() => plan(release), /digest/);
});

test('Card 2.0 uses GitHub until synced and maps mirror channels independently', () => {
  const { release } = fixture();
  for (const prerelease of [true, false]) {
    const tag = prerelease ? release.tag_name : 'v0.1.0';
    const manifest = plan({ ...release, tag_name: tag, prerelease }, 'https://cdn.example.org/');
    const channel = prerelease ? 'test' : 'stable';
    for (const synced of [true, false]) {
      const { card } = buildCard(manifest, synced);
      assert.equal(card.schema, '2.0');
      assert.equal(card.header.title.content, prerelease ? 'OpenTV 客户端测试版发布' : 'OpenTV 客户端正式版发布');
      const buttons = card.body.elements.filter(b => 'behaviors' in b);
      const text = JSON.stringify(card);
      assert.ok(text.includes('Linux 运行 `chmod +x OpenTV-*.AppImage`'));
      assert.equal(text.includes('测试版不自动更新'), prerelease);
      assert.doesNotMatch(text, /跳过 Apple 公证/);
      if (prerelease) {
        assert.match(text, /macOS 测试版默认签名并通过 Apple 公证/);
        assert.match(text, /拖入「应用程序」后直接打开/);
        assert.match(text, /仅当发布者确认该包未公证且首次打开被拦截时[^。]*`xattr -dr com\.apple\.quarantine \/Applications\/OpenTV\.app`/);
      } else {
        assert.match(text, /macOS 已签名并公证/);
        assert.doesNotMatch(text, /xattr|未公证/);
      }
      assert.ok(text.includes('https://ops.inner.nexu.space/mirror/search?q=opentv'));
      const base = synced ? `https://cdn.example.org/opentv/desktop/${channel}/${tag.slice(1)}`
        : `https://github.com/nexu-io/opendesign-tv/releases/download/${tag}`;
      if (prerelease && synced) {
        assert.equal(buttons.length, 2);
        assert.ok(text.includes('curl -fsSL https://cdn.example.org/opentv/desktop/test/install.sh | bash'));
        const nonMac = installers.filter(name => !name.includes('-mac-'));
        buttons.forEach((button, i) => {
          assert.equal(button.behaviors[0].default_url, base + '/' + nonMac[i]);
          assert.equal(button.type, 'default');
        });
      } else {
        assert.equal(buttons.length, 4);
        assert.ok(!text.includes('install.sh'));
        buttons.forEach((button, i) => {
          assert.equal(button.behaviors[0].default_url, base + '/' + installers[i]);
          assert.equal(button.type, i ? 'default' : 'primary_filled');
        });
      }
      installers.forEach(name => {
        assert.ok(text.includes(`/f/opentv/${prerelease ? 'prerelease' : 'stable'}/${tag.slice(1)}/${name}`));
      });
    }
  }
});

test('R2 rejects conflicting bytes and failed HEAD checks before committing latest', async t => {
  const dir = temp(t);
  const manifest = plan(fixture().release);
  const latest = latestKey(manifest);
  const installScript = installScriptKey(manifest);
  const writes: string[] = [];
  const store: Store = {
    get(_key, path) { writeFileSync(path, 'different'); return 'etag'; },
    put(key) { writes.push(key); },
    async check() {},
  };
  await assert.rejects(publish(manifest, dir, store), /Refusing to overwrite/);
  assert.equal(writes.length, 0);
  store.get = () => undefined;
  store.check = async url => { if (url.endsWith(sums)) throw new Error('wrong size'); };
  await assert.rejects(publish(manifest, dir, store), /wrong size/);
  assert.equal(writes.length, manifest.files.length);
  assert.ok(!writes.includes(latest));
  assert.ok(!writes.includes(installScript));
  store.check = async () => {};
  store.get = (key, path) => {
    if (key === latest || key === installScript) return;
    const name = key.split('/').at(-1)!;
    writeFileSync(path, name === sums ? fixture().checksums : name);
    return 'etag';
  };
  writes.length = 0;
  await publish(manifest, dir, store);
  assert.deepEqual(writes, [installScript, latest]);
  writes.length = 0;
  store.get = (key, path) => {
    if (key !== latest) return;
    writeFileSync(path, JSON.stringify({ publishedAt: '2027-01-01T00:00:00Z' }));
    return 'etag';
  };
  await publish(manifest, dir, store);
  assert.ok(!writes.includes(latest));
  assert.ok(!writes.includes(installScript));

  const stableManifest = plan({ ...fixture().release, tag_name: 'v0.1.0', prerelease: false });
  const stableLatest = latestKey(stableManifest);
  store.get = (key, path) => {
    if (key === stableLatest) return;
    const name = key.split('/').at(-1)!;
    writeFileSync(path, name === sums ? fixture().checksums : name);
    return 'etag';
  };
  writes.length = 0;
  await publish(stableManifest, dir, store);
  assert.deepEqual(writes, [stableLatest]);
});
