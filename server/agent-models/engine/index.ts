import path from 'node:path';
import type { AgentId, FileEdit, PreviewResult, RestoreResult } from '../types.ts';
import { SwitchError } from '../error.ts';
import { decode, hash, readBytes } from './io.ts';
import { fingerprint, lookup, parseConfig, patch } from './patch.ts';
import { locked, snapshotName, type Agents, type Change, type Entry, type SavedFile, Transaction, digest } from './transaction.ts';

const display = (value: unknown, secret?: boolean) =>
  value === undefined ? undefined : secret ? '••••••' : typeof value === 'string' ? value : JSON.stringify(value);

function mergeFiles(plan: FileEdit[]) {
  const files = new Map<string, FileEdit>();
  for (const edit of plan) {
    if (!path.isAbsolute(edit.file)) throw new SwitchError('unsupported');
    const file = path.normalize(edit.file);
    const merged = files.get(file) ?? { ...edit, file, edits: [] };
    if (merged.format !== edit.format) throw new SwitchError('unsupported');
    merged.edits.push(...edit.edits);
    files.set(file, merged);
  }
  return files;
}

async function prepare(plan: FileEdit[], previous: SavedFile[], key: string) {
  const saved = new Map(previous.map(f => [f.file, f]));
  const changes: Change[] = [];
  const files: PreviewResult['files'] = [];
  const inputs: unknown[] = [];
  for (const { file, format, edits } of mergeFiles(plan).values()) {
    const before = await readBytes(file);
    const text = decode(before);
    const parsed = parseConfig(format, text);
    const last = saved.get(file);
    const fields = [...last?.fields ?? []];
    const after = patch(format, text, edits);
    const change: Change = { file, before, after, keep: !last };
    const baseline = !last ? (before === null ? null : snapshotName(change))
      : last.written === digest(before) ? last.baseline : undefined;
    saved.set(file, { file, format, fields, baseline, written: hash(after) });
    const preview: PreviewResult['files'][number] = { path: file, changes: [] };
    for (const edit of edits) {
      const old = lookup(parsed, edit.path);
      const index = fields.findIndex(f => fingerprint(f.path) === fingerprint(edit.path));
      const prior = fields[index];
      const secret = edit.secret || prior?.secret || [old, edit.value].some(v => JSON.stringify(v)?.includes(key));
      const written = fingerprint(edit.value);
      inputs.push([file, format, edit.path, fingerprint(old), written, !!secret]);
      preview.changes.push({
        field: edit.path.join('.'),
        before: display(old, secret),
        after: display(edit.value, secret),
      });
      // A new switch after manual changes restores to the newly previewed value.
      const reuse = prior && prior.written === fingerprint(old) && !!prior.secret === !!secret;
      const createdParents = edit.path.slice(1).map((_, i) => edit.path.slice(0, i + 1))
        .filter(parent => lookup(parsed, parent) === undefined ||
          fields.some(f => f.createdParents.some(p => fingerprint(p) === fingerprint(parent))));
      const original = reuse ? prior : {
        createdParents,
        existed: old !== undefined,
        original: secret ? undefined : old,
        backup: secret && old !== undefined ? snapshotName(change) : undefined,
      };
      if (!reuse && original.backup) change.keep = true;
      const field = { ...original, path: edit.path, secret, written, time: new Date().toISOString() };
      if (index < 0) fields.push(field);
      else fields[index] = field;
    }
    changes.push(change);
    files.push(preview);
  }
  if (!changes.length) throw new SwitchError('unsupported');
  return { saved: [...saved.values()], changes, files, signature: fingerprint([inputs, key]) };
}

export function preview(home: string, agent: AgentId, plan: () => Promise<FileEdit[]>, key: string) {
  return locked(home, async (_, agents) => {
    const { files, signature } = await prepare(await plan(), agents[agent]?.files ?? [], key);
    return { files, signature };
  });
}

