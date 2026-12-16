import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

export const repo = 'nexu-io/opendesign-tv';
export const github = `https://github.com/${repo}`;
export function api(path: string, ...args: string[]) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`, ...args], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  }));
}

type Pull = {
  number: number; state: string; updated_at: string; user: { login: string };
  base: { ref: string }; head: { sha: string; ref: string; repo: { full_name: string } | null };
};
type Event = {
  pull_request?: Pull; label?: { name: string }; issue?: { number: number; pull_request?: object };
  comment?: { body: string; created_at: string; user: { login: string } };
};

export function trusted(pr: Pull, sha: string) {
  return pr.state === 'open' && pr.base.ref === 'main' && pr.head.repo?.full_name === repo &&
    /^[0-9a-f]{40}$/.test(sha) && pr.head.sha === sha;
}

const platforms = {
  'mac-arm64': { package: 'macos-15-arm64', screenshots: 'macOS-arm64' },
  windows: { package: 'windows-2025-x64', screenshots: 'Windows-x64' },
};
type Platform = keyof typeof platforms;

function skip(reason: string) {
  console.log('Skipping preview: ' + reason);
  return undefined;
}

function hasPermission(actor: string, roles: string[], get: typeof api) {
  try {
    const access = get(`collaborators/${encodeURIComponent(actor)}/permission`);
    // GitHub reports the maintain role as permission=write, role_name=maintain.
    return roles.includes(access.permission) || (access.role_name === 'maintain' && roles.includes('maintain'));
  } catch (error) {
    if (error instanceof Error && 'stderr' in error && /\(HTTP 404\)/.test(String(error.stderr))) return false;
    throw error;
  }
}

function approvedForSigning(pr: Pull, get: typeof api) {
  type Review = { user: { login: string; type: string } | null; state: string; commit_id: string };
  const reviews: Review[] = get(`pulls/${pr.number}/reviews?per_page=100`, '--paginate', '--slurp').flat();
  // GitHub lists reviews chronologically. A later change request or dismissal
  // supersedes that reviewer's approval, while a plain comment does not.
  const latest = new Map<string, Review>();
  for (const review of reviews) {
    if (review.user?.type !== 'User' || review.user.login === pr.user.login) continue;
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) latest.set(review.user.login, review);
  }
  for (const [login, review] of latest) {
    if (review.state === 'APPROVED' && review.commit_id === pr.head.sha &&
        hasPermission(login, ['maintain', 'admin'], get)) return true;
  }
  return false;
}

function matchesComment(pr: Pull, created: string, prefix: string | undefined, get: typeof api) {
  if (prefix) return pr.head.sha.startsWith(prefix.toLowerCase());
  if (Date.parse(pr.updated_at) <= Date.parse(created)) return true;
  // A new comment also advances updated_at. Check the latest PR run, including
  // newer SHAs, so an earlier run cannot grant permission to a later push.
  const branch = encodeURIComponent(pr.head.ref);
  const runs = get(`actions/workflows/ci.yml/runs?event=pull_request&branch=${branch}&per_page=100`);
  const latest = runs.workflow_runs.find((run: { pull_requests: { number: number }[] }) =>
    run.pull_requests.some(p => p.number === pr.number));
  return latest?.head_sha === pr.head.sha && Date.parse(latest.created_at) < Date.parse(created);
}

export function plan(event: Event, env: NodeJS.ProcessEnv, get = api) {
  if (env.GITHUB_REPOSITORY !== repo) return skip('Unexpected repository.');
  if (env.GITHUB_EVENT_NAME === 'schedule') {
    if (env.GITHUB_REF !== 'refs/heads/main') return skip('Nightlies require main.');
    return { id: 'nightly', sha: env.GITHUB_SHA, platforms: Object.keys(platforms) };
  }
  const label = env.GITHUB_EVENT_NAME === 'pull_request_target';
  const command = label ? /^preview:(mac|win|all)$/.exec(event.label?.name ?? '')
    : /^\/pack (mac|win|all)(?: ([0-9a-fA-F]{7,40}))?(?: test)?$/.exec(event.comment?.body.trim() ?? '');
  if (!command) return skip('Expected preview:mac|win|all or /pack mac|win|all [SHA] [test].');
  const [, target, prefix] = command;
  const number = label ? event.pull_request?.number : event.issue?.number;
  if (!number || (!label && (env.GITHUB_EVENT_NAME !== 'issue_comment' ||
      !event.issue?.pull_request || event.comment?.user.login !== env.GITHUB_ACTOR))) {
    return skip('Expected a PR label or a PR comment by the triggering account.');
  }
  const pr: Pull = get(`pulls/${number}`);
  if (!trusted(pr, pr.head.sha)) return skip('Only open, same-repository PRs targeting main are eligible.');
  if (label && event.pull_request!.head.sha !== pr.head.sha) return skip('PR head changed. Reapply the preview label.');
  for (const actor of new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])) {
    if (!actor || !hasPermission(actor, ['write', 'maintain', 'admin'], get)) {
      return skip('Requester and rerun actor both need write permission.');
    }
  }
  if (!label && !matchesComment(pr, event.comment!.created_at, prefix, get)) {
    return skip('Cannot confirm this comment targets the current head. Review it and retry with its SHA or a preview label.');
  }
  if (target !== 'win' && !approvedForSigning(pr, get)) {
    return skip('Mac signing requires approval of the current SHA by a maintainer or admin other than the PR author.');
  }
  return {
    id: `pr-${number}`, sha: pr.head.sha,
    platforms: target === 'all' ? Object.keys(platforms) : [target === 'mac' ? 'mac-arm64' : 'windows'],
  };
}

type Artifact = { id: number; name: string; expired: boolean; digest: string };
export function evidence(run: string, number: number, sha: string, artifacts: Artifact[]) {
  const url = `${github}/actions/runs/${run}`;
  const result = [];
  for (const [platform, names] of Object.entries(platforms)) {
    const pkg = artifacts.find(a => a.name === `test-pr-${number}-${sha}-OpenDesign-TV-${names.package}`);
    if (!pkg) continue;
    const shots = artifacts.find(a => a.name === 'ui-smoke-screenshots-stage-' + names.screenshots);
    if (!shots || pkg.expired || shots.expired || !/^sha256:[a-f0-9]{64}$/.test(pkg.digest)) {
      throw new Error('Missing or expired preview evidence');
    }
    result.push({ platform, url: `${url}/artifacts/${pkg.id}`, digest: pkg.digest,
      screenshots: `${url}/artifacts/${shots.id}` });
  }
  if (!result.length) throw new Error('No preview for this PR and SHA');
  return result;
}

export function comment(number: number, sha: string, run: string, requested: Platform[], get = api) {
  if (!trusted(get(`pulls/${number}`), sha)) return;
  const files = evidence(run, number, sha, get(`actions/runs/${run}/artifacts?per_page=100`).artifacts);
  if (files.length !== requested.length || files.some(file => !requested.includes(file.platform as Platform))) {
    throw new Error('Incomplete preview');
  }
  const pkg = get(`contents/desktop/package.json?ref=${sha}`);
  const { version } = JSON.parse(Buffer.from(pkg.content, 'base64').toString());
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw new Error('Invalid desktop version');
  const comments = get(`issues/${number}/comments?per_page=100`, '--paginate', '--slurp').flat();
  for (const file of files) {
    const marker = `<!-- desktop-preview:${file.platform} -->`;
    const previous = comments.find((c: { user: { login: string }; body: string }) =>
      c.user.login === 'github-actions[bot]' && c.body.startsWith(marker));
    if (previous && Number(previous.body.match(/actions\/runs\/(\d+)/)?.[1]) > Number(run)) continue;
    const body = [
      marker, `### Desktop preview · ${file.platform} · v${version} · test`,
      `[${sha}](${github}/commit/${sha}) · [Build ${run}](${github}/actions/runs/${run})`,
      `[Download package](${file.url}) · [UI smoke screenshots](${file.screenshots}) · GitHub sign-in required, 7 days`,
      `Artifact ZIP ${file.digest}`,
      'Packaged UI smoke passed (launch, create, save, reopen, generate and export). Check the SHA before installing.',
      file.platform === 'windows' ? 'Unsigned NSIS. SmartScreen may require More info → Run anyway.'
        : 'Developer ID signed, without notarization. Check System Settings → Privacy & Security → Open Anyway.',
    ].join('\n\n');
    get(previous ? `issues/comments/${previous.id}` : `issues/${number}/comments`,
      '--method', previous ? 'PATCH' : 'POST', '-f', `body=${body}`);
  }
}

if (import.meta.main) {
  const env = process.env;
  if (process.argv[2] === 'plan') {
    const request = plan(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, 'utf8')), env);
    if (request) appendFileSync(env.GITHUB_OUTPUT!,
      `id=${request.id}\nsha=${request.sha}\nplatforms=${JSON.stringify(request.platforms)}\n`);
  } else if (process.argv[2] === 'comment') {
    comment(Number(env.PREVIEW_ID!.slice(3)), env.PREVIEW_SHA!, env.GITHUB_RUN_ID!, JSON.parse(env.PLATFORMS!));
  }
}
