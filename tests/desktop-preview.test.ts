import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { comment, evidence, plan, repo } from '../.github/scripts/desktop-preview.ts';
import { handoff, workItem } from '../scripts/ci/preview-plane.ts';

const sha = 'a'.repeat(40);
const pr = {
  number: 32, state: 'open', updated_at: '2026-04-01T00:00:00Z', title: 'OPEND-45', body: null,
  base: { ref: 'main' }, head: { repo: { full_name: repo }, sha },
};
const env = {
  GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: 'issue_comment',
  GITHUB_ACTOR: 'developer', GITHUB_TRIGGERING_ACTOR: 'developer',
};
const request = {
  issue: { number: 32, pull_request: {} },
  comment: { body: '/pack win test', created_at: pr.updated_at, user: { login: 'developer' } },
};
const grant = (path: string) => path === 'pulls/32' ? pr : { permission: 'write' };
const digest = 'sha256:' + 'c'.repeat(64);
const artifacts = [
  { id: 10, name: `test-pr-32-${sha}-OpenDesign-TV-windows-2025-x64`, digest, expired: false },
  { id: 11, name: 'ui-smoke-screenshots-stage-Windows-x64', digest, expired: false },
];

test('label and command select only the requested test platforms at an immutable head', () => {
  assert.deepEqual(plan(request, env, grant), { id: 'pr-32', sha, platforms: ['windows'] });
  const label = { pull_request: pr, label: { name: 'preview:mac' } };
  const target = { ...env, GITHUB_EVENT_NAME: 'pull_request_target' };
  assert.deepEqual(plan(label, target, grant)?.platforms, ['mac-arm64']);
  assert.equal(plan(label, target, () => ({ ...pr, head: { ...pr.head, sha: 'b'.repeat(40) } })), undefined);
  assert.deepEqual(plan({ ...request, comment: { ...request.comment, body: '/pack all' } }, env, grant)?.platforms,
    ['mac-arm64', 'windows']);
  for (const body of ['/pack win prod', '/pack mac\nextra', '/pack windows', '/pack win; echo bad']) {
    assert.equal(plan({ ...request, comment: { ...request.comment, body } }, env, grant), undefined);
  }
});

test('reject forks, stale approvals, issue comments outside PRs and unauthorized actors including reruns', () => {
  for (const headRepo of [null, { full_name: 'fork/repo' }]) {
    assert.equal(plan(request, env, () => ({ ...pr, head: { ...pr.head, repo: headRepo } })), undefined);
  }
  assert.equal(plan(request, env, () => ({ ...pr, updated_at: '2026-04-02T00:00:00Z' })), undefined);
  assert.equal(plan({ ...request, issue: { number: 32 } }, env, grant), undefined);
  assert.equal(plan(request, { ...env, GITHUB_REPOSITORY: 'fork/repo' }, grant), undefined);
  assert.equal(plan(request, env, path => path === 'pulls/32' ? pr : { permission: 'triage' }), undefined);
  assert.equal(plan(request, { ...env, GITHUB_TRIGGERING_ACTOR: 'guest' }, path =>
    path.includes('/guest/') ? { permission: 'read' } : grant(path)), undefined);
});

