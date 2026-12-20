import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { runCommand } from '../child-processes.ts';
import { localFailure, localFileFailure } from './local-diagnostics.ts';

// Unbundled installations may use their own layout. Let the selected CLI validate it.
export async function probeH3cWeights(bin: string, modelDir: string): Promise<boolean> {
  try {
    const hasPath = path.basename(bin) !== bin;
    const resolvedBin = hasPath ? path.resolve(bin) : bin;
    const cwd = hasPath ? path.dirname(resolvedBin) : undefined;
    if (!(await readdir(path.resolve(cwd ?? process.cwd(), modelDir))).length) return false;
    await runCommand(resolvedBin, ['--info', '-d', modelDir], { cwd, timeout: 30_000 });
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
