import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import lockfile from 'proper-lockfile';

export const stateDir = (home: string) => path.join(home, '.opentv', 'agent-models');
export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export async function withConfigLock<T>(home: string, work: () => Promise<T>): Promise<T> {
  const dir = stateDir(home);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const release = await lockfile.lock(dir, {
    stale: 15_000,
    retries: { retries: 90, minTimeout: 100, maxTimeout: 250 },
  });
  try {
    return await work();
  } finally {
    await release();
  }
}

export async function readBytes(file: string): Promise<Buffer | null> {
  try {
    if (!(await lstat(file)).isFile()) throw new Error('Expected a regular configuration file');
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

export async function restrictWindows(file: string, run: Run = promisify(execFile)) {
  const system = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const options = { windowsHide: true, timeout: 5000 };
  const { stdout } = await run(path.win32.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], options);
  const sid = stdout.match(/S-1-[\d-]+/)?.[0];
  if (sid) await run(path.win32.join(system, 'icacls.exe'), [file, '/inheritance:r', '/grant:r', '*' + sid + ':F'], options);
}

// All configs may already contain credentials, even when this edit adds none.
export async function atomicWrite(file: string, data: Buffer | string, beforeRename?: () => Promise<void>) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.tmp-' + randomUUID();
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      if (process.platform === 'win32') await restrictWindows(temp).catch(() => undefined);
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await beforeRename?.();
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}
