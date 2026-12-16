import { once } from 'node:events';

export async function closePackagedApp(app, page, timeout = 8000) {
  if (!app?.pid || app.exitCode !== null || app.signalCode) return;
  const exited = once(app, 'exit');
  const kill = setTimeout(() => app.kill('SIGKILL'), timeout);
  // Let before-quit stop the sidecar before removing the isolated home.
  if (page && !page.isClosed()) {
    void page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); }).catch(() => {});
  } else {
    app.kill();
  }
  await exited.finally(() => clearTimeout(kill));
}
