import { getHost, nativePermissions, type NativeCursorOverlayPayload } from '../../host';

// Dispatch an OS-level 2.5D cursor update when running on Desktop; returns true if handled natively.
export function sendDesktopCursorOverlay(
  x: number,
  y: number,
  label: string,
  mode: 'drive' | 'guide' | 'dry-run',
  opts?: { action?: 'move' | 'click' | 'guide'; rect?: { x: number; y: number; width: number; height: number }; autoHideMs?: number },
): boolean {
  const host = getHost();
  if (host.surface !== 'desktop' || !host.available(nativePermissions)) return false;
  const payload: NativeCursorOverlayPayload = {
    action: opts?.action ?? 'move',
    space: 'viewport',
    x: Math.round(x),
    y: Math.round(y),
    label,
    mode,
    ...(opts?.rect ? { rect: opts.rect } : {}),
    autoHideMs: opts?.autoHideMs ?? 2800,
  };
  void host
    .invoke(nativePermissions, 'cursorOverlay', payload as unknown as Record<string, unknown>)
    .catch(() => { /* fail-open: native cursor overlay is purely visual */ });
  return true;
}

export async function captureDesktopWindowDataUrl(): Promise<string | null> {
  const host = getHost();
  if (host.surface !== 'desktop' || !host.available(nativePermissions)) return null;
  const shot = await host
    .invoke<string | null>(nativePermissions, 'captureWindow')
    .catch(() => { /* fail-open: desktop window capture falls back to tab share */ return null; });
  return shot?.ok && typeof shot.data === 'string' && shot.data.startsWith('data:image/') ? shot.data : null;
}

// High-contrast 2.5D pearl-titanium OpenDesign TV brand cursor for browser-only fallback
// (Desktop builds render the matching OS-level overlay via desktop/src/cursorOverlay.ts).
export function OpenSkydiveCursorSvg() {
  return (
    <svg className="otv-vc-cursor-svg" viewBox="0 0 44 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="otvWebCurLeft" x1="4" y1="3" x2="19" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="48%" stopColor="#e5edf5" />
          <stop offset="100%" stopColor="#b9c6d6" />
        </linearGradient>
        <linearGradient id="otvWebCurRight" x1="7" y1="5" x2="36" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#dce4ee" />
          <stop offset="100%" stopColor="#8492a6" />
        </linearGradient>
        <linearGradient id="otvWebCurCore" x1="11" y1="13" x2="24" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#dcff9e" />
          <stop offset="45%" stopColor="#63fe13" />
          <stop offset="100%" stopColor="#12d682" />
        </linearGradient>
      </defs>
      <path
        d="M5.8 6.8 L36.4 24.4 C38.5 25.6 38.0 28.8 35.6 29.3 L23.3 31.9 L16.5 43.2 C15.2 45.2 12.0 44.6 11.7 42.1 L4.8 9.2 C4.5 7.4 4.8 6.2 5.8 6.8 Z"
        fill="#0d1118"
        stroke="#63fe13"
        strokeOpacity="0.72"
        strokeWidth="1.15"
      />
      <path
        d="M4.2 3.8 L19.8 25.0 L13.8 39.2 C13.1 40.9 10.6 40.6 10.2 38.7 L3.6 6.2 C3.4 4.9 3.6 4.1 4.2 3.8 Z"
        fill="url(#otvWebCurLeft)"
      />
      <path
        d="M4.2 3.8 L34.6 21.4 C36.3 22.4 35.9 25.0 33.9 25.5 L19.8 25.0 Z"
        fill="url(#otvWebCurRight)"
      />
      <path
        d="M4.2 3.8 L34.6 21.4 C36.3 22.4 35.9 25.0 33.9 25.5 L20.9 27.8 L14.1 39.2 C13.2 40.8 10.6 40.5 10.2 38.7 L3.6 6.2 C3.3 4.8 3.6 4.0 4.2 3.8 Z"
        fill="none"
        stroke="rgba(10,14,20,0.82)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 13.5 L23.0 20.0 C24.0 20.6 23.8 22.1 22.6 22.4 L14.1 24.9 C13.1 25.2 12.2 24.5 12.0 23.5 L10.3 14.9 C10.1 13.8 10.8 13.0 11.6 13.5 Z"
        fill="#0a0e14"
      />
      <path
        d="M12.9 15.6 L20.9 20.2 C21.4 20.5 21.3 21.3 20.6 21.5 L14.7 23.2 C14.2 23.4 13.6 23.0 13.5 22.4 L12.3 16.5 C12.2 15.8 12.5 15.4 12.9 15.6 Z"
        fill="url(#otvWebCurCore)"
      />
      <circle cx="4.3" cy="4.0" r="1.6" fill="#63fe13" />
      <circle cx="4.3" cy="4.0" r="0.9" fill="#ffffff" />
    </svg>
  );
}
