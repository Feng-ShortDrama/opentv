import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { channelOf, platforms, releaseTag, versionOf, type Manifest } from './manifest.ts';

// Compare the release tag format accepted by versionOf, including numeric
// prerelease identifiers (test.10 follows test.9). Publication dates can
// change when a maintainer republishes an older version.
export function compareVersions(left: string, right: string) {
  const parts = (tag: string) => versionOf(tag).replace('-', '.').split('.');
  const a = parts(left);
  const b = parts(right);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    // A final version outranks prereleases. Otherwise a longer suffix wins.
    if (a[i] === undefined) return i === 3 ? 1 : -1;
    if (b[i] === undefined) return i === 3 ? -1 : 1;
    const numericA = /^\d+$/.test(a[i]);
    const numericB = /^\d+$/.test(b[i]);
    if (numericA !== numericB) return numericA ? -1 : 1;
    if (!numericA) return a[i] < b[i] ? -1 : 1;
    const diff = BigInt(a[i]) - BigInt(b[i]);
    if (diff !== 0n) return diff < 0n ? -1 : 1;
  }
  return 0;
}

export function isLatestRelease(manifest: Manifest, releases: { tag_name: string; prerelease: boolean; draft: boolean }[]) {
  return !releases.some(release => !release.draft && releaseTag.test(release.tag_name) &&
    channelOf(release) === manifest.channel && compareVersions(release.tag_name, manifest.version) > 0);
}

export function stagingPercentage(input = '') {
  if (!input) return undefined;
  if (!/^(?:[1-9]\d?|100)$/.test(input)) throw new Error('staging_percentage must be an integer from 1 to 100');
  return Number(input);
}

export function channelFeed(source: string, manifest: Manifest, percentage?: number) {
  const doc = parseDocument(source);
  const files = doc.get('files');
  if (doc.errors.length || !isSeq(files) || !files.items.length) throw new Error('Invalid updater YAML');
  if (doc.has('stagingPercentage')) throw new Error('Versioned updater feeds must not set stagingPercentage');
  const fields = [doc.get('path', true), ...files.items.map(item => isMap(item) && item.get('url', true))];
  // Insert into the original scalars so indentation, quoting, checksums and
  // release notes survive byte-for-byte, even for merged multi-arch feeds.
  const offsets = fields.map(field => {
    if (!isScalar(field) || !field.range || !manifest.files.some(f => f.name === field.value) ||
        !['PLAIN', 'QUOTE_SINGLE', 'QUOTE_DOUBLE'].includes(field.type ?? '')) {
      throw new Error('Updater path or url must name a verified release asset');
    }
    return field.range[0] + (field.type === 'PLAIN' ? 0 : 1);
  });
  for (const at of offsets.sort((a, b) => b - a)) {
    source = source.slice(0, at) + manifest.version + '/' + source.slice(at);
  }
  if (percentage !== undefined) {
    if (!isMap(doc.contents) || doc.contents.flow || !doc.contents.range) throw new Error('Expected a block updater feed');
    const at = doc.contents.range[0];
    return source.slice(0, at) + `stagingPercentage: ${stagingPercentage(String(percentage))}\n` + source.slice(at);
  }
  return source;
}

export function channelObjects(manifest: Manifest, files: string, percentage?: number) {
  const root = `opentv/desktop/${manifest.channel}`;
  const copies = platforms.flatMap(platform => {
    const file = manifest.files.find(f => f.platform === platform.id);
    if (!file) return [];
    const names = [`OpenDesign-TV${platform.suffix}`];
    // Older READMEs linked directly to these three unversioned stable downloads.
    if (manifest.channel === 'stable' && ['mac-arm64', 'mac-x64', 'win-x64'].includes(platform.id)) {
      names.push(`OpenTV${platform.suffix}`);
    }
    return names.map(name => ({
      source: new URL(file.url).pathname.slice(1),
      key: `${root}/latest/${name}`,
      headers: {
        contentType: 'application/octet-stream',
        cacheControl: 'max-age=300',
        contentDisposition: `attachment; filename="${file.name}"`,
      },
    }));
  });
  const feeds = ['latest-mac.yml', 'latest.yml'].flatMap(name => {
    if (!manifest.files.some(f => f.name === name)) {
      // Older test releases shipped installers only.
      if (manifest.channel === 'test') return [];
      throw new Error(`Missing updater feed: ${name}`);
    }
    return [{
      name, key: `${root}/${name}`,
      body: channelFeed(readFileSync(join(files, name), 'utf8'), manifest, percentage),
      headers: { contentType: 'application/yaml', cacheControl: 'no-cache' },
    }];
  });
  if (percentage !== undefined && feeds.length !== 2) throw new Error('Staged rollouts require both updater feeds');
  return { copies, feeds };
}
