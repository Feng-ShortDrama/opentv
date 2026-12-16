import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createServer } from '../server/index.ts';
import { canonicalJson, canonicalJsonBytes } from '../server/signed-config/canonical.ts';
import { desktopRuntimeConfig, RuntimeConfigStore } from '../server/signed-config/store.ts';
import { defaultRuntimeConfig } from '../shared/runtime-config.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

// Ephemeral fixtures only. The OpenMotion v1 signer signs these three bodies independently.
const root = generateKeyPairSync('ed25519');
const daily = generateKeyPairSync('ed25519');
const spki = (key: KeyObject) => key.export({ type: 'spki', format: 'der' }).toString('base64');
const signature = (key: KeyObject, body: object) => sign(null, canonicalJsonBytes(body), key).toString('base64');
const epoch = Date.UTC(2026, 0, 1);
const iso = (minutes: number) => new Date(epoch + minutes * 60_000).toISOString();
const flags = { pricingPageEnabled: false, hostedSkillsCatalogEnabled: false, communityContentReady: true };
const payload = {
  product: 'opentv', channel: 'stable', featureFlags: flags,
  notices: [{ en: '<b>Maintenance</b>', zh: '维护中' }], minAppVersion: '9.8.7',
};

function envelope(sequence = 1, overrides = {}, metadata = {}, cert = {}) {
  const body = { formatVersion: 1, sequence, issuedAt: iso(0), expiresAt: iso(180),
    payload: { ...payload, ...overrides }, ...metadata };
  const certificate = { keyId: 'daily-1', publicKeySpkiBase64: spki(daily.publicKey),
    notBefore: iso(-60), notAfter: iso(240), ...cert };
  return { ...body, signature: signature(daily.privateKey, body),
    certificate: { ...certificate, rootSignature: signature(root.privateKey, certificate) } };
}

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'tv-runtime-'));
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  let minutes = 0;
  let incoming: unknown = envelope();
  const urls: string[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    urls.push(String(url));
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.cache, 'no-cache');
    if (incoming instanceof Error) throw incoming;
    return incoming instanceof Response ? incoming : Response.json(incoming);
  };
  const options = { home, channel: 'stable' as const, rootSpki: spki(root.publicKey),
    now: () => epoch + minutes * 60_000, fetcher };
  const store = new RuntimeConfigStore(options);
  return {
    store, options, urls, file: path.join(home, 'signed-config', 'stable.json'),
    advance(next: unknown, by = 5) { minutes += by; incoming = next; },
  };
}

test('OpenMotion canonical bytes, build-only trust, coalesced background refresh and bounded fallback', async t => {
  assert.equal(canonicalJson({ b: [2, { z: 0, a: '汉' }], a: true }), '{"a":true,"b":[2,{"a":"汉","z":0}]}');
  assert.equal(desktopRuntimeConfig(), undefined);
  const f = await fixture(t);
  const { store, urls } = f;
  assert.deepEqual(store.current(), defaultRuntimeConfig);
  store.start();
  t.after(() => store.close());
  assert.deepEqual(store.current(), defaultRuntimeConfig);
  await Promise.all([store.refresh(), store.refresh()]);
  await store.refresh();
  assert.deepEqual(urls, ['https://releases.open-design.ai/opentv/desktop/config/stable.json']);
  assert.deepEqual(store.current().featureFlags, flags);
  for (const bad of [new Error('offline'), new Response('', { status: 503 }), new Response('{'),
    new Response(JSON.stringify(envelope(2, { notices: [] })) + ' '.repeat(65536))]) {
    f.advance(bad);
    await store.refresh();
    assert.deepEqual(store.current().notices, payload.notices);
  }
  assert.equal(urls.length, 5);
  const restarted = new RuntimeConfigStore(f.options);
  assert.deepEqual(restarted.current(), store.current());
  const other = new RuntimeConfigStore({ ...f.options, channel: 'test' });
  await other.refresh();
  assert.equal(urls.at(-1), 'https://releases.open-design.ai/opentv/desktop/config/test.json');
  assert.deepEqual(other.current(), defaultRuntimeConfig);
  f.advance(envelope(2), 180);
  assert.deepEqual(store.current(), defaultRuntimeConfig);
  assert.deepEqual(new RuntimeConfigStore(f.options).current(), defaultRuntimeConfig);
});

