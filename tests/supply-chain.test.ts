import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderTestInstaller } from '../scripts/release/r2.ts';
import { BRAND } from '../shared/brand.ts';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parse } from 'yaml';

const read = (path: string) => readFileSync(path, 'utf8');
const workflows = '.github/workflows/';

test('workflows use ephemeral checkout credentials and skip dependency lifecycle scripts', () => {
  for (const file of readdirSync(workflows).filter(name => name.endsWith('.yml'))) {
    const workflow = parse(read(workflows + file));
    for (const job of Object.values<{ steps?: { uses?: string; run?: string; with?: Record<string, unknown> }[] }>(workflow.jobs)) {
      for (const step of job.steps ?? []) {
        if (step.uses?.startsWith('actions/checkout@')) {
          assert.equal(step.with?.['persist-credentials'], false, file);
          assert.equal(step.with?.token, undefined, file);
        }
        for (const line of step.run?.split('\n') ?? []) {
          if (/^\s*npm (?:--prefix \S+ )?(?:ci|install)\b/.test(line)) assert.match(line, /--ignore-scripts\b/, file);
        }
      }
    }
  }
});

test('template staging and publication use the same Node 24 runtime', () => {
  for (const file of ['deploy-templates-dev.yml', 'publish-template-catalog.yml']) {
    const { jobs } = parse(read(workflows + file));
    const job = jobs.stage ?? jobs['publish-bundles'];
    const setup = job.steps.find((step: { uses?: string }) => step.uses?.startsWith('actions/setup-node@'));
    assert.equal(String(setup.with['node-version']), '24', file);
  }
});

test('weekly Dependabot checks cover all npm projects with grouped updates and a cooldown', () => {
  const { updates } = parse(read('.github/dependabot.yml'));
  const npm = updates.find((update: Record<string, string>) => update['package-ecosystem'] === 'npm');
  assert.deepEqual(npm.directories.sort(), ['/', '/desktop', '/integrations/dsh', '/packages/opentv']);
  assert.equal(npm.schedule.interval, 'weekly');
  assert.ok(npm['open-pull-requests-limit'] > 0);
  assert.ok(npm.cooldown['default-days'] >= 5);
  assert.ok(npm.groups['electron-stack']);
});

test('the root undici dependency and both npm overrides pin the same fixed release', () => {
  const { dependencies, overrides } = JSON.parse(read('package.json'));
  const { packages } = JSON.parse(read('package-lock.json'));
  const version = dependencies.undici;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number(version.split('.')[0]) >= 8);
  assert.equal(overrides.undici, version);
  assert.equal(JSON.parse(read('desktop/package.json')).overrides.undici, version);
  assert.equal(packages[''].dependencies.undici, version);
  assert.equal(packages['node_modules/undici'].version, version);
});

test('npm locks resolve undici at or above the CVE-2026-139849 fixes', () => {
  // GHSA-5p8q-mfqp-v63m: EnvHttpProxyAgent drops TLS options on one route. Pi pins 8.12.4,
  // so the root lock relies on an override. First affected and first fixed release per major.
  const ranges: Record<string, [number[], number[]]> = {
    6: [[6, 14, 0], [6, 29, 2]], 7: [[7, 0, 0], [7, 30, 4]], 8: [[8, 0, 0], [8, 14, 1]],
  };
  const compare = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const expected = JSON.parse(read('package.json')).dependencies.undici;
  let checked = 0;
  for (const lock of ['package-lock.json', 'desktop/package-lock.json', 'integrations/dsh/package-lock.json', 'packages/opentv/package-lock.json']) {
    const { packages } = JSON.parse(read(lock)) as { packages: Record<string, { version?: string }> };
    for (const [path, { version }] of Object.entries(packages)) {
      if (!path.endsWith('node_modules/undici')) continue;
      assert.ok(version, lock + ' ' + path);
      assert.equal(version, expected, lock + ' ' + path);
      checked += 1;
      const parts = version.split(/[.-]/).slice(0, 3).map(Number);
      const range = ranges[parts[0]];
      if (range && compare(parts, range[0]) >= 0) assert.ok(compare(parts, range[1]) >= 0, lock + ' ' + path + ' ' + version);
    }
  }
  assert.ok(checked > 0);
});

