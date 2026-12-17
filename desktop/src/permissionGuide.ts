// Native macOS permission status, real .app bundle drag-and-drop (webContents.startDrag),
// and always-on-top floating System Settings drag guide window (Freefall-style onboarding).

import { app, BrowserWindow, desktopCapturer, nativeImage, screen, shell, systemPreferences } from 'electron';
import type {
  BrowserWindow as ElectronBrowserWindow,
  BrowserWindowConstructorOptions,
  IpcMainInvokeEvent,
  NativeImage,
  Screen,
  Shell,
  SystemPreferences,
  WebContents,
} from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface PermissionGuideElectronApi {
  BrowserWindow: new (options?: BrowserWindowConstructorOptions) => ElectronBrowserWindow;
  nativeImage: {
    createFromPath: (p: string) => NativeImage;
    createEmpty: () => NativeImage;
  };
  screen: Pick<Screen, 'getPrimaryDisplay'>;
  shell: Pick<Shell, 'openExternal'>;
  systemPreferences: Pick<SystemPreferences, 'isTrustedAccessibilityClient' | 'getMediaAccessStatus'>;
}

export type PermissionPane = 'accessibility' | 'screen';

export interface NativePermissionStatus {
  supported: boolean;
  accessibility: boolean;
  screenCapture: boolean;
  microphone: boolean;
  appPath: string | null;
}

let guideWindow: ElectronBrowserWindow | null = null;
let pollTimer: NodeJS.Timeout | null = null;

