import path from 'node:path';
import { rm } from 'node:fs/promises';
import type { AgentId, FieldEdit, FileFormat } from '../types.ts';
import { SwitchError } from '../error.ts';
import { atomicWrite, decode, hash, readBytes, stateDir, withConfigLock } from './io.ts';

export interface Entry {
  createdParents: FieldEdit['path'][];
  path: FieldEdit['path'];
  existed: boolean;
  original?: unknown;
  secret?: boolean;
  backup?: string;
  written: string;
  time: string;
}

export interface SavedFile {
  file: string;
  format: FileFormat;
  fields: Entry[];
  partial?: boolean;
  // Missing baseline disables whole-file restore after an intervening user edit.
  baseline?: string | null;
  written: string;
}

export type Agents = Partial<Record<AgentId, { model: string; files: SavedFile[] }>>;
export interface Change {
  file: string;
  before: Buffer | null;
  after: Buffer | string | null;
  keep?: boolean;
}

interface Intent {
  file: string;
  before: string | null;
  after: string | null;
  snapshot: string;
}

interface State {
  agents: Agents;
  pending?: Intent[];
}

export const digest = (bytes: Buffer | null) => bytes === null ? null : hash(bytes);
export const snapshotName = (change: Change) =>
  hash(change.file) + '-' + digest(change.before);

class Retry extends Error {}

export class Transaction {
  dir: string;
  state: string;

  constructor(home: string) {
    this.dir = stateDir(home);
    this.state = path.join(this.dir, 'state.json');
  }

  async readState() {
    const bytes = await readBytes(this.state);
    const state: State = bytes === null ? { agents: {} } : JSON.parse(decode(bytes));
    if (!state.agents || typeof state.agents !== 'object') throw new Error('Invalid state');
    return state;
  }

  async load() {
    const state = await this.readState();
    if (state.pending) await this.rollback(state);
    return state.agents;
  }

  async save(state: State) {
    await atomicWrite(this.state, JSON.stringify(state, null, 2) + '\n');
  }

  backup(name: string) {
    return path.join(this.dir, 'backups', name);
  }

  async snapshot(name: string) {
    const bytes = await readBytes(this.backup(name));
    if (!bytes || !name.endsWith('-' + hash(bytes))) throw new Error('Invalid backup');
    return bytes;
  }

  async rollback({ agents, pending = [] }: State) {
    for (const record of pending.slice().reverse()) {
      const current = digest(await readBytes(record.file));
      // Never clobber a concurrent external edit during recovery.
      if (current !== record.after || current === record.before) continue;
      if (record.before === null) {
        await rm(record.file, { force: true });
      } else {
        const bytes = await readBytes(this.backup(record.snapshot));
        if (!bytes || hash(bytes) !== record.before) throw new Error('Invalid recovery snapshot');
        await atomicWrite(record.file, bytes, async () => {
          if (digest(await readBytes(record.file)) !== current) throw new SwitchError('conflict');
        });
      }
    }
    await this.save({ agents });
  }

  async commit(agents: Agents, next: Agents, changes: Change[], verify?: () => Promise<boolean>) {
    const pending: Intent[] = [];
    const transient: string[] = [];
    const cleanup = () => Promise.all(transient.map(file => rm(file, { force: true }).catch(() => undefined)));
    let applied = 0;
    try {
      for (const change of changes) {
        const { file, before, after } = change;
        const snapshot = snapshotName(change);
        if (before !== null) {
          const target = this.backup(snapshot);
          const existing = await readBytes(target);
          if (existing && !existing.equals(before)) throw new Error('Invalid backup');
          if (!existing) {
            await atomicWrite(target, before);
            if (!change.keep) transient.push(target);
          }
        }
        pending.push({ file, before: digest(before), after: after === null ? null : hash(after), snapshot });
      }
      await this.save({ agents, pending });
      for (const { file, before, after } of changes) {
        const check = async () => {
          if (digest(await readBytes(file)) !== digest(before)) throw new Retry();
        };
        if (after === null) {
          await check();
          await rm(file, { force: true });
        } else {
          await atomicWrite(file, after, check);
        }
        applied++;
      }
      if (verify && !await verify()) throw new SwitchError('write_failed');
      await this.save({ agents: next });
    } catch (error) {
      await this.rollback({ agents, pending: pending.slice(0, applied) });
      await cleanup();
      throw error;
    }
    await cleanup();
  }
}

export function locked<T>(home: string, work: (tx: Transaction, agents: Agents) => Promise<T>) {
  return withConfigLock(home, async () => {
    const tx = new Transaction(home);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await work(tx, await tx.load());
      } catch (error) {
        if (!(error instanceof Retry)) throw error;
      }
    }
    throw new SwitchError('conflict');
  });
}
