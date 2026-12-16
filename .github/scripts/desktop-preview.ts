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
  number: number; state: string; updated_at: string;
  base: { ref: string }; head: { sha: string; repo: { full_name: string } | null };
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

export function plan(event: Event, env: NodeJS.ProcessEnv, get = api) {
  if (env.GITHUB_REPOSITORY !== repo) return;
  if (env.GITHUB_EVENT_NAME === 'schedule') {
    if (env.GITHUB_REF !== 'refs/heads/main') return;
    return { id: 'nightly', sha: env.GITHUB_SHA, platforms: Object.keys(platforms) };
  }
  const label = env.GITHUB_EVENT_NAME === 'pull_request_target';
  const target = label ? /^preview:(mac|win|all)$/.exec(event.label?.name ?? '')?.[1]
    : /^\/pack (mac|win|all)(?: test)?$/.exec(event.comment?.body.trim() ?? '')?.[1];
  const number = label ? event.pull_request?.number : event.issue?.number;
  if (!target || !number || (!label && (env.GITHUB_EVENT_NAME !== 'issue_comment' ||
      !event.issue?.pull_request || event.comment?.user.login !== env.GITHUB_ACTOR))) return;
  const pr: Pull = get(`pulls/${number}`);
  if (!trusted(pr, label ? event.pull_request!.head.sha : pr.head.sha)) return;
  // Do not grant an old comment to a newer revision, including on a re-run.
  if (!label && !(Date.parse(pr.updated_at) <= Date.parse(event.comment!.created_at))) return;
  for (const actor of new Set([env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR])) {
    if (!actor || !['write', 'maintain', 'admin'].includes(
      get(`collaborators/${encodeURIComponent(actor)}/permission`).permission)) return;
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
