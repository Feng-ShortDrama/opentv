import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import puppeteer from 'puppeteer-core';
import { createServer } from './fixtures/server.ts';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { makeValidJpeg, VALID_MP4_BUFFER } from './fixtures/media.ts';

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-thumbs-'));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'), configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'), enableWatcher: false,
  });
  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const { project, canvas } = await server.store.createProject({ name: 'Thumbnails' });
  const dir = path.join(project.rootDir, 'assets/thumbnails');
  const thumb = (file: string, width = 480, headers?: Record<string, string>) =>
    server.app.request('/api/projects/' + project.id + '/assets/thumb?w=' + width + '&path=' + encodeURIComponent(file), { headers });
  return { ...server, root, project, canvas, dir, thumb };
}

test('thumbnail requests reject traversal, recursive input and unbounded variants', async t => {
  const { root, project, dir, thumb } = await fixture(t);
  assert.equal((await thumb('assets/../project.json')).status, 400);
  assert.equal((await thumb('assets/thumbnails/test.jpg')).status, 400);
  assert.equal((await thumb('assets/images/test.png', 9999)).status, 400);
  assert.equal((await thumb('assets/images/missing.png')).status, 404);
  const file = 'assets/videos/test.mp4';
  await writeFile(path.join(project.rootDir, file), VALID_MP4_BUFFER);
  const outside = path.join(root, 'outside');
  await mkdir(outside);
  await rm(dir, { recursive: true, force: true });
  await symlink(outside, dir, 'junction');
  assert.equal((await thumb(file)).ok, false);
  assert.deepEqual(await readdir(outside), []);
});

test('still and video thumbnails are scaled, revalidated, hidden and removed with the original', async t => {
  if (!(await resolveMediaBinaries()).ffmpeg) return t.skip('Requires FFmpeg');
  const { project, store, dir, thumb } = await fixture(t);
  const file = 'assets/images/画面 + 100%.png';
  const original = path.join(project.rootDir, file);
  await copyFile('examples/short-drama-neon-rain/thumb-2.png', original);
  const [a, b] = await Promise.all([thumb(file), thumb(file)]);
  assert.equal(a.status, 200);
  const image = Buffer.from(await a.arrayBuffer());
  assert.deepEqual(Buffer.from(await b.arrayBuffer()), image);
  assert.equal(a.headers.get('content-type'), 'image/png');
  assert.equal(Math.max(image.readUInt32BE(16), image.readUInt32BE(20)), 480);
  const etag = a.headers.get('etag')!;
  assert.ok(etag);
  assert.equal((await thumb(file, 480, { 'If-None-Match': etag })).status, 304);
  assert.equal((await readdir(dir)).length, 1);
  await copyFile('examples/comic-drama-cyber-changan/thumb-2.png', original);
  assert.notEqual((await thumb(file)).headers.get('etag'), etag);
  const video = 'assets/videos/test.mp4';
  await writeFile(path.join(project.rootDir, video), VALID_MP4_BUFFER);
  const frame = await thumb(video);
  assert.equal(frame.headers.get('content-type'), 'image/jpeg');
  assert.equal(Buffer.from(await frame.arrayBuffer()).readUInt16BE(0), 0xffd8);
  assert.equal((await store.listProjectAssets(project.id)).length, 2);
  await store.deleteAsset(project.id, file);
  assert.equal((await readdir(dir)).length, 1);
  assert.equal((await thumb(file)).status, 404);
  await store.deleteAsset(project.id, video);
  assert.deepEqual(await readdir(dir), []);
});

test('JPEG sources use a single-file decoder and retain small image dimensions', async t => {
  if (!(await resolveMediaBinaries()).ffmpeg) return t.skip('Requires FFmpeg');
  const { project, thumb } = await fixture(t);
  const file = 'assets/images/still.jpg';
  await copyFile('web/public/covers/ab-compare.jpg', path.join(project.rootDir, file));
  const large = await thumb(file, 320);
  assert.equal(large.status, 200);
  const reduced = Buffer.from(await large.arrayBuffer());
  assert.equal(Math.max(reduced.readUInt32BE(16), reduced.readUInt32BE(20)), 320);
  await writeFile(path.join(project.rootDir, file), makeValidJpeg());
  const response = await thumb(file);
  assert.equal(response.status, 200);
  const image = Buffer.from(await response.arrayBuffer());
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [2, 2]);
});

test('a large gallery and canvas allocate players only on demand and cull offscreen nodes', async t => {
  const executablePath = process.env.CHROME_PATH;
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires npm run build and CHROME_PATH');
  const { store, project, canvas, listen } = await fixture(t);
  const assets = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
    const relativePath = 'assets/videos/shot-' + i + '.mp4';
    const file = path.join(project.rootDir, relativePath);
    if (i === 14) {
      // Exercise playback with a multi-frame clip. The other cards only need posters.
      await copyFile('examples/comic-drama-cyber-changan/assets/videos/changan-vid-1-1-246b88.mp4', file);
    } else {
      await writeFile(file, VALID_MP4_BUFFER);
    }
    return { id: 'a' + i, name: 'Shot ' + i, relativePath, createdAt: '', kind: 'video' as const };
  }));
  await store.updateCanvas(project.id, canvas.id, {
    nodes: assets.map((asset, i) => ({
      id: 'n' + i, type: 'video', position: { x: (i % 6) * 480, y: Math.floor(i / 6) * 440 },
      data: { nodeType: 'video', status: 'completed', label: asset.name, outputAssets: [asset] },
    })),
  });
  const { url } = await listen(0, '127.0.0.1');
  const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(12_000);
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto(url + '/assets');
  await page.waitForSelector('.otv-asset-preview img');
  assert.equal(await page.$$eval('.otv-asset-card', items => items.length), 24);
  assert.equal(await page.$('video'), null);
  await page.click('[data-testid="assets-view"] [aria-live="polite"] + button');
  await page.waitForFunction(() => document.querySelectorAll('.otv-asset-card').length === 6);
  await page.click('.otv-asset-preview');
  await page.waitForSelector('[role="dialog"] video');
  await page.keyboard.press('Escape');
  await page.waitForSelector('video', { hidden: true });

  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
  // Wait for the initial fit. During measurement all nodes mount briefly at 100%.
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.react-flow__viewport');
    return viewport && new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a < 0.5
      && document.querySelectorAll('.otv-video-stage img').length === 30;
  });
  assert.equal(await page.$('.otv-video-stage video'), null);
  await page.keyboard.down('Control');
  await page.keyboard.press('1');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => {
    const count = document.querySelectorAll('.react-flow__node').length;
    const viewport = document.querySelector('.react-flow__viewport');
    return viewport && new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a === 1
      && count > 0 && count < 30;
  });
  // A node visible halfway through the zoom can be culled before playback starts.
  const stage = '[data-id="n14"] .otv-original-preview:not([inert]) .otv-video-stage';
  await page.waitForSelector(stage + ' img', { visible: true });
  await page.hover(stage);
  await page.locator(stage + ' .otv-video-hud-btn').click();
  await page.waitForSelector(stage + ' video');
  await page.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('.otv-video-stage video');
    return video && !video.paused && video.readyState >= 2;
  });
  assert.equal(await page.$$eval('video', items => items.length), 1);
  await page.$eval('.otv-video-stage video', video => (video as HTMLVideoElement).pause());
  await page.waitForFunction(() => !document.querySelector('.otv-video-stage video'), { timeout: 20_000 });
});
