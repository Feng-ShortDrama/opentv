import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveGitHubRepository } from '../../shared/brand.ts';
import { partial, rollout } from './channel.ts';
import { assemble } from './assemble.ts';
import { sha256, sums, versionOf } from './manifest.ts';
import { compareVersions } from '../../shared/desktop-version.ts';
import { installerKey } from './installer-key.ts';
import type { Release } from './github.ts';
import { driverError, driverStep, requireUpgradeDriver } from './check-upgrade-driver.ts';
import { checkNotes, githubApi, releaseNotes } from './draft-notes.ts';

type Run = {
  id: number; run_attempt?: number; path: string; event: string; status: string; conclusion: string;
  head_branch?: string; display_title?: string; updated_at?: string; head_sha: string; head_repository: { full_name: string };
};

export function candidateCommit(run: Run, repo: string, id: string) {
  if (String(run.id) !== id || run.head_repository.full_name !== repo ||
      run.path !== '.github/workflows/desktop-candidate.yml' || run.event !== 'workflow_dispatch' ||
      run.status !== 'completed' || run.conclusion !== 'success' || !/^[0-9a-f]{40}$/.test(run.head_sha)) {
    throw new Error('Expected a successful Desktop candidates run in this repository');
  }
  return run.head_sha;
}

type Job = { conclusion: string; steps: { name: string; conclusion: string }[] };

export function checkPublication(run: Run, jobs: Job[], workflowRef: string, dryRun: boolean, prerelease = false) {
  if ((!dryRun && workflowRef !== 'refs/heads/main') || run.head_branch !== 'main') {
    throw new Error('CI publication requires a main candidate and must run from main');
  }
  // A successful candidate alone can be unsigned or skip notarization.
  const count = (...names: string[]) => jobs.filter(job => job.conclusion === 'success' &&
    names.every(name => job.steps.some(step => step.name === name && step.conclusion === 'success'))).length;
  const mac = 'Sign and notarize macOS app and DMG';
  const windows = 'Verify NSIS installer and every installed Windows executable and DLL';
  if (count(mac) !== 2 || count(windows) !== 1) {
    throw new Error('CI publication requires both notarized Macs and verified Windows signing');
  }
  if (!dryRun && (count(mac, 'Smoke test the packaged macOS UI') !== 2 ||
      count(windows, 'Smoke test the installed Windows UI') !== 1)) {
    throw new Error('Publication requires successful UI smoke tests on both notarized Macs and signed Windows');
  }
  if (!prerelease && !dryRun) {
    const packages = jobs.filter(job => job.steps.some(step =>
      step.name === 'Upload candidates and update metadata' && step.conclusion === 'success'));
    if (packages.length < 3 || packages.some(job =>
      ['Attest desktop build provenance', 'Attest desktop SBOM'].some(name =>
        !job.steps.some(step => step.name === name && step.conclusion === 'success')))) {
      throw new Error('Stable publication requires build provenance and SBOM attestations on every platform');
    }
  }
}

type Api = (path: string) => string;

