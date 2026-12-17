import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

export function testStartupLocale(desktopFixture) {
  test('first launch follows the OS and upgrades preserve current and legacy language settings', async t => {
    for (const [config, systemLocale, text] of [
      [null, 'ja-JP', '起動中…'],
      [{ settings: {} }, 'ko_KR', '시작 중…'],
      [{ settings: { locale: 'invalid' } }, 'fr-FR', 'Starting…'],
      [{ settings: { locale: 'zh-CN' } }, 'en-US', '正在启动…'],
      [{ settings: { locale: 'system' } }, 'ja-JP', '起動中…'],
      [{ preferences: { language: 'ko' } }, 'zh-CN', '시작 중…'],
      [{ locale: 'ja', settings: { locale: 'en-US' } }, 'zh-CN', 'Starting…'],
    ]) {
      const f = await desktopFixture(t, 'linux', false, 'silent', {}, null, { config, systemLocale });
      assert.ok(decodeURIComponent(f.splashes[0]).includes(text), text);
      const file = path.join(f.home, 'config.json');
      if (config) assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), config);
      else assert.equal(existsSync(file), false);
    }
  });

  test('the splash follows the native locale before the workspace loads', async t => {
    for (const [locale, text] of [['en-US', 'Starting…'], ['zh-CN', '正在启动…'], ['ja-JP', '起動中…'], ['ko-KR', '시작 중…']]) {
      const { splashes } = await desktopFixture(t, 'linux', false, 'silent', {}, locale);
      assert.ok(decodeURIComponent(splashes[0]).includes(text));
    }
  });
}
