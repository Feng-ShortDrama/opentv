import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assemble } from './assemble.ts';
import { prunePlan, sums, versionOf } from './manifest.ts';

type Run = {
  id: number; path: string; event: string; status: string; conclusion: string;
  head_sha: string; head_repository: { full_name: string };
};

export function candidateCommit(run: Run, repo: string, id: string) {
  if (String(run.id) !== id || run.head_repository.full_name !== repo ||
      run.path !== '.github/workflows/desktop-candidate.yml' || run.event !== 'workflow_dispatch' ||
      run.status !== 'completed' || run.conclusion !== 'success' || !/^[0-9a-f]{40}$/.test(run.head_sha)) {
    throw new Error('Expected a successful Desktop candidates run in this repository');
  }
  return run.head_sha;
}

if (import.meta.main) {
  const env = process.env;
  const repo = env.GITHUB_REPOSITORY!;
  const id = env.CANDIDATE_RUN_ID!;
  const tag = env.RELEASE_TAG!;
  const version = versionOf(tag);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Invalid candidate run ID');
  const api = (path: string) => execFileSync('gh', ['api', `repos/${repo}/${path}`], { encoding: 'utf8' });
  const sha = candidateCommit(JSON.parse(api(`actions/runs/${id}`)), repo, id);
  const pkg = JSON.parse(api(`contents/desktop/package.json?ref=${sha}`));
  if (JSON.parse(Buffer.from(pkg.content, 'base64').toString()).version !== version) {
    throw new Error(`Desktop version at ${sha} does not match ${tag}`);
  }

  const temp = env.RUNNER_TEMP!;
  const source = join(temp, 'candidates');
  const output = join(temp, 'assets');
  if (env.NOTES_PATH) {
    // Read only a blob from the checked-out revision, never a runner file or a symlink target.
    const notes = execFileSync('git', ['cat-file', 'blob', `HEAD:${env.NOTES_PATH}`]);
    writeFileSync(join(temp, 'notes.md'), notes);
  }
  execFileSync('gh', ['run', 'download', id, '--repo', repo, '--dir', source], { stdio: 'inherit' });
  await assemble(source, output, { tag, prerelease: env.PRERELEASE === 'true', dryRun: env.DRY_RUN === 'true' });
  const checksums = readFileSync(join(output, sums), 'utf8');
  const cleanup = prunePlan(readdirSync(output, { withFileTypes: true }));
  const summary = [`### ${tag} from candidate ${id} at ${sha}`, '', '```', checksums.trim(), '```', '',
    '### After successful R2 sync with GitHub cleanup enabled', '',
    ...cleanup.map(file => '- Delete ' + file.name), ''].join('\n');
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `sha=${sha}\n`);
}
