let latchedHostChrome: boolean | null = null;

/**
 * Detects whether OpenTV was booted inside an external host split pane (e.g. DSH `?hostChrome=1`).
 * Latches in memory so client-side React Router transitions preserve host-chrome layout.
 */
export function isHostChromeMode(): boolean {
  if (latchedHostChrome !== null) return latchedHostChrome;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('hostChrome') === '1') {
      latchedHostChrome = true;
      return true;
    }
  } catch {
    // ignore
  }
  latchedHostChrome = false;
  return false;
}
