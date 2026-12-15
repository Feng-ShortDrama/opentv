type Save = (signal?: AbortSignal) => Promise<void | boolean>;

// The host waits for unmount. Give the last debounced edit a bounded chance
// to reach the backend before releasing the product.
export function createCanvasSaves(onDirty?: (dirty: boolean) => void) {
  const dirty = new Map<string, Save>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Save | undefined;

  function cancelTimer() {
    clearTimeout(timer);
    pending = undefined;
    timer = undefined;
  }

  return {
    async schedule(write: Save, immediate: boolean, key = '') {
      const save: Save = async signal => {
        const saved = await write(signal);
        if (saved !== false && dirty.get(key) === save) {
          dirty.delete(key);
          if (!dirty.size) onDirty?.(false);
        }
      };
      dirty.set(key, save);
      onDirty?.(true);
      cancelTimer();
      if (immediate) { await save(); return; }
      pending = save;
      timer = setTimeout(() => {
        cancelTimer();
        void save();
      }, 250);
    },
    async flush() {
      const save = pending;
      cancelTimer();
      if (save) await save(AbortSignal.timeout(2000));
    },
  };
}
