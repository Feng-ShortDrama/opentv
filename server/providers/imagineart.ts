import { setTimeout as delay } from 'node:timers/promises';
import type { ModelDescriptor, ModelModality } from '../../shared/types.ts';

export const DEFAULT_IMAGINEART_BASE_URL = 'https://api.imagine.art/v1';

interface ImagineArtInputSpec { name: string; required?: boolean }
interface ImagineArtModelRow { id?: string; type?: string; inputs?: ImagineArtInputSpec[] }

// Input schemas from the last catalog fetch, keyed by model id. The API
// rejects unknown input fields with 400, so generation filters to these.
const inputSpecs = new Map<string, ImagineArtInputSpec[]>();

function headers(apiKey: string, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, 'User-Agent': 'OpenTV/1.0', ...extra };
}

function base(baseUrl?: string): string {
  return (baseUrl || DEFAULT_IMAGINEART_BASE_URL).replace(/\/$/, '');
}

export async function listImagineArtModels(options: {
  apiKey?: string;
  baseUrl?: string;
  forceRefresh?: boolean;
  preview?: boolean;
  signal?: AbortSignal;
  onCatalogError?: (error: unknown) => void;
} = {}): Promise<ModelDescriptor[]> {
  if (!options.apiKey) return [];
  const models: ModelDescriptor[] = [];
  try {
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const url = `${base(options.baseUrl)}/models?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const res = await fetch(url, {
        headers: headers(options.apiKey, { Accept: 'application/json' }),
        signal: options.signal ?? AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error(`ImagineArt catalog HTTP ${res.status}`);
      const json = (await res.json()) as { data?: ImagineArtModelRow[]; pagination?: { has_more?: boolean; next_cursor?: string | null } };
      for (const row of Array.isArray(json?.data) ? json.data : []) {
        if (!row?.id || (row.type !== 'image' && row.type !== 'video')) continue;
        if (Array.isArray(row.inputs)) inputSpecs.set(row.id, row.inputs);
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
    return models;
  } catch (error) {
    options.onCatalogError?.(error);
    return models;
  }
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

export async function generateImagineArtMedia(opts: {
  apiKey: string;
  model: string;
  modality: 'image' | 'video';
  prompt: string;
  image?: string | Buffer;
  extraParams?: Record<string, unknown>;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  pollMs?: number;
}): Promise<{ urls: string[]; predictionId: string }> {
  const modelId = opts.model.startsWith('imagineart:') ? opts.model.slice('imagineart:'.length) : opts.model;
  const candidate: Record<string, unknown> = { ...(opts.extraParams ?? {}), prompt: opts.prompt };
  if (typeof opts.image === 'string' && /^https:\/\//.test(opts.image) && candidate.image_url === undefined) {
    candidate.image_url = opts.image;
  }
  const specs = inputSpecs.get(modelId);
  let input = candidate;
  if (specs?.length) {
    const allowed = new Set(specs.map((spec) => spec.name));
    input = Object.fromEntries(Object.entries(candidate).filter(([key]) => allowed.has(key)));
    const missing = specs.filter((spec) => spec.required && (input[spec.name] === undefined || input[spec.name] === ''));
    if (missing.length) {
      throw new Error(`ImagineArt model "${modelId}" requires input(s): ${missing.map((spec) => spec.name).join(', ')}`);
    }
  } else if (modelId === 'imagineart-frame-1.0') {
    // Avatar model: a photo and a voice clip become a talking video.
    input = { prompt: opts.prompt, resolution: '720p', ...candidate };
    const missing = ['image_url', 'audio_url'].filter((key) => !input[key]);
    if (missing.length) throw new Error(`ImagineArt model "${modelId}" requires input(s): ${missing.join(', ')}`);
  } else {
    // No catalog schema cached yet (cold start): send the basics plus the
    // reference image the caller supplied, rather than dropping it silently.
    input = {
      prompt: opts.prompt,
      ...(candidate.aspect_ratio ? { aspect_ratio: candidate.aspect_ratio } : {}),
      ...(candidate.image_url ? { image_url: candidate.image_url } : {}),
    };
  }

  const submitRes = await fetch(`${base(opts.baseUrl)}/${opts.modality}/generate`, {
    method: 'POST',
    headers: headers(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model: modelId, input }),
    signal: opts.signal ?? AbortSignal.timeout(90_000),
  });
  const submitJson = (await submitRes.json().catch(() => null)) as { data?: any; message?: string } | null;
  if (!submitRes.ok) {
    throw new Error(`ImagineArt submit error (${submitRes.status}): ${submitJson?.message || JSON.stringify(submitJson ?? {})}`);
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
    if (data?.status === 'failed') throw new Error('ImagineArt generation failed');
    opts.signal?.throwIfAborted();
    await delay(opts.pollMs ?? (opts.modality === 'video' ? 5_000 : 3_000), undefined, { signal: opts.signal });
    const pollRes = await fetch(`${base(opts.baseUrl)}/generations/${encodeURIComponent(taskId)}/status`, {
      headers: headers(opts.apiKey),
      signal: opts.signal ?? AbortSignal.timeout(30_000),
    });
    if (!pollRes.ok) {
      if (pollRes.status >= 500 || pollRes.status === 429) continue;
      throw new Error(`ImagineArt poll HTTP ${pollRes.status}`);
    }
    const pollJson = (await pollRes.json()) as { data?: any };
    data = pollJson?.data ?? pollJson;
  }
  throw new Error(`ImagineArt ${opts.modality} generation timed out`);
}
