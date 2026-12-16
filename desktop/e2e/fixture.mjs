import { test as base, expect, _electron } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { checkBudgets } from '../scripts/budgets.cjs';
import { readRuntime, tempDirectory } from './lifecycle.mjs';
import { dirname, join } from 'node:path';
import { randomInt } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pkg from '../package.json' with { type: 'json' };

export { expect };
export const candidate = process.env.OPENTV_API_ENV === 'test';
export const missing = process.env.OPENTV_E2E_MEDIA === 'missing';
export const version = process.env.OPENTV_E2E_VERSION || pkg.version;
export const platform = { win32: 'windows', darwin: process.arch === 'x64' ? 'macos-x64' : 'macos' }[process.platform] ?? process.platform;

export function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code !== 'ESRCH') throw error; return false; }
}

export async function checkStopped(runtime, file) {
  await expect.poll(() => alive(runtime.pid)).toBe(false);
  expect(existsSync(file)).toBe(false);
  await expect(fetch(runtime.origin + '/api/health', { signal: AbortSignal.timeout(3000) })).rejects.toThrow();
}

export function launchOptions(executablePath, home) {
  const linux = process.platform === 'linux';
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, AMR_HOME: join(home, 'vela'),
    XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    OPENTV_HOME: join(home, '.opentv'), OPENTV_CONFIG_PATH: join(home, 'config.json'),
    OPENTV_PROJECTS_DIR: join(home, 'projects'),
    OPENTV_RUNTIME_PATH: join(home, '.opentv',
      candidate ? 'desktop-candidate/test' : process.env.OPENTV_UPDATE_CHANNEL === 'test' ? 'desktop-candidate/prod' : '.',
      'runtime.json'),
    OPENTV_API_ENV: candidate ? 'prod' : 'test', // Runtime input cannot change the build.
    OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off', OPENTV_SKILLS_SOURCE: 'repository',
    OPENTV_PORT: String(randomInt(20000, 45000)),
    ...(linux ? { PATH: '', LANG: 'C.UTF-8' } : {}),
  };
  if (process.env.OPENTV_E2E_MEDIA !== 'override') {
    delete env.FFMPEG_PATH;
    delete env.FFPROBE_PATH;
  }
  return {
    executablePath, env, timeout: 45_000,
    chromiumSandbox: process.env.OPENTV_E2E_NO_SANDBOX !== '1',
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-gpu', '--noerrdialogs',
      ...(linux ? ['--ozone-platform=headless'] : [])],
  };
}

