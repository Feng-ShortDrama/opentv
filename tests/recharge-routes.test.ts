import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { rechargeRoutes } from '../server/recharge.ts';
import { authorizationUrl, OPENDESIGN_API_URL } from '../server/providers/opendesign.ts';
import { AMR_PROFILE_ENDPOINTS, isTrustedStripeCheckoutUrl, rechargeIntentUrl } from '../shared/link-billing.ts';
import type { PricingCheckoutMode } from '../shared/prism-pricing.ts';

const OP_ID_1 = '11111111-2222-4333-8444-555555555551';
const OP_ID_2 = '11111111-2222-4333-8444-555555555552';
const CLIENT_OP_1 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1';
const CLIENT_OP_2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2';

function fixture(t: TestContext, initialMode: PricingCheckoutMode = 'direct') {
  const user: {
    signedIn: boolean;
    accountScope: string;
    workspaceId: string;
    workspaceConfirmationRequired?: boolean;
  } = { signedIn: true, accountScope: 'scope', workspaceId: 'A' };
  const current = { workspaceId: 'A', activeWorkspaceId: 'A', workspaceMemberId: 'member', workspaceName: 'Team',
    role: 'owner', lifecycleState: 'active', permissions: { canManageBilling: true } };
  const snapshot = { ...current, plan: { tier: 'free' }, permissions: { canRecharge: true }, apiWallet: { enabled: true, balanceUsd: '0.0000' } };
  const requests: Request[] = [];
  const profile: { apiUrl: string; token: string; userId?: string } = {
    apiUrl: OPENDESIGN_API_URL,
    token: 'mock-control',
    userId: 'user-owner-1',
  };
  let checkoutMode: PricingCheckoutMode = initialMode;
  const app = rechargeRoutes(
    async () => user,
    async () => profile,
    async () => checkoutMode,
  );
  const headers = { 'X-OpenTV-Account-Scope': 'scope', 'Content-Type': 'application/json' };
  const balance = () => app.request('/balance', { headers });
  const open = (
    amountUsd: unknown,
    workspaceId = 'A',
    extra: Record<string, unknown> = {},
    headerOverrides: Record<string, string> = {},
  ) => app.request('/recharge', {
    method: 'POST',
    headers: { ...headers, ...headerOverrides },
    body: JSON.stringify({ workspaceId, amountUsd, ...extra }),
  });
  const pollStatus = (operationId: string, headerOverrides: Record<string, string> = {}) =>
    app.request(`/recharge/${encodeURIComponent(operationId)}`, {
      method: 'GET',
      headers: { 'X-OpenTV-Account-Scope': 'scope', ...headerOverrides },
    });
  const intent = { status: 200, intentId: 'browser-id' };
  const direct = {
    status: 200,
    operationId: OP_ID_1,
    checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_a1b2c3',
    errorBody: undefined as Record<string, unknown> | undefined,
  };
  const cancel = {
    status: 200,
    body: { status: 'cancelled' } as Record<string, unknown>,
  };
  const statusQuery = {
    status: 200,
    body: {
      operation: {
        operationId: OP_ID_1,
        paymentStatus: 'awaiting_payment',
        entitlementStatus: 'pending',
      },
    } as Record<string, unknown>,
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const req = new Request(url, init);
    requests.push(req);
    if (url.endsWith('/current')) return Response.json(current);
    if (url.endsWith('/billing/snapshot')) return Response.json(snapshot);
    if (url.endsWith('/auth/intents')) return Response.json({ intentId: intent.intentId }, { status: intent.status });
    if (url.endsWith('/cancel')) return Response.json(cancel.body, { status: cancel.status });
    if (url.includes('/billing/desktop-recharges/')) {
      return Response.json(statusQuery.body, { status: statusQuery.status });
    }
    if (url.endsWith('/billing/desktop-recharges')) {
      if (direct.status !== 200) {
        return Response.json(direct.errorBody ?? { error: 'unavailable' }, { status: direct.status });
      }
      return Response.json({
        operation: { operationId: direct.operationId },
        checkoutUrl: direct.checkoutUrl,
      });
    }
    throw Error('Unexpected request: ' + url);
  });
  return {
    user,
    current,
    snapshot,
    profile,
    requests,
    balance,
    open,
    pollStatus,
    intent,
    direct,
    cancel,
    statusQuery,
    setMode(mode: PricingCheckoutMode) { checkoutMode = mode; },
    app,
  };
}

