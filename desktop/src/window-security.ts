import type { BrowserWindow, Session } from 'electron';
import { isAllowedWebExternalUrl } from '../../shared/external-urls.ts';

export function isUiUrl(raw: string, origin: string) {
  try {
    const url = new URL(raw);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password &&
      url.origin === origin;
  } catch {
    return false;
  }
}

export function allowPopupTarget(raw: string, origin: string) {
  if (!isAllowedWebExternalUrl(raw)) return false;
  const url = new URL(raw);
  if (url.username || url.password) return false;
  if (isUiUrl(raw, origin)) return url.pathname.startsWith('/api/');
  return true; // Only the system browser handles validated external web links.
}

export function secureWindow(win: BrowserWindow, origin: string, defaultSession: Session,
  openExternal: (url: string) => Promise<void>) {
  const contents = win.webContents;
  const permitted = (permission: string) => permission === 'clipboard-sanitized-write' || permission === 'fullscreen';
  for (const session of new Set([defaultSession, contents.session])) {
    session.setDevicePermissionHandler(() => false);
    session.setPermissionCheckHandler((sender, permission, requestingOrigin, details) =>
      sender === contents && details.isMainFrame && permitted(permission) && isUiUrl(requestingOrigin, origin));
    session.setPermissionRequestHandler((sender, permission, callback, details) =>
      callback(sender === contents && permitted(permission) &&
        details.isMainFrame && isUiUrl(details.requestingUrl, origin)));
  }
  const guard = (event: { url: string; preventDefault(): void }) => {
    if (!isUiUrl(event.url, origin)) event.preventDefault();
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (allowPopupTarget(url, origin)) void openExternal(url).catch(() => undefined);
    return { action: 'deny' };
  });
}
