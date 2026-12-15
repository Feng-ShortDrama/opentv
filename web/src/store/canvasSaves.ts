type Save = (signal?: AbortSignal) => Promise<void>;

// The host waits for unmount. Give the last debounced edit a bounded chance
// to reach the backend before releasing the product.
export function createCanvasSaves() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Save | undefined;

  function cancelTimer() {
    clearTimeout(timer);
    pending = undefined;
    timer = undefined;
  }

  return {
    async schedule(save: Save, immediate: boolean) {
      cancelTimer();
      if (immediate) return save();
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
