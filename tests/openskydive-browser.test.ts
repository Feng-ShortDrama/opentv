import assert from 'node:assert/strict';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { build } from 'vite';
import { launchBrowser } from './helpers/browser.ts';

declare global {
  interface Window {
    stops: string[][];
    statusRequests: AbortSignal[];
    render(settings: boolean): void;
    setPlatform(platform: string): void;
    readOpenSkydivePrefs(): { collapsed: boolean };
    writeOpenSkydivePrefs(prefs: { hidden: boolean; collapsed?: boolean }): void;
  }
}

async function openCompanion(t: TestContext, delayEngine?: () => Promise<void | 'fail'>, failLauncher = false) {
  const result = await build({
    configFile: false, logLevel: 'error',
    resolve: { alias: { '@': path.resolve('web/src'), '@shared': path.resolve('shared') } },
    esbuild: { jsx: 'automatic' },
    build: {
      write: false, cssCodeSplit: false,
      rollupOptions: { input: 'tests/fixtures/openskydive.tsx', output: { entryFileNames: 'entry.js' } },
    },
  });
  assert.ok('output' in result);
  const engine = result.output.find(asset => asset.type === 'chunk' &&
    Object.keys(asset.modules).some(file => file.endsWith('/voice/VoiceCompanion.tsx')));
  assert.ok(engine);
  const engineRequests: string[] = [];
  const files = new Map(result.output.map(asset => [
    '/' + asset.fileName, asset.type === 'chunk' ? asset.code : asset.source,
  ]));
  const browser = await launchBrowser(t, {
    executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const name = new URL(request.url()).pathname;
    if (failLauncher && name.includes('/VoiceLauncher-')) return request.respond({ status: 503, body: 'offline' });
    if (name === '/' + engine.fileName) {
      engineRequests.push(name);
      if (await delayEngine?.() === 'fail') return request.respond({ status: 503, body: 'offline' });
    }
    if (name === '/') return request.respond({
      contentType: 'text/html', body: '<main></main><script type="module" src="/entry.js"></script>',
    });
    const body = files.get(name);
    return body ? request.respond({ contentType: 'text/javascript', body }) : request.abort();
  });
  await page.goto('http://127.0.0.1/');
  if (failLauncher) {
    await page.waitForSelector('[data-testid="voice-retry"]');
    const retry = await page.$eval('[data-testid="voice-retry"]', button => button.getBoundingClientRect().bottom);
    assert.ok(retry <= page.viewport()!.height - 54, 'keep the home help button accessible');
    failLauncher = false;
    await page.click('[data-testid="voice-retry"]');
  }
  assert.deepEqual(errors, []);
  await page.waitForSelector('.otv-sk-mini-orb');
  assert.deepEqual(engineRequests, [], 'idle orb must not fetch the voice engine');
  return { page, errors, engineRequests };
}

const browserOptions = { skip: !process.env.CHROME_PATH, timeout: 60_000 };

test('a failed voice launcher can retry without navigating away', browserOptions, async t => {
  const { page, errors } = await openCompanion(t, undefined, true);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation').length), 1);
  assert.deepEqual(errors, []);
});

test('voice chunk failure keeps the workspace, restores the orb and allows retry', browserOptions, async t => {
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let offline = true;
  const { page, errors } = await openCompanion(t, async () => {
    requested.resolve();
    await release.promise;
    if (offline) return 'fail';
  });
  await page.evaluate(() => document.querySelector('main')!.dataset.unsaved = 'draft');
  await page.evaluate(() => document.querySelector<HTMLElement>('.otv-sk-mini-orb')!.click());
  await requested.promise;
  const visible = await page.evaluate(() => Boolean(document.querySelector('.otv-sk-mini-orb')));
  release.resolve();
  assert.ok(visible, 'keep the orb visible during the pending import');
  await page.waitForFunction(() => window.readOpenSkydivePrefs().collapsed);
  assert.equal(await page.evaluate(() => document.querySelector('main')?.dataset.unsaved), 'draft');
  assert.deepEqual(errors, []);
  offline = false;
  await page.evaluate(() => document.querySelector<HTMLElement>('.otv-sk-mini-orb')!.click());
  await page.waitForSelector('.otv-sk-pill-main');
  assert.equal(await page.evaluate(() => document.querySelector('main')?.dataset.unsaved), 'draft');
  assert.deepEqual(errors, []);
});

