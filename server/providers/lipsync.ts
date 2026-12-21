import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { syncEndpoint } from '../../shared/sync-lipsync.ts';
import type { ModelDescriptor } from '../../shared/types.ts';
import { runCommand } from '../child-processes.ts';
import { probeMedia, resolveMediaBinaries } from '../media/ffmpeg.ts';
import { publicMediaTarget, requestMedia, resolvePublicUrl } from '../remake/url-ingest.ts';
import { readBoundedResponse } from '../projects/prism-templates.ts';
import { proxyOptions } from './compatible-proxy.ts';
import { compatibleFetch } from './compatible.ts';
import type { VideoGenerationRequest } from './store.ts';
import { acceptedVideo, submitVideoOnce, videoForm, type VideoLookup, type VideoSubmissions } from './video-submission.ts';

type Options = VideoGenerationRequest & {
  providerId: string; baseUrl: string; apiKey: string; model: string; descriptor: ModelDescriptor;
};
const maxBytes = 256 * 1024 * 1024;
const ids = /^[a-zA-Z0-9_-]{1,128}$/;
const formats = {
  '.mp4': ['video/mp4', 'mov'], '.mov': ['video/quicktime', 'mov'],
  '.wav': ['audio/wav', 'wav'], '.mp3': ['audio/mpeg', 'mp3'], '.m4a': ['audio/mp4', 'mov'],
};

async function inspect(bytes: Buffer, ext: keyof typeof formats, kind: 'video' | 'audio' | 'output',
  ffmpeg: string, signal: AbortSignal) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sync-media-'));
  try {
    const file = path.join(dir, 'media' + ext);
    await writeFile(file, bytes, { signal });
    const format = formats[ext][1];
    const media = await probeMedia(file, signal, format, true);
    const duration = media.videoDurationSec ?? media.durationSec;
    if (kind === 'audio' ? !media.hasAudio || media.hasVideo : !media.hasVideo || (kind === 'output' && !media.hasAudio)) {
      throw new Error();
    }
    if (!Number.isFinite(duration) || duration <= 0 || (kind !== 'output' && duration > 3600)) throw new Error();
    // Decode both tracks at the start of a paid result. Inputs still require full decoding.
    await runCommand(ffmpeg, ['-v', 'error', '-xerror', '-abort_on', 'empty_output_stream',
      '-protocol_whitelist', 'file', '-f', format, '-i', file, '-map', kind === 'audio' ? '0:a:0' : '0:V:0',
      ...(kind === 'output' ? ['-map', '0:a:0', '-t', '2'] : []), '-f', 'null', '-'], { signal, timeout: 60_000 });
    return { duration, fps: media.fps, resolution: Math.min(media.width, media.height) + 'p' };
  } catch {
    signal.throwIfAborted();
    throw new Error('Invalid Sync ' + kind + ' file. Check the tracks, duration and encoding.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function input(form: ReturnType<typeof videoForm>, kind: 'video' | 'audio', file: Options['video'], ffmpeg: string, signal: AbortSignal) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Sync requires local project files.');
  const ext = path.extname(file).toLowerCase() as keyof typeof formats;
  const invalid = 'Use MP4/MOV video and WAV/MP3/M4A audio, up to 256 MiB per file.';
  if (!formats[ext]?.[0].startsWith(kind + '/')) throw new Error(invalid);
  const unreadable = (): never => {
    signal.throwIfAborted();
    throw new Error('Cannot read the Sync ' + kind + ' file.');
  };
  const info = await stat(file).catch(unreadable);
  if (!info.isFile() || info.size > maxBytes) throw new Error(invalid);
  const bytes = await readFile(file, { signal }).catch(unreadable);
  if (bytes.length !== info.size) throw new Error('Sync input changed. Check the files again.');
  const media = await inspect(bytes, ext, kind, ffmpeg, signal);
  form.append(kind, bytes, kind + ext, formats[ext][0]);
  return media;
}

function endpoint(base: string) {
  const url = syncEndpoint(base);
  if (!url) throw new Error('Invalid Sync endpoint.');
  return url + '/generate';
}

async function request(url: string, key: string, signal: AbortSignal, upload?: {
  body: FormData; idempotencyKey: string; rejected: () => void;
}) {
  const headers = new Headers({ 'x-api-key': key.trim() });
  if (upload) headers.set('Idempotency-Key', createHash('sha256').update(upload.idempotencyKey).digest('hex'));
  let rejection: number | undefined;
  try {
    const response = await compatibleFetch(url, {
      method: upload ? 'POST' : 'GET', headers, body: upload?.body, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(upload ? 120_000 : 30_000)]),
    });
    if (!response.ok) {
      if (upload && [400, 401, 402, 403, 413, 415, 422, 429].includes(response.status)) {
        rejection = response.status;
        upload.rejected();
      }
      await response.body?.cancel();
      throw new Error();
    }
    const job = JSON.parse((await readBoundedResponse(response, 1024 * 1024)).toString());
    if (typeof job?.id !== 'string' || !ids.test(job.id)) throw new Error();
    return job as { id: string; status?: string; model?: string; outputUrl?: unknown; error?: unknown };
  } catch {
    signal.throwIfAborted();
    if (rejection) throw new Error('Sync submission rejected (HTTP ' + rejection + ').');
    throw new Error(upload ? 'Sync submission not confirmed. Check Sync before submitting again.' : 'Could not check the Sync task.');
  }
}

