import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildFallbackPricingConfig } from '../shared/prism-pricing.ts';
import { resetPricingCmsCache } from '../server/pricing-cms.ts';
import { createServer } from './fixtures/server.ts';
import { browserTestConfig } from './helpers/browser.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

function resolveChrome() {
  return [
    browserTestConfig.executablePath,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].find(file => file && existsSync(file));
}

test('OPEND-7747/7763/7764/7765: live mode switch, cross-workspace cancel, same-amount bonus change, foreground paid/not_started guard, and 401 session_expired_401 relogin', async t => {
  const executablePath = resolveChrome();
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!executablePath || !existsSync(path.join(webDistDir, 'index.html'))) {
    return t.skip('Requires Chrome and npm run build');
  }
  resetPricingCmsCache();
  const home = await mkdtemp(path.join(os.tmpdir(), 'opentv-qa-r5-browser-'));
  const runtime = manageOpenDesignFixture(t, home);
  runtime.setEnvironment({
    HOME: home, USERPROFILE: home, AMR_HOME: home, LOCALAPPDATA: home, XDG_DATA_HOME: home,
    PATH: '/usr/bin:/bin', OPENTV_VELA_BIN: path.join(home, 'no-vela'), OPENTV_TELEMETRY: '0',
    OPENTV_PRISM_ENV: 'off',
  });
  const studio = await createServer({
    projectsDir: path.join(home, 'projects'),
    configPath: path.join(home, 'studio.json'),
    templatesPath: path.join(home, 'templates.json'),
    enableWatcher: false,
    writeRuntimeState: false,
  });
  runtime.trackStudio(studio);
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await runtime.launchBrowser({ executablePath, headless: true });

  // Part 1: OPEND-7747 live direct -> console -> direct switch via reload and manual Refresh button.
  const modePage = await browser.newPage();
  await modePage.setRequestInterception(true);
  let mode: 'direct' | 'console' = 'direct';
  modePage.on('request', req => {
    const target = new URL(req.url());
    const respond = (data: unknown, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (target.origin !== url && target.protocol !== 'data:') return void req.abort();
    if (target.pathname === '/api/pricing/go') return void respond([]);
    if (target.pathname === '/api/models') return void respond({ models: [] });
    if (target.pathname === '/api/pricing/config') {
      return void respond({ ...buildFallbackPricingConfig('prod', 'en'), source: 'prism', checkoutMode: mode });
    }
    if (target.pathname === '/api/account/status') {
      return void respond({ account: { signedIn: true, userId: 'u-1', workspaceId: 'A', accountScope: 'scope-mode' } });
    }
    if (target.pathname === '/api/billing/balance') {
      return void respond({ workspaceId: 'A', workspaceName: 'Studio A', balanceCents: 1000, canRecharge: true });
    }
    if (target.pathname === '/api/billing/recharge' && req.method() === 'POST') {
      if (mode === 'console') return void respond({ mode: 'intent', intentId: 'intent-switched-console' });
      return void respond({
        mode: 'direct',
        operationId: '11111111-2222-4333-8444-555555555512',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_mode_direct',
      });
    }
    void req.continue();
  });
  await modePage.evaluateOnNewDocument(() => {
    Object.assign(window, { __OPENTV_DESKTOP__: {
      platform: 'darwin',
      openExternal: async (link: string) => {
        document.documentElement.dataset.opened = link;
        return { ok: true };
      },
    } });
  });
  await modePage.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  await modePage.waitForSelector('.tv-packs .tv-pay:not(:disabled)');
  assert.equal(await modePage.$eval('.tv-packs article:nth-child(1) .tv-pay', el => el.textContent), 'Top up $20');

  // Switch to console and do an ordinary reload -> button switches to Open Recharge Window and opens intent URL.
  mode = 'console';
  await modePage.reload({ waitUntil: 'domcontentloaded' });
  await modePage.waitForFunction(() =>
    document.querySelector('.tv-packs article:nth-child(1) .tv-pay')?.textContent === 'Open top-up window');
  await modePage.click('.tv-packs article:nth-child(1) .tv-pay');
  await modePage.waitForFunction(() => document.documentElement.dataset.opened?.includes('intentId=intent-switched-console'));

  // Switch back to direct and click manual Refresh (no page reload!) -> button flips back to Top up $20 and opens Stripe.
  mode = 'direct';
  await modePage.evaluate(() => { delete document.documentElement.dataset.opened; });
  await modePage.click('.tv-wallet button');
  await modePage.waitForFunction(() =>
    document.querySelector('.tv-packs article:nth-child(1) .tv-pay')?.textContent === 'Top up $20');
  await modePage.click('.tv-packs article:nth-child(1) .tv-pay');
  await modePage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_mode_direct');

  // Part 2: OPEND-7763 (A -> B -> A retains opA20 across rotating accountScope + same-amount bonus change cancels old op)
  //         & OPEND-7764 (foreground paid/not_started with unrelated +$0.01 balance bump does NOT false-toast credited).
  const wsPage = await browser.newPage();
  await wsPage.setRequestInterception(true);
  let activeWs: 'A' | 'B' = 'A';
  let scopeSeq = 1;
  let repeatEnabled = false;
  let wsBalanceA = 1000;
  let wsPollState: { paymentStatus: string; entitlementStatus: string } = { paymentStatus: 'paid', entitlementStatus: 'not_started' };
  const OP_A_20 = '11111111-2222-4333-8444-5555555555a1';
  const OP_B_40 = '11111111-2222-4333-8444-5555555555b1';
  const OP_A_100 = '11111111-2222-4333-8444-5555555555a2';
  const OP_A_200_1 = '11111111-2222-4333-8444-5555555555a3';
  const OP_A_200_2 = '11111111-2222-4333-8444-5555555555a4';
  const wsRecharges: Array<Record<string, unknown>> = [];
  let wsPollCount = 0;
  wsPage.on('request', req => {
    const target = new URL(req.url());
    const respond = (data: unknown, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (target.origin !== url && target.protocol !== 'data:') return void req.abort();
    if (target.pathname === '/api/pricing/go') return void respond([]);
    if (target.pathname === '/api/models') return void respond({ models: [] });
    if (target.pathname === '/api/pricing/config') return void respond(buildFallbackPricingConfig('off', 'en'));
    if (target.pathname === '/api/account/status') {
      return void respond({
        account: {
          signedIn: true,
          userId: 'u-1',
          email: 'owner@example.com',
          workspaceId: activeWs,
          accountScope: `scope-${activeWs}-${scopeSeq}`,
          workspaces: [
            { workspaceId: 'A', workspaceName: 'Studio A', workspaceType: 'personal', role: 'owner', isDefault: true },
            { workspaceId: 'B', workspaceName: 'Team B', workspaceType: 'team', role: 'owner', isDefault: false },
          ],
        },
      });
    }
    if (target.pathname === '/api/billing/balance') {
      return void respond({
        workspaceId: activeWs,
        workspaceName: activeWs === 'A' ? 'Studio A' : 'Team B',
        balanceCents: activeWs === 'A' ? wsBalanceA : 500,
        canRecharge: true,
        ...(repeatEnabled ? { repeatCampaign: { startsAt: '2026-01-01T00:00:00Z', endsBefore: '2027-01-01T00:00:00Z' } } : {}),
      });
    }
    if (target.pathname === '/api/billing/recharge' && req.method() === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
      wsRecharges.push(body);
      const count = wsRecharges.length;
      const opId = count === 1 ? OP_A_20 : count === 2 ? OP_B_40 : count === 3 ? OP_A_100 : count === 4 ? OP_A_200_1 : OP_A_200_2;
      return void respond({ mode: 'direct', operationId: opId, checkoutUrl: `https://checkout.stripe.com/c/pay/cs_ws_${count}` });
    }
    if (target.pathname.startsWith('/api/billing/recharge/') && req.method() === 'GET') {
      wsPollCount += 1;
      const opId = target.pathname.split('/').pop();
      return void respond({ operationId: opId, ...wsPollState });
    }
    void req.continue();
  });
  await wsPage.evaluateOnNewDocument(() => {
    Object.assign(window, { __OPENTV_DESKTOP__: {
      platform: 'darwin',
      openExternal: async (link: string) => {
        document.documentElement.dataset.opened = link;
        return { ok: true };
      },
    } });
    // Compress 5s/15s/30s/60s checkout polling delays so automatic switch-back polling settles quickly.
    const realDateNow = Date.now.bind(Date);
    let virtualOffset = 0;
    Date.now = () => realDateNow() + virtualOffset;
    const realSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) => {
      const ms = typeof delay === 'number' ? delay : 0;
      if (ms >= 4_300 && ms <= 60_000) {
        return realSetTimeout(() => {
          virtualOffset += ms;
          if (typeof fn === 'function') fn(...args);
        }, 30);
      }
      return realSetTimeout(fn, delay, ...args);
    }) as typeof window.setTimeout;
  });
  await wsPage.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  await wsPage.waitForSelector('.tv-packs .tv-pay:not(:disabled)');

  // 1) Workspace A: create $20 -> OP_A_20
  await wsPage.click('.tv-packs article:nth-child(1) .tv-pay');
  await wsPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_ws_1');

  // 2) Switch to Workspace B (with rotated accountScope) -> create $40 -> OP_B_40 (no previousOperationId)
  activeWs = 'B';
  scopeSeq += 1;
  await modePage.bringToFront();
  await wsPage.bringToFront();
  await wsPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$5.00'));
  await wsPage.click('.tv-packs article:nth-child(2) .tv-pay');
  await wsPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_ws_2');
  assert.equal(wsRecharges[1]?.previousOperationId, undefined);

  // 3) Switch back to Workspace A (new rotated accountScope) -> click $100 -> MUST pass previousOperationId=OP_A_20!
  activeWs = 'A';
  scopeSeq += 1;
  await modePage.bringToFront();
  await wsPage.bringToFront();
  await wsPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$10.00'));
  await wsPage.click('.tv-packs article:nth-child(3) .tv-pay');
  await wsPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_ws_3');
  assert.equal(wsRecharges[2]?.previousOperationId, OP_A_20);

  // 4) Same amount $200: first with 0 bonus -> OP_A_200_1, then repeat campaign turns on (+$20 / 2000 cents) ->
  //    clicking $200 again must NOT reuse clientOperationId and MUST cancel OP_A_200_1!
  await wsPage.click('.tv-packs article:nth-child(4) .tv-pay');
  await wsPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_ws_4');
  assert.equal(wsRecharges[3]?.expectedBonusCents, 0);
  repeatEnabled = true;
  await wsPage.click('.tv-wallet button');
  await wsPage.waitForFunction(() =>
    document.querySelector('.tv-packs article:nth-child(4)')?.textContent?.includes('+$20'));
  await wsPage.click('.tv-packs article:nth-child(4) .tv-pay');
  await wsPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_ws_5');
  assert.equal(wsRecharges[4]?.expectedBonusCents, 2000);
  assert.equal(wsRecharges[4]?.previousOperationId, OP_A_200_1);
  assert.notEqual(wsRecharges[4]?.clientOperationId, wsRecharges[3]?.clientOperationId);

  // 5) OPEND-7764 foreground guard + P2-1 switch-back fast polling recovery:
  //    OP_A_200_2 stays paid/not_started while wallet independently bumps $10.00 -> $10.01 (no false credited toast).
  wsBalanceA = 1001;
  wsPollCount = 0;
  await modePage.bringToFront();
  await wsPage.bringToFront();
  await wsPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$10.01'));
  assert.ok(wsPollCount >= 1);
  assert.equal(await wsPage.$('.otv-toast[data-variant="success"]'), null);

  // Switch A -> B -> A while OP_A_200_2 is paid/not_started; once back on A, automatic fast polling (no extra focus/blur)
  // must observe the subsequent paid + applied transition and show the credited toast.
  activeWs = 'B';
  scopeSeq += 1;
  await modePage.bringToFront();
  await wsPage.bringToFront();
  await wsPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$5.00'));

  let switchBackPolls = 0;
  activeWs = 'A';
  scopeSeq += 1;
  wsPage.removeAllListeners('request');
  wsPage.on('request', req => {
    const target = new URL(req.url());
    const respond = (data: unknown, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (target.origin !== url && target.protocol !== 'data:') return void req.abort();
    if (target.pathname === '/api/pricing/go') return void respond([]);
    if (target.pathname === '/api/models') return void respond({ models: [] });
    if (target.pathname === '/api/pricing/config') return void respond(buildFallbackPricingConfig('off', 'en'));
    if (target.pathname === '/api/account/status') {
      return void respond({
        account: {
          signedIn: true, userId: 'u-1', email: 'owner@example.com',
          workspaceId: 'A', accountScope: `scope-A-${scopeSeq}`,
        },
      });
    }
    if (target.pathname === '/api/billing/balance') {
      return void respond({ workspaceId: 'A', workspaceName: 'Studio A', balanceCents: wsBalanceA, canRecharge: true });
    }
    if (target.pathname === `/api/billing/recharge/${OP_A_200_2}` && req.method() === 'GET') {
      switchBackPolls += 1;
      if (switchBackPolls >= 2) {
        wsBalanceA = 21001;
        return void respond({ operationId: OP_A_200_2, paymentStatus: 'paid', entitlementStatus: 'applied' });
      }
      return void respond({ operationId: OP_A_200_2, paymentStatus: 'paid', entitlementStatus: 'not_started' });
    }
    void req.continue();
  });
  await modePage.bringToFront();
  await wsPage.bringToFront();
  await wsPage.waitForSelector('.otv-toast[data-variant="success"]');
  await wsPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent?.includes('$210.01'));
  assert.ok(switchBackPolls >= 2);

  // Part 3: OPEND-7765 — wallet 401 "Sign in again" sends hookId='session_expired_401' and reloads wallet after async login,
  //         while signed-out guest pack click still sends hookId='pricing_modal_signin'.
  const authPage = await browser.newPage();
  await authPage.setRequestInterception(true);
  let authPhase: 'expired' | 'pending' | 'refreshed' | 'guest' = 'expired';
  const loginHooks: string[] = [];
  const guestLoginSeen = Promise.withResolvers<void>();
  authPage.on('request', req => {
    const target = new URL(req.url());
    const respond = (data: unknown, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (target.origin !== url && target.protocol !== 'data:') return void req.abort();
    if (target.pathname === '/api/pricing/go') return void respond([]);
    if (target.pathname === '/api/models') return void respond({ models: [] });
    if (target.pathname === '/api/pricing/config') return void respond(buildFallbackPricingConfig('off', 'en'));
    if (target.pathname === '/api/account/status') {
      if (authPhase === 'expired') {
        return void respond({ account: { signedIn: true, userId: 'u-1', workspaceId: 'A', accountScope: 'scope-expired' } });
      }
      if (authPhase === 'pending') {
        authPhase = 'refreshed';
        return void respond({
          account: { signedIn: false, connectorInstalled: true, loginPending: true, loginId: 'login-401', authUrl: 'https://open-design.ai/cloud/login?reauth=1' },
        });
      }
      if (authPhase === 'guest') {
        return void respond({ account: { signedIn: false, connectorInstalled: true } });
      }
      return void respond({ account: { signedIn: true, connectorInstalled: true, userId: 'u-1', workspaceId: 'A', accountScope: 'scope-refreshed' } });
    }
    if (target.pathname === '/api/account/login' && req.method() === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as { hookId?: string };
      if (body.hookId) loginHooks.push(body.hookId);
      if (authPhase === 'expired') {
        authPhase = 'pending';
        return void respond({
          account: { signedIn: false, connectorInstalled: true, loginPending: true, loginId: 'login-401', authUrl: 'https://open-design.ai/cloud/login?reauth=1' },
        });
      }
      if (authPhase === 'guest') guestLoginSeen.resolve();
      return void respond({
        account: { signedIn: false, connectorInstalled: true, loginPending: true, loginId: 'login-guest', authUrl: 'https://open-design.ai/cloud/login?guest=1' },
      });
    }
    if (target.pathname === '/api/billing/balance') {
      if (req.headers()['x-opentv-account-scope'] === 'scope-expired') {
        return void respond({ error: 'wallet_unavailable' }, 401);
      }
      return void respond({ workspaceId: 'A', workspaceName: 'Studio A', balanceCents: 4500, canRecharge: true });
    }
    void req.continue();
  });
  await authPage.evaluateOnNewDocument(() => {
    Object.assign(window, { __OPENTV_DESKTOP__: {
      platform: 'darwin',
      openExternal: async (link: string) => {
        document.documentElement.dataset.opened = link;
        return { ok: true };
      },
    } });
  });
  await authPage.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  await authPage.waitForSelector('.tv-warning button');
  await authPage.click('.tv-warning button');
  await authPage.waitForFunction(() => document.querySelector('.tv-wallet strong')?.textContent === 'API Wallet · $45.00');
  assert.equal(loginHooks[0], 'session_expired_401');

  // Guest clicking a recharge pack still uses hookId='pricing_modal_signin'.
  authPhase = 'guest';
  await authPage.reload({ waitUntil: 'domcontentloaded' });
  await authPage.waitForSelector('.tv-packs .tv-pay:not(:disabled)');
  await authPage.click('.tv-packs article:nth-child(1) .tv-pay');
  await guestLoginSeen.promise;
  assert.equal(loginHooks[1], 'pricing_modal_signin');

  // Part 4: Seam Gap 2 browser check — already_paid with awaiting_payment/not_started keeps tracking & shows info toast (no success toast).
  const asyncPage = await browser.newPage();
  await asyncPage.setRequestInterception(true);
  const OP_ASYNC = '11111111-2222-4333-8444-5555555555c1';
  let asyncStep = 0;
  let asyncPolls = 0;
  asyncPage.on('request', req => {
    const target = new URL(req.url());
    const respond = (data: unknown, status = 200) =>
      req.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (target.origin !== url && target.protocol !== 'data:') return void req.abort();
    if (target.pathname === '/api/pricing/go') return void respond([]);
    if (target.pathname === '/api/models') return void respond({ models: [] });
    if (target.pathname === '/api/pricing/config') return void respond(buildFallbackPricingConfig('off', 'en'));
    if (target.pathname === '/api/account/status') {
      return void respond({ account: { signedIn: true, userId: 'u-1', workspaceId: 'A', accountScope: 'scope-async' } });
    }
    if (target.pathname === '/api/billing/balance') {
      return void respond({ workspaceId: 'A', workspaceName: 'Studio A', balanceCents: 1000, canRecharge: true });
    }
    if (target.pathname === '/api/billing/recharge' && req.method() === 'POST') {
      asyncStep += 1;
      if (asyncStep === 1) {
        return void respond({ mode: 'direct', operationId: OP_ASYNC, checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_async' });
      }
      return void respond({ mode: 'already_paid', operationId: OP_ASYNC, paymentStatus: 'awaiting_payment', entitlementStatus: 'not_started' });
    }
    if (target.pathname === `/api/billing/recharge/${OP_ASYNC}` && req.method() === 'GET') {
      asyncPolls += 1;
      return void respond({ operationId: OP_ASYNC, paymentStatus: 'awaiting_payment', entitlementStatus: 'not_started' });
    }
    void req.continue();
  });
  await asyncPage.evaluateOnNewDocument(() => {
    Object.assign(window, { __OPENTV_DESKTOP__: {
      platform: 'darwin',
      openExternal: async (link: string) => {
        document.documentElement.dataset.opened = link;
        return { ok: true };
      },
    } });
  });
  await asyncPage.goto(url + '/pricing?lang=en', { waitUntil: 'domcontentloaded' });
  await asyncPage.waitForSelector('.tv-packs .tv-pay:not(:disabled)');
  await asyncPage.click('.tv-packs article:nth-child(1) .tv-pay');
  await asyncPage.waitForFunction(() => document.documentElement.dataset.opened === 'https://checkout.stripe.com/c/pay/cs_async');
  await asyncPage.evaluate(() => { delete document.documentElement.dataset.opened; });
  await asyncPage.click('.tv-packs article:nth-child(2) .tv-pay');
  await asyncPage.waitForFunction(() =>
    /Payment is being confirmed/.test(document.querySelector('.otv-toast[data-variant="info"]')?.textContent ?? ''));
  assert.equal(await asyncPage.$('.otv-toast[data-variant="success"]'), null);
  assert.equal(await asyncPage.evaluate(() => document.documentElement.dataset.opened), undefined);
  assert.ok(asyncPolls >= 1);
});
