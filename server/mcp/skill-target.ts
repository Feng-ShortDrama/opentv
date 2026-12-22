import { realpathSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { decode, hash, readBytes } from '../agent-models/engine/io.ts';

const skillMarker = z.object({
  skillId: z.string().optional(),
  catalogVersion: z.string().optional(),
  version: z.string().optional(),
  files: z.record(z.string(), z.string()).optional(),
  installHome: z.string().optional(),
  managedBy: z.string().optional(),
  origin: z.string().optional(),
  repoRoot: z.string().optional(),
  appVersion: z.string().optional(),
});
export type ManagedSkillMarker = z.infer<typeof skillMarker>;

// Hosts may intentionally share their skills root through a symlink or junction.
// Keep each configured path in state, resolving aliases only for comparison.
export function skillDirectoryKey(dir: string) {
  let resolved: string;
  try {
    resolved = realpathSync.native(dir);
  } catch {
    // The first install may not have created the directory yet.
    resolved = path.resolve(dir);
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export async function readSkillMarker(dir: string): Promise<ManagedSkillMarker | null> {
  try {
    const bytes = await readBytes(path.join(dir, 'opentv-install.json'));
    return bytes && skillMarker.parse(JSON.parse(decode(bytes)));
  } catch {
    console.warn('[opentv-mcp] Invalid or unreadable skill installation marker, preserving its directory.');
    return null;
  }
}

// A link at the skill name itself belongs to the user, even when its target
// looks managed. lstat also detects dangling links that existsSync misses.
export async function inspectSkillTarget(dir: string): Promise<ManagedSkillMarker | null | 'missing' | 'conflict' | 'unavailable'> {
  const entry = await lstat(dir).catch(error => {
    if (error.code === 'ENOENT') return null;
    return 'unavailable' as const;
  });
  if (!entry) return 'missing';
  if (entry === 'unavailable') return entry;
  if (!entry.isDirectory()) return 'conflict';
  return readSkillMarker(dir);
}

export async function automaticSkillTarget(
  dir: string, owner: string, home: string, skipped: Set<string>,
): Promise<'missing' | 'skip' | ManagedSkillMarker> {
  const target = await inspectSkillTarget(dir);
  if (target === 'missing') return target;
  if (target === 'unavailable') {
    console.warn('[opentv-mcp] Could not inspect the skill destination:', path.basename(dir));
    skipped.add(path.basename(dir));
    return 'skip';
  }
  const marker = target === 'conflict' ? null : target;
  if (marker?.managedBy === owner && marker.installHome === home && marker.origin !== 'hosted' && marker.origin !== 'community') return marker;
  const name = path.basename(dir);
  if (!skipped.has(name) && marker?.origin !== 'hosted') {
    console.warn('[opentv-mcp] Skipping unmanaged skill:', name);
  }
  skipped.add(name);
  return 'skip';
}

export async function skillFiles(root: string): Promise<string[]> {
  const info = await lstat(root).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!info) return [];
  if (!info.isDirectory()) throw new Error('Expected a skill directory');
  const files: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...await skillFiles(file));
    else if (entry.isFile()) files.push(file);
    else throw new Error('Unsupported skill file');
  }
  return files;
}

// Compare with the previous installation, since a release may rename or remove files.
export async function hasLocalChanges(dir: string, marker: ManagedSkillMarker, source?: string) {
  try {
    const expected = new Map(Object.entries(marker.files ?? {}));
    if (!marker.files && source) {
      for (const file of await skillFiles(source)) {
        const bytes = await readBytes(file);
        if (!bytes) return true;
        expected.set(path.relative(source, file), hash(bytes));
      }
    }
    if (!expected.has('SKILL.md')) return true;
    for (const file of await skillFiles(dir)) {
      const relative = path.relative(dir, file);
      if (relative === 'opentv-install.json') continue;
      const bytes = await readBytes(file);
      if (!bytes || expected.get(relative) !== hash(bytes)) return true;
      expected.delete(relative);
    }
    expected.delete('SKILL.md');
    return expected.size > 0;
  } catch {
    console.warn('[opentv-mcp] Preserving skill with unreadable or linked files:', path.basename(dir));
    return true;
  }
}