test('direct checkout calls Cloud desktop-recharges with expected user header, strips local scope, and validates Stripe URL', async t => {
  const f = fixture(t, 'direct');
  const res = await f.open(20, 'A', {
    expectedBonusCents: 1000,
    clientOperationId: CLIENT_OP_1,
    locale: 'zh-CN',
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), {
    mode: 'direct',
    operationId: OP_ID_1,
    checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_a1b2c3',
  });
  const calls = f.requests.splice(0);
  assert.deepEqual(calls.map(req => req.method), ['GET', 'GET', 'POST']);
  const createReq = calls[2];
  assert.equal(createReq.url, OPENDESIGN_API_URL + '/api/v1/workspaces/A/billing/desktop-recharges');
  assert.equal(createReq.headers.get('authorization'), 'Bearer mock-control');
  assert.equal(createReq.headers.get('x-expected-app-user-id'), 'user-owner-1');
  assert.equal(createReq.headers.get('x-opentv-account-scope'), null);
  assert.deepEqual(await createReq.json(), {
    amountUsd: '20',
    clientOperationId: CLIENT_OP_1,
    expectedBonusCents: 1000,
    locale: 'zh-CN',
    source: 'opentv',
    entry: 'desktop_pricing',
  });

  // Locale mapping: ja-JP -> ja, en-US -> en-US, zh-TW -> zh-TW, unsupported ko-KR omitted.
  for (const [inputLocale, expectedLocale] of [
    ['ja-JP', 'ja'],
    ['en-US', 'en-US'],
    ['zh-TW', 'zh-TW'],
    ['ko-KR', undefined],
  ] as const) {
    const r = await f.open(40, 'A', { clientOperationId: CLIENT_OP_2, locale: inputLocale });
    assert.equal(r.status, 200);
    const createCall = f.requests.splice(0)[2];
    const body = await createCall.json();
    assert.equal(body.locale, expectedLocale);
  }

  f.snapshot.apiWallet.balanceUsd = '30.0000';
  const balance = await f.balance();
  assert.equal((await balance.json()).balanceCents, 3000);
  assert.equal(f.requests.length, 2);
});

test('console checkoutMode falls back to auth/intents with mode=intent', async t => {
  const f = fixture(t, 'console');
  for (const amount of [20, 40, 100, 200, 400, 10, 123, 1000]) {
    const response = await f.open(amount);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), { mode: 'intent', intentId: 'browser-id' });
    const calls = f.requests.splice(0);
    assert.deepEqual(calls.map(req => req.method), ['GET', 'GET', 'POST']);
    const intent = calls[2];
    assert.equal(intent.url, OPENDESIGN_API_URL + '/api/v1/auth/intents');
    assert.equal(intent.headers.get('authorization'), 'Bearer mock-control');
    assert.deepEqual(await intent.json(), { target: '/api-keys?workspaceId=A&billing=recharge&rechargeAmount=' + amount });
  }
});

