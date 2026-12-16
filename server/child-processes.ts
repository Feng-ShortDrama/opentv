import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

const owners = new AsyncLocalStorage<ChildProcessRegistry>();
const jobSignals = new AsyncLocalStorage<AbortSignal>();
const stopping = new WeakMap<ChildProcess, Promise<void>>();

export function withJobSignal<T>(signal: AbortSignal, work: () => T) {
  return jobSignals.run(signal, work);
}

// The desktop can still reap independent POSIX groups if the sidecar hangs
// or exits before its shutdown handler runs.
function publishGroup(pid: number, active: boolean) {
  if (process.platform === 'win32' || process.env.OPENTV_DESKTOP_APP !== '1' || !process.connected) return;
  process.send?.({ type: 'opentv:process-group', pid, active }, () => {});
}

function signalTree(child: ChildProcess, signal: 'SIGTERM' | 'SIGKILL') {
  const pid = child.pid;
  if (!pid || pid <= 1 || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true, stdio: 'ignore', timeout: 2000,
      });
    } else {
      process.kill(-pid, signal);
    }
  } catch {
    child.kill(signal);
  }
}

export function stopChild(child: ChildProcess): Promise<void> {
  const pending = stopping.get(child);
  if (pending) return pending;
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  const stopped = new Promise<void>(resolve => {
    const grace = setTimeout(() => signalTree(child, 'SIGKILL'), 350);
    child.once('exit', () => {
      clearTimeout(grace);
      resolve();
    });
    signalTree(child, 'SIGTERM');
  });
  stopping.set(child, stopped);
  return stopped;
}

export class ChildProcessRegistry {
  private children = new Set<ChildProcess>();
  private closed = false;

  run<T>(work: () => T) {
    return owners.run(this, work);
  }

  track(child: ChildProcess) {
    this.children.add(child);
    child.once('exit', () => this.children.delete(child));
    if (this.closed) void stopChild(child);
  }

  async close() {
    this.closed = true;
    await Promise.all([...this.children].map(stopChild));
  }
}

// Keep the spawn overloads for callers with typed stdio tuples.
export const spawnManaged = ((file: string, args: string[], options: SpawnOptions = {}) => {
  const signal = jobSignals.getStore();
  signal?.throwIfAborted();
  const child = spawn(file, args, { ...options, detached: process.platform !== 'win32' });
  const pid = child.pid;
  if (!pid) return child;
  owners.getStore()?.track(child);
  publishGroup(pid, true);
  const abort = () => { void stopChild(child); };
  signal?.addEventListener('abort', abort, { once: true });
  child.once('exit', () => {
    signal?.removeEventListener('abort', abort);
    // A wrapper can exit before a grandchild that ignores SIGTERM. Reap
    // the group immediately while we still know who owns this PID.
    if (process.platform !== 'win32') {
      try { process.kill(-pid, 'SIGKILL'); } catch { /* Group is empty. */ }
    }
    publishGroup(pid, false);
  });
  return child;
}) as typeof spawn;

interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  timeout?: number;
  windowsHide?: boolean;
  maxBuffer?: number;
  encoding?: 'buffer' | 'utf8';
  killSignal?: 'SIGKILL';
}

type Output<T> = { stdout: T; stderr: T };
export function runCommand(file: string, args: string[], options: CommandOptions & { encoding: 'buffer' }): Promise<Output<Buffer>>;
export function runCommand(file: string, args: string[], options?: CommandOptions): Promise<Output<string>>;
export async function runCommand(file: string, args: string[], options: CommandOptions = {}): Promise<Output<string> | Output<Buffer>> {
  const { signal, timeout, maxBuffer = 1024 ** 2, cwd, env } = options;
  signal?.throwIfAborted();
  const child = spawnManaged(file, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  let failure: Error | undefined;
  function stop(error: Error) {
    failure ??= error;
    if (options.killSignal === 'SIGKILL') signalTree(child, 'SIGKILL');
    else void stopChild(child);
  }
  function collect(chunks: Buffer[]) {
    let size = 0;
    return (chunk: Buffer) => {
      if (failure) return;
      size += chunk.length;
      if (size > maxBuffer) stop(new Error('Command output exceeds maximum size'));
      else chunks.push(chunk);
    };
  }
  child.stdout.on('data', collect(stdout));
  child.stderr.on('data', collect(stderr));
  const abort = () => stop(signal!.reason);
  signal?.addEventListener('abort', abort, { once: true });
  const timer = timeout ? setTimeout(() => stop(new Error('Command timed out')), timeout) : undefined;
  try {
    // Wait for pipe closure before cleaning up files that may still be locked.
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    signal?.throwIfAborted();
    if (failure) throw failure;
    const out = Buffer.concat(stdout);
    const err = Buffer.concat(stderr);
    if (code !== 0) throw Object.assign(new Error('Command failed'), { code, stderr: err.toString(), stdout: out.toString() });
    return options.encoding === 'buffer'
      ? { stdout: out, stderr: err }
      : { stdout: out.toString(), stderr: err.toString() };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
