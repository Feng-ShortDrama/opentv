import { createHash, randomUUID } from 'node:crypto';
import { readErrorBody } from './error-body.ts';
import type { ModelDescriptor } from '../../shared/types.ts';
import type { AtlasTextResponse, ChatMessage, ChatToolCall, ChatToolDefinition } from './atlascloud.ts';
import { downloadMediaOutput } from './atlascloud.ts';

function cleanBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('OpenAI-compatible baseUrl is required');
  return trimmed;
}

function compatHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'OpenTV/1.0',
    ...extra,
  };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

export async function testCompatibleConnection(opts: {
  baseUrl: string;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; message: string; modelCount?: number; latencyMs: number }> {
  const startedAt = Date.now();
  try {
    const baseUrl = cleanBaseUrl(opts.baseUrl);
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
      signal: opts.signal ?? AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        message: `Endpoint returned HTTP ${res.status}`,
        latencyMs: Date.now() - startedAt,
      };
    }
    const json = (await res.json().catch(() => null)) as { data?: unknown[] } | null;
    const count = Array.isArray(json?.data) ? json.data.length : undefined;
    return {
      ok: true,
      message: count !== undefined ? `Connected (${count} models listed)` : 'Connected to OpenAI-compatible endpoint',
      ...(count !== undefined ? { modelCount: count } : {}),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - startedAt,
    };
  }
}

export async function listCompatibleModels(opts: {
  providerId: string;
  baseUrl: string;
  apiKey?: string;
  customModels?: ModelDescriptor[];
  signal?: AbortSignal;
}): Promise<ModelDescriptor[]> {
  const results = new Map<string, ModelDescriptor>();
  for (const custom of opts.customModels ?? []) {
    results.set(custom.id, {
      ...custom,
      providerId: opts.providerId,
      providerKind: 'openai-compatible',
    });
  }

  try {
    const baseUrl = cleanBaseUrl(opts.baseUrl);
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: compatHeaders(opts.apiKey, { Accept: 'application/json' }),
      signal: opts.signal ?? AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [...results.values()];
    const json = (await res.json().catch(() => null)) as { data?: Array<{ id?: string; owned_by?: string }> } | null;
    const rows = Array.isArray(json?.data) ? json.data : [];
    for (const row of rows) {
      const id = typeof row?.id === 'string' ? row.id.trim() : '';
      if (!id || results.has(id)) continue;
      const lower = id.toLowerCase();
      const modality = /tts|speech|whisper|audio/.test(lower)
        ? 'audio'
        : /dall-e|image|flux|sdxl|gpt-image/.test(lower)
          ? 'image'
          : 'text';
      results.set(id, {
        id,
        name: id,
        displayName: id,
        providerId: opts.providerId,
        providerKind: 'openai-compatible',
        modality,
        categories: [modality === 'audio' ? 'TEXT-TO-SPEECH' : modality === 'image' ? 'TEXT-TO-IMAGE' : 'LLM'],
        costTier: 'standard',
      });
    }
  } catch {
    /* keep customModels */
  }
  return [...results.values()];
}

export interface CompatibleTextOptions {
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  conversationKey?: string;
  model: string;
  messages: ChatMessage[];
  tools?: ChatToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  responseFormat?: { type: 'json_object' | 'text' };
  onDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
  redirect?: RequestRedirect;
  httpError?: (status: number | undefined, body: unknown) => Error;
}

function parseCompatibleUsage(raw: unknown): AtlasTextResponse['usage'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v.trim());
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return undefined;
  };
  const promptTokens = num(u.prompt_tokens) ?? num(u.input_tokens);
  const completionTokens = num(u.completion_tokens) ?? num(u.output_tokens);
  const totalTokens =
    num(u.total_tokens) ??
    (promptTokens !== undefined || completionTokens !== undefined
      ? (promptTokens ?? 0) + (completionTokens ?? 0)
      : undefined);
  const costUsd = num(u.cost_usd) ?? num(u.costUsd) ?? num(u.total_cost) ?? num(u.cost);
  if (
    promptTokens === undefined &&
    completionTokens === undefined &&
    totalTokens === undefined &&
    costUsd === undefined
  ) {
    return undefined;
  }
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
}

