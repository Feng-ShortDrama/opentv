import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import pins from '../shared/local-models.json' with { type: 'json' };
import { downloadModel, modelState } from '../server/local-model-weights.ts';

const mirror = 'https://mirror.example.test';
const storage = 'https://objects.example.test/weights';

async function fixture(t: TestContext) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'model mirror-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  t.mock.property(process, 'env', { OPENTV_OPENSKYDIVE_HOME: home });
  const model = { id: 'whisper-base-global', localPath: path.join(home, 'weights') } as const;
  t.mock.property(pins[model.id], 'files', [{
    path: 'test.bin', size: 4, sha256: createHash('sha256').update('good').digest('hex'),
  }]);
  const file = path.join(model.localPath, 'test.bin');
  const run = (endpoint: string, request: typeof fetch) =>
    downloadModel(model, endpoint, new AbortController().signal, request);
  return { model, file, run };
}

test('a configured mirror can redirect to object storage and resume only with the pinned SHA-256', async t => {
  const { file, model, run } = await fixture(t);
  const calls: Array<[string, string | null]> = [];
  const download = () => run(mirror + '/hub', async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const range = headers.get('range');
    calls.push([url.origin, range]);
    assert.equal(init?.redirect, 'manual');
    assert.deepEqual([...headers.keys()], range ? ['accept-encoding', 'range'] : ['accept-encoding']);
    if (url.origin === mirror) return Response.redirect(storage);
    assert.equal(init?.credentials, 'omit');
    if (!range) return new Response('go');
    return new Response('od', { status: 206, headers: { 'Content-Range': 'bytes 2-3/4' } });
  });
  await assert.rejects(download(), /Incomplete H3 download/);
  assert.equal(await readFile(file + '.part', 'utf8'), 'go');
  await download();
  assert.deepEqual(calls, [[mirror, null], [new URL(storage).origin, null],
    [mirror, 'bytes=2-'], [new URL(storage).origin, 'bytes=2-']]);
  assert.equal(await readFile(file, 'utf8'), 'good');
  assert.equal(await modelState(model), 'verified');
  await assert.rejects(readFile(file + '.part'), { code: 'ENOENT' });

  await writeFile(file, 'old');
  await writeFile(file + '.part', 'xx');
  await assert.rejects(download(), /SHA-256 mismatch/);
  assert.equal(await readFile(file, 'utf8'), 'old');
  await assert.rejects(readFile(file + '.part'), { code: 'ENOENT' });
});

test('mirror redirects reject unsafe URLs, unrelated sites and delegation by a second host before fetching', async t => {
  const { run } = await fixture(t);
  for (const [endpoint, ...targets] of [
    [mirror, 'http://objects.example.test/file'], [mirror, 'https://user@objects.example.test/file'],
    [mirror, storage + '?download=1'], [mirror, storage + '#file'], [mirror, 'https://objects.example.test:8443/file'],
    [mirror, 'https://objects.example.test.invalid/file'], [mirror, 'https://127.0.0.1/file'],
    ['https://one.co.uk', 'https://two.co.uk/file'], ['https://one.github.io', 'https://two.github.io/file'],
    [mirror, storage, 'https://third.example.test/file'],
    [mirror, 'https://cas-bridge.xethub.hf.co/file', storage],
    ['https://huggingface.co', 'https://other.huggingface.co/file'],
    ['https://hf-mirror.com', 'https://other.hf-mirror.com/file'],
  ]) {
    let calls = 0;
    await assert.rejects(run(endpoint, async () => Response.redirect(targets[calls++])), /Untrusted H3 download origin/);
    assert.equal(calls, targets.length, targets.at(-1));
  }
});

test('the mirror redirect limit still permits five hops and rejects a sixth', async t => {
  const { run, file } = await fixture(t);
  let calls = 0;
  await assert.rejects(run(mirror, async () => Response.redirect(storage + ++calls)), /Too many H3 redirects/);
  assert.equal(calls, 6);
  calls = 0;
  await run(mirror, async () => ++calls === 6 ? new Response('good') : Response.redirect(storage + calls));
  assert.equal(await readFile(file, 'utf8'), 'good');
});

test('invalid mirror endpoints are rejected before any request', async t => {
  const { run } = await fixture(t);
  let calls = 0;
  for (const endpoint of ['http://mirror.example.test', 'https://user@mirror.example.test', mirror + '?q=1', mirror + '#x']) {
    await assert.rejects(run(endpoint, async () => {
      calls++;
      return new Response('good');
    }), /Untrusted H3 download origin/);
  }
  assert.equal(calls, 0);
});

test('the built-in Hub keeps its signed CDN redirects', async t => {
  const { file, run } = await fixture(t);
  const cdn = 'https://cas-bridge.xethub.hf.co/file?Expires=123';
  await run('https://huggingface.co', async input =>
    String(input) === cdn ? new Response('good') : Response.redirect(cdn));
  assert.equal(await readFile(file, 'utf8'), 'good');
});
