import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const PENDING_RECHARGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Zero-PII record: never store user identifiers, tokens, emails, or checkout URLs.
const pendingRechargeRecordSchema = z.object({
  workspaceId: z.string().min(1).max(256),
  operationId: z.string().regex(UUID_RE),
  updatedAt: z.number().int().positive(),
}).strict();

export type PendingRechargeRecord = z.infer<typeof pendingRechargeRecordSchema>;

export interface PendingRechargeStore {
  read(workspaceId: string, now?: number): Promise<PendingRechargeRecord | null>;
  save(record: PendingRechargeRecord): Promise<void>;
  clearIfMatches(workspaceId: string, operationId: string): Promise<void>;
}

async function readRawRecord(filePath: string): Promise<PendingRechargeRecord | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = pendingRechargeRecordSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    // fail-open: missing or corrupted pending-recharge state must never block billing requests.
    return null;
  }
}

async function safeUnlink(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch {
    // fail-open: ignore already-removed or unremovable pending-recharge files.
  }
}

export function createPendingRechargeStore(filePath: string): PendingRechargeStore {
  let queue: Promise<unknown> = Promise.resolve();
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => {
        // fail-open: keep queue healthy even if an unexpected error escapes a store operation.
        return undefined;
      },
    );
    return next;
  }

  return {
    read(workspaceId: string, now = Date.now()): Promise<PendingRechargeRecord | null> {
      return serialize(async () => {
        const record = await readRawRecord(filePath);
        if (!record) return null;
        if (now - record.updatedAt >= PENDING_RECHARGE_MAX_AGE_MS) {
          await safeUnlink(filePath);
          return null;
        }
        if (record.workspaceId !== workspaceId) return null;
        return record;
      });
    },

    save(record: PendingRechargeRecord): Promise<void> {
      return serialize(async () => {
        const parsed = pendingRechargeRecordSchema.safeParse(record);
        if (!parsed.success) return;
        const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
        try {
          await mkdir(path.dirname(filePath), { recursive: true });
          await writeFile(tmpPath, JSON.stringify(parsed.data), { encoding: 'utf8', mode: 0o600 });
          await rename(tmpPath, filePath);
        } catch {
          // fail-open: local pending-recharge persistence is best-effort and must not fail checkout.
          await safeUnlink(tmpPath);
        }
      });
    },

    clearIfMatches(workspaceId: string, operationId: string): Promise<void> {
      return serialize(async () => {
        const record = await readRawRecord(filePath);
        if (!record) return;
        if (
          record.workspaceId === workspaceId &&
          record.operationId.toLowerCase() === operationId.toLowerCase()
        ) {
          await safeUnlink(filePath);
        }
      });
    },
  };
}
