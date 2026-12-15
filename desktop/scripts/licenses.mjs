import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';

function read(file) {
  const text = readFileSync(file, 'utf8').trim();
  if (!text) throw new Error(`Empty license or metadata file: ${file}`);
  return text;
}

function licenseText(dir, pkg) {
  // These tarballs omit standalone license files.
  if (pkg.name === 'isarray') {
    const text = read(join(dir, 'README.md')).split('## License')[1]?.trim();
    if (!text) throw new Error('Missing isarray README license');
    return text;
  }
  if (pkg.name === 'lazy-val' && pkg.version === '1.0.5' && pkg.license === 'MIT') {
    // Standard MIT text with the author credited in the published package.json.
    return read(join(import.meta.dirname, 'lazy-val.LICENSE'));
  }

  if (pkg.name === 'lightningcss-wasm' && pkg.version === '1.33.0' && pkg.license === 'MPL-2.0') {
    // Upstream LICENSE at the gitHead published for this tarball.
    const source = 'https://github.com/parcel-bundler/lightningcss/tree/1d680fa14e9a089c92dc0929f869d6757ae91c30';
    return source + '\n\n' + read(join(import.meta.dirname, 'lightningcss-wasm.LICENSE'));
  }
  if (pkg.name === 'napi-wasm' && pkg.version === '1.1.3' && pkg.license === 'MIT') {
    // Bundled with lightningcss-wasm. Its manifest supplies the MIT author credit.
    return read(join(import.meta.dirname, 'napi-wasm.LICENSE'));
  }

  // Include separately licensed assets (e.g. bundled fonts and icons), but
  // leave nested npm packages to their own lockfile entries.
  const files = readdirSync(dir, { recursive: true }).filter(file =>
    !file.split(sep).includes('node_modules') &&
    /(?:^|[-.])(licen[cs]e|copying|notices?|ofl)(?:\.(txt|md|markdown))?$/i.test(basename(file))
  ).sort();
  if (!files.some(file => /^(licen[cs]e|copying)(\.|$)/i.test(file))) {
    throw new Error(`Missing license for ${pkg.name}`);
  }
  const texts = files.map(file => `${file.split(sep).join('/')}\n\n${read(join(dir, file))}`);
  if (pkg.name === 'pako') {
    // LICENSE covers the MIT wrapper. The zlib port carries a separate notice.
    const notice = read(join(dir, 'lib/zlib/deflate.js')).match(/(?:^\/\/.*\r?\n)+/m)?.[0];
    if (!notice?.includes('This notice may not be removed')) throw new Error('Missing pako zlib notice');
    texts.push(notice.trim());
  }
  return texts.join('\n\n');
}

// Include the full production closure, even if the bundlers tree-shake some modules.
// The desktop lock also covers electron-updater, which is external to esbuild.
export function generateLicenses(desktop) {
  const licenses = new Map();
  const proprietary = new Set();
  for (const root of [resolve(desktop, '..'), desktop]) {
    const lock = JSON.parse(read(join(root, 'package-lock.json')));
    for (const [path, entry] of Object.entries(lock.packages)) {
      if (!path || entry.dev) continue;
      if (entry.optional && ((entry.os && !entry.os.includes(process.platform)) ||
        (entry.cpu && !entry.cpu.includes(process.arch)))) continue;
      const dir = join(root, path);
      const pkg = JSON.parse(read(join(dir, 'package.json')));
      if (entry.version !== pkg.version || !path.endsWith('/' + pkg.name)) {
        throw new Error(`Installed dependency does not match lockfile: ${path}`);
      }
      const id = `${pkg.name}@${pkg.version}`;
      if (pkg.license === 'UNLICENSED') {
        if (!['@powerformer/vela-cli', `@powerformer/vela-cli-${process.platform}-${process.arch}`].includes(pkg.name)) {
          throw new Error(`Unrecognized private dependency: ${id}`);
        }
        proprietary.add(id);
      } else {
        licenses.set(id, `${id} (${pkg.license})\n\n${licenseText(dir, pkg)}`);
      }
    }
  }
  if (!licenses.size) throw new Error('No production licenses found');
  const sections = [
    'OpenTV desktop — third-party npm licenses',
    'Proprietary, redistributed with permission (专有，经授权再分发)\n' + [...proprietary].sort().join('\n'),
    ...[...licenses.values()].sort(),
  ];
  return sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n';
}
