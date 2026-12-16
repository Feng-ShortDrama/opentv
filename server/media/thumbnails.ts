import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { isSafeRelativeAssetPath } from '../../shared/asset-urls.ts';
import type { ProjectStore } from '../projects/store.ts';
import { extractVideoPosterFrame } from './ffmpeg.ts';

const pending = new Map<string, Promise<Buffer>>();
const queue: Array<() => void> = [];
let running = 0;

// A viewport of distinct clips must not start a process per card.
async function generate(task: () => Promise<Buffer>) {
  if (running < 2) running++;
  else await new Promise<void>(resolve => queue.push(resolve));
  try {
    return await task();
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

function prefix(relativePath: string) {
  return '.thumb-' + hash(relativePath) + '-';
}

async function revision(source: string) {
  const info = await lstat(source, { bigint: true });
  if (!info.isFile()) throw new Error('Invalid source');
  return hash([info.size, info.mtimeNs, info.ctimeNs, info.ino].join(':'));
}

async function cacheDirectory(root: string, create: boolean) {
  const dir = path.join(root, 'assets/thumbnails');
  if (create) await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid cache directory');
  return dir;
}

export async function removeAssetThumbnails(root: string, relativePath: string) {
  try {
    const dir = await cacheDirectory(root, false);
    const start = prefix(relativePath);
    for (const name of await readdir(dir)) {
      if (name.startsWith(start)) await rm(path.join(dir, name), { force: true });
    }
  } catch {
    // Missing or read-only derived files must not block deletion of the original.
  }
}

async function cachedFrame(file: string, source: string, version: string, size: number) {
  const info = await lstat(file).catch(() => null);
  if (info?.isFile() && info.size > 0 && info.size < 4 * 1024 * 1024) return readFile(file);
  if (info && !info.isFile()) throw new Error('Invalid cache entry');
  return generate(async () => {
    const temporary = path.join(path.dirname(file), '.thumb-.tmp-' + randomUUID() + path.extname(file));
    try {
      if (await revision(source) !== version || !await extractVideoPosterFrame(source, temporary, size)) {
        throw new Error('Thumbnail unavailable');
      }
      await rename(temporary, file);
      // Deletion can race with FFmpeg. Never retain a frame for a removed source.
      if (await revision(source).catch(() => null) !== version) {
        await rm(file, { force: true });
        throw new Error('Source changed');
      }
      return await readFile(file);
    } finally {
      await rm(temporary, { force: true });
    }
  });
}

export async function assetThumbnail(store: ProjectStore, id: string, request: Request) {
  const params = new URL(request.url).searchParams;
  const relative = params.get('path') ?? '';
  const size = params.get('w') ?? '480';
  const video = /\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(relative);
  if (!isSafeRelativeAssetPath(relative) || !relative.startsWith('assets/') || /^assets\/thumbnails\//i.test(relative)
    || !(video || /\.(png|jpe?g|bmp|webp|gif|avif)$/i.test(relative)) || !['320', '480', '640'].includes(size)) {
    return new Response(null, { status: 400 });
  }

  try {
    const source = await store.resolveAssetAbsolutePath(id, relative);
    const version = await revision(source);
    const name = prefix(relative) + version + '-' + size + (video ? '.jpg' : '.png');
    // URLs are path-based and may be reused after an external edit or restore.
    const headers = { 'Cache-Control': 'private, no-cache', ETag: '"' + name + '"' };
    if (request.headers.get('if-none-match') === headers.ETag) return new Response(null, { status: 304, headers });
    const { rootDir } = await store.getProject(id);
    const file = path.join(await cacheDirectory(rootDir, true), name);
    let result = pending.get(file);
    if (!result) {
      result = cachedFrame(file, source, version, Number(size)).finally(() => pending.delete(file));
      pending.set(file, result);
    }
    return new Response(new Uint8Array(await result), {
      headers: { ...headers, 'Content-Type': video ? 'image/jpeg' : 'image/png' },
    });
  } catch {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}
