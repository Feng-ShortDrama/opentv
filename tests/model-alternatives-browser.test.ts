import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from './fixtures/server.ts';
import { makeValidPng } from './fixtures/media.ts';
import { browserTestConfig, resolveChromeBinary } from './helpers/browser.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

test('the Dock discloses the destination and billing before switching, preserves edits and never submits', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires web build and Chrome');
  const home = await mkdtemp(join(tmpdir(), 'opentv-suggest-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({ HOME: home, PATH: browserTestConfig.path, OPENTV_TELEMETRY: '0' });
  const studio = await createServer({
    projectsDir: join(home, 'projects'), configPath: join(home, 'config.json'), templatesPath: join(home, 'templates.json'),
    enableWatcher: false, tracking: { spmA: null }, prismCatalog: { env: 'off' },
  });
  fixture.trackStudio(studio);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    calls.push(String(input));
    return Response.json({ data: String(input).includes('studio.invalid')
      ? [{ id: 'studio-image', capabilities: { edits: false } }] : [{ id: 'doubao-seedream-4-0' }] });
  });
  for (const id of ['opendesign-account', 'atlascloud']) await studio.providers.upsertProvider({ id, enabled: false });
  for (const [id, name] of [['studio', 'Studio'], ['ark-gallery', 'Gallery']]) {
    await studio.providers.upsertProvider({ id, name, apiKey: 'fixture', enabled: true, kind: 'openai-compatible', baseUrl: 'https://' + id + '.invalid/v1' });
  }
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  for (const locale of ['zh-CN', 'en-US'] as const) {
    await studio.providers.updateUserSettings({ locale });
    const { project, canvas } = await studio.store.createProject({ name: 'Sunset' });
    const asset = await studio.store.saveAssetBuffer(project.id, {
      buffer: makeValidPng(1), filename: 'lake.png', kind: 'image', role: 'reference',
    });
    const prompt = 'Add mountains on the horizon';
    const { node } = await studio.store.addNode(project.id, canvas.id, {
      id: 'lake', type: 'image', position: { x: 220, y: 180 },
      data: { label: 'Lake', model: 'studio-image', providerId: 'studio', mode: 'image-to-image', aspectRatio: '16:9', resolution: '2K', prompt, inputAssets: [asset] },
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(12_000);
    await page.setViewport({ width: 1280, height: 860 });
    const endpoint = '/projects/' + project.id + '/canvases/' + canvas.id;
    const runs: string[] = [];
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/run')) runs.push(req.url());
    });
    await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
    const selector = '.react-flow__node[data-id="' + node.id + '"]';
    await page.waitForSelector(selector);
    await page.$eval(selector, element => (element as HTMLElement).click());
    const banner = '[data-testid="dock-model-unavailable-banner"]';
    await page.waitForSelector(banner);
    await page.waitForSelector(banner + ' [data-testid="switch-alternative-model"]');
    const message = await page.$eval(banner, el => el.textContent);
    assert.match(message, locale === 'zh-CN'
      ? /当前渠道不支持参考图编辑。可改用 Gallery 的 doubao-seedream-4-0。.*发送至 Gallery.*计费/
      : /Try doubao-seedream-4-0 from Gallery.*assets go to Gallery.*billing/);
    await page.evaluate(() => document.fonts.ready);
    if (browserTestConfig.screenshots) await page.screenshot({ path: join(browserTestConfig.screenshots, locale + '.png') });
    await page.setViewport({ width: 980, height: 760 });
    assert.ok(await page.$eval(banner, el => el.scrollWidth <= el.clientWidth));

    const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(endpoint) && r.ok());
    await page.click(banner + ' [data-testid="switch-alternative-model"]');
    await saved;
    await page.waitForSelector(banner, { hidden: true });
    const { data } = (await studio.store.getCanvas(project.id, canvas.id)).nodes[0];
    assert.equal(data.providerId, 'ark-gallery');
    assert.equal(data.model, 'doubao-seedream-4-0');
    assert.equal(data.prompt, prompt);
    assert.equal(data.aspectRatio, '16:9');
    assert.equal(data.resolution, '2K');
    assert.equal(data.inputAssets?.[0].id, asset.id);
    assert.deepEqual(runs, []);
    await page.close();
  }
  assert.ok(calls.every(call => call.endsWith('/models')));
});

test('a failed configured catalog does not silently rebind an unpinned canvas model to account billing', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires web build and Chrome');
  const home = await mkdtemp(join(tmpdir(), 'opentv-billing-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({ HOME: home, PATH: browserTestConfig.path, OPENTV_TELEMETRY: '0' });
  const studio = await createServer({
    projectsDir: join(home, 'projects'), configPath: join(home, 'config.json'), templatesPath: join(home, 'templates.json'),
    enableWatcher: false, tracking: { spmA: null }, prismCatalog: { env: 'off' },
  });
  fixture.trackStudio(studio);
  const { project, canvas } = await studio.store.createProject({ name: 'Catalog failure' });
  const nodes = (['image', 'video'] as const).map((type, i) => ({
    id: type, type, position: { x: 220 + i * 360, y: 180 },
    data: { nodeType: type, label: type, status: 'idle' as const, model: 'private-' + type, prompt: 'Lake' },
  }));
  await studio.store.updateCanvas(project.id, canvas.id, { nodes, edges: [] });
  const accountId = 'opendesign-account';
  t.mock.method(studio.providers, 'getAccountStatus', async () => ({
    signedIn: true, connectorInstalled: true, mode: 'opendesign', checkedAt: new Date().toISOString(),
  }));
  t.mock.method(studio.providers, 'listProviders', async () => [
    { id: accountId, kind: accountId, name: 'OpenDesign', enabled: true },
    { id: 'studio', kind: 'openai-compatible', baseUrl: 'https://studio.invalid', name: 'Studio', enabled: true, hasApiKey: true },
  ]);
  t.mock.method(studio.providers, 'listModelsWithWarnings', async () => ({
    models: nodes.map(({ type }) => ({
      id: 'opendesign:' + type, name: type, displayName: type, providerKind: accountId, providerId: accountId,
      modality: type, categories: ['TEXT-TO-' + type.toUpperCase()], costTier: 'standard',
    })),
    warnings: [{ providerId: 'studio', modality: 'image', code: 'provider_catalog_failed', message: 'Offline' }],
  }));
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  const endpoint = '/projects/' + project.id + '/canvases/' + canvas.id;
  // An unrelated video fallback forces a real save, so the absence of an image change is observable.
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(endpoint) && r.ok());
  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
  await saved;
  const [image, video] = (await studio.store.getCanvas(project.id, canvas.id)).nodes;
  assert.equal(video.data.providerId, accountId);
  assert.equal(image.data.model, 'private-image');
  assert.equal(image.data.providerId, undefined);
  await page.close();
});
