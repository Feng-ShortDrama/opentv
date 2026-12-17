import type { BrowserWindow, IpcMainInvokeEvent, WebFrameMain } from 'electron';
import type { DraftKey, DraftRequest, DraftResponse } from '../../shared/canvas-drafts.ts';
import { isUiUrl } from './window-security.ts';

interface Editor {
  url: string;
  frame: WebFrameMain;
  removals: Map<string, () => void>;
}
const editors = new WeakMap<BrowserWindow, Editor>();

// Grant only draft access to the document that actually committed while the
// sidecar was live. Never trust a fresh navigation to a vacated loopback port.
export function watchDraftFrame(win: BrowserWindow, current: () => string | undefined) {
  const web = win.webContents;
  const reset = () => { editors.delete(win); };
  web.on('did-navigate', (_, url) => {
    reset();
    if (isUiUrl(url, current())) editors.set(win, { url, frame: web.mainFrame, removals: new Map() });
  });
  web.on('render-process-gone', reset);
  web.on('destroyed', reset);
}

type Run = (request: DraftRequest) => DraftResponse;

export function draftHandler(window: () => BrowserWindow | null, load: () => Promise<Run>) {
  return async ({ sender, senderFrame }: IpcMainInvokeEvent, request: DraftRequest) => {
    const win = window();
    const editor = win && editors.get(win);
    if (!win || !editor || win.isDestroyed() || sender !== win.webContents || !senderFrame ||
        senderFrame !== editor.frame || senderFrame !== sender.mainFrame || !isUiUrl(senderFrame.url, editor.url)) {
      throw new Error('Untrusted canvas draft caller');
    }
    const run = await load();
    if (editors.get(win) !== editor || win !== window() || win.isDestroyed()) throw new Error('Canvas editor changed');
    const result = run(request);
    if (request.action !== 'list' && request.action !== 'read') {
      const { removals } = editor;
      const key: DraftKey = [...request.key];
      removals.delete(JSON.stringify(key));
      if (request.action === 'claim') key[4] = request.writer;
      if (request.action !== 'remove') {
        // Retain only a key, never a graph or an IPC event.
        removals.set(JSON.stringify(key), removal(run, key));
      }
    }
    return result;
  };
}

function removal(run: Run, key: DraftKey) {
  return () => { run({ action: 'remove', key }); };
}

// If Chromium cannot acknowledge the discard before forced destruction,
// delete the pre-dialog writes directly in the same profile database.
export function snapshotDrafts(win: BrowserWindow) {
  const editor = editors.get(win);
  const snapshot = Array.from(editor?.removals ?? []);
  return () => {
    if (!editor || editors.get(win) !== editor) return;
    for (const [slot, remove] of snapshot) {
      if (editor.removals.get(slot) !== remove) continue;
      remove();
      editor.removals.delete(slot);
    }
  };
}