test('shutdown cancels a stalled refresh and prevents future requests', async t => {
  const f = await fixture(t);
  let requests = 0;
  const store = new RuntimeConfigStore({ ...f.options, fetcher: async (_, init) => {
    requests++;
    return new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
    });
  } });
  store.start();
  assert.deepEqual(store.current(), defaultRuntimeConfig);
  await store.close();
  f.advance(envelope(), 30);
  await store.refresh();
  assert.equal(requests, 1);
});

test('rejects bad signatures, untrusted keys, invalid dates, channel confusion and out-of-bounds fields', async t => {
  const f = await fixture(t);
  const signed = envelope();
  const invalid = [
    { ...signed, payload: { ...payload, notices: [] } },
    { ...signed, certificate: { ...signed.certificate, keyId: 'edited' } },
    { ...signed, revocations: { issuedAt: iso(0), revokedKeyIds: [], rootSignature: signed.signature } },
    envelope(1, { product: 'other' }), envelope(1, { channel: 'test' }),
    envelope(1, { featureFlags: { pricingPageEnabled: 'true' } }),
    envelope(1, { featureFlags: { executable: true } }), envelope(1, { allowedOrigins: [] }),
    envelope(1, { notices: [{ en: 'Hello', url: 'https://example.com' }] }),
    envelope(1, { notices: [{ en: 'x'.repeat(241) }] }), envelope(1, { minAppVersion: 'invalid' }),
    envelope(0), envelope(1, {}, { formatVersion: 2 }), envelope(1, {}, { issuedAt: iso(170) }),
    envelope(1, {}, { expiresAt: iso(0) }), envelope(1, {}, {}, { notBefore: iso(1) }),
    envelope(1, {}, {}, { notAfter: iso(2) }),
  ];
  for (const item of invalid) {
    f.advance(item);
    await f.store.refresh();
    assert.deepEqual(f.store.current(), defaultRuntimeConfig);
  }
  assert.equal(f.urls.length, invalid.length);
  f.advance(signed);
  const untrusted = new RuntimeConfigStore({ ...f.options, rootSpki: spki(daily.publicKey) });
  await untrusted.refresh();
  assert.deepEqual(untrusted.current(), defaultRuntimeConfig);
});

test('cache re-verification preserves sequence through conflicts, tampering, revocation and rotation', async t => {
  const f = await fixture(t);
  f.advance(envelope(5));
  await f.store.refresh();
  const saved = JSON.parse(await readFile(f.file, 'utf8'));
  await writeFile(f.file, '{');
  assert.deepEqual(new RuntimeConfigStore(f.options).current(), defaultRuntimeConfig);
  await writeFile(f.file, JSON.stringify({ ...saved, envelope: envelope(4) }));
  assert.deepEqual(new RuntimeConfigStore(f.options).current(), defaultRuntimeConfig);
  saved.envelope.payload.notices = [];
  await writeFile(f.file, JSON.stringify(saved));
  assert.deepEqual(new RuntimeConfigStore(f.options).current(), defaultRuntimeConfig);
  for (const sequence of [4, 5]) {
    f.advance(envelope(sequence, { notices: [] }));
    await f.store.refresh();
    assert.deepEqual(f.store.current().notices, payload.notices);
  }
  const body = { issuedAt: iso(1), revokedKeyIds: ['daily-1'] };
  f.advance({ ...envelope(1), revocations: { ...body, rootSignature: signature(root.privateKey, body) } });
  await f.store.refresh();
  assert.deepEqual(f.store.current(), defaultRuntimeConfig);
  const restarted = new RuntimeConfigStore(f.options);
  for (const item of [envelope(6), envelope(4, {}, {}, { keyId: 'daily-2' })]) {
    f.advance(item);
    await restarted.refresh();
    assert.deepEqual(restarted.current(), defaultRuntimeConfig);
  }
  f.advance(envelope(6, {}, {}, { keyId: 'daily-2' }));
  await restarted.refresh();
  assert.deepEqual(restarted.current().featureFlags, flags);
});

