export const locales = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const;
export type Locale = typeof locales[number];
export type LanguagePreference = Locale | 'system';

export function matchLanguage(tag?: string | null): Locale | undefined {
  const base = tag?.trim().toLowerCase().split(/[-_]/)[0];
  return locales.find(locale => locale.split('-')[0] === base);
}

export function systemLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en-US';
  for (const tag of [...(navigator.languages ?? []), navigator.language]) {
    const locale = matchLanguage(tag);
    if (locale) return locale;
  }
  return 'en-US';
}
