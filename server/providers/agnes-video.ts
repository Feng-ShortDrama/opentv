import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { agnesVideoFeatures } from '../../shared/compatible-provider.ts';
import { canonicalizeVideoMode } from '../../shared/model-capabilities.ts';
import { resolveMediaBinaries, validateMp4Buffer } from '../media/ffmpeg.ts';
import { readBoundedResponse } from '../projects/prism-templates.ts';
import { compatHeaders, compatibleFetch, rememberCompatibleTask } from './compatible.ts';
import type { VideoGenerationRequest } from './store.ts';

type Options = VideoGenerationRequest & { baseUrl: string; apiKey: string; model: string };
type Job = { video_id?: string; status?: string; progress?: number; url?: string };

function videoPayload(opts: Options) {
  const caps = agnesVideoFeatures(opts.baseUrl, opts.model)?.capabilities;
  if (!caps) throw new Error('Unsupported Agnes video endpoint or model.');
  if (!opts.prompt.trim() || (opts.mode && canonicalizeVideoMode(opts.mode) !== 'text-to-video') ||
      opts.image || opts.lastImage || opts.referenceImages?.length || opts.audio || opts.video || opts.generateAudio) {
    throw new Error('Agnes requires a text-to-video prompt without media inputs or audio controls.');
  }
  const seconds = opts.duration ?? caps.defaultDuration;
  const size = (opts.resolution ?? caps.resolutions[0]).toUpperCase();
  const ratio = !opts.aspectRatio || opts.aspectRatio === 'auto' ? '16:9' : opts.aspectRatio;
  const square = opts.model === 'agnes-video-2.5' && size === '1K' && ratio === '1:1';
  if (!caps.durations.includes(seconds) || (!square && !caps.resolutions.some(r => r.toUpperCase() === size)) ||
      !caps.aspectRatios.includes(ratio)) {
    throw new Error('Unsupported Agnes video duration, resolution or aspect ratio.');
  }
  const seed = opts.extraParams?.seed;
  if ((seed !== undefined && !Number.isSafeInteger(seed)) ||
      Object.entries(opts.extraParams ?? {}).some(([key, value]) => key !== 'seed' && value !== undefined)) {
    throw new Error('Agnes video only accepts an integer seed as an extra parameter.');
  }
  return { model: opts.model, prompt: opts.prompt, mode: 'text', seconds: String(seconds), size, aspect_ratio: ratio, seed };
}

function interrupted(error: unknown, timeout: AbortSignal) {
  return timeout.aborted || (error instanceof TypeError && !!error.cause);
}

async function readJob(response: Response, signal: AbortSignal, lookupTimeout?: AbortSignal): Promise<Job | undefined> {
  let job: Job;
  try {
    job = await response.json();
  } catch (error) {
    signal.throwIfAborted();
    if (lookupTimeout && interrupted(error, lookupTimeout)) return undefined;
    throw new Error('Invalid Agnes video response.');
  }
  if (!job || typeof job !== 'object') throw new Error('Invalid Agnes video response.');
  return job;
}

async function poll(opts: Options, id: string, signal: AbortSignal) {
  const url = new URL('/agnesapi', opts.baseUrl);
  url.searchParams.set('video_id', id);
  url.searchParams.set('model_name', opts.model);
  const preview = opts.model === 'agnes-video-3.0-preview';
  const interval = preview ? 10_000 : 2_000;
  let wait = 0;
  for (;;) {
    if (wait) await delay(wait, undefined, { signal });
    const timeout = AbortSignal.timeout(180_000);
    const response = await compatibleFetch(url.href, {
      headers: compatHeaders(opts.apiKey), redirect: 'error', signal: AbortSignal.any([signal, timeout]),
    }).catch(error => {
      signal.throwIfAborted();
      if (!interrupted(error, timeout)) throw error;
      return null;
    });
    // Only retry retrieval. A second POST could start a second paid job.
    if (response && !response.ok) {
      if (response.status !== 408 && response.status !== 429 && response.status < 500) {
        throw new Error(`Agnes video lookup failed (HTTP ${response.status}).`);
      }
      await response.body?.cancel();
    }
    const job = response?.ok ? await readJob(response, signal, timeout) : undefined;
    if (!job) {
      const retrySeconds = Number(response?.headers.get('retry-after'));
      wait = Math.min(60_000, Math.max(interval, wait * 2, Number.isFinite(retrySeconds) ? retrySeconds * 1000 : 0));
      continue;
    }
    if (job.video_id !== undefined && job.video_id !== id) throw new Error('Mismatched Agnes video ID.');
    if (job.status === 'completed') return job.url;
    if (job.status === 'failed') {
      const error = new Error('Agnes video generation failed.');
      opts.onTerminalError?.(error);
      throw error;
    }
    if (job.status !== 'queued' && job.status !== 'in_progress' && !(preview && job.status === 'pending')) {
      throw new Error('Unknown Agnes video status.');
    }
    await opts.onProgress?.(job.status);
    if (typeof job.progress === 'number' && Number.isFinite(job.progress)) {
      opts.onProgressUpdate?.(Math.max(0, Math.min(99, job.progress)));
    }
    wait = interval;
  }
}

export async function generateAgnesVideo(opts: Options, accepted: Map<string, Promise<string>>) {
  const payload = videoPayload(opts);
  const signal = AbortSignal.any([AbortSignal.timeout(60 * 60_000), ...(opts.signal ? [opts.signal] : [])]);
  signal.throwIfAborted();
  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) throw new Error('Install FFmpeg before generating Agnes videos.');
  const submit = async () => {
    const response = await compatibleFetch(new URL('/v1/videos', opts.baseUrl).href, {
      method: 'POST', redirect: 'error', headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload), signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
    });
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 && ![408, 409].includes(response.status)) opts.onDispatchRejected?.();
      throw new Error(`Agnes video submission failed (HTTP ${response.status}).`);
    }
    const id = (await readJob(response, signal))?.video_id;
    if (typeof id !== 'string' || !id.trim()) throw new Error('Agnes did not return a video_id.');
    return id;
  };
  const key = opts.idempotencyKey && createHash('sha256')
    .update(JSON.stringify([opts.baseUrl, opts.apiKey, opts.idempotencyKey, payload])).digest('hex');
  signal.throwIfAborted();
  await opts.beforeDispatch?.();
  signal.throwIfAborted();
  if (key && !accepted.has(key)) rememberCompatibleTask(accepted, key, submit());
  const id = await (key ? accepted.get(key)! : submit());
  const url = URL.parse(await poll(opts, id, signal) ?? '');
  if (!url || url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid Agnes video URL.');
  // Keep the API key off the signed download URL.
  const response = await compatibleFetch(url.href, {
    redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
  });
  if (!response.ok) throw new Error(`Agnes video download failed (HTTP ${response.status}).`);
  const buffer = await readBoundedResponse(response, 256 * 1024 * 1024);
  await validateMp4Buffer(buffer, ffmpeg, signal);
  return { predictionId: id, outputs: [{ buffer, mimeType: 'video/mp4' }] };
}
