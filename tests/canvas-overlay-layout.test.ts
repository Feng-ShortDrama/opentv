import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { createServer } from '../server/index.ts';
import { storagePrefix } from '../web/src/store/preferences.ts';
import { AGENT_WIDTH_STORAGE_KEY } from '../web/src/utils/workspaceLayoutPrefs.ts';

test('canvas errors, notifications and navigation leave adjacent controls clear', async (context) => {
  const executablePath = [
    process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find((candidate) => candidate && existsSync(candidate));
  if (!executablePath || !existsSync('web/dist/index.html')) {
    context.skip('Requires local Chrome and npm run build');
    return;
  }

  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-overlays-'));
  const server = await createServer({
    port: 0, host: '127.0.0.1', projectsDir: path.join(root, 'projects'),
    configPath: path.join(root, 'config.json'), templatesPath: path.join(root, 'templates.json'),
    prismCatalog: { env: 'off' }, enableWatcher: false, writeRuntimeState: false, tracking: { spmA: null },
  });
  context.after(async () => {
    if ('closeAllConnections' in server.server) server.server.closeAllConnections();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const { url } = await server.listen(0, '127.0.0.1');
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  context.after(() => browser.close());
  const failures: string[] = [];
  const noAnchors = '.otv-row2,.otv-drawer-header,.otv-quick-edit{anchor-name:none!important}';
  for (const theme of ['dark', 'light']) {
    const { project, canvas } = await server.templateStore.instantiateProject(server.store, 'tpl-comic-changan-16x9');
    const message = '生成失败，服务暂时不可用。'.repeat(12);
    const pairs = [];
    for (const type of ['image', 'video']) {
      const [upper, lower] = canvas.nodes.filter(node => node.type === type).sort((first, second) => first.position.y - second.position.y);
      const errorCode = type === 'video' ? 'insufficient_balance' : theme === 'light' ? 'auth_expired' : undefined;
      await server.store.updateNode(project.id, canvas.id, upper.id, {
        data: { status: 'error', errorMessage: message, errorCode },
      });
      pairs.push({
        upper: upper.id,
        lower: lower.id,
        title: type === 'image' ? message : '当前工作区额度不足，本次未扣费。',
        summary: errorCode === 'auth_expired' ? 'OpenDesign 登录已过期，提示词已保留' : undefined,
      });
    }

    const session = await browser.createBrowserContext();
    const newPage = async () => {
      const tab = await session.newPage();
      tab.setDefaultTimeout(10_000);
      await tab.setViewport({ width: 1280, height: 800 });
      return tab;
    };
    const page = await newPage();
    await page.evaluateOnNewDocument((mode, widthKey, prefix) => {
      localStorage.setItem(prefix + 'theme', mode);
      localStorage.setItem(prefix + 'locale', 'zh-CN');
      localStorage.setItem(prefix + 'canvasMinimapVisible', '1');
      localStorage.setItem(prefix + 'canvasScrollbarMode', mode === 'dark' ? 'always' : 'auto');
      localStorage.setItem(widthKey, '720');
    }, theme, AGENT_WIDTH_STORAGE_KEY, storagePrefix);
    await page.goto(`${url}/projects/${project.id}/canvas/${canvas.id}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.otv-minimap', { visible: true });
    await page.waitForSelector('.otv-agent-sidebar', { visible: true });
    await page.waitForSelector('[data-testid="node-error-cta-insufficient_balance"]', { visible: true });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
    await page.waitForFunction(() => {
      const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
      return [...document.querySelectorAll('.react-flow__node')].every(node => {
        const bounds = node.getBoundingClientRect();
        return bounds.left >= stage.left && bounds.right <= stage.right;
      });
    });
    if (theme === 'light') {
      await page.mouse.move(100, 200);
      await page.mouse.wheel({ deltaX: 1 });
      await page.waitForSelector('[data-testid="canvas-scrollbar-y"].visible');
    }
    const layout = await page.evaluate((rows, alwaysShow) => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const bar = rect('.otv-canvas-bottom-bar');
      const map = rect('.otv-minimap');
      const stage = rect('.otv-flow-wrap');
      const track = document.querySelector('[data-testid="canvas-scrollbar-x"]')!;
      const actions = document.querySelectorAll('[data-testid="node-error-cta-insufficient_balance"] :is(a, button)');
      return {
        actionsReachable: actions.length === 2 && [...actions].every(action => {
          const bounds = action.getBoundingClientRect();
          return action.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
        }),
        fullErrors: rows.every(({ upper, title }) =>
          document.querySelector(`[data-id="${upper}"] .otv-node-error-strip`)!.getAttribute('title') === title),
        authSummary: rows.every(({ upper, summary }) =>
          summary === undefined ||
          document.querySelector(`[data-id="${upper}"] .otv-node-error-summary`)!.textContent === summary),
        errorsClear: rows.every(({ upper, lower }) => {
          const selector = `[data-id="${upper}"] .otv-node-error-strip`;
          return rect(selector).bottom <= rect(`[data-id="${lower}"] .otv-node-eyebrow`).top &&
            rect(selector).bottom <= rect(`[data-id="${upper}"] .otv-empty-try-section`).top;
        }),
        mapClear: map.top >= stage.top && map.left >= stage.left && map.right <= stage.right && map.bottom + 8 <= bar.top,
        trackClear: bar.bottom + 6 <= track.getBoundingClientRect().top,
        trackVisibility: track.classList.contains('visible') === alwaysShow,
        toolsFit: ['.otv-canvas-bottom-bar', '.otv-canvas-bottom-bar-track'].every(selector => {
          const element = document.querySelector(selector)!;
          return element.scrollWidth <= element.clientWidth;
        }) && [...document.querySelectorAll('.otv-canvas-bottom-bar-track button')].every(button => {
          const bounds = button.getBoundingClientRect();
          return bounds.width > 0 && bounds.left >= bar.left && bounds.right <= bar.right;
        }),
      };
    }, pairs, theme === 'dark');
    if (theme === 'light') {
      await page.mouse.wheel({ deltaX: 200 });
      await page.waitForSelector('[data-testid="canvas-scrollbar-x"].visible', { timeout: 3000 });
    }
    await page.click('[aria-label="全部功能"]');
    await page.click('[data-testid="drawer-expand-btn"]');
    await page.click('[data-testid="rail-sculta-3d-btn"]');
    await page.waitForSelector('.otv-toast-stack > *', { visible: true });
    const toastClear = await page.evaluate(() => {
      const toast = document.querySelector('.otv-toast')!.getBoundingClientRect();
      const subbar = document.querySelector('.otv-row2')!.getBoundingClientRect();
      const close = document.querySelector('[aria-label="关闭抽屉"]')!;
      const bounds = close.getBoundingClientRect();
      return toast.top >= Math.max(bounds.bottom, subbar.bottom) + 8 && toast.bottom <= innerHeight &&
        close.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
    });
    const toastGap = (target: typeof page, selector = '.otv-row2') => target.evaluate(origin =>
      document.querySelector('.otv-toast')!.getBoundingClientRect().top -
      document.querySelector(origin)!.getBoundingClientRect().bottom, selector);
    await page.addStyleTag({ content: noAnchors });
    assert.equal(await toastGap(page, '.otv-drawer-header'), 12, `${theme} drawer fallback`);
    await page.click('[aria-label="关闭抽屉"]');
    await page.waitForFunction(() => !document.querySelector('.otv-drawer'));
    assert.equal(await toastGap(page), 12, `${theme} subbar fallback`);
    await page.click('[data-testid="dismiss-banner"]');
    await page.waitForFunction(() => !document.querySelector('.otv-announcement'));
    assert.equal(await toastGap(page), 12, `${theme} no announcement`);
    for (const [check, passed] of Object.entries({ ...layout, toastClear })) {
      if (!passed) failures.push(`${theme} ${check}`);
    }
    const blank = await server.store.createProject({ name: '小地图与图片参数' });
    const editor = await newPage();
    await editor.goto(`${url}/projects/${blank.project.id}/canvas/${blank.canvas.id}`, { waitUntil: 'domcontentloaded' });
    await editor.locator('.otv-empty-card:nth-child(2)').click();
    await editor.waitForFunction(() => {
      const card = document.querySelector('.react-flow__node.selected')?.getBoundingClientRect();
      const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
      return card && document.querySelector('.otv-node-actions') && Math.abs(card.left + card.right - stage.left - stage.right) < 1;
    });
    const usable = await editor.$eval('.otv-minimap', map => {
      const box = map.getBoundingClientRect();
      const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
      return box.top >= stage.top && box.right <= stage.right &&
        map.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) &&
        ['.otv-param-dock', '.otv-node-actions', '.otv-canvas-bottom-bar'].every(selector => {
          const other = document.querySelector(selector)!.getBoundingClientRect();
          return box.right <= other.left || box.left >= other.right || box.bottom <= other.top || box.top >= other.bottom;
        });
    });
    assert.ok(usable, `${theme} minimap reachable with image dock`);
    await editor.click('.react-flow__pane', { offset: { x: 24, y: 24 } });
    await editor.waitForSelector('.otv-param-dock', { hidden: true });
    assert.equal(await editor.$eval('.otv-minimap', map =>
      document.querySelector('.otv-canvas-bottom-bar')!.getBoundingClientRect().top - map.getBoundingClientRect().bottom), 16);
    await editor.close();
    if (theme === 'dark') {
      const host = await newPage();
      await host.goto(`${url}/projects/${project.id}/canvas/${canvas.id}?hostChrome=1`, { waitUntil: 'networkidle2' });
      await host.waitForSelector('.otv-workspace');
      await host.click('[data-testid="rail-sculta-3d-btn"]');
      await host.waitForSelector('.otv-toast-stack > *', { visible: true });
      await host.addStyleTag({ content: noAnchors });
      assert.equal(await host.$('.otv-row1, .otv-announcement'), null);
      assert.equal(await toastGap(host), 12, 'host chrome fallback');
      await host.close();

      const quick = await newPage();
      await quick.goto(`${url}/featured`, { waitUntil: 'networkidle2' });
      await quick.click('[data-testid="remix-template-tpl-comic-changan-16x9"]');
      await quick.waitForSelector('.otv-quick-edit', { visible: true });
      await quick.click('[data-testid="rail-sculta-3d-btn"]');
      await quick.waitForSelector('.otv-toast-stack > *', { visible: true });
      assert.ok(await toastGap(quick, '.otv-quick-edit') >= 8, 'quick edit');
      await quick.addStyleTag({ content: noAnchors });
      assert.ok(await toastGap(quick, '.otv-quick-edit') >= 8, 'quick edit fallback');
      await quick.close();
    }
    await session.close();
  }
  assert.deepEqual(failures, []);
});