export function enable(home: string, agent: AgentId, model: string, plan: () => Promise<FileEdit[]>,
  key: string, signature: string, verify: () => Promise<boolean>) {
  return locked(home, async (tx, agents) => {
    const prepared = await prepare(await plan(), agents[agent]?.files ?? [], key);
    if (signature !== prepared.signature) throw new SwitchError('conflict');
    const next = { ...agents, [agent]: { model, files: prepared.saved } };
    await tx.commit(agents, next, prepared.changes, verify);
  });
}

async function original(tx: Transaction, saved: SavedFile, field: Entry) {
  if (!field.existed || !field.secret) return field.original;
  if (!field.backup) throw new SwitchError('write_failed');
  const bytes = await tx.snapshot(field.backup);
  const value = lookup(parseConfig(saved.format, decode(bytes)), field.path);
  if (value === undefined) throw new SwitchError('write_failed');
  return value;
}

export function restore(home: string, agent: AgentId | 'all') {
  return locked(home, async (tx, agents) => {
    const conflicts: RestoreResult['conflicts'] = [];
    const next: Agents = { ...agents };
    const changes = new Map<string, Change>();
    for (const id of Object.keys(agents) as AgentId[]) {
      const state = agents[id];
      if (!state || (agent !== 'all' && agent !== id)) continue;
      const remaining: SavedFile[] = [];
      for (const saved of state.files) {
        const { file, format, baseline } = saved;
        const existing = changes.get(file);
        const before = existing ? existing.before : await readBytes(file);
        if (!existing && baseline !== undefined && digest(before) === saved.written) {
          try {
            changes.set(file, { file, before, after: baseline === null ? null : await tx.snapshot(baseline) });
            continue;
          } catch {
            // A missing byte snapshot may still allow field restore from state.
          }
        }
        let after = existing ? existing.after?.toString() ?? '' : decode(before);
        const parsed = parseConfig(format, after);
        const fields: Entry[] = [];
        let unavailable = false;
        const parents: Entry['path'][] = [];
        for (const field of saved.fields) {
          const current = lookup(parsed, field.path);
          if (fingerprint(current) !== field.written) {
            conflicts.push({ agent: id, file, field: field.path.join('.'), current: display(current, field.secret) });
            fields.push(field);
            continue;
          }
          let value: unknown;
          try {
            value = await original(tx, saved, field);
          } catch {
            // Never restore routing without its original credentials. Keep this
            // entire file and its state intact so the user can retry later.
            conflicts.push({ agent: id, file, field: field.path.join('.') });
            unavailable = true;
            continue;
          }
          after = patch(format, after, [{ path: field.path, value }]);
          parents.push(...field.createdParents);
        }
        if (unavailable) {
          remaining.push(saved);
          continue;
        }
        for (const parent of parents.sort((a, b) => b.length - a.length)) {
          const value = lookup(parseConfig(format, after), parent);
          if (value && typeof value === 'object' && !Object.keys(value).length) {
            after = patch(format, after, [{ path: parent, value: undefined }]);
          }
        }
        if (fields.length) remaining.push({ ...saved, fields, partial: true, baseline: undefined });
        if (fields.length < saved.fields.length) changes.set(file, { file, before, after });
      }
      if (remaining.length) next[id] = { ...state, files: remaining };
      else delete next[id];
    }
    if (changes.size) await tx.commit(agents, next, [...changes.values()]);
    return conflicts;
  });
}

export async function drifted(files: SavedFile[]) {
  try {
    if (!Array.isArray(files) || !files.length) return true;
    for (const { file, format, fields, partial } of files) {
      if (partial || !Array.isArray(fields) || !fields.length) return true;
      const parsed = parseConfig(format, decode(await readBytes(file)));
      if (fields.some(f => fingerprint(lookup(parsed, f.path)) !== f.written)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

// CLI launches must not acquire a write lock, create directories or run recovery.
export async function readCommittedModel(home: string, id: AgentId): Promise<string | undefined> {
  try {
    const state = await new Transaction(home).readState();
    const saved = state.agents[id];
    if (state.pending || !saved?.files?.length || typeof saved.model !== 'string' || !saved.model.trim()) return;
    if (!await drifted(saved.files)) return saved.model.trim();
  } catch {
    // Missing or malformed state must not block ordinary local CLI use.
    return;
  }
}
