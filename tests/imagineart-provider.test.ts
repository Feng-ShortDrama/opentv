import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkflowProviderAdapter, ProviderService } from '../server/providers/store.ts';
import { evaluateCanvasNodeAvailability } from '../web/src/components/canvas/nodeModelAvailability.ts';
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
    const models = await listImagineArtModels({ apiKey: 'test-key', forceRefresh: true });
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
    await listImagineArtModels({ apiKey: 'test-key', forceRefresh: true });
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
    await listImagineArtModels({ apiKey: 'test-key', forceRefresh: true });
    await assert.rejects(
      generateImagineArtMedia({ apiKey: 'test-key', model: 'imagineart-frame-1.0', modality: 'video', prompt: 'hi', pollMs: 1 }),
      /requires input\(s\): image_url, audio_url, resolution/,
    );
  });

  it('caches the catalog, honors forceRefresh and preview, and never returns a partial page', async () => {
    let calls = 0;
    const fetcher = (async (url: any) => {
      calls += 1;
      if (String(url).includes('cursor=next')) return jsonResponse({ message: 'boom' }, 500);
      return jsonResponse({
        data: [{ id: 'imagineart-2.0', type: 'image', inputs: [{ name: 'prompt', required: true }] }],
        pagination: { has_more: true, next_cursor: 'next' },
      });
    }) as typeof fetch;
    // Page 2 fails: no partial catalog, and nothing cached from it.
    assert.deepEqual(await listImagineArtModels({ apiKey: 'cache-key', fetcher }), []);
    assert.equal(calls, 2);

    const ok = (async () => {
      calls += 1;
      return jsonResponse({
        data: [{ id: 'imagineart-2.0', type: 'image', inputs: [{ name: 'prompt', required: true }] }],
        pagination: { has_more: false },
      });
    }) as typeof fetch;
    assert.equal((await listImagineArtModels({ apiKey: 'cache-key', fetcher: ok })).length, 1);
    const afterFirst = calls;
    assert.equal((await listImagineArtModels({ apiKey: 'cache-key', fetcher: ok })).length, 1);
    assert.equal(calls, afterFirst); // TTL cache hit
    await listImagineArtModels({ apiKey: 'cache-key', fetcher: ok, forceRefresh: true });
    assert.equal(calls, afterFirst + 1);
    await listImagineArtModels({ apiKey: 'cache-key', fetcher: ok, preview: true });
    assert.equal(calls, afterFirst + 2);
  });

  it('forwards canvas parameters in catalog form and maps edit models to image_urls', async () => {
    const calls: Array<{ url: string; body?: any }> = [];
    const fetcher = (async (url: any, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ url: String(url), body });
      if (String(url).endsWith('/models?limit=100')) {
        return jsonResponse({
          data: [
            { id: 'edit-1', type: 'image', inputs: [
              { name: 'prompt', required: true },
              { name: 'image_urls', kind: 'url_list', required: true },
              { name: 'aspect_ratio', kind: 'enum', values: ['16:9', '9:16'] },
              { name: 'resolution', kind: 'enum', values: ['1K', '2K'] },
            ] },
            { id: 'vid-1', type: 'video', inputs: [
              { name: 'prompt', required: true },
              { name: 'image_url', kind: 'url' },
              { name: 'end_image_url', kind: 'url' },
              { name: 'duration', kind: 'enum', values: ['5', '10'] },
              { name: 'resolution', kind: 'enum', values: ['720P', '1080P'] },
              { name: 'generate_audio', kind: 'bool' },
            ] },
          ],
          pagination: { has_more: false },
        });
      }
      if (String(url).includes('/generate')) {
        return jsonResponse({ data: { id: 'gen-3', status: 'pending' } }, 202);
      }
      return jsonResponse({ data: { id: 'gen-3', status: 'completed', images: [{ url: 'https://cdn.example/c.png' }], videos: [{ url: 'https://cdn.example/c.mp4' }] } });
    }) as typeof fetch;
    await listImagineArtModels({ apiKey: 'canvas-key', fetcher, forceRefresh: true });
    await generateImagineArtMedia({
      apiKey: 'canvas-key', model: 'edit-1', modality: 'image', prompt: 'edit',
      image: 'https://cdn.example/ref.png', aspectRatio: '16:9', resolution: '2k', pollMs: 1, fetcher,
    });
    await generateImagineArtMedia({
      apiKey: 'canvas-key', model: 'vid-1', modality: 'video', prompt: 'move',
      image: 'https://cdn.example/first.png', lastImage: 'https://cdn.example/last.png',
      duration: 5, resolution: '720p', generateAudio: true, pollMs: 1, fetcher,
    });
    const submits = calls.filter((c) => c.url.includes('/generate'));
    assert.deepEqual(submits[0].body.input, {
      prompt: 'edit', aspect_ratio: '16:9', resolution: '2K',
      image_urls: ['https://cdn.example/ref.png'],
    });
    assert.deepEqual(submits[1].body.input, {
      prompt: 'move', resolution: '720P', duration: '5', generate_audio: true,
      image_url: 'https://cdn.example/first.png', end_image_url: 'https://cdn.example/last.png',
    });
  });

  it('rejects local reference media instead of silently dropping it', async () => {
    for (const image of ['/tmp/ref.png', 'data:image/png;base64,AAAA', Buffer.from('x')]) {
      await assert.rejects(
        generateImagineArtMedia({ apiKey: 'k', model: 'imagineart-2.0-edit', modality: 'image', prompt: 'x', image }),
        /Local files and data: URIs are not supported/,
      );
    }
  });

  it('treats cancelled and expired as terminal and truncates upstream errors', async () => {
    for (const status of ['cancelled', 'canceled', 'error', 'expired']) {
      const fetcher = (async (url: any) => String(url).includes('/generate')
        ? jsonResponse({ data: { id: 'gen-4', status: 'pending' } }, 202)
        : jsonResponse({ data: { id: 'gen-4', status } })) as typeof fetch;
      await assert.rejects(
        generateImagineArtMedia({ apiKey: 'k', model: 'imagineart-2.0', modality: 'image', prompt: 'x', pollMs: 1, fetcher }),
        new RegExp(`generation ${status}`),
      );
    }
    const fetcher = (async () => new Response('x'.repeat(1000), { status: 400 })) as typeof fetch;
    await assert.rejects(
      generateImagineArtMedia({ apiKey: 'k', model: 'imagineart-2.0', modality: 'image', prompt: 'x', fetcher }),
      (error: Error) => error.message.length < 400,
    );
    const pollFetcher = (async (url: any) => String(url).includes('/generate')
      ? jsonResponse({ data: { id: 'gen-5', status: 'pending' } }, 202)
      : new Response('<html>nope</html>', { status: 200 })) as typeof fetch;
    await assert.rejects(
      generateImagineArtMedia({ apiKey: 'k', model: 'imagineart-2.0', modality: 'image', prompt: 'x', pollMs: 1, fetcher: pollFetcher }),
      /non-JSON/,
    );
  });

  it('ProviderService reads an older config without ImagineArt and rejects text/audio up front', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opentv-imagineart-'));
    try {
      const configPath = join(root, 'config.json');
      // Config written before ImagineArt existed.
      await writeFile(configPath, JSON.stringify({ providers: [
        { id: 'fal', kind: 'fal', name: 'fal.ai', enabled: true, baseUrl: 'https://queue.fal.run' },
      ] }));
      const service = new ProviderService(configPath, null as any);
      const providers = await service.listProviders();
      const imagine = providers.find((p) => p.id === 'imagineart');
      assert.ok(imagine, 'default ImagineArt provider appears for older configs');
      assert.equal(imagine.defaultVideoModel, undefined);
      // Text/audio are rejected by preflight, before any dispatch hook runs.
      let dispatched = false;
      const beforeDispatch = async () => { dispatched = true; };
      await assert.rejects(
        service.generateAudio({ model: 'imagineart:imagineart-2.0', providerId: 'imagineart', prompt: 'hi', beforeDispatch }),
        /does not support audio/i,
      );
      assert.equal(dispatched, false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('forwards every reference, rejects unsupported media with zero POSTs, and validates before dispatch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opentv-imagineart-'));
    try {
      const configPath = join(root, 'config.json');
      await writeFile(configPath, JSON.stringify({ providers: [
        { id: 'imagineart', kind: 'imagineart', name: 'ImagineArt', enabled: true,
          baseUrl: 'https://api.imagine.art/v1', apiKey: 'svc-key' },
      ] }));
      const posts: Array<{ url: string; body: any }> = [];
      globalThis.fetch = (async (url: any, init: any) => {
        const href = String(url);
        if (href.endsWith('/models?limit=100')) {
          return jsonResponse({ data: [
            { id: 'edit-1', type: 'image', inputs: [
              { name: 'prompt', required: true }, { name: 'image_urls', kind: 'url_list', required: true }] },
            { id: 'imagineart-2.0', type: 'image', inputs: [{ name: 'prompt', required: true }] },
            { id: 'vid-1', type: 'video', inputs: [
              { name: 'prompt', required: true }, { name: 'image_url', kind: 'url' }] },
            { id: 'imagineart-frame-1.0', type: 'video', inputs: [
              { name: 'prompt' }, { name: 'image_url', required: true },
              { name: 'audio_url', required: true }, { name: 'resolution', required: true }] },
          ], pagination: { has_more: false } });
        }
        if (href.includes('/generate')) {
          posts.push({ url: href, body: JSON.parse(init.body) });
          return jsonResponse({ data: { id: 'gen-9', status: 'pending' } }, 202);
        }
        if (href.includes('/generations/')) {
          return jsonResponse({ data: { id: 'gen-9', status: 'completed',
            images: [{ url: 'https://cdn.example/out.png' }] } });
        }
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200, headers: { 'Content-Type': 'image/png' },
        });
      }) as typeof fetch;
      const service = new ProviderService(configPath, null as any);
      const refs = ['https://cdn.example/a.png', 'https://cdn.example/b.png'];
      await service.generateImage({
        model: 'imagineart:edit-1', providerId: 'imagineart', prompt: 'merge', referenceImages: refs,
      });
      assert.deepEqual(posts[0].body.input.image_urls, refs);

      // Prompt-only model with a reference, video last frame the model does
      // not accept, and the avatar model missing audio_url: all rejected
      // before the dispatch hook, with no generation POST.
      let dispatched = 0;
      const beforeDispatch = async () => { dispatched += 1; };
      await assert.rejects(service.generateImage({
        model: 'imagineart:imagineart-2.0', providerId: 'imagineart', prompt: 'x',
        referenceImages: [refs[0]], beforeDispatch,
      }), /does not accept reference images/);
      await assert.rejects(service.generateVideo({
        model: 'imagineart:vid-1', providerId: 'imagineart', prompt: 'x',
        image: refs[0], lastImage: refs[1], beforeDispatch,
      }), /does not accept a last frame/);
      await assert.rejects(service.generateVideo({
        model: 'imagineart:imagineart-frame-1.0', providerId: 'imagineart', prompt: 'x',
        image: refs[0], resolution: '720p', beforeDispatch,
      }), /requires input\(s\): audio_url/);
      assert.equal(dispatched, 0);
      assert.equal(posts.length, 1);

      // Workflow preflight rejects an ImagineArt text-to-speech node.
      const adapter = createWorkflowProviderAdapter(service);
      await assert.rejects(adapter.validateMediaBindings([{
        id: 'voice', type: 'audio', position: { x: 0, y: 0 },
        data: { label: 'Voice', nodeType: 'audio', status: 'idle',
          model: 'imagineart:imagineart-2.0', providerId: 'imagineart', mode: 'text-to-speech' },
      } as any]), /does not support audio/i);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('honors the selected ImagineArt connection regardless of provider order', () => {
    const builtIn = { id: 'imagineart', kind: 'imagineart', name: 'ImagineArt', enabled: false, hasApiKey: false };
    const custom = { id: 'custom-imagine', kind: 'imagineart', name: 'Custom ImagineArt', enabled: true, hasApiKey: true };
    const account = { id: 'opendesign-account', kind: 'opendesign-account', name: 'OpenDesign', enabled: true };
    const node = { id: 'img', type: 'image', position: { x: 0, y: 0 },
      data: { label: 'Image', nodeType: 'image', status: 'idle',
        model: 'imagineart:imagineart-2.0', providerId: 'custom-imagine', mode: 'text-to-image' } } as any;
    for (const providers of [[account, builtIn, custom], [account, custom, builtIn]]) {
      const result = evaluateCanvasNodeAvailability({
        node, models: [], providers: providers as any,
        accountStatus: { signedIn: true } as any,
        modelsLoaded: true, modelsStatus: 'ready', modelWarnings: [], isZh: false,
      });
      assert.equal(result.ready, true, result.ready ? 'ready' : result.reason);
    }
    // Selecting the disabled built-in stays blocked even when a configured
    // custom connection exists, in either order.
    const configuredBuiltIn = { ...builtIn, enabled: true, hasApiKey: true };
    const disabledCustom = { ...custom, enabled: false, hasApiKey: false };
    const selectedDisabled = { ...node, data: { ...node.data, providerId: 'custom-imagine' } };
    for (const providers of [
      [account, configuredBuiltIn, disabledCustom],
      [account, disabledCustom, configuredBuiltIn],
    ]) {
      const result = evaluateCanvasNodeAvailability({
        node: selectedDisabled, models: [], providers: providers as any,
        accountStatus: { signedIn: true } as any,
        modelsLoaded: true, modelsStatus: 'ready', modelWarnings: [], isZh: false,
      });
      assert.equal(result.ready, false);
    }
  });
});
