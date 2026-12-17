import { once } from 'node:events';
import { windowAction, windowTool } from './window.mjs';

export async function closePackagedApp(app, page, timeout = 8000, executablePath, { platform = process.platform, ...tool } = {}) {
  if (!app?.pid || app.exitCode !== null || app.signalCode) return;
  const exited = once(app, 'exit');
  const mac = platform === 'darwin' && executablePath;
  if (mac) {
    // Compile before the quit deadline starts. A compiler failure still kills the app.
    try {
      await windowTool(tool);
    } catch (error) {
      app.kill('SIGKILL');
      await exited;
      throw error;
    }
    if (app.exitCode !== null || app.signalCode) return;
  }
  const kill = setTimeout(() => app.kill('SIGKILL'), timeout);
  // Let before-quit stop the sidecar before removing the isolated home.
  if (mac) {
    // Closing the last window leaves a running macOS app. Ask the OS to quit it.
    try {
      await windowAction(app.pid, executablePath, 'Close', timeout, tool);
    } catch (error) {
      app.kill('SIGKILL');
      await exited.finally(() => clearTimeout(kill));
      throw error;
    }
  } else if (page && !page.isClosed()) {
    void page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); }).catch(() => {});
  } else {
    app.kill();
  }
  await exited.finally(() => clearTimeout(kill));
}