export async function generateSyncVideo(opts: Options, tasks: VideoSubmissions) {
  const { descriptor, model, providerId, syncBinding, idempotencyKey, apiKey } = opts;
  if (!syncBinding || !idempotencyKey || descriptor.id !== model || descriptor.providerId !== providerId ||
      descriptor.capabilities?.maxInputVideos !== 1 || !descriptor.supportedModes?.includes('lipsync') ||
      opts.mode !== 'lipsync' || opts.image || opts.lastImage || opts.referenceImages?.length ||
      opts.generateAudio || Object.values(opts.extraParams ?? {}).some(v => v !== undefined)) {
    throw new Error('Confirm a Sync model, one source video and one voice track.');
  }
  const signal = AbortSignal.any([AbortSignal.timeout(90 * 60_000), ...(opts.signal ? [opts.signal] : [])]);
  const url = endpoint(opts.baseUrl);
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) throw new Error('Install FFmpeg for lip-sync.');
  const form = videoForm();
  form.append('model', model);
  form.append('options', JSON.stringify({ sync_mode: 'trim' }));
  const video = await input(form, 'video', opts.video, ffmpeg, signal);
  const audio = await input(form, 'audio', opts.audio, ffmpeg, signal);
  const { body, identity } = form.payload();
  const durationSec = Math.min(video.duration, audio.duration);
  let initial: Awaited<ReturnType<typeof request>> | undefined;
  const id = await submitVideoOnce(tasks, { ...opts, signal }, 'sync-lipsync', identity, async rejected => {
    signal.throwIfAborted();
    try {
      await opts.beforeDispatch?.(undefined, { syncBinding, durationSec, resolution: video.resolution });
      signal.throwIfAborted();
    } catch (error) {
      rejected();
      throw error;
    }
    initial = await request(url, apiKey, signal, { body, idempotencyKey, rejected });
    return initial.id;
  });
  return acceptedVideo(opts, tasks, 'sync-lipsync', id, signal, ctx => lookupSyncVideo(ctx, id, ffmpeg, durationSec, initial));
}

async function downloadBytes(raw: string, signal: AbortSignal) {
  if (proxyOptions) {
    const { url, host } = publicMediaTarget(raw);
    // NO_PROXY connections still require the direct path's DNS validation and pinning.
    const bypass = proxyOptions.noProxy?.split(/[,\s]+/).some(entry => {
      const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(entry.toLowerCase());
      if (!match || (match[2] && Number(match[2]) !== Number(url.port || 443))) return false;
      const name = match[1].replace(/^\[|\]$|\.$/g, '');
      const suffix = name.replace(/^\*?\./, '');
      return name === '*' || (!name.startsWith('*') && host === suffix) || host.endsWith('.' + suffix);
    });
    if (!bypass) {
      const response = await compatibleFetch(url.href, { signal, redirect: 'error' });
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error();
      }
      return readBoundedResponse(response, maxBytes);
    }
  }
  const { url, address } = await resolvePublicUrl(raw);
  const response = await requestMedia(url, address, signal);
  if (response.statusCode !== 200 || Number(response.headers['content-length']) > maxBytes) {
    response.destroy();
    throw new Error();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > maxBytes) throw new Error();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function download(raw: unknown, ffmpeg: string, duration: number | undefined, signal: AbortSignal) {
  try {
    if (typeof raw !== 'string' || !raw.startsWith('https://') || raw.includes('#')) throw new Error();
    const transfer = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
    const buffer = await downloadBytes(raw, transfer);
    const media = await inspect(buffer, '.mp4', 'output', ffmpeg, transfer);
    // Frame alignment and AAC priming can shift the end of a trimmed clip.
    const tolerance = Math.max(0.5, 2 / (media.fps || 24) + 0.05);
    if (duration && Math.abs(media.duration - duration) > tolerance) {
      console.warn('Sync output duration differs from the expected trimmed duration.');
    }
    return buffer;
  } catch {
    signal.throwIfAborted();
    throw new Error('Sync output unavailable or invalid. Check the existing task again.');
  }
}

export async function lookupSyncVideo(opts: VideoLookup, id: string, ffmpeg: string, duration?: number,
  initial?: Awaited<ReturnType<typeof request>>) {
  const { signal, apiKey } = opts;
  if (!apiKey || !ids.test(id)) throw new Error('Invalid Sync task or credentials.');
  const url = endpoint(opts.baseUrl) + '/' + id;
  for (;;) {
    signal.throwIfAborted();
    const job = initial?.status && ['COMPLETED', 'NO_OP', 'REJECTED', 'FAILED'].includes(initial.status)
      ? initial : await request(url, apiKey, signal);
    initial = undefined;
    if (job.id !== id || (job.model && job.model !== opts.model)) throw new Error('Mismatched Sync task.');
    if (job.status === 'COMPLETED' && !job.error) {
      await opts.update('succeeded');
      return download(job.outputUrl, ffmpeg, duration, signal);
    }
    if (job.status === 'FAILED' || job.status === 'REJECTED' || job.status === 'NO_OP') {
      const error = new Error(job.status === 'NO_OP' ? 'Sync NO_OP: no lip movement was synchronized.' : 'Sync generation failed or was rejected.');
      await opts.update('failed', undefined, undefined, job.status === 'NO_OP' ? error.message : undefined);
      if (opts.once) return;
      opts.onTerminalError?.(error);
      throw error;
    }
    if (job.status !== 'PENDING' && job.status !== 'PROCESSING') throw new Error('Unknown Sync task status.');
    if (opts.once) return;
    await opts.onProgress?.(job.status);
    await delay(5000, undefined, { signal });
  }
}
