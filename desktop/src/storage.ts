import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { directorySafe, managedNames, managedTemplateCache, reserveH3 } from '../../server/storage-maintenance.ts';
import { receiptPath, verifiedWeights } from '../../scripts/local-h3/weights.mjs';
import { API_ENV } from '../../shared/api-environment.ts';
import { storageGroups, type StorageGroup, type StorageRow } from '../../shared/storage.ts';
import { archivedLogFiles, sidecarRotations } from './logger.ts';
import type { UpdateChannel } from './updatePolicy.ts';

// Match electron-updater's ElectronAppAdapter and the package names from
// scripts/update-channel.mjs. Neither the renderer nor layout.json picks a path.
export function updateCacheRoot(home: string, platform: NodeJS.Platform, channel: UpdateChannel, env: NodeJS.ProcessEnv) {
  if (channel === 'none') return;
  const name = channel === 'test' ? '@opentvdesktop-test-updater' : '@opentvdesktop-updater';
  if (platform === 'darwin') return path.posix.join(home, 'Library', 'Caches', name);
  if (platform !== 'win32' || env.PORTABLE_EXECUTABLE_FILE || env.PORTABLE_EXECUTABLE_DIR) return;
  const base = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
  if (path.win32.isAbsolute(base)) return path.win32.join(base, name);
}

interface Paths {
  updates?: { root: string; reserve: () => () => void };
  home: string;
  profile: string;
  projects: string;
  logs: string;
  temp: string;
  cache: string;
  runtime: string;
}

export function storageLayout(paths: Paths) {
  const data = path.join(paths.home, '.opentv');
  return {
    formatVersion: 1,
    profile: paths.profile,
    runtime: paths.runtime,
    roots: {
      updates: paths.updates ? [paths.updates.root] : [],
      projects: [paths.projects],
      models: [path.join(data, 'local-h3', 'models', 'MiniMax-H3')],
      templates: [path.join(paths.cache, 'template-bundles')],
      vision: [path.join(paths.temp, 'opentv-vision-face-cluster-v1')],
      logs: [paths.logs, path.join(data, 'logs')],
      crashes: [path.join(paths.profile, 'Crashpad')],
    },
  };
}

// The manifest records the installed layout. Never use paths from disk as
// cleanup authority. A newer or corrupt manifest makes this version read-only.
function ensureLayout(paths: Paths, startup = false): boolean {
  const file = path.join(paths.profile, 'layout.json');
  try {
    const info = lstatSync(file, { throwIfNoEntry: false });
    const layout = storageLayout(paths);
    if (info) {
      if (!info.isFile()) return false;
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      if (manifest.formatVersion !== 1) return false;
      if (!startup || JSON.stringify(manifest) === JSON.stringify(layout)) return true;
    }
    // Stage even the first write so a disk-full error leaves no broken manifest.
    const tmp = file + '.' + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(layout, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
    return true;
  } catch {
    return false;
  }
}

function managed(group: StorageGroup, relative: string, index: number) {
  switch (group) {
    case 'projects': return false;
    case 'updates':
      return ['installer.exe', 'update.zip', 'current.blockmap', 'pending/current.blockmap', 'pending/update-info.json'].includes(relative) ||
        /^pending\/(?:(?:[0-2]-)?temp-)?(?:OpenDesign-TV|OpenTV)-[\w.-]+-(?:win-x64-setup\.exe|mac-(?:x64|arm64)\.zip)$/.test(relative);
    case 'models': return managedNames.models.test(relative);
    case 'templates':
    case 'vision': return managedNames[group].test(relative);
    case 'logs': return index === 0
      ? archivedLogFiles.includes(relative)
      : /^local-h3\.log(?:\.1)?$/.test(relative);
    case 'crashes': return /^(?:(?:reports|completed|pending)\/)?[a-f0-9-]{36}\.dmp$/i.test(relative);
  }
}

interface Entry {
  file: string;
  ino: number;
  dev: number;
  size: number;
  mtimeMs: number;
}

async function inspect(paths: Paths, group: StorageGroup, writable: boolean) {
  const roots = storageLayout(paths).roots[group];
  // Match automatic retention. A custom cache may belong to other tools.
  if (group === 'templates' && paths.cache !== managedTemplateCache(paths.home, API_ENV)) writable = false;
  const row: StorageRow = { group, bytes: 0, reclaimable: 0, partial: false, available: false };
  const files: Entry[] = [];
  let folder: string | undefined;
  for (const [index, root] of roots.entries()) {
    try {
      if (group !== 'projects' && !await directorySafe(root, paths)) {
        row.partial = true;
        continue;
      }
      if (!(await lstat(root)).isDirectory()) {
        row.partial = true;
        continue;
      }
      const before = row.bytes;
      const stack = [root];
      let marker: Entry | undefined;
      const candidates: Entry[] = [];
      while (stack.length) {
        const dir = stack.pop()!;
        if (!(await lstat(dir)).isDirectory()) throw new Error('Storage changed');
        const entries = await readdir(dir, { withFileTypes: true });
        if (group !== 'projects' && entries.some(entry => entry.name === 'project.json')) {
          row.partial = true;
          continue;
        }
        for (const entry of entries) {
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            stack.push(file);
            continue;
          }
          if (!entry.isFile()) {
            if (entry.isSymbolicLink()) row.partial = true;
            continue;
          }
          const stat = await lstat(file);
          if (!stat.isFile()) continue;
          row.bytes += stat.size;
          if (!writable || group === 'projects' || stat.nlink !== 1) continue;
          const relative = path.relative(root, file).split(path.sep).join('/');
          const { ino, dev, size, mtimeMs } = stat;
          const item = { file, ino, dev, size, mtimeMs };
          if (group === 'models' && relative === '.fl2va-complete') marker = item;
          else if (managed(group, relative, index)) candidates.push(item);
        }
      }
      if (group === 'models' && candidates.length) {
        const install = path.join(paths.home, '.opentv', 'local-h3');
        const receipt = lstatSync(receiptPath(install), { throwIfNoEntry: false });
        // New installs carry a fingerprint receipt. Never fall back to an old
        // completion marker if that receipt is stale or points to another disk.
        const complete = receipt
          ? receipt.isFile() && receipt.nlink === 1 && !row.partial && verifiedWeights(install, root)
          : Boolean(marker);
        if (!complete) candidates.length = 0;
      }
      if (candidates.length) {
        if (marker) candidates.push(marker); // Leave the marker for retries after partial failure.
        for (const entry of candidates) {
          files.push(entry);
          row.reclaimable += entry.size;
        }
      }
      if (!folder || before === 0) folder = root;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') row.partial = true;
    }
  }
  row.available = Boolean(folder);
  return { row, files, folder };
}

