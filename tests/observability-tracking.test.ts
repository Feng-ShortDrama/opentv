import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { artifactKey, creationKeys } from '../shared/creation-tracking.ts';
import { toTrackingWorkId } from '../shared/tracking-config.ts';
import assert from 'node:assert/strict';
import { createServer as httpServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';
import { startMockCollector, waitForCondition } from './helpers/tracking-collector.ts';
import { resourceCounts } from '../web/src/tracking/web-monitor.ts';

async function studio(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'opentv-metrics-'));
  const configPath = path.join(dir, 'config.json');
  const set = (diagnosticsEnabled: boolean) => writeFile(configPath, JSON.stringify({
    settings: { telemetryEnabled: true, diagnosticsEnabled },
  }));
  await set(true);
  const collector = await startMockCollector();
  const handle = await createServer({
    configPath, projectsDir: path.join(dir, 'projects'), templatesPath: path.join(dir, 'templates.json'),
    webDistDir: path.resolve('web/dist'), enableWatcher: false,
    tracking: { spmA: 99, endpoint: collector.url, environment: 'test', forceAllowInTests: true },
  });
  const { url } = await handle.listen(0, '127.0.0.1');
  t.after(async () => {
    handle.server.closeAllConnections();
    await handle.close();
    await collector.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { url, collector, set, handle };
}

test('local scrape and OTLP omit paths, DNT requests and revoked diagnostics', async t => {
  const payloads: string[] = [];
  const sink = httpServer((req, res) => {
    let body = '';
    req.on('data', buf => body += buf);
    req.on('end', () => { payloads.push(body); res.end('{}'); });
  });
  sink.listen(0, '127.0.0.1');
  await once(sink, 'listening');
  t.after(() => { sink.close(); });
  const address = sink.address();
  assert.ok(address && typeof address !== 'string');
  const env = t.mock.property(process, 'env');
  env.env = { ...env.env, OPENTV_LOCAL_METRICS: '1', OPENTV_LOCAL_TRACES: '1',
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:' + address.port + '/v1/traces' };
  const { url, handle } = await studio(t);
  const read = (route: string, headers = {}) => fetch(url + '/api/' + route, { headers });
  await read('settings?key=privateCanary');
  await read('settings', { DNT: '1' });
  assert.equal((await read('metrics', { DNT: '1' })).status, 404);
  const metrics = await (await read('metrics')).text();
  assert.match(metrics, /lens_http_requests_total\{status_class="2xx"\} 1\n/);
  assert.doesNotMatch(metrics, /Canary|session|settings/);
  await handle.close();
  assert.equal(payloads.length, 1);
  assert.doesNotMatch(payloads[0], /Canary|settings|session/);
  assert.equal(JSON.parse(payloads[0]).resourceSpans[0].scopeSpans[0].spans.length, 1);
  const second = await studio(t);
  await fetch(second.url + '/api/settings');
  await second.set(false);
  assert.equal((await fetch(second.url + '/api/metrics')).status, 404);
  await second.handle.close();
  assert.equal(payloads.length, 1);
});

test('Web reports only bounded error categories and honors the diagnostics preference', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath) return t.skip('Requires Chrome');
  const { url, collector, set } = await studio(t);
  const browser = await launchBrowser(t, { executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  const endpoint = url + '/api/remake/adapt/analyze';
  page.on('request', req => {
    if (req.url() === endpoint) return req.respond({ status: 500, contentType: 'application/json', body: '{"error":"serverCanary"}' });
    return new URL(req.url()).hostname === '127.0.0.1' ? req.continue() : req.abort();
  });
  const errors = () => collector.events.filter(e => e.event === 'web_error');
  const trigger = () => page.evaluate(() => new Promise<void>(resolve => {
    setTimeout(() => { throw new Error('privateCanary'); });
    setTimeout(() => { throw new Error('anotherCanary'); });
    const img = new Image();
    img.onerror = () => resolve();
    img.src = '/assets/missingCanary.png';
    document.body.append(img);
  }));
  for (const enabled of [true, false]) {
    await set(enabled);
    const n = collector.events.filter(e => e.event === 'page_view').length;
    await page.goto(url + '/remake?lang=zh', { waitUntil: 'domcontentloaded' });
    await waitForCondition(() => collector.events.filter(e => e.event === 'page_view').length > n, 15000);
    await trigger();
    await page.locator('::-p-aria(短篇故事[role="tab"])').click();
    await page.locator('[data-testid="adapt-story-input"]').fill('A lighthouse keeper finds a letter from storyCanary.');
    const response = page.waitForResponse(r => r.url() === endpoint);
    await page.locator('[data-testid="adapt-analyze-btn"]:enabled').click();
    const id = (await response).request().headers()['x-opentv-action-id'];
    assert.ok(id);
    const clicks = () => collector.events.filter(e => e.event === 'element_clicked' && e.properties?.action_id === id);
    await waitForCondition(() => clicks().length > 0, 12000);
    assert.equal(clicks().length, 1);
    assert.equal(clicks()[0].properties?.element, 'analyze_reference');
    const issue = () => collector.events.find(e => e.event === 'submission_issue' && e.properties?.action_id === id);
    await waitForCondition(() => Boolean(issue()), 12000);
    assert.ok(issue()?.properties?.submission_id);
    assert.equal(issue()?.properties?.submission_id, clicks()[0].properties?.submission_id);
    if (enabled) {
      await waitForCondition(() => errors().length >= 3, 12000);
      const retry = page.waitForResponse(r => r.url() === endpoint);
      await page.locator('[data-testid="adapt-analyze-btn"]:enabled').click();
      const next = (await retry).request().headers()['x-opentv-action-id'];
      assert.ok(next && next !== id);
      const second = () => collector.events.find(e => e.event === 'submission_issue' && e.properties?.action_id === next);
      await waitForCondition(() => Boolean(second()), 12000);
      assert.equal(second()?.properties?.submission_id, issue()?.properties?.submission_id);
    }
  }
  await page.close();
  assert.deepEqual(errors().map(e => e.properties?.error_category).sort(), ['http_5xx', 'resource', 'runtime']);
  assert.doesNotMatch(JSON.stringify(collector.batches), /Canary/);
  const resources = collector.events.filter(e => e.event === 'page_resources');
  assert.ok(resources.some(e => Number(e.properties?.resource_count) > 0));
  assert.ok(resources.every(e => !e.properties?.slow_resources));
  assert.deepEqual(resourceCounts({ resource_count: 5, slow_resources: ['private'], cached_count: -1 }), { resource_count: 5 });
});

test('adaptation preview and full generation preserve distinct click IDs across canvas and account refresh', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath) return t.skip('Requires Chrome');
  const { url, collector } = await studio(t);
  const browser = await launchBrowser(t, { executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const shots = [1, 2, 3].map(index => ({ index, title: 'Shot', characterIds: [], dialogue: '', durationSec: 5 }));
  const nodes = shots.map(({ index }) => ({
    id: 'adapt-shot-' + index + '-vid', type: 'video', data: { label: 'Clip', status: 'idle', outputAssets: [] },
  }));
  const canvas = { id: 'story', revision: 'v1', nodes, edges: [] };
  let submissions = 0;
  let polled = 0;
  const base = url + '/api/projects/fixture/canvases/story';
  await page.setRequestInterception(true);
  page.on('request', req => {
    const reply = (data: unknown) => req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    if (req.url().startsWith(url + '/api/remake/adapt/session-test')) return reply({
      analysis: { id: 'session-test', sourceKind: 'story', sourceTitle: 'Test', aspectRatio: '9:16',
        characters: [], relationships: [], beats: [], suggestions: [], viralFormula: {} },
      workflow: { projectId: 'fixture', canvasId: 'story', runId: 'r1', characters: [], scenes: [], shots, aspectRatio: '9:16' },
      activeRunId: 'r1', runs: [],
    });
    if (req.url() === base) return reply({ canvas });
    if (req.url() === base + '/run') {
      const jobId = 'batch-' + (++submissions);
      return reply({ jobId, job: { id: jobId, projectId: 'fixture', canvasId: 'story', kind: 'workflow', status: 'running' } });
    }
    if (req.url().startsWith(url + '/api/jobs/batch-')) {
      polled++;
      const job = { id: 'batch-' + submissions, projectId: 'fixture', canvasId: 'story', kind: 'workflow', status: 'completed' };
      return reply({ job, result: { canvas, job } });
    }
    if (req.method() === 'POST' && req.url() !== collector.url) return req.abort();
    return new URL(req.url()).hostname === '127.0.0.1' ? req.continue() : req.abort();
  });
  await page.goto(url + '/remake?lang=zh&session=session-test&run=r1');
  await waitForCondition(() => collector.events.some(e => e.event === 'page_view'), 15000);
  const ids = new Set();
  for (const mode of ['preview', 'full']) {
    const [req] = await Promise.all([
      page.waitForRequest(r => r.url() === base + '/run'),
      page.locator('[data-testid="adapt-run-' + mode + '-btn"]').click(),
    ]);
    const id = req.headers()['x-opentv-action-id'];
    assert.ok(id);
    ids.add(id);
    assert.equal(JSON.parse(req.postData()!).nodeIds.length, mode === 'preview' ? 2 : 3);
    const clicks = () => collector.events.filter(e => e.event === 'element_clicked' && e.properties?.action_id === id);
    await waitForCondition(() => clicks().length > 0, 12000);
    assert.equal(clicks().length, 1);
    assert.partialDeepStrictEqual(clicks()[0].properties, { area: 'remake', element: 'start_job', option_value: mode });
  }
  assert.equal(ids.size, 2);
  // Simulate a job started in another window after this page has rendered.
  nodes[0].data.status = 'running';
  await page.locator('[data-testid="adapt-run-full-btn"]').click();
  const blocked = () => collector.events.filter(e => e.event === 'creation_blocked');
  await waitForCondition(() => blocked().length > 0, 12000);
  assert.equal(submissions, 2);
  assert.equal(polled, 2);
  assert.ok(!collector.events.some(e => e.event === 'submission_issue'));
  assert.equal(blocked().length, 1);
  assert.partialDeepStrictEqual(blocked()[0].properties, { stage: 'full', error_category: 'busy', disposition: 'blocked' });
  const action = blocked()[0].properties?.action_id;
  assert.ok(action && !ids.has(action));
  assert.equal(collector.events.filter(e => e.event === 'element_clicked' && e.properties?.action_id === action).length, 1);
});

test('real playback and download intent keep preview, stale and full versions separate', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath) return t.skip('Requires Chrome');
  const { url, collector } = await studio(t);
  const browser = await launchBrowser(t, { executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const shots = [1, 2, 3].map(index => ({ index, title: 'Shot', characterIds: [], dialogue: '', durationSec: 5 }));
  const nodes = shots.map(({ index }) => ({
    id: 'adapt-shot-' + index + '-vid', type: 'video', data: { label: 'Clip', status: 'idle', outputAssets: [] },
  }));
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) return t.skip('Requires FFmpeg');
  const { stdout: video } = await promisify(execFile)(ffmpeg, [
    '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=96x64:d=3', '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1',
  ], { encoding: 'buffer' });
  let kind = 'preview';
  const asset = { id: 'clip', relativePath: 'fixture.mp4', kind: 'video' };
  const canvas = () => ({ id: 'story', revision: 'v1', edges: [], nodes: [
    ...nodes.map((n, i) => i === 2 && kind === 'preview' ? n :
      { ...n, data: { label: 'Clip', status: 'completed', outputAssets: [asset] } }),
    { id: 'adapt-editor', type: 'editor', data: {
      label: 'Film', status: 'completed', stale: kind === 'stale', outputAssets: [{ ...asset, id: 'result-' + kind }],
    } },
  ] });
  const base = url + '/api/projects/fixture/canvases/story';
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.resourceType() === 'media') return req.respond({ status: 200, contentType: 'video/mp4', body: video });
    const reply = (data: unknown) => req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    if (req.url().startsWith(url + '/api/remake/adapt/session-test')) return reply({
      analysis: { id: 'session-test', sourceKind: 'story', sourceTitle: 'Test', aspectRatio: '9:16',
        characters: [], relationships: [], beats: [], suggestions: [], viralFormula: {} },
      workflow: { projectId: 'fixture', canvasId: 'story', runId: 'r1', characters: [], scenes: [], shots, aspectRatio: '9:16' },
      activeRunId: 'r1', runs: [],
    });
    if (req.url() === base || req.url() === base + '/run') return reply({ canvas: canvas() });
    if (req.method() === 'POST' && req.url() !== collector.url) return req.abort();
    return new URL(req.url()).hostname === '127.0.0.1' ? req.continue() : req.abort();
  });

  for (const version of ['preview', 'stale', 'full']) {
    kind = version;
    const before = collector.events.length;
    await page.goto(url + '/remake?lang=zh&session=session-test&run=r1');
    const selector = '.adp-download-link';
    await page.waitForSelector(selector);
    const label = await page.$eval(selector, el => el.textContent);
    assert.ok(label?.includes(kind === 'full' ? '完整' : '预览'));
    await page.$eval(selector, el => el.addEventListener('click', e => e.preventDefault()));
    await page.$eval('video.adp-prod-final-video', async el => {
      const player = el as HTMLVideoElement;
      player.muted = true;
      await player.play();
      player.pause();
      await player.play();
    });
    await page.click(selector);
    const events = (name: string) => collector.events.slice(before).filter(e => e.event === name);
    await waitForCondition(() => events('element_clicked').length > 0 && events('artifact_played').length > 0, 15000);
    const expected = {
      work_id: toTrackingWorkId('fixture'), ...creationKeys('session-test', 'r1'),
      output_kind: kind, format: 'mp4', artifact_id: artifactKey('fixture', 'result-' + kind),
    };
    assert.equal(events('artifact_played').length, 1);
    assert.partialDeepStrictEqual(events('artifact_played')[0].properties, expected);
    assert.equal(events('element_clicked').length, 1);
    assert.partialDeepStrictEqual(events('element_clicked')[0].properties, {
      ...expected, area: 'remake', element: 'download_film', option_value: kind,
    });
    assert.equal(events('film_ready').length, 0);
  }
  assert.doesNotMatch(JSON.stringify(collector.events), /fixture.mp4|session-test|result-preview/);
});

