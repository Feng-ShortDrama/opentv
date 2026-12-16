import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import puppeteer from 'puppeteer-core';
import { createServer } from '../server/index.ts';
import { probeMedia, resolveMediaBinaries } from '../server/media/ffmpeg.ts';

test('Director 3D records the camera gate into the uploaded MP4 and both video nodes', async (t) => {
  const chrome = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((p) => p && existsSync(p));
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  const { ffmpeg, ffprobe } = await resolveMediaBinaries();
  if (!chrome || !existsSync(path.join(webDistDir, 'index.html')) || !ffmpeg || !ffprobe) {
    return t.skip('Requires Chrome, web/dist, FFmpeg and ffprobe');
  }

  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-director-recording-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const server = await createServer({
    projectsDir: path.join(root, 'projects'),
    configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'),
    webDistDir,
    enableWatcher: false,
    tracking: { spmA: null },
  });
  t.after(() => server.close());
  const { port } = await server.listen(0);
  const browser = await puppeteer.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());

  for (const [width, height, aspectRatio, mode] of [
    [1440, 920, '16:9', 'camera'],
    [1280, 800, '16:9', 'camera'],
    [1280, 800, '16:9', 'director'],
    [1280, 800, '9:16', 'director'],
    [1440, 920, '1:1', 'camera'],
    [1280, 800, '2.39:1', 'camera'],
  ] as const) {
    await t.test(`${width}x${height} ${mode} ${aspectRatio}`, async (st) => {
      const { store } = server;
      const { project, canvas } = await store.createProject({ name: 'Camera gate' });
      await store.addNode(project.id, canvas.id, {
        type: 'stage3d',
        position: { x: 100, y: 100 },
        data: {
          label: 'Stage',
          stage3d: {
            actors: [],
            activeCameraId: 'a',
            startCameraId: 'b',
            endCameraId: 'a',
            cameras: [
              { id: 'a', label: 'A', position: [3.8, 2.4, 4.2], target: [0, 1, 0], aspectRatio },
              { id: 'b', label: 'B', position: [-1.8, 1.65, 2.2], target: [0.6, 1.25, -0.3] },
            ],
          },
        },
      });
      const page = await browser.newPage();
      st.after(() => page.close());
      await page.setViewport({ width, height, deviceScaleFactor: aspectRatio === '1:1' ? 2 : 1 });
      await page.goto(`http://127.0.0.1:${port}/projects/${project.id}/canvas/${canvas.id}`);
      await page.locator('[data-testid="open-director-3d-btn"]').click();
      await page.waitForSelector('.otv-d3d-canvas-host canvas');
      if (mode === 'camera') {
        await page.locator('[data-testid="d3d-mode-camera"]').click();
        await page.waitForSelector('.otv-d3d-cinema-gate');
      }
      const viewport = await page.$eval('.otv-d3d-canvas-host canvas', (el) =>
        `${el.clientWidth}x${el.clientHeight}`);
      await page.$$eval('.otv-d3d-shell button', (buttons) => {
        const record = buttons.find((el) => /Record A→B|录制 A→B 运镜/.test(el.textContent ?? ''));
        if (!(record instanceof HTMLButtonElement) || record.disabled) throw new Error('Record unavailable');
        record.click();
      });

      const videos = async () => (await store.getCanvas(project.id, canvas.id)).nodes
        .filter((node) => node.type === 'video');
      let nodes = await videos();
      const deadline = Date.now() + 45_000;
      while (nodes.length < 2 && Date.now() < deadline) {
        await delay(250);
        nodes = await videos();
      }
      assert.equal(nodes.length, 2);
      const asset = nodes.find((node) => node.data.outputAssets?.length)?.data.outputAssets?.[0];
      assert.ok(asset && asset.relativePath.endsWith('.mp4'));
      const file = await store.resolveAssetAbsolutePath(project.id, asset.relativePath);
      const media = await probeMedia(file);
      st.diagnostic(`viewport ${viewport} -> ${media.videoCodec} ${media.width}x${media.height}`);
      assert.equal(media.videoCodec, 'h264');
      await promisify(execFile)(ffmpeg, ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
      const [w, h] = aspectRatio.split(':').map(Number);
      assert.ok(
        Math.abs(media.width / media.height / (w / h) - 1) <= 0.01,
        `Expected ${aspectRatio} from viewport ${viewport}, got ${media.width}x${media.height}`,
      );
      assert.deepEqual(nodes.map((node) => node.data.aspectRatio), [aspectRatio, aspectRatio]);
    });
  }
});
