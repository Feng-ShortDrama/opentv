import { readSkillMarker, skillFiles } from './skill-target.ts';
import { existsSync } from 'node:fs';
import { lstat, readdir, readFile, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { decode, hash, readBytes } from '../agent-models/engine/io.ts';
import { Transaction, type Change } from '../agent-models/engine/transaction.ts';
import type { OpenTvInstallState } from './hosts.ts';

// MCP and model switching share the user's configuration lock. Their journals
// and backup lifetimes are independent, including when OPENTV_HOME is custom.
export class InstallTransaction extends Transaction {
  installState: string;

  constructor(home: string) {
    super(home, path.join(home, 'mcp-install'));
    this.privateMode = 'required';
    this.installState = path.join(home, 'install-state.json');
  }

  protected override async retainedSnapshots() {
    const state = await readBytes(this.installState);
    if (!state) return [];
    const { hosts } = JSON.parse(decode(state)) as OpenTvInstallState;
    return Object.values(hosts ?? {}).flatMap(record => record.snapshot ? [record.snapshot] : []);
  }

  async original(file: string, name: string) {
    if (!/^[a-f0-9]{64}-[a-f0-9]{64}$/.test(name) || !name.startsWith(hash(file) + '-')) {
      throw new Error('Invalid MCP snapshot');
    }
    return this.snapshot(name);
  }

  async apply(changes: Change[]) {
    const changed = changes.filter(({ before, after }) =>
      before === null || after === null || !before.equals(Buffer.from(after)));
    if (!changed.length) return;
    if (new Set(changed.map(c => c.file)).size !== changed.length) throw new Error('Overlapping MCP destinations');
    await this.commit({}, {}, changed.map(change => ({ ...change, private: true })));
  }
}

export const jsonText = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

export async function change(file: string, after: string | Buffer | null): Promise<Change> {
  return { file, before: await readBytes(file), after };
}

async function regularSkillFile(root: string, name: string) {
  if (path.isAbsolute(name) || name.includes(':') || name.includes('\\') && path.sep !== '\\') return null;
  const parts = name.split(path.sep);
  let file = root;
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
    file = path.join(file, part);
    const stat = await lstat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!stat || stat.isSymbolicLink()) return null;
    if (stat.isFile()) return file === path.join(root, name) ? file : null;
    if (!stat.isDirectory()) return null;
  }
  return null;
}

// Stage regular files individually so a late config/state failure can roll
// back the launcher, skill contents and ownership markers together.
export async function stageSkill(src: string, target: string, marker: object) {
  const changes: Change[] = [];
  const files: Record<string, string> = {};
  for (const file of await skillFiles(src)) {
    const relative = path.relative(src, file);
    const bytes = await readFile(file);
    files[relative] = hash(bytes);
    changes.push(await change(path.join(target, relative), bytes));
  }
  const previous = await readSkillMarker(target);
  if (previous?.files) {
    for (const name of Object.keys(previous.files)) {
      if (name === 'opentv-install.json' || Object.hasOwn(files, name)) continue;
      const file = await regularSkillFile(target, name);
      if (!file) continue;
      const removal = await change(file, null);
      if (removal.before && previous.files[name] === hash(removal.before)) changes.push(removal);
    }
  }
  changes.push(await change(path.join(target, 'opentv-install.json'), jsonText({ ...marker, files })));
  if (!existsSync(target)) {
    for (const item of changes) item.newParentCount = path.relative(target, item.file).split(path.sep).length;
  }
  return changes;
}

// Only prune empty directories. Files appearing after the plan are untouched.
export async function pruneSkill(root: string) {
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) await pruneSkill(path.join(root, entry.name));
  }
  await rmdir(root).catch(() => {});
}
