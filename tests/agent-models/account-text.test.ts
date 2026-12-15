import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import puppeteer from 'puppeteer-core';
import { createServer as createStudio } from '../../server/index.ts';
import { DEFAULT_MODEL_BY_MODALITY } from '../../shared/model-presets.ts';
import { AgentRuntime } from '../../server/agents/runtime.ts';
import { eventBus } from '../../server/events.ts';
import { extractProjectEntities } from '../../server/projects/entities.ts';
import { ProjectStore } from '../../server/projects/store.ts';
import { clearOpenDesignCaches } from '../../server/providers/opendesign.ts';
import { createWorkflowProviderAdapter, loadLocalEnvOnce, ProviderService } from '../../server/providers/store.ts';
import { WorkflowExecutor } from '../../server/workflows/executor.ts';

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-account-'));
  const amr = path.join(home, '.amr');
  await mkdir(amr);
  loadLocalEnvOnce(home);
  const original = process.env;
  process.env = {
    HOME: home, USERPROFILE: home, AMR_HOME: amr, LOCALAPPDATA: home, XDG_DATA_HOME: home,
    TEMP: home, TMP: home, TMPDIR: home,
    OPENTV_VELA_BIN: process.execPath, SystemRoot: original.SystemRoot, OPENTV_TELEMETRY: '0',
    NODE_TEST_CONTEXT: original.NODE_TEST_CONTEXT, NO_PROXY: '127.0.0.1',
  };
  clearOpenDesignCaches();
  const runtimeKey = randomUUID();
  const controlKey = randomUUID();
  const atlasKey = randomUUID();
  const state = { status: 200, catalog: 0, chats: 0, atlas: 0, tools: false, json: 0 };
  const server = createServer(async (req, res) => {
    const json = (data: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const bearer = req.headers.authorization;
    if (req.url === '/atlas/api/v1/models') return json({ data: [] });
    if (req.url === '/api/v1/media/models?include_audio=true' && bearer === 'Bearer ' + controlKey) {
      return json({ models: [{ model: 'still', kind: 'image' }] });
    }
    if (req.url === '/atlas/v1/chat/completions' && bearer === 'Bearer ' + atlasKey) {
      state.atlas++;
      return json({ choices: [{ message: { content: 'atlas' } }] });
    }
    if (bearer !== 'Bearer ' + runtimeKey) return json({}, 403);
    if (req.url === '/link/v1/models') {
      state.catalog++;
      return json({ data: [{ id: 'one', name: 'Model One' }, { id: 'two' }] });
    }
    if (req.url !== '/link/v1/chat/completions') return json({}, 404);
    state.chats++;
    let raw = '';
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (state.status !== 200) return json({ error: 'private upstream diagnostic' }, state.status);
    if (body.stream) {
      if (body.model !== 'one' || !body.tools?.length || body.tool_choice !== 'auto') return json({}, 400);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (delta: unknown) => res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n');
      const last = body.messages.at(-1);
      if (last.role !== 'tool') {
        send({ tool_calls: [{ index: 0, id: 'call1', function: { name: 'get_', arguments: '{' } }] });
        send({ tool_calls: [{ index: 0, function: { name: 'canvas', arguments: '}' } }] });
      } else {
        state.tools = last.tool_call_id === 'call1' && Boolean(JSON.parse(last.content).revision);
        send({ content: 'Hello' });
        send({ content: ' world' });
      }
      return res.end('data: [DONE]\n\n');
    }
    if (body.response_format?.type === 'json_object') state.json++;
    const content = JSON.stringify({
      entities: [{ name: 'Link character', kind: 'character' }],
      shots: [{ title: 'Opening', scene: 'Link scene', durationSec: 5 }], model: body.model,
    });
    return json({ choices: [{ message: { content } }] });
  });
  t.after(async () => {
    process.env = original;
    clearOpenDesignCaches();
    server.close();
    server.closeAllConnections();
    await rm(home, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const apiUrl = 'http://127.0.0.1:' + address.port;
  const signIn = async (withRuntime = true) => {
    const prod = { apiUrl, controlKey, runtimeKey: withRuntime ? runtimeKey : undefined, linkUrl: apiUrl + '/link/v1/' };
    await writeFile(path.join(amr, 'config.json'), JSON.stringify({ profiles: { prod } }));
    clearOpenDesignCaches();
  };
  const providers = new ProviderService(path.join(home, 'config.json'));
  const configureAtlas = (key: boolean) => providers.upsertProvider({
    id: 'atlascloud', kind: 'atlascloud', enabled: true, baseUrl: apiUrl + '/atlas', apiKey: key ? atlasKey : '',
  });
  await configureAtlas(false);
  const store = new ProjectStore(path.join(home, 'projects'));
  const { project, canvas } = await store.createProject({ name: 'Account text' });
  const runtime = new AgentRuntime({ projectStore: store, providers });
  return { home, state, providers, runtime, signIn, configureAtlas, project, canvas, store };
}

test('native turns stream Link text and execute fragmented tool calls after sign-in', async t => {
  const { state, runtime, providers, project, signIn } = await fixture(t);
  const session = await runtime.createSession(project.id);
  const send = () => runtime.sendMessage(project.id, session.id, { content: 'Show canvas' });
  await assert.rejects(send, /AtlasCloud API key is missing/);
  await signIn();
  const catalog = await providers.listModels({ providerId: 'opendesign-account' });
  assert.ok(catalog.some(m => m.id === 'opendesign:still' && m.modality === 'image'));
  assert.ok(catalog.some(m => m.id === 'opendesign:one' && m.displayName === 'Model One' && m.modality === 'text'));
  const deltas: unknown[] = [];
  t.after(eventBus.subscribe(e => { if (e.type === 'agent:delta') deltas.push(e.payload?.delta); }));
  const result = await send();
  assert.deepEqual(deltas, ['Hello', ' world']);
  assert.equal(result.messages.at(-1)?.content, 'Hello world');
  assert.equal(result.messages.at(-1)?.toolCalls?.[0].status, 'completed');
  assert.equal(result.modelId, 'opendesign:one');
  assert.equal(state.tools, true);
  assert.equal(state.catalog, 1);
  assert.equal(state.chats, 2);
});

test('configured AtlasCloud keeps its presets and explicit account models still use Link', async t => {
  const { signIn, configureAtlas, providers, state } = await fixture(t);
  await signIn();
  await configureAtlas(true);
  const result = await providers.generateText({ messages: [], model: DEFAULT_MODEL_BY_MODALITY.text });
  assert.equal(result.content, 'atlas');
  assert.equal(state.atlas, 1);
  assert.equal(state.catalog, 0);
  assert.equal(state.chats, 0);
  const account = await providers.generateText({ messages: [], model: 'opendesign:two' });
  assert.equal(JSON.parse(account.content).model, 'two');
});

test('legacy canvas provider pins and extraction honor the preferred Link text model', async t => {
  const { signIn, providers, store, project, canvas, state } = await fixture(t);
  await signIn();
  const settings = await providers.updateUserSettings({
    defaultAgent: { agentId: 'builtin' }, defaultModels: { text: 'opendesign:two' },
  });
  assert.equal(settings.defaultAgent?.agentId, 'opentv-native');
  const gateway = createWorkflowProviderAdapter(providers);
  const executor = new WorkflowExecutor(store, gateway);
  for (const type of ['text', 'script', 'director'] as const) {
    const { node } = await store.addNode(project.id, canvas.id, {
      type, data: { prompt: 'Scene', providerId: 'atlascloud', model: DEFAULT_MODEL_BY_MODALITY.text },
    });
    const result = await executor.runNode(project.id, canvas.id, node.id, { autoCreateWorkflow: false });
    const take = result.node.data.takeHistory?.at(-1);
    assert.equal(take?.modelId, 'opendesign:two');
    assert.equal(take?.providerId, 'opendesign-account');
    assert.match(result.node.data.outputText ?? '', /Link scene/);
  }
  const result = await extractProjectEntities(store, gateway, project.id, { text: 'Story' });
  assert.equal(result.entities[0].name, 'Link character');
  assert.equal(state.json, 3);
  assert.equal(state.chats, 4);
});

test('missing runtime credentials never use control credentials and Link errors stay safe', async t => {
  const { signIn, providers, state } = await fixture(t);
  await signIn(false);
  const generate = () => providers.generateText({ model: 'opendesign:one', messages: [] });
  await assert.rejects(generate, /401.*重新登录/);
  await assert.rejects(providers.generateText({ messages: [] }), /401.*重新登录/);
  assert.equal(state.chats, 0);
  await signIn();
  for (const [status, pattern] of [[402, /credits.*余额/], [429, /Rate limit.*频繁/], [401, /Sign in.*登录/]] as const) {
    state.status = status;
    await assert.rejects(generate, (error: Error) => {
      assert.match(error.message, pattern);
      assert.doesNotMatch(error.message, /private upstream/);
      return true;
    });
  }
});

test('browser login selects Link without a reload and a 402 offers account plans', async t => {
  const executablePath = process.env.CHROME_PATH;
  if (!executablePath || !existsSync(executablePath) || !existsSync('web/dist/index.html')) {
    return t.skip('Requires npm run build and CHROME_PATH');
  }
  const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const { home, providers, store, signIn, state } = await fixture(t);
  const studio = await createStudio({
    projectsDir: store.projectsRoot, configPath: providers.configPath,
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false,
  });
  t.after(async () => {
    await browser.close();
    await studio.close();
  });
  const { url } = await studio.listen(0, '127.0.0.1');
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const target = new URL(request.url());
    if (target.origin !== new URL(url).origin) return request.abort();
    if (target.pathname === '/api/account/login') {
      await signIn();
      return request.respond({ contentType: 'application/json', body: JSON.stringify({
        account: { signedIn: false, connectorInstalled: true },
      }) });
    }
    return request.continue();
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="sidebar-user-btn"]');
  await page.click('[data-testid="sidebar-user-btn"]');
  await page.waitForFunction(() => {
    const login = [...document.querySelectorAll<HTMLButtonElement>('button.otv-nav-item')]
      .find(button => /登录 OpenDesign|Sign in with OpenDesign/.test(button.innerText));
    login?.click();
    return !!login;
  });
  await page.waitForFunction(() => document.querySelector('.otv-composer-select-model')?.textContent?.includes('Model One'));
  state.status = 402;
  await page.type('[data-testid="home-composer-input"]', 'Hello');
  const submitted = page.waitForRequest(req => req.url().endsWith('/messages') && req.method() === 'POST');
  await page.keyboard.press('Enter');
  assert.equal(JSON.parse((await submitted).postData()!).modelId, 'opendesign:one');
  await page.waitForSelector('a[href="https://go.open-design.ai/"]', { visible: true });
  assert.equal(state.chats, 1);
});
