import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { runCommand } from '../child-processes.ts';
import { localFailure, localFileFailure } from './local-diagnostics.ts';

/** Resolve path-bearing h3.c configuration while preserving PATH lookup for bare names. */
export function resolveH3cExecutable(bin: string, baseDir = process.cwd()): string {
  if (path.isAbsolute(bin) || path.basename(bin) === bin) return bin;
  return path.resolve(baseDir, bin);
}

// Unbundled installations may use their own layout. Let the selected CLI validate it.
export async function probeH3cWeights(
  bin: string,
  modelDir: string,
  options: { cwd?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal } = {},
): Promise<boolean> {
  const executable = resolveH3cExecutable(bin, options.cwd);
  const cwd = path.isAbsolute(executable) || path.basename(executable) !== executable
    ? path.dirname(executable)
    : (options.cwd ?? '.');
  let entries;
  try {
    entries = await readdir(path.resolve(cwd, modelDir));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  if (!entries.length) return false;
  try {
    await runCommand(executable, ['--info', '-d', modelDir], {
      cwd,
      env: options.env,
      signal: options.signal,
      timeout: 30_000,
    });
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError') ||
        ['ENOENT', 'EACCES', 'ENOEXEC', 'EISDIR'].includes(String(code))) {
      throw error;
    }
    // A normally-started CLI that rejects --info means its model directory is not usable.
    if (typeof code === 'number') return false;
    throw error;
  }
}

export async function readH3Output(file: string) {
  const buffer = await readFile(file).catch(localFileFailure('output'));
  if (!buffer.length) throw localFailure(Object.assign(new Error('Local H3 returned an empty video file.'), { code: 'LOCAL_OUTPUT_INVALID' }), 'output');
  return buffer;
}
