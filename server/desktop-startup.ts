import { flushCompileCache } from 'node:module';
import type { ProjectStore } from './projects/store.ts';
import type { ProjectWatcher } from './projects/watcher.ts';
import { cleanAbandonedExports } from './workflows/http-jobs.ts';

export function startupMaintenance(store: ProjectStore, watcher: ProjectWatcher | undefined,
  tempRoot: string | undefined, recover: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  let recovery: Promise<void> | undefined;
  const recoverOnce = () => recovery ??= recover().catch(() => console.warn('Agent configuration recovery pending'));
  async function watch() {
    await store.ensureRoot();
    if (!watcher) return;
    watcher.watchProjectsRoot(store);
    await watcher.syncProjects(store).catch(() => undefined);
  }
  return {
    recoverOnce,
    start() {
      return pending ??= Promise.allSettled([watch(), cleanAbandonedExports(tempRoot), recoverOnce()]).then(results => {
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
      });
    },
    async drain() {
      await pending?.catch(() => {});
    },
  };
}

export function attachDesktopChannel(url: string, shutdown: () => Promise<void>) {
  if (!process.send) return;
  if (!process.connected) return void shutdown();
  const send = (message: object) => {
    if (process.connected) process.send?.(message, error => { if (error) void shutdown(); });
  };
  process.once('disconnect', shutdown);
  process.on('message', message => {
    if (message === 'opentv:shutdown') void shutdown();
    if (message === 'opentv:rss') send({ type: 'opentv:rss', rss: process.memoryUsage.rss() });
  });
  send({ type: 'opentv:ready', url });
  setImmediate(() => flushCompileCache());
}
