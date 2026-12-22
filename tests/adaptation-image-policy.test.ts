import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from '../server/index.ts';
import { toAssetRef } from '../server/projects/asset-paths.ts';
import { imageInputKey } from '../shared/rejected-image.ts';
import type { CanvasNode } from '../shared/types.ts';
import { makeValidPng, VALID_PNG_BUFFER } from './fixtures/media.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

test('adaptation blocks both retry and model switching until a rejected input changes', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires web build and Chrome');
  const root = await mkdtemp(path.join(tmpdir(), 'opentv-adapt-retry-'));
  const studio = await createServer({
    projectsDir: path.join(root, 'projects'), configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'), webDistDir: path.resolve('web/dist'), enableWatcher: false,
  });
  t.after(async () => {
    await studio.close();
    await rm(root, { recursive: true, force: true });
  });
  t.mock.method(studio.providers, 'getAccountStatus', async () => ({ signedIn: true, installed: true }));
  t.mock.method(studio.providers, 'listModelsWithWarnings', async () => ({
    models: [{ id: 'opendesign:happywan', name: 'HappyWan', modality: 'video', providerKind: 'opendesign-account',
      providerId: 'opendesign-account', supportedModes: ['image-to-video'], available: true }], warnings: [],
  }));
  const { project, canvas } = await studio.store.createProject({ name: 'Adaptation' });
  const asset = await studio.store.saveAssetBuffer(project.id, {
    filename: 'frame.png', kind: 'image', buffer: VALID_PNG_BUFFER,
  });
  const node: CanvasNode = {
    id: 'adapt-shot-1-vid', type: 'video', position: { x: 0, y: 0 },
    data: { label: 'Shot', nodeType: 'video', mode: 'image-to-video', status: 'error', model: 'opendesign:magi-2',
      errorMessage: 'Video task failed.', inputAssets: [toAssetRef(asset)] },
  };
  // Another error can replace the message while the rejected input is unchanged.
  node.data.rejectedImage = { key: imageInputKey(canvas, node) };
  await studio.store.updateCanvas(project.id, canvas.id, { nodes: [node] });
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 960 });
    await page.setRequestInterception(true);
    page.on('request', req => {
      if (!req.url().includes('/api/remake/adapt/review?')) return void req.continue();
      void req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
        analysis: { id: 'review', title: 'Review', characters: [], suggestions: [], shots: [] },
        activeRunId: 'run', workflow: { projectId: project.id, canvasId: canvas.id, adaptedTitle: 'Test shot',
          shots: [{ title: 'Test shot', dialogue: '', durationSec: 5, characterIds: [] }] },
      }) });
    });
    async function retryStates() {
      await page.goto(url + '/remake?session=review&run=run');
      await page.waitForFunction(() => document.body.innerText.includes('HappyWan 重拍'));
      return page.$$eval('button', buttons => buttons
        .filter(button => /重试这一镜|HappyWan 重拍/.test(button.innerText)).map(button => button.disabled));
    }
    assert.deepEqual(await retryStates(), [true, true]);
    const replacement = await studio.store.saveAssetBuffer(project.id, {
      filename: 'new.png', kind: 'image', buffer: makeValidPng(50),
    });
    node.data.inputAssets = [toAssetRef(replacement)];
    await studio.store.updateCanvas(project.id, canvas.id, { nodes: [node] });
    assert.deepEqual(await retryStates(), [false, false]);
  } finally {
    await browser.close();
  }
});
