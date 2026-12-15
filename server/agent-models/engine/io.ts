import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs, { lstat, mkdir, open, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import lockfile from 'proper-lockfile';
import { SwitchError } from '../error.ts';

export const stateDir = (home: string) => path.join(home, '.opentv', 'agent-models');
export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

// Shared by transaction writes and MCP host setup in the same async task.
const currentLock = new AsyncLocalStorage<{ home: string; lost: boolean }>();
const aclFailures = new Set<string>();
export const permissionNotes = (home: string) => aclFailures.has(home)
  ? ['Windows could not restrict access to a private configuration file. Check its permissions.'] : [];

export function assertLocked() {
  if (currentLock.getStore()?.lost) throw new SwitchError('lock_lost');
}

export async function withConfigLock<T>(home: string, work: () => Promise<T>): Promise<T> {
  const dir = stateDir(home);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const lock = { home, lost: false };
  const release = await lockfile.lock(dir, {
    onCompromised: () => { lock.lost = true; },
    stale: 15_000,
    retries: { retries: 90, minTimeout: 100, maxTimeout: 250 },
  });
  let completed = false;
  try {
    const result = await currentLock.run(lock, work);
    completed = true;
    return result;
  } finally {
    try {
      if (!lock.lost) await release();
    } catch {
      lock.lost = true;
    }
    if (completed && lock.lost) throw new SwitchError('lock_lost');
  }
}

export async function readBytes(file: string): Promise<Buffer | null> {
  try {
    if (!(await lstat(file)).isFile()) {
      throw new SwitchError('unsupported', 'Symbolic links and non-regular configuration files are unsupported.');
    }
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function decode(bytes: Buffer | null) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes ?? undefined);
}

type Run = (command: string, args: string[], options: { windowsHide: boolean; timeout: number }) =>
  Promise<{ stdout: string }>;

const runCommand = promisify(execFile);
const sids = new WeakMap<Run, Promise<string>>();

export async function restrictWindows(file: string, run: Run = runCommand) {
  const system = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const options = { windowsHide: true, timeout: 5000 };
  let cached = sids.get(run);
  if (!cached) {
    cached = run(path.win32.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], options)
      .then(({ stdout }) => {
        const sid = stdout.match(/S-1-[\d-]+/)?.[0];
        if (!sid) throw new Error('Missing Windows SID');
        return sid;
      });
    sids.set(run, cached);
    cached.catch(() => sids.delete(run));
  }
  const sid = await cached;
  await run(path.win32.join(system, 'icacls.exe'), [file, '/inheritance:r', '/grant:r', '*' + sid + ':F'], options);
}

export async function atomicWrite(file: string, data: Buffer | string, beforeRename?: () => Promise<void>,
  isPrivate = false, restrict = process.platform === 'win32' ? restrictWindows : undefined) {
  assertLocked();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.tmp-' + randomUUID();
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      if (isPrivate && restrict) {
        await restrict(temp).catch(() => {
          const lock = currentLock.getStore();
          if (lock) aclFailures.add(lock.home);
        });
      }
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    for (let attempt = 0; ; attempt++) {
      await beforeRename?.();
      assertLocked();
      try {
        await fs.rename(temp, file);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= 3 || !code || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) throw error;
        await delay(25 * 2 ** attempt);
      }
    }
  } finally {
    await rm(temp, { force: true });
  }
}