test('blocks cross-site and cross-origin localhost write requests with 403 and non-JSON Content-Type with 415', async t => {
  const f = fixture(t, 'direct');

  // Sec-Fetch-Site: cross-site
  const crossSite = await f.open(20, 'A', {}, { 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.deepEqual(await crossSite.json(), { error: 'cross_origin_forbidden' });

  // External Origin mismatch
  const evilOrigin = await f.open(20, 'A', {}, { Host: '127.0.0.1:3001', Origin: 'https://evil.example' });
  assert.equal(evilOrigin.status, 403);
  assert.deepEqual(await evilOrigin.json(), { error: 'cross_origin_forbidden' });

  // Different loopback port mismatch
  const otherPort = await f.open(20, 'A', {}, { Host: '127.0.0.1:3001', Origin: 'http://127.0.0.1:9999' });
  assert.equal(otherPort.status, 403);
  assert.deepEqual(await otherPort.json(), { error: 'cross_origin_forbidden' });

  // Opaque null Origin
  const nullOrigin = await f.open(20, 'A', {}, { Host: '127.0.0.1:3001', Origin: 'null' });
  assert.equal(nullOrigin.status, 403);
  assert.deepEqual(await nullOrigin.json(), { error: 'cross_origin_forbidden' });

  // Protocol mismatch (https Origin hitting http localhost)
  const protoMismatch = await f.open(20, 'A', {}, { Host: '127.0.0.1:3001', Origin: 'https://127.0.0.1:3001' });
  assert.equal(protoMismatch.status, 403);
  assert.deepEqual(await protoMismatch.json(), { error: 'cross_origin_forbidden' });

  // Non-JSON Content-Type rejected with 415
  const textBody = await f.app.request('/recharge', {
    method: 'POST',
    headers: { 'X-OpenTV-Account-Scope': 'scope', 'Content-Type': 'text/plain', Host: '127.0.0.1:3001', Origin: 'http://127.0.0.1:3001' },
    body: JSON.stringify({ workspaceId: 'A', amountUsd: 20 }),
  });
  assert.equal(textBody.status, 415);
  assert.deepEqual(await textBody.json(), { error: 'unsupported_media_type' });
  assert.equal(f.requests.length, 0);

  // Matching same-origin Host + Origin + application/json succeeds
  const sameOrigin = await f.open(20, 'A', {}, {
    Host: '127.0.0.1:3001',
    Origin: 'http://127.0.0.1:3001',
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json; charset=utf-8',
  });
  assert.equal(sameOrigin.status, 200);
});

test('rejects untrusted or malformed Stripe checkout URLs with 502 invalid_checkout_url', async t => {
  const f = fixture(t, 'direct');
  for (const unsafeUrl of [
    'http://checkout.stripe.com/c/pay/cs_test',
    'https://evil.example/c/pay/cs_test',
    'https://checkout.stripe.com.evil.example/c/pay/cs_test',
    'https://user:pass@checkout.stripe.com/c/pay/cs_test',
    'https://checkout.stripe.com:8443/c/pay/cs_test',
    'javascript:alert(1)',
    '',
  ]) {
    assert.equal(isTrustedStripeCheckoutUrl(unsafeUrl), false, unsafeUrl);
    f.direct.checkoutUrl = unsafeUrl;
    const res = await f.open(20);
    assert.equal(res.status, 502, unsafeUrl);
    assert.deepEqual(await res.json(), { error: 'invalid_checkout_url' });
  }
  assert.equal(isTrustedStripeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_live_123'), true);
});

test('synchronously cancels previousOperationId when switching amounts and aborts new order if already_completed', async t => {
  const f = fixture(t, 'direct');

  // 1. Previous order already paid -> stop creating new order and return already_paid
  f.cancel.status = 200;
  f.cancel.body = { status: 'already_completed' };
  const alreadyPaid = await f.open(100, 'A', {
    clientOperationId: CLIENT_OP_2,
    previousOperationId: OP_ID_1,
  });
  assert.equal(alreadyPaid.status, 200);
  assert.deepEqual(await alreadyPaid.json(), { mode: 'already_paid', operationId: OP_ID_1 });
  const paidCalls = f.requests.splice(0);
  assert.equal(paidCalls.length, 3); // current, snapshot, cancel (NO create call)
  assert.equal(paidCalls[2].url, `${OPENDESIGN_API_URL}/api/v1/workspaces/A/billing/desktop-recharges/${OP_ID_1}/cancel`);
  assert.equal(paidCalls[2].headers.get('x-expected-app-user-id'), 'user-owner-1');
  assert.equal(paidCalls[2].headers.get('x-opentv-account-scope'), null);
  assert.deepEqual(await paidCalls[2].json(), {});

  // 2. Previous order cancelled / already_expired / 404 -> proceeds to create new order
  for (const scenario of [
    { status: 200, body: { status: 'cancelled' } },
    { status: 200, body: { status: 'already_expired' } },
    { status: 404, body: { error: 'not_found' } },
  ]) {
    f.cancel.status = scenario.status;
    f.cancel.body = scenario.body;
    f.direct.operationId = OP_ID_2;
    const created = await f.open(100, 'A', {
      clientOperationId: CLIENT_OP_2,
      previousOperationId: OP_ID_1,
    });
    assert.equal(created.status, 200);
    assert.deepEqual(await created.json(), {
      mode: 'direct',
      operationId: OP_ID_2,
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_a1b2c3',
    });
    const calls = f.requests.splice(0);
    assert.equal(calls.length, 4); // current, snapshot, cancel, create
  }

  // 3. Cancel failure (503) stops before creating a duplicate order; unknown cancel 409 maps to order_conflict
  f.cancel.status = 503;
  f.cancel.body = { error: 'unavailable' };
  const cancelFailed = await f.open(100, 'A', {
    clientOperationId: CLIENT_OP_2,
    previousOperationId: OP_ID_1,
  });
  assert.equal(cancelFailed.status, 503);
  assert.equal(f.requests.splice(0).length, 3);

  f.cancel.status = 409;
  f.cancel.body = { error: 'operation_locked' };
  const cancelConflict = await f.open(100, 'A', {
    clientOperationId: CLIENT_OP_2,
    previousOperationId: OP_ID_1,
  });
  assert.equal(cancelConflict.status, 409);
  assert.deepEqual(await cancelConflict.json(), { error: 'order_conflict' });
  assert.equal(f.requests.splice(0).length, 3);
});

test('forwards 409 offer_changed with actualBonusCents and 409 account_changed', async t => {
  const f = fixture(t, 'direct');

  f.direct.status = 409;
  f.direct.errorBody = { error: 'offer_changed', actualBonusCents: 0 };
  const offerRes = await f.open(20, 'A', { expectedBonusCents: 1000 });
  assert.equal(offerRes.status, 409);
  assert.deepEqual(await offerRes.json(), { error: 'offer_changed', actualBonusCents: 0 });

  f.direct.errorBody = { error: 'account_changed' };
  const accountRes = await f.open(20, 'A', { expectedBonusCents: 0 });
  assert.equal(accountRes.status, 409);
  assert.deepEqual(await accountRes.json(), { error: 'account_changed' });

  // Other Cloud 409 conflicts map to order_conflict rather than masquerading as workspace change.
  f.direct.errorBody = { error: 'operation_already_completed' };
  const conflictRes = await f.open(20, 'A', { expectedBonusCents: 0 });
  assert.equal(conflictRes.status, 409);
  assert.deepEqual(await conflictRes.json(), { error: 'order_conflict' });
});

test('polls GET /recharge/:operationId with UUID validation, scope check, and user header', async t => {
  const f = fixture(t, 'direct');

  // Non-UUID rejected before any upstream call
  const badId = await f.pollStatus('not-a-uuid');
  assert.equal(badId.status, 400);
  assert.deepEqual(await badId.json(), { error: 'invalid_operation_id' });
  assert.equal(f.requests.length, 0);

  // Valid UUID (including uppercase) returns paymentStatus and entitlementStatus without redundant wallet reads
  f.statusQuery.status = 200;
  f.statusQuery.body = {
    operation: {
      operationId: OP_ID_1,
      paymentStatus: 'paid',
      entitlementStatus: 'applied',
    },
  };
  const ok = await f.pollStatus(OP_ID_1.toUpperCase());
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    operationId: OP_ID_1,
    paymentStatus: 'paid',
    entitlementStatus: 'applied',
  });
  const pollCalls = f.requests.splice(0);
  assert.equal(pollCalls.length, 1);
  assert.equal(pollCalls[0].url, `${OPENDESIGN_API_URL}/api/v1/workspaces/A/billing/desktop-recharges/${OP_ID_1.toUpperCase()}`);
  assert.equal(pollCalls[0].headers.get('x-expected-app-user-id'), 'user-owner-1');
  assert.equal(pollCalls[0].headers.get('x-opentv-account-scope'), null);

  // 404 propagates as 404 not_found; non-account 409 maps to 502 instead of locking page as workspaceChanged
  f.statusQuery.status = 404;
  f.statusQuery.body = { error: 'not_found' };
  const missing = await f.pollStatus(OP_ID_1);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not_found' });

  f.statusQuery.status = 409;
  f.statusQuery.body = { error: 'unexpected_conflict' };
  const pollConflict = await f.pollStatus(OP_ID_1);
  assert.equal(pollConflict.status, 502);
  assert.deepEqual(await pollConflict.json(), { error: 'wallet_unavailable' });

  // Scope mismatch rejected with 409
  const wrongScope = await f.pollStatus(OP_ID_1, { 'X-OpenTV-Account-Scope': 'stale-scope' });
  assert.equal(wrongScope.status, 409);
});

test('denies invalid amounts, missing login, changed scope, stale selection and non-owners without creating orders', async t => {
  const f = fixture(t, 'direct');
  for (const value of [9, 10.1, '10', null, Number.MAX_SAFE_INTEGER]) assert.equal((await f.open(value)).status, 400);
  assert.equal((await f.open(20, 'A', { clientOperationId: 'not-a-uuid' })).status, 400);
  assert.equal((await f.open(20, 'A', { previousOperationId: 'not-a-uuid' })).status, 400);
  assert.equal((await f.open(20, 'A', { expectedBonusCents: -1 })).status, 400);
  f.user.signedIn = false;
  assert.equal((await f.open(20)).status, 401);
  f.user.signedIn = true;
  f.user.accountScope = 'new';
  assert.equal((await f.open(20)).status, 409);
  assert.equal(f.requests.length, 0);
  f.user.accountScope = 'scope';
  assert.equal((await f.open(20, 'B')).status, 409);
  f.user.workspaceId = 'B';
  assert.equal((await f.balance()).status, 409);
  assert.equal((await f.open(20)).status, 409);
  f.user.workspaceId = 'A';
  f.user.workspaceConfirmationRequired = true;
  const requestsBeforeConfirm = f.requests.length;
  assert.equal((await f.balance()).status, 409);
  assert.equal((await f.open(20)).status, 409);
  assert.equal(f.requests.length, requestsBeforeConfirm);
  f.user.workspaceConfirmationRequired = false;
  f.current.role = 'admin';
  assert.equal((await f.open(20)).status, 403);
  f.current.role = 'owner';
  f.current.lifecycleState = 'locked';
  assert.equal((await f.open(20)).status, 403);
  f.current.lifecycleState = 'active';
  f.snapshot.permissions.canRecharge = false;
  assert.equal((await f.open(20)).status, 403);
  f.snapshot.permissions.canRecharge = true;
  f.profile.apiUrl = 'https://staging.invalid';
  assert.equal((await f.open(20)).status, 503);
  f.snapshot.apiWallet.enabled = false;
  assert.notEqual((await f.open(20)).status, 200);
  assert.ok(f.requests.every(r => r.method === 'GET'));
});

test('failed intent and malformed response do not fall back to a different payment path', async t => {
  const f = fixture(t, 'console');
  f.intent.status = 401;
  assert.equal((await f.open(20)).status, 401);
  f.intent.status = 200;
  f.intent.intentId = '';
  assert.equal((await f.open(20)).status, 502);
  assert.equal(f.requests.length, 6);
});

test('connector authorization accepts only trusted origins for the active AMR profile', t => {
  const previous = process.env.OPENTV_AMR_PROFILE;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENTV_AMR_PROFILE;
    else process.env.OPENTV_AMR_PROFILE = previous;
  });
  for (const selected of Object.values(AMR_PROFILE_ENDPOINTS)) {
    process.env.OPENTV_AMR_PROFILE = selected.profileName;
    for (const candidate of Object.values(AMR_PROFILE_ENDPOINTS)) {
      const link = candidate.loginUrl + '?code=sample';
      assert.equal(authorizationUrl(link), candidate === selected ? link : undefined);
    }
    const { hostname } = new URL(selected.loginUrl);
    for (const unsafe of [
      `http://${hostname}/login`, `https://${hostname}.example/login`,
      `https://${hostname}:8443/login`, `https://user@${hostname}/login`,
      selected.loginUrl + '?access_token=sample', selected.loginUrl + '#secret',
    ]) assert.equal(authorizationUrl(unsafe), undefined);
  }
});

