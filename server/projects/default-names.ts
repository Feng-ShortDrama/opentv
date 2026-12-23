import { parseUiLocale } from '../../shared/ui-preferences.ts';
import names from './default-names.json' with { type: 'json' };
import shots from '../../shared/shot-names.json' with { type: 'json' };

export function isDefaultSessionTitle(title: string) {
  return Object.values(names).some(entry => entry.session === title);
}

export async function creationNames(request?: string, settings?: () => Promise<string | undefined>) {
  const requested = parseUiLocale(request);
  const chosen = requested && requested !== 'system' ? requested : parseUiLocale(await settings?.()) ?? requested;
  // A headless process cannot infer the renderer's system language from its own ICU locale.
  const locale = chosen === 'system' ? 'zh-CN' : chosen ?? 'en-US';
  return {
    ...names[locale], ...shots[locale], nodes: { ...names[locale].nodes, director: names[locale].director }, locale,
    canvasName(index = 1, existing = new Set<string>()) {
      while (Object.values(names).some(({ canvas }) => existing.has(`${canvas} ${index}`))) index++;
      return `${names[locale].canvas} ${index}`;
    },
  };
}
