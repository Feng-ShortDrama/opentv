type Save = (signal?: AbortSignal) => Promise<void | boolean>;

// Debounce per canvas. A later change on the same canvas must be written
// after the previous request, even if that request is already in flight.
export function createCanvasSaves(onDirty?: (dirty: boolean) => void) {
  const dirty = new Map<string, symbol>();
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => Promise<void> }>();
  const active = new Map<string, Promise<void>>();
  const lifetime = new AbortController();

  return {
    async schedule(write: Save, immediate: boolean, key = '') {
      const revision = Symbol();
      dirty.set(key, revision);
      onDirty?.(true);
      clearTimeout(pending.get(key)?.timer);
      pending.delete(key);

      function run() {
        pending.delete(key);
        const request = (active.get(key) ?? Promise.resolve()).then(async () => {
          if (lifetime.signal.aborted) return;
          const saved = await write(lifetime.signal).catch(() => false);
          if (saved !== false && dirty.get(key) === revision) {
            dirty.delete(key);
            if (!dirty.size) onDirty?.(false);
          }
        }).finally(() => {
          if (active.get(key) === request) active.delete(key);
        });
        active.set(key, request);
        return request;
      }

      if (immediate) return run();
      pending.set(key, { timer: setTimeout(run, 250), run });
    },
    async remove(key: string, deleteCanvas: () => Promise<unknown>) {
      const edit = pending.get(key);
      clearTimeout(edit?.timer);
      pending.delete(key);
      await active.get(key);
      try {
        await deleteCanvas();
        if (dirty.delete(key) && !dirty.size) onDirty?.(false);
      } catch (error) {
        if (edit && !pending.has(key) && !lifetime.signal.aborted) void edit.run();
        throw error;
      }
    },
    async flush() {
      for (const { timer, run } of pending.values()) {
        clearTimeout(timer);
        void run();
      }
      await Promise.all(active.values());
    },
    async dispose() {
      const timeout = setTimeout(() => lifetime.abort(), 2000);
      try {
        await Promise.race([
          this.flush(),
          new Promise<void>(resolve => lifetime.signal.addEventListener('abort', () => resolve(), { once: true })),
        ]);
      } finally {
        clearTimeout(timeout);
        lifetime.abort();
      }
    },
  };
}
