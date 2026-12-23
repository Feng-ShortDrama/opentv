import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { resolveSidecarRuntimeBinary } from './sidecar.ts';

export function startWriter(dist: string, root: string, target: string, env: NodeJS.ProcessEnv,
  finished: () => void) {
  const child = spawn(resolveSidecarRuntimeBinary({ env: {} }), [join(dist, 'cache-writer.mjs'), root, target], {
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', NODE_COMPILE_CACHE: undefined },
    stdio: 'ignore', windowsHide: true,
  });
  const stop = () => {
    if (child.pid && child.exitCode === null && child.signalCode === null && !child.killed) {
      try { child.kill('SIGKILL'); } catch { /* fail-open: a concurrent exit must not veto shutdown. */ }
    }
  };
  const timeout = setTimeout(stop, 90_000).unref();
  child.on('error', () => clearTimeout(timeout));
  child.once('exit', code => {
    clearTimeout(timeout);
    if (code === 0) finished();
  });
  child.unref();
  return stop;
}
