import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { channelObjects } from './channel.ts';
import { plan, sha256, sums, verify, versionOf } from './manifest.ts';

type Published = Parameters<typeof plan>[0];
type Release = Omit<Published, 'assets'> & {
  id: number;
  immutable: boolean;
  body: string | null;
  assets: (Published['assets'][number] & { id: number })[];
};

type Replacement = {
  repo: string;
  tag: string;
  sha: string;
  dir: string;
  notes?: string;
  dryRun: boolean;
};

function github(args: string[], input?: string) {
  return execFileSync('gh', args, { encoding: 'utf8', input, maxBuffer: 8 * 1024 * 1024 });
}

export async function replaceLatest({ repo, tag, sha, dir, notes, dryRun }: Replacement, gh = github) {
  versionOf(tag);
  if (tag.includes('-') || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Expected a stable tag and candidate SHA');
  const api = (path: string) => `repos/${repo}/${path}`;
  const get = (path: string) => JSON.parse(gh(['api', api(path)]));
  const patch = (path: string, fields: object) =>
    gh(['api', api(path), '-X', 'PATCH', '--input', '-'], JSON.stringify(fields));
  const ref = () => get(`git/ref/tags/${tag}`).object.sha;
  const release: Release = get('releases/latest');
  if (release.tag_name !== tag || release.draft || release.prerelease || release.immutable || !release.published_at) {
    throw new Error(`Replacement requires ${tag} to be the published, mutable Latest release`);
  }
  const original = ref();
  const endpoint = `releases/${release.id}`;
  const names = readdirSync(dir).sort();
  const assets = await Promise.all(names.map(async name => {
    const path = join(dir, name);
    return { name, size: statSync(path).size, digest: 'sha256:' + await sha256(path) };
  }));
  // Apply the sync checks to the complete staged directory before any mutation.
  const manifest = plan({ ...release, assets });
  await verify(manifest, dir);
  channelObjects(manifest, dir);

  const metadata = (name: string) => name === sums || name.endsWith('.yml');
  const old = [...release.assets].sort((a, b) => Number(metadata(b.name)) - Number(metadata(a.name)));
  console.log(`Latest release ${release.id}: ${tag} ${original} -> ${sha}. Notes: ${notes === undefined ? 'preserve' : 'replace'}.`);
  console.log('Delete:', old.map(asset => asset.name));
  console.log('Upload:', names);
  if (dryRun !== false) {
    console.log('Dry run complete. No changes made.');
    return;
  }

  // GitHub has no atomic release swap. Withdraw the old feeds first and restore feeds last.
  let step = 'force-update tag';
  try {
    patch(`git/refs/tags/${tag}`, { sha, force: true });
    if (ref() !== sha) throw new Error('Tag update did not take effect');
    console.log(`Tag ${tag} now points to ${sha}`);
    for (const asset of old) {
      step = `delete ${asset.name} (asset ${asset.id})`;
      gh(['api', api(`releases/assets/${asset.id}`), '-X', 'DELETE']);
      console.log(`Deleted ${asset.name}`);
    }
    for (const isMetadata of [false, true]) {
      const group = names.filter(name => metadata(name) === isMetadata);
      step = `upload ${group.join(', ')}`;
      gh(['release', 'upload', tag, '--repo', repo, ...group.map(name => join(dir, name))]);
      console.log('Uploaded:', group);
    }

    step = 'verify uploaded assets';
    const uploaded: Release = get('releases/latest');
    if (uploaded.id !== release.id || uploaded.tag_name !== tag || ref() !== sha) {
      throw new Error('Latest release or tag changed during replacement');
    }
    if (uploaded.assets.length !== names.length) throw new Error('Unexpected asset count');
    await verify(plan(uploaded), dir);
    step = 'update release metadata';
    patch(endpoint, { target_commitish: sha, make_latest: 'true', ...(notes === undefined ? {} : { body: notes }) });
    step = 'verify published release';
    const latest: Release = get('releases/latest');
    const expectedBody = notes ?? release.body ?? '';
    if (latest.id !== release.id || latest.tag_name !== tag || latest.draft || latest.prerelease || ref() !== sha ||
        (latest.body ?? '').replaceAll('\r\n', '\n') !== expectedBody.replaceAll('\r\n', '\n')) {
      throw new Error('Unexpected final release, tag or notes');
    }
    console.log(`Verified ${names.length} assets on Latest release ${release.id}. Run release-sync.yml manually for ${tag}.`);
  } catch (error) {
    console.error(`Replacement failed during ${step}. Original tag SHA: ${original}. No automatic rollback. Do not sync yet.`);
    try {
      console.error(`Current tag SHA: ${ref()}`);
    } catch {
      console.error(`Could not read the current tag. Inspect refs/tags/${tag}.`);
    }
    try {
      const current: Release = get(endpoint);
      console.error('Current release:', {
        id: current.id, draft: current.draft, published: current.published_at,
        notesChanged: current.body !== release.body, remaining: current.assets.map(asset => asset.name),
        missingOrMismatched: assets.filter(file => !current.assets.some(a =>
          a.name === file.name && a.size === file.size && a.digest === file.digest)).map(file => file.name),
      });
    } catch {
      console.error(`Could not refresh all state. Inspect ${tag} and release ${release.id} before retrying.`);
    }
    throw error;
  }
}

if (import.meta.main) {
  const env = process.env;
  if (env.PRERELEASE !== 'false') throw new Error('A prerelease cannot be Latest');
  const temp = env.RUNNER_TEMP!;
  await replaceLatest({
    repo: env.GITHUB_REPOSITORY!, tag: env.RELEASE_TAG!, sha: env.CANDIDATE_SHA!, dir: join(temp, 'assets'),
    notes: env.NOTES_PATH ? readFileSync(join(temp, 'notes.md'), 'utf8') : undefined,
    dryRun: env.DRY_RUN !== 'false',
  });
}
