import assert from 'node:assert/strict';
import { access, copyFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { requiresPlatformResolver } from '../shared/remake-link.ts';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { LinkPreviews } from '../server/remake/link-preview.ts';
import { registerRemakeRoutes } from '../server/remake/routes.ts';
import { ProjectStore } from '../server/projects/store.ts';
import type { ProviderService } from '../server/providers/store.ts';

test('platform links share the server rule and file links do not need a resolver', () => {
  for (const host of ['b23.tv', 'www.bilibili.com', 'v.douyin.com', 'xhslink.com', 'youtu.be', 'www.tiktok.com']) {
    assert.ok(requiresPlatformResolver(new URL('https://' + host + '/watch')));
    assert.ok(!requiresPlatformResolver(new URL('https://' + host + '/video.MP4?ref=test')));
  }
  assert.ok(!requiresPlatformResolver(new URL('https://notbilibili.com/watch')));
});

test('hosted and non-desktop sessions cannot install tools and private URLs remain blocked', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'preview-api-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const hosted of [false, true]) {
    const app = new Hono();
    registerRemakeRoutes(app, { hosted, store: new ProjectStore(root), providers: {} as ProviderService });
    const post = (route: string, data: object) => app.request('/api/remake/adapt/' + route, {
      method: 'POST', headers: { host: '127.0.0.1', 'content-type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal((await post('link-tool', { confirm: true })).status, 404);
    assert.equal((await post('analyze', { videoUrl: 'https://example.org/x', previewId: 'path' })).status, 400);
    const tools = await resolveMediaBinaries();
    if (tools.ffmpeg && tools.ffprobe) {
      const res = await post('link-preview', { videoUrl: 'http://localhost/private.mp4' });
      assert.equal((await res.json()).code, 'UNSAFE_URL');
    }
  }
});

test('preview obtains a local cover and duration, never re-downloads, and consumes only the matching receipt', async t => {
  const tools = await resolveMediaBinaries();
  if (!tools.ffprobe || !tools.ffmpeg) return t.skip('FFmpeg is unavailable');
  const previews = new LinkPreviews();
  const url = 'https://example.org/night.mp4';
  let count = 0;
  let file = '';
  const preview = await previews.prepare(url, new AbortController().signal, async (_, dir) => {
    count++;
    file = path.join(dir, 'source.mp4');
    await copyFile(path.resolve('examples/short-drama-neon-rain/final.mp4'), file);
    return file;
  });
  t.after(() => previews.release(preview.id));
  assert.equal(preview.title, 'night.mp4');
  assert.match(preview.cover!, /^data:image\/jpeg;base64,/);
  assert.equal(Math.floor(preview.durationSec), 10);
  await assert.rejects(previews.consume(preview.id, url + 'x', async () => {}), { code: 'PREVIEW_EXPIRED' });
  await previews.consume(preview.id, url, async path => {
    assert.equal(path, file);
    await access(path);
  });
  await assert.rejects(access(file), { code: 'ENOENT' });
  await assert.rejects(previews.consume(preview.id, url, async () => {}), { code: 'PREVIEW_EXPIRED' });
  assert.equal(count, 1);
});