export function createInventory(paths: Paths) {
  ensureLayout(paths, true);
  return {
    async scan() {
      const writable = ensureLayout(paths);
      const groups = storageGroups.filter(group => group !== 'updates' || paths.updates);
      return Promise.all(groups.map(async group => (await inspect(paths, group, writable)).row));
    },
    async folder(group: StorageGroup) {
      return (await inspect(paths, group, false)).folder;
    },
    async clean(group: StorageGroup, confirm: (bytes: number) => Promise<boolean>) {
      if (group === 'projects' || !ensureLayout(paths)) throw new Error('Read-only storage');
      const { row, files } = await inspect(paths, group, true);
      if (!row.reclaimable || !await confirm(row.reclaimable)) return;
      const release = group === 'updates' ? paths.updates?.reserve()
        : group === 'logs' || group === 'models' ? await reserveH3('clean', paths.home) : undefined;
      try {
        if (!ensureLayout(paths)) throw new Error('Read-only storage');
        // Check the same files again after the native prompt. Never recursively
        // remove a directory or touch files created while waiting for consent.
        const verified = await inspect(paths, group, true);
        const current = new Map(verified.files.map(entry => [entry.file, entry]));
        const rotates = (entry: Entry) => group === 'logs' && sidecarRotations.includes(path.basename(entry.file));
        const confirmed = files.filter(entry => {
          const next = current.get(entry.file);
          // A sidecar rollover can replace both archives during the prompt.
          if (next && rotates(entry) && next.ino !== entry.ino) return false;
          if (!next || next.ino !== entry.ino || next.dev !== entry.dev ||
              next.size !== entry.size || next.mtimeMs !== entry.mtimeMs) throw new Error('Storage changed');
          return true;
        });
        for (const entry of confirmed) {
          if (!await directorySafe(path.dirname(entry.file), paths)) throw new Error('Unsafe directory');
          // Do not yield to DesktopLogger between checking and unlinking a rotation.
          const rotation = rotates(entry);
          const stat = rotation ? lstatSync(entry.file) : await lstat(entry.file);
          if (rotation && stat.ino !== entry.ino) continue;
          if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== entry.dev || stat.ino !== entry.ino ||
              stat.size !== entry.size || stat.mtimeMs !== entry.mtimeMs) throw new Error('Storage changed');
          if (rotation) unlinkSync(entry.file);
          else await unlink(entry.file);
        }
      } finally {
        await release?.();
      }
    },
  };
}
