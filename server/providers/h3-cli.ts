import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { runCommand } from '../child-processes.ts';
import { localFailure, localFileFailure } from './local-diagnostics.ts';

/** Resolve path-bearing h3.c configuration relative to the caller's cwd while preserving PATH lookup for bare names. */
export function resolveH3cExecutable(bin: string, baseDir = process.cwd()): string {
  if (path.isAbsolute(bin) || !bin.includes('/') && !bin.includes('\\')) return bin;
  return path.resolve(baseDir, bin);
}

// Unbundled installations may use their own layout. Let the selected CLI validate it.
export async function probeH3cWeights(bin: string, modelDir: string, options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<boolean> {
  try {
    const executable = resolveH3cExecutable(bin, options.cwd);
    const cwd = options.cwd ?? path.dirname(executable);
    if (!(await readdir(path.resolve(cwd, modelDir))).length) return false;
    await runCommand(executable, ['--info', '-d', modelDir], { cwd, env: options.env, timeout: 30_000 });
    return true;
  } catch {
    // fail-open: a failed probe is reported as connected but not ready, without exposing CLI output.
    return false;
  }
}

export async function readH3Output(file: string) {
  const buffer = await readFile(file).catch(localFileFailure('output'));
  if (!buffer.length) throw localFailure(new Error('Local H3 returned an empty video file.'), 'output');
  return buffer;
}
