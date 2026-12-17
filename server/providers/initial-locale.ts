import { extractConfigUiPreferences, type UiLocale } from '../../shared/ui-preferences.ts';
import type { OpenTvConfigFile } from './store.ts';

// Called inside the provider file lock. A delayed first launch must never
// replace a manual selection or materialize unrelated settings defaults.
export function initializeLocale(config: OpenTvConfigFile, locale?: UiLocale): OpenTvConfigFile | null {
  if (!locale || extractConfigUiPreferences(config).locale) return null;
  for (const field of [config.settings, config.uiPreferenceSources]) {
    if (field !== undefined && (!field || typeof field !== 'object' || Array.isArray(field))) return null;
  }
  return {
    ...config,
    settings: { ...config.settings, locale },
    uiPreferenceSources: { ...config.uiPreferenceSources, locale: 'explicit' },
  };
}
