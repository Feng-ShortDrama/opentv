import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'node:test';

// Node stops running a test's t.after hooks on the first error. Close every
// live fixture in afterEach, before any t.after can fail deleting files on
// Windows. A single test can start several apps or loopback servers.
const closers = new WeakMap();
export function closeBeforeCleanup(t, close) {
  if (!closers.has(t)) closers.set(t, []);
  closers.get(t).push(close);
}

afterEach(async t => {
  const callbacks = closers.get(t);
  if (!callbacks) return;
  const results = await Promise.allSettled(callbacks.map(async close => close()));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw new AggregateError(errors, 'Failed to close update fixtures');
});

export async function updateTempDir(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}
