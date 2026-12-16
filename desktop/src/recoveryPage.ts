import type { BrowserWindow, dialog } from 'electron';
import type { startDiagnostics } from './observability.ts';

export type Incident = { type: 'Renderer' | 'Sidecar'; reason: string };
type Diagnostics = Pick<ReturnType<typeof startDiagnostics>, 'incidentId' | 'exportArchive' | 'openLogs'>;
// Electron also reports modal crashes on app. Keep the original workspace
// failure available to the native fallback even after the modal is destroyed.
const recoveryContents = new WeakSet<BrowserWindow['webContents']>();
export function isRecoveryPage(contents: BrowserWindow['webContents']) {
  return recoveryContents.has(contents);
}

const logsUrl = 'https://recovery.invalid/logs';
const retryUrl = 'https://recovery.invalid/retry';
const exportUrl = 'https://recovery.invalid/export';

// A sandboxed child with no preload keeps unsaved canvas edits intact, even when
// the service is offline. No action needs an IPC endpoint or a live server.
export function showRecoveryPage(
  Window: typeof BrowserWindow, dialogs: typeof dialog, parent: BrowserWindow,
  diagnostics: Diagnostics, incident: Incident, zh: boolean,
  retry: () => Promise<void>, onDismiss: () => void,
) {
  const service = incident.type === 'Sidecar';
  const title = service
    ? (zh ? '本地服务无法连接' : 'Local service unavailable')
    : (zh ? '无法显示工作区' : 'Workspace unavailable');
  const detail = incident.reason === 'oom' || incident.reason === 'memory-eviction'
    ? (zh ? '内存不足。请关闭其他应用后重试。' : 'Memory ran low. Close other apps and try again.')
    : (zh ? '自动恢复已暂停。可以手动重试，或导出诊断包以便排查。' : 'Automatic recovery paused. Try again or export diagnostics for support.');
  const button = service ? (zh ? '重启本地服务' : 'Restart service') : (zh ? '重新加载' : 'Reload workspace');
  const exportLabel = zh ? '导出诊断包' : 'Export diagnostics';
  const logsLabel = zh ? '打开日志文件夹' : 'Open logs folder';
  const page = new Window({
    parent, modal: true, width: 560, height: 360, title: 'OpenDesign TV', show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  recoveryContents.add(page.webContents);
  let busy = false;
  async function act(url: string) {
    if (busy || parent.isDestroyed() || page.isDestroyed()) return;
    busy = true;
    try {
      if (url === retryUrl) {
        await retry();
      } else if (url === exportUrl) {
        await diagnostics.exportArchive(undefined, page);
      } else if (url === logsUrl) {
        await diagnostics.openLogs();
      }
    } catch {
      if (!parent.isDestroyed() && !page.isDestroyed()) {
        dialogs.showErrorBox('OpenDesign TV', zh ? '操作失败，请重试。' : 'Action failed. Please try again.');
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
      type: 'info', message: title, detail: detail + '\n' + diagnostics.incidentId,
      buttons: [zh ? '取消' : 'Cancel', button, exportLabel, logsLabel], defaultId: 1, cancelId: 0,
    }).catch(() => ({ response: 0 }));
    if (parent.isDestroyed()) return;
    if (result.response === 1) await retry();
    else {
      if (result.response === 2) await diagnostics.exportArchive(undefined, parent);
      if (result.response === 3) await diagnostics.openLogs();
      onDismiss();
    }
  };
  page.webContents.on('render-process-gone', () => void fallback());
  const reason = incident.reason.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const html = `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>OpenDesign TV</title><style>
    body{color-scheme:light dark;font:15px/1.5 system-ui;margin:32px;color:CanvasText;background:Canvas}
    h1{font-size:23px}code{display:block;font-size:12px;opacity:.75;margin:20px 0 30px}
    a{display:inline-block;padding:8px 10px;margin:0 6px 6px 0;font-size:14px;text-decoration:none;border-radius:8px;color:inherit;border:1px solid GrayText}
    a:first-of-type{background:CanvasText;color:Canvas;border-color:CanvasText}
    </style><h1>${title}</h1><p>${detail}</p><code>${reason} · ${diagnostics.incidentId}</code>
    <a href="${retryUrl}">${button}</a><a href="${exportUrl}">${exportLabel}</a><a href="${logsUrl}">${logsLabel}</a></html>`;
  if (!parent.isVisible()) parent.show();
  void page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    .then(() => { if (!page.isDestroyed()) page.show(); }, fallback);
  return page;
}