test('opening the voice engine preserves the dragged position with read-only storage', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    window.setPlatform('MacIntel');
    Storage.prototype.setItem = () => { throw new DOMException('Read-only', 'QuotaExceededError'); };
  });
  await page.$eval('.otv-sk-mini-orb', orb => {
    orb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 20, clientY: 30 }));
    orb.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 260, clientY: 170 }));
    orb.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  await page.waitForSelector('.otv-vc-root.is-custom-pos');
  const position = () => page.$eval('.otv-vc-root', el => el.getAttribute('style'));
  const dragged = await position();
  assert.ok(dragged);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  await page.keyboard.up('Alt');
  await page.waitForSelector('.otv-sk-pill-main');
  assert.equal(await position(), dragged);
  assert.deepEqual(errors, []);
});

test('the first microphone shortcut still works with read-only preferences', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    window.setPlatform('MacIntel');
    Storage.prototype.setItem = () => { throw new DOMException('Read-only', 'QuotaExceededError'); };
  });
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  await page.keyboard.up('Alt');
  await page.waitForSelector('.otv-sk-circle-btn.is-stop');
  await page.click('.otv-sk-circle-btn.is-stop');
  await page.click('.otv-sk-circle-btn.is-open');
  await page.waitForSelector('.otv-sk-pill-main');
  assert.deepEqual(errors, []);
});

for (const cancel of ['shortcut', 'hide', 'escape']) {
  test('cancel a pending microphone activation via ' + cancel, browserOptions, async t => {
    const requested = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const { page, errors } = await openCompanion(t, () => {
      requested.resolve();
      return release.promise;
    });
    await page.evaluate(() => window.setPlatform('MacIntel'));
    const toggle = async () => {
      await page.keyboard.down('Alt');
      await page.keyboard.press('Space');
      await page.keyboard.up('Alt');
    };
    await toggle();
    await requested.promise;
    if (cancel === 'hide') await page.evaluate(() => window.writeOpenSkydivePrefs({ hidden: true }));
    else if (cancel === 'escape') {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    } else await toggle();
    release.resolve();
    await page.waitForNetworkIdle();
    if (cancel === 'hide') {
      assert.equal(await page.$('.otv-vc-root'), null);
      await page.evaluate(() => window.writeOpenSkydivePrefs({ hidden: false }));
    }
    await page.waitForSelector('.otv-sk-pill-main');
    assert.equal(await page.$('.otv-sk-circle-btn.is-stop'), null);
    assert.equal(await page.evaluate(() => window.statusRequests.length), 0);
    assert.deepEqual(errors, []);
  });
}

test('OpenSkydive honors a second setting change while the voice chunk loads', browserOptions, async t => {
  const { page, errors, engineRequests } = await openCompanion(t);
  const original = await page.$('.otv-sk-mini-orb');
  assert.ok(original);
  await page.evaluate(() => {
    window.writeOpenSkydivePrefs({ hidden: false, collapsed: false });
    window.writeOpenSkydivePrefs({ hidden: false, collapsed: true });
  });
  await page.waitForFunction(element => !element.isConnected, {}, original);
  await page.waitForSelector('.otv-sk-mini-orb');
  assert.equal(engineRequests.length, 1);
  assert.deepEqual(errors, []);
});

