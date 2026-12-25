import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import * as files from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry } from '../rename-with-retry.ts';
import { assertActiveLibrary } from './library-scope.ts';

// A registration blocks cooperating switchers, but the directory can also be
// moved externally. Recheck immediately before each path-based mutation, not
// just when the request starts. An open file handle already pins its file.
export function projectFiles(check: () => void) {
  function guarded<Args extends unknown[], Result>(get: () => (...args: Args) => Promise<Result>) {
    return async (...args: Args) => {
      check();
      return get()(...args);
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

  return {
    writeJsonAtomic,
    mkdir: guarded(() => files.mkdir), rm: guarded(() => files.rm), rmdir: guarded(() => files.rmdir),
    unlink: guarded(() => files.unlink), rename: guarded(() => files.rename), link: guarded(() => files.link),
    copyFile: guarded(() => files.copyFile), writeFile: guarded(() => files.writeFile), open: guarded(() => files.open),
    async mkdtemp(prefix: string) { check(); return files.mkdtemp(prefix); },
    createWriteStream(...args: Parameters<typeof fs.createWriteStream>) { check(); return fs.createWriteStream(...args); },
    mkdirSync(...args: Parameters<typeof fs.mkdirSync>) { check(); return fs.mkdirSync(...args); },
    rmSync(...args: Parameters<typeof fs.rmSync>) { check(); return fs.rmSync(...args); },
  };
}

// Nested services inherit their HTTP, CLI or MCP writer, including detached
// jobs. Direct ProjectStore calls bind the same operations to their own writer.
export const { writeJsonAtomic, mkdir, rm, rmdir, unlink, rename, link, copyFile, writeFile, createWriteStream,
  mkdtemp, mkdirSync, rmSync, open } = projectFiles(assertActiveLibrary);

export { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
export { inLibrary } from './library-scope.ts';
