import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import lockfile from 'proper-lockfile';
import { inLibrary } from './library-scope.ts';
import type { LibraryWriter } from './library-lock.ts';

// proper-lockfile also mutates the tree on retries, heartbeat and release.
// Report failures through its callback rather than throwing from a timer.
function lockFileSystem(writer: LibraryWriter) {
  function checked<Args extends unknown[]>(operation: (...args: [...Args, fs.NoParamCallback]) => void) {
    return (...args: [...Args, fs.NoParamCallback]) => {
      try { writer.assertCurrent(); } catch (error) {
        const callback = args.at(-1) as fs.NoParamCallback;
        return callback(error as Error);
      }
      operation(...args);
    };
  }
  return {
    stat: fs.stat, mkdir: checked(fs.mkdir), utimes: checked(fs.utimes), rmdir: checked(fs.rmdir),
    rmdirSync(dir: string) { writer.assertCurrent(); fs.rmdirSync(dir); },
  };
}

export async function withFileLock<T>(writer: LibraryWriter, file: string, fn: () => Promise<T>): Promise<T> {
  let lost: Error | undefined;
  let release: () => Promise<void>;
  const options = {
    realpath: false, fs: lockFileSystem(writer), stale: 15_000,
    onCompromised: (error: Error) => { lost = error; },
  };
  // Retry contention, never a rejected library binding. The library check
  // also runs after the last wait and before executing the caller's code.
  for (let attempt = 0; ; attempt++) {
    try {
      release = await lockfile.lock(file, options);
      break;
    } catch (error) {
      writer.assertCurrent();
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 90 || !code || !['ELOCKED', 'EACCES', 'EPERM', 'EBUSY'].includes(code)) throw error;
      await delay(Math.min(250, 20 * 2 ** attempt * (1 + Math.random())));
    }
  }
  try {
    writer.assertCurrent();
    const result = await inLibrary(writer, fn);
    if (lost) throw lost;
    return result;
  } finally {
    if (!lost) await release();
  }
}
