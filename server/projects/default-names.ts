import { parseUiLocale } from '../../shared/ui-preferences.ts';
import names from './default-names.json' with { type: 'json' };
import shots from '../../shared/shot-names.json' with { type: 'json' };

export function isDefaultSessionTitle(title: string) {
  return Object.values(names).some(entry => entry.session === title);
}

export async function creationNames(request?: string, settings?: () => Promise<string | undefined>) {
  const chosen = parseUiLocale(request) ?? parseUiLocale(await settings?.());
  const locale = !chosen || chosen === 'system' ? 'en-US' : chosen;
  return {
    ...names[locale], ...shots[locale], nodes: { ...names[locale].nodes, director: names[locale].director }, locale,
    canvasName(index = 1, existing = new Set<string>()) {
      while (Object.values(names).some(({ canvas }) => existing.has(`${canvas} ${index}`))) index++;
      return `${names[locale].canvas} ${index}`;
    },
  };
}
