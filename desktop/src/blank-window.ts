import type { DesktopTracker } from './startup.ts';

type Listener = { on(event: string, listener: () => void): unknown };
type WindowProbe = Listener & {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  webContents: Listener & { getURL(): string; executeJavaScript(code: string): Promise<boolean | 'hidden'> };
};

const sampled = Math.random();
let lastReport = -Infinity;

// Return only the probe result. React replaces the initial splash on its first
// commit, but a failed entry module can leave it in place after load.
const check = `(() => {
  const root = document.getElementById('root');
  if (document.hidden) return 'hidden';
  if (document.readyState !== 'complete' || !root || window.flushCanvasSaves) return false;
  const children = Array.from(root.children).filter(el => el.tagName !== 'STYLE');
  if (children.length === 1 && children[0].classList?.contains('otv-boot-splash')) return true;
  return !children.some(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) &&
    !root.innerText.trim();
})()`;

export function guardBlankWindow(
  win: WindowProbe, current: () => string | undefined, reload: () => void,
  tracker?: DesktopTracker, sample = sampled,
) {
  if (win.isDestroyed()) return;
  const contents = win.webContents;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let done = false;
  let deferred = false;
  let focuses = 0;
  function reset() {
    generation++;
    clearTimeout(timer);
    timer = undefined;
    deferred = false;
  }
  function schedule() {
    if (done || timer) return;
    deferred = false;
    const attempt = ++generation;
    timer = setTimeout(() => void probe(attempt), 15_000);
    timer.unref();
  }
  async function probe(attempt: number, previousUrl?: string) {
    timer = undefined;
    try {
      const origin = current();
      if (done || !origin || win.isDestroyed()) return;
      if (!win.isVisible() || win.isMinimized()) {
        deferred = true;
        return;
      }
      const url = contents.getURL();
      if (previousUrl && previousUrl !== url) return;
      if (new URL(url).origin !== new URL(origin).origin) return;
      const before = focuses;
      const result = await contents.executeJavaScript(check);
      if (generation !== attempt || current() !== origin || win.isDestroyed() || contents.getURL() !== url) return;
      if (result === 'hidden' || !win.isVisible() || win.isMinimized()) {
        deferred = true;
        // Activation may have raced the renderer's reply.
        if (focuses !== before) schedule();
        return;
      }
      if (result !== true) return;
      if (!previousUrl) {
        timer = setTimeout(() => void probe(attempt, url), 5000);
        timer.unref();
        return;
      }
      done = true;
      reload();
      const now = performance.now();
      if (sample < 0.05 && now - lastReport >= 60_000 && tracker?.isActive()) {
        lastReport = now;
        tracker.capture('desktop_recovery_event', { reason: 'blank_screen', action: 'reload' }, { surface: 'desktop' });
      }
    } catch {
      // A navigation can destroy the JS context. Only positive checks warrant a reload.
      if (generation === attempt) reset();
    }
  }
  contents.on('did-finish-load', schedule);
  contents.on('did-start-loading', reset);
  win.on('show', schedule);
  win.on('restore', schedule);
  win.on('focus', () => {
    focuses++;
    if (deferred) schedule();
  });
  win.on('closed', () => { done = true; reset(); });
  schedule();
}
