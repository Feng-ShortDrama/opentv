import { hash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ModelDescriptor, ModelModality } from '../../shared/types.ts';

export const DEFAULT_IMAGINEART_BASE_URL = 'https://api.imagine.art/v1';

interface ImagineArtInputSpec {
  name: string;
  kind?: string;
  required?: boolean;
  values?: string[] | null;
}
interface ImagineArtModelRow { id?: string; type?: string; inputs?: ImagineArtInputSpec[] }

const CATALOG_TTL_MS = 15 * 60_000;
// Catalog + input schemas cached per connection, so a preview or a second
// instance cannot overwrite another connection's schemas. The API rejects
// unknown input fields with 400, so generation filters to these.
let cachedCatalog: {
  key: string;
  fetchedAt: number;
  models: ModelDescriptor[];
  specs: Map<string, ImagineArtInputSpec[]>;
} | null = null;
const SPECS_CACHE_LIMIT = 8;
const specsByConnection = new Map<string, { fetchedAt: number; specs: Map<string, ImagineArtInputSpec[]> }>();

function freshSpecs(key: string) {
  const entry = specsByConnection.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.fetchedAt >= CATALOG_TTL_MS) {
    specsByConnection.delete(key);
    return undefined;
  }
  return entry;
}

function rememberSpecs(key: string, specs: Map<string, ImagineArtInputSpec[]>, fetchedAt: number) {
  for (const [other, entry] of specsByConnection) {
    if (Date.now() - entry.fetchedAt >= CATALOG_TTL_MS) specsByConnection.delete(other);
  }
  specsByConnection.delete(key);
  specsByConnection.set(key, { fetchedAt, specs });
  while (specsByConnection.size > SPECS_CACHE_LIMIT) {
    const oldest = specsByConnection.keys().next().value;
    if (oldest === undefined) break;
    specsByConnection.delete(oldest);
  }
}

function headers(apiKey: string, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, 'User-Agent': 'OpenTV/1.0', ...extra };
}

function base(baseUrl?: string): string {
  return (baseUrl || DEFAULT_IMAGINEART_BASE_URL).replace(/\/$/, '');
}

function connectionKey(baseUrl: string | undefined, apiKey: string | undefined): string {
  return hash('sha256', JSON.stringify([base(baseUrl), apiKey]));
}

function requestSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`ImagineArt returned a non-JSON response (${res.status}): ${text.slice(0, 300)}`);
  }
}

export async function listImagineArtModels(options: {
  apiKey?: string;
  baseUrl?: string;
  forceRefresh?: boolean;
  preview?: boolean;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  onCatalogError?: (error: unknown) => void;
} = {}): Promise<ModelDescriptor[]> {
  if (!options.apiKey) return [];
  const fetcher = options.fetcher ?? globalThis.fetch;
  const key = connectionKey(options.baseUrl, options.apiKey);
  const cached = !options.preview && !options.forceRefresh && cachedCatalog?.key === key ? cachedCatalog : null;
  if (cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS) {
    // A schema entry evicted by the size cap is restored from the catalog.
    if (!freshSpecs(key)) rememberSpecs(key, cached.specs, cached.fetchedAt);
    return cached.models;
  }

  const models: ModelDescriptor[] = [];
  const specs = new Map<string, ImagineArtInputSpec[]>();
  try {
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const url = `${base(options.baseUrl)}/models?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const res = await fetcher(url, {
        headers: headers(options.apiKey, { Accept: 'application/json' }),
        signal: requestSignal(options.signal, 12_000),
      });
      if (!res.ok) throw new Error(`ImagineArt catalog HTTP ${res.status}`);
      const json = (await readJson(res)) as { data?: ImagineArtModelRow[]; pagination?: { has_more?: boolean; next_cursor?: string | null } };
      for (const row of Array.isArray(json?.data) ? json.data : []) {
        if (!row?.id || (row.type !== 'image' && row.type !== 'video')) continue;
        // Record every listed model, even with no inputs, so "loaded with
        // no inputs" stays distinct from "catalog not loaded".
        specs.set(row.id, Array.isArray(row.inputs) ? row.inputs : []);
        models.push({
          id: `imagineart:${row.id}`,
          name: row.id,
          displayName: row.id,
          providerId: 'imagineart',
          providerKind: 'imagineart',
          modality: row.type,
          categories: [row.type.toUpperCase()],
          costTier: 'standard',
          priceLabel: 'ImagineArt BYOK',
        });
      }
      cursor = json?.pagination?.has_more ? json.pagination.next_cursor ?? null : null;
      if (!cursor) break;
    }
  } catch (error) {
    // A failure on a later page must not look like a complete catalog.
    options.onCatalogError?.(error);
    return cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS ? cached.models : [];
  }
  // Previewing a draft connection must not write schemas other calls trust.
  if (!options.preview) {
    const fetchedAt = Date.now();
    rememberSpecs(key, specs, fetchedAt);
    cachedCatalog = { key, fetchedAt, models, specs };
  }
  return models;
}

function extractOutputs(data: any, modality: ModelModality): string[] {
  const raw = modality === 'image' ? data?.images : data?.videos;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list
    .flatMap((item) =>
      typeof item === 'string'
        ? [item]
        : item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string'
          ? [(item as { url: string }).url]
          : [],
    )
    .slice(0, 8);
}

const TERMINAL_FAILURES = ['failed', 'cancelled', 'canceled', 'error', 'expired'];
const MEDIA_FIELDS = [
  'image_url', 'image_urls', 'reference_image_urls', 'end_image_url',
  'last_image_url', 'audio_url', 'reference_audio_urls', 'video_url',
  'reference_video_urls',
];

function requireHttpsUrl(value: unknown, field: string): string {
  if (typeof value === 'string' && /^https:\/\//i.test(value.trim())) return value.trim();
  throw new Error(
    `ImagineArt ${field} needs a public https:// URL. Local files and data: URIs are not supported by its API.`,
  );
}

