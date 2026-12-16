import { nativeStrings, type NativeLocale } from './i18n.ts';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { BrowserWindow, dialog } from 'electron';

type Incident = {
  type: 'Renderer' | 'Sidecar' | 'Child';
  reason: string;
  processType?: string;
  exitCode?: number;
};

export function localDiagnostics(directory: string, version: string) {
  let markerWrite = Promise.resolve();
  const recent: Array<Incident & { id: string; time: string }> = [];
  return {
    record(incident: Incident) {
      const { type, reason, processType, exitCode } = incident;
      const entry = { type, reason, processType, exitCode, id: randomUUID(), time: new Date().toISOString() };
      console.warn('[opentv-recovery]', entry);
      recent.push(entry);
      if (recent.length > 30) recent.shift();
      if (incident.type === 'Renderer' && incident.reason !== 'unresponsive') {
        markerWrite = markerWrite
          .then(() => writeFile(path.join(directory, 'crash-marker.json'), JSON.stringify(entry), { mode: 0o600 }))
          .catch(() => console.warn('[opentv-recovery] could not write crash marker'));
      }
      return entry;
    },
    flush: () => markerWrite,
    archive() {
      return gzipSync(JSON.stringify({ version, platform: process.platform, arch: process.arch, recent }));
    },
  };
}

type Diagnostics = ReturnType<typeof localDiagnostics>;
const retryUrl = 'https://recovery.invalid/retry';
const exportUrl = 'https://recovery.invalid/export';

// A sandboxed child with no preload keeps unsaved canvas edits intact, even when
// the service is offline. Neither button needs an IPC endpoint or a live server.
export function showRecoveryPage(
  Window: typeof BrowserWindow, dialogs: typeof dialog, parent: BrowserWindow,
  diagnostics: Diagnostics, incident: ReturnType<Diagnostics['record']>, locale: NativeLocale,
  retry: () => Promise<void>, onDismiss: () => void,
) {
  const service = incident.type === 'Sidecar';
  const t = nativeStrings[locale];
  const title = service ? t.serviceUnavailable : t.workspaceUnavailable;
  const detail = incident.reason === 'oom' || incident.reason === 'memory-eviction' ? t.lowMemory : t.recoveryPaused;
  const button = service ? t.restartService : t.reloadWorkspace;
  const exportLabel = t.exportDiagnostics;
  const page = new Window({
    parent, modal: true, width: 560, height: 360, title: 'OpenDesign TV', show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  let busy = false;
  async function act(url: string) {
    if (busy || parent.isDestroyed() || page.isDestroyed()) return;
    busy = true;
    try {
      if (url === retryUrl) {
        await retry();
      } else if (url === exportUrl) {
        const result = await dialogs.showSaveDialog(page, {
          defaultPath: `opentv-${incident.id}.json.gz`,
        });
        if (!result.canceled && result.filePath) {
          await writeFile(result.filePath, diagnostics.archive(), { mode: 0o600 });
        }
      }
    } catch {
      if (!parent.isDestroyed() && !page.isDestroyed()) {
        dialogs.showErrorBox('OpenDesign TV', t.actionFailed);
      }
    } finally {
      busy = false;
    }
  }
  // Programmatic destroy() on successful recovery does not emit close.
  page.once('close', () => page.once('closed', onDismiss));
  page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.webContents.on('will-navigate', event => {
    event.preventDefault();
    void act(event.url);
  });
  // Never start another automatic reload loop if even the offline page fails.
  const fallback = async () => {
    if (parent.isDestroyed() || page.isDestroyed()) return;
    page.destroy();
    const result = await dialogs.showMessageBox(parent, {
      type: 'info', message: title, detail, buttons: [t.cancel, button], defaultId: 1, cancelId: 0,
    }).catch(() => ({ response: 0 }));
    if (parent.isDestroyed()) return;
    if (result.response === 1) await retry();
    else onDismiss();
  };
  page.webContents.on('render-process-gone', () => void fallback());
  const reason = incident.reason.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const html = `<!doctype html><html lang="${locale}"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>OpenDesign TV</title><style>
    body{color-scheme:light dark;font:15px/1.5 system-ui;margin:32px;color:CanvasText;background:Canvas}
    h1{font-size:23px}code{display:block;font-size:12px;opacity:.75;margin:20px 0 30px}
    a{display:inline-block;padding:9px 15px;text-decoration:none;border-radius:8px;color:inherit;border:1px solid GrayText}
    a:first-of-type{background:CanvasText;color:Canvas;border-color:CanvasText;margin-right:8px}
    </style><h1>${title}</h1><p>${detail}</p><code>${reason} · ${incident.id}</code>
    <a href="${retryUrl}">${button}</a><a href="${exportUrl}">${exportLabel}</a></html>`;
  if (!parent.isVisible()) parent.show();
  void page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    .then(() => { if (!page.isDestroyed()) page.show(); }, fallback);
  return page;
}
