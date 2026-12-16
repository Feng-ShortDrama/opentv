import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const json = (path: string) => JSON.parse(read(path));

test('desktop, npm, product and plugin manifests ship one release version', () => {
  const { version } = json('desktop/package.json');
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
  for (const dir of ['', 'desktop/', 'packages/opentv/']) {
    const lock = json(dir + 'package-lock.json');
    assert.equal(json(dir + 'package.json').version, version, dir + 'package.json');
    assert.equal(lock.version, version, dir + 'package-lock.json');
    assert.equal(lock.packages[''].version, version, dir + 'package-lock.json root package');
  }
  for (const path of ['packages/opentv/open-design.json', '.claude-plugin/plugin.json',
    '.cursor-plugin/plugin.json', '.codex-plugin/plugin.json', '.claude-plugin/marketplace.json']) {
    assert.equal(json(path).version, version, path);
  }
  const marketplace = json('.claude-plugin/marketplace.json');
  assert.equal(marketplace.plugins.find((entry: { name: string }) => entry.name === 'opentv')?.version,
    version, 'OpenTV marketplace entry');
});

test('both release guides document the candidate runner default and the Blacksmith option', () => {
  const runner = parse(read('.github/workflows/desktop-candidate.yml')).on.workflow_dispatch.inputs.mac_arm64_runner;
  assert.ok(read('desktop/README.md').includes('Apple silicon builds default to `' + runner.default + '`'));
  assert.ok(read('docs/releasing-desktop.md').includes('`mac_arm64_runner` 默认使用 `' + runner.default + '`'));
  assert.ok(runner.options.includes('blacksmith-6vcpu-macos-15'));
});

test('the bilingual upgrade instructions direct original Mac users to the DMG', () => {
  const notes = read('docs/release-notes/v0.1.1.md');
  assert.match(notes, /Mac users on 0\.1\.0.*manually.*DMG/);
  assert.match(notes, /Mac 0\.1\.0 用户.*手动.*DMG/);
});
