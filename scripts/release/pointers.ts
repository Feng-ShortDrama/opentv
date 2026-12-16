import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { channelObjects, compareVersions } from './channel.ts';
import { plan, readChecksums, sha256, sums, versionOf, type Manifest } from './manifest.ts';
import { downloadPublic, writePointers, type Store } from './r2.ts';

type Options = {
  channel: string;
  tag?: string;
  rollbackTo?: string;
  feedsOnly: boolean;
  percentage?: number;
  origin?: string;
};

export async function updatePointers(dir: string, options: Options, store?: Store) {
  const { channel, tag, rollbackTo, feedsOnly, percentage, origin = 'https://releases.open-design.ai' } = options;
  if (channel !== 'stable' && channel !== 'test') throw new Error('Invalid pointer channel');
  if (feedsOnly ? !tag || rollbackTo : !rollbackTo || tag || percentage !== undefined) {
    throw new Error('Use feeds_only with tag, or rollback_to alone');
  }
  const version = versionOf((feedsOnly ? tag : rollbackTo)!);
  const root = `opentv/desktop/${channel}`;
  const files = join(dir, 'files');
  mkdirSync(files, { recursive: true });

  // A preview uses public reads only. The publish job reads directly from R2
  // and requires the ETag of the channel manifest before changing pointers.
  async function download(key: string, path: string) {
    if (store) {
      const etag = store.get(key, path);
      if (!etag) throw new Error(`Missing R2 object: ${key}`);
      return etag;
    }
    await downloadPublic(new URL('/' + key, origin), path);
  }

  const currentPath = join(dir, 'current.json');
  const etag = await download(root + '/latest.json', currentPath);
  const current: Manifest = JSON.parse(readFileSync(currentPath, 'utf8'));
  if (current.channel !== channel || typeof current.version !== 'string') throw new Error('Invalid channel manifest');
  const prefix = `${root}/${version}/`;
  const feedNames = ['latest-mac.yml', 'latest.yml'];
  let manifest: Manifest;
  if (feedsOnly) {
    if (current.version !== version) throw new Error('Only the current R2 version can change rollout percentage');
    manifest = current;
    const sumsPath = join(files, sums);
    await download(prefix + sums, sumsPath);
    if (await sha256(sumsPath) !== current.files.find(file => file.name === sums)?.sha256) {
      throw new Error('Current manifest does not match SHA256SUMS.txt');
    }
    const digests = readChecksums(files);
    for (const name of feedNames) {
      const path = join(files, name);
      await download(prefix + name, path);
      if (await sha256(path) !== digests.get(name) || digests.get(name) !== current.files.find(file => file.name === name)?.sha256) {
        throw new Error(`Current manifest does not match ${name}`);
      }
    }
  } else {
    if (compareVersions(version, current.version) > 0) throw new Error('Rollback cannot promote a newer version');
    const sumsPath = join(files, sums);
    await download(prefix + sums, sumsPath);
    const digests = readChecksums(files);
    if (!feedNames.every(name => digests.has(name))) throw new Error('Rollback requires both updater feeds');
    const assets = [{ name: sums, size: statSync(sumsPath).size, digest: 'sha256:' + await sha256(sumsPath) }];
    for (const [name, digest] of digests) {
      const path = join(files, name);
      await download(prefix + name, path);
      if (await sha256(path) !== digest) throw new Error(`Rollback checksum mismatch: ${name}`);
      assets.push({ name, size: statSync(path).size, digest: 'sha256:' + digest });
    }
    // Historical directories have no latest.json snapshot. Use the builder's
    // release date when the original channel manifest is no longer current.
    const mac = parse(readFileSync(join(files, 'latest-mac.yml'), 'utf8'), { maxAliasCount: 0 });
    manifest = plan({
      tag_name: 'v' + version, prerelease: channel === 'test', draft: false, assets,
      published_at: current.version === version ? current.publishedAt : mac.releaseDate,
    }, origin);
    if (manifest.channel !== channel) throw new Error('Rollback channel mismatch');
    for (const file of manifest.files) {
      if (file.name.endsWith('.dmg') || file.name.endsWith('.exe')) {
        const payload = file.name.replace(/\.dmg$/, '.zip');
        if (!digests.has(payload) || !digests.has(payload + '.blockmap')) throw new Error(`Incomplete updater payload: ${payload}`);
      }
      if (store) await store.check(file.url, file.size);
    }
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
  }

  const objects = channelObjects(manifest, files, percentage);
  if (objects.feeds.length !== 2) throw new Error('Expected both updater feeds');
  for (const feed of objects.feeds) {
    const yaml = parse(readFileSync(join(files, feed.name), 'utf8'), { maxAliasCount: 0 });
    if (yaml.version !== version) throw new Error(`Version mismatch in ${feed.name}`);
    if (feedsOnly) continue;
    const payloads = manifest.files.filter(file => feed.name === 'latest.yml'
      ? file.platform === 'win-x64' : file.name.endsWith('.zip'));
    for (const payload of payloads) {
      const entry = yaml.files.find((item: { url: string }) => item.url === payload.name);
      const hash = createHash('sha512');
      for await (const chunk of createReadStream(join(files, payload.name))) hash.update(chunk);
      if (entry?.size !== payload.size || entry.sha512 !== hash.digest('base64')) {
        throw new Error(`Updater payload mismatch: ${payload.name}`);
      }
    }
    if (!payloads.some(file => file.name === yaml.path) ||
        yaml.files.find((item: { url: string }) => item.url === yaml.path)?.sha512 !== yaml.sha512) {
      throw new Error(`Invalid primary payload in ${feed.name}`);
    }
  }
  if (store) writePointers(manifest, objects, dir, store, etag, feedsOnly ? 'feeds' : 'rollback');
  return { manifest, objects, previous: current.version };
}
