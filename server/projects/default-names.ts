import { parseUiLocale } from '../../shared/ui-preferences.ts';
import prefixes from '../../shared/canvas-prefixes.json' with { type: 'json' };
import names from './default-names.json' with { type: 'json' };

export async function creationNames(request?: string, settings?: () => Promise<string | undefined>) {
  const chosen = parseUiLocale(request) ?? parseUiLocale(await settings?.());
  const locale = !chosen || chosen === 'system' ? 'en-US' : chosen;
  return {
    ...names[locale], locale, canvas: prefixes[locale],
    canvasName(index = 1, existing = new Set<string>()) {
      while (Object.values(prefixes).some(canvas => existing.has(`${canvas} ${index}`))) index++;
      return `${prefixes[locale]} ${index}`;
    },
  };
}
