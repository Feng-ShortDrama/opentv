import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { OpenDesignMediaError } from '../server/providers/opendesign.ts';
import type { WorkflowJob } from '../shared/types.ts';
import { failureGuide } from '../web/src/i18n/workflow-failure.ts';
import { pollJob } from '../web/src/api/job-poll.ts';
import { VALID_MP4_BUFFER, VALID_PNG_BUFFER } from './fixtures/media.ts';
import { createServer } from '../server/index.ts';
import { browserTestConfig } from './helpers/browser.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

for (const [locale, status] of [['zh-CN', 'pending'], ['en-US', 'succeeded']] as const) test('workflow failures ' + locale, async t => {
  const { executablePath, screenshots } = browserTestConfig;
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires build and Chrome');
  const home = await mkdtemp(path.join(os.tmpdir(), 'workflow-guide-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({ HOME: home, USERPROFILE: home, PATH: browserTestConfig.path, OPENTV_TELEMETRY: '0' });
  const studio = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, tracking: { spmA: null },
  });
  fixture.trackStudio(studio);
  await studio.providers.updateUserSettings({ locale });
  const { store } = studio;
  const { project, canvas } = await store.createProject({ name: 'Night train' });
  const ids = [project.id, canvas.id] as const;
  for (const [i, label] of ['Platform', 'Departure', 'Window'].entries()) {
    await store.addNode(...ids, { id: 'image-' + i, type: 'image', position: { x: 50 + i * 430, y: 250 },
      data: { label, prompt: label, batchCount: 2, mode: 'text-to-image' } });
  }
  await store.updateCanvas(...ids, { edges: [{ id: 'next', source: 'image-0', target: 'image-2' }] });
  await store.addNode(...ids, { id: 'clip', type: 'video', position: { x: 50, y: 690 },
    data: { label: 'Final shot', batchCount: 2, prompt: 'Train departs', mode: 'text-to-video' } });
  await store.addProjectCost(project.id, 0, {
    id: 'order', taskId: 'task', accountHash: 'fixture', canvasId: canvas.id, nodeId: 'clip',
    status, waitTimedOut: 'needs_reconciliation',
    take: { id: 'take', createdAt: new Date().toISOString(), prompt: 'Train departs' },
  });
  let calls = 0, checks = 0;
  const unexpected = async () => { calls++; throw new Error('Unexpected generation'); };
  studio.executor['providers'] = {
    generateVideo: unexpected, generateAudio: unexpected, generateText: unexpected,
    generateImage: async () => {
      if (++calls === 1) return { outputs: [{ buffer: VALID_PNG_BUFFER, mimeType: 'image/png' }], model: 'mock' };
      if (calls === 2) throw new Error('Network timeout');
      throw new OpenDesignMediaError('image', 403, 'input_image_rejected');
    },
    recoverVideo: async (_order, update) => {
      if (++checks === 1) return undefined;
      await update('succeeded', 0);
      return VALID_MP4_BUFFER;
    },
  };
  const { url } = await studio.listen(0, '127.0.0.1');
  const run = (scope: { all: true } | { nodeIds: string[] }) => pollJob<{ job: WorkflowJob }>(
    async (route, init) => (await fetch(url + '/api' + route, init)).json(),
    `/projects/${project.id}/canvases/${canvas.id}/run`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: t.signal,
      body: JSON.stringify({ ...scope, concurrency: 1, stopOnError: false }),
    }, undefined, 10_000);
  const { job } = await run({ all: true });
  assert.equal(job.status, 'completed');
  assert.deepEqual(job.nodeFailures?.map(f => f.reason), ['network', 'policy', 'order', 'skipped']);
  assert.equal(calls, 3);
  const browser = await fixture.launchBrowser({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
  await page.waitForSelector('.react-flow__node[data-id="image-0"] .otv-node-error-strip');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('.otv-failure-list');
  assert.equal(await page.$$eval('.otv-failure-list button', buttons => buttons.length), 5);
  assert.equal(await page.$$eval('.otv-node-error-strip .otv-batch-warning', nodes => nodes.length), 1);
  const warning = await page.$eval('.react-flow__node[data-id="image-0"] .otv-node-error-strip .otv-batch-warning', el => el.textContent);
  assert.equal(warning, failureGuide[locale].batch(2));
  assert.deepEqual(await page.$$eval('.otv-failure-list .otv-batch-warning', els => els.map(el => el.textContent)),
    ['Platform · ' + warning, 'Final shot · ' + warning]);
  if (screenshots) await page.screenshot({ path: path.join(screenshots, 'after-' + locale + '.png') });
  await page.click('[data-testid="tab-home-btn"]');
  await page.waitForSelector('.otv-flow-wrap', { hidden: true });
  await page.goBack();
  await page.waitForSelector('.otv-failure-list');
  const offset = await page.$eval('.otv-workflow-errors', notice => {
    const app = notice.closest<HTMLElement>('.otv-app')!;
    return Math.abs(parseFloat(app.style.getPropertyValue('--otv-workflow-bottom')) -
      (notice.getBoundingClientRect().bottom - app.getBoundingClientRect().top));
  });
  assert.ok(offset < 1, 'returning to the canvas must measure an already mounted failure notice');
  await page.click('.otv-failure-list button');
  await page.waitForSelector('.react-flow__node.selected[data-id="image-0"]');
  const response = page.waitForResponse(res => res.url().endsWith('/video-orders/order/recover'));
  await page.click('.otv-failure-list button:last-child');
  assert.ok((await response).ok());
  await page.waitForFunction(() => document.querySelectorAll('.otv-failure-list button').length === 3);
  assert.doesNotMatch(await page.$eval('.otv-failure-list', el => el.textContent!), /Final shot/);
  assert.equal(checks, 2);
  await store.addProjectCost(project.id, 0, {
    id: 'failed', taskId: 'ended', accountHash: 'fixture', canvasId: canvas.id, nodeId: 'clip',
    status: 'failed', waitTimedOut: true, take: { id: 'ended', createdAt: new Date().toISOString(), prompt: 'Train departs' },
  });
  const terminal = await run({ nodeIds: ['clip'] });
  assert.equal(terminal.job.nodeFailures?.[0].taskId, 'ended');
  await page.reload();
  await page.waitForSelector('.otv-failure-list');
  assert.equal(await page.$$eval('.otv-failure-list button', buttons => buttons.length), 1);
  assert.equal(checks, 2);
  assert.equal(calls, 3);
  await page.setViewport({ width: 640, height: 800 });
  assert.ok(await page.$eval('.otv-failure-list', el => el.scrollWidth <= el.clientWidth));
  await page.click(`.otv-failure-notice [aria-label="${failureGuide[locale].close}"]`);
  await page.waitForSelector('.otv-failure-list', { hidden: true });
});
