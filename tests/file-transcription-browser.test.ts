import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';
import { browserTestConfig } from './helpers/browser.ts';
import { makeValidWav } from './fixtures/media.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

const tid = (id: string) => `[data-testid="${id}"]`;

async function startStudio(t: TestContext, executablePath: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'otv-transcribe-'));
  const fixture = manageOpenDesignFixture(t, root);
  fixture.setEnvironment({ HOME: root, PATH: browserTestConfig.path, TMPDIR: root, OPENTV_TELEMETRY: '0' });
  const studio = await createServer({
    projectsDir: path.join(root, 'projects'), configPath: path.join(root, 'config.json'),
    templatesPath: path.join(root, 'templates.json'), enableWatcher: false, tracking: { spmA: null },
  });
  fixture.trackStudio(studio);
  await studio.providers.upsertProvider({ id: 'opendesign-account', enabled: false });
  await studio.providers.upsertProvider({
    id: 'studio', name: 'Studio', kind: 'openai-compatible', baseUrl: 'https://speech.example/v1', apiKey: 'fixture',
  });
  const transcript = 'A train arrives at the station.';
  const posts: string[] = [];
  const catalog = { fail: false };
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/models')) return catalog.fail ? new Response(null, { status: 503 }) : Response.json({ data: [
      { id: 'whisper-1', architecture: { input_modalities: ['audio'], output_modalities: ['text'] } },
      { id: 'tts-1', architecture: { input_modalities: ['text'], output_modalities: ['speech'] } },
    ] });
    if (init?.method === 'POST') posts.push(String(url));
    return Response.json({ text: transcript });
  });
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const audio = path.join(root, 'interview.wav');
  await writeFile(audio, makeValidWav());
  return { studio, url, browser, audio, catalog, posts, transcript };
}

test('home file transcription previews one destination and appends once without launching a project', async t => {
  const { executablePath, screenshots } = browserTestConfig;
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires web build and Chrome');
  const { studio, url, browser, audio, posts, transcript } = await startStudio(t, executablePath);
  for (const locale of ['en-US', 'zh-CN'] as const) {
    await studio.providers.updateUserSettings({ locale });
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    await page.setViewport({ width: 1280, height: 820 });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async (text: string) => { document.body.dataset.copied = text; },
      } });
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const click = (id: string) => page.locator(tid(id)).click();
    const capture = async (name: string) => {
      if (screenshots) await page.screenshot({ path: path.join(screenshots, locale + '-' + name + '.png') });
    };
    const draft = tid('home-composer-input');
    await page.locator(draft + '[data-draft-ready="true"]').fill('Scene 1');
    await click('home-import-menu');
    await page.waitForSelector(tid('home-import-zip'), { visible: true });
    await capture('after');
    await click('home-transcribe');
    const input = await page.waitForSelector(tid('transcription-file'));
    assert.ok(input);
    await (await input.toElement('input')).uploadFile(audio);
    const confirm = tid('transcription-confirm');
    assert.ok(await page.$eval(confirm, button => button.matches(':disabled')));
    await click('transcription-channel');
    await click('transcription-channel-option-studio');
    await click('transcription-model');
    assert.equal(await page.$(tid('transcription-model-option-tts-1')), null);
    await click('transcription-model-option-whisper-1');
    await page.waitForSelector(confirm + ':enabled');
    const review = await page.$eval(tid('file-transcription') + ' [role="status"]', el => el.textContent);
    assert.match(review ?? '', /1 (audio file|个音频文件).*Studio.*speech\.example.*whisper-1/);
    await capture('confirm');
    assert.deepEqual(posts, []);
    await page.$eval(confirm, el => { (el as HTMLElement).click(); (el as HTMLElement).click(); });
    await page.waitForSelector(tid('transcript'));
    assert.deepEqual(posts, ['https://speech.example/v1/audio/transcriptions']);
    await capture('result');
    await page.locator(tid('file-transcription') + ' .otv-modal-footer button:first-child').click();
    await page.waitForFunction(value => document.body.dataset.copied === value, {}, transcript);
    await click('transcription-insert');
    assert.equal(await page.$eval(draft, el => (el as HTMLTextAreaElement).value), 'Scene 1\n' + transcript);
    assert.equal(new URL(page.url()).pathname, '/');
    await page.close();
    posts.length = 0;
  }
});

for (const reason of ['unavailable', 'stale'] as const) {
  test('single-channel discovery retries in place when ' + reason + ' without sending the file', async t => {
    const { executablePath, screenshots } = browserTestConfig;
    if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires web build and Chrome');
    const { studio, url, browser, audio, catalog, posts } = await startStudio(t, executablePath);
    for (const locale of ['en-US', 'zh-CN'] as const) {
      await t.test(locale, async child => {
        await studio.providers.updateUserSettings({ locale });
        await studio.providers.upsertProvider({ id: 'studio', name: 'Studio' });
        const page = await browser.newPage();
        child.after(() => page.close());
        await page.setViewport({ width: 1280, height: 820 });
        const click = (id: string) => page.locator(tid(id)).click();
        const requests: string[] = [];
        page.on('request', request => {
          if (request.url().includes('/file-transcription')) requests.push(request.method());
        });
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await click('home-import-menu');
        await click('home-transcribe');
        const input = await page.waitForSelector(tid('transcription-file'));
        assert.ok(input);
        await (await input.toElement('input')).uploadFile(audio);
        await click('transcription-channel');
        catalog.fail = reason === 'unavailable';
        if (reason === 'stale') await studio.providers.upsertProvider({ id: 'studio', name: 'Updated Studio' });
        await click('transcription-channel-option-studio');
        await page.waitForSelector(tid('file-transcription') + ' [role="alert"]');
        if (screenshots) await page.screenshot({ path: path.join(screenshots, locale + '-' + reason + '.png') });
        const model = tid('transcription-model');
        const confirm = tid('transcription-confirm');
        assert.ok(await page.$eval(model, el => el.matches(':disabled')));
        assert.ok(await page.$eval(confirm, el => el.matches(':disabled')));
        assert.deepEqual(requests, ['GET']);
        assert.ok(await page.$(tid('transcription-retry')));
        catalog.fail = false;
        await click('transcription-retry');
        await page.waitForSelector(model + ':enabled');
        assert.ok(await page.$eval(confirm, el => el.matches(':disabled')));
        await click('transcription-model');
        await click('transcription-model-option-whisper-1');
        await page.waitForSelector(confirm + ':enabled');
        const dialog = await page.$eval(tid('file-transcription'), el => el.textContent);
        assert.match(dialog ?? '', /interview\.wav/);
        if (reason === 'stale') assert.match(dialog ?? '', /Updated Studio.*speech\.example.*whisper-1/);
        assert.deepEqual(requests, ['GET', 'GET']);
        assert.deepEqual(posts, []);
      });
    }
  });
}