export async function generateCompatibleText(opts: CompatibleTextOptions): Promise<AtlasTextResponse> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const useStream = Boolean(opts.stream || opts.onDelta);
  const url = new URL(`${baseUrl}/chat/completions`);
  const isOpenCodeGo = url.href === 'https://opencode.ai/inference/go/openai/v1/chat/completions';
  const headers = new Headers(compatHeaders(opts.apiKey, {
    'Content-Type': 'application/json',
    ...opts.headers,
  }));
  if (isOpenCodeGo) {
    const sessionId = opts.conversationKey
      ? createHash('sha256').update(opts.conversationKey).digest('hex')
      : randomUUID();
    headers.set('x-opencode-session', sessionId);
  } else {
    headers.delete('x-opencode-session');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: useStream,
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(opts.maxTokens !== undefined ? { max_tokens: opts.maxTokens } : {}),
      ...(opts.responseFormat ? { response_format: opts.responseFormat } : {}),
      ...(opts.tools?.length ? { tools: opts.tools, tool_choice: 'auto' } : {}),
    }),
    redirect: isOpenCodeGo ? 'error' : opts.redirect,
    signal: opts.signal ?? AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    if (opts.httpError) throw opts.httpError(response.status, await readErrorBody(response));
    const errText = await response.text().catch(() => '');
    throw new Error(`Compatible chat failed (HTTP ${response.status}): ${errText.slice(0, 400)}`);
  }

  if (!useStream) {
    const json = (await response.json()) as any;
    if (json?.error != null && opts.httpError) throw opts.httpError(undefined, json);
    const choice = json?.choices?.[0];
    const usage = parseCompatibleUsage(json?.usage);
    return {
      content: choice?.message?.content ?? '',
      toolCalls: Array.isArray(choice?.message?.tool_calls) ? choice.message.tool_calls : [],
      finishReason: choice?.finish_reason,
      ...(usage ? { usage } : {}),
    };
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Compatible chat stream has no body');
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finishReason: string | undefined;
  let usage: AtlasTextResponse['usage'] | undefined;
  const toolMap = new Map<number, ChatToolCall>();

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    if (done && buffer) buffer += '\n';
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line || !line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (raw === '[DONE]') continue;
      let chunk: any;
      try {
        chunk = JSON.parse(raw);
      } catch {
        continue;
      }
      if (chunk?.error != null && opts.httpError) {
        void reader.cancel().catch(() => {});
        throw opts.httpError(undefined, chunk);
      }
      const chunkUsage = parseCompatibleUsage(chunk?.usage);
      if (chunkUsage) usage = chunkUsage;
      const choice = chunk?.choices?.[0];
      if (!choice) continue;
      if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
      const delta = choice.delta;
      if (!delta) continue;
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        await opts.onDelta?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === 'number' ? tc.index : 0;
          const existing = toolMap.get(idx) ?? {
            id: tc.id || `call_${idx}`,
            type: 'function' as const,
            function: { name: '', arguments: '' },
          };
          if (typeof tc.id === 'string' && tc.id) existing.id = tc.id;
          if (typeof tc.function?.name === 'string') existing.function.name += tc.function.name;
          if (typeof tc.function?.arguments === 'string') existing.function.arguments += tc.function.arguments;
          toolMap.set(idx, existing);
        }
      }
    }
    if (done) break;
  }

  return {
    content,
    toolCalls: [...toolMap.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
    finishReason,
    ...(usage ? { usage } : {}),
  };
}

export async function generateCompatibleImage(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  prompt: string;
  size?: string;
  n?: number;
  signal?: AbortSignal;
}): Promise<Array<{ buffer: Buffer; mimeType: string }>> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const res = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: opts.model,
      prompt: opts.prompt,
      ...(opts.size ? { size: opts.size } : {}),
      ...(opts.n ? { n: opts.n } : {}),
    }),
    signal: opts.signal ?? AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Compatible image failed (HTTP ${res.status}): ${errText.slice(0, 400)}`);
  }
  const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const items = Array.isArray(json?.data) ? json.data : [];
  if (!items.length) throw new Error('Compatible endpoint returned no images');

  const out: Array<{ buffer: Buffer; mimeType: string }> = [];
  for (const item of items.slice(0, 4)) {
    if (typeof item.b64_json === 'string') {
      out.push({ buffer: Buffer.from(item.b64_json, 'base64'), mimeType: 'image/png' });
    } else if (typeof item.url === 'string') {
      const downloaded = await downloadMediaOutput(item.url, { signal: opts.signal });
      out.push({ buffer: downloaded.buffer, mimeType: downloaded.mimeType });
    }
  }
  return out;
}

export async function generateCompatibleSpeech(opts: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  input: string;
  voice?: string;
  responseFormat?: string;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  const baseUrl = cleanBaseUrl(opts.baseUrl);
  const voice = opts.voice?.trim() || 'alloy';
  const format = opts.responseFormat?.trim() || 'mp3';
  const res = await fetch(`${baseUrl}/audio/speech`, {
    method: 'POST',
    headers: compatHeaders(opts.apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      model: opts.model,
      input: opts.input,
      voice,
      response_format: format,
    }),
    signal: opts.signal ?? AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Compatible TTS failed (HTTP ${res.status}): ${errText.slice(0, 400)}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() || (format === 'wav' ? 'audio/wav' : 'audio/mpeg');
  return { buffer, mimeType };
}
