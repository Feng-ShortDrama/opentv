import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { generateImagineArtMedia, listImagineArtModels } from '../server/providers/imagineart.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('ImagineArt provider', () => {
  it('lists image and video models from the catalog', async () => {
    const seen: string[] = [];
    globalThis.fetch = (async (url: any, init: any) => {
      seen.push(String(url));
      assert.equal(init.headers.Authorization, 'Bearer test-key');
      return jsonResponse({
        status: 'success',
        data: [
          { id: 'imagineart-2.0', type: 'image', inputs: [{ name: 'prompt', required: true }, { name: 'aspect_ratio' }] },
          { id: 'imagineart-frame-1.0', type: 'video', inputs: [{ name: 'image_url', required: true }, { name: 'audio_url', required: true }, { name: 'resolution', required: true }, { name: 'prompt' }] },
          { id: 'some-audio', type: 'audio', inputs: [] },
        ],
        pagination: { has_more: false, next_cursor: null },
      });
    }) as typeof fetch;
    const models = await listImagineArtModels({ apiKey: 'test-key' });
    assert.deepEqual(models.map((m) => [m.id, m.modality, m.providerKind]), [
      ['imagineart:imagineart-2.0', 'image', 'imagineart'],
      ['imagineart:imagineart-frame-1.0', 'video', 'imagineart'],
    ]);
    assert.match(seen[0], /^https:\/\/api\.imagine\.art\/v1\/models\?limit=100$/);
  });

  it('submits an image generation, filters unknown inputs, and polls to completion', async () => {
    const calls: Array<{ url: string; body?: any }> = [];
    globalThis.fetch = (async (url: any, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ url: String(url), body });
      if (String(url).endsWith('/models?limit=100')) {
        return jsonResponse({ data: [{ id: 'imagineart-2.0', type: 'image', inputs: [{ name: 'prompt', required: true }, { name: 'aspect_ratio' }] }], pagination: { has_more: false } });
      }
      if (String(url).endsWith('/image/generate')) {
        return jsonResponse({ status: 'success', data: { id: 'gen-1', status: 'pending' } }, 202);
      }
      return jsonResponse({ status: 'success', data: { id: 'gen-1', status: 'completed', images: [{ url: 'https://cdn.example/a.png' }] } });
    }) as typeof fetch;
    await listImagineArtModels({ apiKey: 'test-key' });
    const result = await generateImagineArtMedia({
      apiKey: 'test-key', model: 'imagineart:imagineart-2.0', modality: 'image',
      prompt: 'a cat', extraParams: { aspect_ratio: '16:9', bogus: true }, pollMs: 1,
    });
    assert.deepEqual(result, { urls: ['https://cdn.example/a.png'], predictionId: 'gen-1' });
    const submit = calls.find((c) => c.url.endsWith('/image/generate'));
    assert.deepEqual(submit?.body, { model: 'imagineart-2.0', input: { prompt: 'a cat', aspect_ratio: '16:9' } });
  });

  it('keeps the reference image when no catalog schema is cached', async () => {
    const calls: Array<{ url: string; body?: any }> = [];
    globalThis.fetch = (async (url: any, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ url: String(url), body });
      if (String(url).endsWith('/image/generate')) {
        return jsonResponse({ status: 'success', data: { id: 'gen-2', status: 'pending' } }, 202);
      }
      return jsonResponse({ status: 'success', data: { id: 'gen-2', status: 'completed', images: [{ url: 'https://cdn.example/b.png' }] } });
    }) as typeof fetch;
    const result = await generateImagineArtMedia({
      apiKey: 'test-key', model: 'imagineart:partner-edit-1', modality: 'image',
      prompt: 'make it blue', image: 'https://cdn.example/ref.png', pollMs: 1,
    });
    assert.deepEqual(result.urls, ['https://cdn.example/b.png']);
    const submit = calls.find((c) => c.url.endsWith('/image/generate'));
    assert.deepEqual(submit?.body, {
      model: 'partner-edit-1',
      input: { prompt: 'make it blue', image_url: 'https://cdn.example/ref.png' },
    });
  });

  it('names missing required inputs for the avatar video model', async () => {
    globalThis.fetch = (async () => jsonResponse({
      data: [{ id: 'imagineart-frame-1.0', type: 'video', inputs: [{ name: 'image_url', required: true }, { name: 'audio_url', required: true }, { name: 'resolution', required: true }, { name: 'prompt' }] }],
      pagination: { has_more: false },
    })) as typeof fetch;
    await listImagineArtModels({ apiKey: 'test-key' });
    await assert.rejects(
      generateImagineArtMedia({ apiKey: 'test-key', model: 'imagineart-frame-1.0', modality: 'video', prompt: 'hi', pollMs: 1 }),
      /requires input\(s\): image_url, audio_url, resolution/,
    );
  });
});
