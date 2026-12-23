import copy from '../../shared/local-video-errors.json' with { type: 'json' };
import { localFailure } from './local-diagnostics.ts';

export class LocalVideoError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(reason: keyof typeof copy, status?: number, label?: string) {
    super((label ? label + ' · ' : '') + copy[reason]['en-US']);
    const missing = reason === 'node' || reason === 'model' || reason === 'endpoint' ? reason : undefined;
    const source = reason === 'node' || reason === 'endpoint' ? 'endpoint_unsupported'
      : reason === 'model' ? 'engine_not_ready' : reason === 'response' ? 'backend_response' : reason;
    this.code = 'local_video_' + source;
    this.status = status;
    localFailure(this, source, status, missing);
  }
}

export async function submitLocalVideo(url: string, init: RequestInit, request: typeof fetch = fetch) {
  init.signal?.throwIfAborted();
  let response: Response;
  try {
    response = await request(url, init);
  } catch (error) {
    init.signal?.throwIfAborted();
    if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) throw error;
    throw new LocalVideoError('connection_failed');
  }
  if (response.ok) return response;
  const status = response.status;
  await response.body?.cancel();
  if (status === 404 || status === 405) throw new LocalVideoError('endpoint', status, new URL(url).pathname.endsWith('/prompt') ? '/prompt' : '/v1/videos');
  if (status === 503) throw new LocalVideoError('engine_not_ready', status);
  if (status === 400 || status === 422) throw new LocalVideoError('invalid_request', status);
  throw new LocalVideoError('response', status);
}

async function discover(url: string, headers: Record<string, string>, signal?: AbortSignal, request: typeof fetch = fetch) {
  const timeout = AbortSignal.timeout(3000);
  try {
    const response = await request(url, { method: 'GET', headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    return await response.json() as unknown;
  } catch {
    // fail-open: older services can accept jobs without discovery.
    signal?.throwIfAborted();
    return;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function resolveModel(ids: string[], requested: string, combo: boolean) {
  if (ids.includes(requested)) return requested;
  const variant = /^local\/minimax-h3-(fl2va|ref2va)$/i.exec(requested)?.[1]?.toLowerCase();
  if (!variant) return;
  const matches = ids.filter(id => /(?:^|[/_-])(?:minimax[-_])?h3[-_](fl2va|ref2va)(?:[._-]|$)/i.exec(id)?.[1]?.toLowerCase() === variant);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) return;
  // Some compatible servers list only a generic alias or use a default checkpoint.
  if (!combo && (!ids.length || ids.some(id => !/(?:fl2va|ref2va|h3[-_]image)/i.test(id)))) return;
  throw new LocalVideoError('model', undefined, 'MiniMax H3 ' + variant.toUpperCase());
}

export async function videoCheckpoint(v1: string, headers: Record<string, string>, model: string, signal?: AbortSignal) {
  const info = await discover(v1 + '/models', headers, signal);
  signal?.throwIfAborted();
  if (!record(info) || info.error || !Array.isArray(info.data)) return;
  const ids: string[] = [];
  for (const item of info.data) {
    if (!record(item) || typeof item.id !== 'string' || !item.id.trim()) return;
    ids.push(item.id.trim());
  }
  return resolveModel(ids, model, false);
}

function modelOptions(node: unknown, key: string) {
  if (!record(node) || !record(node.input)) return;
  const { required, optional } = node.input;
  const field = (record(required) && required[key]) || (record(optional) && optional[key]);
  if (!Array.isArray(field)) return;
  const choices = field[0] === 'COMBO' ? field[1]?.options : field[0];
  if (Array.isArray(choices) && choices.every(value => typeof value === 'string' && value.trim())) return choices as string[];
}

export async function comfyVideoPlan(base: string, headers: Record<string, string>, model: string, images: boolean, signal?: AbortSignal) {
  const info = await discover(base + '/object_info', headers, signal);
  signal?.throwIfAborted();
  const catalog = record(info) && !['error', 'detail', 'data', 'system', 'status', 'message'].some(key => key in info)
    && Object.values(info).every(record) ? info : undefined;
  const keys = Object.keys(catalog ?? {});
  const freeVideoNode = keys.find(key => /^(FreeVideoMiniMaxH3|FreeVideoGenerate|MiniMaxH3Generate)$/i.test(key));
  const saveNode = keys.includes('SaveVideo') ? 'SaveVideo' : 'VHS_VideoCombine';
  const loader = freeVideoNode ?? 'MiniMaxH3Loader';
  if (catalog) {
    const required = freeVideoNode ? [loader] : [loader, 'MiniMaxH3Sampler'];
    required.push(saveNode);
    if (images) required.push('LoadImage');
    const missing = required.filter(key => !keys.includes(key));
    if (missing.length) throw new LocalVideoError('node', undefined, missing.join(', '));
  }
  const options = modelOptions(catalog?.[loader], freeVideoNode ? 'model' : 'model_name');
  const fallback = freeVideoNode ? model : model.includes('ref2va') ? 'minimax-h3-ref2va' : 'minimax-h3-fl2va';
  return { freeVideoNode, saveNode, checkpoint: (options && resolveModel(options, model, true)) ?? fallback };
}
