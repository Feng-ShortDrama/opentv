import { once } from 'node:events';
import { createServer } from 'node:http';
import { test, expect } from './fixture.mjs';

test.use({ nativeShell: true });

const count = page => page.evaluate(async () =>
  (await window.__OPENTV_DESKTOP__.canvasDrafts({ action: 'list', scope: 'local' })).keys.length);

async function start(desktop, response) {
  const session = await desktop.start();
  const { app, page, ui } = session;
  await ui('new-canvas-card').click();
  await expect(page.locator('.react-flow')).toBeVisible();
  const dialogs = await app.evaluateHandle(({ dialog }, response) => {
    const messages = [];
    dialog.showMessageBox = async (...args) => {
      messages.push(args.at(-1).message);
      return { response };
    };
    return messages;
  }, response);
  await page.route('**/api/projects/*/canvases/*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 503, json: {} }) : route.continue());
  await page.locator('.otv-rail').getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.otv-menu-node-item').getByText('Video', { exact: true }).click();
  await expect(ui('retry-canvas-save')).toBeVisible();
  await expect.poll(() => count(page)).toBe(1);
  return { ...session, dialogs };
}

test('Stay keeps a failed edit through an unrelated pagehide', async ({ desktop }) => {
  const { app, page, dialogs, stop, ui } = await start(desktop, 0);
  await page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); });
  await expect.poll(() => dialogs.jsonValue()).toHaveLength(1);
  // Force an unrelated navigation through Chromium's unload veto, without
  // asking the canvas guard to discard the edit.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.once('will-prevent-unload', event => event.preventDefault());
  });
  await page.reload();
  await expect(ui('canvas-draft-restore')).toBeVisible({ timeout: 5000 });
  expect(await count(page)).toBe(1);
  await ui('canvas-draft-discard').click();
  await expect.poll(() => count(page)).toBe(0);
  await stop();
});

test('offline draft IPC survives sidecar death and discard commits before a port change', async ({ desktop }) => {
  const { page, runtime, origin, ui } = await start(desktop, 1);
  process.kill(runtime.pid, 'SIGKILL');
  await page.waitForFunction(async () => !await window.__OPENTV_DESKTOP__.getAppInfo(), {}, { polling: 25 });
  // Reserve the old port during the supervised restart. Never serve the old UI.
  const blocker = createServer((_, response) => { response.writeHead(503); response.end(); });
  blocker.listen(Number(new URL(origin).port), '127.0.0.1');
  await once(blocker, 'listening');
  try {
    await page.waitForURL(url => url.hostname === '127.0.0.1' && url.origin !== origin);
    await expect(page.locator('.react-flow')).toBeVisible();
    expect(await count(page)).toBe(0);
    await expect(ui('canvas-draft-restore')).toHaveCount(0);
  } finally {
    blocker.closeAllConnections();
    blocker.close();
  }
});
