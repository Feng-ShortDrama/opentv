import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goPricing } from '../server/go-pricing.ts';

test('catalog failures back off with empty or stale rows and recover after a minute', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const catalog = ['video', 'audio', 'image', '3d', 'llm'].map(type =>
    `<article class="model-row" data-card-href="/models/${type}" data-name="${type}" data-type="${type}" data-provider-name="mock">
      <span class="price-plain">$1</span><div class="model-row-meta">$1/M in·$2/M out</div></article>`
  ).join('');
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) throw new Error('offline');
    return new Response(calls === 3 ? 'invalid catalog' : catalog);
  });
  assert.deepEqual(await goPricing(), []);
  now += 59_999;
  assert.deepEqual(await goPricing(), []);
  assert.equal(calls, 1);
  now++;
  const [rows, concurrent] = await Promise.all([goPricing(), goPricing()]);
  assert.equal(rows.length, 5);
  assert.equal(rows, concurrent);
  assert.equal(calls, 2);
  now += 3_600_000;
  assert.equal(await goPricing(), rows);
  now += 59_999;
  assert.equal(await goPricing(), rows);
  assert.equal(calls, 3);
  now++;
  assert.notEqual(await goPricing(), rows);
  assert.equal(calls, 4);
});
