import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { channelOf, inspectRelease, plan, prunePlan, readChecksums, sha256, sums, verify, type Manifest } from './manifest.ts';
import { downloadPublic } from './r2.ts';

type Published = Parameters<typeof plan>[0];
export type Release = Omit<Published, 'assets'> & {
  id: number;
  immutable: boolean;
  body: string | null;
  assets: (Published['assets'][number] & { id: number })[];
};

// The caller has downloaded the remaining GitHub assets. A replacement always
// supplies a fresh complete set, so only fetch files absent from GitHub.
export async function completeRelease(release: Release, files: string, origin?: string, download = downloadPublic) {
  const github = inspectRelease(release, origin);
  const assets: Published['assets'] = [...release.assets];
  const names = new Set(assets.map(asset => asset.name));
  async function recover(name: string, digest?: string) {
    const path = join(files, name);
    await download(new URL(name, github.files[0].url), path);
    assets.push({ name, size: statSync(path).size, digest: 'sha256:' + (digest ?? await sha256(path)) });
  }

  if (!names.has(sums)) await recover(sums);
  else if ('sha256:' + await sha256(join(files, sums)) !== assets.find(asset => asset.name === sums)!.digest) {
    throw new Error('GitHub asset mismatch: SHA256SUMS.txt');
  }
  for (const [name, digest] of readChecksums(files)) {
    if (!names.has(name)) await recover(name, digest);
  }
  const manifest = plan({ ...release, assets }, origin);
  if (manifest.files.some(file => file.platform && !names.has(file.name))) {
    throw new Error('Missing installer on GitHub');
  }
  await verify(manifest, files);
  return manifest;
}

export function installerNotes(body: string | null, manifest: Manifest) {
  const checksums = manifest.files.filter(f => f.platform).sort((a, b) => a.name.localeCompare(b.name))
    .map(f => f.sha256 + '  ' + f.name).join('\n');
  // Also update the hand-written checksum blocks in older bilingual notes.
  const section = /^(#{1,6} SHA-256)[ \t]*\n+```(?:text)?\n(?:[a-f0-9]{64} [ *][\w.-]+\n)+```[ \t]*$/gim;
  const notes = (body ?? '').replaceAll('\r\n', '\n');
  const block = '```text\n' + checksums + '\n```';
  if (notes.match(section)) return notes.replace(section, (_, heading) => heading + '\n\n' + block);
  return [notes.trimEnd(), '## SHA-256\n\n' + block].filter(Boolean).join('\n\n');
}

function api(path: string, method = 'GET', body?: string) {
  const args = ['api', 'repos/nexu-io/opendesign-tv/releases/' + path, '-X', method];
  if (body !== undefined) args.push('--input', '-');
  return execFileSync('gh', args, { encoding: 'utf8', input: body });
}

export function pruneRelease(before: Release, manifest: Manifest, request = api) {
  const path = String(before.id);
  const current: Release = JSON.parse(request(path));
  if (current.id !== before.id || current.draft || current.immutable || current.tag_name !== manifest.tag ||
      channelOf(current) !== manifest.channel || current.assets.length !== before.assets.length ||
      current.assets.some(a => !before.assets.some(b => a.id === b.id && a.name === b.name &&
        a.digest === b.digest && a.size === b.size))) {
    throw new Error('Release changed or immutable after sync, refusing to prune');
  }
  const body = installerNotes(current.body, manifest);
  if (body !== (current.body ?? '').replaceAll('\r\n', '\n')) {
    request(path, 'PATCH', JSON.stringify({ body }));
  }
  for (const asset of prunePlan(current.assets)) {
    request('assets/' + asset.id, 'DELETE');
    console.log('Deleted ' + asset.name);
  }
}
