import { resolveRuntimeStatePath } from '../../server/mcp/runtime-path.ts';
import { formatStorage, storageGroups, storageText, type StorageCommand, type StorageGroup } from '../../shared/storage.ts';
import { createInventory } from './storage.ts';
import { findActivation, parseLink, type Activation } from './activation.ts';
import { nativeStrings, resolveNativeLocale } from './i18n.ts';
import { API_ENV, desktopEnvironment } from '../../shared/api-environment.ts';
import { app, autoUpdater, BrowserWindow, Notification, dialog, ipcMain, Menu, nativeTheme, powerMonitor, shell, type BrowserWindowConstructorOptions, type MessageBoxOptions } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesktopAppInfo, DesktopMenuAction, DesktopPlatform } from './preload.ts';
import { parseUiLocale, type UiLocale } from '../../shared/ui-preferences.ts';
import { isAllowedExternalUrl, isAllowedWebExternalUrl } from '../../shared/external-urls.ts';
import { createDesktopUpdates, createShutdown } from './updates.ts';
import { createUpdateTracking } from './updateTracking.ts';
import { guardCanvasLeave } from './canvasLeave.ts';
import { readPersistedDesktopPreferences, resolveDesktopStartupTheme } from './preferences.ts';
import { DesktopSidecarManager } from './sidecar.ts';

const __filename = fileURLToPath(import.meta.url);
const srcDir = path.dirname(__filename);

function normalizePlatform(raw: NodeJS.Platform = process.platform): DesktopPlatform {
  if (raw === 'darwin' || raw === 'win32') return raw;
  return 'linux';
}

const platform = normalizePlatform(process.platform);
const candidate = desktopEnvironment?.candidate;

// Pin the 0.1.0 profile before the singleton lock, session or updater can read it.
const profileName = candidate ? 'OpenTV-Candidate' : 'OpenTV';
const profile = path.join(app.getPath('appData'), profileName);
const crashDumps = path.join(profile, 'Crashpad');
const logs = platform === 'darwin'
  ? path.join(app.getPath('home'), 'Library', 'Logs', profileName)
  : path.join(profile, 'logs');
