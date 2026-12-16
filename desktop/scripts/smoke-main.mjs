import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Evaluate the packaged entry in plain ESM, without Electron or a global require.
// Stop at the first profile lookup, before creating directories or taking locks.
const electron = `
  export const app = { getPath(name) { throw new Error('Reached app.getPath: ' + name); } };
  export let autoUpdater, BrowserWindow, crashReporter, Notification, dialog, ipcMain, Menu,
    nativeTheme, powerMonitor, safeStorage, session, shell;
`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== 'electron') return nextResolve(specifier, context);
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(electron) };
  },
});
await assert.rejects(import('../dist/main.mjs'), { message: 'Reached app.getPath: appData' });
