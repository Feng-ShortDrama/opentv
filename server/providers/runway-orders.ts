import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { renameWithRetry } from '../rename-with-retry.ts';
import { withProviderConfigLock } from './config-lock.ts';
import { readConfigBytes, writePrivateConfig } from './private-config.ts';

export const unknownOrder = 'Submission unconfirmed. Check Runway before starting a new task.';
export class RejectedSubmission extends Error {}

const active = new Map<string, Promise<string>>();
const validId = (id: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const released = 'released!';
type Receipt = { file: string; legacy: string };

export function receiptPath(config: string, order: string, key: string): Receipt {
  const digest = createHash('sha256').update(JSON.stringify([order, key.trim()])).digest('hex');
  const dir = path.join(path.dirname(config), 'runway-orders');
  return { file: path.join(dir, digest), legacy: path.join(dir, order) };
}

// Lock the order across sidecars. Move pre-key receipts once so an upgrade
// cannot silently resubmit an accepted or uncertain task.
async function locked<T>({ file, legacy }: Receipt,
  work: (current: string | undefined, save: (value: string) => Promise<void>, assertLocked: () => void) => Promise<T>) {
  const storageError = new Error('Unable to access the saved Runway order.');
  const result = await withProviderConfigLock(legacy, async assertLocked => {
    let value = (await readConfigBytes(file))?.toString();
    if (value === undefined) {
      value = (await readConfigBytes(legacy))?.toString();
      if (value !== undefined) await renameWithRetry(legacy, file, { assertLocked });
    }
    // Atomic replacement retries Windows sharing errors. Use a marker to release
    // the reservation without unlinking an open file.
    const save = (next: string) => writePrivateConfig(file, next, true, assertLocked).catch(() => { throw storageError; });
    if (value === '') {
      value = '?' + randomUUID();
      await save(value);
    }
    try {
      return { value: await work(value === released ? undefined : value, save, assertLocked) };
    } catch (error) {
      return { error };
    }
  }).catch(() => { throw storageError; });
  if ('error' in result) throw result.error;
  return result.value;
}

export function reviewRetry(receipt: Receipt) {
  return locked(receipt, async current => {
    if (current === undefined || validId(current)) return;
    if (!/^\?[a-f0-9-]{36}$/.test(current)) throw new Error(unknownOrder);
    return current;
  });
}

export function submitOnce(receipt: Receipt, retry: string | undefined, beforeDispatch: () => Promise<void>, submit: () => Promise<unknown>) {
  const pending = active.get(receipt.file);
  if (pending) return pending;
  const result = locked(receipt, async (current, save, assertLocked) => {
    if (current !== undefined && validId(current)) return current;
    if (current !== retry || (current !== undefined && !current.startsWith('?'))) throw new Error(unknownOrder);
    // Only the review for this exact uncertain attempt can authorize replacing it.
    await save('?' + randomUUID());
    try {
      await beforeDispatch();
      assertLocked();
    } catch (error) {
      await save(current ?? released);
      throw error;
    }
    let id;
    try {
      id = await submit();
    } catch (error) {
      if (error instanceof RejectedSubmission) await save(released);
      throw error;
    }
    if (typeof id !== 'string' || !validId(id)) throw new Error(unknownOrder);
    await save(id);
    return id;
  }).finally(() => active.delete(receipt.file));
  active.set(receipt.file, result);
  return result;
}

export function releaseFailedTask(receipt: Receipt, id: string) {
  return locked(receipt, async (current, save) => {
    if (current === id) await save(released);
  });
}
