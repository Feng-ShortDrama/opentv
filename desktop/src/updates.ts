import type { AppUpdater, Logger } from 'electron-updater';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { classifyTrackingError } from '../../shared/tracking-config.ts';
import type { UpdateErrorCategory, UpdateEvent, UpdateTrigger } from './updateTracking.ts';

type Report = (event: UpdateEvent) => void;

function updateErrorCategory(error: unknown): UpdateErrorCategory {
  const { code, message, statusCode } = (error ?? {}) as NodeJS.ErrnoException & { statusCode?: number };
  const detail = `${code ?? ''} ${typeof error === 'string' ? error : message ?? ''}`;
  if (/checksum|sha(?:2|256|512).*mismatch|digest mismatch/i.test(detail)) return 'checksum';
  if (/signature|code ?sign|not signed|unsigned|signed incorrectly/i.test(detail)) return 'signature';
  if (/\b(ENOSPC|EDQUOT|EACCES|EPERM|EROFS|EIO)\b|no space|disk full|out of space/i.test(detail)) return 'disk';
  if (statusCode || /ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENET|EHOST|net::ERR_|offline|http error|socket hang up/i.test(detail)) return 'network';
  return ['network', 'timeout'].includes(classifyTrackingError(error)) ? 'network' : 'other';
}

function failure(error?: unknown) {
  return { outcome: 'failure', error_category: updateErrorCategory(error) } as const;
}

// electron-updater 6.8 exposes no mode in downloadPromise. Observe the
// range transfer and full fallback locally. Only the final boolean leaves here.
function observeDownloadMode(logger: Logger, setDifferential: (value: boolean) => void): Logger {
  return {
    info(message) {
      if (typeof message === 'string' && message.startsWith('Differential download:')) setDifferential(true);
      logger.info(message);
    },
    error(message) {
      if (typeof message === 'string' && message.startsWith('Cannot download differentially,')) setDifferential(false);
      logger.error(message);
    },
    warn: logger.warn.bind(logger),
    debug: logger.debug?.bind(logger),
  };
}

type Updater = Pick<AppUpdater, 'logger' | 'allowDowngrade' | 'autoDownload' | 'autoInstallOnAppQuit' | 'disableWebInstaller' |
  'isUpdateSupported' | 'setFeedURL' | 'once' | 'on' | 'checkForUpdates' | 'quitAndInstall'>;

interface InstallTracking {
  report: Report;
  flush: () => Promise<unknown> | undefined;
  staged: () => { updater: Updater; target: string } | undefined;
}