test('sidecar projects verified settings, blocks checkout, and switches a warm hosted skill store live', async t => {
  const f = await fixture(t);
  const home = f.options.home;
  const manifest = await readFile('skills/catalog.json', 'utf8');
  let reads = 0;
  const studio = await createServer({
    runtimeConfig: f.store, projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false,
    skills: { homeDir: home, sourceMode: 'hosted', fetcher: async () => { reads++; return new Response(manifest); } },
  });
  t.after(() => studio.close());
  assert.equal((await studio.skillStore.listCatalog()).source.mode, 'hosted');
  const read = () => studio.app.request('/api/runtime-config?wake=1');
  const result = await read();
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await result.json(), { featureFlags: flags, notices: payload.notices, minAppVersion: '9.8.7' });
  assert.equal((await studio.app.request('/api/billing/recharge', { method: 'POST' })).status, 503);
  assert.equal((await studio.app.request('/api/billing/balance')).status, 503);
  for (const refresh of [false, true]) {
    assert.equal((await studio.skillStore.listCatalog({ refresh })).source.mode, 'repository');
  }
  assert.equal(reads, 1);
  f.advance(envelope(2, { featureFlags: {}, notices: [] }));
  await read();
  assert.equal((await studio.skillStore.listCatalog({ refresh: true })).source.mode, 'hosted');
  assert.equal(reads, 2);
});

test('desktop hides direct pricing before page load, renders notices as text, and refreshes on wake', async t => {
  const executablePath = process.env.CHROME_PATH;
  if (!executablePath) return t.skip('Requires CHROME_PATH and built web/dist');
  const f = await fixture(t);
  const home = f.options.home;
  const env = manageOpenDesignFixture(t, home);
  env.setEnvironment({ HOME: home, USERPROFILE: home, PATH: process.env.PATH,
    TMPDIR: os.tmpdir(), OPENTV_TELEMETRY: '0', OPENTV_HOME: home });
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  await f.store.refresh();
  const studio = await createServer({
    runtimeConfig: f.store, projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, writeRuntimeState: false,
  });
  env.trackStudio(studio);
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await env.launchBrowser({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const requests: string[] = [];
  await page.setRequestInterception(true);
  page.on('request', req => {
    requests.push(req.url());
    if (req.url().startsWith(url) || req.url().startsWith('data:')) void req.continue();
    else void req.abort();
  });
  await page.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  const notice = '[data-testid="runtime-notices"]';
  await page.waitForSelector(notice);
  await page.waitForSelector('[data-testid="not-found-page"]');
  assert.equal(await page.$eval(notice, el => el.textContent), payload.notices[0]!.en);
  assert.equal(await page.$(notice + ' b'), null);
  assert.equal(await page.$('[data-testid="nav-pricing"]'), null);
  assert.ok(!requests.some(p => p.includes('PricingPage') || p.includes('/api/pricing/')));
  f.advance(envelope(2, { featureFlags: {}, notices: [] }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForSelector('.tv-pricing');
  assert.ok(await page.$('[data-testid="nav-pricing"]'));
  assert.equal(await page.$(notice), null);
  f.advance(envelope(3));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForSelector(notice);
  await page.waitForSelector('[data-testid="not-found-page"]');
  assert.equal(await page.$('.tv-pricing'), null);
  assert.equal(f.urls.length, 3);
  await page.goto(url + '/academy?lang=zh', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="academy-view"]');
  assert.equal(await page.$('[data-testid="academy-coming-soon"]'), null);
  assert.equal(await page.$eval(notice, el => el.textContent), payload.notices[0]!.zh);
  f.advance(envelope(4, { featureFlags: {}, notices: [] }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForSelector('[data-testid="academy-coming-soon"]');
});