test('overlapping MCP copies preserve one click per attempt and only acknowledge success', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath) return t.skip('Requires Chrome');
  const { url, collector, handle } = await studio(t);
  t.mock.method(handle.providers, 'getAccountStatus', async () => ({ signedIn: false, mode: 'byok' }));
  t.mock.method(handle.providers, 'listProviders', async () => []);
  t.mock.method(handle.providers, 'listModelsWithWarnings', async () => ({ models: [], warnings: [] }));
  const browser = await launchBrowser(t, { executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1050 });
  await page.setRequestInterception(true);
  page.on('request', req => new URL(req.url()).hostname === '127.0.0.1' ? req.continue() : req.abort());
  // Keep the clipboard untouched. Fail the second copy before completing the first.
  await page.evaluateOnNewDocument(() => {
    const releases: (() => void)[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: () => new Promise<void>((resolve, reject) => {
        releases.push(resolve);
        if (releases.length === 2) {
          reject(new Error('Copy denied'));
          setTimeout(releases[0], 20);
        }
      }),
    } });
    document.execCommand = () => false;
  });
  await page.goto(url + '/mcp-hub', { waitUntil: 'domcontentloaded' });
  await waitForCondition(() => collector.events.some(e => e.event === 'page_view'), 15000);
  await page.locator('[data-testid="mcp-host-card-codex"]').click();
  const button = '.otv-mcp-copy-config-btn';
  await page.waitForSelector(button);
  const id = await page.$eval(button, el => el.getAttribute('data-otv-control'));
  assert.ok(id);
  await page.click(button);
  await page.click(button);
  const rows = () => collector.events.filter(e => e.event === 'element_clicked' &&
    (e.properties?.control_id === id || e.properties?.element === 'copy_config')).map(e => e.properties!);
  await waitForCondition(() => rows().some(p => p.element === 'copy_config') && rows().length >= 2, 15000);
  assert.deepEqual(rows().map(p => p.element).sort(), ['activate', 'copy_config']);
  assert.equal(rows().find(p => p.element === 'copy_config')?.option_value, 'codex');
  assert.ok(rows().every(p => p.control_id === id && p.action_id));
  assert.equal(new Set(rows().map(p => p.action_id)).size, 2);
  await page.close();
});
