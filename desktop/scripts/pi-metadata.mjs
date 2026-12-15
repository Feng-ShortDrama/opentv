import { dirname, join } from 'node:path';

// Pi walks up from config.js's import.meta.url to find its version. Follow
// the emitted code even if esbuild moves it out of the shared chunks.
export function findPiMetadata(metafile) {
  const config = Object.keys(metafile.inputs).find(input =>
    input.endsWith('/@earendil-works/pi-coding-agent/dist/config.js'));
  const directories = new Set();
  for (const [file, output] of Object.entries(metafile.outputs)) {
    if (config && output.inputs[config]?.bytesInOutput > 0) directories.add(dirname(file));
  }
  if (!directories.size) throw new Error('Cannot locate bundled pi-coding-agent/dist/config.js');
  return { source: join(dirname(config), '../package.json'), directories };
}
