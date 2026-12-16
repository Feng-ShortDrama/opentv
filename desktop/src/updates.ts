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

interface UpdateOptions {
  updateUrl: string;
  packaged: boolean;
  userData: string;
  promptRelease: (version: string) => Promise<'open' | 'skip' | 'later'>;
  openExternal: (url: string) => Promise<void>;
  confirmRestart: (version: string) => Promise<boolean>;
  restartAndInstall: (updater: Updater) => Promise<void>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  signed?: () => Promise<boolean>;
  load?: () => Promise<Updater>;
}

export async function checkDesktopUpdate({
  updateUrl, packaged, userData, promptRelease, openExternal, confirmRestart, restartAndInstall,
  platform = process.platform, env = process.env, signed = hasDeveloperId,
  load = async () => (await import('electron-updater')).default.autoUpdater,
}: UpdateOptions): Promise<void> {
  if (!packaged) return;
  try {
    const canInstall = platform === 'darwin' && await signed();
    if (!canInstall) {
      // Until NSIS has a trusted publisher and AppImage verifies a signed
      // manifest, only inspect metadata. Never use release-provided URLs.
      const nsis = platform === 'win32' && !env.PORTABLE_EXECUTABLE_FILE;
      const appImage = platform === 'linux' && Boolean(env.APPIMAGE);
      if (!nsis && !appImage) return;
    }

    const updater = await load();
    updater.on('error', () => {});
    updater.autoDownload = canInstall;
    updater.autoInstallOnAppQuit = false;
    const result = await updater.checkForUpdates();
    if (!result?.isUpdateAvailable) return;
    if (canInstall) {
      if (!result.downloadPromise) return;
      await result.downloadPromise;
    }
    const version = displayVersion(result.updateInfo.version);
    if (!version) return;

    if (!canInstall) {
      // Candidates and releases can share userData and the same version number.
      const file = path.join(userData, updateUrl.endsWith('/test/') ? 'skipped-test-release.txt' : 'skipped-release.txt');
      if (await readFile(file, 'utf8').catch(() => '') === version) return;
      const choice = await promptRelease(version);
      if (choice === 'skip') await writeFile(file, version, 'utf8');
      if (choice === 'open') {
        const release = version.replace(/^v/, '');
        const suffix = platform === 'win32' ? 'win-x64-setup.exe' : 'linux-x86_64.AppImage';
        await openExternal(new URL(`${release}/OpenTV-${release}-${suffix}`, updateUrl).href);
      }
      return;
    }

    if (await confirmRestart(version)) await restartAndInstall(updater);
  } catch {
    // A missing manifest or offline host must not block work.
  }
}
