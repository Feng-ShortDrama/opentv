import { unlink } from 'node:fs/promises';
import { z } from 'zod';
import { managedConfigPath, readConfigBytes, writePrivateConfig } from './providers/private-config.ts';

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
    const bytes = await readConfigBytes(filePath);
    if (!bytes) return null;
    const parsed = pendingRechargeRecordSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    // fail-open: missing, symlinked, or corrupted pending-recharge state must never block billing requests.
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
        try {
          // Uses private-config helpers: symlink-safe parent & file checks, private directory ACLs,
          // 0o600 temp file with Windows ACL, fsync, and renameWithRetry for Windows Defender lock safety.
          await writePrivateConfig(filePath, JSON.stringify(parsed.data), managedConfigPath(filePath));
        } catch {
          // fail-open: local pending-recharge persistence is best-effort and must not fail checkout.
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
