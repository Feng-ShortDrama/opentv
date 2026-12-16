import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';
import { renameWithRetry } from '../rename-with-retry.ts';

export interface H3Artifact {
  size: number;
  sha256: string;
  url: string;
}

const hosts = new Set([
  'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com',
  'huggingface.co', 'hf-mirror.com', 'cdn-lfs.huggingface.co', 'cdn-lfs.hf.co',
  'us.aws.cdn.hf.co', 'eu.aws.cdn.hf.co', 'cdn-lfs-us-1.hf.co', 'cas-bridge.xethub.hf.co', 'cas-bridge-direct.xethub.hf.co',
]);

async function request(url: URL, offset: number, signal: AbortSignal) {
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !hosts.has(url.hostname)) {
      throw new Error('Untrusted H3 download origin');
    }
    const response = await fetch(url, {
      signal, redirect: 'manual',
      headers: { 'Accept-Encoding': 'identity', ...(offset ? { Range: `bytes=${offset}-` } : {}) },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) throw new Error('Missing H3 redirect location');
    url = new URL(location, url);
  }
  throw new Error('Too many H3 redirects');
}

export async function regularFile(file: string) {
  const info = await lstat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
    return undefined;
  });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Unsafe H3 file');
  return info;
}

export async function matchesArtifact(file: string, artifact: Pick<H3Artifact, 'size' | 'sha256'>, signal: AbortSignal) {
  const before = await regularFile(file);
  if (before?.size !== artifact.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal, highWaterMark: 1024 * 1024 })) hash.update(chunk);
  const after = await regularFile(file);
  return before.ino === after?.ino && before.ctimeMs === after.ctimeMs && hash.digest('hex') === artifact.sha256;
}

// Caller holds the installation lock. Keep incomplete bytes on abort/network
// errors, and keep the previous version until its replacement passes all checks.
export async function downloadH3Artifact(
  file: string, artifact: H3Artifact, signal: AbortSignal,
  progress: (bytes: number) => void, verifySignature?: (file: string, signal: AbortSignal) => Promise<void>,
) {
  signal.throwIfAborted();
  if (await matchesArtifact(file, artifact, signal)) {
    await verifySignature?.(file, signal);
    progress(artifact.size);
    return;
  }
  // Windows chooses a trust provider based on the filename extension.
  const partial = file + (verifySignature ? '.part.exe' : '.part');
  let offset = (await regularFile(partial))?.size ?? 0;
  if (offset > artifact.size) {
    await rm(partial);
    offset = 0;
  }
  if (offset < artifact.size) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new Error('H3 download stalled')), 60_000);
    const transfer = AbortSignal.any([signal, timeout.signal]);
    try {
      const response = await request(new URL(artifact.url), offset, transfer);
      try {
        if (response.status === 200) offset = 0;
        else if (response.status !== 206 || !offset ||
          response.headers.get('content-range') !== `bytes ${offset}-${artifact.size - 1}/${artifact.size}`) {
          throw new Error(`Unexpected H3 download response (HTTP ${response.status})`);
        }
        const length = response.headers.get('content-length');
        if (!response.body || (length !== null && Number(length) !== artifact.size - offset)) {
          throw new Error('Incorrect H3 content length');
        }
        const handle = await open(partial, offset ? 'a' : 'w', 0o600);
        try {
          for await (const chunk of response.body) {
            timer.refresh();
            transfer.throwIfAborted();
            if (offset + chunk.length > artifact.size) throw new Error('Oversized H3 download');
            await handle.writeFile(chunk);
            offset += chunk.length;
            progress(offset);
          }
        } finally {
          await handle.close();
        }
      } finally {
        await response.body?.cancel().catch(() => undefined);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (offset !== artifact.size) throw new Error('Incomplete H3 download. Retry to resume.');
  if (!(await matchesArtifact(partial, artifact, signal))) {
    await rm(partial, { force: true });
    throw new Error('H3 SHA-256 mismatch. Retry to download a fresh copy.');
  }
  await verifySignature?.(partial, signal);
  await renameWithRetry(partial, file, { assertLocked: () => signal.throwIfAborted() });
}
