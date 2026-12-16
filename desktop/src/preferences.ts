import { readFileSync } from 'node:fs';
import { API_ENV, type ApiEnvironment } from '../../shared/api-environment.ts';
import { resolveOpenTvConfigPath } from '../../server/config-path.ts';
import { extractConfigUiPreferences, type UiThemeMode } from '../../shared/ui-preferences.ts';

export function resolveDesktopConfigPath(options: {
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
  appRoot?: string;
} = {}): string {
  return resolveOpenTvConfigPath({ ...options, cwd: options.appRoot });
}

export function readPersistedDesktopTheme(options: {
  configPath?: string;
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
  appRoot?: string;
} = {}): UiThemeMode | undefined {
  const target = options.configPath || resolveDesktopConfigPath(options);
  try {
    const raw = readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return extractConfigUiPreferences(parsed).theme;
  } catch {
    // fail-open: missing or corrupt config falls back to default startup theme
    return undefined;
  }
}

export function resolveDesktopStartupTheme(
  savedTheme: UiThemeMode | undefined,
  systemShouldUseDarkColors: boolean,
): { resolved: 'light' | 'dark'; themeSource: UiThemeMode } {
  if (savedTheme === 'light') {
    return { resolved: 'light', themeSource: 'light' };
  }
  if (savedTheme === 'dark') {
    return { resolved: 'dark', themeSource: 'dark' };
  }
  if (savedTheme === 'system') {
    return {
      resolved: systemShouldUseDarkColors ? 'dark' : 'light',
      themeSource: 'system',
    };
  }
  // When no theme is persisted yet, match the app's default dark canvas background
  // while leaving nativeTheme.themeSource as 'system' so prefers-color-scheme stays accurate.
  return { resolved: 'dark', themeSource: 'system' };
}
