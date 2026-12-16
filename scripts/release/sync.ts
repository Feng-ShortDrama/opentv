import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCard, send } from './feishu-release-card.ts';
import { plan, verify, versionOf, type Manifest } from './manifest.ts';
import { latestKey, publish, r2Store } from './r2.ts';

const env = process.env;
const dir = join(env.RUNNER_TEMP!, 'opentv-release');
const files = join(dir, 'files');
const latest = join(dir, 'latest.json');
const card = join(dir, 'card.json');
const dryRun = env.DRY_RUN !== 'false';

function summary(message: string) {
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n\n');
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

switch (process.argv[2]) {
  case 'prepare': {
    const tag = env.RELEASE_TAG!;
    versionOf(tag);
    const repo = 'nexu-io/opendesign-tv';
    const release = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/releases/tags/${tag}`], { encoding: 'utf8' }));
    if (release.tag_name !== tag) throw new Error('Release tag mismatch');
    const manifest = plan(release, env.PUBLIC_ORIGIN || undefined);
    execFileSync('gh', ['release', 'download', tag, '--repo', repo, '--dir', files], { stdio: 'inherit' });
    await verify(manifest, files);
    writeFileSync(latest, json(manifest));
    summary(`### Verified ${tag} · R2 plan\n\n${manifest.files.map(f => `- ${f.url} (${f.size} bytes)`).join('\n')}\n- ${latestKey(manifest)} after public HEAD checks`);
    if (dryRun) summary('Dry run — R2 writes and Feishu delivery skipped.');
    break;
  }
  case 'upload': {
    if (dryRun) throw new Error('Upload disabled in dry run');
    const { BUCKET, ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = env;
    if (!BUCKET || !ENDPOINT || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
      summary('R2 skipped — missing CLOUDFLARE_R2_RELEASES_AK/SK credentials or CLOUDFLARE_R2_RELEASES_BUCKET/URL configuration. Using GitHub downloads.');
      break;
    }
    const status = await publish(JSON.parse(readFileSync(latest, 'utf8')), dir, r2Store(BUCKET, ENDPOINT));
    summary(`R2 synchronized. ${status}.`);
    appendFileSync(env.GITHUB_OUTPUT!, 'synced=true\n');
    break;
  }
  case 'card': {
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const payload = json(buildCard(manifest, env.SYNCED === 'true'));
    writeFileSync(card, payload);
    summary('### Feishu card\n\n```json\n' + payload + '```');
    break;
  }
  case 'notify': {
    if (dryRun || env.NOTIFY_ENABLED !== 'true' || !env.WEBHOOK) {
      summary('Feishu delivery skipped — dry run, notifications disabled or webhook missing.');
      break;
    }
    await send(JSON.parse(readFileSync(card, 'utf8')), env.WEBHOOK, env.SIGNING_SECRET);
    summary('Feishu card sent.');
    break;
  }
  default: throw new Error('Expected prepare, upload, card or notify');
}
