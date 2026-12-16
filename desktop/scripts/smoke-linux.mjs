import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkPricing } from '../e2e/pricing.mjs';
import puppeteer from 'puppeteer-core';
import { checkBudgets } from './budgets.cjs';

async function checkLoopbackConnections(page) {
  // Hold more than Chromium's default HTTP/1.1 pool while making an API call.
  const status = await page.evaluate(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const { signal } = controller;
    try {
      const streams = await Promise.all(Array.from({ length: 8 }, async () => {
        const response = await fetch('/api/events', { signal });
        if (!response.ok || !response.body) throw new Error('Expected an event stream');
        const reader = response.body.getReader();
        if ((await reader.read()).done) throw new Error('Stream ended early');
        return reader;
      }));
      const health = await fetch('/api/health?media=0', { signal });
      await Promise.all(streams.map(reader => reader.cancel()));
      return health.status;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  });
  assert.equal(status, 200);
}

async function sampleMemory(browser, pid, label) {
  const session = await browser.target().createCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const rss = id => Number(readFileSync(`/proc/${id}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m)?.[1]);
  const renderer = processInfo.filter(p => p.type === 'renderer').reduce((sum, p) => sum + rss(p.id), 0);
  const sidecar = label.endsWith('-canvas') ? 'canvasSidecarMiB' : 'sidecarMiB';
  checkBudgets(label, { [sidecar]: Math.ceil(rss(pid) / 1024), rendererMiB: Math.ceil(renderer / 1024) });
}

const unpacked = fileURLToPath(new URL('../release/linux-unpacked/', import.meta.url));
const home = await mkdtemp(path.join(os.tmpdir(), 'opentv smoke-'));
const executable = path.join(home, 'OpenDesign TV', 'opentv');
const projects = path.join(home, 'projects');
const mediaDir = path.join(home, 'OpenDesign TV', 'resources', 'app-server', 'media');
const media = !process.argv.includes('--missing');
const override = process.argv.includes('--media');
const candidate = process.env.OPENTV_API_ENV === 'test';

async function checkAccount(page, origin) {
  const response = await fetch(origin + '/api/account/status?refresh=true', {
    signal: AbortSignal.timeout(10000),
  });
  const { account } = await response.json();
  assert.equal(account.signedIn, false);
  assert.equal(account.connectorInstalled, true);
  assert.equal(account.connectorVersion, '0.1.14');

  await page.goto(origin + '/settings/general');
  await page.waitForSelector('[data-testid="settings-modal"]');
  assert.equal(Boolean(await page.$('[data-testid="settings-api-environment"]')), candidate);

  // Exercise the real settings button up to the POST boundary. Never send
  // the login request to the server or start a live authorization session.
  await page.goto(origin + '/settings/account');
  const selector = '[data-testid="opendesign-login"]';
  await page.waitForSelector(selector, { visible: true });
  const login = origin + '/api/account/login';
  await page.setRequestInterception(true);
  const intercept = request => {
    if (request.url() !== login) void request.continue();
  };
  page.on('request', intercept);
  const pending = page.waitForRequest(login);
  await page.click(selector);
  const request = await pending;
  assert.equal(request.method(), 'POST');
  await page.waitForSelector(selector + ':disabled');
  await request.respond({ contentType: 'application/json', body: JSON.stringify({ account }) });
  await page.waitForSelector(selector + ':enabled');
  await page.setRequestInterception(false);
  page.off('request', intercept);
}

async function checkExport(origin, project, health) {
  const clip = path.join(home, 'sample.mp4');
  const audio = path.join(home, 'sample.wav');
  const options = { env: { PATH: '', HOME: home }, encoding: 'utf8', timeout: 30000 };
  const generate = (...args) => execFileSync(health.ffmpegPath,
    ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', ...args], options);
  generate('color=s=320x180:d=0.5:r=24', '-c:v', 'mpeg4', clip);
  generate('sine=duration=1', audio);
  const response = await fetch(`${origin}/api/projects/${project.id}/canvases/${project.activeCanvasId}/stitch?wait=1`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clipPaths: [clip, clip], audioPaths: [audio, audio],
      subtitles: [{ startSec: 0, endSec: 0.8, text: 'Smoke' }],
    }),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  assert.equal(result.job?.status, 'completed', result.error);
  const output = path.join(project.rootDir, result.asset.relativePath);
  const probe = execFileSync(health.ffprobePath, [
    '-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'json', output,
  ], options);
  assert.deepEqual(JSON.parse(probe).streams.map(s => s.codec_name), ['h264', 'aac', 'mov_text']);
}

async function until(check, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(30);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function findSidecar(pid) {
  const children = readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8');
  for (const id of children.trim().split(' ')) {
    if (!id || !existsSync(`/proc/${id}/cmdline`)) continue;
    const args = readFileSync(`/proc/${id}/cmdline`, 'utf8').split('\0');
    if (args[1]?.endsWith('/app-server/server/index.mjs')) {
      assert.equal(args[0], executable);
      const env = readFileSync(`/proc/${id}/environ`, 'utf8').split('\0');
      assert.ok(env.includes('PATH='), 'Expected empty sidecar PATH');
      return id;
    }
  }
}

async function launch(previous) {
  const env = {
    HOME: home,
    PATH: '',
    LANG: 'C.UTF-8',
    OPENTV_PROJECTS_DIR: projects,
    // Runtime variables must not override either build's default.
    OPENTV_API_ENV: candidate ? 'prod' : 'test',
    OPENTV_TELEMETRY: '0',
  };
  if (process.env.LD_LIBRARY_PATH) env.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH;
  if (override) {
    for (const key of ['FFMPEG_PATH', 'FFPROBE_PATH']) {
      assert.ok(path.isAbsolute(process.env[key] ?? ''), `Set ${key} to an absolute path`);
      env[key] = process.env[key];
      execFileSync(env[key], ['-version']);
    }
  }
  const flags = ['--ozone-platform=headless', '--disable-gpu', '--remote-debugging-port=0'];
  if (process.argv.includes('--no-sandbox')) flags.push('--no-sandbox');
  const start = performance.now();
  const app = spawn(executable, flags, {
    env, cwd: home, detached: true, stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exit = once(app, 'exit');
  let log = '';
  app.stderr.on('data', data => { log += data; });
  let browser;
  try {
    const match = await until(() => {
      if (app.exitCode !== null || app.signalCode) throw new Error('Early exit');
      return log.match(/OpenTV server listening on (http:\/\/127\.0\.0\.1:\d+)/);
    }, 'server');
    const origin = match[1];
    const health = await (await fetch(origin + '/api/health', { signal: AbortSignal.timeout(5000) })).json();
    const healthyMs = Math.round(performance.now() - start);
    assert.equal(health.ok, true);
    assert.equal(health.projectsDir, projects);
    assert.equal(health.ffmpegAvailable, media);
    if (media) {
      assert.equal(health.ffmpegPath, env.FFMPEG_PATH ?? path.join(mediaDir, 'ffmpeg'));
      assert.equal(health.ffprobePath, env.FFPROBE_PATH ?? path.join(mediaDir, 'ffprobe'));
    }
    const pid = findSidecar(app.pid);
    assert.ok(pid, 'No bundled sidecar child');
    const runtimeFile = path.join(home, '.opentv', 'runtime.json');
    const runtime = JSON.parse(readFileSync(runtimeFile, 'utf8'));
    assert.equal(runtime.pid, Number(pid));
    assert.equal(runtime.origin, origin);
    assert.equal(runtime.managedBy, 'desktop-sidecar');
    const ws = await until(() => log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1], 'DevTools');
    browser = await puppeteer.connect({ browserWSEndpoint: ws, defaultViewport: null });
    const target = await browser.waitForTarget(t => t.url().startsWith(origin + '/'));
    const page = await target.page();
    await page.waitForSelector('[data-testid="home-view"]', { visible: true });
    assert.equal(Boolean(await page.$('[data-testid="api-environment-badge"]')), candidate);
    assert.equal(await page.evaluate(() => typeof window.__OPENTV_DESKTOP__.switchApiEnvironment === 'function'), candidate);
    const homeMs = Math.round(performance.now() - start);
    const label = previous ? 'reopen' : 'create';
    checkBudgets(label, { healthyMs, homeMs });
    await sampleMemory(browser, pid, label + '-home');
    await checkLoopbackConnections(page);
    assert.ok(await page.evaluate(async () =>
      typeof window.opentvDesktop?.selectFolder === 'function' &&
      (await window.__OPENTV_DESKTOP__.getAppInfo()).isPackaged));
    const check = await fetch(origin + '/api/mcp/check', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'both' }), signal: AbortSignal.timeout(30000),
    });
    const mcp = await check.json();
    assert.ok(mcp.http?.ok && mcp.stdio?.ok, JSON.stringify(mcp));
    await checkPricing(page);
    await page.click('[data-testid="home-import-menu"]');
    await page.waitForSelector('[data-testid="link-folder-btn"]', { visible: true });
    await page.click('[data-testid="link-folder-btn"]');
    await page.waitForSelector('[data-testid="link-folder-modal"] .otv-modal-body button');
    const version = await page.evaluate(async () => (await window.__OPENTV_DESKTOP__.getAppInfo()).appVersion);
    assert.equal(health.version, version);
    await page.goto(origin + '/settings/about');
    await page.waitForFunction(expected =>
      document.querySelector('.otv-sc-about-hero .otv-sc-pill')?.textContent === 'v' + expected, {}, version);
    await checkAccount(page, origin);
    await page.goto(origin + '/settings/privacy');
    await page.waitForFunction(ready => (ready ? /FFmpeg Ready|FFmpeg 已就绪/ : /FFmpeg missing|缺少 FFmpeg/)
      .test(document.body.innerText), {}, media);

    const project = previous ?? await page.evaluate(async () => {
      const response = await fetch('/api/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Packaged smoke' }),
      });
      if (response.status !== 201) throw new Error('Project creation failed');
      return (await response.json()).project;
    });
    const opened = await page.evaluate(async id =>
      (await fetch('/api/projects/' + encodeURIComponent(id))).json(), project.id);
    assert.equal(opened.project.name, 'Packaged smoke');
    assert.equal(opened.activeCanvas.id, project.activeCanvasId);
    await page.goto(`${origin}/projects/${project.id}/canvas/${project.activeCanvasId}`);
    await page.waitForSelector('[data-testid="canvas-sub-bar"]', { visible: true });
    await page.waitForSelector('.react-flow', { visible: true });
    if (media && !previous) await checkExport(origin, project, health);
    await sampleMemory(browser, pid, label + '-canvas');
    await page.evaluate(() => { void window.__OPENTV_DESKTOP__.windowClose(); });
    await until(() => app.exitCode !== null || app.signalCode, 'app exit', 8000);
    assert.deepEqual(await exit, [0, null]);
    assert.ok(!existsSync('/proc/' + pid), 'Orphan sidecar');
    assert.ok(!existsSync(runtimeFile), 'Stale sidecar runtime state');
    console.log({ action: previous ? 'reopen' : 'create', media, healthyMs, homeMs, stoppedPid: pid });
    return project;
  } catch (error) {
    console.error(log.replace(/ws:\/\/\S+/g, '[debug endpoint]').slice(-3000));
    // Only clean up the isolated process group after a failed assertion.
    if (app.pid) {
      try { process.kill(-app.pid, 'SIGKILL'); } catch (cause) {
        if (cause.code !== 'ESRCH') throw cause;
      }
    }
    throw error;
  } finally {
    await browser?.disconnect();
  }
}

try {
  // Relocate the install to catch accidental imports from checkout node_modules.
  await cp(unpacked, path.dirname(executable), { recursive: true });
  if (!media) await rm(mediaDir, { recursive: true });
  const project = await launch();
  await launch(project);
} finally {
  await rm(home, { recursive: true, force: true });
}
