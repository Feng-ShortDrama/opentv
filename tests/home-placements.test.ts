import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHomePlacements, selectPlacements } from '../web/src/api/homePlacements.ts';
import { UI_VIEW_REGISTRY, UI_CLICK_REGISTRY } from '../shared/tracking-registry.ts';
import { API_ENV, endpoints } from '../shared/api-environment.ts';

const start = Date.parse('2026-01-01T00:00:00Z');
const offer = {
  id: 'launch', apps: ['opentv'], enabled: true, startsAt: new Date(start).toISOString(),
  endsAt: new Date(start + 60_000).toISOString(), cta: { label: 'See plans', href: 'https://example.invalid' },
  ariaLabel: 'New offer', dialogLabel: 'Offer', bodyHtml: '<p style="font-weight:600">Pro</p><p>Details</p>',
};
const pick = (entry: object, now = start) => selectPlacements({
  modals: { items: [entry] }, topNotices: { items: [entry] },
}, now);

test('only explicit OpenTV campaigns are eligible, bounded by both timestamps', () => {
  for (const patch of [{ apps: undefined }, { apps: ['opengame'] }, { enabled: false }, { endsAt: 'bad' },
    { startsAt: undefined }, { startsAt: offer.endsAt }, { id: 'bad key' }, { cta: null }]) {
    assert.deepEqual(pick({ ...offer, ...patch }), { banner: undefined, modal: undefined });
  }
  assert.equal(pick(offer, start - 1).banner, undefined);
  assert.equal(pick(offer).banner?.label, 'New offer');
  assert.equal(pick(offer, start + 60_000).modal, undefined);
});

test('never returns HTML or remote destinations, and checks placements independently', () => {
  assert.deepEqual(pick(offer).modal?.lines, ['Pro', 'Details']);
  assert.equal(pick({ ...offer, bodyHtml: '<p><img src="bad"></p>' }).modal, undefined);
  assert.equal(pick({ ...offer, ariaLabel: '<b>discount</b>' }).banner, undefined);
  assert.equal(JSON.stringify(pick(offer)).includes('example.invalid'), false);
  assert.equal(selectPlacements({ modals: { items: [null, { ...offer, enabled: false }, offer] } }, start).modal?.id, 'launch');
});

test('delivery stays in the selected environment, language and resource', async t => {
  const resourceId = 'f76fe5c9-8406-4024-95ed-2f512d4d11e7';
  const environment = API_ENV === 'test' ? 'dev' : 'prod';
  const envelope = { resourceId, environment, locale: 'ja', channel: 'default', content: { hello: true } };
  let change: object = {};
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, endpoints.prism + '/resources/' + resourceId + '/channels/default/ja.json');
    assert.equal(init.credentials, 'omit');
    return Response.json({ ...envelope, ...change });
  });
  const read = () => readHomePlacements('ja-JP', new AbortController().signal, globalThis.fetch);
  assert.deepEqual(await read(), envelope.content);
  for (change of [{ environment: 'other' }, { locale: 'en' }, { channel: 'other' }, { resourceId: 'wrong' }]) {
    assert.equal(await read(), undefined);
  }
});

test('campaign modal tracking distinguishes dismissal and pricing navigation', () => {
  assert.equal(UI_VIEW_REGISTRY.home_campaign.modal.tier, 'core');
  assert.equal(UI_CLICK_REGISTRY.home_campaign.open_pricing.navTarget, 'pricing');
  assert.equal(UI_CLICK_REGISTRY.home_campaign.dismiss.tier, 'utility');
});
