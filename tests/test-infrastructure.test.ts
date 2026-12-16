import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolveConfig } from 'vite';
import { launchBrowser } from './helpers/browser.ts';
import { createTestViteModuleLoader } from './helpers/vite-loader.ts';

test('the web config disables HMR and watchers in a node:test worker', async () => {
  const { server } = await resolveConfig({ configFile: 'web/vite.config.ts' }, 'serve');
  assert.equal(server.hmr, false);
  assert.equal(server.ws, false);
  assert.equal(server.watch, null);
});

test('only the shared helpers may start Vite and Chromium in tests', () => {
  const offenders: string[] = [];
  for (const path of globSync('tests/**/*.ts')) {
    const file = path.replaceAll('\\', '/');
    const source = readFileSync(file, 'utf8');
    if (file !== 'tests/helpers/vite-loader.ts' &&
      /import\s+(?!type\b)(?!\{\s*(?:build|preview|resolveConfig)\s*\})[^;'"]+from\s*['"]vite['"]|(?:import|require)\(\s*['"]vite['"]/.test(source)) offenders.push(file);
    if (file !== 'tests/helpers/browser.ts' && /puppeteer\.launch\s*\(/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('pricing uses the configured Chrome executable and the existing web build', () => {
  const source = readFileSync('tests/recharge-browser.test.ts', 'utf8');
  assert.match(source, /process\.env\.CHROME_PATH/);
  assert.match(source, /web\/dist/);
  assert.match(source, /--no-sandbox/);
  assert.doesNotMatch(source, /\bbuild\s*\(/);
});

test('parallel module loaders never start Vite WebSocket listeners, even without the web config', async t => {
  const loaders = await Promise.all([createTestViteModuleLoader(t), createTestViteModuleLoader(t, { configFile: false })]);
  for (const { config, httpServer } of loaders) {
    assert.equal(httpServer, null);
    assert.equal(config.server.ws, false);
    assert.equal(config.server.hmr, false);
    assert.equal(config.server.watch, null);
    assert.equal(config.optimizeDeps.noDiscovery, true);
  }
});

test('a file shares Chromium while each test gets fresh cookies, localStorage and IndexedDB', async t => {
  const executablePath = process.env.CHROME_PATH;
  if (!executablePath) return t.skip('Requires CHROME_PATH');
  const options = { executablePath, args: ['--no-sandbox'] };
  let previous: import('puppeteer-core').BrowserContext | undefined;
  for (const phase of ['seed', 'verify']) {
    await t.test(phase, async child => {
      const browser = await launchBrowser(child, options);
      const page = await browser.newPage();
      if (previous) {
        assert.equal(previous.closed, true);
        assert.equal(previous.browser(), page.browser());
        assert.notEqual(previous.id, page.browserContext().id);
      }
      previous = page.browserContext();
      await page.setRequestInterception(true);
      page.on('request', request => request.respond({ contentType: 'text/html', body: '<p>offline</p>' }));
      await page.goto('http://127.0.0.1/');
      const state = await page.evaluate(async seed => {
        if (seed) {
          document.cookie = 'fixture=seed';
          localStorage.setItem('fixture', 'seed');
          await new Promise<void>((resolve, reject) => {
            const db = indexedDB.open('fixture');
            db.onsuccess = () => { db.result.close(); resolve(); };
            db.onerror = () => reject(db.error);
          });
        }
        return [document.cookie, localStorage.getItem('fixture'), (await indexedDB.databases()).length];
      }, phase === 'seed');
      assert.deepEqual(state, phase === 'seed' ? ['fixture=seed', 'seed', 1] : ['', null, 0]);
    });
  }
});