// Walk up from process.execPath to locate the running .app bundle (e.g. /Applications/OpenDesign TV.app).
export function resolveMacAppBundlePath(): string | null {
  if (process.platform !== 'darwin') return null;
  let cur = process.execPath;
  for (let i = 0; i < 8; i++) {
    if (cur.endsWith('.app') && existsSync(cur)) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  const fallback = '/Applications/OpenDesign TV.app';
  return existsSync(fallback) ? fallback : null;
}

export function readNativeMacPermissions(
  systemPreferences: PermissionGuideElectronApi['systemPreferences'],
): NativePermissionStatus {
  if (process.platform !== 'darwin') {
    return {
      supported: false,
      accessibility: false,
      screenCapture: false,
      microphone: false,
      appPath: null,
    };
  }
  let accessibility = false;
  let screenCapture = false;
  let microphone = false;
  try {
    accessibility = Boolean(systemPreferences.isTrustedAccessibilityClient(false));
  } catch {
    accessibility = false;
  }
  try {
    screenCapture = systemPreferences.getMediaAccessStatus('screen') === 'granted';
  } catch {
    screenCapture = false;
  }
  try {
    microphone = systemPreferences.getMediaAccessStatus('microphone') === 'granted';
  } catch {
    microphone = false;
  }
  return {
    supported: true,
    accessibility,
    screenCapture,
    microphone,
    appPath: resolveMacAppBundlePath(),
  };
}

// Start a real macOS Finder/System Settings file drag carrying the .app bundle + crisp app icon.
export function startAppBundleDrag(
  webContents: WebContents,
  nativeImage: PermissionGuideElectronApi['nativeImage'],
  iconPath?: string,
): boolean {
  const appPath = resolveMacAppBundlePath();
  if (!appPath) return false;
  let icon = iconPath && existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  if (!icon.isEmpty()) {
    icon = icon.resize({ width: 52, height: 52 });
  }
  webContents.startDrag({ file: appPath, icon });
  return true;
}

export async function openMacPrivacySettings(
  pane: PermissionPane,
  shell: PermissionGuideElectronApi['shell'],
): Promise<void> {
  if (process.platform !== 'darwin') return;
  const url =
    pane === 'accessibility'
      ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
      : 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';
  try {
    // Reliably brings System Settings to front and switches privacy panes even when already open on another pane.
    await new Promise<void>((resolve) => {
      execFile('open', ['-a', 'System Settings', url], { timeout: 3000 }, () => resolve());
    });
  } catch {
    await shell.openExternal(url).catch(() => undefined);
  }
}

function buildGuideHtml(iconDataUrl: string, initialPane: PermissionPane, locale?: string): string {
  const isZh = !locale || locale.toLowerCase().startsWith('zh');
  const copy = isZh
    ? {
        lang: 'zh-CN',
        title: '拖拽图标完成系统授权',
        closeTitle: '关闭',
        tabAx: '辅助功能',
        tabSc: '屏幕录制',
        dragTitle: '按住直接拖进系统设置列表',
        arrow: '按住左侧图标 →',
        hintHtml: '直接拖到<strong>系统设置</strong>的权限列表里，勾开开关即可生效。',
        relaunch: '重启生效',
        stBoth: '辅助功能与录屏均已开启 ✓',
        stAxDone: '辅助功能已开启 ✓ · 请切到「屏幕录制」',
        stScDone: '屏幕录制已开启 ✓',
        stScWait: '勾选录屏开关后，点右侧按钮重启生效',
        stDefault: '拖进列表并打开开关后会自动识别',
      }
    : {
        lang: 'en',
        title: 'Drag icon to grant permission',
        closeTitle: 'Close',
        tabAx: 'Accessibility',
        tabSc: 'Screen Recording',
        dragTitle: 'Drag directly into System Settings list',
        arrow: 'Drag icon →',
        hintHtml: 'Drop into the <strong>System Settings</strong> list and toggle it on.',
        relaunch: 'Restart',
        stBoth: 'Accessibility & Screen Recording granted ✓',
        stAxDone: 'Accessibility granted ✓ · Switch to Screen Recording',
        stScDone: 'Screen Recording granted ✓',
        stScWait: 'Toggle it on, then click Restart to apply',
        stDefault: 'Drop into the list and toggle on — auto-detected',
      };
  return `<!DOCTYPE html>
<html lang="${copy.lang}">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
    color: #f4f4f5;
  }
  .card {
    width: 100%; height: 100%;
    border-radius: 16px;
    background: rgba(20, 20, 23, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.13);
    box-shadow: 0 18px 44px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.08);
    display: flex; flex-direction: column;
    padding: 14px 16px;
  }
  .top {
    display: flex; align-items: center; justify-content: space-between;
    -webkit-app-region: drag;
    margin-bottom: 10px;
  }
  .title { font-size: 13px; font-weight: 600; color: #f4f4f5; }
  .close {
    -webkit-app-region: no-drag;
    width: 22px; height: 22px; border-radius: 999px; border: none;
    background: rgba(255,255,255,0.08); color: #a1a1aa;
    font-size: 14px; line-height: 1; cursor: pointer;
  }
  .close:hover { background: rgba(255,255,255,0.16); color: #fff; }
  .tabs {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
    padding: 2px; border-radius: 9px;
    background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
    margin-bottom: 12px;
  }
  .tab {
    border: none; border-radius: 7px; padding: 5px 8px;
    background: transparent; color: #a1a1aa; font-size: 11.5px; font-weight: 500;
    cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  }
  .tab.is-active { background: rgba(255,255,255,0.12); color: #fff; }
  .dot { width: 6px; height: 6px; border-radius: 999px; background: #52525b; }
  .dot.is-ok { background: #63fe13; box-shadow: 0 0 6px rgba(99,254,19,0.75); }
  .stage {
    flex: 1;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 12px; border-radius: 12px;
    background: rgba(255,255,255,0.03); border: 1px dashed rgba(255,255,255,0.16);
  }
  .drag-tile {
    display: flex; flex-direction: column; align-items: center; gap: 5px;
    padding: 8px 10px; border-radius: 11px;
    background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.14);
    cursor: grab; transition: transform 140ms ease, border-color 140ms ease;
    flex-shrink: 0;
  }
  .drag-tile:hover { transform: translateY(-1px); border-color: rgba(99,254,19,0.6); }
  .drag-tile:active { cursor: grabbing; transform: scale(0.96); }
  .drag-tile img { width: 42px; height: 42px; border-radius: 10px; pointer-events: none; }
  .drag-name { font-size: 10.5px; font-weight: 600; color: #f4f4f5; }
  .hint {
    flex: 1; display: flex; flex-direction: column; gap: 4px;
    font-size: 11.5px; line-height: 1.45; color: #a1a1aa;
  }
  .hint strong { color: #f4f4f5; font-weight: 600; }
  .arrow {
    color: #63fe13; font-size: 11px; font-weight: 600;
    display: inline-flex; align-items: center; gap: 4px;
  }
  .done-banner {
    margin-top: 8px; font-size: 11px; color: #63fe13; text-align: center; min-height: 18px;
    display: flex; align-items: center; justify-content: center; gap: 8px;
  }
  .relaunch-btn {
    border: none; border-radius: 999px; padding: 3px 9px;
    background: #f4f4f5; color: #09090b; font-size: 10.5px; font-weight: 600; cursor: pointer;
  }
  .relaunch-btn:hover { background: #ffffff; }
</style>
</head>
<body>
  <div class="card">
    <div class="top">
      <span class="title">${copy.title}</span>
      <button class="close" id="btnClose" title="${copy.closeTitle}">×</button>
    </div>
    <div class="tabs">
      <button class="tab ${initialPane === 'accessibility' ? 'is-active' : ''}" id="tabAx">
        <span class="dot" id="dotAx"></span>${copy.tabAx}
      </button>
      <button class="tab ${initialPane === 'screen' ? 'is-active' : ''}" id="tabSc">
        <span class="dot" id="dotSc"></span>${copy.tabSc}
      </button>
    </div>
    <div class="stage">
      <div class="drag-tile" id="dragTile" draggable="true" title="${copy.dragTitle}">
        <img src="${iconDataUrl}" alt="OpenDesign TV" />
        <span class="drag-name">OpenDesign TV</span>
      </div>
      <div class="hint">
        <span class="arrow">${copy.arrow}</span>
        <div>${copy.hintHtml}</div>
      </div>
    </div>
    <div class="done-banner" id="statusLine">
      <span id="statusText">${copy.stDefault}</span>
      <button class="relaunch-btn" id="btnRelaunch" style="display:none">${copy.relaunch}</button>
    </div>
  </div>
  <script>
    const bridge = window.__OPENTV_DESKTOP__;
    const currentLocale = ${JSON.stringify(locale || 'zh-CN')};
    const COPY = ${JSON.stringify({
      stBoth: copy.stBoth,
      stAxDone: copy.stAxDone,
      stScDone: copy.stScDone,
      stScWait: copy.stScWait,
      stDefault: copy.stDefault,
    })};
    let currentPane = '${initialPane}';
    const tile = document.getElementById('dragTile');
    tile.addEventListener('dragstart', (e) => {
      e.preventDefault();
      bridge?.startAppDrag?.();
    });
    document.getElementById('btnClose').addEventListener('click', () => {
      bridge?.closePermissionGuide?.();
    });
    document.getElementById('btnRelaunch').addEventListener('click', () => {
      bridge?.relaunchApp?.();
    });
    const setActive = (pane) => {
      currentPane = pane;
      document.getElementById('tabAx').classList.toggle('is-active', pane === 'accessibility');
      document.getElementById('tabSc').classList.toggle('is-active', pane === 'screen');
      document.getElementById('btnRelaunch').style.display = pane === 'screen' ? 'inline-block' : 'none';
    };
    window.__SET_GUIDE_PANE__ = setActive;
    setActive(currentPane);
    document.getElementById('tabAx').addEventListener('click', () => {
      setActive('accessibility');
      bridge?.openPermissionGuide?.('accessibility', currentLocale);
    });
    document.getElementById('tabSc').addEventListener('click', () => {
      setActive('screen');
      bridge?.openPermissionGuide?.('screen', currentLocale);
    });
    window.__UPDATE_GUIDE_STATUS__ = (st) => {
      document.getElementById('dotAx').classList.toggle('is-ok', Boolean(st.accessibility));
      document.getElementById('dotSc').classList.toggle('is-ok', Boolean(st.screenCapture));
      const text = document.getElementById('statusText');
      if (st.accessibility && st.screenCapture) {
        text.textContent = COPY.stBoth;
        document.getElementById('btnRelaunch').style.display = 'none';
      } else if (st.accessibility && currentPane === 'accessibility') {
        text.textContent = COPY.stAxDone;
      } else if (st.screenCapture && currentPane === 'screen') {
        text.textContent = COPY.stScDone;
        document.getElementById('btnRelaunch').style.display = 'none';
      } else if (currentPane === 'screen') {
        text.textContent = COPY.stScWait;
      } else {
        text.textContent = COPY.stDefault;
      }
    };
  </script>
</body>
</html>`;
}

export function isPermissionGuideSender(sender: unknown): boolean {
  return Boolean(guideWindow && !guideWindow.isDestroyed() && sender === guideWindow.webContents);
}

export function closePermissionGuideWindow(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (guideWindow && !guideWindow.isDestroyed()) {
    guideWindow.close();
  }
  guideWindow = null;
}

export async function openPermissionGuideWindow(options: {
  pane: PermissionPane;
  preloadPath: string;
  electronApi: PermissionGuideElectronApi;
  iconPath?: string;
  locale?: string;
  onBothGranted?: () => void;
}): Promise<NativePermissionStatus> {
  const { BrowserWindow, screen, shell, systemPreferences } = options.electronApi;
  await openMacPrivacySettings(options.pane, shell);

  if (guideWindow && !guideWindow.isDestroyed()) {
    void guideWindow.webContents
      .executeJavaScript(`window.__SET_GUIDE_PANE__ && window.__SET_GUIDE_PANE__(${JSON.stringify(options.pane)}); true;`)
      .catch(() => undefined);
    guideWindow.showInactive();
    guideWindow.moveTop?.();
    return readNativeMacPermissions(systemPreferences);
  }

  let iconDataUrl = '';
  if (options.iconPath && existsSync(options.iconPath)) {
    const b64 = readFileSync(options.iconPath).toString('base64');
    iconDataUrl = `data:image/png;base64,${b64}`;
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  const width = 324;
  const height = 224;
  const x = Math.max(workArea.x + 20, workArea.x + workArea.width - width - 36);
  const y = Math.max(workArea.y + 40, workArea.y + Math.round((workArea.height - height) * 0.32));

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  try {
    win.setAlwaysOnTop(true, 'floating');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // Ignore on unsupported OS states.
  }

  guideWindow = win;
  const html = buildGuideHtml(iconDataUrl, options.pane, options.locale);
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  win.showInactive();

  const pushStatus = () => {
    if (!guideWindow || guideWindow.isDestroyed()) return;
    const st = readNativeMacPermissions(systemPreferences);
    void guideWindow.webContents
      .executeJavaScript(`window.__UPDATE_GUIDE_STATUS__ && window.__UPDATE_GUIDE_STATUS__(${JSON.stringify(st)}); true;`)
      .catch(() => undefined);
    if (st.accessibility && st.screenCapture) {
      setTimeout(() => {
        closePermissionGuideWindow();
        options.onBothGranted?.();
      }, 1100);
    }
  };

  pushStatus();
  pollTimer = setInterval(pushStatus, 1200);

  win.on('closed', () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (guideWindow === win) guideWindow = null;
  });

  return readNativeMacPermissions(systemPreferences);
}

export interface PermissionIpcHost {
  mainWindow: () => ElectronBrowserWindow | null;
  // Whether the sender is the verified app main frame on the current UI origin.
  fromMain: (event: PermissionIpcEvent) => unknown;
  preloadPath: string;
  iconPath: () => string | undefined;
  focusMain: (win: ElectronBrowserWindow) => void;
}

export type PermissionIpcEvent = Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>;

// Native permission status, the floating System Settings guide and the .app
// drag. Only the verified app main frame may call these; the guide window may
// call everything except the status read, as before.
export function handlePermissionIpc(host: PermissionIpcHost, channel: string, event: PermissionIpcEvent, args: unknown[]) {
  if (!host.fromMain(event) && (channel === 'get-native-permissions' || !isPermissionGuideSender(event.sender))) return;
  switch (channel) {
    case 'get-native-permissions':
      return readNativeMacPermissions(systemPreferences);
    case 'open-permission-guide': {
      const [pane, locale] = args as [PermissionPane | undefined, string | undefined];
      return openPermissionGuideWindow({
        pane: pane === 'screen' ? 'screen' : 'accessibility',
        locale,
        preloadPath: host.preloadPath,
        electronApi: { BrowserWindow, nativeImage, screen, shell, systemPreferences },
        iconPath: host.iconPath(),
        onBothGranted: () => {
          const main = host.mainWindow();
          if (main && !main.isDestroyed()) host.focusMain(main);
        },
      });
    }
    case 'close-permission-guide':
      return closePermissionGuideWindow();
    case 'start-app-drag':
      startAppBundleDrag(event.sender, nativeImage, host.iconPath());
      return;
    case 'relaunch-app':
      closePermissionGuideWindow();
      app.relaunch();
      app.exit(0);
  }
}

// Called only for requests secureWindow already accepted from the trusted main frame.
export function answerMediaPermission(permission: 'media' | 'display-capture', callback: (granted: boolean) => void) {
  if (process.platform === 'darwin' && permission === 'media') {
    systemPreferences.askForMediaAccess('microphone').then(callback, () => callback(false));
    return;
  }
  callback(true);
}

export function pickDisplaySource(callback: (streams: { video?: unknown }) => void) {
  desktopCapturer.getSources({ types: ['window', 'screen'] }).then(sources => {
    const chosen = sources.find(s => /OpenDesign TV|OpenTV/i.test(s.name)) || sources[0];
    callback(chosen ? { video: chosen } : {});
  }, () => callback({}));
}
