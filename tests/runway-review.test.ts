import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compatibleCatalog, readCompatibleCatalog } from '../shared/compatible-capabilities.ts';
import { buildWorkspacePath } from '../web/src/router/paths.ts';
import { makeValidPng } from './fixtures/media.ts';
import { createServer } from './fixtures/server.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

test('Runway review explains how to fix an unsupported aspect ratio without offering a different model', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires Chrome and built web/dist');
  const home = await mkdtemp(path.join(tmpdir(), 'runway-review-'));
  const env = t.mock.property(process, 'env');
  env.env = { PATH: env.env.PATH, SystemRoot: env.env.SystemRoot, NODE_TEST_CONTEXT: env.env.NODE_TEST_CONTEXT,
    HOME: home, USERPROFILE: home, OPENTV_HOME: home, AMR_HOME: path.join(home, '.amr'),
    OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off' };
  const studio = await createServer({ webDistDir: path.resolve('web/dist'), projectsDir: path.join(home, 'projects'),
    configPath: path.join(home, 'config.json'), templatesPath: path.join(home, 'templates.json'),
    enableWatcher: false, writeRuntimeState: false });
  t.after(async () => {
    await studio.close();
    await rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const { store, providers } = studio;
  const providerId = 'custom-runway';
  const baseUrl = 'https://api.dev.runwayml.com/v1';
  const model = 'veo3.1';
  const models = compatibleCatalog({ providerId, baseUrl }, readCompatibleCatalog([{ id: model }]));
  const provider = { id: providerId, kind: 'openai-compatible', name: 'Runway', enabled: true, hasApiKey: true, baseUrl };
  t.mock.method(providers, 'listProviders', async () => [provider]);
  t.mock.method(providers, 'listModelsWithWarnings', async () => ({ models, warnings: [] }));
  const submit = t.mock.method(providers, 'generateVideo', async () => { throw new Error('Unexpected video request'); });
  const { project, canvas } = await store.createProject({ name: 'Runway' });
  const inputAssets = await Promise.all((['first_frame', 'end_frame'] as const).map((role, i) =>
    store.saveAssetBuffer(project.id, { filename: role + '.png', buffer: makeValidPng(50 + i), kind: 'image', role })));
  await store.addNode(project.id, canvas.id, { type: 'video', data: {
    model, providerId, inputAssets, mode: 'first-last-frame', prompt: 'Waves', aspectRatio: '1:1', durationSec: 8,
  } });
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox'] });
  for (const [locale, hint] of [['zh-CN', /画幅比.*16:9.*9:16/], ['en-US', /aspect ratio.*16:9.*9:16/i]] as const) {
    const page = await browser.newPage();
    await page.goto(url + buildWorkspacePath(project.id, 'canvas', canvas.id) + '?lang=' + locale);
    await page.locator('.otv-bar-run-btn').click();
    await page.waitForSelector('[data-testid="run-review"]');
    const text = await page.$eval('.otv-run-row', el => el.textContent);
    assert.match(text, hint);
    assert.doesNotMatch(text, /没有匹配的模型|No matching model/);
    assert.ok(await page.$eval('[data-testid="review-run"]', el => (el as HTMLButtonElement).disabled));
    await page.close();
  }
  assert.equal(submit.mock.callCount(), 0);
});
