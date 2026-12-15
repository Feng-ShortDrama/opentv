import assert from 'node:assert/strict';
import test from 'node:test';
import { OpenDesignMediaError } from '../server/providers/opendesign.ts';
import { buildOpenDesignOutboundUrl } from '../shared/tracking-config.ts';
import type { ProviderConfig } from '../shared/types.ts';
import {
  classifyNodeError,
  hasConfiguredByokProvider,
  isPaidMultimodalPlan,
  resolveTemplatePlacementId,
} from '../web/src/utils/monetization.ts';

test('OpenDesignMediaError maps 402/403/401 cleanly and never attaches billing to 429/503', () => {
  const err402 = new OpenDesignMediaError('image', 402, 'insufficient credits');
  assert.equal(err402.billing?.code, 'insufficient_balance');
  assert.equal(err402.authExpired, undefined);

  const err403 = new OpenDesignMediaError('video', 403, 'plan tier required');
  assert.equal(err403.billing?.code, 'tier_limit_exceeded');

  const err401 = new OpenDesignMediaError('audio', 401, 'unauthorized');
  assert.equal(err401.billing, undefined);
  assert.equal(err401.authExpired, true);

  const err429 = new OpenDesignMediaError('video', 429, 'rate limited');
  assert.equal(err429.billing, undefined);
  assert.equal(err429.authExpired, undefined);

  const err503 = new OpenDesignMediaError('image', 503, 'service unavailable');
  assert.equal(err503.billing, undefined);
});

test('classifyNodeError classifies billing/auth errors and isolates 429/503', () => {
  assert.equal(
    classifyNodeError({ body: { billing: { code: 'insufficient_balance' } } }),
    'insufficient_balance',
  );
  assert.equal(
    classifyNodeError({ body: { billing: { code: 'tier_limit_exceeded' } } }),
    'tier_limit_exceeded',
  );
  assert.equal(classifyNodeError({ body: { authExpired: true } }), 'auth_expired');
  const stale = { billing: { code: 'insufficient_balance' } };
  assert.equal(classifyNodeError({ status: 429, body: stale }), 'rate_limited');
  assert.equal(classifyNodeError({ status: 500, body: stale }), undefined);
  assert.equal(classifyNodeError(new Error('HTTP 599: insufficient balance')), undefined);
  assert.equal(
    classifyNodeError(new Error('OpenDesign image submit HTTP 402: insufficient balance')),
    'insufficient_balance',
  );
  assert.equal(
    classifyNodeError(new Error('OpenDesign video submit HTTP 403: plan required')),
    'tier_limit_exceeded',
  );
  assert.equal(
    classifyNodeError(new Error('OpenDesign video submit HTTP 429: rate limit')),
    'rate_limited',
  );
  assert.equal(
    classifyNodeError(new Error('OpenDesign image submit HTTP 503: service unavailable')),
    undefined,
  );
});

test('isPaidMultimodalPlan distinguishes Free/Go from Plus+ tiers', () => {
  assert.equal(isPaidMultimodalPlan(undefined), false);
  assert.equal(isPaidMultimodalPlan('free'), false);
  assert.equal(isPaidMultimodalPlan('Go'), false);
  assert.equal(isPaidMultimodalPlan('Go Plus'), true);
  assert.equal(isPaidMultimodalPlan('pro_100'), true);
  assert.equal(isPaidMultimodalPlan('ultra_400'), true);
});

test('hasConfiguredByokProvider ignores OpenDesign account and local-video providers', () => {
  const onlyCloudAndLocal: ProviderConfig[] = [
    { id: 'opendesign-account', kind: 'opendesign-account', name: 'OpenDesign', enabled: true },
    { id: 'local-minimax-h3', kind: 'local-video', name: 'Local H3', enabled: true },
    { id: 'atlascloud', kind: 'atlascloud', name: 'AtlasCloud', enabled: true, hasApiKey: false },
  ];
  assert.equal(hasConfiguredByokProvider(onlyCloudAndLocal), false);

  const withByok: ProviderConfig[] = [
    ...onlyCloudAndLocal.slice(0, 2),
    { id: 'atlascloud', kind: 'atlascloud', name: 'AtlasCloud', enabled: true, hasApiKey: true },
  ];
  assert.equal(hasConfiguredByokProvider(withByok), true);
});

test('resolveTemplatePlacementId and buildOpenDesignOutboundUrl propagate template attribution and recommended plan', () => {
  const placementId = resolveTemplatePlacementId({
    sourceTemplateId: 'tpl-comic-changan-16x9',
    tags: [],
  });
  assert.equal(placementId, 'tpl-comic-changan-16x9');

  const attributed = buildOpenDesignOutboundUrl({
    target: 'billing_plan',
    hookId: 'node_403_upgrade',
    placementId,
    recommendedPlan: 'plus',
    telemetryEnabled: true,
  });
  const parsed = new URL(attributed.url);
  assert.equal(parsed.searchParams.get('od_placement_id'), 'tpl-comic-changan-16x9');
  assert.equal(parsed.searchParams.get('plan'), 'plus');
  assert.equal(parsed.searchParams.get('hook_id'), 'node_403_upgrade');

  const optedOut = buildOpenDesignOutboundUrl({
    target: 'billing_plan',
    hookId: 'node_403_upgrade',
    placementId,
    recommendedPlan: 'plus',
    telemetryEnabled: false,
  });
  assert.equal(optedOut.url.includes('od_placement_id'), false);
  assert.equal(optedOut.url.includes('plan='), false);
});
