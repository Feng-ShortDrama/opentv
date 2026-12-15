import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
    return read(join(import.meta.dirname, 'lazy-val.LICENSE'));
  }

  const files = readdirSync(dir).filter(name => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name)).sort();
  if (!files.some(name => !/^notice/i.test(name))) throw new Error(`Missing license for ${pkg.name}`);
  const texts = files.map(file => read(join(dir, file)));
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
