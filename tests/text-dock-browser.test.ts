import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { browserTestConfig, resolveChromeBinary } from './helpers/browser.ts';
import { createTv104Fixture } from './helpers/opendesign-workspace-fixture.ts';

test('text dock only offers available take details and preserves media summaries', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires build and Chrome');
  const { runtime, studio, url } = await createTv104Fixture(t);
  const browser = await runtime.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const screenshots = browserTestConfig.screenshots;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [locale, width] of [['zh-CN', 960], ['en-US', 1440]] as const) {
    await studio.providers.updateUserSettings({ locale });
    const { project, canvas } = await studio.store.createProject({ name: 'Dock', aspectRatio: '9:16' });
    const types = ['text', 'text', 'text', 'image', 'video', 'audio'] as const;
    const takeHistory = ['First', 'Second'].map(id => ({ id, createdAt: '', prompt: id, textContent: id }));
    for (const [i, type] of types.entries()) {
      await studio.store.addNode(project.id, canvas.id, {
        id: 'node-' + i, type, position: { x: (i % 3) * 460, y: Math.floor(i / 3) * 520 },
        data: i === 1 ? { takeHistory, activeTakeIndex: 1 } : i === 2 ? { lastCostUsd: 0.25 } : {},
      });
    }
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.setViewport({ width, height: 900 });
    await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
    const button = '[data-testid="dock-params-btn"]';
    const panel = '[data-testid="dock-params-popover"]';
    const select = async (index: number) => {
      const node = '.react-flow__node[data-id="node-' + index + '"]';
      await page.waitForSelector(node);
      await page.$eval(node, el => (el as HTMLElement).click());
      await page.waitForSelector(node + '.selected');
      await page.waitForSelector('.otv-dock-footer-controls');
    };
    await select(0);
    if (screenshots) await page.screenshot({ path: path.join(screenshots, locale + '.png') });
    assert.equal(await page.$(button), null);
    assert.equal(await page.$('.otv-dock-footer-controls > .otv-dock-sep:last-child'), null);
    await select(1);
    const label = () => page.$eval(button, el => el.textContent);
    assert.equal(await label(), 'v2');
    await page.click(button);
    await page.waitForSelector(panel + ' .otv-chip');
    await page.click(panel + ' .otv-chip');
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent === 'v1', {}, button);
    await select(2);
    assert.equal(await label(), '$0.2500');
    await page.click(button);
    await page.waitForSelector(panel);
    assert.match(await page.$eval(panel, el => el.textContent ?? ''), /\$0\.2500/);
    for (const [index, pattern] of [[3, /9:16 · .+ · 1[张×]/], [4, /9:16 · .+ · \d+s · 1[个×]/], [5, /Voiceover Track|人声对白轨/]] as const) {
      await select(index);
      assert.match(await label() ?? '', pattern);
    }
    await page.close();
  }
});