export interface ImagineArtMediaOptions {
  apiKey: string;
  model: string;
  modality: 'image' | 'video';
  prompt: string;
  image?: string | Buffer;
  images?: Array<string | Buffer>;
  lastImage?: string | Buffer;
  audio?: string | Buffer;
  video?: string | Buffer;
  aspectRatio?: string;
  resolution?: string;
  duration?: number;
  generateAudio?: boolean;
  extraParams?: Record<string, unknown>;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  pollMs?: number;
  fetcher?: typeof fetch;
}

function unsupportedMedia(modelId: string, field: string): Error {
  return new Error(
    `ImagineArt model "${modelId}" does not accept ${field}. Remove that input or choose a model that supports it; nothing was submitted.`,
  );
}

// Builds the exact generation input without submitting anything, so callers
// can validate reference media and required inputs before dispatch hooks or
// paid upstream nodes run. Supplied media is forwarded in full or rejected;
// it is never filtered away silently.
export async function prepareImagineArtInput(
  opts: ImagineArtMediaOptions,
): Promise<Record<string, unknown>> {
  const modelId = opts.model.startsWith('imagineart:') ? opts.model.slice('imagineart:'.length) : opts.model;
  const candidate: Record<string, unknown> = { ...opts.extraParams, prompt: opts.prompt };
  if (opts.aspectRatio !== undefined) candidate.aspect_ratio = opts.aspectRatio;
  if (opts.resolution !== undefined) candidate.resolution = opts.resolution;
  if (opts.duration !== undefined) candidate.duration = opts.duration;
  if (opts.generateAudio !== undefined) candidate.generate_audio = opts.generateAudio;
  // Reference media must never be dropped silently: the API only accepts
  // public URLs, so local paths, Buffers and data: URIs fail up front
  // instead of quietly generating (and billing) a text-only result.
  const firstImage = opts.image === undefined ? undefined : requireHttpsUrl(opts.image, 'image_url');
  const referenceImages = (opts.images ?? []).map((value) => requireHttpsUrl(value, 'image_urls'));
  const lastImage = opts.lastImage === undefined ? undefined : requireHttpsUrl(opts.lastImage, 'end_image_url');
  const audio = opts.audio === undefined ? undefined : requireHttpsUrl(opts.audio, 'audio_url');
  const video = opts.video === undefined ? undefined : requireHttpsUrl(opts.video, 'video_url');
  for (const field of ['image_url', 'end_image_url', 'last_image_url', 'audio_url', 'video_url']) {
    if (candidate[field] !== undefined) candidate[field] = requireHttpsUrl(candidate[field], field);
  }
  for (const field of ['image_urls', 'reference_image_urls', 'reference_audio_urls', 'reference_video_urls']) {
    if (candidate[field] !== undefined) {
      if (!Array.isArray(candidate[field])) throw unsupportedMedia(modelId, field);
      candidate[field] = (candidate[field] as unknown[]).map((value) => requireHttpsUrl(value, field));
    }
  }

  // Fail closed: without a loaded catalog schema the input has not really
  // been checked, so nothing may reach dispatch or submission.
  const key = connectionKey(opts.baseUrl, opts.apiKey);
  let entry = freshSpecs(key);
  if (!entry) {
    let catalogError: unknown;
    await listImagineArtModels({
      apiKey: opts.apiKey, baseUrl: opts.baseUrl, signal: opts.signal, fetcher: opts.fetcher,
      onCatalogError: (error) => { catalogError = error; },
    });
    entry = freshSpecs(key);
    if (!entry) {
      const detail = catalogError instanceof Error ? ` (${catalogError.message})` : '';
      throw new Error(
        `ImagineArt catalog could not be loaded, so model "${modelId}" inputs were not checked; nothing was submitted.${detail}`,
      );
    }
  }
  const specs = entry.specs.get(modelId);
  if (!specs) {
    throw new Error(`ImagineArt model "${modelId}" is not in the loaded catalog; nothing was submitted.`);
  }

  const allowed = new Map(specs.map((spec) => [spec.name, spec]));
  const extraMedia = MEDIA_FIELDS.filter((field) => candidate[field] !== undefined);
  for (const field of extraMedia) {
    if (!allowed.has(field)) throw unsupportedMedia(modelId, field);
  }
  const input: Record<string, unknown> = {};
  for (const field of extraMedia) input[field] = candidate[field];

  const imageListField = ['image_urls', 'reference_image_urls'].find((field) => allowed.has(field));
  // Every supplied image counts once: duplicates are removed first, and a
  // distinct extraParams.image_url is never overwritten by a reference.
  const primaryImage = firstImage ?? (input.image_url as string | undefined);
  const extraReferences = [...new Set([
    ...(firstImage && input.image_url && input.image_url !== firstImage ? [input.image_url as string] : []),
    ...referenceImages,
    ...((input.image_urls as string[] | undefined) ?? []),
    ...((input.reference_image_urls as string[] | undefined) ?? []),
  ])].filter((url) => url !== primaryImage);
  if (primaryImage || extraReferences.length) {
    if (imageListField) {
      const merged = primaryImage && !allowed.has('image_url')
        ? [primaryImage, ...extraReferences]
        : extraReferences;
      if (merged.length) input[imageListField] = merged;
      else delete input[imageListField];
      if (imageListField !== 'image_urls') delete input.image_urls;
      if (imageListField !== 'reference_image_urls') delete input.reference_image_urls;
      if (primaryImage && allowed.has('image_url')) input.image_url = primaryImage;
      else delete input.image_url;
    } else if (allowed.has('image_url')) {
      const single = [...new Set([primaryImage, ...extraReferences].filter(Boolean) as string[])];
      if (single.length > 1) throw unsupportedMedia(modelId, `${single.length} reference images`);
      if (single.length) input.image_url = single[0];
    } else {
      throw unsupportedMedia(modelId, 'reference images');
    }
  }
  if (lastImage) {
    const field = ['end_image_url', 'last_image_url'].find((name) => allowed.has(name));
    if (!field) throw unsupportedMedia(modelId, 'a last frame');
    if (input[field] && input[field] !== lastImage) throw unsupportedMedia(modelId, 'two different last frames');
    input[field] = lastImage;
  }
  if (audio) {
    if (allowed.has('audio_url')) {
      if (input.audio_url && input.audio_url !== audio) throw unsupportedMedia(modelId, 'two different audio inputs');
      input.audio_url = audio;
    } else if (allowed.has('reference_audio_urls')) {
      input.reference_audio_urls = [...new Set([audio, ...((input.reference_audio_urls as string[] | undefined) ?? [])])];
    } else throw unsupportedMedia(modelId, 'audio input');
  }
  if (video) {
    if (allowed.has('video_url')) {
      if (input.video_url && input.video_url !== video) throw unsupportedMedia(modelId, 'two different video inputs');
      input.video_url = video;
    } else if (allowed.has('reference_video_urls')) {
      input.reference_video_urls = [...new Set([video, ...((input.reference_video_urls as string[] | undefined) ?? [])])];
    } else throw unsupportedMedia(modelId, 'video input');
  }

  for (const [key, value] of Object.entries(candidate)) {
    if (MEDIA_FIELDS.includes(key)) continue;
    const spec = allowed.get(key);
    if (!spec || value === undefined) continue;
    if (spec.values?.length) {
      // Canvas values differ in case/type from the catalog enum
      // ("720p" vs "720P", duration 5 vs "5"); send the catalog's form.
      const match = spec.values.find((v) => String(v).toLowerCase() === String(value).toLowerCase());
      if (match === undefined) continue;
      input[key] = match;
    } else if (spec.kind === 'int' && typeof value !== 'number') {
      const num = Number(value);
      if (Number.isFinite(num)) input[key] = num;
    } else {
      input[key] = value;
    }
  }
  const missing = specs.filter((spec) => spec.required &&
    (input[spec.name] === undefined || input[spec.name] === '' ||
      (Array.isArray(input[spec.name]) && !(input[spec.name] as unknown[]).length)));
  if (missing.length) {
    throw new Error(`ImagineArt model "${modelId}" requires input(s): ${missing.map((spec) => spec.name).join(', ')}`);
  }
  return input;
}

