import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { transcribeFile, transcriptionTarget } from '../server/providers/file-transcription.ts';
import { ProviderService } from '../server/providers/store.ts';
import { maxTranscriptionBytes, transcriptionBase, transcriptionFormat, type TranscriptionConfirmation } from '../shared/file-transcription.ts';
import type { ModelDescriptor } from '../shared/types.ts';
import { createServer } from './fixtures/server.ts';
import { makeValidPng, makeValidWav } from './fixtures/media.ts';

const providerId = 'studio';
const baseUrl = 'https://studio.example/relay/v1';
const model = 'whisper-1';
const wav = makeValidWav();
const audio = (bytes = wav) => new File([Uint8Array.from(bytes)], 'private.wav', { type: 'audio/wav' });
const signal = new AbortController().signal;
const saved = { id: providerId, name: 'Studio', kind: 'openai-compatible', baseUrl, apiKey: 'fixture' } as const;
const alias: ModelDescriptor = {
  id: 'interview', name: 'Interview', displayName: 'Interview', categories: [], providerId,
  providerKind: 'openai-compatible', modality: 'audio', costTier: 'standard',
  compatible: { source: 'manual', protocol: 'openai-transcription', declared: { protocol: 'openai-transcription' } },
};

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'otv-transcription-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = new ProviderService(path.join(root, 'config.json'));
  await service.upsertProvider({ ...saved, customModels: [alias] });
  const posts: { url: string; init: RequestInit }[] = [];
  const catalogs: string[] = [];
  const upstream = {
    rows: [{ id: model }, { id: 'tts-1' }, { id: 'random-asr' }] as unknown[],
    response: () => Response.json({ text: 'Hello!', usage: { notes: 'private' } }),
    onRead: async () => {},
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error');
    if (url.endsWith('/models')) {
      catalogs.push(url);
      await upstream.onRead();
      return Response.json({ data: upstream.rows });
    }
    posts.push({ url, init });
    return upstream.response();
  });
  async function confirm(id = model): Promise<TranscriptionConfirmation> {
    const { models, ...target } = await transcriptionTarget(service, providerId, signal);
    return { ...target, model: id, binding: models.find(m => m.id === id)!.binding, kind: 'audio', count: 1 };
  }
  return { service, root, upstream, catalogs, posts, confirm };
}

test('selected channels keep their exact prefix, file and model and dispatch once', async t => {
  const { service, upstream, catalogs, posts, confirm } = await fixture(t);
  for (const [base, prefix, id] of [
    ['https://api.openai.com/v1/', 'https://api.openai.com/v1', 'gpt-4o-mini-transcribe'],
    ['https://api.groq.com/openai/v1', 'https://api.groq.com/openai/v1', 'whisper-large-v3-turbo'],
    ['https://openrouter.ai/api/v1', 'https://openrouter.ai/api/v1', 'vendor/opaque'],
    ['https://studio.example/relay', baseUrl, alias.id],
  ]) {
    await service.upsertProvider({ ...saved, baseUrl: base });
    await service.upsertProvider({ id: providerId, customModels: [alias] });
    upstream.rows = [{ id }];
    const target = await confirm(id);
    let calls = 0;
    posts.length = 0;
    assert.equal(await transcribeFile(service, audio(), target, signal, async () => {
      assert.equal(posts.length, 0);
      calls++;
    }), 'Hello!');
    assert.equal(calls, 1);
    assert.equal(posts.length, 1);
    assert.equal(catalogs.at(-1), prefix + (base.includes('openrouter') ? '/audio/transcriptions/models' : '/models'));
    const { url, init } = posts[0];
    assert.equal(url, prefix + '/audio/transcriptions');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture');
    assert.ok(init.body instanceof FormData);
    assert.deepEqual([...init.body.keys()], ['model', 'file']);
    assert.equal(init.body.get('model'), id);
    const file = init.body.get('file') as File;
    assert.equal(file.name, 'audio.wav');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), wav);
  }
});

