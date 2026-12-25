import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import * as files from 'node:fs/promises';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { renameWithRetry } from '../rename-with-retry.ts';
import { assertActiveLibrary } from './library-lock.ts';

// A registration blocks cooperating switchers, but the directory can also be
// moved externally. Recheck immediately before each path-based mutation, not
// just when the request starts. An open file handle already pins its file.
export function projectFiles(check: () => void) {
  function guarded<Args extends unknown[], Result>(operation: (...args: Args) => Result) {
    return (...args: Args) => {
      check();
      return operation(...args);
    };
  }

  async function writeJsonAtomic(file: string, data: unknown) {
    const text = JSON.stringify(data, null, 2);
    check();
    await files.mkdir(path.dirname(file), { recursive: true });
    const temp = file + '.tmp-' + randomUUID();
    try {
      check();
      await files.writeFile(temp, text, 'utf8');
      await renameWithRetry(temp, file, { assertLocked: check });
    } finally {
      check();
      await files.rm(temp, { force: true }).catch(() => undefined);
    }
  }

  // proper-lockfile also mutates the tree on retries, heartbeat and release.
  // Report failures through its callback rather than throwing from a timer.
  function checkedCallback<Args extends unknown[]>(operation: (...args: [...Args, fs.NoParamCallback]) => void) {
    return (...args: [...Args, fs.NoParamCallback]) => {
      try { check(); } catch (error) {
        const callback = args.at(-1) as fs.NoParamCallback;
        return callback(error as Error);
      }
      operation(...args);
    };
  }
  const lockFs = {
    stat: fs.stat, mkdir: checkedCallback(fs.mkdir), utimes: checkedCallback(fs.utimes),
    rmdir: checkedCallback(fs.rmdir), rmdirSync: guarded(fs.rmdirSync),
  };

  async function withFileLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
    let lost: Error | undefined;
    const release = await lockfile.lock(file, {
      realpath: false, fs: lockFs, stale: 15_000,
      retries: { retries: 90, minTimeout: 20, maxTimeout: 250, randomize: true },
      onCompromised: error => { lost = error; },
    });
    try {
      check();
      const result = await fn();
      if (lost) throw lost;
      return result;
    } finally {
      if (!lost) await release();
    }
  }

  return {
    writeJsonAtomic, withFileLock,
    mkdir: guarded(files.mkdir), rm: guarded(files.rm), rmdir: guarded(files.rmdir), unlink: guarded(files.unlink),
    rename: guarded(files.rename), link: guarded(files.link), copyFile: guarded(files.copyFile),
    writeFile: guarded(files.writeFile), open: guarded(files.open), createWriteStream: guarded(fs.createWriteStream),
    mkdtemp: guarded((prefix: string) => files.mkdtemp(prefix)), mkdirSync: guarded(fs.mkdirSync), rmSync: guarded(fs.rmSync),
  };
}

// Nested services inherit their HTTP, CLI or MCP writer, including detached
// jobs. Direct ProjectStore calls bind the same operations to their own writer.
export const { writeJsonAtomic, mkdir, rm, rmdir, unlink, rename, link, copyFile, writeFile, createWriteStream,
  mkdtemp, mkdirSync, rmSync } = projectFiles(assertActiveLibrary);

export { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
