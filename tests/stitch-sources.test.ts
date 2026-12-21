import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { stitchSources } from '../shared/stitch-sources.ts';
import type { CanvasDocument, EditorTimelineState } from '../shared/types.ts';
import { VALID_PNG_BUFFER, VALID_WAV_BUFFER } from './fixtures/media.ts';
import { createServer } from './fixtures/server.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

test('OPEND-7634: explicit edits never borrow visuals from other scopes', () => {
  const image = { id: 'still', name: 'Still', kind: 'image', relativePath: 'still.png', createdAt: '' } as const;
  const canvas: CanvasDocument = {
    id: 'canvas', name: 'Test', projectId: 'project', createdAt: '', updatedAt: '',
    nodes: [
      { id: 'frame', type: 'image', position: { x: 0, y: 0 },
        data: { label: 'Frame', nodeType: 'image', status: 'completed', outputAssets: [image] } },
      { id: 'edit', type: 'editor', position: { x: 1, y: 0 },
        data: { label: 'Cut', nodeType: 'editor', status: 'idle' } },
    ], edges: [],
  };
  const editor = { nodeId: 'edit' };
  assert.equal(stitchSources(canvas, {}).blocked, false);
  assert.equal(stitchSources(canvas, { clipPaths: [] }).blocked, true);
  assert.equal(stitchSources(canvas, { ...editor, clipPaths: ['still.png'] }).blocked, true);
  canvas.edges.push({ id: 'link', source: 'frame', target: 'edit' });
  assert.equal(stitchSources(canvas, editor).blocked, false);
  assert.equal(stitchSources(canvas, { ...editor, clipPaths: [] }).blocked, true);
  const timeline: EditorTimelineState = { aspectRatio: '16:9', fps: 24, resolution: '720p', subtitles: [], clips: [
    { id: 'audio', label: 'Sound', kind: 'audio', track: 'audio-vo', startSec: 0, durationSec: 1, assetPath: 'a.wav' },
  ] };
  assert.equal(stitchSources(canvas, { ...editor, timeline }).blocked, true);
  timeline.clips.push({ id: 'frame', label: 'Frame', track: 'video', kind: 'image', startSec: 0,
    durationSec: 3, assetPath: image.relativePath });
  assert.equal(stitchSources(canvas, { ...editor, timeline }).blocked, false);
  timeline.clips[1].durationSec = 0;
  assert.equal(stitchSources(canvas, { ...editor, timeline }).blocked, true);
});

test('OPEND-7634: empty stitch actions stay disabled while ZIP and local still export remain available', async t => {
  const chrome = resolveChromeBinary();
  if (!chrome) return t.skip('Requires Chrome');
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-stitch-source-'));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'), configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'), enableWatcher: false, webDistDir: path.resolve('web/dist'),
  });
  t.after(async () => { await server.close(); await rm(root, { recursive: true, force: true }); });
  const { project, canvas } = await server.store.createProject({ name: 'Export' });
  const audio = await server.store.saveAssetBuffer(project.id, {
    filename: 'sound.wav', buffer: VALID_WAV_BUFFER, kind: 'audio', category: 'audio',
  });
  const image = await server.store.saveAssetBuffer(project.id, {
    filename: 'frame.png', buffer: VALID_PNG_BUFFER, kind: 'image', category: 'image',
  });
  await server.store.updateCanvas(project.id, canvas.id, {
    nodes: [
      { id: 'shot', type: 'video', position: { x: 0, y: 0 },
        data: { nodeType: 'video', status: 'idle', label: 'Opening shot' } },
      { id: 'sound', type: 'audio', position: { x: 0, y: 340 },
        data: { nodeType: 'audio', status: 'completed', label: 'Music', outputAssets: [audio] } },
      { id: 'edit', type: 'editor', position: { x: 500, y: 100 },
        data: { nodeType: 'editor', status: 'idle', label: 'Cut' } },
      { id: 'frame', type: 'image', position: { x: 500, y: 460 },
        data: { nodeType: 'image', status: 'completed', label: 'Frame', outputAssets: [image] } },
    ],
    edges: ['sound', 'shot'].map(source => ({ id: source, source, target: 'edit' })),
  });
  const rejected = await server.app.request(`/api/projects/${project.id}/canvases/${canvas.id}/stitch`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clipPaths: [] }),
  });
  const { jobId } = await rejected.json() as { jobId: string };
  await t.waitFor(() => assert.equal(server.executor.getJob(jobId)?.status, 'error'));
  const { url } = await server.listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath: chrome, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const requests: string[] = [];
  page.on('request', req => { if (req.url().endsWith('/stitch')) requests.push(req.url()); });
  const click = (id: string) => page.locator(`[data-testid="${id}"]`).click();
  const disabled = async (selector: string) => {
    await page.waitForSelector(selector, { visible: true });
    assert.equal(await page.$eval(selector, el => el.matches(':disabled')), true, selector);
  };
  await page.goto(`${url}/projects/${project.id}/storyboard/${canvas.id}?lang=en`);
  await page.locator('[aria-label="Create node or upload"]').click();
  await disabled('.otv-sb-popover-menu .otv-sb-menu-item:last-of-type');
  await page.locator('.otv-sb-popover-menu [data-testid="stitch-locate-shot"]').click();
  await page.waitForSelector('.react-flow__node[data-id="shot"].selected');
  await click('export-settings-btn');
  await page.waitForSelector('[data-testid="export-confirm"]:enabled');
  await click('export-destination');
  await click('export-destination-option-edit');
  await disabled('[data-testid="export-confirm"]');
  await click('export-tab-bundle');
  await page.waitForSelector('[data-testid="export-bundle-download"]:enabled');
  await click('export-tab-video');
  await page.locator('.otv-export [data-testid="stitch-locate-shot"]').click();
  await page.waitForSelector('[data-testid="export-modal"]', { hidden: true });
  await page.reload();
  await page.locator('.otv-subbar-jobs-pill').click();
  await page.waitForSelector(`[data-testid="export-job-action-${jobId}"][title]:disabled`);
  await page.keyboard.press('Escape');
  await page.locator('.otv-editor-empty').click();
  await disabled('[data-testid="dock-run-btn"]');
  await disabled('.otv-editor-card-actions button:last-child');
  await click('dock-open-video-editor-btn');
  await disabled('[data-testid="render-export-btn"]');
  await page.locator('.otv-ve-bin-scroll [data-testid="stitch-locate-shot"]').click();
  await page.waitForSelector('[data-testid="video-editor-workbench"]', { hidden: true });
  await page.waitForSelector('.react-flow__node[data-id="shot"].selected');
  assert.deepEqual(requests, []);
});
