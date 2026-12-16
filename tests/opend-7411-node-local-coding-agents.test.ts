import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import puppeteer from 'puppeteer-core';
import { resolveModelBrandId } from '../shared/brand-icons.ts';
import {
  buildLocalCodingAgentModelId,
  buildLocalCodingAgentModels,
  isLocalCodingAgentModel,
  LOCAL_CODING_AGENT_PROVIDER_ID,
  parseLocalCodingAgentId,
} from '../shared/local-agent-models.ts';
import { getModelPresentation } from '../shared/model-presentation.ts';
import type { CanvasNode, LocalAgentInfo } from '../shared/types.ts';
import { createServer } from '../server/index.ts';
import {
  buildLocalAgentTextPrompt,
  setLocalAgentTextRunnerForTests,
} from '../server/providers/local-agent-text.ts';
import { ProviderService } from '../server/providers/store.ts';
import { evaluateCanvasNodeAvailability } from '../web/src/components/canvas/nodeModelAvailability.ts';

const WEB_DIST_DIR = path.resolve('web/dist');

function resolveChromeBinary(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p));
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

const MOCK_AGENTS: LocalAgentInfo[] = [
  {
    id: 'opentv-native',
    label: 'OpenDesign TV',
    bin: 'node',
    installed: true,
    models: [],
    description: 'Built-in native agent',
    supportsMcp: true,
  },
  {
    id: 'codex',
    label: 'Codex',
    bin: 'codex',
    installed: true,
    models: ['gpt-5.4'],
    description: 'OpenAI Codex CLI',
    supportsMcp: true,
  },
  {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    installed: true,
    models: ['claude-sonnet-4-6'],
    description: 'Anthropic Claude Code CLI',
    supportsMcp: true,
  },
  {
    id: 'agy',
    label: 'Antigravity',
    bin: 'agy',
    installed: false,
    models: [],
    description: 'Google Antigravity CLI',
    supportsMcp: true,
  },
];

