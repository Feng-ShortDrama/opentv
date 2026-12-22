import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateSkillCatalogManifest, type SkillCatalogEntry } from '../../shared/skill-catalog.ts';
import { hasLocalChanges, type ManagedSkillMarker } from '../mcp/skill-target.ts';

export function entryHashes(entry: SkillCatalogEntry) {
  return Object.fromEntries(entry.files.map(file => [path.normalize(file.path), file.sha256]));
}

async function legacyEntries(dir: string, cache: string, marker: ManagedSkillMarker) {
  const names = await readdir(cache).catch(error => {
    if (error.code !== 'ENOENT') console.warn('[skills] Cannot inspect the local catalog cache.');
    return [];
  });
  const files = names.filter(name => /^catalog-[a-f0-9]+\.json$/.test(name)).map(name => path.join(cache, name));
  const entries: SkillCatalogEntry[] = [];
  for (const file of [path.join(dir, 'catalog.json'), ...files]) {
    try {
      const raw = JSON.parse(await readFile(file, 'utf8'));
      const checked = validateSkillCatalogManifest(raw.manifest ?? raw);
      if (!checked.ok || (marker.catalogVersion && checked.manifest.catalogVersion !== marker.catalogVersion)) continue;
      entries.push(...checked.manifest.skills);
    } catch {
      console.warn('[skills] Skipping an unreadable legacy catalog.');
    }
  }
  return entries;
}

export async function installationState(
  dir: string, marker: ManagedSkillMarker, entry: SkillCatalogEntry, repo: string, cache: string,
) {
  const current = entryHashes(entry);
  if (marker.files) {
    const same = Object.keys(marker.files).length === entry.files.length &&
      Object.entries(current).every(([name, digest]) => marker.files?.[name] === digest);
    return { same, modified: await hasLocalChanges(dir, marker) };
  }
  if (!await hasLocalChanges(dir, { files: current })) return { same: true, modified: false };
  for (const previous of await legacyEntries(repo, cache, marker)) {
    if (previous.id !== entry.id || (marker.version && previous.version !== marker.version)) continue;
    if (!await hasLocalChanges(dir, { files: entryHashes(previous) })) return { same: false, modified: false };
  }
  return { same: false, modified: true };
}