test('OpenSkydive leaves idle sessions, editing shortcuts and background pages alone', browserOptions, async t => {
  const { page, errors, engineRequests } = await openCompanion(t);
  const doubleEscape = () => page.evaluate(() => {
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat: true }));
    const afterFirst = window.stops.length;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return { afterFirst, stops: window.stops };
  });
  assert.deepEqual(await doubleEscape(), { afterFirst: 0, stops: [] });
  const altSpace = (tag = 'body', platform = 'MacIntel') => page.evaluate((tag, platform) => {
    window.setPlatform(platform);
    const target = tag === 'body' ? document.body : document.body.appendChild(document.createElement(tag));
    if (tag === 'div') target.contentEditable = 'true';
    target.focus();
    const event = new KeyboardEvent('keydown', { code: 'Space', altKey: true, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    if (target !== document.body) target.remove();
    return event.defaultPrevented;
  }, tag, platform);
  for (const tag of ['input', 'textarea', 'select', 'div']) assert.equal(await altSpace(tag), false, tag);
  assert.equal(await altSpace('body', 'Win32'), false);
  await page.evaluate(() => window.writeOpenSkydivePrefs({ hidden: true }));
  await page.waitForSelector('.otv-sk-mini-orb', { hidden: true });
  assert.equal(await altSpace(), false);
  await page.reload();
  await page.waitForFunction(() => typeof window.render === 'function');
  assert.equal(await page.$('.otv-sk-mini-orb'), null);
  assert.equal(engineRequests.length, 0);
  assert.equal(await page.evaluate(() => window.statusRequests.length), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('otv_freefall_model')), null);

  await page.evaluate(() => window.writeOpenSkydivePrefs({ hidden: false }));
  await page.waitForSelector('.otv-sk-mini-orb');
  assert.equal(await altSpace(), true);
  await page.waitForSelector('.otv-sk-circle-btn.is-stop');
  assert.equal(engineRequests.length, 1);
  await page.waitForFunction(() => localStorage.getItem('otv_freefall_model') === 'fixture-model');
  assert.deepEqual(await doubleEscape(), { afterFirst: 0, stops: [['project', 'session']] });

  const visibility = (hidden: boolean) => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
    return window.statusRequests.map(signal => signal.aborted);
  }, hidden);
  assert.deepEqual(await visibility(true), [true]);
  assert.deepEqual(await visibility(false), [true, false]);
  await page.click('.otv-sk-circle-btn.is-open');
  await page.waitForFunction(() => window.statusRequests[1].aborted);
  assert.deepEqual(await visibility(true), [true, true]);
  await page.evaluate(() => window.render(true));
  assert.equal(await page.evaluate(() => window.statusRequests.length), 2);
  assert.deepEqual(await visibility(false), [true, true, false]);
  await page.evaluate(() => window.render(false));
  assert.deepEqual(await visibility(true), [true, true, true]);
  assert.deepEqual(await visibility(false), [true, true, true]);
  assert.deepEqual(errors, []);
});

test('double Escape still stops the Agent after the first press cancels a mic-off drive', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      const stream = canvas.captureStream();
      canvas.getContext('2d')!.fillRect(0, 0, 10, 10);
      return stream;
    };
    const fetch = window.fetch;
    window.fetch = (input, init) => String(input).endsWith('/freefall-stream')
      ? Promise.resolve(Response.json({ type: 'cmd', cmd: { verb: 'click', risk: 'confirm', raw: 'test' } }))
      : fetch(input, init);
    document.querySelector<HTMLElement>('.otv-sk-mini-orb')!.click();
  });
  await page.waitForSelector('.otv-sk-pill-main');
  await page.click('.otv-sk-pill-main');
  await page.waitForSelector('.otv-sk-toggle');
  await page.click('.otv-sk-toggle');
  await page.waitForSelector('.otv-sk-sensor.is-screen');

  // Let React commit the idle state between presses without depending on CI scheduling.
  const escapeAt = (ms: number) => page.evaluate(ms => {
    const now = performance.now;
    performance.now = () => ms;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    performance.now = now;
    return window.stops;
  }, ms);
  const cancelDrive = async (ms: number) => {
    if (!(await page.$('.otv-vc-input'))) {
      await page.click('.otv-sk-pill-main');
      await page.waitForSelector('.otv-vc-input');
    }
    await page.type('.otv-vc-input', 'test');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.otv-ff-action-pill.is-warn');
    assert.equal(await page.$('.otv-sk-sensor.is-mic'), null);
    assert.deepEqual(await escapeAt(ms), []);
    await page.waitForFunction(() => !document.querySelector('.otv-ff-action-pill.is-warn') &&
      document.querySelector('.otv-sk-phase')?.textContent === 'OpenSkydive');
  };
  await cancelDrive(1000);
  assert.deepEqual(await escapeAt(1450), []);
  await cancelDrive(2000);
  assert.deepEqual(await escapeAt(2449), [['project', 'session']]);
  assert.deepEqual(await escapeAt(2500), [['project', 'session']]);
  assert.deepEqual(await escapeAt(2550), [['project', 'session']]);
  assert.deepEqual(errors, []);
});

