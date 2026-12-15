import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import puppeteer, { type Browser } from 'puppeteer-core';
import type { OpenTvServerHandle } from '../server/index.ts';

test('browser confirms and aborts real embedded turns over HTTP and SSE', { timeout: 30_000 }, async (t) => {
  const chrome = process.env.CHROME_PATH;
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!chrome || !existsSync(chrome) || !existsSync(path.join(webDistDir, 'index.html'))) {
    return t.skip('Requires CHROME_PATH and a built web UI');
  }
  const home = await mkdtemp(path.join(tmpdir(), 'opentv-pi-browser-'));
  const env = { ...process.env };
  const amr = path.join(home, '.amr');
  Object.assign(process.env, {
    HOME: home, USERPROFILE: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home,
    AMR_HOME: amr, OPENTV_HOME: path.join(home, '.opentv'), OPENTV_TELEMETRY: '0',
  });
  delete process.env.OPENTV_PI_AGENT;
  let missing = false;
  const received: string[] = [];
  const link = httpServer(async (req, res) => {
    if (req.url === '/mini/models') return res.end(JSON.stringify({ data: [{ id: 'gpt-4o' }] }));
    if (req.url === '/mini/chat/completions') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      received.push(JSON.parse(raw).model);
      const choices = [{ index: 0, delta: { role: 'assistant', content: 'Mini received' }, finish_reason: 'stop' }];
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return res.end('data: ' + JSON.stringify({ id: 'mini', model: 'gpt-4o', choices }) + '\n\ndata: [DONE]\n\n');
    }
    if (req.url === '/v1/models') {
      return res.end(JSON.stringify({ data: missing ? [] : [{ id: 'director', default: true }] }));
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const last = JSON.parse(raw).messages.at(-1);
    const input = last.content[0]?.text ?? last.content;
    if (input === 'login') return res.writeHead(401).end('{}');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (delta: unknown, finish_reason: string | null) => res.write(
      'data: ' + JSON.stringify({
        id: 'chat', model: 'director', choices: [{ index: 0, delta, finish_reason }],
      }) + '\n\n',
    );
    if (last.role === 'tool') {
      send({ content: 'Tool result received' }, 'stop');
    } else if (input === 'hold') {
      send({ role: 'assistant', content: 'Waiting for stop' }, null);
      return;
    } else {
      send({ role: 'assistant', tool_calls: [{
        id: 'remove', index: 0, type: 'function',
        function: { name: input === 'generate' ? 'opentv_run_node' : 'opentv_delete_node', arguments: JSON.stringify({ nodeId: 'scene' }) },
      }] }, null);
      send({}, 'tool_calls');
    }
    res.end('data: [DONE]\n\n');
  });
  link.listen(0, '127.0.0.1');
  await once(link, 'listening');
  let handle: OpenTvServerHandle | undefined;
  let browser: Browser | undefined;
  t.after(async () => {
    await browser?.close();
    await handle?.close();
    link.closeAllConnections();
    link.close();
    process.env = env;
    await rm(home, { recursive: true, force: true });
  });
  const address = link.address();
  assert.ok(address && typeof address !== 'string');
  await mkdir(amr);
  await writeFile(path.join(amr, 'config.json'), JSON.stringify({
    profiles: { prod: { controlKey: 'fixture', runtimeKey: 'fixture-runtime', apiUrl: 'http://127.0.0.1:' + address.port, linkUrl: 'http://127.0.0.1:' + address.port } },
  }));
  const { createServer } = await import('../server/index.ts');
  handle = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, webDistDir,
  });
  const { url } = await handle.listen(0, '127.0.0.1');
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.setDefaultTimeout(7000);
  await page.setRequestInterception(true);
  const changes: string[] = [];
  let sessionUrl = '';
  page.on('request', (req) => {
    const { origin, pathname } = new URL(req.url());
    if (origin !== url) return req.abort();
    if (pathname.endsWith('/turn')) {
      sessionUrl = req.url().slice(0, -'/turn'.length);
      changes.push('turn');
    }
    if (req.method() === 'PATCH' && req.url() === sessionUrl) changes.push('patch');
    // Only the picker and account status need fixtures. Use the real session, SSE and decision routes.
    if (pathname === '/api/models' || pathname === '/api/account/status') {
      const model = {
        id: 'opendesign:director', name: 'Director', displayName: 'Director', modality: 'text',
        isDefault: true, providerKind: 'opendesign-account', providerId: 'opendesign-account', categories: [],
      };
      const mini = { ...model, id: 'gpt-4o', name: 'gpt-4o', displayName: 'gpt-4o',
        providerKind: 'openai-compatible', providerId: 'Mini-A' };
      return req.respond({
        contentType: 'application/json', body: JSON.stringify(pathname === '/api/models' ? [missing ? mini : model] : { signedIn: true }),
      });
    }
    return req.continue();
  });
  await page.evaluateOnNewDocument(() => localStorage.setItem('opentv.locale', location.search.includes('zh-CN') ? 'zh-CN' : 'en-US'));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="home-model"][data-value="opendesign:director"]');
  await page.keyboard.press('Escape');
  await page.type('[data-testid="home-composer-input"]', 'remove');
  await page.keyboard.press('Enter');
  const click = async (label: string, route: string) => {
    const response = page.waitForResponse((res) => res.url().endsWith('/' + route));
    await page.locator('::-p-aria([name="' + label + '"][role="button"])').click();
    assert.equal((await response).status(), 200);
  };
  const visible = (text: string) => page.waitForFunction((s) => document.body.innerText.includes(s), {}, text);
  await visible('Delete Canvas Node');
  await click('Deny', 'approve');
  await visible('The action was not approved and did not run.');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Tool result received')), false);
  await page.type('.otv-agent-composer textarea', 'hold');
  await page.keyboard.press('Enter');
  await visible('Waiting for stop');
  await click('Stop', 'stop');
  await visible('Generation stopped.');

  // Keep the account signed in but remove its model. A new provider must
  // receive no history or next turn until the user explicitly selects it.
  await handle.providers.upsertProvider({
    id: 'Mini-A', name: 'Mini-A', enabled: true, kind: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:' + address.port + '/mini', defaultTextModel: 'gpt-4o',
  });
  missing = true;
  changes.length = 0;
  const saved = (await (await fetch(sessionUrl)).json()).session;
  assert.equal(saved.modelId, 'opendesign:director');
  assert.ok(saved.messages.length >= 2);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await visible('Generation stopped.');
  const composer = '.otv-agent-composer textarea';
  await page.type(composer, 'Continue');
  await page.keyboard.press('Enter');
  await visible('This model is unavailable. Please choose another model.');
  assert.equal(await page.$eval(composer, el => (el as HTMLTextAreaElement).value), 'Continue');
  assert.deepEqual(changes, []);
  const modelId = 'byok:Mini-A:gpt-4o';
  const sendDirect = (modelId: string) => fetch(sessionUrl + '/turn', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'Unselected endpoint', modelId }),
  });
  for (const id of [modelId, 'gpt-4o', '']) {
    const rejected = await sendDirect(id);
    assert.equal(rejected.status, 409);
    assert.equal((await rejected.json()).code, 'session_provider_mismatch');
  }
  const unchanged = (await (await fetch(sessionUrl)).json()).session;
  assert.equal(unchanged.modelId, saved.modelId);
  assert.deepEqual(unchanged.messages, saved.messages);
  assert.deepEqual(received, []);
  await page.click('.otv-agent-composer .otv-picker-trigger');
  await page.locator('.otv-picker-model-select[data-model="' + modelId + '"]').click();
  await page.focus(composer);
  await page.keyboard.press('Enter');
  await visible('Mini received');
  assert.deepEqual(changes, ['patch', 'turn']);
  assert.deepEqual(received, ['gpt-4o']);
  assert.equal((await sendDirect('byok:Mini-B:gpt-4o')).status, 409);
  assert.equal((await sendDirect('opendesign:director')).status, 409);
  missing = false;

  await page.goto(url + '/?lang=zh-CN', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="home-model"][data-value="opendesign:director"]');
  await page.keyboard.press('Escape');
  await page.type('[data-testid="home-composer-input"]', 'generate');
  await page.keyboard.press('Enter');
  await visible('运行画布节点');
  await visible('本次操作可能扣费');
  await click('拒绝', 'approve');
  await visible('此操作未获批准，已跳过。');
  await page.type('.otv-agent-composer textarea', 'login');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.otv-recovery-header')?.textContent?.includes('请先登录'));
});
