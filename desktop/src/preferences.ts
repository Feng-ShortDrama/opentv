import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API_ENV, type ApiEnvironment } from '../../shared/api-environment.ts';
import { extractConfigUiPreferences, type UiThemeMode } from '../../shared/ui-preferences.ts';

export function resolveDesktopConfigPath(options: {
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
} = {}): string {
  if (options.candidateHome) {
    return path.join(options.candidateHome, 'config.json');
  }
  const env = options.env ?? process.env;
  const explicit = env.OPENTV_CONFIG_PATH?.trim();
  if (explicit) return explicit;
  const home = options.homedir ?? os.homedir();
  const dir = path.join(home, '.opentv');
  const apiEnv = options.apiEnv ?? API_ENV;
  return path.join(apiEnv === 'test' ? path.join(dir, 'test') : dir, 'config.json');
}

export function readPersistedDesktopTheme(options: {
  configPath?: string;
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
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
