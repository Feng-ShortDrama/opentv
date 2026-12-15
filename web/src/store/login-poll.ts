// Keep one timer and at most one status request per browser authorization.
export function pollBrowserLogin(check: () => Promise<boolean>, win = window, doc = document) {
  const deadline = Date.now() + 180_000;
  let stopped = false;
  let checking = false;
  let recheckRequested = false;
  let timer: number;

  function stop() {
    stopped = true;
    win.clearTimeout(timer);
    win.removeEventListener('focus', poll);
    doc.removeEventListener('visibilitychange', onVisibility);
  }

  function onVisibility() {
    if (doc.visibilityState === 'visible') void poll();
  }

  async function poll() {
    if (stopped) return;
    if (checking) {
      recheckRequested = true;
      return;
    }
    win.clearTimeout(timer);
    if (Date.now() >= deadline) return stop();
    checking = true;
    try {
      if (await check()) stop();
    } finally {
      checking = false;
      if (!stopped && recheckRequested) {
        recheckRequested = false;
        void poll();
      } else if (!stopped) {
        timer = win.setTimeout(poll, 2500);
      }
    }
  }

  win.addEventListener('focus', poll);
  doc.addEventListener('visibilitychange', onVisibility);
  timer = win.setTimeout(poll, 2500);
  return Object.assign(stop, { isActive: () => !stopped });
}