export async function generateImagineArtMedia(
  opts: ImagineArtMediaOptions,
): Promise<{ urls: string[]; predictionId: string }> {
  const fetcher = opts.fetcher ?? globalThis.fetch;
  const modelId = opts.model.startsWith('imagineart:') ? opts.model.slice('imagineart:'.length) : opts.model;
  const input = await prepareImagineArtInput(opts);

  const submitRes = await fetcher(`${base(opts.baseUrl)}/${opts.modality}/generate`, {
    method: 'POST',
    headers: headers(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model: modelId, input }),
    signal: requestSignal(opts.signal, 90_000),
  });
  const submitText = await submitRes.text();
  let submitJson: { data?: any; message?: string } | null = null;
  try {
    submitJson = JSON.parse(submitText);
  } catch {
    if (!submitRes.ok) {
      throw new Error(`ImagineArt submit error (${submitRes.status}): ${submitText.slice(0, 300)}`);
    }
    throw new Error(`ImagineArt returned a non-JSON response (${submitRes.status}): ${submitText.slice(0, 300)}`);
  }
  if (!submitRes.ok) {
    throw new Error(
      `ImagineArt submit error (${submitRes.status}): ${(submitJson?.message || JSON.stringify(submitJson ?? {})).slice(0, 300)}`,
    );
  }
  let data = submitJson?.data ?? submitJson;
  const taskId = String(data?.id || '');
  if (!taskId) throw new Error('ImagineArt did not return a generation id');

  const deadline = Date.now() + (opts.timeoutMs ?? 600_000);
  while (Date.now() < deadline) {
    if (data?.status === 'completed') {
      const urls = extractOutputs(data, opts.modality);
      if (!urls.length) throw new Error('ImagineArt completed without media output');
      return { urls, predictionId: taskId };
    }
    if (TERMINAL_FAILURES.includes(String(data?.status))) {
      throw new Error(`ImagineArt generation ${data.status}`);
    }
    opts.signal?.throwIfAborted();
    await delay(opts.pollMs ?? (opts.modality === 'video' ? 5_000 : 3_000), undefined, { signal: opts.signal });
    const pollRes = await fetcher(`${base(opts.baseUrl)}/generations/${encodeURIComponent(taskId)}/status`, {
      headers: headers(opts.apiKey),
      signal: requestSignal(opts.signal, 30_000),
    });
    if (!pollRes.ok) {
      if (pollRes.status >= 500 || pollRes.status === 429) continue;
      const body = await pollRes.text();
      throw new Error(`ImagineArt poll HTTP ${pollRes.status}: ${body.slice(0, 300)}`);
    }
    const pollJson = await readJson(pollRes);
    data = pollJson?.data ?? pollJson;
  }
  throw new Error(`ImagineArt ${opts.modality} generation timed out`);
}
