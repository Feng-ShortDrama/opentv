import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright';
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
  let app, page, video;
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
      settings: { defaultModels: { video: model }, telemetryEnabled: false },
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
    const diagnostic = setTimeout(() => {
      if (process.platform !== 'win32') return;
      try {
        execFileSync('powershell.exe', ['-NoProfile', '-Command', `
          Add-Type -AssemblyName UIAutomationClient
          Get-Process -Name OpenTV -ErrorAction SilentlyContinue | ForEach-Object {
            Write-Host "OpenTV PID $($_.Id), responding $($_.Responding), window $($_.MainWindowTitle)"
            if ($_.MainWindowHandle -ne 0) {
              $window = [Windows.Automation.AutomationElement]::FromHandle($_.MainWindowHandle)
              if ($window.Current.ClassName -eq '#32770') {
                $window.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition) |
                  ForEach-Object { Write-Host $_.Current.Name }
              }
            }
          }
        `], { timeout: 8000, stdio: 'inherit' });
      } catch {
        console.warn('Could not inspect the native startup window');
      }
    }, 20000);
    app = await _electron.launch({
      executablePath,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-gpu', '--noerrdialogs'],
      env: {
        ...process.env, HOME: home, USERPROFILE: home, AMR_HOME: join(home, 'vela'),
        ...(process.platform === 'win32' ? {
          APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
        } : {}),
        OPENTV_CONFIG_PATH: config, OPENTV_PROJECTS_DIR: projects,
        OPENTV_TELEMETRY: '0', OPENTV_PRISM_ENV: 'off',
      },
      timeout: 45000,
    }).finally(() => clearTimeout(diagnostic));
    app.context().on('weberror', e => errors.push(e.error().message));
    await app.evaluate(() => {
      process.on('uncaughtExceptionMonitor', error => console.error('Uncaught exception:', error.message));
    });
    app.on('console', message => {
      if (message.text().startsWith('Uncaught exception:')) errors.push(message.text());
    });
    page = await app.firstWindow({ timeout: 60000 });
    page.setDefaultTimeout(30000);
    const ui = id => page.getByTestId(id);
    await ui('home-view').waitFor();
    assert.ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()));
    const info = await page.evaluate(() => window.__OPENTV_DESKTOP__.getAppInfo());
    assert.equal(info.isPackaged, true);
    assert.equal(info.projectsDir, projects);
    const origin = new URL(page.url());
    assert.equal(origin.hostname, '127.0.0.1');
    const health = await (await page.request.get(new URL('/api/health', origin).href)).json();
    assert.equal(health.ok, true);
    await capture();

    start('help');
    const menus = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items
      .filter(item => item.visible).map(item => [item.label, item.submenu.items.filter(i => i.visible).map(i => i.label)]));
    for (const name of ['File', 'Edit', 'View']) assert.ok(menus.some(([label]) => label === name), name);
    if (process.platform === 'darwin') {
      assert.ok(menus[0][1].some(label => /Check for Updates|检查更新/.test(label)));
    }
    // Windows uses a hidden title bar. Exercise the actual in-window Help and update entries.
    await ui('sidebar-user-btn').click();
    await ui('sidebar-settings-btn').click();
    await ui('settings-nav-help').getByText(/^(帮助|Help)$/).click();
    await page.getByRole('heading', { name: /^(帮助|Help)$/ }).waitFor();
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
    const file = join(home, 'export.mp4');
    // Electron owns the native Save As dialog. Redirect just this download and await disk completion.
    const download = await app.evaluateHandle(({ BrowserWindow }, file) => ({
      done: new Promise(resolve => {
        const timer = setTimeout(() => resolve('timeout'), 90000);
        BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_, item) => {
          item.setSavePath(file);
          item.once('done', (_, state) => {
            clearTimeout(timer);
            resolve(state);
          });
        });
      }),
    }), file);
    await ui('export-confirm').click();
    await ui('export-download').waitFor({ timeout: 60000 });
    assert.equal(await download.evaluate(handle => handle.done), 'completed');
    const probe = execFileSync(health.ffprobePath, [
      '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'json', file,
    ]);
    assert.equal(JSON.parse(probe).streams[0].codec_name, 'h264');
    await capture();
  } catch (error) {
    console.error(`[ui smoke ${attempt}/2] ${platform} failed at ${step}`, error);
    if (page) {
      await page.screenshot({ path: join(screenshots, `${platform}-failed-${step}.png`) }).catch(() => {});
    }
    throw error;
  } finally {
    try {
      await app?.close();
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
