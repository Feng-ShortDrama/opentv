import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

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

type Step = { id?: string; name?: string; if?: string; run?: string; env?: Record<string, string>; 'continue-on-error'?: unknown };
const ci = () => parse(read('.github/workflows/ci.yml')) as {
  jobs: Record<string, { outputs?: Record<string, string>; steps: Step[] }>;
};

test('CI lints workflows with a pinned, checksum-verified actionlint gate', () => {
  const steps = ci().jobs.core.steps;
  const step = steps.find(item => item.id === 'actionlint');
  assert.ok(step?.run && step.env, 'ci.yml core job has an actionlint step');
  assert.equal(step.name, 'Lint GitHub workflows');
  assert.equal(step['continue-on-error'], true);
  assert.match(step.env.ACTIONLINT_VERSION, /^\d+\.\d+\.\d+$/);
  assert.match(step.env.ACTIONLINT_SHA256, /^[0-9a-f]{64}$/);
  assert.match(step.run, /curl -sSfL --retry 3 /);
  assert.match(step.run, /sha256sum -c -/);
  assert.match(step.run, /"\$install_dir\/actionlint" -color/);
  assert.ok(existsSync(join(root, '.github/actionlint.yaml')));
  const gate = steps.find(item => item.name === 'Fail on gate errors');
  assert.equal(gate?.env?.ACTIONLINT, '${{ steps.actionlint.outcome }}');
  assert.match(gate?.run ?? '', /for gate in [^\r\n]*\bACTIONLINT\b/);
});

test('CI checks agent guide edits on docs-only pull requests', () => {
  const { jobs } = ci();
  assert.equal(jobs.scope.outputs?.run_guidance, '${{ steps.scope.outputs.run_guidance }}');
  const scope = jobs.scope.steps.find(step => step.id === 'scope');
  const detect = scope?.run?.match(/detect_scope\(\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(detect, 'detect_scope is defined');
  const plan = (file: string) => spawnSync('bash', ['-eu', '-c',
    detect + '\ndetect_scope "$1"\necho "$run_core $run_guidance"', 'scope', file], { encoding: 'utf8' }).stdout.trim();
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'REVIEW.md', 'desktop/AGENTS.md', 'server/CLAUDE.md', 'web/AGENTS.md']) {
    assert.equal(plan(file), 'false true', file);
  }
  assert.equal(plan('docs/TRACKING.md'), 'false false');
  assert.equal(plan('README.md'), 'false false');
  assert.match(scope?.run ?? '', /"run_guidance=\$run_guidance"[^\r\n]*>> "\$GITHUB_OUTPUT"/);
  const steps = jobs.core.steps;
  const check = steps.find(step => step.run?.includes('tests/repo-guidance.test.ts'));
  assert.equal(check?.if, "needs.scope.outputs.run_core == 'false' && needs.scope.outputs.run_guidance == 'true'");
  const install = steps.find(step => step.id === 'install');
  assert.match(install?.if ?? '', /needs\.scope\.outputs\.run_guidance == 'true'/);
  // A failed install must fail the required check (#514).
  assert.equal(install?.['continue-on-error'], undefined);
  const cache = steps.find(step => step.id === 'npm_cache');
  assert.match(cache?.if ?? '', /needs\.scope\.outputs\.run_guidance == 'true'/);
});

test('desktop guide gives a test build command that can run', () => {
  const guide = read('desktop/AGENTS.md');
  assert.match(guide, /OPENTV_API_ENV=test[\s\S]{0,200}OPENTV_TEST_ENDPOINTS/);
  assert.match(guide, /README\.md#api-environment/);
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

test('pre-commit quick check lints the staged workflow blob, not the working tree', { skip: process.platform === 'win32' }, t => {
  const repo = mkdtempSync(join(tmpdir(), 'opentv precommit 工作流 '));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Test');
  const bin = join(repo, 'bin');
  mkdirSync(bin);
  // A stand-in actionlint that fails when stdin carries the marker.
  writeFileSync(join(bin, 'actionlint'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$ACTIONLINT_LOG"\nif grep -q STAGED_BAD; then echo "$4: bad"; exit 1; fi\n');
  chmodSync(join(bin, 'actionlint'), 0o755);
  const log = join(repo, 'actionlint.log');
  // A fixed PATH keeps the stand-in first; git lives in one of these on CI and macOS.
  const env = { PATH: [bin, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(delimiter), ACTIONLINT_LOG: log };
  const workflow = join(repo, '.github/workflows/ci.yml');
  mkdirSync(join(repo, '.github/workflows'), { recursive: true });
  writeFileSync(workflow, 'name: STAGED_BAD\n');
  git(repo, 'add', '.github');
  writeFileSync(workflow, 'name: fixed in the working tree only\n');
  const run = () => spawnSync(process.execPath, [join(root, 'scripts/precommit.mjs')], { cwd: repo, encoding: 'utf8', env });
  let result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /actionlint failed/);
  assert.match(readFileSync(log, 'utf8'), /-stdin-filename \.github\/workflows\/ci\.yml -/);
  git(repo, 'add', '.github');
  result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
