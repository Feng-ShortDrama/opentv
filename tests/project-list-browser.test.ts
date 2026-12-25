import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from './fixtures/server.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

test('project listing recovers from 503 and distinguishes partial, filtered and empty results', async t => {
  const executablePath = resolveChromeBinary();
  if (!executablePath) return t.skip('Requires Chrome');
  const root = await mkdtemp(path.join(tmpdir(), 'opentv-list-'));
  const projectsDir = path.join(root, 'projects');
  const handle = await createServer({
    projectsDir, configPath: path.join(root, 'config.json'), webDistDir: path.resolve('web/dist'),
    prismCatalog: { env: 'off' }, enableWatcher: false, writeRuntimeState: false,
  });
  t.after(async () => {
    await handle.close();
    await rm(root, { recursive: true, force: true });
  });
  const { project } = await handle.store.createProject({ id: 'intact', name: 'First cut' });
  const { url } = await handle.listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  let requests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/projects' && request.method() === 'GET' && ++requests === 1) {
      void request.respond({ status: 503, body: '{}' });
    } else void request.continue();
  });
  const notice = '[data-testid="project-list-notice"]';
  const retry = notice + ' button';
  const card = '[data-testid="project-card-intact"]';
  const body = () => page.evaluate(() => document.body.innerText);
  await page.goto(url + '/?lang=en-US');
  await page.waitForSelector(retry);
  assert.match(await body(), /Could not load projects/);
  await page.click('[data-testid="nav-projects"]');
  await page.waitForSelector('.otv-search-wrap input');
  assert.doesNotMatch(await body(), /No local projects yet/);
  await page.waitForSelector(retry);
  assert.match(await body(), /Could not load projects/);
  assert.match(await body(), /Retry/);
  assert.ok((await body()).includes(projectsDir));
  await page.click(retry);
  await page.waitForSelector(card);
  assert.equal(await page.$(notice), null);
  assert.equal(requests, 2);
  await page.type('.otv-search-wrap input', 'no-such-title');
  assert.match(await body(), /No matching projects/);
  const broken = await handle.store.createProject({ id: 'broken', name: 'Broken' });
  await writeFile(path.join(broken.project.rootDir, 'project.json'), '{');
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(window, '__OPENTV_DESKTOP__', { value: {
      storage: async (command: string, group: string) => {
        document.body.dataset.storageAction = command + '/' + group;
        return [];
      },
    } });
  });
  await page.goto(url + '/projects?lang=en-US');
  await page.waitForSelector(notice);
  assert.ok(await page.$(card));
  assert.match(await body(), /Damaged project metadata/);
  await page.click(notice + ' button:last-child');
  assert.equal(await page.evaluate(() => document.body.dataset.storageAction), 'reveal/projects');
  await rm(project.rootDir, { recursive: true });
  await page.click(retry);
  await page.waitForSelector(card, { hidden: true });
  await page.waitForSelector(retry);
  assert.doesNotMatch(await body(), /No local projects yet/);
  await rm(broken.project.rootDir, { recursive: true });
  await page.click(retry);
  await page.waitForFunction(() => document.body.innerText.includes('No local projects yet'));
  assert.equal(await page.$(notice), null);
});
