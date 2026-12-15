import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { assertContract, checkProduct, createFakeHost, formatReport } from '@opendesignai/contracts/testing';
import manifest from '@opendesignai/opentv/open-design.json' with { type: 'json' };

function setupWindow(t, path) {
  const window = new Window({ url: `http://localhost${path}` });
  t.after(() => window.happyDOM.close());
  for (const key of [
    'window', 'document', 'location', 'history', 'HTMLElement', 'Element', 'Node',
    'EventTarget', 'MutationObserver', 'ResizeObserver', 'Event', 'MessageEvent', 'MouseEvent',
    'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  ]) globalThis[key] = window[key];
  let connections = 0;
  const streams = new Set();
  globalThis.EventSource = class {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor() { assert.fail('Hosted SSE must use Shell fetch'); }
  };
  const requests = [];
  globalThis.fetch = window.fetch = async (url, init) => {
    requests.push(url);
    if (!url.startsWith('/api/opentv/events')) return Response.json([]);
    connections++;
    const body = new ReadableStream({
      start(controller) {
        streams.add(controller);
        init.signal.addEventListener('abort', () => streams.delete(controller), { once: true });
      },
      cancel() { streams.clear(); },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  };
  return { window, streams, requests, connectionCount: () => connections };
}

test('the built product mounts twice below the supplied basename and releases its resources', async (t) => {
  const basePath = '/studios/test-tv';
  const { window, streams, requests, connectionCount } = setupWindow(t, basePath + '/projects?hostChrome=1');
  const css = (await readdir(new URL('./dist/', import.meta.url))).find(name => name.endsWith('.css'));
  const style = window.document.createElement('style');
  style.textContent = await readFile(new URL('./dist/' + css, import.meta.url), 'utf8');
  window.document.head.append(style);
  const report = await checkProduct({
    manifest,
    load: () => import('@opendesignai/opentv/App'),
    host: {
      basePath,
      state: {
        locale: 'en-US',
        storage: { local: new Map([['opentv.theme', 'dark']]), session: new Map() },
      },
    },
    settle: () => delay(100),
    async exercise({ element, host }) {
      const projects = await waitFor(() => element.querySelector('[data-testid="nav-projects"]'));
      await waitFor(() => streams.size);
      assert.ok(requests.every(url => url.startsWith('/api/opentv/') && !url.includes('/account/')));
      assert.equal(projects?.getAttribute('href'), basePath + '/projects');
      assert.equal(projects.getAttribute('aria-current'), 'page');
      assert.equal(streams.size, 1);
      assert.equal(host.state.storage.local.get('od.opentv.v1.theme'), 'dark');
      assert.match(projects.textContent, /Projects/i);
      host.emit('i18n@1', 'localeChanged', { locale: 'zh-CN' });
      element.dataset.theme = 'light';
      await delay(30);
      assert.equal(element.firstElementChild.dataset.theme, 'light');
      assert.match(projects.textContent, /项目/);
      element.querySelector('[data-testid="sidebar-user-btn"]').click();
      await delay(50);
      assert.ok(element.querySelector('[data-opentv-portals] .otv-od-positioner'));
      // Leave one cycle connected and the other waiting for the reconnect timer.
      const stream = streams.values().next().value;
      streams.delete(stream);
      stream.close();
    },
  });
  console.log(formatReport(report));
  assertContract(report);
  assert.equal(report.checks.find(check => check.id === 'globals.styles').status, 'pass');
  assert.equal(connectionCount(), 2);
  assert.equal(streams.size, 0);
  for (const id of ['mount.remount', 'unmount.releases-listeners', 'unmount.releases-timers']) {
    assert.equal(report.runtimeChecks.find((check) => check.id === id).status, 'pass', id);
  }

  const { mount } = await import('@opendesignai/opentv/App');
  const context = createFakeHost({ product: manifest.name, basePath }).context();
  const el = window.document.createElement('div');
  await assert.rejects(mount(el, { ...context, basePath: '' }), /base path/);
  window.document.documentElement.dataset.theme = 'light';
  const handle = await mount(el, context);
  assert.equal(el.firstElementChild.dataset.theme, 'light');
  window.document.body.append(el);
  window.document.documentElement.dataset.theme = 'dark';
  await delay(30);
  assert.equal(el.firstElementChild.dataset.theme, 'dark');
  await Promise.all([handle.unmount(), handle.unmount()]);
  assert.equal(el.childNodes.length, 0);

  // A rejected lazy chunk must leave shell navigation and reload under host control.
  const log = console.error;
  t.mock.method(console, 'error', (...args) => {
    if (!args.some((arg) => String(arg).includes('Loading chunk AssetsPage failed'))) log(...args);
  });
  const hooks = registerHooks({
    load(url, context, next) {
      if (/\/AssetsPage-[^/]+\.js$/.test(url)) throw new Error('Loading chunk AssetsPage failed');
      return next(url, context);
    },
  });
  t.after(() => hooks.deregister());
  window.history.replaceState(null, '', basePath + '/assets');
  const errorMount = await mount(el, { ...context, locale: 'en-US' });
  try {
    const boundary = await waitFor(() => el.querySelector('[data-testid="route-error-boundary"]'));
    assert.match(boundary.textContent, /Failed to load page module/);
    assert.match(boundary.textContent, /Go back to Home/);
    assert.doesNotMatch(boundary.textContent, /reload the page/i);
    const buttons = Array.from(boundary.querySelectorAll('button'));
    assert.ok(buttons.every((button) => !button.textContent.includes('Reload Page')));
    buttons.find((button) => button.textContent.includes('Back to Home')).click();
    await waitFor(() => window.location.pathname.replace(/\/$/, '') === basePath);
  } finally {
    await errorMount.unmount();
  }
  assert.equal(streams.size, 0);
});

async function waitFor(read) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = read();
    if (value) return value;
    await delay(25);
  }
  assert.fail('Timed out waiting for the mounted product');
}

test('Stage3D styling ships in the emitted product CSS', async () => {
  const dist = new URL('./dist/', import.meta.url);
  const styles = (await readdir(dist)).filter((name) => /^opentv-[\w-]+\.css$/.test(name));
  assert.equal(styles.length, 1);
  const entry = await readFile(new URL('App.js', dist), 'utf8');
  assert.ok(entry.includes(`import "./${styles[0]}"`));
  const css = await readFile(new URL(styles[0], dist), 'utf8');
  assert.match(css, /\.otv-stage3d-wrap/);
});

test('home previews use the product API and ship no media files', async (t) => {
  const basePath = '/studios/test-tv';
  const { window } = setupWindow(t, basePath + '/');
  const { mount } = await import('@opendesignai/opentv/App');
  const el = window.document.body.appendChild(window.document.createElement('div'));
  const host = createFakeHost({
    product: manifest.name, basePath,
    state: {
      account: { state: 'signed-out', guestMode: true },
      billing: { available: true, plan: 'free' },
      storage: { local: new Map(), session: new Map([['od.opentv.v1.homeDraft', 'Saved draft']]) },
    },
  });
  const handle = await mount(el, host.context());
  try {
    const input = await waitFor(() => el.querySelector('[data-testid="home-composer-input"]'));
    assert.equal(input.value, 'Saved draft');
    const signIn = await waitFor(() => el.querySelector('[data-testid="sidebar-quick-signin-btn"]:not(:disabled)'));
    signIn.click();
    await waitFor(() => host.state.chrome.some(call => call.method === 'requestSignIn'));
    host.state.account = { state: 'signed-in', user: { id: 'test', name: 'Test account' } };
    host.emit('session@1', 'accountChanged', host.state.account);
    await waitFor(() => el.querySelector('[data-testid="sidebar-user-btn"]')?.textContent.includes('Test account'));
    host.state.billing = { available: true, plan: 'pro', balance: '$17' };
    host.emit('billing@1', 'summaryChanged', host.state.billing);
    await waitFor(() => el.querySelector('[data-testid="account-usage"]')?.textContent.includes('$17'));
    el.querySelector('[data-testid="sidebar-pricing-btn"]').click();
    await waitFor(() => host.state.billingFlows.some(call => call.method === 'openCheckout'));
    // The home module constructs the URLs at runtime. Check what the player receives.
    for (const [card, id] of [
      ['case-neon-rain', 'short-drama-neon-rain'],
      ['case-cyber-changan', 'comic-drama-cyber-changan'],
    ]) {
      const button = await waitFor(() => el.querySelector(`[data-testid="home-poster-${card}"]`));
      button.click();
      const video = await waitFor(() => el.querySelector('dialog video'));
      assert.equal(video.getAttribute('poster'), `/api/opentv/examples/${id}/poster.png`);
      assert.equal(video.getAttribute('src'), `/api/opentv/examples/${id}/preview.mp4`);
      video.closest('dialog').close();
      await waitFor(() => !el.querySelector('dialog video'));
    }
  } finally {
    await handle.unmount();
  }

  const files = await readdir(new URL('./dist/', import.meta.url), { recursive: true });
  assert.deepEqual(files.filter((name) => /\.(?:mp4|png)$/i.test(name)), []);
});

test('leave guard serializes bridge calls, retries failures and clears on disposal', async () => {
  const { canvasGuard } = await import('./src/host.ts');
  const first = Promise.withResolvers();
  const calls = [];
  const guard = canvasGuard({
    available: () => true,
    chrome: {
      async setLeaveGuard({ guard }) {
        calls.push(!!guard);
        if (calls.length === 1) return first.promise;
        if (calls.length === 2) throw new Error('transport');
        if (calls.length === 4) return { ok: false };
        return { ok: true };
      },
    },
  }, 'en-US');
  void guard.set(true);
  await Promise.resolve();
  const clearing = guard.set(false);
  assert.deepEqual(calls, [true]);
  first.resolve({ ok: true });
  await clearing;
  await guard.set(true);
  await guard.set(false);
  await guard.dispose();
  assert.deepEqual(calls, [true, false, false, true, true, false, false]);
});
