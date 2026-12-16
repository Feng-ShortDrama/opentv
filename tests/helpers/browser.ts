import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, type TestContext } from 'node:test';
import puppeteer, { type Browser, type BrowserContext, type LaunchOptions, type Page } from 'puppeteer-core';

// node:test runs each file in a fresh process. Share only Chromium, never a
// profile or a page. Capture runner paths before fixtures replace process.env.
const artifacts = process.env.OPENTV_TEST_ARTIFACTS;
const captureAll = process.env.OPENTV_TEST_SCREENSHOTS === '1';
const temp = tmpdir();
let sequence = 0;
let worker: Promise<{ browser: Browser; controller: AbortController; options: LaunchOptions }> | undefined;

async function start(options: LaunchOptions) {
  const controller = new AbortController();
  try {
    const browser = await puppeteer.launch({
      ...options,
      env: { ...(options.env ?? process.env), TMPDIR: temp },
      signal: controller.signal,
    });
    browser.once('disconnected', () => {
      if (worker) {
        worker = undefined;
        controller.abort();
      }
    });
    return { browser, controller, options };
  } catch (error) {
    controller.abort();
    worker = undefined;
    throw error;
  }
}

after(async () => {
  if (!worker) return;
  const { browser, controller } = await worker;
  worker = undefined;
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    await browser.close();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
});

function observe(page: Page, errors: string[]) {
  function record(message: string) {
    errors.push(message.slice(0, 300));
    if (errors.length > 20) errors.shift();
  }
  page.on('console', message => {
    if (message.type() === 'error') record(message.text());
  });
  page.on('response', response => {
    if (!response.ok()) record(`${response.status()} ${response.url().split(/[?#]/)[0]}`);
  });
  page.on('requestfailed', request => record(`${request.failure()?.errorText} ${request.url().split(/[?#]/)[0]}`));
}

export type TestBrowser = Awaited<ReturnType<typeof launchBrowser>>;

export async function launchBrowser(t: TestContext, options: LaunchOptions) {
  const { browser, controller, options: initial } = await (worker ??= start(options));
  if (initial.executablePath !== options.executablePath || JSON.stringify(initial.args) !== JSON.stringify(options.args)) {
    throw new Error('Use the same Chrome executable and flags throughout a test file');
  }
  const contexts: BrowserContext[] = [];
  const errors: string[] = [];
  async function createBrowserContext() {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    if (artifacts) context.on('targetcreated', target => {
      void target.page().then(page => { if (page) observe(page, errors); }).catch(() => {});
    });
    return context;
  }

  async function capture() {
    if (!artifacts || (!captureAll && !('error' in t && t.error))) return;
    const name = t.fullName.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 90);
    const prefix = join(artifacts, `${name}-${process.pid}-${++sequence}`);
    await mkdir(artifacts, { recursive: true });
    await writeFile(prefix + '.json', JSON.stringify({ test: t.fullName, errors }, null, 2));
    let index = 0;
    for (const context of contexts) {
      if (context.closed) continue;
      for (const page of await context.pages()) {
        if (page.url() !== 'about:blank') await page.screenshot({ path: `${prefix}-${++index}.png` });
      }
    }
  }

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      await capture().catch(error => console.warn('Unable to capture browser state', error));
      for (const context of contexts) {
        if (!context.closed && browser.connected) await context.close();
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Fixtures can close earlier in their own after hooks, before draining SSE.
  t.after(close);
  const context = await createBrowserContext();
  return { newPage: () => context.newPage(), createBrowserContext, close };
}