test('macOS installer pins both identities before removing quarantine', () => {
  const script = read('scripts/release/install-test-mac.sh');
  assert.ok(script.indexOf('case "$BUNDLE_ID"') > script.indexOf('CFBundleIdentifier'));
  assert.ok(script.indexOf('DEV_ID_REQUIREMENT=') > script.indexOf('case "$BUNDLE_ID"'));
  assert.match(script, /certificate leaf\[subject\.OU\] = "[^"]+"/);
  const check = script.indexOf('codesign --verify --deep --strict -R="$DEV_ID_REQUIREMENT"');
  assert.ok(check > 0 && check < script.indexOf('xattr -dr'));
});

test('release preflight rejects self-hosted substitutes before checkout or signing', () => {
  const { jobs } = parse(read(workflows + 'desktop-candidate.yml'));
  const guard = jobs.release_package.steps[0];
  assert.equal(guard.id, 'attest_runner');
  assert.equal(guard.if, "needs.validate.outputs.attest == 'true'");
  assert.equal(guard.shell, 'bash');
  assert.equal(guard['continue-on-error'], undefined);
  const blacksmith = 'blacksmith-6vcpu-macos-15';
  const mac = { runner: 'macos-15', host: blacksmith, arch: 'arm64' };
  const runner = { environment: 'self-hosted', name: blacksmith + '-example', os: 'macOS', arch: 'ARM64' };
  function check(matrix: object, override: Partial<typeof runner> = {}) {
    const approved = runInNewContext(guard.env.APPROVED.slice(3, -2), {
      matrix, runner: { ...runner, ...override },
      startsWith: (value: string, prefix: string) => value.startsWith(prefix),
    });
    return spawnSync('bash', ['-eo', 'pipefail', '-c', guard.run], {
      env: { ...process.env, APPROVED: String(approved) },
    }).status;
  }
  for (const host of ['macos-15', 'macos-26', 'macos-15-intel', 'windows-2025', 'ubuntu-24.04']) {
    const matrix = ['macos-15', 'macos-26'].includes(host)
      ? { ...mac, host, runner: host } : { runner: host, arch: 'x64' };
    assert.equal(check(matrix, { environment: 'github-hosted' }), 0, host);
    assert.equal(check(matrix), 1, host);
    assert.equal(check(matrix, { environment: '' }), 1, host);
  }
  // Stable attestations must pass `gh attestation verify --deny-self-hosted-runners`.
  assert.equal(check(mac), 1);
  assert.equal(check(mac, { name: 'unrelated-runner' }), 1);
  assert.equal(check(mac, { os: 'Linux' }), 1);
  assert.equal(check(mac, { arch: 'X64' }), 1);
  assert.equal(check({ ...mac, arch: 'x64' }), 1);
  assert.equal(check({ ...mac, host: blacksmith + '-other' }), 1);
  assert.equal(check({ ...mac, host: 'opentv-macos-arm64' }), 1);
});

test('only trusted release packaging has OIDC and attests the verified files before upload', () => {
  const { jobs } = parse(read(workflows + 'desktop-candidate.yml'));
  const trusted = jobs.release_package;
  assert.equal(trusted.permissions['id-token'], 'write');
  assert.equal(trusted.permissions.attestations, 'write');
  assert.equal(jobs.package.permissions?.['id-token'], undefined);
  assert.match(trusted.if, /needs.validate.outputs.attest == 'true'/);
  const steps = trusted.steps;
  const signing = steps.find((step: { name?: string }) => step.name === 'Check Windows signing configuration');
  assert.equal(signing.if, "runner.os == 'Windows'");
  assert.match(signing.run, /RUNNER_ENVIRONMENT -ne 'github-hosted'/);
  const indexes = steps.flatMap((step: { uses?: string }, i: number) => step.uses?.startsWith('actions/attest@') ? [i] : []);
  assert.equal(indexes.length, 2);
  const index = (name: string) => steps.findIndex((step: { name?: string }) => step.name === name);
  assert.ok(index('Verify candidate files and update metadata') < indexes[0]);
  assert.ok(indexes[1] < index('Upload candidates and update metadata'));
  for (const i of indexes) {
    assert.match(steps[i].uses, /^actions\/attest@[0-9a-f]{40}$/);
    assert.equal(steps[i].if, "needs.validate.outputs.attest == 'true' && steps.attest_runner.outcome == 'success'");
    for (const ext of ['.dmg', '.zip', '-setup.exe', '.AppImage']) assert.ok(steps[i].with['subject-path'].includes(ext));
  }
  assert.match(steps[indexes[0]].with['subject-path'], /\.cdx\.json/);
  assert.ok(steps[indexes[1]].with['sbom-path']);
});