// Recursive creation also prepares the profile on first launch.
mkdirSync(crashDumps, { recursive: true });
mkdirSync(logs, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.setPath('crashDumps', crashDumps);
app.setPath('logs', logs);

// Electron 43 takes the macOS Keychain service and Linux password store name
// from app.name during PostCreateMainMessageLoop, before ready.
if (platform !== 'win32') app.setName(profileName);
if (platform === 'win32' && app.isPackaged) app.setAppUserModelId(candidate ? 'io.opentv.desktop.candidate' : 'io.opentv.desktop');

function resolveAppRoot(): string {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const packagedRoot = resourcesPath ? path.join(resourcesPath, 'app-server') : '';
  if (app.isPackaged && packagedRoot) {
    return packagedRoot;
  }
  return path.resolve(srcDir, '..', '..');
}

function resolveProjectsDir(): string {
  return process.env.OPENTV_PROJECTS_DIR?.trim() || path.join(os.homedir(), 'OpenTVProjects');
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
  process.exit(0);
}

const appRoot = resolveAppRoot();
const projectsDir = resolveProjectsDir();
const inventory = createInventory({
  home: os.homedir(), temp: os.tmpdir(), profile, logs,
  projects: path.resolve(appRoot, projectsDir),
  cache: path.resolve(appRoot, process.env.OPENTV_TEMPLATE_CACHE_DIR?.trim() || path.join(os.homedir(), '.opentv', 'cache'),
    API_ENV === 'test' ? 'test' : '.'),
  runtime: resolveRuntimeStatePath(),
});
const sidecar = new DesktopSidecarManager({
  appRoot,
  packaged: app.isPackaged,
  projectsDir,
  appVersion: app.getVersion(),
  isPackaged: app.isPackaged,
});

function readDesktopPreferences() {
  return readPersistedDesktopPreferences({ candidateHome: candidate?.home, apiEnv: API_ENV, appRoot, env: process.env });
}

// Match the renderer's first-run default before its preference sync is available.
const startupPreferences = readDesktopPreferences();
let nativeLocale: UiLocale = startupPreferences.locale ?? 'zh-CN';

function strings() {
  return nativeStrings[resolveNativeLocale(nativeLocale, () => app.getLocale())];
}

let mainWindow: BrowserWindow | null = null;
let currentTheme: 'light' | 'dark' = 'dark';
let sidecarAppUrl: string | null = null;
const pending: Activation[] = [];
const initial = findActivation(process.argv.slice(1), Boolean(candidate));
if (initial) pending.push(initial);
let draining = false;
let opening: Promise<void> | undefined;

function enqueue(activation: Activation) {
  pending.push(activation);
  if (!app.isReady() || opening || shutdown.active) return;
  if (!mainWindow) void openMainWindow();
  else void drainActivations();
}

async function navigateTo(win: BrowserWindow, route: string) {
  focusMainWindow(win);
  let loading: Promise<void> | undefined;
  await afterCanvasSave('reload', () => {
    if (!win.isDestroyed()) loading = win.loadURL(sidecarAppUrl + route);
  });
  await loading;
}

async function drainActivations(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (pending.length && sidecarAppUrl && mainWindow && !mainWindow.isDestroyed() && !shutdown.active) {
      const activation = pending.shift()!;
      try {
        if ('route' in activation) {
          await navigateTo(mainWindow, activation.route);
          continue;
        }
        const filePath = activation.file;
        const bytes = await readFile(filePath);
        const res = await fetch(`${sidecarAppUrl}/api/projects/import?wait=1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: new Uint8Array(bytes),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = (await res.json()) as {
          project?: { id?: string; activeCanvasId?: string };
          canvas?: { id?: string };
        };
        const projectId = payload.project?.id;
        if (projectId && mainWindow && !mainWindow.isDestroyed()) {
          const canvasId = payload.canvas?.id || payload.project?.activeCanvasId;
          const route = `/projects/${encodeURIComponent(projectId)}/canvas`;
          await navigateTo(mainWindow, canvasId ? `${route}/${encodeURIComponent(canvasId)}` : route);
        }
      } catch (err) {
        const t = strings();
        dialog.showErrorBox(
          'OpenDesign TV',
          t.importFailed(err instanceof Error ? err.message : String(err)),
        );
      }
    }
  } finally {
    draining = false;
  }
}
// Installation errors can arrive after the sidecar has exited.
const updateTracking = app.isPackaged && !candidate
  ? createUpdateTracking(appRoot, app.getPath('userData'), app.getVersion())
  : undefined;
const shutdown = createShutdown(
  () => sidecar.stop(),
  () => app.quit(),
  () => dialog.showErrorBox('OpenDesign TV', strings().installFailed),
  updateTracking && { ...updateTracking, staged: () => updates?.staged },
);

let afterCanvasSave: ReturnType<typeof guardCanvasLeave>;

async function confirmDiscard(win: BrowserWindow) {
  const t = strings();
  const result = await dialog.showMessageBox(win, {
    title: 'OpenDesign TV',
    type: 'info',
    message: t.saveFailed,
    detail: t.leaveWarning,
    buttons: t.leaveButtons,
    defaultId: 0,
    cancelId: 0,
  });
  return result.response === 1;
}

function resolveDesktopIconPath(): string | undefined {
  const candidates = [
    path.resolve(srcDir, '..', 'build', 'icon.png'),
    path.resolve(appRoot, 'web', 'dist', 'icon-512.png'),
  ];
  return candidates.find((p) => existsSync(p));
}

function buildWindowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  const backgroundColor = currentTheme === 'light' ? '#f7f7f8' : '#080808';
  const iconPath = resolveDesktopIconPath();
  const base: BrowserWindowConstructorOptions = {
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'OpenDesign TV',
    ...(iconPath ? { icon: iconPath } : {}),
    backgroundColor,
    webPreferences: {
      preload: preloadPath,
      ...(candidate ? { partition: 'persist:opentv-candidate-' + API_ENV } : {}),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };

  if (platform === 'darwin') {
    return {
      ...base,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 14 },
    };
  }

  if (platform === 'win32') {
    return {
      ...base,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: backgroundColor,
        symbolColor: currentTheme === 'light' ? '#111111' : '#f5f5f5',
        height: 40,
      },
    };
  }

  return base;
}

function dispatchMenuAction(action: DesktopMenuAction): void {
  if (action === 'reload-app' && mainWindow && !mainWindow.isDestroyed()) {
    const win = mainWindow;
    void afterCanvasSave('reload', () => win.webContents.reload());
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send('opentv:menu-action', action);
  }
}

let updates: ReturnType<typeof createDesktopUpdates>;

function sendUpdateStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('opentv:update-checking', updates.manual);
  }
}

function checkForUpdates() {
  if (shutdown.active) return;
  if (updates.manual) return updates.check('manual');
  const check = updates.check('manual');
  sendUpdateStatus();
  return check.finally(sendUpdateStatus);
}

function registerIpc(): void {
  ipcMain.handle('opentv:storage', async (event, command: StorageCommand, group: StorageGroup) => {
    const win = mainWindow;
    const trusted = () => win && win === mainWindow && !win.isDestroyed() && event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame && sidecarAppUrl &&
      new URL(event.sender.getURL()).origin === new URL(sidecarAppUrl).origin;
    if (!win || !trusted()) throw new Error('Invalid storage request');
    if (command === 'scan') return inventory.scan();
    if (!storageGroups.includes(group)) throw new Error('Invalid storage group');
    if (command === 'reveal') {
      const dir = await inventory.folder(group);
      if (!dir || !trusted() || await shell.openPath(dir)) throw new Error('Folder unavailable');
      return [];
    }
    if (command !== 'clean') throw new Error('Invalid storage command');
    await inventory.clean(group, async bytes => {
      if (!trusted()) return false;
      const locale = resolveNativeLocale(nativeLocale, () => app.getLocale());
      const t = storageText[locale];
      const action = group === 'models' ? t.remove : t.clean;
      const result = await dialog.showMessageBox(win, {
        title: 'OpenDesign TV', type: 'info',
        message: `${action} · ${t[group]} (${formatStorage(bytes, locale)})`,
        detail: group === 'models' ? t.modelWarning : t.warning,
        buttons: [t.cancel, action], defaultId: 0, cancelId: 0,
      });
      return result.response === 1 && Boolean(trusted());
    });
    return inventory.scan();
  });

  ipcMain.handle('opentv:check-for-updates', event => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame) return;
    return checkForUpdates();
  });

  if (candidate) {
    ipcMain.handle('opentv:switch-api-environment', async (event, next: unknown) => {
      const win = mainWindow;
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
          (next !== 'prod' && next !== 'test') || next === API_ENV || shutdown.active) return;
      const t = strings();
      const { response } = await dialog.showMessageBox(win, {
        title: 'OpenDesign TV',
        type: 'info',
        message: t.switchTo(next.toUpperCase()),
        detail: (next === 'prod' ? t.charges : '') +
          t.tasksStop,
        buttons: t.switchButtons,
        defaultId: 0, cancelId: 0,
      });
      if (response !== 1 || win !== mainWindow || shutdown.active) return;
      await afterCanvasSave('quit', () => {
        candidate.saveSelection(next);
        app.relaunch();
        win.hide();
        void shutdown.quit();
      });
    });
  }

  ipcMain.handle('opentv:select-folder', async () => {
    const parent = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const t = strings();
    const options = {
      title: t.folderTitle,
      buttonLabel: t.selectFolder,
      defaultPath: projectsDir,
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
    };
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0] ?? null;
  });

  ipcMain.handle('opentv:get-app-info', (): DesktopAppInfo => ({
    isDesktop: true,
    platform,
    arch: process.arch,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron ?? '',
    chromeVersion: process.versions.chrome ?? '',
    nodeVersion: process.versions.node ?? '',
    isPackaged: app.isPackaged,
    projectsDir,
  }));

  ipcMain.handle('opentv:set-locale', (event, value: unknown) => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame) return;
    const next = parseUiLocale(value);
    if (!next || next !== value) return;
    nativeLocale = next;
    // Electron's system locale may already have changed since the last menu was built.
    if (strings() !== menuStrings) installMenu();
  });

  ipcMain.handle(
    'opentv:set-theme',
    (_event, theme: 'light' | 'dark', themeSource?: 'light' | 'dark' | 'system') => {
      if (themeSource === 'system') {
        // Restore OS theme tracking before reading shouldUseDarkColors so window chrome matches OS immediately.
        nativeTheme.themeSource = 'system';
        currentTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
      } else {
        currentTheme = theme === 'light' ? 'light' : 'dark';
        nativeTheme.themeSource = currentTheme;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        const bg = currentTheme === 'light' ? '#f7f7f8' : '#080808';
        try {
          mainWindow.setBackgroundColor(bg);
        } catch {
          // Ignore on unsupported Electron platforms.
        }
        if (platform === 'win32') {
          try {
            mainWindow.setTitleBarOverlay({
              color: bg,
              symbolColor: currentTheme === 'light' ? '#111111' : '#f5f5f5',
              height: 40,
            });
          } catch {
            // Ignore on unsupported Electron platforms.
          }
        }
      }
    },
  );

  ipcMain.handle('opentv:open-external', async (_event, url: string) => {
    if (!isAllowedExternalUrl(url)) {
      return { ok: false, error: 'Unsupported external URL protocol' };
    }
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('opentv:open-path', async (_event, targetPath: string) => {
    const err = await shell.openPath(targetPath);
    if (err) return { ok: false, error: err };
    return { ok: true };
  });

  ipcMain.handle('opentv:window-minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('opentv:window-toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.handle('opentv:window-close', () => {
    mainWindow?.close();
  });
}

// Preserve the passive restart command across locale changes, including with no open window.
let menuUpdateVersion: string | undefined;
let menuStrings: ReturnType<typeof strings>;
function installMenu(): void {
  const readyVersion = menuUpdateVersion;
  const t = strings();
  const checkItem = {
    label: t.check,
    enabled: app.isPackaged && !candidate,
    click: () => { void checkForUpdates()?.catch(() => {}); },
  };
  const template: Array<Record<string, unknown>> = [
    ...(platform === 'darwin'
      ? [{
          label: 'OpenDesign TV',
          submenu: [
            { role: 'about', label: t.about },
            checkItem,
            ...(readyVersion ? [{
              label: t.restartToInstall(readyVersion),
              click: () => {
                const staged = updates.staged;
                if (staged?.target === readyVersion) void restartAndInstall(staged.updater, readyVersion);
              },
            }] : []),
            { type: 'separator' },
            { label: t.settings, accelerator: 'CmdOrCtrl+,', click: () => dispatchMenuAction('open-settings') },
            { type: 'separator' },
            { role: 'hide', label: t.hide },
            { role: 'hideOthers', label: t.hideOthers },
            { role: 'unhide', label: t.showAll },
            { type: 'separator' },
            { role: 'quit', label: t.quitApp },
          ],
        }]
      : []),
    {
      label: t.file,
      submenu: [
        // On Windows/Linux the renderer checks focus and dialogs before handling these shortcuts.
        {
          label: t.newProject,
          accelerator: 'CmdOrCtrl+N',
          registerAccelerator: platform === 'darwin',
          click: () => dispatchMenuAction('new-project'),
        },
        {
          label: t.connect,
          accelerator: 'CmdOrCtrl+O',
          registerAccelerator: platform === 'darwin',
          click: () => dispatchMenuAction('link-folder'),
        },
        { type: 'separator' },
        ...(platform === 'darwin'
          ? [{ role: 'close', label: t.close }]
          : [{ role: 'quit', label: t.quit }]),
      ],
    },
    {
      label: t.edit,
      submenu: [
        { role: 'undo', label: t.undo },
        { role: 'redo', label: t.redo },
        { type: 'separator' },
        { role: 'cut', label: t.cut },
        { role: 'copy', label: t.copy },
        { role: 'paste', label: t.paste },
        { role: 'selectAll', label: t.selectAll },
      ],
    },
    {
      label: t.view,
      submenu: [
        { label: t.reload, accelerator: 'CmdOrCtrl+R', click: () => dispatchMenuAction('reload-app') },
        { role: 'toggleDevTools', label: t.devTools },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t.fullscreen },
      ],
    },
    ...(platform === 'darwin' ? [{
      role: 'windowMenu',
      label: t.window,
      submenu: [
        { role: 'minimize', label: t.minimize },
        { role: 'zoom', label: t.zoom },
        { type: 'separator' },
        { role: 'front', label: t.front },
      ],
    }] : []),
    // Windows uses a hidden title bar with an overlay. Settings exposes About & Updates.
    ...(platform === 'linux' ? [{ label: t.help, submenu: [checkItem] }] : []),
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  menuStrings = t;
}

function openMainWindow(preferences = readDesktopPreferences()): Promise<void> {
  return opening ??= createMainWindow(preferences).then(() => {
    opening = undefined;
    void drainActivations();
  }, error => {
    opening = undefined;
    throw error;
  });
}

async function createMainWindow(preferences: typeof startupPreferences): Promise<void> {
  const preloadPath = path.join(srcDir, 'preload.cjs');
  const started = await sidecar.start();
  sidecarAppUrl = started.appUrl;

  const savedTheme = preferences.theme;
  if (savedTheme === 'system' || savedTheme === undefined) {
    // Set themeSource to 'system' before sampling shouldUseDarkColors so reopened windows reflect live OS theme.
    nativeTheme.themeSource = 'system';
  }
  const startupTheme = resolveDesktopStartupTheme(
    savedTheme,
    Boolean(nativeTheme.shouldUseDarkColors),
  );
  currentTheme = startupTheme.resolved;
  nativeTheme.themeSource = startupTheme.themeSource;

  const win = new BrowserWindow(buildWindowOptions(preloadPath));
  const uiOrigin = new URL(started.appUrl).origin;
  win.webContents.on('will-navigate', event => {
    if (new URL(event.url).origin !== uiOrigin) event.preventDefault();
  });
  mainWindow = win;
  win.webContents.on('did-finish-load', sendUpdateStatus);
  void win.webContents.setVisualZoomLevelLimits(1, 1);

  win.once('ready-to-show', () => {
    win.show();
    if (platform === 'darwin' && typeof win.setWindowButtonPosition === 'function') {
      try {
        win.setWindowButtonPosition({ x: 16, y: 14 });
      } catch {
        // Ignore on unsupported Electron states.
      }
    }
  });

  afterCanvasSave = guardCanvasLeave(win, () => shutdown.active, () => confirmDiscard(win));

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedWebExternalUrl(url)) {
      void shell.openExternal(url).catch(() => undefined);
    }
    return { action: 'deny' };
  });

  await win.loadURL(started.appUrl);
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  const link = parseLink(url, Boolean(candidate));
  if (link) enqueue(link);
});

app.on('open-file', (event, filePath) => {
  const activation = findActivation([filePath], Boolean(candidate));
  if (!activation || !('file' in activation)) return;
  event.preventDefault();
  enqueue(activation);
});

function focusMainWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const wasMinimized = win.isMinimized();
  const applyFocus = () => {
    if (win.isDestroyed()) return;
    if (platform === 'darwin') {
      app.focus?.({ steal: true });
    }
    if (!win.isVisible()) win.show();
    if (typeof win.moveTop === 'function') win.moveTop();
    win.focus();
    win.webContents.focus?.();
  };
  if (wasMinimized) {
    win.once('restore', () => {
      applyFocus();
    });
    win.restore();
    applyFocus();
    if (platform === 'darwin') {
      // macOS deminiaturize animation can settle after restore() returns and drop key window focus.
      setTimeout(() => applyFocus(), 150);
    }
    return;
  }
  applyFocus();
}

app.on('second-instance', (_event, argv, cwd) => {
  if (mainWindow && !mainWindow.isDestroyed()) focusMainWindow(mainWindow);
  const activation = findActivation(argv.slice(1), Boolean(candidate), cwd);
  if (activation) enqueue(activation);
});

app.on('window-all-closed', () => {
  if (platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (shutdown.active) return;
  if (!mainWindow && app.isReady()) {
    void openMainWindow();
  } else if (mainWindow && !mainWindow.isDestroyed()) {
    focusMainWindow(mainWindow);
  }
});

app.on('before-quit', event => {
  if (!mainWindow || mainWindow.isDestroyed() || shutdown.active) return shutdown.beforeQuit(event);
  event.preventDefault();
  const win = mainWindow;
  void afterCanvasSave('quit', () => {
    win.hide();
    shutdown.beforeQuit(event);
  });
});

const restartAndInstall: typeof shutdown.restartAndInstall = async (updater, version) => {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return shutdown.restartAndInstall(updater, version);
  await afterCanvasSave('quit', () => {
    win.hide();
    void shutdown.restartAndInstall(updater, version);
  });
};

function createUpdates() {
  // The macOS application menu remains available after closing the last window.
  function show(options: MessageBoxOptions) {
    options.title = 'OpenDesign TV';
    return mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, options)
      : dialog.showMessageBox(options);
  }

  return createDesktopUpdates({
    // A release update would replace a candidate with a production-only app.
    report: updateTracking?.report,
    packaged: app.isPackaged,
    candidate: Boolean(candidate),
    async notify(notice) {
      if (shutdown.active) return;
      const t = strings();
      const details = {
        current: t.current(app.getVersion()),
        development: t.development,
        unsupported: t.unsupported,
        failed: t.failed,
        download: t.download,
        open: t.open,
      };
      await show({
        type: 'info',
        message: notice === 'current'
          ? t.upToDate
          : t.checkFailed,
        detail: details[notice],
        buttons: [t.ok],
        defaultId: 0,
        cancelId: 0,
      });
    },
    userData: app.getPath('userData'),
    openExternal: url => shell.openExternal(url),
    async promptRelease(version, shown) {
      if (shutdown.active || (!updates.manual && (!mainWindow || mainWindow.isDestroyed()))) return;
      const t = strings();
      const dialog = show({
        type: 'info',
        message: t.available(version),
        detail: t.manual,
        buttons: t.downloadButtons,
        defaultId: 1,
        cancelId: 1,
      });
      shown();
      const { response } = await dialog;
      if (response === 0) return 'open';
      return response === 2 ? 'skip' : 'later';
    },
    nativeMacUpdater: autoUpdater,
    showReady(version, restart, shown, failed) {
      if (shutdown.active) return;
      // On macOS isSupported() can be true even when the user hasn't granted
      // permission. Keep a passive command available even with no window open.
      if (platform === 'darwin') {
        menuUpdateVersion = version;
        installMenu();
      }
      if (!Notification.isSupported()) return;
      const t = strings();
      const notification = new Notification({
        title: t.ready(version),
        body: t.automatic,
        silent: true,
        ...(platform === 'darwin' ? { actions: [{ type: 'button' as const, text: t.restart }] } : {}),
      });
      if (platform === 'win32') {
        // Electron 43's default toast has no launch arguments. A click in
        // Action Center can arrive via COM after the live banner times out.
        const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        notification.toastXml = `<toast launch="type=click&amp;tag=${notification.id}">` +
          `<visual><binding template="ToastGeneric"><text>${xml(notification.title)}</text>` +
          `<text>${xml(notification.body)}</text></binding></visual><audio silent="true"/></toast>`;
        // Keep this notification alive and ignore other or stale activations.
        // The live click and COM callback share the same one-shot restart.
        Notification.handleActivation(details => {
          if (details.type === 'click' && details.arguments === `type=click&tag=${notification.id}` &&
              !shutdown.active && updates.staged?.target === version) restart();
        });
      }
      notification.once('show', shown);
      notification.once('failed', failed);
      notification.once('click', restart);
      notification.once('action', restart);
      notification.show();
    },
    async confirmRestart(version, shown) {
      if (shutdown.active) return;
      const t = strings();
      const dialog = show({
        type: 'info',
        message: t.confirm(version),
        detail: t.later,
        buttons: t.restartButtons,
        defaultId: 1,
        cancelId: 1,
      });
      shown();
      const result = await dialog;
      if (!shutdown.active) return result.response === 0;
    },
    restartAndInstall,
  });
}

void app.whenReady().then(async () => {
  app.setName('OpenDesign TV');
  updates = createUpdates();
  registerIpc();
  installMenu();
  await openMainWindow(startupPreferences);
  const stopUpdates = updates.start(powerMonitor);
  app.on('will-quit', stopUpdates);
}).catch(error => {
  dialog.showErrorBox('OpenDesign TV', strings().startFailed(String(error)));
  app.quit();
});
