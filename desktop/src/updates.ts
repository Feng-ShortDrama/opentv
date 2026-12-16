import type { AppUpdater } from 'electron-updater';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

type Updater = Pick<AppUpdater, 'autoDownload' | 'autoInstallOnAppQuit' | 'disableWebInstaller' |
  'isUpdateSupported' | 'setFeedURL' | 'on' | 'checkForUpdates' | 'quitAndInstall'>;

export function createShutdown(stop: () => Promise<void>, quit: () => void, showInstallError: () => void) {
  let state: 'running' | 'stopping' | 'stopped' = 'running';

  async function shutdown(updater?: Updater) {
    if (state !== 'running') return;
    state = 'stopping';
    try {
      await stop();
    } catch {
      state = 'stopped';
      if (updater) {
        // NSIS also listens for normal quit. A failed restart must not install.
        updater.autoInstallOnAppQuit = false;
        showInstallError();
      }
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
      updater.autoInstallOnAppQuit = false;
      showInstallError();
      quit();
    };
    try {
      // Squirrel can report an error after quitAndInstall returns.
      updater.on('error', fail);
      // NSIS needs silent mode plus explicit relaunch. Squirrel ignores both arguments.
      updater.quitAndInstall(true, true);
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

const RELEASES = 'https://releases.open-design.ai/opentv/desktop/stable/';

// isUpdateSupported runs before autoDownload. Only accept version-relative
// artifacts from the packaged generic feed. electron-updater verifies SHA-512
// and, once configured in app-update.yml, the NSIS publisher signature.
function restrictDownloads(updater: Updater, platform: NodeJS.Platform) {
  const supported = updater.isUpdateSupported;
  updater.disableWebInstaller = true;
  updater.isUpdateSupported = info => {
    const { version, files } = info;
    // The updater calls this guard before comparing versions. A rollback can
    // temporarily restore the original 0.1.0 feed while newer clients check.
    const prefixes = [`${version}/OpenDesign-TV-${version}-`];
    if (version === '0.1.0') prefixes.push('0.1.0/OpenTV-0.1.0-');
    const allowed = platform === 'win32' ? ['win-x64-setup.exe'] :
      ['mac-arm64.zip', 'mac-x64.zip', 'mac-arm64.dmg', 'mac-x64.dmg'];
    if (!displayVersion(version) || 'packages' in info || !Array.isArray(files) || !files.length ||
        !files.every(file => prefixes.some(prefix => allowed.some(name => file.url === prefix + name)) &&
          typeof file.sha512 === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(file.sha512) &&
          !file.isAdminRightsRequired)) {
      throw new Error('Invalid desktop update metadata');
    }
    return supported(info);
  };
}

type UpdateNotice = 'development' | 'unsupported' | 'current' | 'failed' | 'download' | 'open';

interface UpdateOptions {
  notify: (notice: UpdateNotice) => Promise<void>;
  packaged: boolean;
  candidate?: boolean;
  userData: string;
  promptRelease: (version: string) => Promise<'open' | 'skip' | 'later'>;
  openExternal: (url: string) => Promise<void>;
  nativeMacUpdater: NodeJS.EventEmitter;
  showReady: (version: string, restart: () => void) => void;
  confirmRestart: (version: string) => Promise<boolean | undefined>;
  restartAndInstall: (updater: Updater) => Promise<void>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  signed?: () => Promise<boolean>;
  load?: () => Promise<Updater>;
}

export function createDesktopUpdates({
  packaged, candidate = false, userData, promptRelease, openExternal, confirmRestart, restartAndInstall, notify,
  showReady, nativeMacUpdater,
  platform = process.platform, env = process.env, signed = hasDeveloperId,
  load = async () => {
    const { autoUpdater } = (await import('electron-updater')).default;
    // The updater uses its own Electron session. Keep redirects on the stable feed too.
    autoUpdater.netSession.webRequest.onBeforeRequest(({ url }, done) => {
      done({ cancel: !url.startsWith(RELEASES) });
    });
    return autoUpdater;
  },
}: UpdateOptions) {
  let updater: Updater | undefined;
  let pending: Promise<void> | undefined;
  let manual = false;
  let downloaded: string | undefined;
  let macReady: Promise<boolean> | undefined;
  const prompted = new Set<string>();
  const enabled = packaged && !candidate;

  async function run(): Promise<UpdateNotice | void> {
    if (!enabled) return 'development';
    const portable = platform === 'win32' && Boolean(env.PORTABLE_EXECUTABLE_FILE || env.PORTABLE_EXECUTABLE_DIR);
    const canInstall = (platform === 'darwin' && await signed()) || (platform === 'win32' && !portable);
    if (!canInstall && !portable && !(platform === 'linux' && env.APPIMAGE)) return 'unsupported';

    if (!updater) {
      updater = await load();
      updater.on('error', () => {});
      updater.autoInstallOnAppQuit = canInstall;
      if (canInstall) restrictDownloads(updater, platform);
      // The standalone portable target can omit app-update.yml.
      if (portable) updater.setFeedURL(RELEASES);
      if (platform === 'darwin') {
        // MacUpdater emits before handing the ZIP to Squirrel. Its download
        // promise only confirms the local transfer, not native verification.
        updater.on('update-downloaded', () => {
          macReady = once(nativeMacUpdater, 'update-downloaded', { signal: AbortSignal.timeout(120_000) })
            .then(() => true, () => false);
        });
      }
    }
    // A second download can clear electron-updater's entire pending directory.
    // Pin the verified installer (or Squirrel's staged app) until this process exits.
    if (downloaded) {
      updater.autoDownload = false;
      if (!manual) await updater.checkForUpdates().catch(() => {});
      if (manual && await confirmRestart(downloaded)) await restartAndInstall(updater);
      return;
    }
    updater.autoDownload = canInstall;
    const result = await updater.checkForUpdates();
    if (!result) return 'failed';
    if (!result.isUpdateAvailable) return 'current';
    const version = displayVersion(result.updateInfo.version);
    if (canInstall) {
      try {
        if (!result.downloadPromise) return 'download';
        await result.downloadPromise;
        if (platform === 'darwin' && !await macReady) return 'download';
        downloaded = version;
      } catch {
        return 'download';
      } finally {
        macReady = undefined;
      }
    }
    if (!version) return 'failed';
    if (!canInstall) {
      if (!manual && prompted.has(version)) return;
      const file = path.join(userData, 'skipped-release.txt');
      const skipped = await readFile(file, 'utf8').catch(() => '');
      if (!manual && skipped === version) return;
      const choice = await promptRelease(version);
      prompted.add(version);
      if (choice === 'skip') await writeFile(file, version, 'utf8');
      if (choice === 'open') {
        const installer = platform === 'win32' ? 'OpenDesign-TV-win-x64-setup.exe' : 'OpenDesign-TV-linux-x86_64.AppImage';
        try {
          await openExternal(RELEASES + 'latest/' + installer);
        } catch {
          return 'open';
        }
      }
      return;
    }

    if (manual) {
      if (await confirmRestart(version)) await restartAndInstall(updater);
    } else {
      const ready = updater;
      showReady(version, () => { void restartAndInstall(ready); });
    }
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
