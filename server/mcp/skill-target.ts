import { realpathSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { decode, readBytes } from '../agent-models/engine/io.ts';

export interface ManagedSkillMarker {
  files?: Record<string, string>;
  installHome?: string;
  managedBy?: string;
  origin?: string;
  repoRoot?: string;
  appVersion?: string;
}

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
    const marker = bytes && JSON.parse(decode(bytes));
    return marker && typeof marker === 'object' && !Array.isArray(marker) ? marker : null;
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
  if (marker?.managedBy === owner && marker.installHome === home && marker.origin !== 'hosted') return marker;
  const name = path.basename(dir);
  if (!skipped.has(name) && marker?.origin !== 'hosted') {
    console.warn('[opentv-mcp] Skipping unmanaged skill:', name);
  }
  skipped.add(name);
  return 'skip';
}
