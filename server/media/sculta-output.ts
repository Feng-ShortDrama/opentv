import { lstat, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';

export function outputError(message: string) {
  return Object.assign(new Error(message), { code: 'LOCAL_OUTPUT_INVALID' });
}

export async function checkOutput(file: string, format: 'GLB' | 'PNG' | 'SVG') {
  const info = await lstat(file);
  if (!info.isFile() || !info.size) {
    throw outputError(`Sculta produced an empty ${format} file or invalid output.`);
  }
}

// ProjectStore discovers files in assets even without explicit registration.
export async function withScultaOutputs<T>(root: string, run: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(path.join(root, '.sculta-'));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