test('preview workflow isolates signing, comment permissions and optional test-channel writes', () => {
  const workflow = (name: string) => parse(readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8'));
  const { jobs, on } = workflow('pr-desktop-preview');
  const candidate = workflow('desktop-candidate');
  assert.equal(on.schedule.length, 1);
  assert.deepEqual(plan({}, { ...env, GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha }),
    { id: 'nightly', sha, platforms: ['mac-arm64', 'windows'] });
  assert.equal(jobs.build.uses, './.github/workflows/desktop-candidate.yml');
  assert.equal(jobs.build.with.preview_sha, '${{ needs.request.outputs.sha }}');
  assert.equal(candidate.on.workflow_call.inputs.profile.default, 'test');
  assert.equal(candidate.on.workflow_call.inputs.api_env.default, 'test');
  assert.equal(candidate.on.workflow_call.inputs.mac_arm64_runner.default, 'macos-15');
  assert.deepEqual(Object.keys(jobs.build.secrets).sort(), [
    'APPLE_SIGNING_CERTIFICATE_BASE64', 'APPLE_SIGNING_CERTIFICATE_PASSWORD', 'CLOUDFLARE_R2_CI_CACHE_PUBLIC_ORIGIN',
  ]);
  assert.match(jobs.build.secrets.APPLE_SIGNING_CERTIFICATE_BASE64, /matrix.platform == 'mac-arm64'/);
  assert.equal(jobs.comment.permissions['pull-requests'], 'write');
  assert.equal(jobs.request.permissions['pull-requests'], 'read');
  assert.match(jobs.nightly.if, /event_name == 'schedule'.*refs\/heads\/main.*DESKTOP_NIGHTLY_R2/);
  assert.match(jobs.nightly.steps.at(-1).run, /opentv\/desktop\/test\/nightly\//);
  assert.doesNotMatch(jobs.nightly.steps.at(-1).run, /latest|stable/);
});

test('PR comment uses GitHub artifact digests and only updates the bot’s platform comment', () => {
  const actions: string[][] = [];
  const api = (path: string, ...args: string[]) => {
    if (path === 'pulls/32') return pr;
    if (path.startsWith('actions/')) return { artifacts };
    if (path.startsWith('contents/')) return { content: Buffer.from('{"version":"1.2.3"}').toString('base64') };
    if (path.includes('?per_page')) return [[{ id: 7, user: { login: 'user' }, body: '<!-- desktop-preview:windows -->' },
      { id: 8, user: { login: 'github-actions[bot]' }, body: '<!-- desktop-preview:windows -->' }]];
    actions.push([path, ...args]);
  };
  comment(32, sha, '99', ['windows'], api);
  assert.equal(actions.length, 1);
  assert.equal(actions[0][0], 'issues/comments/8');
  for (const value of [sha, 'v1.2.3', 'artifacts/10', 'artifacts/11', digest, 'SmartScreen']) {
    assert.ok(actions[0].at(-1)?.includes(value));
  }
  comment(32, 'b'.repeat(40), '99', ['windows'], api);
  assert.equal(actions.length, 1);
  assert.throws(() => evidence('99', 32, sha, artifacts.slice(0, 1)), /Missing/);
  assert.throws(() => evidence('99', 32, sha, artifacts.map(a => ({ ...a, expired: true }))), /expired/);
  assert.throws(() => evidence('99', 33, sha, artifacts), /No preview/);
});

function github(path: string) {
  if (path === 'pulls/32') return pr;
  if (path === 'actions/runs/99') return {
    event: 'issue_comment', head_repository: { full_name: repo }, run_attempt: 1,
    path: '.github/workflows/pr-desktop-preview.yml', conclusion: 'success',
  };
  if (path.includes('artifacts')) return { artifacts };
  if (path.includes('workflows/')) return { workflow_runs: [
    { id: 88, head_sha: sha, pull_requests: [{ number: 32 }], conclusion: 'success' },
  ] };
  return { jobs: ['OpenTV checks', 'Windows platform tests'].map(name => ({ name, conclusion: 'success' })) };
}

test('Plane handoff requires a unique key, current artifacts and both actual checks', () => {
  assert.equal(workItem('Fix', 'Plane: OPEND-23'), 'OPEND-23');
  assert.throws(() => workItem('OPEND-12', 'OPEND-23'));
  assert.throws(() => workItem('Fix', null));
  const noPlane = () => assert.fail('no Plane access');
  assert.match(handoff(32, '99', undefined, github, noPlane).html, /UI screenshots/);
  assert.throws(() => handoff(32, '99', 'OPEND-46', github, noPlane), /Confirm/);
  assert.throws(() => handoff(32, '99', 'OPEND-45', path =>
    path.includes('jobs') ? { jobs: [{ name: 'OpenTV checks', conclusion: 'success' }] } : github(path), noPlane), /Windows/);
  assert.throws(() => handoff(32, '99', 'OPEND-45', path =>
    path.includes('artifacts') ? { artifacts: [] } : github(path), noPlane), /No preview/);
});

test('Plane transitions only after evidence is written, including partial retry', () => {
  const writes: string[] = [];
  const comments: { comment_html: string }[] = [];
  const plane = (...args: string[]) => {
    if (args[0] === 'state') return [{ name: '开发中', id: 'dev' }, { name: '待测试', id: 'qa' }];
    if (args[1] === 'get') return { state: 'dev' };
    if (args[1] === 'list') return comments;
    writes.push(args[1]);
    if (args[1] === 'create') comments.push(JSON.parse(args.at(-1)!));
    else assert.deepEqual(JSON.parse(args.at(-1)!), { state: 'qa' });
  };
  handoff(32, '99', 'OPEND-45', github, plane);
  assert.deepEqual(writes, ['create', 'update']);
  handoff(32, '99', 'OPEND-45', github, plane);
  assert.deepEqual(writes, ['create', 'update', 'update']);
  assert.throws(() => handoff(32, '99', 'OPEND-45', github, (...args) => {
    if (args[1] === 'list' && args[0] === 'comment') return [];
    if (args[1] === 'create') throw new Error('failed comment');
    return plane(...args);
  }), /failed comment/);
  assert.equal(writes.length, 3);
});