export function createShutdown(
  stop: () => Promise<void>, quit: () => void, showInstallError: () => void, tracking?: InstallTracking,
) {
  let state: 'running' | 'stopping' | 'stopped' = 'running';

  async function shutdown(restart?: Updater, version?: string) {
    if (state !== 'running') return;
    state = 'stopping';
    const mode = restart ? 'restart' : 'quit';
    let failed = false;
    const fail = async (error: unknown) => {
      if (failed) return;
      failed = true;
      state = 'stopped';
      if (restart) {
        // NSIS also listens for normal quit. A failed restart must not install.
        restart.autoInstallOnAppQuit = false;
        if (version) tracking?.report({ type: 'install_finished', target: version, mode, ...failure(error) });
        const flushed = tracking?.flush();
        showInstallError();
        await flushed;
      }
      quit();
    };
    try {
      await stop();
      // A download can finish during shutdown. Use the pinned version, never
      // the metadata from a later scheduled check.
      const staged = restart ? undefined : tracking?.staged();
      const target = version ?? staged?.target;
      if (target) tracking?.report({ type: 'install_started', target, mode });
      if (tracking) await tracking.flush();

      // Allow the final before-quit from Electron or Squirrel through.
      state = 'stopped';
      if (!restart) {
        if (staged) {
          // The native quit hook runs too late to await a network flush.
          staged.updater.once('error', error => tracking?.report({
            type: 'install_finished', target: staged.target, mode: 'quit', ...failure(error),
          }));
        }
        return quit();
      }

      // Squirrel can report an error after quitAndInstall returns.
      restart.on('error', fail);
      // NSIS needs silent mode plus explicit relaunch. Squirrel ignores both arguments.
      restart.quitAndInstall(true, true);
    } catch (error) {
      await fail(error);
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
    restartAndInstall: (updater: Updater, version: string) => shutdown(updater, version),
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
// and checks the NSIS signer against publisherName in app-update.yml.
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
  report?: Report;
  promptRelease: (version: string, shown: () => void) => Promise<'open' | 'skip' | 'later' | undefined>;
  openExternal: (url: string) => Promise<void>;
  nativeMacUpdater: NodeJS.EventEmitter;
  showReady: (version: string, restart: () => void, shown: () => void, failed: () => void) => void;
  confirmRestart: (version: string, shown: () => void) => Promise<boolean | undefined>;
  restartAndInstall: (updater: Updater, version: string) => Promise<void>;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  signed?: () => Promise<boolean>;
  load?: () => Promise<Updater>;
}

export function createDesktopUpdates({
  packaged, candidate = false, userData, promptRelease, openExternal, confirmRestart, restartAndInstall, notify,
  showReady, nativeMacUpdater, report,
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
  let developerId: Promise<boolean> | undefined;
  let startup: ReturnType<typeof setTimeout> | undefined;
  let updater: Updater | undefined;
  let pending: Promise<void> | undefined;
  let manual = false;
  let downloaded: string | undefined;
  let differential = false;
  let macReady: Promise<true | ReturnType<typeof failure>> | undefined;
  const prompted = new Set<string>();
  const enabled = packaged && !candidate;

  async function offerRestart(ready: Updater, target: string) {
    const prompt = { target, prompt: 'restart' } as const;
    let restart;
    try {
      restart = await confirmRestart(target, () => report?.({ type: 'prompt_shown', ...prompt }));
    } catch (error) {
      report?.({ type: 'prompt_failed', ...prompt, action: 'show', ...failure(error) });
      return 'failed' as const;
    }
    if (restart === undefined) return;
    report?.({ type: 'prompt_choice', ...prompt, choice: restart ? 'restart_install' : 'later' });
    if (restart) await restartAndInstall(ready, target);
  }

  function notifyReady(ready: Updater, target: string) {
    const prompt = { target, prompt: 'notification' } as const;
    let clicked = false;
    const restart = () => {
      if (clicked) return;
      clicked = true;
      report?.({ type: 'prompt_choice', ...prompt, choice: 'restart_install' });
      void restartAndInstall(ready, target);
    };
    const failed = () => report?.({ type: 'prompt_failed', ...prompt, action: 'show', ...failure() });
    try {
      showReady(target, restart, () => report?.({ type: 'prompt_shown', ...prompt }), failed);
    } catch {
      failed();
    }
  }

  async function run(trigger: UpdateTrigger): Promise<UpdateNotice | void> {
    if (!enabled) return 'development';
    const portable = platform === 'win32' && Boolean(env.PORTABLE_EXECUTABLE_FILE || env.PORTABLE_EXECUTABLE_DIR);
    const canInstall = (platform === 'darwin' && await (developerId ??= signed())) || (platform === 'win32' && !portable);
    if (!canInstall && !portable && !(platform === 'linux' && env.APPIMAGE)) return 'unsupported';

    // A manual check of an already staged update just opens the restart prompt.
    if (downloaded && updater && manual) return offerRestart(updater, downloaded);
    const check = { trigger, metadata_only: !canInstall || Boolean(downloaded) };
    report?.({ type: 'check_started', ...check });
    let result;
    try {
      if (!updater) {
        updater = await load();
        updater.on('error', () => {});
        updater.autoInstallOnAppQuit = canInstall;
        if (canInstall) restrictDownloads(updater, platform);
        if (canInstall && updater.logger && report) {
          updater.logger = observeDownloadMode(updater.logger, value => { differential = value; });
        }
        // The standalone portable target can omit app-update.yml.
        if (portable) updater.setFeedURL(RELEASES);
        if (platform === 'darwin') {
          // MacUpdater emits before handing the ZIP to Squirrel. Its download
          // promise only confirms the local transfer, not native verification.
          updater.on('update-downloaded', () => {
            macReady = once(nativeMacUpdater, 'update-downloaded', { signal: AbortSignal.timeout(120_000) })
              .then(() => true as const, failure);
          });
        }
      }
      // A second download can clear electron-updater's entire pending directory.
      // Pin the verified installer (or Squirrel's staged app) until this process exits.
      differential = false;
      // Channel changes in electron-updater can re-enable downgrades.
      updater.allowDowngrade = false;
      updater.autoDownload = !check.metadata_only;
      result = await updater.checkForUpdates();
    } catch (error) {
      report?.({ type: 'check_finished', ...check, ...failure(error) });
      if (downloaded && updater) return manual ? offerRestart(updater, downloaded) : undefined;
      return 'failed';
    }
    const version = displayVersion(result?.updateInfo?.version);
    const checked = { type: 'check_finished', ...check, target: version } as const;
    if (!result || (result.isUpdateAvailable && !version)) {
      report?.({ ...checked, ...failure() });
    } else {
      report?.({ ...checked, outcome: result.isUpdateAvailable ? 'available' : 'current' });
    }
    if (downloaded) return manual ? offerRestart(updater, downloaded) : undefined;
    if (!result) return 'failed';
    if (!result.isUpdateAvailable) return 'current';
    if (canInstall) {
      const start = performance.now();
      const metrics = () => ({
        type: 'download_finished', target: version, duration_ms: Math.round(performance.now() - start), differential,
      } as const);
      try {
        if (!result.downloadPromise) throw new Error('Missing download');
        await result.downloadPromise;
        if (platform === 'darwin') {
          const verified = await macReady;
          if (verified !== true) {
            report?.({ ...metrics(), ...(verified ?? failure()) });
            return 'download';
          }
        }
        downloaded = version;
        report?.({ ...metrics(), outcome: 'success' });
      } catch (error) {
        report?.({ ...metrics(), ...failure(error) });
        return 'download';
      } finally {
        macReady = undefined;
      }
    }
    if (!version) return 'failed';
    if (canInstall) {
      if (manual) return offerRestart(updater, version);
      return notifyReady(updater, version);
    }

    if (!manual && prompted.has(version)) return;
    const prompt = { target: version, prompt: 'release' } as const;
    const shown = () => report?.({ type: 'prompt_shown', ...prompt });
    let action: 'show' | 'open' | 'skip' = 'show';
    try {
      const file = path.join(userData, 'skipped-release.txt');
      const skipped = await readFile(file, 'utf8').catch(() => '');
      if (!manual && skipped === version) return;
      const choice = await promptRelease(version, shown);
      if (!choice) return;
      prompted.add(version);
      report?.({ type: 'prompt_choice', ...prompt,
        choice: choice === 'skip' ? 'skip_version' : choice === 'open' ? 'open_download' : 'later' });
      if (choice === 'later') return;
      action = choice;
      if (choice === 'skip') await writeFile(file, version, 'utf8');
      if (choice === 'open') {
        const installer = platform === 'win32' ? 'OpenDesign-TV-win-x64-setup.exe' : 'OpenDesign-TV-linux-x86_64.AppImage';
        await openExternal(RELEASES + 'latest/' + installer);
      }
    } catch (error) {
      report?.({ type: 'prompt_failed', ...prompt, action, ...failure(error) });
      return action === 'open' ? 'open' : 'failed';
    }
  }

  function check(source: UpdateTrigger) {
    // A click can join a background check, including its download and prompt.
    clearTimeout(startup);
    if (source === 'manual') manual = true;
    pending ??= run(source)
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
    startup = setTimeout(() => { void check('startup').catch(() => {}); }, 12_000);
    const recheck = () => { void check('scheduled').catch(() => {}); };
    const interval = setInterval(recheck, 4 * 60 * 60 * 1000);
    let wake: ReturnType<typeof setTimeout> | undefined;
    const resume = () => {
      clearTimeout(wake);
      wake = setTimeout(recheck, 30_000);
    };
    monitor.on('resume', resume);
    return () => {
      clearTimeout(startup);
      clearInterval(interval);
      clearTimeout(wake);
      monitor.removeListener('resume', resume);
    };
  }

  return {
    check, start,
    get manual() { return manual; },
    get staged() {
      return downloaded && updater?.autoInstallOnAppQuit ? { target: downloaded, updater } : undefined;
    },
  };
}