test('supports explicit OPENTV_AMR_PROFILE=test and feature-test while blocking cross-environment origins', async t => {
  const prevProfile = process.env.OPENTV_AMR_PROFILE;
  t.after(() => {
    if (prevProfile === undefined) delete process.env.OPENTV_AMR_PROFILE;
    else process.env.OPENTV_AMR_PROFILE = prevProfile;
  });

  process.env.OPENTV_AMR_PROFILE = 'test';
  const f = fixture(t, 'console');

  // Prod apiUrl must be rejected when OPENTV_AMR_PROFILE=test.
  assert.equal((await f.open(20)).status, 503);

  // Matching test apiUrl succeeds and returns the paired test loginBaseUrl.
  f.profile.apiUrl = AMR_PROFILE_ENDPOINTS.test.apiUrl;
  const testRes = await f.open(20);
  assert.equal(testRes.status, 200);
  assert.deepEqual(await testRes.json(), {
    mode: 'intent',
    intentId: 'browser-id',
    loginBaseUrl: AMR_PROFILE_ENDPOINTS.test.loginUrl,
  });

  // Feature-test profile routes to amr-feature login origin.
  process.env.OPENTV_AMR_PROFILE = 'feature-test';
  f.profile.apiUrl = AMR_PROFILE_ENDPOINTS['feature-test'].apiUrl;
  const featureRes = await f.open(40);
  assert.equal(featureRes.status, 200);
  assert.deepEqual(await featureRes.json(), {
    mode: 'intent',
    intentId: 'browser-id',
    loginBaseUrl: AMR_PROFILE_ENDPOINTS['feature-test'].loginUrl,
  });

  // This process booted with the production renderer. A development
  // override on the server must not redirect its login intent elsewhere.
  for (const url of [AMR_PROFILE_ENDPOINTS.test.loginUrl, 'https://evil.example/login']) {
    assert.throws(() => rechargeIntentUrl('id-1', url), /environment mismatch/);
  }
  assert.equal(rechargeIntentUrl('id-2'), 'https://open-design.ai/cloud/login?intentId=id-2');
});
