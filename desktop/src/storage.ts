import { BRAND } from '../../shared/brand.ts';
import { lstatSync, unlinkSync } from 'node:fs';
import { lstat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { directorySafe, managedNames, managedTemplateCache, reserveH3 } from '../../server/storage-maintenance.ts';
import { receiptPath, verifiedWeights } from '../../scripts/local-h3/weights.mjs';
import { API_ENV } from '../../shared/api-environment.ts';
import { storageGroups, type StorageCommand, type StorageGroup, type StorageRow } from '../../shared/storage-contract.ts';
import { archivedLogFiles, sidecarRotations } from './logger.ts';
import { storageLayout, type initializeStorage, type Paths } from './storageLayout.ts';
import type { NativeLocale } from './i18n.ts';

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

// Keep the digest catalog out of the main startup graph. Only the default
// installation belongs to the desktop. Never follow user-configured roots.
async function openSkydiveFiles() {
  const { default: models } = await import('../../shared/local-models.json', { with: { type: 'json' } });
  const files = new Set(Object.values(models).flatMap(model => model.files.flatMap(file => {
    const name = model.folder + '/' + file.path;
    return [name, name + '.part'];
  })));
  const directories = new Set<string>();
  for (const file of files) {
    for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) directories.add(dir);
  }
  return { files, directories };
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
      const sky = group === 'models' && index === 1 ? await openSkydiveFiles() : undefined;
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
          if (sky) {
            const name = path.relative(root, file).split(path.sep).join('/');
            if (entry.isSymbolicLink() && (sky.files.has(name) || sky.directories.has(name))) row.partial = true;
            if (!(entry.isDirectory() ? sky.directories : sky.files).has(name)) continue;
          }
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
          if (group === 'models' && !sky && relative === '.fl2va-complete') marker = item;
          else if (sky || managed(group, relative, index)) candidates.push(item);
        }
      }
      if (group === 'models' && !sky && candidates.length) {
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
      if ((!sky || row.bytes > before) && (!folder || before === 0)) folder = root;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') row.partial = true;
    }
  }
  row.available = Boolean(folder);
  return { row, files, folder };
}

type Storage = ReturnType<typeof initializeStorage>;

export function createInventory({ paths, writable: isWritable }: Storage) {
  return {
    async scan() {
      const writable = isWritable();
      const groups = storageGroups.filter(group => group !== 'updates' || paths.updates);
      const rows = await Promise.all(groups.map(async group => (await inspect(paths, group, writable)).row));
      const cache = rows.find(row => row.group === 'updates');
      if (cache && !paths.updates?.canClean()) cache.reclaimable = 0;
      return rows;
    },
    async folder(group: StorageGroup) {
      return (await inspect(paths, group, false)).folder;
    },
    async clean(group: StorageGroup, confirm: (bytes: number) => Promise<boolean>) {
      if (group === 'projects' || !isWritable()) throw new Error('Read-only storage');
      const { row, files } = await inspect(paths, group, true);
      if (group === 'updates' && !paths.updates?.canClean()) throw new Error('Update busy');
      if (!row.reclaimable || !await confirm(row.reclaimable)) return;
      const release = group === 'updates' ? paths.updates?.reserve()
        : group === 'logs' || group === 'models' ? await reserveH3(group === 'logs' ? 'logs' : 'clean', paths.home) : undefined;
      try {
        if (!isWritable()) throw new Error('Read-only storage');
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

interface StorageHost {
  trusted: () => boolean;
  loadFailed: () => never;
  currentLocale: () => NativeLocale;
  openPath: (dir: string) => Promise<string>;
  showMessageBox: (options: {
    title: string; type: 'info'; message: string; detail: string;
    buttons: string[]; defaultId: number; cancelId: number;
  }) => Promise<{ response: number }>;
}

export async function manageStorage(storage: Storage, command: StorageCommand, group: StorageGroup,
  { trusted, loadFailed, currentLocale, openPath, showMessageBox }: StorageHost) {
  const inventory = createInventory(storage);
  if (command === 'scan') return inventory.scan();
  if (!storageGroups.includes(group)) throw new Error('Invalid storage group');
  if (command === 'reveal') {
    const dir = await inventory.folder(group);
    if (!dir || !trusted() || await openPath(dir)) throw new Error('Folder unavailable');
    return [];
  }
  if (command !== 'clean') throw new Error('Invalid storage command');
  await inventory.clean(group, async bytes => {
    const { formatStorage, storageText } = await import('../../shared/storage.ts').catch(loadFailed);
    if (!trusted()) return false;
    if (group === 'updates' && !storage.paths.updates?.canClean()) throw new Error('Update busy');
    const locale = currentLocale();
    const t = storageText[locale];
    const action = group === 'models' ? t.remove : t.clean;
    const result = await showMessageBox({
      title: BRAND.displayName, type: 'info',
      message: `${action} · ${t[group]} (${formatStorage(bytes, locale)})`,
      detail: group === 'models' ? t.modelWarning : t.warning,
      buttons: [t.cancel, action], defaultId: 0, cancelId: 0,
    });
    return result.response === 1 && Boolean(trusted());
  });
  return inventory.scan();
}
