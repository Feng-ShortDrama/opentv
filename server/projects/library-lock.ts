import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { readPreference, sameProjectRoot, type ProjectsLocation } from './location.ts';

type Failure = 'library_missing' | 'library_replaced' | 'library_stale' | 'library_busy' | 'library_unavailable';

export class LibraryError extends Error {
  readonly code: Failure;
  constructor(code: Failure) {
    super(`Project library unavailable (${code}). Reconnect and retry.`);
    this.code = code;
  }
}

export function identifyLibrary(dir: string) {
  try {
    const root = realpathSync.native(dir);
    const info = statSync(root, { bigint: true });
    if (!info.isDirectory() || !info.ino) throw new LibraryError('library_replaced');
    // Include creation time to distinguish reuse of a directory entry's inode.
    return { path: root, volumeId: String(info.dev), id: `${info.ino}-${info.birthtimeNs}` };
  } catch (error) {
    if (error instanceof LibraryError) throw error;
    throw new LibraryError((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'library_missing' : 'library_unavailable');
  }
}

type Root = ReturnType<typeof identifyLibrary>;

export function verifyLibrary(location: ProjectsLocation) {
  const { source, dir, configPath, revision, activeId } = location;
  if (source === 'default' || source === 'config') {
    const saved = readPreference(configPath);
    if (source === 'default' ? saved : !saved?.ok || !sameProjectRoot(saved.dir, dir) ||
        revision !== saved.revision || activeId !== saved.activeId) throw new LibraryError('library_stale');
    if (saved?.ok) {
      const root = identifyLibrary(dir);
      if (!sameProjectRoot(root.path, dir) || root.id !== activeId || root.volumeId !== saved.volumeId) {
        throw new LibraryError('library_replaced');
      }
      return root;
    }
  }
}

function key(root: Root) {
  return createHash('sha256').update(root.volumeId + ':' + root.id).digest('hex');
}

// SQLite rollback-mode read transactions hold shared OS locks. No PID files,
// lock stealing or timers that expire while a writer is suspended. Never unlink
// these files. The per-user namespace is independent of the OpenTV profile.
function lock(name: string, exclusive: boolean) {
  let db: DatabaseSync | undefined;
  try {
    const directory = path.join(os.homedir(), '.opentv-library-locks');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, name);
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (!lstatSync(directory).isDirectory() || (info && (!info.isFile() || info.nlink !== 1))) {
      throw new LibraryError('library_unavailable');
    }
    db = new DatabaseSync(file);
    if (db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete') throw new LibraryError('library_unavailable');
    db.exec(exclusive ? 'BEGIN EXCLUSIVE' : 'BEGIN; SELECT count(*) FROM sqlite_schema');
    return db;
  } catch (error) {
    db?.close();
    throw new LibraryError((error as { errcode?: number }).errcode === 5 ? 'library_busy' : 'library_unavailable');
  }
}

export class LibraryWriter {
  readonly location: ProjectsLocation;
  private identity?: string;

  constructor(location: ProjectsLocation, forwardedRevision?: string) {
    if (forwardedRevision && (location.source === 'config' || location.source === 'default') &&
        String(location.revision) !== forwardedRevision) throw new LibraryError('library_stale');
    this.location = location;
    verifyLibrary(location);
  }

  // Register before releasing the admission lock. Recheck the preference
  // inside it, including the transition away from an unsaved default.
  enter() {
    const { dir } = this.location;
    let root = verifyLibrary(this.location);
    if (!root) {
      if (!this.identity) mkdirSync(dir, { recursive: true });
      root = identifyLibrary(dir);
    }
    const id = key(root);
    if (this.identity && this.identity !== id) throw new LibraryError('library_replaced');
    const gate = lock(id + '.gate', false);
    try {
      if (key(verifyLibrary(this.location) ?? identifyLibrary(dir)) !== id) throw new LibraryError('library_replaced');
      this.identity = id;
      return lock(id + '.writers', false);
    } finally {
      gate.close();
    }
  }

  async run<T>(work: () => Promise<T>) {
    const registration = this.enter();
    try {
      return await work();
    } finally {
      registration.close();
    }
  }
}

// Close admission to both roots before draining either. Servers keep their
// registration through shutdown because jobs and watchers can outlive HTTP.
export async function withLibraryMaintenance<T>(roots: Root[], options: {
  signal?: AbortSignal;
  stop?: () => Promise<void>;
  timeoutMs?: number;
}, work: () => Promise<T>) {
  const keys = [...new Set(roots.map(key))].sort();
  const held: DatabaseSync[] = [];
  const { signal } = options;
  try {
    signal?.throwIfAborted();
    for (const id of keys) held.push(lock(id + '.gate', true));
    await options.stop?.();
    const until = performance.now() + (options.timeoutMs ?? 3000);
    for (const id of keys) {
      for (;;) {
        signal?.throwIfAborted();
        try {
          held.push(lock(id + '.writers', true));
          break;
        } catch (error) {
          if (!(error instanceof LibraryError) || error.code !== 'library_busy' || performance.now() >= until) throw error;
          await delay(25, undefined, { signal });
        }
      }
    }
    return await work();
  } finally {
    for (const db of held.reverse()) db.close();
  }
}