function releaseApi(repo: string): Api {
  return path => execFileSync('gh', ['api', `repos/${repo}/${path}`], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

function checkReleaseEvidence(candidate: Run, stage: 'prerelease' | 'stable' | 'promotion', api: Api) {
  const sha = candidate.head_sha;
  const requireJobs = (workflow: string, event: 'push' | 'workflow_dispatch', label: string, title?: string) => {
    // A dispatch runs at the current main tip. Its validated candidate run ID
    // identifies the exact artifacts, even if main advanced during the build.
    const query = `event=${event}&branch=main&per_page=100` + (event === 'push' ? `&head_sha=${sha}` : '');
    let latest: Run | undefined;
    for (let page = 1; ; page++) {
      const result: { workflow_runs: Run[]; total_count: number } =
        JSON.parse(api(`actions/workflows/${workflow}/runs?${query}&page=${page}`));
      // Select before checking success so an older green run cannot mask a failed rerun.
      latest = result.workflow_runs.find(run => !title || run.display_title === title);
      if (latest || result.workflow_runs.length < 100 || page * 100 >= result.total_count) break;
    }
    if (latest?.status !== 'completed' || latest.conclusion !== 'success' || (event === 'push' && latest.head_sha !== sha) ||
        latest.head_branch !== 'main' || latest.head_repository?.full_name !== candidate.head_repository.full_name ||
        latest.path !== `.github/workflows/${workflow}` || latest.event !== event) {
      throw new Error(`${label} must pass on main for candidate commit ${sha}`);
    }
    const jobs: (Job & { name: string; started_at: string })[] =
      JSON.parse(api(`actions/runs/${latest.id}/jobs?per_page=100`)).jobs;
    console.log(`Checking ${label} in run ${latest.id} at ${latest.head_sha} for candidate commit ${sha}`);
    return jobs;
  };
  if (stage !== 'promotion') {
    const ci = requireJobs('ci.yml', 'push', 'OpenTV checks');
    if (!ci.some(job => job.name === 'OpenTV checks' && job.conclusion === 'success')) {
      throw new Error(`OpenTV checks must pass on ${sha}`);
    }
    if (stage === 'prerelease') return;
    requireUpgradeDriver();
  }
  const label = `Desktop upgrade for candidate ${candidate.id}`;
  const upgrades = requireJobs('desktop-install-check.yml', 'workflow_dispatch', label,
    `Desktop install check · ${candidate.id}`);
  const { id: baseline, assets } = JSON.parse(api('releases/latest'));
  if (!Number.isSafeInteger(baseline) || baseline < 1) throw new Error('Invalid latest stable release ID');
  // A rebuilt candidate keeps its run ID. Both platforms must have tested the new build.
  // An Intel rehearsal can supplement, but cannot replace, the arm64 check.
  const checks = upgrades.filter(job => job.name.startsWith('Verify '));
  const key = installerKey(assets, Math.min(...checks.map(job => Date.parse(job.started_at))));
  if (checks.some(job => !job.steps.some(step => step.name === driverStep && step.conclusion === 'success'))) {
    throw new Error(driverError);
  }
  if (!checks.some(job => job.name.startsWith('Verify windows-')) ||
      !checks.some(job => job.name.startsWith('Verify macos-') && !job.name.includes('-intel ')) ||
      !checks.every(job => job.name.endsWith(` from release ${baseline} ${key}`) && job.conclusion === 'success' &&
        Date.parse(job.started_at) >= Date.parse(candidate.updated_at ?? '') &&
        job.steps.some(step => step.name === 'Check installation or real upgrade' && step.conclusion === 'success'))) {
    throw new Error(`${label} must pass on Windows and macOS from release ${baseline} after the latest build at ${sha}. Rerun Desktop install check.`);
  }
  return baseline;
}

// The release body survives manual publication and staged promotion without
// adding an asset to the installed updater's checksummed file set.
const marker = '<!-- opentv-upgrade ';
const evidenceHash = (record: string) => createHash('sha256').update(record).digest('hex');
type Promotion = { channel: string; version: string; tag: string; revokedVersions?: string[]; files: { name: string; sha256: string }[] };

// latest.json is committed before aliases. A retry is still a promotion
// until the same release has also become GitHub Latest.
export function pendingPromotion(manifest: Promotion, releaseId: number, repo: string, api = releaseApi(repo)) {
  if (manifest.channel !== 'stable' || compareVersions(manifest.version, '0.1.4') < 0) return false;
  const latest: Release = JSON.parse(api('releases/latest'));
  if (latest.id === releaseId) return false;
  // An interrupted rollback already revoked the newer release in latest.json.
  // Its retry restores aliases and cannot rehearse an upgrade to a lower version.
  const previous = versionOf(latest.tag_name);
  return !(manifest.revokedVersions?.includes(previous) && compareVersions(previous, manifest.version) > 0);
}

export function checkPromotion(manifest: Promotion, releaseId: number, repo: string, api = releaseApi(repo), promoting = true) {
  if (manifest.channel !== 'stable' || compareVersions(manifest.version, '0.1.4') < 0) return;
  // A staged rollout or a long upload can outlive a change on GitHub.
  const release: Release = JSON.parse(api(`releases/${releaseId}`));
  if (release.id !== releaseId || release.tag_name !== manifest.tag || release.draft || release.prerelease ||
      release.assets.length !== manifest.files.length || !manifest.files.every(file =>
        release.assets.some(asset => asset.name === file.name && asset.digest === 'sha256:' + file.sha256))) {
    throw new Error('Published GitHub assets no longer match the verified release manifest');
  }
  const parts = release.body?.split(marker);
  const match = parts?.length === 2 &&
    /^candidate=([1-9]\d*) attempt=([1-9]\d*) baseline=([1-9]\d*) sha=([a-f0-9]{40}) sums=([a-f0-9]{64}) draft=([1-9]\d*) -->/.exec(parts[1]);
  if (!match) throw new Error('Missing or invalid stable upgrade evidence in release notes');
  const [record, id, attempt, baseline, sha, digest, draftId] = match;
  // Release notes and assets are editable. Only trust a matching record from
  // the main draft workflow, which can still be running its reusable sync job.
  const draft: Run = JSON.parse(api(`actions/runs/${draftId}`));
  const proof = 'upgrade-' + evidenceHash(marker + record) + '-';
  const { artifacts }: { artifacts: { name: string; expired: boolean }[] } =
    JSON.parse(api(`actions/runs/${draftId}/artifacts?per_page=100`));
  if (String(draft.id) !== draftId || draft.head_repository.full_name !== repo || draft.head_branch !== 'main' ||
      draft.event !== 'workflow_dispatch' || draft.path !== '.github/workflows/desktop-release.yml' ||
      !artifacts.some(file => !file.expired && file.name.startsWith(proof))) {
    throw new Error('Missing, expired or mismatched upgrade evidence from the main draft workflow');
  }
  const run: Run = JSON.parse(api(`actions/runs/${id}`));
  if (candidateCommit(run, repo, id) !== sha || run.head_branch !== 'main' || String(run.run_attempt) !== attempt ||
      manifest.files.find(file => file.name === sums)?.sha256 !== digest ||
      JSON.parse(api(`git/ref/tags/${manifest.tag}`)).object.sha !== sha) {
    throw new Error('Upgrade evidence does not match the candidate build, tag or checksums');
  }
  if (!promoting) return;
  // A new successful rehearsal against the new Latest can unblock an existing draft.
  console.log(`Rechecking candidate ${id} from draft baseline ${baseline} against GitHub Latest`);
  checkReleaseEvidence(run, 'promotion', api);
}

if (import.meta.main) {
  const env = process.env;
  const percentage = rollout(env.STAGING_PERCENTAGE, env.MAC_PERCENTAGE, env.WINDOWS_PERCENTAGE);
  if (partial(percentage) && env.PUBLISH_AND_SYNC !== 'true') throw new Error('Staging requires publish_and_sync');
  // Fail before any API call when stable publication has no notes at all.
  if (!env.NOTES_PATH) checkNotes(undefined, { publish: env.PUBLISH_AND_SYNC === 'true', prerelease: env.PRERELEASE === 'true' });
  const repo = resolveGitHubRepository(env);
  const id = env.CANDIDATE_RUN_ID!;
  const tag = env.RELEASE_TAG!;
  const version = versionOf(tag);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid candidate run ID');
  const api = releaseApi(repo);
  let baseline: number | undefined;
  const run: Run = JSON.parse(api(`actions/runs/${id}`));
  const sha = candidateCommit(run, repo, id);
  if (env.PRERELEASE !== 'true' || env.PUBLISH_AND_SYNC === 'true') {
    const { jobs } = JSON.parse(api(`actions/runs/${id}/jobs?per_page=100`));
    const dryRun = env.DRY_RUN === 'true';
    const prerelease = env.PRERELEASE === 'true';
    checkPublication(run, jobs, env.GITHUB_REF!, dryRun, prerelease);
    if (!dryRun) baseline = checkReleaseEvidence(run, prerelease ? 'prerelease' : 'stable', api);
  }
  const pkg = JSON.parse(api(`contents/desktop/package.json?ref=${sha}`));
  if (JSON.parse(Buffer.from(pkg.content, 'base64').toString()).version !== version) {
    throw new Error(`Desktop version at ${sha} does not match ${tag}`);
  }

  const temp = env.RUNNER_TEMP!;
  const source = join(temp, 'candidates');
  const output = join(temp, 'assets');
  const notes = releaseNotes({
    notesPath: env.NOTES_PATH || undefined, publish: env.PUBLISH_AND_SYNC === 'true',
    prerelease: env.PRERELEASE === 'true', tag, sha,
  }, {
    // Read only a blob from the checked-out revision, never a runner file or a symlink target.
    readBlob: path => execFileSync('git', ['cat-file', 'blob', `HEAD:${path}`], { encoding: 'utf8' }),
    api: githubApi(repo),
    warn: message => console.log(`::warning::${message}`),
  });
  if (baseline && notes?.includes(marker)) throw new Error('Reserved upgrade evidence marker in notes');
  if (notes !== undefined) writeFileSync(join(temp, 'notes.md'), notes);
  execFileSync('gh', ['run', 'download', id, '--repo', repo, '--dir', source], { stdio: 'inherit' });
  await assemble(source, output, { tag, prerelease: env.PRERELEASE === 'true', dryRun: env.DRY_RUN === 'true' });
  const checksums = readFileSync(join(output, sums), 'utf8');
  if (baseline) {
    if (!run.run_attempt || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) throw new Error('Invalid candidate attempt');
    const digest = await sha256(join(output, sums));
    if (!/^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? '')) throw new Error('Invalid draft run ID');
    const record = `${marker}candidate=${id} attempt=${run.run_attempt} baseline=${baseline} sha=${sha} sums=${digest} draft=${env.GITHUB_RUN_ID} -->`;
    appendFileSync(join(temp, 'notes.md'), `\n\n${record}\n`);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `evidence=${evidenceHash(record)}\n`);
  }
  const summary = [`### ${tag} from candidate ${id} at ${sha}`, '', '```', checksums.trim(), '```', '',
    'Keep all GitHub assets for installed clients.', ''].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `sha=${sha}\n`);
}
