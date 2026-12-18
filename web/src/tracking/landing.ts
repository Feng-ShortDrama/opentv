export interface RawLandingSnapshot {
  readonly search: string;
  readonly hostname: string;
  readonly referrer: string;
  readonly capturedAt: string;
}

export function captureInitialLanding(): RawLandingSnapshot | null {
  try {
    if (typeof window === 'undefined') return null;
    return {
      search: window.location?.search ?? '',
      hostname: window.location?.hostname ?? '',
      referrer: typeof document !== 'undefined' ? (document.referrer ?? '') : '',
      capturedAt: new Date().toISOString(),
    };
  } catch {
    // fail-open: browser policy can deny location access. Omit attribution without logging a URL.
    return null;
  }
}