test('settings disable unsupported MLX actions and keep other downloads available', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (input, init) => String(input).startsWith('/api/voice-companion/local-models')
      ? Promise.resolve(Response.json({ totalInstalledMb: 0, models: [
          { id: 'qwen2.5-vl-7b', name: 'Qwen2.5-VL-7B-Instruct', format: 'MLX 4-bit', expectedMb: 5392, canDownload: false },
          { id: 'amphionlive-9b', name: 'AmphionLive-1.0-9B', format: 'MLX 4-bit', expectedMb: 10215, canDownload: false },
          { id: 'dexter-0.8b', name: 'Dexter-1-0.8B', format: 'MLX fp16', expectedMb: 4250, canDownload: false },
          { id: 'sensevoice', name: 'SenseVoiceSmall', format: 'ONNX int8', expectedMb: 230, canDownload: true },
        ] }))
      : fetch(input, init);
    window.render(true);
  });
  await page.waitForSelector('.otv-sk-set-model-row');
  const reason = await page.$$eval('.otv-sc-row', rows =>
    rows.find(row => row.textContent?.includes('AmphionLive-1.0-9B'))?.textContent);
  assert.match(reason ?? '', /Apple Silicon · ≥ 16 GiB/);
  const buttons = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.otv-sc-row')).filter(row =>
      /Qwen2.5-VL|Dexter-1-0.8B|SenseVoiceSmall|AmphionLive-1.0-9B/.test(row.textContent ?? ''));
    return rows.map(row => [
      row.textContent?.match(/Qwen2.5-VL|Dexter-1-0.8B|SenseVoiceSmall|AmphionLive-1.0-9B/)?.[0],
      row.querySelector('button')?.disabled,
    ]);
  });
  assert.deepEqual(buttons, [
    ['Qwen2.5-VL', true], ['SenseVoiceSmall', false], ['AmphionLive-1.0-9B', true], ['Qwen2.5-VL', true], ['Dexter-1-0.8B', true],
  ]);
  assert.deepEqual(errors, []);
});

test('unknown usage never appears as zero in the OpenSkydive library', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (input, init) => String(input).startsWith('/api/voice-companion/local-models')
      ? Promise.resolve(Response.json({ totalInstalledMb: null, storageIncomplete: true, models: [
          { id: 'streaming-asr', name: 'Zipformer', role: 'ASR', expectedMb: 590, installedMb: null, storageIncomplete: true },
        ] }))
      : fetch(input, init);
    window.render(true);
  });
  await page.waitForSelector('.otv-sk-set-model-row');
  const text = await page.$eval('.otv-sk-set-model-row', row => row.closest('section')!.textContent!);
  assert.match(text, /protected or unreadable|无法读取|読み込めない|읽을 수 없/);
  assert.match(text, /—/);
  assert.doesNotMatch(text, /\b0 MB/);
  assert.deepEqual(errors, []);
});

test('OpenSkydive distinguishes downloaded, verifying and damaged weights', browserOptions, async t => {
  const { page, errors } = await openCompanion(t);
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (input, init) => String(input).startsWith('/api/voice-companion/local-models')
      ? Promise.resolve(Response.json({ totalInstalledMb: 0, models: [
          { id: 'qwen2.5-vl-7b', name: 'Qwen2.5-VL-7B', installed: true, verifying: true, canStart: true },
          { id: 'amphionlive-9b', name: 'AmphionLive-1.0-9B', installed: true },
          { id: 'whisper-base-global', name: 'Whisper', installed: false, partial: true, needsRepair: true },
        ].map(model => ({ ...model, expectedMb: 9, installedMb: 9, canDownload: true })) }))
      : fetch(input, init);
    window.render(true);
  });
  await page.waitForSelector('.otv-sk-set-model-row');
  const rows = await page.$$eval('.otv-sk-set-model-row', rows => rows.map(row => row.textContent));
  assert.match(rows.find(row => row?.includes('Qwen2.5-VL-7B')) ?? '', /Verifying|校验中|検証中|검증 중/);
  assert.match(rows.find(row => row?.includes('AmphionLive-1.0-9B')) ?? '', /Downloaded|已下载|ダウンロード済み|다운로드됨/);
  assert.match(rows.find(row => row?.includes('Whisper')) ?? '', /Repair required|需要修复|修復が必要です|복구 필요/);
  assert.deepEqual(errors, []);
});
