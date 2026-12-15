import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import type { AgentMessage, AppEventType } from '../shared/types.ts';

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dist = path.resolve(import.meta.dirname, '../web/dist');

test('Agent composer streams accepted turns, asks in order and recovers after disconnect', async (t) => {
  if (!existsSync(chrome) || !existsSync(path.join(dist, 'index.html'))) {
    return t.skip('Requires npm run build and a local CHROME_PATH');
  }

  const projectId = 'project-test';
  const sessionId = 'session-test';
  const canvas = { id: 'canvas-test', projectId, name: 'Test', nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
  const project = { id: projectId, name: 'Test', activeCanvasId: canvas.id, canvases: [canvas], aspectRatio: '9:16' };
  const models = ['First', 'Second'].map((name) => ({
    name, id: 'opendesign:' + name, displayName: name, modality: 'text',
    providerKind: 'opendesign-account', providerId: 'opendesign-account', categories: [],
  }));
  const session = {
    id: sessionId, projectId, canvasId: canvas.id, title: 'Session', agentId: 'opentv-native',
    mode: 'auto', modelId: models[1].id, messages: [] as AgentMessage[],
  };
  const sessions = '/api/projects/' + projectId + '/agent/sessions';
  let stream: ServerResponse | undefined;
  let accepts = 0;
  let aborts = 0;
  let reads = 0;
  const decisions: unknown[] = [];
  const releaseFirst = Promise.withResolvers<void>();
  const emit = (type: AppEventType, payload: Record<string, unknown>) => {
    assert.ok(stream && !stream.destroyed);
    const event = { type, projectId, sessionId, payload, timestamp: new Date().toISOString() };
    stream.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const server = await preview({
    configFile: false,
    build: { outDir: dist },
    preview: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'agent-test-api',
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const url = req.url?.split('?')[0] ?? '';
          if (!url.startsWith('/api/')) return next();
          if (url === '/api/events') {
            stream = res;
            res.writeHead(200, { 'Content-Type': 'text/event-stream' });
            emit('connected', {});
            return;
          }
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const body = JSON.parse(raw || '{}');
          const json = (value: unknown, status = 200) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(value));
          };
          switch (url) {
            case '/api/settings': return json({ telemetryEnabled: false });
            case '/api/account/status': return json({ signedIn: true });
            case '/api/models': return json(models);
            case '/api/projects': return json(req.method === 'POST' ? { project, canvas } : []);
            case '/api/projects/' + projectId: return json({ project, activeCanvas: canvas });
            case '/api/projects/' + projectId + '/canvases/' + canvas.id: return json({ canvas });
            case sessions:
              if (req.method === 'POST') return json({ session });
              reads++;
              return json({ sessions: [session] });
            case sessions + '/' + sessionId + '/messages': {
              const messageId = 'reply-' + ++accepts;
              const createdAt = new Date().toISOString();
              session.modelId = body.modelId;
              session.messages.push(
                { id: 'input-' + accepts, role: 'user', content: body.content, createdAt },
                { id: messageId, role: 'assistant', content: '', createdAt, streaming: true },
              );
              if (accepts === 1) await releaseFirst.promise;
              return json({ sessionId, messageId }, 202);
            }
            case sessions + '/' + sessionId + '/abort':
              aborts++;
              return json({ ok: true });
            case sessions + '/' + sessionId + '/confirm':
              decisions.push(body);
              return json({ ok: true });
            default: return json([]);
          }
        });
      },
    }],
  });
  t.after(() => { releaseFirst.resolve(); stream?.end(); return server.close(); });
  const origin = new URL(server.resolvedUrls!.local[0]).origin;
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.setViewport({ width: 1440, height: 900 });
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on('request', (req) => new URL(req.url()).origin === origin ? req.continue() : req.abort());
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('opentv.locale', 'en-US');
    Object.assign(window, { __OPENTV_DESKTOP__: {
      openExternal: async (url: string) => { document.body.dataset.opened = url; return { ok: true }; },
    } });
  });
  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 250 && !condition(); i++) await delay(20);
    assert.ok(condition(), errors.join('\n') || 'Expected API request');
  };
  const visible = (text: string) => page.waitForFunction((s) => document.body.innerText.includes(s), {}, text);
  const click = async (label: string) => {
    await page.locator(`::-p-aria([name="${label}"][role="button"])`).click();
  };
  const send = async (input: string, turn: number) => {
    await page.type('.otv-agent-composer textarea', input);
    await page.keyboard.press('Enter');
    await until(() => accepts === turn);
    await visible('Stop');
  };
  const finish = async (content: string, code?: string, details?: Record<string, unknown>) => {
    const reply = session.messages.at(-1)!;
    Object.assign(reply, { content, streaming: false });
    const count = reads;
    emit(code ? 'agent:error' : 'agent:done', { messageId: reply.id, error: code, code, details });
    await until(() => reads > count);
    await visible('Send');
  };

  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[aria-label="Select Model"][data-value="opendesign:First"]');
  await visible('First · Default');
  await page.click('[aria-label="Select Model"]');
  await page.locator('.otv-select-menu ::-p-text(Second)').click();
  await page.type('[data-testid="home-composer-input"]', 'Create shots');
  await page.keyboard.press('Enter');
  await until(() => accepts === 1 && !!stream);
  assert.equal(session.modelId, models[1].id);
  const messageId = 'reply-1';
  emit('agent:thinking', { messageId, delta: 'Private draft' });
  await visible('Thinking');
  assert.equal(await page.$eval('.otv-msg-assistant details', (el) => el.hasAttribute('open')), false);
  await page.click('.otv-msg-assistant summary');
  await visible('Private draft');
  releaseFirst.resolve();
  emit('agent:delta', { messageId, delta: 'Live reply' });
  emit('agent:tool', { messageId, toolCall: { id: 'tool', name: 'list_shots', status: 'running', arguments: {} } });
  await visible('Live reply');
  await visible('list_shots');
  const confirm = (requestId: string) => emit('agent:confirm', {
    projectId, sessionId, requestId, title: 'Generate ' + requestId, detail: 'Estimate ' + requestId, toolName: 'generate',
  });
  confirm('one');
  confirm('two');
  await visible('Generate one');
  await visible('Estimate one');
  assert.ok(!await page.evaluate(() => document.body.innerText.includes('Generate two')));
  await click('Confirm');
  await visible('Generate two');
  await click('Cancel');
  await until(() => decisions.length === 2);
  assert.deepEqual(decisions, [{ requestId: 'one', approved: true }, { requestId: 'two', approved: false }]);
  await click('Stop');
  await until(() => aborts === 1);
  await finish('aborted', 'aborted');
  await visible('Generation stopped.');
  assert.equal(await page.$$eval('.otv-msg-user', (nodes) => nodes.length), 1);
  await send('Finish', 2);
  emit('agent:delta', { messageId: 'reply-1', delta: 'Stale frame' });
  emit('agent:delta', { messageId: 'reply-2', delta: 'Next reply' });
  await visible('Next reply');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Stale frame')), false);
  await finish('Saved answer');
  await visible('Saved answer');
  await send('Billing', 3);
  const rechargeUrl = 'https://example.invalid/top-up';
  await finish('billing error', 'insufficient_balance', { resetAt: '2030-12-01T00:00:00Z', rechargeUrl });
  await visible('Insufficient plan allowance');
  await visible('2030');
  await click('Top up');
  assert.equal(await page.evaluate(() => document.body.dataset.opened), rechargeUrl);
  await send('Limited', 4);
  await finish('rate error', 'rate_limited');
  await visible('Please try again later');
  await send('Reconnect', 5);
  stream!.end();
  Object.assign(session.messages.at(-1)!, { streaming: false, content: 'Finished while offline' });
  await visible('Finished while offline');
  await send('Login', 6);
  await finish('login error', 'not_signed_in');
  await visible('Sign in to OpenDesign');
  await send('Navigate', 7);
  confirm('three');
  confirm('four');
  await visible('Generate three');
  emit('agent:done', { messageId: 'reply-6' });
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await until(() => decisions.length === 4);
  assert.deepEqual(new Set(decisions.slice(2)), new Set([{ requestId: 'three', approved: false }, { requestId: 'four', approved: false }]));
  assert.deepEqual(errors, []);
});
