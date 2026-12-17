import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const nested = ['desktop/AGENTS.md', 'server/AGENTS.md', 'web/AGENTS.md'];
const guidance = ['AGENTS.md', ...nested, 'REVIEW.md'];

test('root AGENTS.md names the current repository and links every scoped guide', () => {
  const agents = read('AGENTS.md');
  assert.match(agents, /nexu-io\/opentv\b/);
  assert.doesNotMatch(agents, /nexu-io\/opendesign-tv/);
  for (const file of [...nested, 'REVIEW.md']) {
    assert.ok(existsSync(join(root, file)), file);
    assert.ok(agents.includes(`(${file})`), `AGENTS.md links ${file}`);
  }
  for (const dir of ['', 'desktop/', 'server/', 'web/']) {
    assert.equal(read(dir + 'CLAUDE.md').trim(), '@AGENTS.md', `${dir}CLAUDE.md loads AGENTS.md`);
  }
});

test('npm scripts named in agent guidance exist', () => {
  const scripts = (dir: string) => Object.keys(JSON.parse(read(join(dir, 'package.json'))).scripts);
  const known = new Map([['.', scripts('.')], ['desktop', scripts('desktop')], ['packages/opentv', scripts('packages/opentv')]]);
  let checked = 0;
  for (const file of guidance) {
    for (const [, prefix, name] of read(file).matchAll(/npm (?:--prefix ([\w/.-]+) )?run ([\w:.-]+)/g)) {
      const dir = (prefix ?? '.').replace(/\/$/, '');
      assert.ok(known.get(dir)?.includes(name), `${file}: npm ${prefix ? `--prefix ${prefix} ` : ''}run ${name}`);
      checked++;
    }
  }
  assert.ok(checked >= 10, `expected the guides to name the verification commands, found ${checked}`);
});

test('relative links in agent guidance and REVIEW.md resolve', () => {
  for (const file of guidance) {
    for (const [, target] of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/.test(target)) continue;
      assert.ok(existsSync(join(root, file, '..', target)), `${file} links missing ${target}`);
    }
  }
});

test('agent instruction references resolve with the harness checker', () => {
  const pkg = join(root, 'node_modules/@opendesignai/harness/package.json');
  assert.ok(existsSync(pkg), 'install dependencies before running this test');
  const { bin } = JSON.parse(readFileSync(pkg, 'utf8'));
  const cli = join(pkg, '..', typeof bin === 'string' ? bin : bin['od-harness']);
  for (const command of ['docs', 'size']) {
    const result = spawnSync(process.execPath, [cli, 'agents', command], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, `od-harness agents ${command}:\n${result.stdout}${result.stderr}`);
  }
});

test('CI lints workflows with a pinned, checksum-verified actionlint gate', () => {
  const ci = read('.github/workflows/ci.yml');
  const step = ci.split('\n      - name: ').find(block => block.startsWith('Lint GitHub workflows'));
  assert.ok(step, 'ci.yml has a "Lint GitHub workflows" step');
  assert.match(step, /id: actionlint\n/);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /ACTIONLINT_VERSION: '\d+\.\d+\.\d+'/);
  assert.match(step, /ACTIONLINT_SHA256: '[0-9a-f]{64}'/);
  assert.match(step, /sha256sum -c -/);
  assert.match(step, /actionlint" -color/);
  const gate = ci.split('- name: Fail on gate errors')[1] ?? '';
  assert.match(gate, /ACTIONLINT: \$\{\{ steps\.actionlint\.outcome \}\}/);
  assert.match(gate, /for gate in [^\n]*\bACTIONLINT\b/);
  const config = read('.github/actionlint.yaml');
  const version = /ACTIONLINT_VERSION: '([\d.]+)'/.exec(step)?.[1];
  assert.ok(version && config.includes(`actionlint ${version}`), 'actionlint.yaml names the pinned version');
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function precommit(cwd: string) {
  return spawnSync(process.execPath, [join(root, 'scripts/precommit.mjs')], { cwd, encoding: 'utf8' });
}

test('pre-commit quick check blocks staged conflict markers and broken JSON only', t => {
  const repo = mkdtempSync(join(tmpdir(), 'opentv precommit 预提交 '));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(repo, 'README.md'), '# test\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'init');

  let result = precommit(repo);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Nothing staged/);

  writeFileSync(join(repo, 'data.json'), '{"ok": true}\n');
  writeFileSync(join(repo, '中文 路径.md'), 'fine\n');
  git(repo, 'add', '.');
  result = precommit(repo);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Pre-commit quick check passed/);

  writeFileSync(join(repo, 'data.json'), '{"ok": true,}\n');
  git(repo, 'add', 'data.json');
  result = precommit(repo);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /data\.json: invalid JSON/);

  // The index decides: fixing only the working tree must not hide the staged error.
  writeFileSync(join(repo, 'data.json'), '{"ok": true}\n');
  assert.equal(precommit(repo).status, 1);
  git(repo, 'add', 'data.json');
  assert.equal(precommit(repo).status, 0);

  writeFileSync(join(repo, 'README.md'), '# test\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> branch\n');
  git(repo, 'add', 'README.md');
  result = precommit(repo);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /leftover conflict marker/);
});