test('stale credentials, endpoints, models, conflicting declarations and malformed audio stop before dispatch', async t => {
  const { service, upstream, posts, confirm } = await fixture(t);
  const target = await confirm();
  assert.deepEqual((await transcriptionTarget(service, providerId, signal)).models.map(m => m.id), [model, alias.id]);
  let calls = 0;
  const submit = (change = {}, file = audio()) => transcribeFile(service, file, { ...target, ...change }, signal, async () => { calls++; });
  for (const change of [{ host: 'other.example' }, { name: 'Elsewhere' }, { kind: 'video' }, { count: 2 },
    { model: alias.id }, { model: 'tts-1' }, { binding: '' }, { providerId: 'other' }]) await assert.rejects(submit(change));
  for (const invalid of [Buffer.alloc(0), makeValidPng(), Buffer.from('not audio')]) await assert.rejects(submit({}, audio(invalid)));
  for (const rows of [[], [{ id: model, task: 'speech' }], [{ id: model }, { id: model, enabled: false }]]) {
    upstream.rows = rows;
    await assert.rejects(submit());
  }
  upstream.rows = [{ id: model }];
  upstream.onRead = async () => { await service.upsertProvider({ id: providerId, apiKey: 'rotated' }); };
  await assert.rejects(submit());
  upstream.onRead = async () => {};
  await assert.rejects(submit());
  for (const change of [{ baseUrl: baseUrl + '/other' }, { enabled: false }, { enabled: true, apiKey: '' }]) {
    await service.upsertProvider({ ...saved, ...change });
    await assert.rejects(submit());
  }
  assert.equal(calls, 0);
  assert.deepEqual(posts, []);
  for (const baseUrl of ['file:///audio', 'https://a.example?secret', 'https://a.example/#fragment', 'https://user@a.example']) {
    assert.equal(transcriptionBase({ ...saved, baseUrl, enabled: true, hasApiKey: true, updatedAt: '' }), undefined);
  }
  assert.equal(transcriptionFormat(new File(['sample'], 'voice.webm', { type: 'video/webm' })), 'webm');
  for (const [host, path] of [['api.groq.com', '/openai/v1'], ['openrouter.ai', '/api/v1']]) {
    const base = transcriptionBase({ ...saved, baseUrl: 'https://' + host, enabled: true, hasApiKey: true, updatedAt: '' });
    assert.equal(base?.pathname, path);
  }
  assert.equal(transcriptionFormat({ size: maxTranscriptionBytes + 1, name: 'long.wav' } as File), undefined);
});

test('a stale confirmation cannot even discover models at a replacement endpoint', async t => {
  const { service, catalogs, posts, confirm } = await fixture(t);
  const target = await confirm();
  await service.upsertProvider({ ...saved, baseUrl: 'https://replacement.example/v1' });
  await assert.rejects(transcribeFile(service, audio(), target, signal, async () => {}));
  assert.deepEqual(catalogs, [baseUrl + '/models']);
  assert.deepEqual(posts, []);
});

test('veto, cancellation and discovery failure prevent upload, ambiguous responses never retry', async t => {
  const { service, posts, upstream, confirm } = await fixture(t);
  const target = await confirm();
  await assert.rejects(transcribeFile(service, audio(), target, signal, async () => { throw new Error('veto'); }));
  const controller = new AbortController();
  await assert.rejects(transcribeFile(service, audio(), target, controller.signal, async () => controller.abort()));
  upstream.onRead = async () => { throw new Error('offline'); };
  await assert.rejects(transcribeFile(service, audio(), target, signal, async () => {}));
  assert.equal(posts.length, 0);
  upstream.onRead = async () => {};
  let calls = 0;
  for (const response of [
    ...[307, 404, 500, 503].map(status => () => new Response('private', { status })),
    () => { throw new DOMException('timeout', 'TimeoutError'); },
    () => Response.json({ text: 'private', error: 'failed' }), () => Response.json({ text: ' ' }),
    () => Response.json({ text: 'x'.repeat(4 * 1024 * 1024) }),
  ]) {
    upstream.response = response;
    const prior = calls;
    await assert.rejects(transcribeFile(service, audio(), target, signal, async () => { calls++; }));
    assert.equal(calls, prior + 1);
    assert.equal(posts.length, calls);
  }
});

test('guarded multipart route accepts exactly one audio file and never forwards upstream error details', async t => {
  const { root, service, upstream, posts, confirm } = await fixture(t);
  const server = await createServer({ configPath: service.configPath, projectsDir: path.join(root, 'projects'),
    templatesPath: path.join(root, 'templates.json'), enableWatcher: false });
  t.after(() => server.close());
  const target = await confirm();
  const form = new FormData();
  form.set('file', audio());
  form.set('confirmation', JSON.stringify(target));
  const route = '/api/file-transcription';
  const submit = (origin = 'http://localhost') => server.app.request(route, { method: 'POST', headers: { origin }, body: form });
  assert.equal((await submit('https://foreign.example')).status, 403);
  form.append('other', audio());
  assert.equal((await submit()).status, 400);
  form.delete('other');
  form.append('file', audio());
  assert.equal((await submit()).status, 400);
  form.set('file', audio());
  assert.equal(posts.length, 0);
  const preview = await server.app.request(route + '/models?providerId=studio');
  assert.equal(preview.status, 200);
  assert.doesNotMatch(await preview.text(), /fixture|relay|apiKey/);
  assert.deepEqual(await (await submit()).json(), { text: 'Hello!' });
  upstream.response = () => new Response('private https://example.test/?signature=value', { status: 500 });
  const failure = await submit();
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { error: 'transcription_failed' });
  assert.equal(posts.length, 2);
});
