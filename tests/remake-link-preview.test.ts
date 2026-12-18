import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { requiresPlatformResolver } from '../shared/remake-link.ts';
import { resolveMediaBinaries } from '../server/media/ffmpeg.ts';
import { LinkPreviews } from '../server/remake/link-preview.ts';
import { installedLinkTool, installLinkTool, linkToolTarget } from '../server/remake/link-tool.ts';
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

test('resolver installer rejects altered bytes and coalesces concurrent installs', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'link tool '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const mac = linkToolTarget('darwin', 'arm64', root)!;
  assert.ok(mac.url.endsWith('/yt-dlp_macos'));
  assert.ok(linkToolTarget('win32', 'x64', root)?.url.endsWith('/yt-dlp.exe'));
  assert.equal(linkToolTarget('linux', 'x64', root), null);
  let calls = 0;
  const get = async () => { calls++; return new Response('junk'); };
  const target = { ...mac, size: 4 };
  const first = installLinkTool(target, get);
  assert.equal(first, installLinkTool(target, get));
  await assert.rejects(first, /checksum/);
  assert.equal(calls, 1);
  assert.deepEqual(await readdir(path.dirname(mac.file)), []);
  if (process.platform === 'win32') return;
  const data = '#!/bin/sh\necho ' + path.basename(path.dirname(mac.file)) + '\n';
  const valid = { ...mac, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  await installLinkTool(valid, async () => new Response(data));
  assert.equal(await installedLinkTool(valid), valid.file);
  await writeFile(valid.file, 'x'.repeat(data.length));
  assert.equal(await installedLinkTool(valid), undefined);
});

test('hosted and non-desktop sessions cannot install tools and private URLs remain blocked', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'preview-api-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const hosted of [false, true]) {
    const app = new Hono();
    registerRemakeRoutes(app, { hosted, desktopApp: hosted, store: new ProjectStore(root), providers: {} as ProviderService });
    const post = (route: string, data: object) => app.request('/api/remake/adapt/' + route, {
      method: 'POST', headers: { host: '127.0.0.1', 'content-type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal((await post('link-tool', { confirm: true })).status, 403);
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
