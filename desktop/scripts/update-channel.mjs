import { readFileSync, writeFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';

export function updateChannel(env) {
  const channel = env.OPENTV_UPDATE_CHANNEL || 'none';
  if (!['none', 'test', 'stable'].includes(channel)) throw new Error('Invalid OPENTV_UPDATE_CHANNEL');
  return channel;
}

// Run on the disposable candidate checkout before packaging. Electron-builder
// derives the shared pending-update cache directory from the package name.
if (import.meta.main && updateChannel(process.env) === 'test') {
  const file = new URL('../electron-builder.yml', import.meta.url);
  const config = parse(readFileSync(file, 'utf8'));
  config.publish.url = 'https://releases.open-design.ai/opentv/desktop/test/';
  writeFileSync(file, stringify(config));
  const pkg = new URL('../package.json', import.meta.url);
  writeFileSync(pkg, JSON.stringify({ ...JSON.parse(readFileSync(pkg, 'utf8')), name: '@opentv/desktop-test' }));
}