export const test = base.extend({
  desktop: async ({}, use, testInfo) => {
    const executable = await realpath(process.env.OPENTV_E2E_EXE);
    const home = await tempDirectory('opentv-ui-');
    const options = launchOptions(executable, home);
    const { env } = options;
    const config = candidate ? join(env.OPENTV_HOME, 'desktop-candidate', 'test', 'config.json') : env.OPENTV_CONFIG_PATH;
    const errors = [];
    const linux = process.platform === 'linux';
    let current;
    async function start({ locale = 'en-US', settings, providers, activation, measure } = {}) {
      expect(current).toBeUndefined();
      if (!existsSync(config)) {
        for (const dir of [dirname(config), env.APPDATA, env.LOCALAPPDATA]) await mkdir(dir, { recursive: true });
        await writeFile(config, JSON.stringify({ settings: { locale, telemetryEnabled: false, ...settings }, providers }));
      }
      const started = performance.now();
      const app = await _electron.launch({ ...options, args: activation ? [...options.args, activation] : options.args });
      const child = app.process();
      current = { app, child };
      app.context().on('weberror', e => errors.push(e.error().message));
      await app.evaluate(() => {
        process.on('uncaughtExceptionMonitor', error => console.error('Uncaught exception:', error.message));
      });
      app.on('console', message => {
        if (message.text().startsWith('Uncaught exception:')) errors.push(message.text());
      });
      const page = await app.firstWindow({ timeout: 60_000 });
      page.setDefaultTimeout(30_000);
      const ui = id => page.getByTestId(id);
      let healthyMs;
      if (linux && measure) {
        // The first window may still be displaying the local startup page.
        await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { waitUntil: 'commit' });
        const probe = await page.request.get(new URL('/api/health', page.url()).href);
        expect((await probe.json()).ok).toBe(true);
        healthyMs = Math.ceil(performance.now() - started);
      }
      await (activation ? page.locator('.react-flow') : ui('home-view')).waitFor();
      if (linux && measure) checkBudgets(measure, { healthyMs, homeMs: Math.ceil(performance.now() - started) });
      const origin = new URL(page.url()).origin;
      expect(new URL(origin).hostname).toBe('127.0.0.1');
      const info = await page.evaluate(() => window.__OPENTV_DESKTOP__.getAppInfo());
      expect(info).toMatchObject({ appVersion: version, isPackaged: true, projectsDir: env.OPENTV_PROJECTS_DIR });
      const runtime = await readRuntime(env.OPENTV_RUNTIME_PATH, origin);
      expect(alive(runtime.pid)).toBe(true);
      const health = await (await page.request.get(origin + '/api/health')).json();
      expect(health).toMatchObject({ ok: true, version, projectsDir: info.projectsDir, ffmpegAvailable: !missing });
      await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
      const second = async (...args) => {
        const flags = [...options.args, ...args];
        if (!options.chromiumSandbox) flags.unshift('--no-sandbox');
        await promisify(execFile)(executable, flags, { env, timeout: 20_000 });
      };
      async function stop() {
        let lastRuntime = runtime;
        const closed = process.platform === 'darwin' ? page.waitForEvent('close') : app.waitForEvent('close', { timeout: 20_000 });
        await page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); });
        if (process.platform === 'darwin') {
          await closed;
          await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);
          const opened = app.waitForEvent('window');
          await app.evaluate(({ app }) => { app.emit('activate'); });
          const restored = await opened;
          await restored.getByTestId('home-view').waitFor();
          lastRuntime = await readRuntime(env.OPENTV_RUNTIME_PATH, new URL(restored.url()).origin);
          if (lastRuntime.pid !== runtime.pid) expect(alive(runtime.pid)).toBe(false);
          await app.close();
        }
        await closed;
        current = undefined;
        await expect.poll(() => child.exitCode).toBe(0);
        await checkStopped(lastRuntime, env.OPENTV_RUNTIME_PATH);
        expect(errors).toEqual([]);
      }
      async function switchEnvironment(next) {
        // Keep the persisted selection and actual shutdown. The runner must
        // launch the next process so it can attach its own inspector.
        await app.evaluate(({ dialog, app }) => {
          dialog.showMessageBox = async () => ({ response: 1 });
          app.relaunch = () => {};
        });
        await Promise.all([
          app.waitForEvent('close', { timeout: 20_000 }),
          page.evaluate(value => { void window.__OPENTV_DESKTOP__.switchApiEnvironment(value); }, next),
        ]);
        current = undefined;
        await checkStopped(runtime, env.OPENTV_RUNTIME_PATH);
        env.OPENTV_RUNTIME_PATH = join(env.OPENTV_HOME, 'desktop-candidate', next, 'runtime.json');
      }
      return { app, page, origin, health, ui, stop, second, runtime, switchEnvironment };
    }
    try {
      await use({ home, start, executable, env, config });
      expect(errors).toEqual([]);
    } finally {
      if (current) {
        const page = current.app.windows()[0];
        if (page && testInfo.status !== testInfo.expectedStatus) {
          await testInfo.attach('last-window', {
            body: await page.screenshot({ timeout: 5000 }).catch(() => Buffer.alloc(0)), contentType: 'image/png',
          });
        }
        await current.app.close().catch(() => current.child.kill());
      }
      await rm(home, { recursive: true, force: true, maxRetries: 5 });
    }
  },
});
