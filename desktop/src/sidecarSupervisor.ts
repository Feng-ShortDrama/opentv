import timers from 'node:timers/promises';
import type { DesktopSidecarManager } from './sidecar.ts';

export async function probeHealth(origin: string, pid?: number): Promise<boolean> {
  try {
    const response = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(2_500), redirect: 'error', cache: 'no-store',
    });
    if (response.ok && pid !== undefined) {
      const status = await response.json() as { ok?: boolean; pid?: number };
      return status.ok === true && status.pid === pid;
    }
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

type Manager = Pick<DesktopSidecarManager, 'start' | 'stop' | 'onUnexpectedExit' | 'healthy' | 'isRunning'>;
type Started = Awaited<ReturnType<Manager['start']>>;

export function superviseSidecar(manager: Manager, events: {
  offline(reason: 'exit' | 'health'): void;
  recovered(url: string): void;
  exhausted(): void;
}) {
  const shutdown = new AbortController();
  let current: Started | undefined;
  let pending: Promise<Started | undefined> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts: number[] = [];
  let misses = 0;
  let paused = false;

  function scheduleProbe(owner: Started) {
    timer = setTimeout(async () => {
      const healthy = await manager.healthy();
      // A late response from a dead child must not affect its replacement.
      if (current !== owner) return;
      misses = healthy ? 0 : misses + 1;
      if (misses >= 3) recover('health');
      else scheduleProbe(owner);
    }, 15_000);
    timer.unref();
  }

  async function launch(restarting: boolean): Promise<Started | undefined> {
    let failures = 0;
    while (!shutdown.signal.aborted) {
      if (restarting) {
        // Also cap consecutive failed boots. Each slow boot can outlast the window.
        const now = Date.now();
        attempts = attempts.filter(at => now - at < 60_000);
        if (failures >= 3 || attempts.length >= 3) break;
        await timers.setTimeout(1_000 * 2 ** Math.max(failures, attempts.length), undefined,
          { signal: shutdown.signal }).catch(() => {});
        if (shutdown.signal.aborted) return;
        attempts.push(Date.now());
      }
      let started: Started;
      try {
        started = await manager.start(shutdown.signal);
        if (shutdown.signal.aborted) return;
        if (started.managed && !manager.isRunning()) throw new Error('Exited during startup');
      } catch {
        if (shutdown.signal.aborted) return;
        console.warn('[opentv-sidecar] startup failed');
        if (!restarting) break;
        failures++;
        continue;
      }
      current = started;
      misses = 0;
      if (started.managed) scheduleProbe(started);
      if (restarting) events.recovered(started.appUrl);
      return started;
    }
    pause();
  }

  function pause() {
    if (shutdown.signal.aborted) return;
    paused = true;
    events.exhausted();
  }

  function recover(reason: 'exit' | 'health') {
    if (!current?.managed || shutdown.signal.aborted) return;
    current = undefined;
    clearTimeout(timer);
    events.offline(reason);
    // Do not spawn over a process that could still be writing to the same store.
    pending = manager.stop().then(() => launch(true), () => {
      pause();
      return undefined;
    });
  }
  manager.onUnexpectedExit = () => recover('exit');

  return {
    get url() { return current?.appUrl; },
    get paused() { return paused; },
    start() {
      return pending ??= launch(false);
    },
    async retry() {
      if (!paused || shutdown.signal.aborted) return pending;
      paused = false;
      attempts = [];
      pending = launch(false);
      return pending;
    },
    stop() {
      shutdown.abort();
      clearTimeout(timer);
      current = undefined;
      return manager.stop();
    },
  };
}
