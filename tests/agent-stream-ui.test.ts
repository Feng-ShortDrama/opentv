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
    name, id: 'opendesign:' + name, displayName: name, modality: 'text', isDefault: name === 'Second',
    providerKind: 'opendesign-account', providerId: 'opendesign-account', categories: [],
  }));
  const session = {
    id: sessionId, projectId, canvasId: canvas.id, title: 'Session', agentId: 'opentv-native',
    mode: 'auto', modelId: models[1].id, messages: [] as AgentMessage[],
  };
  const otherSession = { ...session, id: 'other', title: 'Other session', messages: [] };
  const sessions = '/api/projects/' + projectId + '/agent/sessions';
  let stream: ServerResponse | undefined;
  let accepts = 0;
  const abortBodies: string[] = [];
  let abortStatus = 200;
  const releaseAbort = Promise.withResolvers<void>();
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
              return json({ sessions: [session, otherSession] });
            case sessions + '/' + sessionId + '/messages': {
              const messageId = 'reply-' + ++accepts;
              const createdAt = new Date().toISOString();
              session.modelId = body.modelId;
              session.messages.push(
                { id: 'input-' + accepts, role: 'user', content: body.content, createdAt },
                { id: messageId, role: 'assistant', content: '', createdAt, streaming: true },
              );
              if (body.content === 'Legacy') {
                Object.assign(session.messages.at(-1)!, { content: 'Synchronous reply', streaming: false });
                return json({ session });
              }
              if (body.content === 'Blank ID') return json({ sessionId, messageId: ' ' }, 202);
              if (accepts === 1) await releaseFirst.promise;
              return json({ sessionId, messageId }, 202);
            }
            case sessions + '/' + sessionId + '/abort':
              abortBodies.push(raw);
              if (abortBodies.length === 1) await releaseAbort.promise;
              return json({ ok: abortBodies.length === 1 }, abortStatus);
            case sessions + '/' + sessionId + '/confirm':
              decisions.push(body);
              if (body.requestId.startsWith('expired-')) return json({ ok: false }, Number(body.requestId.slice(8)));
              return json({ ok: true });
            default: return json([]);
          }
        });
      },
    }],
  });
  t.after(() => { releaseAbort.resolve(); releaseFirst.resolve(); stream?.end(); return server.close(); });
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
    localStorage.setItem('opentv.locale', location.search.includes('zh-CN') ? 'zh-CN' : 'en-US');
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
  let zh = false;
  const send = async (input: string) => {
    const turn = accepts + 1;
    await page.type('.otv-agent-composer textarea', input);
    await page.keyboard.press('Enter');
    await until(() => accepts === turn);
    if (input !== 'Legacy') await visible(zh ? '停止' : 'Stop');
  };
  const finish = async (content: string, code?: string, details?: Record<string, unknown>) => {
    const reply = session.messages.at(-1)!;
    Object.assign(reply, { content, streaming: false });
    const count = reads;
    emit(code ? 'agent:error' : 'agent:done', { messageId: reply.id, error: content, code, details });
    await until(() => reads > count);
    await visible(zh ? '发送' : 'Send');
  };

  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.click('[data-testid="home-settings"]');
  await page.waitForSelector('[data-testid="home-model"][data-value="opendesign:Second"]');
  await visible('Second · Default');
  await page.click('[data-testid="home-model"]');
  await page.locator('.otv-select-menu ::-p-text(First)').click();
  await page.keyboard.press('Escape');
  await page.type('[data-testid="home-composer-input"]', 'Create shots');
  await page.keyboard.press('Enter');
  await until(() => accepts === 1 && !!stream);
  assert.equal(session.modelId, models[0].id);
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
  await until(() => abortBodies.length === 1);
  const stopButton = '.otv-agent-composer .otv-btn-primary';
  await page.waitForSelector(stopButton + ':disabled');
  await page.click(stopButton);
  releaseAbort.resolve();
  await finish('aborted', 'aborted');
  await visible('Generation stopped.');
  assert.deepEqual(abortBodies, ['{}']);
  assert.equal(await page.$$eval('.otv-msg-user', (nodes) => nodes.length), 1);
  await send('Finish');
  emit('agent:delta', { messageId: 'reply-1', delta: 'Stale frame' });
  emit('agent:delta', { messageId: 'reply-2', delta: 'Next reply' });
  await visible('Next reply');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Stale frame')), false);
  await finish('Saved answer');
  await visible('Saved answer');
  const fallback = 'https://go.open-design.ai/';
  for (const [rechargeUrl, expected] of [
    ['https://billing.open-design.ai/top-up', 'https://billing.open-design.ai/top-up'],
    ['https://open-design.ai/plans', 'https://open-design.ai/plans'],
    ['javascript:void(0)', fallback],
    ['http://open-design.ai/top-up', fallback],
    ['https://user:pass@open-design.ai/top-up', fallback],
    ['https://example.invalid/top-up', fallback],
    ['https://other-open-design.ai/top-up', fallback],
  ]) {
    await send('Billing');
    const link = rechargeUrl.includes('billing.') ? { recharge_url: rechargeUrl } : { rechargeUrl };
    await finish('billing error', 'insufficient_balance', { resetAt: '2030-12-01T00:00:00Z', ...link });
    await visible('Insufficient plan allowance');
    await visible('2030');
    const opened = await page.evaluate(() => {
      delete document.body.dataset.opened;
      const replies = document.querySelectorAll('.otv-msg-assistant');
      replies[replies.length - 1].querySelector<HTMLButtonElement>('[role=alert] button')!.click();
      return document.body.dataset.opened;
    });
    assert.equal(opened, expected);
  }
  await send('Limited');
  await finish('rate error', 'rate_limited');
  await visible('Please try again later');
  await send('Reconnect');
  emit('agent:delta', { messageId: session.messages.at(-1)!.id, delta: 'Partial' });
  await visible('Partial');
  Object.assign(session.messages.at(-1)!, {
    content: 'Partial response recovered',
    toolCalls: [{ id: 'restored', name: 'restored_tool', status: 'completed', arguments: {} }],
  });
  stream!.end();
  await visible('Partial response recovered');
  await visible('restored_tool');
  stream!.end();
  Object.assign(session.messages.at(-1)!, { streaming: false, content: 'Finished while offline' });
  await visible('Finished while offline');
  await send('Login');
  await finish('login error', 'not_signed_in');
  await visible('Sign in to OpenDesign');
  await visible('Sign in to use your account models.');
  await send('Legacy');
  await visible('Synchronous reply');
  await visible('Send');
  await send('Blank ID');
  emit('agent:delta', { messageId: session.messages.at(-1)!.id, delta: 'Bound by event' });
  await visible('Bound by event');
  await finish('Recovered ID');
  await send('Partial error');
  emit('agent:delta', { messageId: session.messages.at(-1)!.id, delta: 'Keep this draft' });
  await finish('Failure after partial response', 'custom_error');
  await visible('Failure after partial response');
  await visible('Keep this draft');
  await send('Unavailable');
  await finish('No such model', 'model_unavailable');
  await visible('This model is unavailable');
  for (const status of [404, 200, 500]) {
    await send('Stop resync');
    abortStatus = status;
    const recovered = 'Recovered from abort ' + status;
    Object.assign(session.messages.at(-1)!, { streaming: false, content: recovered });
    await click('Stop');
    await visible(recovered);
  }
  await send('Switch');
  await click('Switch session');
  await page.locator('.otv-select-menu ::-p-text(Other session)').click();
  await page.waitForSelector('[aria-label="Switch session"][data-value="other"]');
  confirm('inactive');
  await until(() => decisions.length === 3);
  assert.deepEqual(decisions[2], { requestId: 'inactive', approved: false });
  emit('agent:delta', { messageId: session.messages.at(-1)!.id, delta: 'Background update' });
  await click('Switch session');
  await page.locator('.otv-select-option[title="Session"]').click();
  await visible('Background update');
  await finish('Finished in background');
  await send('Navigate');
  confirm('three');
  confirm('four');
  await visible('Generate three');
  emit('agent:done', { messageId: session.messages.at(-3)!.id });
  const workspaceUrl = page.url();
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await until(() => decisions.length === 5);
  assert.deepEqual(new Set(decisions.slice(3)), new Set([{ requestId: 'three', approved: false }, { requestId: 'four', approved: false }]));
  // Reload a saved bare account ID with a different catalog default.
  zh = true;
  session.modelId = 'First';
  Object.assign(session.messages.at(-1)!, { streaming: false, content: 'Saved' });
  await page.goto(workspaceUrl + '?lang=zh-CN', { waitUntil: 'domcontentloaded' });
  await visible('Saved');
  await click('切换 Agent / 模型');
  await page.waitForSelector('[aria-label="选择 Agent 模型"][data-value="opendesign:First"]');
  await send('测试');
  assert.equal(session.modelId, 'opendesign:First');
  await finish('缺少模型', 'model_unavailable');
  await visible('当前模型不可用，请选择其他模型。');
  await send('登录');
  await finish('需要登录', 'not_signed_in');
  await visible('请先登录，再使用账户模型。');
  await visible('登录 OpenDesign');
  await send('确认超时');
  // Fire only the confirmation deadline, leaving SSE and the browser clock untouched.
  await page.evaluate(() => {
    const schedule = window.setTimeout;
    window.setTimeout = ((handler: TimerHandler, ms: number, ...args: unknown[]) => {
      if (ms > 115_000 && ms <= 120_000 && typeof handler === 'function') {
        window.setTimeout = schedule;
        window.addEventListener('expire-test', () => handler(), { once: true });
        return 0;
      }
      return schedule(handler, ms, ...args);
    }) as typeof window.setTimeout;
  });
  confirm('timeout');
  await visible('Generate timeout');
  await page.evaluate(() => window.dispatchEvent(new Event('expire-test')));
  await page.waitForSelector('[role=dialog]', { hidden: true });
  assert.equal(decisions.length, 5);
  for (const status of [404, 409, 410]) {
    const count = decisions.length;
    const response = page.waitForResponse((res) => res.url().endsWith('/confirm') && res.status() === status);
    confirm('expired-' + status);
    await visible('Generate expired-' + status);
    await click('确认');
    await response;
    await until(() => decisions.length === count + 1);
  }
  await finish('请求超限', 'rate_limited');
  await visible('请求过于频繁，请稍后重试。');
  assert.equal(await page.evaluate(() => document.body.innerText.includes('未能提交确认结果')), false);
  assert.deepEqual(errors, []);
});
