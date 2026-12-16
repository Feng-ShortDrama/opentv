import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkPricing } from './pricing.mjs';
import { chromium } from 'playwright';
import pkg from '../package.json' with { type: 'json' };

const executablePath = resolve(process.argv[2]);
const screenshots = resolve(process.argv[3]);
const platform = { win32: 'windows', darwin: process.arch === 'x64' ? 'macos-x64' : 'macos' }[process.platform] ?? process.platform;
const model = 'local/minimax-h3-fl2va';
const prompt = 'A slow camera pan over the sea';

async function smoke(attempt) {
  const home = await mkdtemp(join(tmpdir(), 'opentv-ui-'));
  const projects = join(home, 'projects');
  let step = 'launch';
  let app, browser, page, video;
  let generated = false;
  const errors = [];
  // Same SGLang protocol as tests/local-h3.test.ts. Only the upstream model is simulated.
  const provider = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/videos' && video) {
      generated = true;
      req.resume();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: [{ b64_json: video }] }));
    } else {
      res.writeHead(404).end();
    }
  });
  const start = name => {
    step = name;
    console.log(`[ui smoke ${attempt}/2] ${platform} ${step}`);
  };
  const capture = async () => {
    await page.screenshot({ path: join(screenshots, `${platform}-${step}.png`), animations: 'disabled' });
    assert.deepEqual(errors, []);
  };
  try {
    start('launch');
    await new Promise((resolve, reject) => provider.once('error', reject).listen(0, '127.0.0.1', resolve));
    const config = join(home, 'config.json');
    const contents = JSON.stringify({
      settings: { locale: 'en-US', defaultModels: { video: model }, telemetryEnabled: false },
      providers: [{
        id: 'local-minimax-h3', kind: 'local-video', name: 'Local MiniMax H3', enabled: true,
        baseUrl: `http://127.0.0.1:${provider.address().port}`, notes: 'engine=sglang', defaultVideoModel: model,
      }],
    });
    await writeFile(config, contents);
    // Test API builds always use the isolated candidate profile.
    const testHome = join(home, '.opentv', 'desktop-candidate', 'test');
    await mkdir(testHome, { recursive: true });
    await writeFile(join(testHome, 'config.json'), contents);
    // Electron resolves the Windows shell folders before starting DevTools.
    if (process.platform === 'win32') {
      await mkdir(join(home, 'AppData', 'Roaming'), { recursive: true });
      await mkdir(join(home, 'AppData', 'Local'), { recursive: true });
    }
    // Playwright's Electron launcher needs the Node inspector. The signed binary
    // permits Chromium CDP only. Keep the port ephemeral and loopback-only.
    app = spawn(executablePath, [
      '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-gpu', '--noerrdialogs',
    ], {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...process.env, HOME: home, USERPROFILE: home, AMR_HOME: join(home, 'vela'),
        ...(process.platform === 'win32' ? {
          APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
        } : {}),
        OPENTV_CONFIG_PATH: config, OPENTV_PROJECTS_DIR: projects,
        OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off',
      },
    });
    const endpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for Chromium')), 45000);
      let log = '';
      app.once('error', error => { clearTimeout(timer); reject(error); });
      app.once('exit', code => {
        clearTimeout(timer);
        reject(new Error('Early Electron exit ' + code));
      });
      app.stderr.on('data', chunk => {
        log = (log + chunk).slice(-4096);
        const ws = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+)\s/.exec(log);
        if (ws) {
          clearTimeout(timer);
          resolve(ws[1]);
        }
      });
    });
    browser = await chromium.connectOverCDP(endpoint, { isLocal: true, timeout: 30000 });
    const context = browser.contexts()[0];
    context.on('weberror', e => errors.push(e.error().message));
    page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 60000 });
    page.setDefaultTimeout(30000);
    const ui = id => page.getByTestId(id);
    await ui('home-view').waitFor();
    assert.equal(await page.evaluate(() => document.visibilityState), 'visible');
    const info = await page.evaluate(() => window.__OPENTV_DESKTOP__.getAppInfo());
    assert.equal(info.isPackaged, true);
    assert.equal(info.projectsDir, projects);
    const origin = new URL(page.url());
    assert.equal(origin.hostname, '127.0.0.1');
    const health = await (await page.request.get(new URL('/api/health', origin).href)).json();
    assert.equal(health.ok, true);
    await capture();

    start('pricing');
    await checkPricing(page, capture);

    start('help');
    // Native application menus are covered by scripts/updates.test.mjs.
    // Windows uses a hidden title bar. Exercise the actual in-window Help and update entries.
    await ui('sidebar-user-btn').click();
    await ui('locale-zh-btn').click();
    await ui('sidebar-settings-btn').click();
    await ui('settings-nav-help').getByText('帮助', { exact: true }).click();
    await page.getByRole('heading', { name: '帮助', exact: true }).waitFor();
    await capture();

    start('about');
    await ui('settings-nav-about').click();
    const hero = page.locator('.otv-sc-about-hero');
    await hero.getByRole('button', { name: /检查更新|Check for Updates/ }).waitFor();
    assert.equal(await hero.locator('.otv-sc-pill').innerText(), 'v' + pkg.version);
    await capture();
    await ui('settings-go-back').click();

    start('create');
    await ui('new-canvas-card').click();
    const rail = page.locator('.otv-rail');
    await rail.waitFor();
    await capture();

    start('save');
    await rail.getByRole('button', { name: /^(Add|添加节点)$/ }).click();
    await page.locator('.otv-menu-node-item').getByText(/^(Video|视频)$/).click();
    await page.locator('.react-flow__node').click();
    await ui('dock-modes-btn').click();
    await ui('dock-modes-popover').getByText(/Text to Video|文生视频/).click();
    // The initial catalog can still be loading when the mode changes.
    await ui('dock-models-btn').click();
    await page.locator('.otv-model-row').filter({ hasText: 'MiniMax H3 · Local Free (T2V' }).click();
    const input = page.locator('.otv-dock-prompt-input');
    await input.click();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/canvases/') &&
        r.request().postData()?.includes(prompt)),
      page.keyboard.insertText(prompt),
    ]);
    assert.ok(response.ok());
    const { canvas } = await response.json();
    assert.equal(canvas.nodes[0].data.prompt, prompt);
    assert.equal(canvas.nodes[0].data.model, model);
    await capture();

    start('reopen');
    await ui('tab-home-btn').click();
    await ui('nav-projects').click();
    await ui('projects-view').waitFor();
    await page.reload();
    await ui('project-card-' + canvas.projectId).click();
    await page.locator('.react-flow__node').click();
    await input.getByText(prompt, { exact: true }).waitFor();
    await capture();

    start('generate');
    const clip = join(home, 'sample.mp4');
    execFileSync(health.ffmpegPath, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=teal:s=320x180:r=24:d=1',
      '-c:v', 'libopenh264', '-pix_fmt', 'yuv420p', clip,
    ]);
    video = await readFile(clip, 'base64');
    await ui('dock-run-btn').click();
    await page.waitForFunction(() => document.querySelector('.react-flow__node video')?.readyState >= 2);
    assert.ok(generated, 'Expected a request to the local SGLang fixture');
    await capture();

    start('export');
    await ui('export-settings-btn').click();
    // A candidate uses its own persistent partition. Playwright only sets the
    // download policy for the default browser context when attaching via CDP.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: home });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 90000 }),
      ui('export-confirm').click(),
    ]);
    await ui('export-download').waitFor({ timeout: 60000 });
    assert.equal(await download.failure(), null);
    const file = join(home, download.suggestedFilename());
    const probe = execFileSync(health.ffprobePath, [
      '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'json', file,
    ]);
    assert.equal(JSON.parse(probe).streams[0].codec_name, 'h264');
    await page.waitForFunction(() => document.querySelector('.otv-export-preview video')?.readyState >= 2);
    await capture();
  } catch (error) {
    console.error(`[ui smoke ${attempt}/2] ${platform} failed at ${step}`, error);
    if (page) {
      await page.screenshot({ path: join(screenshots, `${platform}-failed-${step}.png`) }).catch(() => {});
    }
    throw error;
  } finally {
    try {
      await browser?.close();
      if (app?.pid && app.exitCode === null && !app.signalCode) {
        const exited = once(app, 'exit');
        const kill = setTimeout(() => app.kill('SIGKILL'), 8000);
        app.kill();
        await exited.finally(() => clearTimeout(kill));
      }
    } finally {
      provider.close();
      await rm(home, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

await mkdir(screenshots, { recursive: true });
try {
  await smoke(1);
} catch {
  console.warn('Retrying the packaged UI smoke once with a fresh project and configuration');
  await smoke(2);
}
