type Save = (signal?: AbortSignal) => Promise<void>;

// The host waits for unmount. Give the last debounced edit a bounded chance
// to reach the backend before releasing the product.
export function createCanvasSaves() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { key: string; save: Save } | undefined;

  function cancelTimer() {
    clearTimeout(timer);
    pending = undefined;
    timer = undefined;
  }

  return {
    cancel(key: string) {
      if (pending?.key !== key) return false;
      cancelTimer();
      return true;
    },
    async schedule(key: string, save: Save, immediate: boolean) {
      cancelTimer();
      if (immediate) return save();
      pending = { key, save };
      timer = setTimeout(() => {
        cancelTimer();
        void save();
      }, 250);
    },
    async flush() {
      const save = pending?.save;
      cancelTimer();
      if (save) await save(AbortSignal.timeout(2000));
    },
  };
}
