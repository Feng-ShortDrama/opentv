import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createServer } from './fixtures/server.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

test('a desktop project deep link opens its local canvas while account startup waits for PAC', async t => {
  const webDistDir = resolve('web/dist');
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync(join(webDistDir, 'index.html'))) return t.skip('Requires a built Studio and Chrome');
  const dir = await mkdtemp(join(tmpdir(), 'studio-local-'));
  const gate = Promise.withResolvers<void>();
  const server = await createServer({
    projectsDir: join(dir, 'projects'), configPath: join(dir, 'config.json'), templatesPath: join(dir, 'templates.json'),
    webDistDir, initialProxy: gate.promise, enableWatcher: false, writeRuntimeState: false, prismCatalog: { env: 'off' },
  });
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox'] });
  t.after(async () => {
    await browser.close();
    gate.resolve();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });
  let accounts = 0;
  server.providers.getAccountStatus = async () => {
    accounts++;
    return { signedIn: false, mode: 'byok', connectorInstalled: false, checkedAt: new Date().toISOString() };
  };
  server.agentRuntime.refreshAgentAccount = async () => {};

  const { project, canvas } = await server.store.createProject({ name: 'Local startup' });
  const image = await server.store.importAssetFile(project.id, resolve('examples/short-drama-neon-rain/thumb-1.webp'), {
    filename: 'startup image.webp', kind: 'image',
  });
  const { url } = await server.listen(0, '127.0.0.1');
  const page = await browser.newPage();
  let released = false;
  let pendingReads = 0;
  await page.setRequestInterception(true);
  page.on('request', request => {
    const target = new URL(request.url());
    if (target.origin !== url) return request.abort();
    if (target.searchParams.get('waitForProxy') === '1') pendingReads++;
    if (released && target.pathname.startsWith('/api/') && target.pathname !== '/api/account/status') return request.abort();
    return request.continue();
  });
  await page.goto(url + '/?projectId=' + project.id + '&canvasId=' + canvas.id, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(id => location.pathname.includes(id), { timeout: 15000 }, project.id);
  await page.waitForSelector('.react-flow', { timeout: 15000 });
  const asset = '/api/projects/' + project.id + '/assets/file?path=' + encodeURIComponent(image.relativePath);
  await page.evaluate(src => {
    const img = new Image();
    img.id = 'local-startup';
    img.src = src;
    document.body.append(img);
  }, asset);
  await page.waitForFunction(() => document.querySelector<HTMLImageElement>('#local-startup')!.naturalWidth > 0, { timeout: 5000 });
  assert.equal(pendingReads, 1, 'only one connection should be held for PAC');
  assert.equal(accounts, 0);
  const account = page.waitForResponse(res => res.url().includes('/api/account/status'));
  released = true;
  gate.resolve();
  assert.equal((await account).status(), 200);
  assert.ok(accounts > 0);
});
