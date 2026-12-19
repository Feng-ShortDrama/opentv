import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateCompatibleImage } from '../server/providers/compatible.ts';

test('GPT Image 2.6 sends a size for fixed canvas ratios on compatible endpoints', async t => {
  const baseUrl = 'https://images.example.invalid/v1';
  const requests: Array<{ model: string; size?: string }> = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, baseUrl + '/images/generations');
    requests.push(JSON.parse(String(options.body)));
    return Response.json({ data: [{ b64_json: 'cG5n' }] });
  });

  const cases = [
    { model: 'gpt-image-2.6', aspectRatio: '9:16', resolution: '1K', size: '720x1280' },
    { model: 'gpt-image-2.6', aspectRatio: '16:9', resolution: '1K', size: '1280x720' },
    { model: 'gpt-image-2.6', aspectRatio: '1:1', resolution: '1K', size: '1024x1024' },
    { model: 'gpt-image-2.6', aspectRatio: '16:9', resolution: '2K', size: '2816x1584' },
    { model: 'gpt-image-2.6', aspectRatio: 'auto', resolution: '1K' },
    { model: 'gpt-image-1', aspectRatio: '9:16', resolution: '1K' },
  ];
  for (const { size, ...request } of cases) {
    await generateCompatibleImage({ ...request, baseUrl, providerId: 'offline', prompt: 'portrait' });
    assert.equal(requests.at(-1)?.size, size);
  }
  assert.equal(requests.length, cases.length);
});