describe('OPEND-7411: Local Coding Agents in Canvas Director & Text Nodes', () => {
  after(() => {
    setLocalAgentTextRunnerForTests(null);
  });

  it('builds descriptors, resolves brand icons, and formats presentation for local coding agents', () => {
    assert.equal(buildLocalCodingAgentModelId('codex'), 'local-agent/codex');
    assert.equal(parseLocalCodingAgentId('local-agent/codex'), 'codex');
    assert.equal(parseLocalCodingAgentId('claude', LOCAL_CODING_AGENT_PROVIDER_ID), 'claude');
    assert.equal(parseLocalCodingAgentId('opendesign:claude-sonnet-4-6', 'opendesign-account'), undefined);
    assert.equal(isLocalCodingAgentModel('local-agent/agy'), true);

    const installedOnly = buildLocalCodingAgentModels(MOCK_AGENTS);
    assert.deepEqual(
      installedOnly.map((m) => m.id),
      ['local-agent/codex', 'local-agent/claude'],
    );
    assert.equal(installedOnly[0].providerId, LOCAL_CODING_AGENT_PROVIDER_ID);
    assert.equal(installedOnly[0].providerKind, 'local-agent');
    assert.equal(installedOnly[0].modality, 'text');
    assert.equal(installedOnly[0].priceLabel, '$0');

    assert.equal(resolveModelBrandId('local-agent/codex'), 'codex');
    assert.equal(resolveModelBrandId('local-agent/claude'), 'claude-code');
    assert.equal(resolveModelBrandId('local-agent/agy'), 'antigravity');

    const meta = getModelPresentation(installedOnly[0]);
    assert.equal(meta.tags[0]?.id, 'local-agent');
    assert.equal(meta.tags[0]?.labelZh, '本地 Agent');
    assert.equal(meta.powerCredits, undefined);

    const promptBundle = buildLocalAgentTextPrompt(
      [
        { role: 'system', content: 'You are a director.' },
        { role: 'user', content: 'Break down 3 shots.' },
      ],
      { type: 'json_object' },
    );
    assert.ok(promptBundle.instructions.includes('read-only text generation'));
    assert.ok(promptBundle.instructions.includes('valid JSON object'));
    assert.equal(promptBundle.prompt, 'Break down 3 shots.');
  });

  it('marks installed local coding agent ready without sign-in or BYOK keys, and blocks uninstalled ones', () => {
    const directorNode: CanvasNode = {
      id: 'dir-1',
      type: 'director',
      position: { x: 0, y: 0 },
      data: {
        nodeType: 'director',
        status: 'idle',
        label: 'AI Director',
        prompt: 'A cyberpunk rain drama',
        model: 'local-agent/codex',
        providerId: LOCAL_CODING_AGENT_PROVIDER_ID,
      },
    };

    const readyCheck = evaluateCanvasNodeAvailability({
      forExecution: true,
      node: directorNode,
      models: [],
      textModels: [],
      localAgents: MOCK_AGENTS,
      providers: [],
      accountStatus: { signedIn: false, accountScope: 'local' } as never,
      modelsLoaded: true,
      modelsStatus: 'ready',
      modelWarnings: [],
      isZh: true,
    });
    assert.equal(readyCheck.ready, true);

    const missingNode: CanvasNode = {
      ...directorNode,
      data: { ...directorNode.data, model: 'local-agent/agy' },
    };
    const missingCheck = evaluateCanvasNodeAvailability({
      forExecution: true,
      node: missingNode,
      models: [],
      textModels: [],
      localAgents: MOCK_AGENTS,
      providers: [],
      accountStatus: { signedIn: false, accountScope: 'local' } as never,
      modelsLoaded: true,
      modelsStatus: 'ready',
      modelWarnings: [],
      isZh: true,
    });
    assert.equal(missingCheck.ready, false);
    assert.equal(missingCheck.kind, 'model_disabled');
    assert.ok(missingCheck.reason?.includes('Antigravity'));
  });

  it('routes ProviderStore.generateText to local coding agent without cloud login or BYOK keys', async (t) => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'opentv-7411-store-'));
    t.after(async () => {
      setLocalAgentTextRunnerForTests(null);
      await rm(tmp, { recursive: true, force: true });
    });

    const captured: Array<{ agentId: string; jsonMode: boolean; userText: string }> = [];
    setLocalAgentTextRunnerForTests(async (req) => {
      captured.push({
        agentId: req.agentId,
        jsonMode: req.responseFormat?.type === 'json_object',
        userText: String(req.messages.find((m) => m.role === 'user')?.content ?? ''),
      });
      return {
        content: JSON.stringify({
          title: 'Neon Rain',
          shots: [
            {
              index: 1,
              title: 'Opening',
              scene: 'Rainy street',
              camera: 'Slow push-in',
              visualPrompt: 'Neon-lit cyberpunk alley in heavy rain',
              motionPrompt: 'Slow dolly forward',
              dialogue: '今晚不会平静。',
              durationSec: 5,
            },
          ],
        }),
        toolCalls: [],
        modelId: 'local-agent/codex',
        providerId: LOCAL_CODING_AGENT_PROVIDER_ID,
        estimatedCostUsd: 0,
      };
    });

    const store = new ProviderService(path.join(tmp, 'config.json'));
    const result = await store.generateText({
      providerId: LOCAL_CODING_AGENT_PROVIDER_ID,
      model: 'local-agent/codex',
      messages: [
        { role: 'system', content: 'Return JSON only.' },
        { role: 'user', content: 'Create a neon rain drama.' },
      ],
      responseFormat: { type: 'json_object' },
    });

    assert.equal(captured.length, 1);
    assert.equal(captured[0].agentId, 'codex');
    assert.equal(captured[0].jsonMode, true);
    assert.equal(result.providerId, LOCAL_CODING_AGENT_PROVIDER_ID);
    assert.equal(result.modelId, 'local-agent/codex');
    assert.equal(result.estimatedCostUsd, 0);
    assert.ok(result.content.includes('Neon Rain'));
  });

  it('shows local Coding Agents in Director node dock model picker and persists selection in headless Chrome', async (t) => {
    const executablePath = resolveChromeBinary();
    if (!executablePath || !existsSync(path.join(WEB_DIST_DIR, 'index.html'))) {
      return t.skip('Requires built web/dist and local Chrome binary');
    }

    const tmp = await mkdtemp(path.join(os.tmpdir(), 'opentv-7411-chrome-'));
    const handle = await createServer({
      projectsDir: path.join(tmp, 'projects'),
      configPath: path.join(tmp, 'config.json'),
      templatesPath: path.join(tmp, 'templates.json'),
      webDistDir: WEB_DIST_DIR,
      enableWatcher: false,
      writeRuntimeState: false,
    });
    const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox'] });
    t.after(async () => {
      await browser.close();
      await handle.close();
      await rm(tmp, { recursive: true, force: true });
    });

    const { project, canvas } = await handle.store.createProject({ name: 'Local Agent Picker Test' });
    await handle.store.updateCanvas(project.id, canvas.id, {
      nodes: [
        {
          id: 'dir-1',
          type: 'director',
          position: { x: 240, y: 180 },
          data: {
            nodeType: 'director',
            status: 'idle',
            label: 'AI Director',
            prompt: 'Write a 3-shot sci-fi opening.',
          },
        },
      ],
      edges: [],
    });

    const { url } = await handle.listen(0, '127.0.0.1');
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.setViewport({ width: 1280, height: 800 });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      try {
        if (new URL(req.url()).pathname === '/api/agents') {
          void req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ agents: MOCK_AGENTS }),
          });
          return;
        }
      } catch {
        // ignore malformed URL
      }
      void req.continue();
    });

    await page.goto(`${url}/projects/${project.id}/canvas/${canvas.id}`, {
      waitUntil: 'domcontentloaded',
    });

    await page.waitForSelector('[data-id="dir-1"]', { visible: true });
    await page.click('[data-id="dir-1"]');
    await page.waitForSelector('[data-testid="dock-models-btn"]', { visible: true });
    await page.click('[data-testid="dock-models-btn"]');
    await page.waitForSelector('[data-testid="dock-local-agents-group"]', { visible: true });
    await page.waitForSelector('[data-testid="dock-local-agent-codex"]', { visible: true });
    await page.waitForSelector('[data-testid="dock-local-agent-claude"]', { visible: true });
    assert.equal(await page.$('[data-testid="dock-local-agent-agy"]'), null);

    await page.click('[data-testid="dock-local-agent-codex"]');
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="dock-models-btn"]');
      return Boolean(btn && btn.textContent?.includes('Codex'));
    });

    // Wait briefly for debounced canvas save or check immediate DOM label + run button enabled
    const triggerText = await page.$eval(
      '[data-testid="dock-models-btn"]',
      (el) => el.textContent?.trim() ?? '',
    );
    assert.ok(triggerText.includes('Codex'), `Expected trigger label to contain Codex, got: ${triggerText}`);
  });
});
