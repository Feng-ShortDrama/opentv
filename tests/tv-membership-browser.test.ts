import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { membershipConfig } from '../shared/tv-membership.ts';
import config from './fixtures/tv-membership.json' with { type: 'json' };
import { createServer } from '../server/index.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';


test('Membership compares effective unit prices separately from regular output and wallet top-ups', async t => {
  const executablePath = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(file => file && existsSync(file));
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!executablePath || !existsSync(path.join(webDistDir, 'index.html'))) {
    return t.skip('Requires Chrome and npm run build');
  }
  const home = await mkdtemp(path.join(os.tmpdir(), 'tv-pricing-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({
    HOME: home, USERPROFILE: home, AMR_HOME: home, LOCALAPPDATA: home, XDG_DATA_HOME: home,
    PATH: '/usr/bin:/bin', OPENTV_VELA_BIN: path.join(home, 'no-vela'), OPENTV_TELEMETRY: '0',
  });
  const profile = { controlKey: 'mock-key', user: { id: 'owner', name: 'Test User' } };
  await writeFile(path.join(home, 'config.json'), JSON.stringify({ profiles: { prod: profile } }));
  const workspace = { workspaceId: 'A', activeWorkspaceId: 'A', workspaceName: 'Studio A', lifecycleState: 'active', permissions: { canManageBilling: true },
    workspaceMemberId: 'owner', role: 'owner', workspaceType: 'personal', isDefault: true };
  let member = false;
  const grant = { campaignId: config.campaign.id, model: config.models[0].id, startsAt: new Date(Date.now() - 1000).toISOString() };
  const balanceUsd = '0';
  const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: string | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname === '127.0.0.1') return nativeFetch(req);
    if (url.hostname !== 'amr-api.open-design.ai') return new Response(null, { status: 404 });
    if (url.pathname === '/api/v1/workspaces') return Response.json({ items: [workspace] });
    if (url.pathname.endsWith('/current')) return Response.json(workspace);
    if (url.pathname.endsWith('/billing/snapshot')) return Response.json({
      ...workspace, firstRechargeMaxUsd: 3000, wallet: { balanceUsd: '90' }, apiWallet: { enabled: true, balanceUsd }, plan: { tier: member ? 'ultra_400' : 'free' },
      mediaQuotes: member ? [] : [
        { resolution: '720p', officialPerSecondUsd: 0.24408 },
        { resolution: '1080p', officialPerSecondUsd: 0.60264 },
        { resolution: '4K', officialPerSecondUsd: 0.972 },
      ].map(q => ({
        ...q, model: grant.model, campaignId: grant.campaignId, verified: true,
        expiresAt: new Date(Date.now() + 600000).toISOString(), memberPerSecondUsd: q.officialPerSecondUsd / 2,
        specification: '16:9 · 24 fps · 无视频输入', durationSeconds: 10,
      })),
      mediaBenefits: member ? [
        { ...grant, model: grant.model + '-other', kind: 'unlimited', concurrency: 1,
          endsBefore: new Date(Date.now() + 180 * 86400000).toISOString() },
        { ...grant, model: grant.model + '-other', kind: 'discount', discountPercent: 50,
          endsBefore: new Date(Date.now() + 604800000).toISOString() },
        { ...grant, kind: 'discount', discountPercent: 50, endsBefore: new Date(Date.now() + 604800000).toISOString() },
      ] : [], permissions: { canRecharge: true },
    });
    if (url.pathname.endsWith('/billing/commerce/catalog')) return Response.json({
      currency: 'usd', current: { tier: member ? 'ultra_400' : 'free', interval: member ? 'year' : null },
      plans: config.plans.map(({ tier }, i) => ({
        tier, monthlyPaygCredits: String([120, 300, 700][i] * 10000),
        prices: {
          month: { amountUsd: String([100, 200, 300][i]), offer: { finalPriceUsd: String([80, 160, 300][i]) } },
          year: { amountUsd: String([1200, 2400, 3600][i]), offer: { finalPriceUsd: String([720, 1200, 2400][i]) } },
        },
        actions: { month: { kind: member ? 'disabled' : 'purchase' }, year: { kind: member ? 'disabled' : 'purchase' } },
      })),
    });
    return new Response(null, { status: 404 });
  });
  const handle = await createServer({
    membershipConfig: async () => membershipConfig.parse({ ...config, campaign: { ...config.campaign,
      startsAt: new Date(Date.now() - 3600000).toISOString(), endsBefore: new Date(Date.now() + 604800000).toISOString() } }),
    port: 0, host: '127.0.0.1', projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'tv.json'),
    templatesPath: path.join(home, 'templates.json'), webDistDir, enableWatcher: false, writeRuntimeState: false,
  });
  fixture.trackStudio(handle);
  const { url } = await handle.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url().startsWith(url) || req.url().startsWith('data:')) void req.continue();
    else void req.abort();
  });
  await page.setViewport({ width: 1480, height: 940 });
  await page.goto(url + '/pricing?lang=zh', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tm-grid');
  assert.equal(await page.$eval('.tm-switch [role="tab"]:last-of-type', el => el.textContent), '按量充值');
  assert.equal(await page.$eval('.tm-banner strong', el => el.textContent), 'Seedance 2.6 上线');
  assert.deepEqual(await page.$$eval('.tm-copy > span', els => els.map(el => el.textContent)), ['Pro / Max / Ultra 享 7 天五折']);
  assert.match(await page.$eval('.tm-copy p', el => el.textContent ?? ''), /按量充值不参与/);
  assert.equal(await page.$('.otv-announcement-copy'), null);
  assert.deepEqual(await page.$$eval('.tm-grid article > a', els => els.map(e => e.textContent?.trim())), ['订阅', '订阅', '订阅']);
  assert.equal((await page.$$('.tm-benefit')).length, 0);
  assert.equal(await page.$('.tm-heading, .tm-features, .tm-rate small, .tm-output p'), null);
  assert.doesNotMatch(await page.$eval('.tv-membership', el => el.textContent ?? ''), /Studio A|各行不可相加/);
  const rates = () => page.$$eval('.tm-rate b', els => els.map(el => el.textContent));
  assert.deepEqual(await rates(), ['$0.1507/秒', '$0.1004/秒', '$0.0861/秒']);
  assert.equal(await page.$eval('.tm-best b', el => el.textContent), '$0.0861/秒');
  assert.deepEqual(await page.$$eval('.tm-rate span:not(button span)', els => els.map(el => el.textContent)),
    ['较官价省 75%', '较官价省 83.3%', '较官价省 85.7%']);
  const prices = () => page.$$eval('.tm-prices tr[data-promo] td', els => els.map(el => el.textContent));
  assert.deepEqual(await prices(), [
    '$0.0610/秒', '$0.0407/秒', '$0.0349/秒',
    '$0.1507/秒', '$0.1004/秒', '$0.0861/秒',
    '$0.2430/秒', '$0.1620/秒', '$0.1389/秒',
  ]);
  assert.deepEqual(await page.$$eval('.tm-prices tr[data-promo] small', els => els.map(el => el.textContent)),
    ['720p', '1080p', '4K']);
  assert.doesNotMatch(await page.$eval('.tm-grid', el => el.textContent ?? ''), /按量约|Seedance 2\.5/);
  assert.match(await page.$eval('.tm-prices', el => el.textContent ?? ''), /Seedance 2\.5.*\$0\.0691\/秒/);
  assert.match(await page.$eval('.tm-prices', el => el.textContent ?? ''), /Nano Banana 3.*\$0\.0168\/张/);
  assert.equal(await page.$('.tv-packs'), null);
  assert.equal(await page.$('.tm-banner table'), null);
  const output = () => page.$$eval('.tm-output td', cells => cells.map(c => c.textContent));
  const normal = await output();
  assert.deepEqual(normal.slice(0, 3), ['199 秒', '497 秒', '1,161 秒']);
  assert.equal(normal[3], '868 秒');
  await page.click('.tm-prices header button');
  assert.match(await page.$eval('.tm-prices', el => el.textContent ?? ''), /HappyWan.*1080p.*\$0\.0825\/秒/);
  assert.deepEqual(await output(), normal);
  await page.click('.tm-prices header button');
  assert.equal(normal[15], '3,571 张');
  assert.doesNotMatch(await page.$eval('.tm-grid', el => el.textContent ?? ''), /常规|优惠期内|免配密钥/);
  const checkBanner = async () => {
    await page.waitForSelector('.tm-banner time');
    assert.equal(await page.$('.tm-banner :is(a, button, [role=button])'), null);
  };
  await checkBanner();
  assert.equal((await page.$$('.tm-grid a')).length, 3);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.tm-period [role="tab"]:first-of-type').click();
  await page.waitForFunction(() => document.querySelector('.tm-rate b')?.textContent === '$0.2009/秒');
  assert.deepEqual((await prices()).slice(3, 6), await rates());
  assert.deepEqual(await rates(), ['$0.2009/秒', '$0.1607/秒', '$0.1291/秒']);
  assert.equal(await page.$eval('.tm-best b', el => el.textContent), '$0.1291/秒');
  assert.deepEqual(await output(), normal);
  await page.locator('.tm-switch [role="tab"]:last-of-type').click();
  await page.waitForSelector('.tv-packs');
  await page.waitForSelector('.otv-announcement-copy');
  assert.equal(await page.$('.tm-grid'), null);
  assert.equal(await page.$('.tm-banner'), null);
  assert.equal(await page.$eval('.tv-wallet strong', el => el.textContent), 'API 钱包 · $0.00');
  assert.equal(await page.$('.tv-estimates [data-unit="request"]'), null);
  assert.doesNotMatch(await page.$eval('.tv-pricing', el => el.textContent ?? ''), /LLM|GPT-6.3 Astra/);
  const firstClip = '.tv-estimates [data-unit="clip"]:first-child';
  assert.deepEqual(await page.$$eval(firstClip + ' b', els => els.map(el => el.textContent)),
    ['4 条', '9 条', '24 条', '49 条', '99 条']);
  assert.match(await page.$eval(firstClip + ' .tv-info', el => el.getAttribute('aria-label') ?? ''),
    /Seedance 2\.6.*1080p.*10秒.*无视频输入.*\$0\.60264.*\$6\.0264/);
  assert.match(await page.$eval('.tv-examples', el => el.textContent ?? ''), /Seedance 2\.6/);
  const reference = await page.$$eval('.tv-rates tbody tr', rows => rows.map(row => row.textContent ?? ''));
  assert.match(reference[0], /Seedance 2\.6.*\$6\.0264/);
  assert.equal(reference.filter(row => row.startsWith('Seedance 2.6')).length, 1);
  member = true;
  await handle.providers.getAccountStatus(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tm-active');
  assert.equal(await page.$('.tm-rate, .tm-best, .tm-prices [data-promo]'), null);
  assert.doesNotMatch(await page.$eval('.tm-prices', e => e.textContent ?? ''), /Seedance 2\.6/);
  await checkBanner();
  assert.match(await page.$eval('.tm-copy p:last-child', el => el.textContent ?? ''), /5 折/);
  assert.equal(await page.$$eval('.tm-active div', els => els.length), 1);
  assert.match(await page.$eval('.tm-active summary', el => el.textContent ?? ''), /Ultra 400/);
  assert.equal(await page.$('.tm-grid a'), null);
});
