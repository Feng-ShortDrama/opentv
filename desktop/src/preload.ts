import { contextBridge, ipcRenderer } from 'electron';

declare const __OPENTV_TEST_BUILD__: boolean;

export type DesktopPlatform = 'darwin' | 'win32' | 'linux';

export type DesktopMenuAction =
  | 'new-project'
  | 'link-folder'
  | 'open-settings'
  | 'reload-app';

export interface DesktopAppInfo {
  isDesktop: true;
  platform: DesktopPlatform;
  arch: string;
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  isPackaged: boolean;
  projectsDir: string;
}

export interface OpenTVDesktopBridge {
  readonly isDesktop: true;
  readonly platform: DesktopPlatform;
  readonly insetLeft: number;
  selectFolder: () => Promise<string | null>;
  getAppInfo: () => Promise<DesktopAppInfo>;
  switchApiEnvironment?: (environment: 'prod' | 'test') => Promise<void>;
  setTheme: (theme: 'light' | 'dark') => Promise<void>;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  openPath: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  subscribeMenuActions: (callback: (action: DesktopMenuAction) => void) => () => void;
}

const rawPlatform = typeof process !== 'undefined' ? process.platform : 'linux';
const platform: DesktopPlatform =
  rawPlatform === 'darwin' || rawPlatform === 'win32' ? rawPlatform : 'linux';

const bridge: OpenTVDesktopBridge = {
  isDesktop: true,
  ...(__OPENTV_TEST_BUILD__ ? {
    switchApiEnvironment: (environment: 'prod' | 'test') => ipcRenderer.invoke('opentv:switch-api-environment', environment),
  } : {}),
  platform,
  insetLeft: platform === 'darwin' ? 76 : 0,
  selectFolder: () => ipcRenderer.invoke('opentv:select-folder'),
  getAppInfo: () => ipcRenderer.invoke('opentv:get-app-info'),
  setTheme: theme => ipcRenderer.invoke('opentv:set-theme', theme),
  openExternal: url => ipcRenderer.invoke('opentv:open-external', url),
  openPath: targetPath => ipcRenderer.invoke('opentv:open-path', targetPath),
  windowMinimize: () => ipcRenderer.invoke('opentv:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('opentv:window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('opentv:window-close'),
  subscribeMenuActions: callback => {
    const handler = (_event: unknown, action: DesktopMenuAction) => {
      callback(action);
    };
    ipcRenderer.on('opentv:menu-action', handler);
    return () => {
      ipcRenderer.removeListener('opentv:menu-action', handler);
    };
  },
};

contextBridge.exposeInMainWorld('__OPENTV_DESKTOP__', bridge);
contextBridge.exposeInMainWorld('opentvDesktop', { selectFolder: bridge.selectFolder });
