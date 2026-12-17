import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parse } from 'yaml';
import { versionEdits } from '../scripts/release/sync-versions.ts';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('desktop, npm, product and plugin manifests ship one release version', () => {
  const edits = versionEdits(fileURLToPath(new URL('../', import.meta.url)));
  assert.deepEqual([...edits.keys()], [], 'Run node scripts/release/sync-versions.ts and commit the updated versions');
});

test('a root and desktop npm bump propagates to all seven companion manifests without changing unrelated fields', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-versions-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const write = (path: string, source: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), source);
  };
  const files = ['packages/opentv/package.json', 'packages/opentv/package-lock.json', 'packages/opentv/open-design.json',
    '.claude-plugin/plugin.json', '.cursor-plugin/plugin.json', '.codex-plugin/plugin.json', '.claude-plugin/marketplace.json'];
  for (const file of files) write(file, read(file));
  for (const version of ['9.8.7', '9.8.8']) {
    for (const prefix of ['', 'desktop/']) {
      write(prefix + 'package.json', JSON.stringify({ version }));
      write(prefix + 'package-lock.json', JSON.stringify({ version, packages: { '': { version } } }));
    }
    const edits = versionEdits(dir);
    assert.deepEqual([...edits.keys()].sort(), files.toSorted());
    for (const [file, source] of edits) {
      const original = JSON.parse(read(file));
      original.version = version;
      if (file.endsWith('package-lock.json')) original.packages[''].version = version;
      if (file.endsWith('marketplace.json')) original.plugins.find((p: { name: string }) => p.name === 'opentv').version = version;
      assert.deepEqual(JSON.parse(source), original);
      write(file, source);
    }
    assert.equal(versionEdits(dir).size, 0);
  }
  write('package.json', '{"version":"0.1.0"}');
  assert.throws(() => versionEdits(dir), /package.json and its lockfile/);
});

test('both release guides document the Blacksmith default for manual candidates', () => {
  const runner = parse(read('.github/workflows/desktop-candidate.yml')).on.workflow_dispatch.inputs.mac_arm64_runner;
  assert.ok(read('desktop/README.md').includes("Apple silicon builds default to Blacksmith's `" + runner.default + "`"));
  assert.ok(read('docs/releasing-desktop.md').includes('`mac_arm64_runner` 默认使用 `' + runner.default + '`'));
  assert.equal(runner.default, 'blacksmith-6vcpu-macos-15');
  assert.ok(runner.options.includes(runner.default));
});

test('the bilingual upgrade instructions direct original Mac users to the DMG', () => {
  const notes = read('docs/release-notes/v0.1.1.md');
  assert.match(notes, /Mac users on 0\.1\.0.*manually.*DMG/);
  assert.match(notes, /Mac 0\.1\.0 用户.*手动.*DMG/);
});

test('CI checks isolated release guide and candidate edits without running the full suite', () => {
  const { jobs } = parse(read('.github/workflows/ci.yml'));
  assert.equal(jobs.scope.outputs.run_release, '${{ steps.scope.outputs.run_release }}');
  assert.equal(jobs.core.needs, 'scope');
  const steps = jobs.core.steps;
  const scope = jobs.scope.steps.find((step: { id?: string }) => step.id === 'scope');
  const detect = scope.run.match(/detect_scope\(\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(detect);
  for (const path of ['desktop/README.md', 'docs/releasing-desktop.md', 'docs/release-notes/v0.1.1.md',
    '.github/workflows/desktop-candidate.yml']) {
    const result = execFileSync('bash', ['-eu', '-c',
      detect + '\ndetect_scope "$1"\necho "$run_core $run_release $run_browser $run_desktop"', 'scope', path],
    { encoding: 'utf8' });
    assert.equal(result.trim(), 'false true false false', path);
  }
  assert.match(scope.run, /run_release=\$run_release.*GITHUB_OUTPUT/);
  const check = steps.find((step: { run?: string }) => step.run?.includes('tests/release-consistency.test.ts'));
  assert.equal(check.if, "needs.scope.outputs.run_core == 'false' && needs.scope.outputs.run_release == 'true'");
  const install = steps.find((step: { id?: string }) => step.id === 'install');
  assert.match(install.if, /needs.scope.outputs.run_release == 'true'/);
  assert.match(install['continue-on-error'], /needs.scope.outputs.run_release == 'false'/);
});
