const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { Arch } = require('electron-builder');

module.exports = ({ electronPlatformName, arch }) => {
  const expected = `${electronPlatformName}-${Arch[arch]}`;
  const hint = `Run npm --prefix desktop run media on ${expected} from the repository root.`;
  let actual;
  try {
    actual = readFileSync(path.join(__dirname, '..', '.media', 'platform'), 'utf8').trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error(`Missing desktop media tools. ${hint}`);
  }
  if (actual !== expected) throw new Error(`Found media for ${actual}. ${hint}`);
  const licenses = path.join(__dirname, '..', '.stage', 'THIRD_PARTY_LICENSES');
  if (!readFileSync(licenses, 'utf8').trim()) throw new Error('Empty THIRD_PARTY_LICENSES');
  if (electronPlatformName === 'darwin') {
    const include = path.resolve(path.dirname(process.execPath), '../include/node');
    execFileSync('/usr/bin/xcrun', [
      'clang', '-bundle', '-undefined', 'dynamic_lookup', '-mmacosx-version-min=12.0',
      '-arch', Arch[arch] === 'x64' ? 'x86_64' : 'arm64', '-I', include,
      path.join(__dirname, '../native/launch-ca.c'), '-o', path.join(__dirname, '../.stage/launch-ca.node'),
    ]);
    return import('./build-h3.mjs').then(({ stageH3 }) => stageH3(Arch[arch]));
  }
};
