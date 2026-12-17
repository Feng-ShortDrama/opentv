import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface LockedPackage {
  name?: string;
  version: string;
  integrity?: string;
}

function lock(path: string) {
  return JSON.parse(readFileSync(path, 'utf8')) as { version: string; packages: Record<string, LockedPackage> };
}

// Build inputs, including dev tools and optional packages for other platforms.
// Keep private registry URLs and local filesystem paths out of the document.
export function desktopSbom(root: string, sources: string, platform: string) {
  const desktop = lock(join(root, 'desktop/package-lock.json'));
  const version: unknown = JSON.parse(readFileSync(join(root, 'desktop/package.json'), 'utf8')).version;
  if (typeof version !== 'string' || !version || version !== desktop.version || version !== desktop.packages['']?.version) {
    throw new Error('Desktop version mismatch between package.json and package-lock.json');
  }
  const npm = new Map<string, LockedPackage>();
  for (const { packages } of [lock(join(root, 'package-lock.json')), desktop]) {
    for (const [path, pkg] of Object.entries(packages)) {
      if (!path) continue;
      const name = pkg.name ?? path.split('node_modules/').at(-1)!;
      const purl = 'pkg:npm/' + name.replace(/^@/, '%40') + '@' + encodeURIComponent(pkg.version);
      const previous = npm.get(purl);
      if (previous?.integrity && pkg.integrity && previous.integrity !== pkg.integrity) {
        throw new Error('Conflicting integrity for ' + purl);
      }
      if (!previous || pkg.integrity) npm.set(purl, { ...pkg, name });
    }
  }
  const components = [...npm].map(([purl, { name, version, integrity }]) => ({
    type: 'library', name, version, purl, 'bom-ref': purl,
    hashes: integrity?.startsWith('sha512-')
      ? [{ alg: 'SHA-512', content: Buffer.from(integrity.slice(7), 'base64').toString('hex') }] : [],
  }));

  const required = new Set(['ffmpeg', 'openh264', 'zlib']);
  const mediaScript = readFileSync(join(root, 'desktop/scripts/media.sh'), 'utf8');
  const pins = new Map(Array.from(mediaScript.matchAll(/^fetch (\S+) ([a-f\d]{64}) /gm),
    ([, archive, digest]) => [archive, digest]));
  for (const line of sources.trim().split(/\r?\n/)) {
    const match = /^([a-f\d]{64})  (([\w-]+)-(\d+(?:\.\d+)+)\.tar\.(?:gz|xz))  https:\/\/\S+$/.exec(line);
    if (!match || !required.delete(match[3])) throw new Error('Unexpected media source');
    const [, content, archive, name, version] = match;
    if (pins.get(archive) !== content) throw new Error('Media source differs from build pin: ' + name);
    const purl = `pkg:generic/${name}@${version}`;
    components.push({ type: name === 'ffmpeg' ? 'application' : 'library', name, version, purl,
      'bom-ref': purl, hashes: [{ alg: 'SHA-256', content }] });
  }
  if (required.size) throw new Error('Missing media source: ' + [...required].join(', '));
  return {
    bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
    serialNumber: 'urn:uuid:' + randomUUID(),
    metadata: {
      lifecycles: [{ phase: 'build' }],
      component: { type: 'application', name: 'OpenDesign TV', version,
        properties: [{ name: 'opentv:platform', value: platform }] },
    },
    components,
  };
}

if (import.meta.main) {
  const platform = process.platform + '-' + process.arch;
  const sources = readFileSync('desktop/.media/SOURCES.txt', 'utf8');
  const bom = desktopSbom('.', sources, platform);
  const suffix = platform.replace(/^darwin-/, 'mac-').replace(/^win32-/, 'win-');
  const name = `OpenDesign-TV-${bom.metadata.component.version}-${suffix}.cdx.json`;
  writeFileSync(join('desktop/release', name), JSON.stringify(bom, null, 2) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    writeFileSync(process.env.GITHUB_OUTPUT, 'path=desktop/release/' + name + '\n', { flag: 'a' });
  }
}
