import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeStrings } from '../desktop/src/i18n.ts';
import { locales } from '../web/src/i18n/locale.ts';
import { createTestViteModuleLoader } from './helpers/vite-loader.ts';

function messageKeys(dictionary: object, prefix = ''): string[] {
  return Object.entries(dictionary).flatMap(([key, value]) => {
    const path = prefix + key;
    if (value && typeof value === 'object') return messageKeys(value, path + '.');
    if (typeof value === 'function') return [path + '()'];
    assert.ok(typeof value === 'string' && value.trim(), 'Empty or invalid translation at ' + path);
    return [path];
  }).sort();
}

test('all desktop locales provide the same messages, formatters and button labels', () => {
  for (const locale of locales) {
    assert.deepEqual(messageKeys(nativeStrings[locale]), messageKeys(nativeStrings['en-US']), locale);
  }
});

test('all web locales resolve every translation key and retain localized navigation', async t => {
  const server = await createTestViteModuleLoader(t);
  const { getTranslations, zh, en } = await server.ssrLoadModule('/src/i18n/index.ts');
  for (const locale of locales) {
    assert.deepEqual(messageKeys(getTranslations(locale)), messageKeys(zh), locale);
  }

  // English fallback is intentional outside this set. A missing override would
  // otherwise silently revert a translated label to English.
  for (const locale of ['ja-JP', 'ko-KR']) {
    const { app } = getTranslations(locale);
    for (const key of [
      'cloudBalanceLabel', 'apiBalanceLabel', 'home', 'projects', 'assets', 'plugins',
      'community', 'academy', 'featured', 'challenge', 'language', 'feedback', 'settings',
      'signIn', 'signOut', 'byokMode', 'help', 'shortcuts', 'darkMode', 'lightMode',
      'newProject', 'projectSwitcher',
    ]) {
      assert.notEqual(app[key], en.app[key], locale + '.app.' + key);
    }
  }
});