test('release verification pins both the signing workflow and source ref for all three checks', () => {
  const guide = read('docs/releasing-desktop.md');
  assert.match(guide, /^repo=nexu-io\/opentv$/m);
  const commands = guide.split('\n').filter(line => line.startsWith('gh attestation verify '));
  assert.equal(commands.length, 3);
  for (const command of commands) {
    assert.ok(command.includes('--signer-workflow "$repo/.github/workflows/desktop-candidate.yml"'));
    assert.ok(command.includes('--source-ref refs/heads/main'));
    assert.ok(command.includes('--deny-self-hosted-runners'));
  }
  assert.ok(commands.some(command => command.includes('--predicate-type https://cyclonedx.org/bom')));
});

test('CycloneDX inventory includes both npm locks and all verified media source digests', async () => {
  const { desktopSbom } = await import('../scripts/release/sbom.ts');
  const lines = Array.from(read('desktop/scripts/media.sh').matchAll(/^fetch (\S+) ([\da-f]{64}) /gm),
    ([, file, digest]) => `${digest}  ${file}  https://example.invalid/${file}`);
  const bom = desktopSbom('.', lines.join('\n'), 'linux-x64');
  assert.equal(bom.bomFormat, 'CycloneDX');
  // actions/attest needs all three fields to recognize a CycloneDX predicate.
  assert.ok(bom.specVersion);
  assert.match(bom.serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.equal(bom.metadata.component.version, JSON.parse(read('desktop/package.json')).version);
  const refs = new Set(bom.components.map(c => c['bom-ref']));
  assert.equal(refs.size, bom.components.length);
  for (const name of ['electron', 'hono', 'ffmpeg', 'openh264', 'zlib']) {
    const pkg = bom.components.find(c => c.name === name);
    assert.ok(pkg?.version && pkg.hashes[0]?.content);
  }
  assert.doesNotMatch(JSON.stringify(bom), /https?:\/\//);
  const changed = lines.join('\n').replace(/^[\da-f]{64}/, '0'.repeat(64));
  assert.throws(() => desktopSbom('.', changed, 'linux-x64'), /differs from build pin/);
  assert.throws(() => desktopSbom('.', lines.slice(1).join('\n'), 'linux-x64'), /Missing media/);
  assert.throws(() => desktopSbom('.', lines.concat(lines).join('\n'), 'linux-x64'), /Unexpected media/);
});

test('SBOM generation rejects a stale desktop lockfile before attestation', async t => {
  const { desktopSbom } = await import('../scripts/release/sbom.ts');
  const dir = mkdtempSync(join(tmpdir(), 'opentv-sbom-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'desktop'));
  writeFileSync(join(dir, 'desktop/package.json'), JSON.stringify({ version: '1.2.3' }));
  for (const [top, root] of [['1.2.2', '1.2.3'], ['1.2.3', '1.2.2']]) {
    writeFileSync(join(dir, 'desktop/package-lock.json'), JSON.stringify({
      version: top, packages: { '': { version: root } },
    }));
    assert.throws(() => desktopSbom(dir, '', 'darwin-arm64'), /Desktop version mismatch/);
  }
});

function installerFixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-installer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = renderTestInstaller('ABCD123456');
  const mocks = `
    uname() { echo Darwin; }
    curl() { echo "$*"; }
    osascript() { printf '0.1.3\\t%s-0.1.3-mac-arm64.zip\\thttps://qa.example.invalid/test.zip\\t%064d\\n' "$PREFIX" 0; }
    shasum() { printf '%064d  archive\\n' 0; }
    ditto() {
      mkdir -p "$3/$APP"
      if [[ "$MULTIPLE" == 1 ]]; then mkdir "$3/Other.app"; fi
    }
    mv() {
      if [[ "$FAIL_MOVE" == 1 && "$1" == */extract/* ]]; then return 9; fi
      command mv "$@"
    }
    plutil() {
      [[ "$2" == CFBundleIdentifier ]] || return 1
      if [[ "$4" == *"OpenDesign TV Candidate.app/"* ]]; then echo "$OLD_ID"; else echo "$PLIST_ID"; fi
    }
    codesign() { echo "$*"; return "$SIGNATURE_STATUS"; }
    xattr() { echo "$*"; }
  `;
  function install(id: string, signatureStatus = 0, extra: Record<string, string> = {}) {
    return spawnSync('bash', ['-s', '--', '--latest-url', 'https://qa.example.invalid/latest.json',
      '--mirror', '--arch', 'arm64', '--install-dir', dir, '--no-launch'], {
      input: mocks + script, encoding: 'utf8',
      env: {
        PATH: process.env.PATH, TMPDIR: dir, APPLE_TEAM_ID: 'ZZZZ999999',
        OPENTV_TEST_MIRROR_URL: 'https://mirror.example.invalid/test/',
        PLIST_ID: id, SIGNATURE_STATUS: String(signatureStatus),
        APP: 'OpenDesign TV.app', PREFIX: 'OpenDesign-TV', OLD_ID: 'io.opentv.desktop.candidate',
        MULTIPLE: '0', FAIL_MOVE: '0', ...extra,
      },
    });
  }
  return { dir, install };
}

test('legacy test archives cannot replace a stable application with the same name', {
  skip: process.platform === 'win32',
}, t => {
  const { dir, install } = installerFixture(t);
  for (const [PREFIX, APP] of [['OpenTV', 'OpenTV.app'], ['OpenDesign-TV', 'OpenDesign TV.app']]) {
    const target = join(dir, APP);
    mkdirSync(target);
    writeFileSync(join(target, 'marker'), 'stable');
    const result = install('io.opentv.desktop', 0, { PREFIX, APP });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /--install-dir/);
    assert.equal(readFileSync(join(target, 'marker'), 'utf8'), 'stable');
    assert.doesNotMatch(result.stdout, /Installing to/);
    assert.equal(install('io.opentv.desktop.candidate', 0, { PREFIX, APP }).status, 0);
    assert.equal(readFileSync(join(target, 'marker'), 'utf8'), 'stable');
  }
});

test('rendered installer validates the bundle and signature before removing quarantine, even with URL overrides', {
  skip: process.platform === 'win32',
}, t => {
  for (const id of [undefined, '', 'ABCDE', 'ABCDE"1234']) assert.throws(() => renderTestInstaller(id), /APPLE_TEAM_ID/);
  const { dir, install } = installerFixture(t);
  for (const id of ['', 'io.opentv.desktop.other', 'io.opentv.desktop" or true']) {
    const result = install(id);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Unexpected application identifier/);
    assert.doesNotMatch(result.stdout, /--verify|com\.apple\.quarantine/);
  }
  for (const id of ['io.opentv.desktop.candidate', 'io.opentv.desktop']) {
    const rejected = install(id, 42);
    assert.equal(rejected.status, 42, rejected.stderr);
    assert.ok(rejected.stdout.includes('https://mirror.example.invalid/test/0.1.3/OpenDesign-TV-0.1.3-mac-arm64.zip'));
    assert.doesNotMatch(rejected.stdout, /ZZZZ999999|com\.apple\.quarantine/);
    assert.deepEqual(readdirSync(dir), []);
  }
  for (const [id, name] of [
    ['io.opentv.desktop.candidate', 'OpenDesign TV Candidate.app'], ['io.opentv.desktop', 'OpenDesign TV.app'],
  ]) {
    const result = install(id);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes('--verify --deep --strict -R=identifier "' + id + '" and anchor apple generic'));
    assert.match(result.stdout, /certificate leaf\[subject\.OU\] = "ABCD123456"/);
    assert.ok(result.stdout.indexOf('com.apple.quarantine') > result.stdout.indexOf('--verify'));
    assert.ok(readdirSync(dir).includes(name));
  }

  const legacy = join(dir, 'OpenDesign TV Candidate.app');
  const current = join(dir, 'OpenTV Candidate.app');
  const candidate = 'io.opentv.desktop.candidate';
  const renamed = { APP: 'OpenTV.app', PREFIX: 'OpenTV' };
  assert.equal(install(candidate, 0, { ...renamed, MULTIPLE: '1' }).status, 1);
  assert.equal(install(candidate, 0, { ...renamed, PREFIX: 'Other' }).status, 1);
  assert.equal(install(candidate, 0, { ...renamed, FAIL_MOVE: '1' }).status, 9);
  assert.deepEqual(readdirSync(legacy), []);
  assert.equal(install(candidate, 0, { ...renamed, OLD_ID: 'io.opentv.desktop' }).status, 0);
  assert.deepEqual(readdirSync(legacy), []);
  assert.equal(install(candidate, 0, renamed).status, 0);
  assert.deepEqual(readdirSync(current), []);
  assert.ok(!readdirSync(dir).includes('OpenDesign TV Candidate.app'));
  symlinkSync(join(dir, 'OpenDesign TV.app'), legacy);
  assert.equal(install(candidate, 0, renamed).status, 0);
  assert.ok(readdirSync(dir).includes('OpenDesign TV Candidate.app'));
});

