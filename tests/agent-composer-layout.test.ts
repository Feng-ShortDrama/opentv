import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from '../server/index.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIST_DIR = path.join(REPO_ROOT, 'web', 'dist');

function resolveChromePath(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p));
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const MOCK_AGENTS = [
  { id: 'agy', label: 'Antigravity', bin: 'agy', installed: true, models: ['gemini-3.1-pro-preview'] },
  { id: 'claude', label: 'Claude Code', bin: 'claude', installed: true, models: ['claude-sonnet-4-6'] },
  { id: 'dsh', label: 'DeepSeek Harness', bin: 'dsh', installed: true, models: ['deepseek-r1'] },
  { id: 'hermes', label: 'OpenTV Built-in Director', bin: 'hermes', installed: true, models: ['director-pro'] },
].map((agent) => ({ ...agent, version: '1.0.0', description: agent.label, website: 'https://opendesign.tv' }));

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface ToolbarSnapshot {
  composerBox: Rect;
  leftGroup: Rect;
  agentBtn: Rect;
  agentLabel: Rect & { scrollWidth: number; clientWidth: number };
  modeBtn: Rect;
  modeLabel: Rect & { scrollWidth: number; clientWidth: number };
  sendBtn: Rect;
}

describe('AgentPanel composer toolbar layout regressions (OPEND-7093)', () => {
  const tempDirs: string[] = [];

  after(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)));
  });

  it('keeps semantic composer toolbar overflow, ellipsis, and container-query wrap guards in source', async () => {
    const [tsx, css] = await Promise.all([
      readFile(path.join(REPO_ROOT, 'web', 'src', 'components', 'agent', 'AgentPanel.tsx'), 'utf8'),
      readFile(path.join(REPO_ROOT, 'web', 'src', 'components', 'canvas', 'workspace-panels.css'), 'utf8'),
    ]);

    for (const cls of [
      'otv-agent-composer-toolbar',
      'otv-agent-composer-left',
      'otv-agent-composer-right',
      'otv-agent-composer-agent-btn',
      'otv-agent-composer-mode-trigger',
      'otv-agent-composer-send-icon',
    ]) {
      assert.ok(tsx.includes(cls), `AgentPanel.tsx must reference .${cls}`);
    }

    assert.match(css, /\.otv-agent-composer-box\s*\{[^}]*container-type:\s*inline-size;/s);
    assert.match(css, /\.otv-agent-composer-left\s*\{[^}]*min-width:\s*0;/s);
    assert.doesNotMatch(css, /\.otv-agent-composer-left\s*\{[^}]*overflow:\s*hidden;/s);
    assert.match(css, /\.otv-agent-composer-agent-btn\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/s);
    assert.match(css, /\.otv-agent-composer-mode-trigger\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/s);
    assert.match(css, /@container\s*\(max-width:\s*296px\)\s*\{[^}]*\.otv-agent-composer-toolbar\s*\{[^}]*flex-wrap:\s*wrap;/s);
  });

  it('prevents Agent/Mode overlap and keeps Send width stable across EN/ZH, sending, long labels, and narrow widths in headless Chrome', async (t) => {
    const chromePath = resolveChromePath();
    if (!existsSync(path.join(WEB_DIST_DIR, 'index.html')) || !chromePath) {
      t.skip('Requires built web/dist and local Chrome binary');
      return;
    }

    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'opentv-agent-composer-7093-'));
    tempDirs.push(tmpRoot);
    const handle = await createServer({
      port: 0,
      host: '127.0.0.1',
      projectsDir: path.join(tmpRoot, 'projects'),
      configPath: path.join(tmpRoot, 'config.json'),
      templatesPath: path.join(tmpRoot, 'templates.json'),
      webDistDir: WEB_DIST_DIR,
      enableWatcher: false,
      tracking: { spmA: null },
    });

    let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
    const heldRequests: Array<() => void> = [];

    try {
      const { project } = await handle.store.createProject({ name: 'Composer Overlap Regression' });
      const { url } = await handle.listen(0, '127.0.0.1');
      browser = await puppeteer.launch({
        executablePath: chromePath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
      });

      for (const locale of ['en-US', 'zh-CN'] as const) {
        const page = await browser.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err instanceof Error ? err.message : String(err)));

        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
        await page.setRequestInterception(true);
        let interceptedSends = 0;
        page.on('request', (req) => {
          const reqUrl = req.url();
          if (reqUrl.includes('/api/agents') && req.method() === 'GET') {
            void req
              .respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ agents: MOCK_AGENTS }) })
              .catch(() => undefined);
            return;
          }
          if (reqUrl.includes('/agent/sessions/') && reqUrl.endsWith('/messages') && req.method() === 'POST') {
            interceptedSends += 1;
            heldRequests.push(() => {
              void req
                .respond({
                  status: 200,
                  contentType: 'application/json',
                  body: JSON.stringify({
                    session: {
                      id: 'mock-session', title: 'Session 1', agentId: 'agy', modelId: 'gemini-3.1-pro-preview',
                      mode: 'auto', messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
                    },
                  }),
                })
                .catch(() => undefined);
            });
            return;
          }
          void req.continue().catch(() => undefined);
        });

        await page.evaluateOnNewDocument((loc: string) => localStorage.setItem('opentv.locale', loc), locale);
        await page.goto(`${url}/projects/${project.id}/canvas`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="agent-composer-toolbar"]', { timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);

        const waitMenuClosed = () =>
          page.waitForFunction(() => !document.querySelector('.otv-select-menu'), { timeout: 5_000 });

        const selectAgent = async (label: string) => {
          await waitMenuClosed();
          const sel = 'button[aria-label="Select Agent"], button[aria-label="选择 Agent"]';
          if (!(await page.$(sel))) {
            await page.click('[data-testid="agent-composer-agent-btn"]');
            await page.waitForSelector(sel, { timeout: 5_000 });
          }
          await page.click(sel);
          await page.waitForFunction(
            (target: string) =>
              [...document.querySelectorAll('.otv-select-menu .otv-select-option')].some(
                (el) => (el.textContent || '').trim() === target,
              ),
            { timeout: 5_000 },
            label,
          );
          const clicked = await page.evaluate((target: string) => {
            const option = [...document.querySelectorAll('.otv-select-menu .otv-select-option')].find(
              (el) => (el.textContent || '').trim() === target,
            ) as HTMLElement | undefined;
            option?.click();
            return Boolean(option);
          }, label);
          assert.equal(clicked, true, `[${locale}] Expected agent option "${label}"`);
          await waitMenuClosed();
          await page.waitForFunction(
            (target: string) =>
              (document.querySelector('[data-testid="agent-composer-agent-btn"]')?.textContent || '').trim() === target,
            { timeout: 5_000 },
            label,
          );
          await page.click('[data-testid="agent-composer-agent-btn"]');
          await page.waitForFunction((s: string) => !document.querySelector(s), { timeout: 5_000 }, sel);
        };

        const selectMode = async (modeValue: 'auto' | 'plan' | 'canvas-only') => {
          await waitMenuClosed();
          await page.click('[data-testid="agent-composer-mode"]');
          const optionSel = `[data-testid="agent-composer-mode-option-${modeValue}"]`;
          await page.waitForSelector(optionSel, { timeout: 5_000 });
          await page.click(optionSel);
          await waitMenuClosed();
          await page.waitForFunction(
            (expected: string) =>
              document.querySelector('[data-testid="agent-composer-mode"]')?.getAttribute('data-value') === expected,
            { timeout: 5_000 },
            modeValue,
          );
        };

        const measure = (): Promise<ToolbarSnapshot> =>
          page.evaluate(() => {
            const box = (el: Element): Rect => {
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
            };
            const composerBox = document.querySelector('aside[aria-label="OpenTV Agent"] .otv-agent-composer-box')!;
            const toolbar = composerBox.querySelector('[data-testid="agent-composer-toolbar"]')!;
            const agentBtn = toolbar.querySelector('[data-testid="agent-composer-agent-btn"]')!;
            const agentLabel = agentBtn.querySelector('.otv-tab-label') as HTMLElement;
            const modeBtn = toolbar.querySelector('[data-testid="agent-composer-mode"]')!;
            const modeLabel = modeBtn.querySelector('.otv-select-trigger-label') as HTMLElement;
            return {
              composerBox: box(composerBox),
              leftGroup: box(toolbar.querySelector('.otv-agent-composer-left')!),
              agentBtn: box(agentBtn),
              agentLabel: { ...box(agentLabel), scrollWidth: agentLabel.scrollWidth, clientWidth: agentLabel.clientWidth },
              modeBtn: box(modeBtn),
              modeLabel: { ...box(modeLabel), scrollWidth: modeLabel.scrollWidth, clientWidth: modeLabel.clientWidth },
              sendBtn: box(toolbar.querySelector('[data-testid="agent-composer-send-btn"]')!),
            };
          });

        const assertClean = (snap: ToolbarSnapshot, ctx: string, expectFullAgent = false) => {
          const sameRow = Math.abs(snap.agentBtn.top - snap.modeBtn.top) < 6;
          if (sameRow) {
            assert.ok(snap.modeBtn.left - snap.agentBtn.right >= 5.5, `${ctx}: Agent/Mode box overlap`);
            assert.ok(snap.modeLabel.left - snap.agentLabel.right >= 16, `${ctx}: Agent/Mode text too close`);
          } else {
            assert.ok(snap.modeBtn.top - snap.agentBtn.bottom >= 5.5, `${ctx}: Wrapped rows too close`);
          }
          assert.ok(snap.sendBtn.left - snap.modeBtn.right >= 3.5, `${ctx}: Mode/Send overlap`);
          assert.ok(snap.agentBtn.width >= 32 && snap.agentLabel.width >= 16, `${ctx}: Agent button collapsed`);
          assert.ok(snap.agentBtn.right <= snap.leftGroup.right + 0.5, `${ctx}: Agent overflowed left group`);
          assert.ok(
            snap.sendBtn.right <= snap.composerBox.right + 0.5 && snap.modeBtn.left >= snap.composerBox.left - 0.5,
            `${ctx}: Right controls overflowed composer box`,
          );
          if (expectFullAgent) {
            assert.ok(snap.agentLabel.scrollWidth <= snap.agentLabel.clientWidth + 1, `${ctx}: Agent truncated`);
          }
        };

        // 1. Default desktop (1440px): Antigravity + Auto idle -> sending (0px Send width jitter)
        await selectAgent('Antigravity');
        await selectMode('auto');
        const idleSnap = await measure();
        assertClean(idleSnap, `[${locale}] 1440px Antigravity + Auto idle`, true);

        const sendsBefore = interceptedSends;
        await page.type('aside[aria-label="OpenTV Agent"] textarea', 'Create a 3-shot storyboard');
        await page.click('[data-testid="agent-composer-send-btn"]');
        await page.waitForFunction(
          () => Boolean(document.querySelector('[data-testid="agent-composer-send-btn"] svg.animate-spin')),
          { timeout: 5_000 },
        );
        // Wait for createSession to settle and POST /messages to be intercepted before switching controls
        const waitStart = Date.now();
        while (interceptedSends <= sendsBefore && Date.now() - waitStart < 5_000) {
          await new Promise((r) => setTimeout(r, 30));
        }
        assert.ok(interceptedSends > sendsBefore, `[${locale}] Expected POST /messages to be intercepted`);

        const sendingSnap = await measure();
        assertClean(sendingSnap, `[${locale}] 1440px Antigravity + Auto sending`, true);
        assert.ok(
          Math.abs(sendingSnap.sendBtn.width - idleSnap.sendBtn.width) <= 0.5,
          `[${locale}] Send width shifted on loading: ${idleSnap.sendBtn.width.toFixed(2)} -> ${sendingSnap.sendBtn.width.toFixed(2)}`,
        );

        await selectMode('canvas-only');
        assertClean(await measure(), `[${locale}] 1440px Antigravity + Canvas Only sending`, true);

        for (const agentLabel of ['Claude Code', 'DeepSeek Harness', 'OpenTV Built-in Director']) {
          await selectAgent(agentLabel);
          for (const mode of ['auto', 'plan', 'canvas-only'] as const) {
            await selectMode(mode);
            assertClean(await measure(), `[${locale}] 1440px ${agentLabel} + ${mode} sending`);
          }
        }

        // 2. Narrow desktop sidebar (1180px -> 308px sidebar -> 256px composer content width)
        await page.setViewport({ width: 1180, height: 800, deviceScaleFactor: 2 });
        await page.waitForFunction(
          () => (document.querySelector('aside[aria-label="OpenTV Agent"]')?.getBoundingClientRect().width ?? 999) <= 310,
          { timeout: 5_000 },
        );
        for (const agentLabel of ['Antigravity', 'DeepSeek Harness', 'OpenTV Built-in Director']) {
          await selectAgent(agentLabel);
          for (const mode of ['auto', 'canvas-only'] as const) {
            await selectMode(mode);
            assertClean(await measure(), `[${locale}] 1180px narrow ${agentLabel} + ${mode} sending`, true);
          }
        }

        assert.deepEqual(pageErrors, [], `[${locale}] Expected zero page errors`);
        await page.close();
      }
    } finally {
      while (heldRequests.length) heldRequests.pop()?.();
      await browser?.close().catch(() => undefined);
      await handle.close().catch(() => undefined);
    }
  });
});
