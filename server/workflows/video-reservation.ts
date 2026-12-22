import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applyNodeOverrides } from '../../shared/node-validation.ts';
import type { RunChoice } from '../../shared/run-review.ts';
import type { ExecutionOptions } from './execution-guard.ts';
import type { CanvasDocument, CanvasNode } from '../../shared/types.ts';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

function location(root: string, canvasId: string, nodeId: string) {
  return path.join(root, '.opentv', 'video-locks', digest(JSON.stringify([canvasId, nodeId])));
}

export class MediaNodeBusyError extends Error {
  constructor(cause?: unknown) {
    super('Media node busy. Check the current run before retrying.', { cause });
  }
}

export function needsReservation(node: CanvasNode, required?: string, replacement?: string) {
  if (node.type !== 'video') return false;
  const provider = (required ?? node.data.providerId)?.trim();
  return !provider || provider === 'opendesign' || provider === 'opendesign-account' ||
    (!required && provider === 'atlascloud') || node.data.model?.trim().startsWith('opendesign:') || Boolean(replacement);
}

// A separate SQLite reservation holds the node through provider waits and local saves.
// It cannot time out under a suspended desktop, and the OS releases it on process exit.
export function reserveMediaNode(root: string, canvasId: string, nodeId: string) {
  const file = location(root, canvasId, nodeId);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const guard = new DatabaseSync(file + '.guard');
  try {
    guard.exec('BEGIN IMMEDIATE');
  } catch (error) {
    guard.close();
    const code = Number((error as { errcode?: number }).errcode) & 255;
    if (code !== 5 && code !== 6) throw error;
    throw new MediaNodeBusyError(error);
  }
  return () => { if (guard.isOpen) guard.close(); };
}

export function checkMediaSnapshot(previous: CanvasNode, current?: CanvasNode) {
  if (!current || previous.data.lastJobId !== current.data.lastJobId ||
      (['running', 'queued'].includes(previous.data.status) && previous.data.status !== current.data.status)) {
    throw new MediaNodeBusyError();
  }
}

// Reserve before the workflow writes queued job IDs. Release children individually
// so cancelling one does not block a manual run for the lifetime of its siblings.
export class WorkflowReservations {
  private readonly held = new Map<string, { node: CanvasNode; release: () => void }>();

  claim(root: string, canvasId: string, nodes: CanvasNode[], options: ExecutionOptions & { reviewedOverrides?: ReadonlyMap<string, RunChoice> }) {
    for (const original of nodes) {
      const override = options.reviewedOverrides?.get(original.id);
      const node = applyNodeOverrides(original, { ...override });
      if (node.type !== 'video') continue;
      const required = options.requiredProviderIds?.video ?? options.requiredProviderId;
      if (needsReservation(node, required)) {
        this.held.set(node.id, { node, release: reserveMediaNode(root, canvasId, node.id) });
      }
    }
  }

  check(canvas: CanvasDocument) {
    const current = new Map(canvas.nodes.map(n => [n.id, n]));
    for (const { node } of this.held.values()) checkMediaSnapshot(node, current.get(node.id));
  }

  has(id: string) { return this.held.has(id); }

  release(id: string) {
    const entry = this.held.get(id);
    this.held.delete(id);
    entry?.release();
  }

  close() {
    const failures = [];
    for (const id of this.held.keys()) {
      try { this.release(id); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, 'Media reservation close failed.');
  }
}
