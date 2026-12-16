import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { channelObjects, isLatestRelease, stagingPercentage } from './channel.ts';
import { buildCard, send } from './feishu-release-card.ts';
import { completeRelease, pruneRelease, type Release } from './github.ts';
import { inspectRelease, prunePlan, versionOf, type Manifest } from './manifest.ts';
import { updatePointers } from './pointers.ts';
import { latestKey, publish, r2Store } from './r2.ts';

const env = process.env;
const dir = join(env.RUNNER_TEMP!, 'opentv-release');
const files = join(dir, 'files');
const latest = join(dir, 'latest.json');
const snapshot = join(dir, 'github.json');
const prune = env.PRUNE_GITHUB === 'true';
const card = join(dir, 'card.json');
const dryRun = env.DRY_RUN !== 'false';
const replaceExisting = env.REPLACE_EXISTING === 'true';
const percentage = stagingPercentage(env.STAGING_PERCENTAGE);

function summary(message: string) {
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n\n');
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

function showPlan(manifest: Manifest, { copies, feeds }: ReturnType<typeof channelObjects>, feedsOnly: boolean) {
  if (!feedsOnly) {
    summary(`### After public HEAD checks\n\n- ${latestKey(manifest)}\n` +
      copies.map(c => `- Copy ${c.source} → ${c.key} (${c.headers.cacheControl}, ${c.headers.contentDisposition})`).join('\n'));
  }
  for (const feed of feeds) {
    summary(`#### ${feed.key} (${feed.headers.cacheControl})\n\n~~~yaml\n${feed.body}\n~~~`);
  }
}

switch (process.argv[2]) {
  case 'pointers': {
    const feedsOnly = env.FEEDS_ONLY === 'true';
    if (!dryRun && (!env.BUCKET || !env.ENDPOINT || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY)) {
      throw new Error('Missing R2 configuration for pointer change');
    }
    const { manifest, objects, previous } = await updatePointers(dir, {
      channel: env.POINTER_CHANNEL!, tag: env.RELEASE_TAG, rollbackTo: env.ROLLBACK_TO,
      origin: env.PUBLIC_ORIGIN || undefined, feedsOnly, percentage,
    }, dryRun ? undefined : r2Store(env.BUCKET!, env.ENDPOINT!));
    summary(`### ${dryRun ? 'Preview' : 'Updated'} ${manifest.channel} ${feedsOnly ? 'feeds' : 'rollback'} · ${previous} → ${manifest.version}`);
    showPlan(manifest, objects, feedsOnly);
    if (!feedsOnly) summary('Rollback prevents further upgrades. Already updated clients need a higher fixed version.');
    summary(dryRun ? 'Dry run — R2 writes and Feishu delivery skipped.' : 'Feishu delivery skipped.');
    break;
  }
  case 'prepare': {
    const tag = env.RELEASE_TAG!;
    versionOf(tag);
    const repo = 'nexu-io/opendesign-tv';
    const release: Release = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/releases/tags/${tag}`], { encoding: 'utf8' }));
    if (release.tag_name !== tag) throw new Error('Release tag mismatch');
    inspectRelease(release, env.PUBLIC_ORIGIN || undefined);
    execFileSync('gh', ['release', 'download', tag, '--repo', repo, '--dir', files], { stdio: 'inherit' });
    const manifest = await completeRelease(release, files, env.PUBLIC_ORIGIN || undefined);
    writeFileSync(snapshot, json(release));
    writeFileSync(latest, json(manifest));
    summary(`### Verified ${tag} · R2 plan\n\n${manifest.files.map(f => `- ${f.url} (${f.size} bytes)`).join('\n')}`);
    const recovered = manifest.files.filter(f => !release.assets.some(a => a.name === f.name));
    if (recovered.length) summary('Recovered from R2: ' + recovered.map(f => f.name).join(', '));
    const releases = execFileSync('gh', [
      'api', '--paginate', `repos/${repo}/releases?per_page=100`, '--jq', '.[] | {tag_name, prerelease, draft}',
    ], { encoding: 'utf8' });
    const latestRelease = isLatestRelease(manifest, releases.trim().split('\n').map(line => JSON.parse(line)));
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `latest_release=${latestRelease}\n`);
    if (latestRelease) {
      const { copies, feeds } = channelObjects(manifest, files, percentage);
      if (replaceExisting && !recovered.length) summary(`If R2 already lists ${manifest.version} as current, changed versioned objects will be replaced using their ETags.`);
      showPlan(manifest, { copies, feeds }, false);
    } else {
      summary('Skipping channel pointers because GitHub has a newer release.');
    }
    if (prune) {
      const deletions = prunePlan(release.assets);
      summary('### GitHub after successful R2 sync and public checks\n\nUpdate installer SHA-256 in release notes.\n\n' +
        (deletions.map(a => '- Delete ' + a.name).join('\n') || 'No assets to delete.'));
    } else {
      summary('GitHub cleanup and release note changes disabled.');
    }
    if (dryRun) summary('Dry run — GitHub changes, R2 writes and Feishu delivery skipped.');
    break;
  }
  case 'upload': {
    if (dryRun) throw new Error('Upload disabled in dry run');
    const { BUCKET, ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = env;
    if (!BUCKET || !ENDPOINT || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
      if (env.REQUIRE_SYNC === 'true') {
        throw new Error('Missing R2 configuration for automatic sync. Fix it and retry release-sync.yml for this tag.');
      }
      summary('R2 skipped — missing CLOUDFLARE_R2_RELEASES_AK/SK credentials or CLOUDFLARE_R2_RELEASES_BUCKET/URL configuration. Using GitHub downloads.');
      break;
    }
    if (!['true', 'false'].includes(env.LATEST_RELEASE ?? '')) throw new Error('Missing latest release check');
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const release: Release = JSON.parse(readFileSync(snapshot, 'utf8'));
    // A cached public response must never replace newer bytes in the bucket.
    const completeGithub = manifest.files.length === release.assets.length;
    const status = await publish(manifest, dir, r2Store(BUCKET, ENDPOINT), env.LATEST_RELEASE === 'true', percentage, replaceExisting && completeGithub);
    summary(`R2 synchronized. ${status}.`);
    appendFileSync(env.GITHUB_OUTPUT!, 'synced=true\n');
    break;
  }
  case 'prune': {
    if (dryRun || !prune || env.SYNCED !== 'true' || env.POINTERS_ONLY === 'true') {
      throw new Error('GitHub cleanup requires a successful full sync and enabled pruning');
    }
    pruneRelease(JSON.parse(readFileSync(snapshot, 'utf8')), JSON.parse(readFileSync(latest, 'utf8')));
    summary('GitHub installer checksums and assets are up to date.');
    break;
  }
  case 'card': {
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const release: Release = JSON.parse(readFileSync(snapshot, 'utf8'));
    const payload = json(buildCard(manifest, env.SYNCED === 'true', release.body));
    writeFileSync(card, payload);
    summary('### Feishu card\n\n```json\n' + payload + '```');
    break;
  }
  case 'notify': {
    if (dryRun || percentage !== undefined || env.POINTERS_ONLY === 'true' || env.NOTIFY_ENABLED !== 'true' || !env.WEBHOOK) {
      summary('Feishu delivery skipped — dry run, notifications disabled or webhook missing.');
      break;
    }
    // Keep private links out of the public preview artifact and job summary.
    const manifest: Manifest = JSON.parse(readFileSync(latest, 'utf8'));
    const release: Release = JSON.parse(readFileSync(snapshot, 'utf8'));
    await send(buildCard(manifest, env.SYNCED === 'true', release.body, env.OPENTV_MIRROR_URL), env.WEBHOOK, env.SIGNING_SECRET);
    summary('Feishu card sent.');
    break;
  }
  default: throw new Error('Expected pointers, prepare, upload, prune, card or notify');
}
