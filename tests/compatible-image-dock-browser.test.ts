import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { VALID_PNG_BUFFER } from './fixtures/media.ts';
import { browserTestConfig, resolveChromeBinary } from './helpers/browser.ts';
import { createTv104Fixture } from './helpers/opendesign-workspace-fixture.ts';

test('GPT Auto hides the next tier and preserves the submitted take in both locales', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires build and Chrome');
  const { runtime, studio, apiUrl, url } = await createTv104Fixture(t);
  const model = 'gpt-image-2';
  const providerId = 'relay';
  await studio.providers.upsertProvider({
    id: providerId, kind: 'openai-compatible', enabled: true, baseUrl: apiUrl + '/relay',
    customModels: [{ id: model, providerId, providerKind: 'openai-compatible', name: model, displayName: model,
      modality: 'image', categories: ['TEXT-TO-IMAGE'], costTier: 'standard' }],
  });
  const browser = await runtime.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const screenshots = browserTestConfig.screenshots;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [locale, auto, width] of [['zh-CN', '自适应', 1100], ['en-US', 'Auto', 1440]] as const) {
    await studio.providers.updateUserSettings({ locale });
    const { project, canvas } = await studio.store.createProject({ name: 'Image specs', aspectRatio: '16:9' });
    const outputAssets = [await studio.store.saveAssetBuffer(project.id, { filename: 'frame.png', buffer: VALID_PNG_BUFFER, kind: 'image' })];
    await studio.store.addNode(project.id, canvas.id, {
      id: 'shot', type: 'image', position: { x: 240, y: 160 },
      data: {
        model, providerId, mode: 'text-to-image', prompt: 'Sunlight', resolution: '1K', outputAssets,
        takeHistory: [{ id: 'take', createdAt: '', prompt: 'Sunlight', modelId: model, aspectRatio: '1:1', resolution: '2K', outputAssets }],
      },
    });
    const page = await browser.newPage();
    await page.setViewport({ width, height: 960 });
    await page.goto(`${url}/projects/${project.id}/canvas/${canvas.id}`);
    const node = '.react-flow__node[data-id="shot"]';
    await page.waitForSelector(node);
    await page.$eval(node, el => (el as HTMLElement).click());
    await page.locator('[data-testid="dock-params-btn"]').click();
    const panel = '[data-testid="dock-params-popover"]';
    await page.waitForSelector(panel + ' [data-testid="take-specs"]');
    const capture = async (name: string) => {
      if (screenshots) await page.screenshot({ path: path.join(screenshots, `${locale}-${name}.png`) });
    };
    await capture('fixed');
    const tiles = panel + ' .otv-ratio-tile';
    assert.match(await page.$eval('[data-testid="dock-params-btn"]', el => el.textContent ?? ''), /16:9/);
    await page.$$eval(tiles, (items, label) => (items.find(el => el.textContent === label) as HTMLElement).click(), auto);
    await page.waitForFunction(label => document.querySelector('.otv-ratio-tile.active')?.textContent === label, {}, auto);
    await capture('auto');
    const rows = await page.$$eval(panel + ' .otv-form-row', els => els.map(el => el.lastElementChild?.textContent));
    assert.equal(rows.at(-1), 'auto');
    assert.ok(rows.includes('1:1 · 2K'));
    assert.equal(await page.$$eval(tiles, items => items.length), 14);
    assert.doesNotMatch(await page.$eval(panel, el => el.textContent ?? ''), /1K/);
    await page.$$eval(tiles, items => (items.find(el => el.textContent === '9:21') as HTMLElement).click());
    await page.waitForFunction(() => document.querySelector('.otv-ratio-tile.active')?.textContent === '9:21');
    assert.match(await page.$eval(panel, el => el.textContent ?? ''), /9:21 · 1K/);
    await page.close();
  }
});
