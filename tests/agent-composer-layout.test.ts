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
  rightGroup: Rect;
  pickerBtn: Rect;
  settingsBtn: Rect;
  sendBtn: Rect;
}

describe('AgentPanel composer toolbar layout regressions (OPEND-7093)', () => {
  const tempDirs: string[] = [];

  after(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)));
  });

  it('keeps semantic composer toolbar overflow, ellipsis, and fixed-size send guards in source', async () => {
    const [tsx, agentCss, workspaceCss] = await Promise.all([
      readFile(path.join(REPO_ROOT, 'web', 'src', 'components', 'agent', 'AgentPanel.tsx'), 'utf8'),
      readFile(path.join(REPO_ROOT, 'web', 'src', 'components', 'agent', 'agent-panel.css'), 'utf8'),
      readFile(path.join(REPO_ROOT, 'web', 'src', 'components', 'canvas', 'workspace-panels.css'), 'utf8'),
    ]);

    for (const cls of [
      'otv-agent-composer-toolbar',
      'otv-agent-composer-left',
      'otv-agent-composer-right',
      'otv-composer-settings-btn',
      'otv-agent-composer-send-btn',
    ]) {
      assert.ok(tsx.includes(cls), `AgentPanel.tsx must reference .${cls}`);
    }

    assert.match(workspaceCss, /\.otv-agent-composer-box\s*\{[^}]*container-type:\s*inline-size;/s);
    assert.match(agentCss, /\.otv-agent-composer-left\s*\{[^}]*min-width:\s*0;/s);
    assert.match(agentCss, /\.otv-agent-composer-right\s*\{[^}]*flex-shrink:\s*0;/s);
    assert.match(agentCss, /\.otv-agent-composer-send-btn\s*\{[^}]*width:\s*26px;[^}]*flex-shrink:\s*0;/s);
  });

  it('prevents toolbar overlap and keeps Send width stable across EN/ZH and narrow widths in headless Chrome', async (t) => {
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
        page.on('request', (req) => {
          const reqUrl = req.url();
          if (reqUrl.includes('/api/agents') && req.method() === 'GET') {
            void req
              .respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ agents: MOCK_AGENTS }) })
              .catch(() => undefined);
            return;
          }
          void req.continue().catch(() => undefined);
        });

        await page.evaluateOnNewDocument((loc: string) => localStorage.setItem('opentv.locale', loc), locale);
        await page.goto(`${url}/projects/${project.id}/canvas`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="agent-composer-toolbar"]', { timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);

        const measure = (): Promise<ToolbarSnapshot> =>
          page.evaluate(() => {
            const box = (el: Element): Rect => {
              const r = el.getBoundingClientRect();
              return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
            };
            const composerBox = document.querySelector('aside[aria-label="OpenDesign TV Agent"] .otv-agent-composer-box')!;
            const toolbar = composerBox.querySelector('[data-testid="agent-composer-toolbar"]')!;
            return {
              composerBox: box(composerBox),
              leftGroup: box(toolbar.querySelector('.otv-agent-composer-left')!),
              rightGroup: box(toolbar.querySelector('.otv-agent-composer-right')!),
              pickerBtn: box(toolbar.querySelector('[data-testid="agent-composer-model-picker"]')!),
              settingsBtn: box(toolbar.querySelector('.otv-composer-settings-btn')!),
              sendBtn: box(toolbar.querySelector('[data-testid="agent-composer-send-btn"]')!),
            };
          });

        const assertClean = (snap: ToolbarSnapshot, ctx: string) => {
          assert.ok(snap.rightGroup.left >= snap.leftGroup.right - 0.5, `${ctx}: Left/Right toolbar groups overlap`);
          assert.ok(snap.settingsBtn.left >= snap.pickerBtn.right - 0.5, `${ctx}: Picker/Settings buttons overlap`);
          assert.ok(snap.sendBtn.left >= snap.settingsBtn.right + 1, `${ctx}: Settings/Send buttons overlap`);
          assert.ok(snap.pickerBtn.width >= 40, `${ctx}: Picker button collapsed`);
          assert.ok(snap.pickerBtn.right <= snap.leftGroup.right + 0.5, `${ctx}: Picker overflowed left group`);
          assert.ok(
            snap.sendBtn.right <= snap.composerBox.right + 0.5 && snap.leftGroup.left >= snap.composerBox.left - 0.5,
            `${ctx}: Controls overflowed composer box`,
          );
          assert.ok(Math.abs(snap.sendBtn.width - 26) <= 1, `${ctx}: Send button width drifted (${snap.sendBtn.width})`);
        };

        const wideSnap = await measure();
        assertClean(wideSnap, `[${locale}] 1440px default`);

        // Narrow desktop sidebar (1180px)
        await page.setViewport({ width: 1180, height: 800, deviceScaleFactor: 2 });
        await page.waitForFunction(
          () => (document.querySelector('aside[aria-label="OpenDesign TV Agent"]')?.getBoundingClientRect().width ?? 999) <= 420,
          { timeout: 5_000 },
        );
        const narrowSnap = await measure();
        assertClean(narrowSnap, `[${locale}] 1180px narrow`);
        assert.ok(
          Math.abs(narrowSnap.sendBtn.width - wideSnap.sendBtn.width) <= 0.5,
          `[${locale}] Send width shifted across viewports`,
        );

        assert.deepEqual(pageErrors, [], `[${locale}] Expected zero page errors`);
        await page.close();
      }
    } finally {
      await browser?.close().catch(() => undefined);
      await handle.close().catch(() => undefined);
    }
  });
});
