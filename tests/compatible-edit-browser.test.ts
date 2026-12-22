import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { videoChannelHash } from '../server/providers/video-submission.ts';
import { videoOrderInputKey } from '../shared/video-order-inputs.ts';
import { VALID_MP4_BUFFER } from './fixtures/media.ts';
import { browserTestConfig, resolveChromeBinary } from './helpers/browser.ts';
import { createTv104Fixture } from './helpers/opendesign-workspace-fixture.ts';

test('a replacement clip offers recovery and confirms one new edit in both languages', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires build and Chrome');
  const { runtime, studio, url } = await createTv104Fixture(t, await resolveMediaBinaries());
  const { store, providers } = studio;
  const providerId = 'studio';
  const model = 'snow';
  const baseUrl = 'https://studio.example.invalid/v1';
  const mode = 'video-to-video';
  const apiKey = 'offline';
  const protocol = 'openai-videos';
  const calls: string[] = [];
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : input);
    if (target.hostname !== 'studio.example.invalid') return original(input, init);
    if (target.pathname === '/v1/models') return Response.json({ data: [{ id: model, type: mode }] });
    calls.push((init?.method ?? 'GET') + ' ' + target.pathname);
    if (target.pathname.endsWith('/content')) return new Response(VALID_MP4_BUFFER);
    return Response.json(init?.method === 'POST' ? { id: 'replacement', status: 'completed' } : { id: 'cut-123', status: 'queued' });
  });
  await providers.upsertProvider({ id: providerId, kind: 'openai-compatible', name: 'Studio', enabled: true, baseUrl, apiKey });
  const browser = await runtime.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const screenshots = browserTestConfig.screenshots;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const locale of ['zh-CN', 'en-US'] as const) {
    await providers.updateUserSettings({ locale });
    const { project, canvas } = await store.createProject({ name: 'Snow' });
    const save = (filename: string) => store.saveAssetBuffer(project.id, { kind: 'video', filename, buffer: VALID_MP4_BUFFER });
    const source = await save('original.mp4');
    const replacement = await save('replacement.mp4');
    const { node } = await store.addNode(project.id, canvas.id, { type: 'video',
      data: { label: 'Snow', model, providerId, mode, prompt: 'Make it snow', inputAssets: [replacement] } });
    delete node.data.mode;
    await store.updateCanvas(project.id, canvas.id, { nodes: [node] });
    await store.addProjectCost(project.id, 0, {
      id: 'order', taskId: 'cut-123', canvasId: canvas.id, nodeId: node.id, status: 'pending',
      compatible: { providerId, protocol }, accountHash: videoChannelHash(providerId, protocol, baseUrl, apiKey),
      take: { id: 'cut', createdAt: '', providerId, modelId: model, mode, prompt: 'Make it snow' },
      inputKey: videoOrderInputKey(project, canvas, { ...node, data: { ...node.data, inputAssets: [source] } }, true),
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 860 });
    await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id, { waitUntil: 'networkidle2' });
    const choice = '[data-testid="video-order-switched"]';
    await page.waitForSelector(choice);
    if (screenshots) await page.screenshot({ path: join(screenshots, locale + '.png') });
    assert.match(await page.$eval(choice, el => el.textContent ?? ''), /cut-123/);
    const checked = page.waitForResponse(response => response.url().endsWith('/video-orders/order/recover'));
    await page.locator('[data-testid="check-original-video-order"]').click();
    const response = await checked;
    assert.ok(response.ok(), await response.text());
    assert.deepEqual(calls.splice(0), ['GET /v1/videos/cut-123']);
    await page.locator('[data-testid="confirm-new-video-order"]').click();
    const dialog = '.otv-confirm-dialog';
    await page.waitForSelector(dialog);
    assert.match(await page.$eval(dialog, el => el.textContent ?? ''), /cut-123/);
    assert.deepEqual(calls, []);
    if (screenshots) await page.screenshot({ path: join(screenshots, locale + '-confirm.png') });
    await page.locator(dialog + ' [data-testid$="-confirm"]').click();
    await page.waitForFunction(selector => !document.querySelector(selector), {}, choice);
    await page.waitForNetworkIdle();
    assert.equal((await store.getProject(project.id)).videoOrders?.at(-1)?.status, 'saved', calls.join(','));
    assert.deepEqual(calls.splice(0), ['POST /v1/videos/edits', 'GET /v1/videos/replacement/content']);
    await page.close();
  }
});
