import { lstatSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { directorySafe, managedNames, managedTemplateCache } from '../../server/storage-maintenance.ts';
import { receiptPath, verifiedWeights } from '../../scripts/local-h3/weights.mjs';
import { API_ENV } from '../../shared/api-environment.ts';
import models from '../../shared/local-models.json' with { type: 'json' };
import type { StorageGroup, StorageRow } from '../../shared/storage.ts';
import { archivedLogFiles } from './logger.ts';
import type { Paths } from './storage.ts';

function managed(group: StorageGroup, relative: string, index: number) {
  switch (group) {
    case 'projects': return false;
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
function openSkydiveFiles() {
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

export async function inspect(paths: Paths, roots: string[], group: StorageGroup, writable: boolean) {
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
      const sky = group === 'models' && index === 1 ? openSkydiveFiles() : undefined;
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
