import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: 'error', listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean;
    downloadPromise?: Promise<string[]> | null;
    updateInfo: { version: string };
  } | null>;
  downloadUpdate(): Promise<string[]>;
  quitAndInstall(): void;
}

export function createShutdown(stop: () => Promise<void>, quit: () => void, showInstallError: () => void) {
  let state: 'running' | 'stopping' | 'stopped' = 'running';

  async function shutdown(updater?: Updater) {
    if (state !== 'running') return;
    state = 'stopping';
    try {
      await stop();
    } catch {
      state = 'stopped';
      if (updater) showInstallError();
      quit();
      return;
    }

    // Allow the final before-quit from Electron or Squirrel through.
    state = 'stopped';
    if (!updater) return quit();

    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      showInstallError();
      quit();
    };
    try {
      // Squirrel can report an error after quitAndInstall returns.
      updater.on('error', fail);
      await updater.quitAndInstall();
    } catch {
      fail();
    }
  }

  return {
    get active() { return state !== 'running'; },
    quit: () => shutdown(),
    beforeQuit(event: { preventDefault(): void }) {
      if (state === 'stopped') return;
      event.preventDefault();
      void shutdown();
    },
    restartAndInstall: (updater: Updater) => shutdown(updater),
  };
}

function displayVersion(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 64) return;
  return /^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/.test(value) ? value : undefined;
}

async function hasDeveloperId(): Promise<boolean> {
  // Squirrel.Mac needs a real signature. Ad-hoc arm64 signatures do not count.
  const bundle = path.resolve(process.execPath, '../../..');
  const requirement = 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';
  try {
    await promisify(execFile)('/usr/bin/codesign', [
      '--verify', '--strict', '-R=' + requirement, bundle,
    ], { timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

const RELEASES = 'https://releases.open-design.ai/opentv/desktop/stable/latest/';

type UpdateNotice = 'development' | 'unsupported' | 'current' | 'failed' | 'download' | 'open';

interface UpdateOptions {
  notify: (notice: UpdateNotice) => Promise<void>;
  packaged: boolean;
  candidate?: boolean;
  userData: string;
  promptRelease: (version: string) => Promise<'open' | 'skip' | 'later'>;
  openExternal: (url: string) => Promise<void>;
  confirmRestart: (version: string) => Promise<boolean | undefined>;
  restartAndInstall: (updater: Updater) => Promise<void>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  signed?: () => Promise<boolean>;
  load?: () => Promise<Updater>;
}

export function createDesktopUpdates({
  packaged, candidate = false, userData, promptRelease, openExternal, confirmRestart, restartAndInstall, notify,
  platform = process.platform, env = process.env, signed = hasDeveloperId,
  load = async () => (await import('electron-updater')).default.autoUpdater,
}: UpdateOptions) {
  let updater: Updater | undefined;
  let pending: Promise<void> | undefined;
  let manual = false;
  let downloaded: string | undefined;
  const prompted = new Set<string>();
  const enabled = packaged && !candidate;

  async function run(): Promise<UpdateNotice | void> {
    if (!enabled) return 'development';
    const canInstall = platform === 'darwin' && await signed();
    if (!canInstall) {
      // Until NSIS has a trusted publisher and AppImage verifies a signed
      // manifest, only inspect metadata. Never use release-provided URLs.
      const nsis = platform === 'win32' && !env.PORTABLE_EXECUTABLE_FILE;
      const appImage = platform === 'linux' && Boolean(env.APPIMAGE);
      if (!nsis && !appImage) return 'unsupported';
    }

    if (!updater) {
      updater = await load();
      // electron-updater also emits errors for rejected checks and downloads.
      updater.on('error', () => {});
      updater.autoInstallOnAppQuit = false;
    }
    // Once Squirrel has a staged update, inspect metadata before downloading
    // again. A newer version still gets the normal signed Mac download.
    updater.autoDownload = canInstall && !downloaded;
    const result = await updater.checkForUpdates();
    if (!result) return 'failed';
    if (!result.isUpdateAvailable) return 'current';
    const version = displayVersion(result.updateInfo.version);
    if (canInstall && (!downloaded || (version && version !== downloaded))) {
      try {
        const download = downloaded ? updater.downloadUpdate() : result.downloadPromise;
        if (!download) return 'download';
        await download;
        downloaded = version;
      } catch {
        return 'download';
      }
    }
    if (!version) return 'failed';
    if (!manual && prompted.has(version)) return;

    if (!canInstall) {
      const file = path.join(userData, 'skipped-release.txt');
      const skipped = await readFile(file, 'utf8').catch(() => '');
      if (!manual && skipped === version) return;
      const choice = await promptRelease(version);
      prompted.add(version);
      if (choice === 'skip') await writeFile(file, version, 'utf8');
      if (choice === 'open') {
        const installer = platform === 'win32' ? 'OpenTV-win-x64-setup.exe' : 'OpenTV-linux-x86_64.AppImage';
        try {
          await openExternal(RELEASES + installer);
        } catch {
          return 'open';
        }
      }
      return;
    }

    const restart = await confirmRestart(version);
    if (restart !== undefined) prompted.add(version);
    if (restart) await restartAndInstall(updater);
  }

  function check(source: 'startup' | 'scheduled' | 'manual') {
    // A click can join a background check, including its download and prompt.
    if (source === 'manual') manual = true;
    pending ??= run()
      .catch(() => 'failed' as const)
      .then(notice => {
        if (manual && notice) return notify(notice);
      })
      .finally(() => {
        pending = undefined;
        manual = false;
      });
    return pending;
  }

  function start(monitor: Pick<typeof import('electron').powerMonitor, 'on' | 'removeListener'>) {
    if (!enabled) return () => {};
    void check('startup').catch(() => {});
    const recheck = () => { void check('scheduled').catch(() => {}); };
    const interval = setInterval(recheck, 4 * 60 * 60 * 1000);
    let wake: ReturnType<typeof setTimeout> | undefined;
    const resume = () => {
      clearTimeout(wake);
      wake = setTimeout(recheck, 30_000);
    };
    monitor.on('resume', resume);
    return () => {
      clearInterval(interval);
      clearTimeout(wake);
      monitor.removeListener('resume', resume);
    };
  }

  return { check, start, get manual() { return manual; } };
}
