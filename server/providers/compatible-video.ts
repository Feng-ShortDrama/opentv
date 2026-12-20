import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isArkProvider } from '../../shared/compatible-provider.ts';
import { normalizeVideoMode } from '../../shared/node-validation.ts';
import { resolveMediaBinaries, validateMp4Buffer } from '../media/ffmpeg.ts';
import { compatibleErrorDetail, compatibleFetch, compatHeaders, generateArkVideo } from './compatible.ts';
import { MissingProviderCredentialsError } from './errors.ts';
import { readErrorBody } from './error-body.ts';
import type { VideoGenerationRequest } from './store.ts';

type Options = VideoGenerationRequest & { baseUrl: string; model: string; apiKey?: string };
type Job = { id?: string; status?: string; progress?: number; error?: unknown };

function videoSize(ratio = '16:9', resolution = '720p') {
  const side = /^(480|720|1080|1440|2160)p$/i.exec(resolution)?.[1];
  const dimensions = /^(\d{1,2}):(\d{1,2})$/.exec(ratio === 'auto' ? '16:9' : ratio);
  if (!side || !dimensions || !Number(dimensions[1]) || !Number(dimensions[2])) {
    throw new Error('Unsupported compatible video size.');
  }
  const w = Number(dimensions[1]), h = Number(dimensions[2]);
  const scale = Number(side) / Math.min(w, h);
  return Math.round(w * scale / 2) * 2 + 'x' + Math.round(h * scale / 2) * 2;
}

function videoPayload(opts: Options) {
  if (normalizeVideoMode(opts.mode) !== 'text-to-video' || opts.image || opts.lastImage ||
    opts.referenceImages?.length || opts.audio || opts.video || opts.generateAudio) {
    throw new Error('Compatible video requires text-to-video without reference media or audio controls.');
  }
  if (Object.values(opts.extraParams ?? {}).some(value => value !== undefined)) {
    throw new Error('Compatible video does not support extra parameters such as seed or negative prompt.');
  }
  if (!opts.prompt.trim() || (opts.duration !== undefined && (!Number.isInteger(opts.duration) || opts.duration <= 0))) {
    throw new Error('Compatible video requires a prompt and a positive whole number of seconds.');
  }
  return {
    model: opts.model, prompt: opts.prompt,
    seconds: opts.duration === undefined ? undefined : String(opts.duration),
    size: videoSize(opts.aspectRatio, opts.resolution),
  };
}

async function readJob(response: Response, opts: Options, submission = false): Promise<Job> {
  if (!response.ok) {
    const detail = compatibleErrorDetail(await readErrorBody(response), opts.apiKey);
    if (submission && response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 409) {
      opts.onDispatchRejected?.();
    }
    throw new Error(`Compatible video failed (HTTP ${response.status}) ${detail}`);
  }
  const job = await response.json().catch(() => {
    opts.signal?.throwIfAborted();
    throw new Error('Invalid compatible video response.');
  }) as Job;
  if (!job || typeof job !== 'object') throw new Error('Invalid compatible video response.');
  if (job.error || ['failed', 'cancelled', 'canceled', 'expired'].includes(job.status ?? '')) {
    const error = new Error(`Compatible video failed. ${compatibleErrorDetail(job, opts.apiKey)}`);
    opts.onTerminalError?.(error);
    throw error;
  }
  return job;
}

async function download(url: string, apiKey: string | undefined, signal: AbortSignal) {
  // Fetch strips Authorization on cross-origin redirects to signed media URLs.
  const response = await compatibleFetch(url, {
    headers: compatHeaders(apiKey), signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  });
  if (!response.ok || !response.body) throw new Error(`Compatible video download failed (HTTP ${response.status}).`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 256 * 1024 * 1024) throw new Error('Compatible video exceeds 256 MiB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export async function generateCompatibleVideo(opts: Options & { providerId: string }, arkTasks: Map<string, Promise<string>>) {
  const ark = isArkProvider(opts.providerId, opts.baseUrl);
  if (!opts.apiKey?.trim()) {
    throw new MissingProviderCredentialsError(ark ? 'Volcengine Ark API key is missing.' : 'Compatible video API key is missing.');
  }
  await opts.onQueueState?.({ status: 'running', reason: 'direct' });
  return ark ? generateArkVideo({ ...opts, apiKey: opts.apiKey }, arkTasks) : generateOpenAIVideo(opts);
}

export async function generateOpenAIVideo(opts: Options) {
  const timeout = AbortSignal.timeout(90 * 60_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const body = JSON.stringify(videoPayload(opts));
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) throw new Error('Install FFmpeg before generating compatible videos.');
  const url = opts.baseUrl.trim().replace(/\/+$/, '') + '/videos';
  const headers = compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' });
  if (opts.idempotencyKey) headers['Idempotency-Key'] = createHash('sha256').update(opts.idempotencyKey).digest('hex');
  signal.throwIfAborted();
  await opts.beforeDispatch?.();
  let job = await readJob(await compatibleFetch(url, {
    method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  }), opts, true);
  const id = job.id;
  if (typeof id !== 'string' || !id.trim() || id === '.' || id === '..') throw new Error('Missing or invalid video job ID.');
  const statusUrl = url + '/' + encodeURIComponent(id);
  while (job.status !== 'completed') {
    if (job.status !== 'queued' && job.status !== 'in_progress') throw new Error('Unknown compatible video job status.');
    await opts.onProgress?.(job.status);
    if (typeof job.progress === 'number' && Number.isFinite(job.progress)) {
      opts.onProgressUpdate?.(Math.max(0, Math.min(99, job.progress)));
    }
    await delay(3000, undefined, { signal });
    const response = await compatibleFetch(statusUrl, {
      headers: compatHeaders(opts.apiKey), redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
    // A poll failure cannot undo a previously accepted submission.
    job = await readJob(response, opts);
    if (job.id !== undefined && job.id !== id) throw new Error('Mismatched compatible video job ID.');
  }
  const buffer = await download(statusUrl + '/content', opts.apiKey, signal);
  await validateMp4Buffer(buffer, ffmpeg, signal);
  return { predictionId: id, outputs: [{ buffer, mimeType: 'video/mp4' }] };
}
