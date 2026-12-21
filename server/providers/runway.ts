import { compatibleFetch } from './compatible.ts';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NodeValidationError } from '../../shared/node-validation.ts';
import { runwayModel, runwayUpscaler, runwayUrl, type UpscaleReview } from '../../shared/runway.ts';
import type { ProviderConfig } from '../../shared/types.ts';
import { probeImageBufferDimensions } from '../media/image-dimensions.ts';
import { validateProviderMediaInput } from '../media/validate-media.ts';
import type { ImageGenerationRequest } from './store.ts';

const limit = 5 * 1024 * 1024;
const tooLarge = 'Compress the image to fit the 5 MiB encoded data URI limit.';
const check = 'Review the Runway channel, scale and one source image.';
const unknownOrder = 'Submission unconfirmed. Check Runway before starting a new task.';
const hash = (values: unknown[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex');

export function runwayProvider(providers: ProviderConfig[], model?: string, providerId?: string) {
  const p = providers.find(item => item.id === 'runway');
  if (model !== runwayModel.id || providerId !== 'runway' || p?.kind !== 'runway' || !p.enabled ||
      p.baseUrl !== runwayUrl || !(p.apiKey?.trim() || p.hasApiKey)) {
    throw new NodeValidationError('Configure and enable Runway with its own API key.');
  }
  return p;
}

function mime(buffer: Buffer) {
  if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new NodeValidationError('Use a PNG, JPEG or WebP image.');
}

export async function runwayInput(provider: ProviderConfig, files: (string | Buffer)[] | undefined,
  scale = 2, signal?: AbortSignal) {
  const file = files?.[0];
  if (files?.length !== 1 || typeof file !== 'string' || !path.isAbsolute(file) ||
      !runwayModel.capabilities?.outscales?.includes(scale)) throw new NodeValidationError(check);
  if ((await stat(file)).size > limit * 3 / 4) throw new NodeValidationError(tooLarge, 'upscale_invalid_spec');
  const bytes = await readFile(file, { signal });
  const prefix = 'data:' + mime(bytes) + ';base64,';
  if (prefix.length + Math.ceil(bytes.length / 3) * 4 > limit) throw new NodeValidationError(tooLarge, 'upscale_invalid_spec');
  const dims = probeImageBufferDimensions(bytes);
  if (!dims || Math.min(dims.width, dims.height) < 300 || Math.max(dims.width, dims.height) > 8000 ||
      dims.width * dims.height * scale ** 2 > 25_300_000) {
    throw new NodeValidationError('Use 300–8000 px per side and at most 25.3 MP after scaling.', 'upscale_invalid_spec');
  }
  await validateProviderMediaInput(bytes, 'image', { signal });
  const source = createHash('sha256').update(bytes).digest('hex');
  const binding = hash([provider.name, provider.updatedAt, provider.baseUrl, source, scale]);
  return { bytes, prefix, source, review: { binding, channel: provider.name, host: new URL(runwayUrl).host,
    scale, width: dims.width * scale, height: dims.height * scale } };
}

export function runwayOrder(ids: string[], source: string, scale: number) {
  return hash([...ids, source, scale]);
}

async function request(key: string, route: string, signal?: AbortSignal, body?: string) {
  try {
    const response = await compatibleFetch(runwayUrl + route, {
      method: body ? 'POST' : 'GET', body, redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'X-Runway-Version': '2024-11-06', 'Content-Type': 'application/json' },
      signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
    });
    if (response.ok) return await response.json();
  } catch {
    signal?.throwIfAborted();
  }
  throw new Error(body ? unknownOrder : 'Check the Runway task or channel settings.');
}

export async function testRunway(baseUrl?: string, key?: string) {
  if (baseUrl !== runwayUrl || !key) throw new NodeValidationError(check);
  await request(key, '/organization');
  return [runwayModel];
}

async function taskId(directory: string, order: string, key: string, body: string, req: ImageGenerationRequest) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const receipt = path.join(directory, order);
  const valid = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
  // An empty receipt reserves the paid POST even across process restarts and ambiguous timeouts.
  try {
    await writeFile(receipt, '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const id = await readFile(receipt, 'utf8');
    if (!valid(id)) throw new Error(unknownOrder);
    return id;
  }
  try {
    req.signal?.throwIfAborted();
    if (!req.beforeDispatch) throw new NodeValidationError(check);
    await req.beforeDispatch();
  } catch (error) {
    await unlink(receipt);
    throw error;
  }
  const result = await request(key, '/image_upscale', req.signal, body);
  if (!valid(result?.id)) throw new Error(unknownOrder);
  await writeFile(receipt, result.id);
  return result.id;
}

async function download(url: unknown, expected: UpscaleReview, signal?: AbortSignal) {
  try {
    if (typeof url !== 'string' || new URL(url).protocol !== 'https:') throw new Error();
    const response = await compatibleFetch(url, { redirect: 'error', signal });
    if (!response.ok || Number(response.headers.get('content-length')) > 128 * 1024 * 1024) throw new Error();
    const buffer = Buffer.from(await response.arrayBuffer());
    const dims = probeImageBufferDimensions(buffer);
    if (dims?.width !== expected.width || dims.height !== expected.height) throw new Error();
    await validateProviderMediaInput(buffer, 'image', { signal });
    return { buffer, mimeType: mime(buffer) };
  } catch {
    signal?.throwIfAborted();
    throw new Error('Check the Runway task again to retrieve the image.');
  }
}

export async function upscale(req: ImageGenerationRequest, provider: ProviderConfig, configPath: string) {
  const expected = req.upscaleReview;
  if (!expected || !/^[a-f0-9]{64}$/.test(expected.order) || !provider.apiKey ||
      req.mode !== 'upscale' || req.resolution !== undefined || req.consistencyImagePaths?.length) throw new NodeValidationError(check);
  const { bytes, prefix, review } = await runwayInput(provider, req.referenceImages, req.outscale, req.signal);
  if (review.binding !== expected.binding) throw new NodeValidationError(check);
  const body = JSON.stringify({ model: runwayUpscaler, scaleFactor: review.scale, imageUri: prefix + bytes.toString('base64') });
  const id = await taskId(path.join(path.dirname(configPath), 'runway-orders'), expected.order, provider.apiKey, body, req);
  const signal = AbortSignal.any([AbortSignal.timeout(15 * 60_000), ...(req.signal ? [req.signal] : [])]);
  for (;;) {
    const task = await request(provider.apiKey, '/tasks/' + id, signal);
    if (task?.id === id && task.status === 'SUCCEEDED' && Array.isArray(task.output) && task.output.length === 1) {
      const output = await download(task.output[0], expected, signal);
      return { modelId: runwayModel.id, providerId: provider.id, predictionId: id, estimatedCostUsd: 0, outputs: [output] };
    }
    if (task?.id !== id || !['PENDING', 'THROTTLED', 'RUNNING'].includes(task.status)) {
      throw new Error('Check the Runway task status.');
    }
    await req.onProgress?.(task.status);
    await delay(5000, undefined, { signal });
  }
}