test('the SBOM command emits the renamed candidate filename and component for the upload step', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opentv-sbom-name-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ['shared', 'scripts/release', 'desktop/scripts', 'desktop/.media', 'desktop/release']) {
    mkdirSync(join(dir, path), { recursive: true });
  }
  for (const file of ['shared/brand.ts', 'scripts/release/sbom.ts', 'desktop/scripts/media.sh']) {
    writeFileSync(join(dir, file), read(file));
  }
  const config = JSON.parse(read('shared/brand.json'));
  config.brand.displayName = config.brand.artifactPrefix = 'OpenTV';
  writeFileSync(join(dir, 'shared/brand.json'), JSON.stringify(config));
  const version = '0.1.4';
  writeFileSync(join(dir, 'desktop/package.json'), JSON.stringify({ version }));
  for (const file of ['package-lock.json', 'desktop/package-lock.json']) {
    writeFileSync(join(dir, file), JSON.stringify({ version, packages: { '': { version } } }));
  }
  const sources = Array.from(read('desktop/scripts/media.sh').matchAll(/^fetch (\S+) ([\da-f]{64}) /gm),
    ([, file, digest]) => `${digest}  ${file}  https://example.invalid/${file}`);
  writeFileSync(join(dir, 'desktop/.media/SOURCES.txt'), sources.join('\n'));
  const output = join(dir, 'output');
  const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/release/sbom.ts'], {
    cwd: dir, env: { GITHUB_OUTPUT: output }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const platform = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : process.platform;
  const name = `desktop/release/OpenTV-0.1.4-${platform}-${process.arch}.cdx.json`;
  assert.equal(read(output), 'path=' + name + '\n');
  assert.equal(JSON.parse(read(join(dir, name))).metadata.component.name, 'OpenTV');
});

test('the test installer recognizes configured artifact prefixes outside the history', {
  skip: process.platform === 'win32',
}, t => {
  const previous = BRAND.artifactPrefix;
  t.after(() => { Object.assign(BRAND, { artifactPrefix: previous }); });
  Object.assign(BRAND, { artifactPrefix: 'Example-Studio' });
  const { install } = installerFixture(t);
  for (const PREFIX of ['Example-Studio', 'OpenDesign-TV', 'OpenTV']) {
    const result = install('io.opentv.desktop.candidate', 0, { PREFIX });
    assert.equal(result.status, 0, result.stderr);
  }
  Object.assign(BRAND, { artifactPrefix: 'Example|Other' });
  assert.throws(() => renderTestInstaller('ABCD123456'), /Invalid artifact prefix/);
});
