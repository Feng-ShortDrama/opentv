import { compatibleMediaFallback, isArkVideoModel } from '../../shared/compatible-provider.ts';
import { missingAccountModelMessage } from '../../shared/account-models.ts';
import { defaultAgentId, normalizeAgentId } from '../../shared/agent-selection.ts';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeEstimatedCostUsd,
  CURATED_MODELS,
  DEFAULT_MODEL_BY_MODALITY,
  estimateModelGenerationCostUsd,
  findCuratedModel,
  resolveModelAlias,
} from '../../shared/model-presets.ts';
import { isModelAvailable, matchOpenDesignModel } from '../../shared/model-capabilities.ts';
import { normalizeVideoMode } from '../../shared/node-validation.ts';
import type {
  AccountStatus,
  ModelCatalogWarning,
  ModelDescriptor,
  ModelModality,
  ProviderConfig,
  ProviderKind,
  UserSettingsConfig,
} from '../../shared/types.ts';
import {
  DEFAULT_ATLASCLOUD_BASE_URL,
  downloadMediaOutput,
  fetchAtlasCloudModels,
  generateAtlasAudio,
  generateAtlasImage,
  generateAtlasText,
  generateAtlasVideo,
  testAtlasCloudConnection,
  type AtlasTextResponse,
  type ChatMessage,
  type ChatToolDefinition,
} from './atlascloud.ts';
import {
  generateArkVideo,
  generateCompatibleImage,
  generateCompatibleSpeech,
  generateCompatibleText,
  listCompatibleModels,
  testCompatibleConnection,
} from './compatible.ts';
import { MissingProviderCredentialsError } from './errors.ts';
import { DEFAULT_FAL_QUEUE_URL, generateFalMedia, listFalModels } from './fal.ts';
import {
  DEFAULT_LOCAL_H3_URL,
  detectLocalVideoEngine,
  generateLocalImage,
  generateLocalVideo,
  listLocalVideoModels,
  testLocalVideoConnection,
} from './local-video.ts';
import {
  clearOpenDesignCaches,
  generateOpenDesignAudio,
  generateOpenDesignImage,
  generateOpenDesignText,
  generateOpenDesignVideo,
  getAccountBalanceUsd as getOpenDesignAccountBalanceUsd,
  getAccountStatus as getOpenDesignAccountStatus,
  getAgentLinkProfile as getOpenDesignAgentLinkProfile,
  listOpenDesignModelsWithWarnings,
  listOpenDesignTextModels,
  logoutOpenDesign,
  startLogin as startOpenDesignLogin,
  type GetAccountStatusOptions,
  type StartLoginOptions,
} from './opendesign.ts';
import { DEFAULT_WAVESPEED_BASE_URL, generateWaveSpeedMedia, listWaveSpeedModels } from './wavespeed.ts';

export interface CustomAgentConfig {
  id: string;
  label: string;
  bin: string;
  argsTemplate?: string[];
  models?: string[];
  supportsMcp?: boolean;
  description?: string;
}

export interface OpenTvConfigFile {
  providers?: ProviderConfig[];
  customAgents?: CustomAgentConfig[];
  settings?: UserSettingsConfig;
  openDesignWorkspaceByUser?: Record<string, string>;
  [key: string]: unknown;
}

export interface TextGenerationRequest {
  beforeDispatch?: () => Promise<void>;
  model?: string;
  providerId?: string;
  conversationKey?: string;
  messages: ChatMessage[];
  tools?: ChatToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  responseFormat?: { type: 'json_object' | 'text' };
  onDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface TextGenerationResult extends AtlasTextResponse {
  modelId: string;
  providerId: string;
  estimatedCostUsd: number;
}

export interface ImageGenerationRequest {
  beforeDispatch?: () => Promise<void>;
  requiredProviderId?: string;
  model?: string;
  providerId?: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  resolution?: string;
  referenceImages?: Array<string | Buffer>;
  extraParams?: Record<string, unknown>;
  saveToPath?: string;
  idempotencyKey?: string;
  onProgress?: (status: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface VideoGenerationRequest {
  beforeDispatch?: () => Promise<void>;
  requiredProviderId?: string;
  model?: string;
  mode?: string;
  providerId?: string;
  prompt: string;
  image?: string | Buffer;
  lastImage?: string | Buffer;
  referenceImages?: Array<string | Buffer>;
  video?: string | Buffer;
  audio?: string | Buffer;
  duration?: number;
  resolution?: string;
  aspectRatio?: string;
  generateAudio?: boolean;
  extraParams?: Record<string, unknown>;
  saveToPath?: string;
  idempotencyKey?: string;
  onProgress?: (status: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface AudioGenerationRequest {
  beforeDispatch?: () => Promise<void>;
  requiredProviderId?: string;
  model?: string;
  providerId?: string;
  prompt: string;
  voice?: string;
  duration?: number;
  extraParams?: Record<string, unknown>;
  saveToPath?: string;
  idempotencyKey?: string;
  onProgress?: (status: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface MediaAssetBuffer {
  buffer: Buffer;
  mimeType: string;
  sourceUrl?: string;
  savedPath?: string;
}

export interface MediaGenerationResult {
  modelId: string;
  providerId: string;
  predictionId?: string;
  estimatedCostUsd: number;
  outputs: MediaAssetBuffer[];
}

export { MissingProviderCredentialsError };

export class NoAccountModelError extends Error {
  readonly modality: ModelModality;

  constructor(modality: ModelModality) {
    super(`${missingAccountModelMessage(modality, false)} ${missingAccountModelMessage(modality, true)}`);
    this.name = 'NoAccountModelError';
    this.modality = modality;
  }
}

export class ModelUnavailableError extends Error {
  readonly modelId: string;

  constructor(modelId: string, message: string) {
    super(message);
    this.name = 'ModelUnavailableError';
    this.modelId = modelId;
  }
}

function buildUnavailableModelError(model: ModelDescriptor, suggestions?: string): ModelUnavailableError {
  const label = model.displayName && model.displayName !== model.id
    ? `${model.displayName} (${model.id})`
    : model.id;
  const reasonSuffix = model.disabledReason ? `（${model.disabledReason}）` : '';
  const hint = suggestions
    ? `请切换为其他可用模型（如 ${suggestions}）。`
    : '请切换为其他可用模型。';
  return new ModelUnavailableError(
    model.id,
    `Model "${model.id}" is currently unavailable. 模型「${label}」当前不可用${reasonSuffix}，${hint}`,
  );
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  modelCount?: number;
  latencyMs?: number;
}

let envLoaded = false;

export function loadLocalEnvOnce(cwd = process.cwd()): void {
  if (envLoaded) return;
  envLoaded = true;
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(cwd, filename);
    if (!existsSync(filePath)) continue;
    try {
      const content = readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    } catch {
      /* ignore unreadable env file */
    }
  }
}

export function getOpenTvConfigPath(): string {
  loadLocalEnvOnce();
  return process.env.OPENTV_CONFIG_PATH?.trim() || path.join(os.homedir(), '.opentv', 'config.json');
}

function isConfigured(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function maskApiKey(key?: string): string | undefined {
  const trimmed = key?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}***`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function sanitizeProviderForClient(provider: ProviderConfig): ProviderConfig {
  const { apiKey, ...rest } = provider;
  const hasApiKey = Boolean(apiKey?.trim());
  const apiKeyPreview = maskApiKey(apiKey);
  return {
    ...rest,
    hasApiKey,
    ...(apiKeyPreview ? { apiKeyPreview } : {}),
  };
}

function buildDefaultProviders(): ProviderConfig[] {
  loadLocalEnvOnce();
  const atlasKey = process.env.ATLASCLOUD_API_KEY?.trim() || '';
  const falKey = process.env.FAL_API_KEY?.trim() || '';
  const waveKey = process.env.WAVESPEED_API_KEY?.trim() || '';
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim() || '';
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || '';
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const deepSeekKey = process.env.DEEPSEEK_API_KEY?.trim() || '';
  const compatUrl = process.env.OPENAI_COMPATIBLE_BASE_URL?.trim() || '';
  const compatKey = process.env.OPENAI_COMPATIBLE_API_KEY?.trim() || '';

  const now = new Date().toISOString();
  const list: ProviderConfig[] = [
    {
      id: 'opendesign-account',
      kind: 'opendesign-account',
      name: 'OpenDesign',
      enabled: true,
      notes: 'Official account · Uses @powerformer/vela-cli OAuth session when signed in.',
      updatedAt: now,
    },
    {
      id: 'atlascloud',
      kind: 'atlascloud',
      name: 'AtlasCloud',
      enabled: true,
      baseUrl: DEFAULT_ATLASCLOUD_BASE_URL,
      ...(atlasKey ? { apiKey: atlasKey } : {}),
      defaultTextModel: DEFAULT_MODEL_BY_MODALITY.text,
      defaultImageModel: DEFAULT_MODEL_BY_MODALITY.image,
      defaultVideoModel: DEFAULT_MODEL_BY_MODALITY.video,
      defaultAudioModel: DEFAULT_MODEL_BY_MODALITY.audio,
      notes: '1/10th cost video & image models (MiniMax H3, HappyWan, Kling, Magi-2, Seedance, Nano Banana).',
      updatedAt: now,
    },
    {
      id: 'fal',
      kind: 'fal',
      name: 'fal.ai',
      enabled: Boolean(falKey),
      baseUrl: DEFAULT_FAL_QUEUE_URL,
      ...(falKey ? { apiKey: falKey } : {}),
      notes: 'Serverless image & video generation queue (FLUX, Kling, Wan, Veo).',
      updatedAt: now,
    },
    {
      id: 'wavespeed',
      kind: 'wavespeed',
      name: 'WaveSpeedAI',
      enabled: Boolean(waveKey),
      baseUrl: DEFAULT_WAVESPEED_BASE_URL,
      ...(waveKey ? { apiKey: waveKey } : {}),
      notes: 'Ultra-fast Wan, Flux, and Seedance video/image inference.',
      updatedAt: now,
    },
    {
      id: 'openrouter',
      kind: 'openai-compatible',
      name: 'OpenRouter',
      enabled: Boolean(openRouterKey),
      baseUrl: 'https://openrouter.ai/api/v1',
      ...(openRouterKey ? { apiKey: openRouterKey } : {}),
      notes: 'Unified OpenAI-compatible gateway for Claude, GPT, Gemini, and DeepSeek.',
      updatedAt: now,
    },
    {
      id: 'new-api',
      kind: 'openai-compatible',
      name: 'New API',
      enabled: false,
      baseUrl: 'https://api.openai.com/v1',
      notes: 'Self-hosted New API / One API relay endpoint.',
      updatedAt: now,
    },
    {
      id: 'openai',
      kind: 'openai-compatible',
      name: 'OpenAI',
      enabled: Boolean(openAiKey),
      baseUrl: 'https://api.openai.com/v1',
      ...(openAiKey ? { apiKey: openAiKey } : {}),
      notes: 'GPT-5, GPT-4.1, gpt-image-1, and TTS models.',
      updatedAt: now,
    },
    {
      id: 'gemini',
      kind: 'openai-compatible',
      name: 'Gemini',
      enabled: Boolean(geminiKey),
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      ...(geminiKey ? { apiKey: geminiKey } : {}),
      notes: 'Google Gemini multimodal language models via OpenAI-compatible endpoint.',
      updatedAt: now,
    },
    {
      id: 'deepseek',
      kind: 'openai-compatible',
      name: 'DeepSeek',
      enabled: Boolean(deepSeekKey),
      baseUrl: 'https://api.deepseek.com/v1',
      ...(deepSeekKey ? { apiKey: deepSeekKey } : {}),
      notes: 'DeepSeek Chat & Reasoner for low-cost scriptwriting and storyboarding.',
      updatedAt: now,
    },
    {
      id: 'comfyui',
      kind: 'openai-compatible',
      name: 'ComfyUI',
      enabled: false,
      baseUrl: 'http://127.0.0.1:8188',
      notes: 'Local ComfyUI workflow server for custom checkpoints and LoRAs.',
      updatedAt: now,
    },
  ];

  if (compatUrl) {
    list.push({
      id: 'openai-compatible',
      kind: 'openai-compatible',
      name: 'Custom OpenAI-Compatible',
      enabled: true,
      baseUrl: compatUrl,
      ...(compatKey ? { apiKey: compatKey } : {}),
      updatedAt: now,
    });
  }
  return list;
}

async function saveOutputIfRequested(
  outputs: MediaAssetBuffer[],
  saveToPath?: string,
): Promise<MediaAssetBuffer[]> {
  if (!saveToPath || !outputs.length) return outputs;
  const dir = path.dirname(saveToPath);
  await mkdir(dir, { recursive: true });
  const ext = path.extname(saveToPath);
  const stem = ext ? saveToPath.slice(0, -ext.length) : saveToPath;
  const saved: MediaAssetBuffer[] = [];
  for (let i = 0; i < outputs.length; i++) {
    const target = i === 0 ? saveToPath : `${stem}-${i + 1}${ext}`;
    await writeFile(target, outputs[i].buffer);
    saved.push({ ...outputs[i], savedPath: target });
  }
  return saved;
}

function normalizeDefaultAgent(agent: UserSettingsConfig['defaultAgent']) {
  const agentId = defaultAgentId(agent?.agentId);
  return agentId === normalizeAgentId(agent?.agentId) ? { ...agent, agentId } : { agentId };
}

// Known incompatibilities are preflight failures. Marking a request as dispatched
// before these checks would leave the node waiting for a job that never existed.
function checkProviderSupport(provider: ProviderConfig, modality: ModelModality, modelId = '') {
  const unsupported = provider.kind === 'local-video'
    ? modality === 'audio' || modality === 'text' || (modality === 'image' && detectLocalVideoEngine(provider) === 'h3c')
    : provider.kind === 'openai-compatible' && modality === 'video'
      && !isArkVideoModel(provider.id, provider.baseUrl ?? '', modelId);
  if (unsupported) throw new Error(`Provider "${provider.id}" does not support ${modality} generation.`);
  if (provider.kind === 'openai-compatible' && !provider.baseUrl) {
    throw new Error(`Provider "${provider.id}" is missing baseUrl.`);
  }
}

function sanitizeWorkspaceByUserMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const userKey = key.trim();
    const wsId = typeof value === 'string' ? value.trim() : '';
    if (userKey && wsId) {
      cleaned[userKey] = wsId;
    }
  }
  return cleaned;
}

export class ProviderService {
  readonly configPath: string;
  private readonly arkTasks = new Map<string, Promise<string>>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(configPath?: string) {
    loadLocalEnvOnce();
    this.configPath = configPath || getOpenTvConfigPath();
  }

  private async readConfigFileState(): Promise<{ config: OpenTvConfigFile; unreadable: boolean }> {
    try {
      const raw = await readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { config: {}, unreadable: true };
      }
      return { config: parsed as OpenTvConfigFile, unreadable: false };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return { config: {}, unreadable: false };
      }
      return { config: {}, unreadable: true };
    }
  }

  private async readConfigFile(): Promise<OpenTvConfigFile> {
    const { config } = await this.readConfigFileState();
    return config;
  }

  private async writeConfigFile(
    mutator: (current: OpenTvConfigFile, state: { unreadable: boolean }) => OpenTvConfigFile,
  ): Promise<OpenTvConfigFile> {
    const run = this.writeQueue.then(async () => {
      const { config: current, unreadable } = await this.readConfigFileState();
      const next = mutator(current, { unreadable });
      await mkdir(path.dirname(this.configPath), { recursive: true });
      const tmp = `${this.configPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      await rename(tmp, this.configPath);
      return next;
    });
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async loadInternalProviders(): Promise<ProviderConfig[]> {
    loadLocalEnvOnce();
    const cfg = await this.readConfigFile();
    const defaults = buildDefaultProviders();
    const stored = Array.isArray(cfg.providers) ? cfg.providers : [];

    if (!stored.length) {
      return defaults;
    }

    const byId = new Map<string, ProviderConfig>();
    for (const p of stored) {
      if (p && typeof p.id === 'string') {
        byId.set(p.id, { ...p });
      }
    }

    // Merge env defaults if not already persisted (and hydrate ATLASCLOUD_API_KEY if stored entry has no key).
    for (const def of defaults) {
      const existing = byId.get(def.id);
      if (!existing) {
        byId.set(def.id, def);
      } else if (!existing.apiKey && def.apiKey) {
        byId.set(def.id, { ...existing, apiKey: def.apiKey });
      }
    }

    return [...byId.values()];
  }

  async listProviders(): Promise<ProviderConfig[]> {
    const providers = await this.loadInternalProviders();
    return providers.map(sanitizeProviderForClient);
  }

  async listProviderDiagnostics() {
    const providers = await this.loadInternalProviders();
    return providers.map(({ kind, enabled, apiKey, baseUrl }) => ({
      kind: ['opendesign-account', 'atlascloud', 'openai-compatible', 'fal', 'wavespeed', 'local-video'].includes(kind)
        ? kind : 'unknown',
      enabled: enabled === true,
      hasApiKey: isConfigured(apiKey),
      hasBaseUrl: isConfigured(baseUrl),
    }));
  }

  async getCustomAgents(): Promise<CustomAgentConfig[]> {
    const cfg = await this.readConfigFile();
    return Array.isArray(cfg.customAgents) ? cfg.customAgents : [];
  }

  async saveCustomAgent(agent: CustomAgentConfig): Promise<CustomAgentConfig[]> {
    const id = agent.id?.trim();
    const bin = agent.bin?.trim();
    if (!id || !bin) throw new Error('Custom agent id and bin are required');
    let nextList: CustomAgentConfig[] = [];
    await this.writeConfigFile((cfg) => {
      const existing = Array.isArray(cfg.customAgents) ? [...cfg.customAgents] : [];
      const idx = existing.findIndex((a) => a.id === id);
      const record: CustomAgentConfig = {
        id,
        label: agent.label?.trim() || id,
        bin,
        ...(agent.argsTemplate?.length ? { argsTemplate: agent.argsTemplate } : {}),
        ...(agent.models?.length ? { models: agent.models } : {}),
        supportsMcp: agent.supportsMcp ?? false,
        ...(agent.description ? { description: agent.description } : {}),
      };
      if (idx >= 0) existing[idx] = record;
      else existing.push(record);
      nextList = existing;
      return { ...cfg, customAgents: existing };
    });
    return nextList;
  }

  async deleteCustomAgent(id: string): Promise<boolean> {
    let removed = false;
    await this.writeConfigFile((cfg) => {
      const existing = Array.isArray(cfg.customAgents) ? cfg.customAgents : [];
      const filtered = existing.filter((a) => a.id !== id);
      removed = filtered.length !== existing.length;
      return { ...cfg, customAgents: filtered };
    });
    return removed;
  }

  async getUserSettings(): Promise<UserSettingsConfig> {
    const { config: cfg, unreadable } = await this.readConfigFileState();
    const s = cfg.settings ?? {};
    const rawDefault = s.defaultAgent ?? { agentId: 'opentv-native' };
    const normalizedDefaultId =
      rawDefault.agentId === 'builtin' || rawDefault.agentId === 'native'
        ? 'opentv-native'
        : rawDefault.agentId;
    const telemetryEnabled = unreadable
      ? false
      : typeof s.telemetryEnabled === 'boolean'
        ? s.telemetryEnabled
        : true;
    return {
      defaultAgent: normalizeDefaultAgent(s.defaultAgent),
      defaultModels: {
        text: s.defaultModels?.text ?? DEFAULT_MODEL_BY_MODALITY.text,
        image: s.defaultModels?.image ?? DEFAULT_MODEL_BY_MODALITY.image,
        video: s.defaultModels?.video ?? DEFAULT_MODEL_BY_MODALITY.video,
        audio: s.defaultModels?.audio ?? DEFAULT_MODEL_BY_MODALITY.audio,
      },
      followUpBehavior: s.followUpBehavior ?? 'steer',
      autoGenerateMultimodal: s.autoGenerateMultimodal ?? true,
      telemetryEnabled,
      defaultAspectRatio: s.defaultAspectRatio ?? '9:16',
      defaultResolution: s.defaultResolution ?? '720p',
      customAgentModels: s.customAgentModels ?? {},
    };
  }

  private async getOpenDesignScopeOptions(): Promise<GetAccountStatusOptions> {
    const cfg = await this.readConfigFile();
    const legacyRaw =
      cfg.settings && typeof cfg.settings === 'object' && !Array.isArray(cfg.settings)
        ? (cfg.settings as Record<string, unknown>).openDesignWorkspaceByUser
        : undefined;
    const map = {
      ...sanitizeWorkspaceByUserMap(legacyRaw),
      ...sanitizeWorkspaceByUserMap(cfg.openDesignWorkspaceByUser),
    };
    return Object.keys(map).length > 0 ? { workspaceByUser: map } : {};
  }

  async updateUserSettings(patch: Partial<UserSettingsConfig>): Promise<UserSettingsConfig> {
    let nextSettings: UserSettingsConfig = await this.getUserSettings();
    await this.writeConfigFile((cfg, { unreadable }) => {
      const prev = cfg.settings ?? {};
      const fallbackTelemetryEnabled = unreadable
        ? false
        : typeof prev.telemetryEnabled === 'boolean'
          ? prev.telemetryEnabled
          : true;
      const merged: UserSettingsConfig = {
        defaultAgent: normalizeDefaultAgent(patch.defaultAgent ?? prev.defaultAgent),
        defaultModels: {
          text: patch.defaultModels?.text ?? prev.defaultModels?.text ?? DEFAULT_MODEL_BY_MODALITY.text,
          image: patch.defaultModels?.image ?? prev.defaultModels?.image ?? DEFAULT_MODEL_BY_MODALITY.image,
          video: patch.defaultModels?.video ?? prev.defaultModels?.video ?? DEFAULT_MODEL_BY_MODALITY.video,
          audio: patch.defaultModels?.audio ?? prev.defaultModels?.audio ?? DEFAULT_MODEL_BY_MODALITY.audio,
        },
        followUpBehavior: patch.followUpBehavior ?? prev.followUpBehavior ?? 'steer',
        autoGenerateMultimodal:
          patch.autoGenerateMultimodal !== undefined
            ? patch.autoGenerateMultimodal
            : (prev.autoGenerateMultimodal ?? true),
        telemetryEnabled:
          patch.telemetryEnabled !== undefined ? patch.telemetryEnabled : fallbackTelemetryEnabled,
        defaultAspectRatio: patch.defaultAspectRatio ?? prev.defaultAspectRatio ?? '9:16',
        defaultResolution: patch.defaultResolution ?? prev.defaultResolution ?? '720p',
        customAgentModels:
          patch.customAgentModels !== undefined
            ? { ...(prev.customAgentModels ?? {}), ...patch.customAgentModels }
            : (prev.customAgentModels ?? {}),
      };
      nextSettings = merged;
      return { ...cfg, settings: merged };
    });
    return nextSettings;
  }

  async upsertProvider(
    input: Partial<ProviderConfig> & { id: string; kind?: ProviderKind },
  ): Promise<ProviderConfig> {
    const id = input.id.trim();
    if (!id) throw new Error('Provider id is required');

    let updatedRecord: ProviderConfig | null = null;
    await this.writeConfigFile((cfg) => {
      const existingList = Array.isArray(cfg.providers) ? [...cfg.providers] : buildDefaultProviders();
      const idx = existingList.findIndex((p) => p.id === id);
      const prev = idx >= 0 ? existingList[idx] : undefined;

      const kind: ProviderKind =
        input.kind ??
        prev?.kind ??
        (id === 'opendesign-account'
          ? 'opendesign-account'
          : id === 'atlascloud'
            ? 'atlascloud'
            : id === 'fal'
              ? 'fal'
              : id === 'wavespeed'
                ? 'wavespeed'
                : id === 'local-minimax-h3' || id.startsWith('local-')
                  ? 'local-video'
                  : 'openai-compatible');

      const nextApiKey =
        input.apiKey !== undefined
          ? input.apiKey.trim() || undefined
          : prev?.apiKey;

      const next: ProviderConfig = {
        id,
        kind,
        name: input.name?.trim() || prev?.name || id,
        enabled: input.enabled ?? prev?.enabled ?? true,
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl.trim() || undefined } : prev?.baseUrl ? { baseUrl: prev.baseUrl } : {}),
        ...(nextApiKey ? { apiKey: nextApiKey } : {}),
        ...(input.defaultTextModel !== undefined ? { defaultTextModel: input.defaultTextModel } : prev?.defaultTextModel ? { defaultTextModel: prev.defaultTextModel } : {}),
        ...(input.defaultImageModel !== undefined ? { defaultImageModel: input.defaultImageModel } : prev?.defaultImageModel ? { defaultImageModel: prev.defaultImageModel } : {}),
        ...(input.defaultVideoModel !== undefined ? { defaultVideoModel: input.defaultVideoModel } : prev?.defaultVideoModel ? { defaultVideoModel: prev.defaultVideoModel } : {}),
        ...(input.defaultAudioModel !== undefined ? { defaultAudioModel: input.defaultAudioModel } : prev?.defaultAudioModel ? { defaultAudioModel: prev.defaultAudioModel } : {}),
        ...(input.customModels !== undefined ? { customModels: input.customModels } : prev?.customModels ? { customModels: prev.customModels } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : prev?.notes ? { notes: prev.notes } : {}),
        updatedAt: new Date().toISOString(),
      };

      if (idx >= 0) existingList[idx] = next;
      else existingList.push(next);

      updatedRecord = next;
      return { ...cfg, providers: existingList };
    });

    return sanitizeProviderForClient(updatedRecord!);
  }

  async deleteProvider(id: string): Promise<boolean> {
    let removed = false;
    await this.writeConfigFile((cfg) => {
      const existingList = Array.isArray(cfg.providers) ? cfg.providers : buildDefaultProviders();
      const filtered = existingList.filter((p) => p.id !== id);
      removed = filtered.length !== existingList.length;
      return { ...cfg, providers: filtered };
    });
    return removed;
  }

  async getAccountStatus(refresh = false): Promise<AccountStatus> {
    const scope = await this.getOpenDesignScopeOptions();
    const status = await getOpenDesignAccountStatus(refresh, scope);
    const providers = await this.loadInternalProviders();
    const hasByokKey = providers.some((p) =>
      p.kind !== 'opendesign-account' && p.enabled && (isConfigured(p.apiKey) || isConfigured(p.baseUrl)),
    );
    return {
      ...status,
      mode: status.signedIn && hasByokKey ? 'hybrid' : status.signedIn ? 'opendesign' : 'byok',
    };
  }

  async getAgentLinkProfile() {
    const scope = await this.getOpenDesignScopeOptions();
    return getOpenDesignAgentLinkProfile(scope);
  }

  async getAccountBalanceUsd(expectedScope?: string): Promise<number | null> {
    const scope = await this.getOpenDesignScopeOptions();
    return getOpenDesignAccountBalanceUsd(scope, expectedScope);
  }

  async setActiveOpenDesignWorkspace(workspaceId: string): Promise<AccountStatus> {
    const trimmed = workspaceId.trim();
    if (!trimmed) {
      throw new Error('Invalid workspaceId: workspaceId is required.');
    }
    const scope = await this.getOpenDesignScopeOptions();
    const current = await getOpenDesignAccountStatus(true, scope);
    if (!current.signedIn) {
      throw new MissingProviderCredentialsError('OpenDesign account is not signed in');
    }
    const userKey = current.userId?.trim();
    if (!userKey) {
      throw new Error('Cannot switch workspace: unable to determine OpenDesign user identity. Sign in again and retry.');
    }
    if (!current.workspaces?.length) {
      throw new Error('Cannot switch workspace: unable to verify OpenDesign workspaces. Refresh and try again.');
    }
    if (!current.workspaces.some((w) => w.workspaceId === trimmed)) {
      throw new Error(`Workspace "${trimmed}" not found for the signed-in OpenDesign account.`);
    }
    await this.writeConfigFile((cfg) => ({
      ...cfg,
      openDesignWorkspaceByUser: {
        ...sanitizeWorkspaceByUserMap(cfg.openDesignWorkspaceByUser),
        [userKey]: trimmed,
      },
    }));
    clearOpenDesignCaches();
    const nextScope: GetAccountStatusOptions = await this.getOpenDesignScopeOptions();
    const updated = await getOpenDesignAccountStatus(true, nextScope);
    const providers = await this.loadInternalProviders();
    const hasByokKey = providers.some((p) => p.kind !== 'opendesign-account' && p.enabled && Boolean(p.apiKey?.trim() || p.baseUrl?.trim()));
    return {
      ...updated,
      mode: updated.signedIn && hasByokKey ? 'hybrid' : updated.signedIn ? 'opendesign' : 'byok',
    };
  }

  async startAccountLogin(options?: StartLoginOptions): Promise<AccountStatus> {
    const scope = await this.getOpenDesignScopeOptions();
    const status = await startOpenDesignLogin({ ...options, accountScope: scope });
    const providers = await this.loadInternalProviders();
    const hasByokKey = providers.some((p) => p.kind !== 'opendesign-account' && p.enabled && Boolean(p.apiKey?.trim() || p.baseUrl?.trim()));
    return {
      ...status,
      mode: status.signedIn && hasByokKey ? 'hybrid' : status.signedIn ? 'opendesign' : 'byok',
    };
  }

  async logoutAccount(): Promise<AccountStatus> {
    return logoutOpenDesign();
  }

  async testProvider(id: string): Promise<ProviderTestResult> {
    const providers = await this.loadInternalProviders();
    const provider = providers.find((p) => p.id === id);
    if (!provider) {
      return { ok: false, message: `Provider "${id}" not found.` };
    }
    if (provider.kind === 'opendesign-account') {
      const started = Date.now();
      const status = await this.getAccountStatus(true);
      if (!status.signedIn) {
        return {
          ok: false,
          message: status.connectorInstalled
            ? 'OpenDesign account is not signed in. Click Sign In to authenticate via Vela.'
            : 'Vela CLI connector is not installed.',
          latencyMs: Date.now() - started,
        };
      }
      const scope = await this.getOpenDesignScopeOptions();
      const { models, warnings } = await listOpenDesignModelsWithWarnings(true, undefined, scope);
      const availableCount = models.filter(isModelAvailable).length;
      const unavailableCount = models.length - availableCount;
      const summaryParts = [`${availableCount} available`];
      if (unavailableCount > 0) summaryParts.push(`${unavailableCount} unavailable`);
      const warningSuffix = warnings.length > 0 ? ` · ${warnings[0].message}` : '';
      return {
        ok: true,
        message: `Signed in as ${status.email || status.userId} (${summaryParts.join(', ')} OpenDesign models)${warningSuffix}.`,
        modelCount: availableCount,
        latencyMs: Date.now() - started,
      };
    }
    if (provider.kind === 'atlascloud') {
      return testAtlasCloudConnection({ baseUrl: provider.baseUrl, apiKey: provider.apiKey });
    }
    if (provider.kind === 'openai-compatible') {
      if (!provider.baseUrl) return { ok: false, message: 'Base URL is required.' };
      return testCompatibleConnection({ baseUrl: provider.baseUrl, apiKey: provider.apiKey });
    }
    if (provider.kind === 'fal') {
      const started = Date.now();
      if (!provider.apiKey?.trim()) return { ok: false, message: 'fal API key is required.' };
      const models = await listFalModels({ apiKey: provider.apiKey, forceRefresh: true });
      return {
        ok: models.length > 0,
        message: models.length > 0 ? `Connected to fal.ai (${models.length} models).` : 'fal.ai catalog check returned 0 models.',
        modelCount: models.length,
        latencyMs: Date.now() - started,
      };
    }
    if (provider.kind === 'wavespeed') {
      const started = Date.now();
      if (!provider.apiKey?.trim()) return { ok: false, message: 'WaveSpeed API key is required.' };
      const models = await listWaveSpeedModels({ apiKey: provider.apiKey, baseUrl: provider.baseUrl, forceRefresh: true });
      return {
        ok: models.length > 0,
        message: models.length > 0 ? `Connected to WaveSpeedAI (${models.length} models).` : 'WaveSpeedAI returned 0 models or rejected API key.',
        modelCount: models.length,
        latencyMs: Date.now() - started,
      };
    }
    if (provider.kind === 'local-video') {
      return testLocalVideoConnection(provider);
    }
    return { ok: false, message: `Unsupported provider kind: ${provider.kind}` };
  }

  async listModelsWithWarnings(opts: {
    modality?: ModelModality;
    providerId?: string;
    query?: string;
    refresh?: boolean;
  } = {}): Promise<{ models: ModelDescriptor[]; warnings: ModelCatalogWarning[] }> {
    const providers = await this.loadInternalProviders();
    const enabledProviders = providers.filter((p) => p.enabled && (!opts.providerId || p.id === opts.providerId));

    return this.collectModelsWithWarnings(enabledProviders, opts);
  }

  async listModels(opts: {
    modality?: ModelModality;
    providerId?: string;
    query?: string;
    refresh?: boolean;
  } = {}): Promise<ModelDescriptor[]> {
    const { models } = await this.listModelsWithWarnings(opts);
    return models;
  }

  private async collectModelsWithWarnings(
    enabledProviders: ProviderConfig[],
    opts: { modality?: ModelModality; query?: string; refresh?: boolean },
  ): Promise<{ models: ModelDescriptor[]; warnings: ModelCatalogWarning[] }> {
    const warnings: ModelCatalogWarning[] = [];
    const lists = await Promise.all(
      enabledProviders.map(async (p): Promise<ModelDescriptor[]> => {
        if (p.kind === 'opendesign-account') {
          const scope = await this.getOpenDesignScopeOptions();
          const status = await getOpenDesignAccountStatus(false, scope);
          if (!status.signedIn) return [];
          const result = await listOpenDesignModelsWithWarnings(opts.refresh, opts.modality, scope);
          warnings.push(...result.warnings);
          return result.models;
        }
        if (p.kind === 'atlascloud') {
          return fetchAtlasCloudModels({
            baseUrl: p.baseUrl,
            apiKey: p.apiKey,
            forceRefresh: opts.refresh,
          }).catch(() => CURATED_MODELS);
        }
        if (p.kind === 'openai-compatible' && p.baseUrl) {
          return listCompatibleModels({
            providerId: p.id,
            baseUrl: p.baseUrl,
            apiKey: p.apiKey,
            customModels: p.customModels,
          });
        }
        if (p.kind === 'fal' && p.apiKey) {
          return listFalModels({ apiKey: p.apiKey, forceRefresh: opts.refresh });
        }
        if (p.kind === 'wavespeed' && p.apiKey) {
          return listWaveSpeedModels({ apiKey: p.apiKey, baseUrl: p.baseUrl, forceRefresh: opts.refresh });
        }
        if (p.kind === 'local-video') {
          return listLocalVideoModels(p);
        }
        return [];
      }),
    );

    const seen = new Set<string>();
    let combined: ModelDescriptor[] = [];
    for (const group of lists) {
      for (const m of group) {
        const key = `${m.providerId}::${m.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(m);
      }
    }

    if (opts.modality) {
      combined = combined.filter((m) => m.modality === opts.modality);
    }
    if (opts.query?.trim()) {
      const q = opts.query.trim().toLowerCase();
      combined = combined.filter(
        (m) =>
          m.id.toLowerCase().includes(q) ||
          m.displayName.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.categories.some((c) => c.toLowerCase().includes(q)) ||
          m.aliases?.some((a) => a.toLowerCase().includes(q)) ||
          (m.description?.toLowerCase().includes(q) ?? false),
      );
    }
    return { models: combined, warnings };
  }

  private async collectModels(
    enabledProviders: ProviderConfig[],
    opts: { modality?: ModelModality; query?: string; refresh?: boolean },
  ): Promise<ModelDescriptor[]> {
    const { models } = await this.collectModelsWithWarnings(enabledProviders, opts);
    return models;
  }

  async resolveModel(
    modelIdOrAlias?: string,
    fallbackModality: ModelModality = 'text',
    explicitProviderId?: string,
    signal?: AbortSignal,
    requireProvider = false,
  ): Promise<{ model: ModelDescriptor; provider: ProviderConfig }> {
    const providers = await this.loadInternalProviders();
    const compatibleVideo = fallbackModality === 'video' && explicitProviderId
      ? providers.find(p => p.enabled && p.id === explicitProviderId && p.kind === 'openai-compatible')
      : undefined;
    const rawId = modelIdOrAlias?.trim() || compatibleVideo?.defaultVideoModel?.trim() || '';
    const resolvedId = rawId ? resolveModelAlias(rawId) : DEFAULT_MODEL_BY_MODALITY[fallbackModality];

    // local/ is an explicit route even without a separate GUI provider choice.
    const localOnly = resolvedId.startsWith('local/');
    // A confirmed billing choice is stronger than a stale provider hint on an old node.
    // Constrain discovery as well as dispatch, including explicit model prefix routes.
    const enabled = providers.filter(p => p.enabled && (!requireProvider || p.id === explicitProviderId)
      && (!localOnly || p.kind === 'local-video'));
    if (localOnly && !enabled.length) {
      throw new MissingProviderCredentialsError('Local model requires an enabled local-video provider. No fallback is authorized.');
    }
    if (requireProvider && !enabled.length) {
      throw new MissingProviderCredentialsError(`Required provider "${explicitProviderId}" is unavailable. No fallback is authorized.`);
    }

    if (!enabled.length) {
      throw new MissingProviderCredentialsError('No provider is enabled. Enable a provider in Settings.');
    }

    const pickProvider = (providerId?: string, kind?: ProviderKind): ProviderConfig | undefined => {
      if (providerId) {
        const found = enabled.find((p) => p.id === providerId);
        if (found) return found;
      }
      if (kind) {
        const found = enabled.find((p) => p.kind === kind);
        if (found) return found;
      }
      return undefined;
    };

    // Old canvases can pin both an AtlasCloud preset and its unconfigured provider.
    // Resolve account text lazily so BYOK turns never wait on Link or media discovery.
    const text = fallbackModality === 'text';
    const needsKey = (p: ProviderConfig) =>
      ['atlascloud', 'fal', 'wavespeed'].includes(p.kind) && !p.apiKey?.trim();
    const pinned = pickProvider(explicitProviderId);
    if (['image', 'video'].includes(fallbackModality) && explicitProviderId && !pinned && explicitProviderId !== 'atlascloud') {
      throw new MissingProviderCredentialsError(`Provider "${explicitProviderId}" is missing or disabled.`);
    }
    if (text && rawId && pinned?.kind === 'opendesign-account' && !resolvedId.startsWith('opendesign:')) {
      throw new Error('OpenDesign text model IDs must start with "opendesign:". 请选择 OpenDesign 账户文本模型。');
    }
    if (requireProvider && pinned) {
      // Before catalog discovery, a pinned Ark model may still be a local alias.
      const alias = compatibleVideo?.customModels?.find(m => m.modality === 'video'
        && m.aliases?.some(a => a.toLowerCase() === rawId.toLowerCase()));
      checkProviderSupport(pinned, fallbackModality, alias?.id ?? resolvedId);
      const prefixKind = resolvedId.startsWith('opendesign:') ? 'opendesign-account'
        : resolvedId.startsWith('fal:') ? 'fal'
        : resolvedId.startsWith('wavespeed:') ? 'wavespeed'
        : undefined;
      if (needsKey(pinned) || (prefixKind && prefixKind !== pinned.kind)) {
        throw new MissingProviderCredentialsError(`Required provider "${pinned.id}" has no credentials or conflicts with the requested model. No fallback is authorized.`);
      }
    }
    if ((pinned && needsKey(pinned)) || (!pinned && (localOnly || explicitProviderId === 'atlascloud'))) {
      explicitProviderId = undefined;
    }
    const candidates = enabled.filter((p) =>
      (!explicitProviderId || p.id === explicitProviderId) &&
      !needsKey(p) &&
      (!text || p.kind !== 'opendesign-account'),
    );
    const allModels = text && resolvedId.startsWith('opendesign:')
      ? []
      : await this.collectModels(candidates, { modality: fallbackModality });

    const exact =
      allModels.find((m) => m.id === resolvedId && (!explicitProviderId || m.providerId === explicitProviderId)) ??
      allModels.find((m) => m.id === rawId && (!explicitProviderId || m.providerId === explicitProviderId)) ??
      allModels.find((m) => m.aliases?.some((a) => a.toLowerCase() === rawId.toLowerCase()));

    if (exact) {
      if (!isModelAvailable(exact)) {
        if (rawId) {
          throw buildUnavailableModelError(exact);
        }
      } else {
        const provider = pickProvider(exact.providerId, exact.providerKind);
        if (provider && !needsKey(provider)) return { model: exact, provider };
      }
    }

    if (requireProvider && pinned?.kind === 'local-video') {
      if (!rawId) {
        const preferred = fallbackModality === 'video' ? pinned.defaultVideoModel : pinned.defaultImageModel;
        const model = allModels.find(m => m.id === preferred && isModelAvailable(m)) ?? allModels.find(isModelAvailable);
        if (model) return { model, provider: pinned };
      }
      throw new Error(`Model "${resolvedId}" is not available for ${fallbackModality} on "${pinned.id}". Select a local model.`);
    }

    // Explicit provider prefix routing (e.g. `fal:...`, `wavespeed:...`, `opendesign:...`).
    if (resolvedId.startsWith('opendesign:')) {
      const provider = pickProvider('opendesign-account', 'opendesign-account');
      if (!provider && text) throw new Error('OpenDesign is disabled. 请先启用 OpenDesign。');
      if (provider) {
        const scope = await this.getOpenDesignScopeOptions();
        if (text) {
          const odCatalog = await listOpenDesignTextModels(false, signal, scope).catch((error) => {
            signal?.throwIfAborted();
            if (error instanceof DOMException && error.name === 'AbortError') throw error;
            return null;
          });
          if (odCatalog) {
            const matched = odCatalog.find((m) => m.id === resolvedId);
            if (matched && !isModelAvailable(matched)) {
              const suggestions = odCatalog
                .filter(isModelAvailable)
                .slice(0, 3)
                .map((m) => `${m.displayName} (${m.id})`)
                .join('、');
              throw buildUnavailableModelError(matched, suggestions || undefined);
            }
            if (matched) return { model: matched, provider };
            if (!odCatalog.some(isModelAvailable)) throw new NoAccountModelError('text');
            // Link returns model_not_found for stale IDs even on the correct endpoint.
            throw new ModelUnavailableError(resolvedId,
              'This text model is no longer in your OpenDesign catalog. Switch to an available model. 当前 OpenDesign 账号目录不含此文本模型，请切换可用模型。');
          }
        } else {
          const odStatus = await getOpenDesignAccountStatus(false, scope);
          if (odStatus.signedIn) {
            const { models: odCatalog, warnings } = await listOpenDesignModelsWithWarnings(false, undefined, scope);
            const matched = odCatalog.find((m) => m.id === resolvedId);
            if (matched) {
              if (matched.modality !== fallbackModality) {
                throw new Error(
                  `Invalid model modality: "${matched.id}" is a ${matched.modality} model and cannot be used for ${fallbackModality}. 模型「${matched.displayName}」属于 ${matched.modality} 分类，不能用于 ${fallbackModality} 生成。`,
                );
              }
              if (!isModelAvailable(matched)) {
                const suggestions = odCatalog
                  .filter((m) => m.modality === fallbackModality && isModelAvailable(m))
                  .slice(0, 3)
                  .map((m) => `${m.displayName} (${m.id})`)
                  .join('、');
                throw buildUnavailableModelError(matched, suggestions || undefined);
              }
              return { model: matched, provider };
            }
            if (!warnings.some(w => w.code === 'media_catalog_failed') &&
                !odCatalog.some(m => m.modality === fallbackModality && isModelAvailable(m))) {
              throw new NoAccountModelError(fallbackModality);
            }
          }
        }
        return {
          model: {
            id: resolvedId,
            name: resolvedId,
            displayName: resolvedId,
            providerId: provider.id,
            providerKind: 'opendesign-account',
            modality: fallbackModality,
            categories: [],
            costTier: 'standard',
          },
          provider,
        };
      }
    }
    if (resolvedId.startsWith('fal:')) {
      const provider = pickProvider('fal', 'fal');
      if (provider) {
        return {
          model: {
            id: resolvedId,
            name: resolvedId,
            displayName: resolvedId,
            providerId: provider.id,
            providerKind: 'fal',
            modality: fallbackModality,
            categories: [],
            costTier: 'standard',
          },
          provider,
        };
      }
    }
    if (resolvedId.startsWith('wavespeed:')) {
      const provider = pickProvider('wavespeed', 'wavespeed');
      if (provider) {
        return {
          model: {
            id: resolvedId,
            name: resolvedId,
            displayName: resolvedId,
            providerId: provider.id,
            providerKind: 'wavespeed',
            modality: fallbackModality,
            categories: [],
            costTier: 'standard',
          },
          provider,
        };
      }
    }

    if (localOnly) {
      const provider = pickProvider('local-minimax-h3', 'local-video');
      if (provider) {
        return {
          model: {
            id: resolvedId,
            name: resolvedId,
            displayName: `${resolvedId} (Local · Free)`,
            providerId: provider.id,
            providerKind: 'local-video',
            modality: fallbackModality,
            categories: ['local', 'free'],
            costTier: 'budget-10x',
            priceUsd: 0,
            priceLabel: 'Local · Free',
          },
          provider,
        };
      }
    }

    // Explicit openai-compatible provider fallback if requested or if AtlasCloud key is absent.
    if (explicitProviderId) {
      const customProvider = pickProvider(explicitProviderId);
      if (customProvider && customProvider.kind !== 'opendesign-account') {
        return {
          model: {
            id: resolvedId,
            name: resolvedId,
            displayName: resolvedId,
            providerId: customProvider.id,
            providerKind: customProvider.kind,
            modality: fallbackModality,
            categories: [],
            costTier: 'standard',
          },
          provider: customProvider,
        };
      }
    }

    const curated = findCuratedModel(resolvedId) ?? CURATED_MODELS.find((m) => m.modality === fallbackModality);
    const atlas = pickProvider('atlascloud', 'atlascloud');
    if (atlas?.apiKey?.trim() && (!explicitProviderId || explicitProviderId === atlas.id)) {
      const model = curated && rawId === '' ? curated : curated && curated.id === resolvedId ? curated : {
        id: resolvedId,
        name: resolvedId,
        displayName: resolvedId,
        providerId: atlas.id,
        providerKind: 'atlascloud' as const,
        modality: fallbackModality,
        categories: [],
        costTier: 'standard' as const,
      };
      return { model, provider: atlas };
    }

    // If AtlasCloud has no key, try OpenDesign account or OpenAI-compatible provider automatically.
    let compat: ProviderConfig | undefined;
    const opendesign = pickProvider('opendesign-account', 'opendesign-account');
    if (opendesign) {
      const scope = await this.getOpenDesignScopeOptions();
      const odStatus = await getOpenDesignAccountStatus(false, scope);
      if (odStatus.signedIn) {
        const odCatalog = text
          ? await listOpenDesignTextModels(false, signal, scope)
          : allModels.filter((m) => m.providerId === opendesign.id);
        const odModels = odCatalog.filter(isModelAvailable);
        const unavailableOdModels = odCatalog.filter((m) => !isModelAvailable(m));
        if (odModels.length > 0) {
          if (text) {
            const preferred = (await this.getUserSettings()).defaultModels?.text;
            const model = odModels.find((m) => m.id === preferred)
              ?? odModels.find((m) => m.modality === 'text' && m.isDefault)
              ?? odModels[0];
            return { model, provider: opendesign };
          }
          if (!rawId) {
            const userDefaults = (await this.getUserSettings()).defaultModels;
            const preferred = userDefaults?.[fallbackModality];
            const model =
              odModels.find((m) => m.id === preferred) ??
              matchOpenDesignModel('', DEFAULT_MODEL_BY_MODALITY[fallbackModality], fallbackModality, odModels) ??
              odModels.find((m) => m.isDefault) ??
              odModels[0];
            return { model, provider: opendesign };
          }
          const matched = matchOpenDesignModel(rawId, resolvedId, fallbackModality, odModels);
          if (matched) {
            return { model: matched, provider: opendesign };
          }
          const suggestions = odModels
            .slice(0, 3)
            .map((m) => `${m.displayName} (${m.id})`)
            .join('、');
          const disabledMatch = unavailableOdModels.length > 0
            ? matchOpenDesignModel(
                rawId,
                resolvedId,
                fallbackModality,
                unavailableOdModels.map((m) => ({ ...m, available: true })),
              )
            : undefined;
          if (disabledMatch) {
            const originalDisabled = unavailableOdModels.find((m) => m.id === disabledMatch.id) ?? disabledMatch;
            throw buildUnavailableModelError(originalDisabled, suggestions || undefined);
          }
          const label = curated?.displayName && curated.id === resolvedId
            ? `${curated.displayName} (${resolvedId})`
            : resolvedId;
          throw new Error(
            `当前已登录 OpenDesign 账号目录不含模型「${label}」，且尚未配置 AtlasCloud API Key。请点击该节点切换为 OpenDesign 可用模型（如 ${suggestions}），或前往「设置 → 模型供应商」配置 AtlasCloud 密钥。`,
          );
        }
        if (rawId && unavailableOdModels.length > 0) {
          const disabledMatch = matchOpenDesignModel(
            rawId,
            resolvedId,
            fallbackModality,
            unavailableOdModels.map((m) => ({ ...m, available: true })),
          );
          if (disabledMatch) {
            const originalDisabled = unavailableOdModels.find((m) => m.id === disabledMatch.id) ?? disabledMatch;
            throw buildUnavailableModelError(originalDisabled);
          }
        }
        compat = compatibleMediaFallback(enabled, fallbackModality, resolvedId, explicitProviderId);
        if (!compat) throw new NoAccountModelError(fallbackModality);
      }
    }

    if (fallbackModality !== 'video') {
      compat ??= enabled.find((p) => p.kind === 'openai-compatible' && p.baseUrl);
    }
    if (compat) {
      const compatDefault =
        fallbackModality === 'text'
          ? compat.defaultTextModel || resolvedId
          : fallbackModality === 'image'
            ? compat.defaultImageModel || resolvedId
            : compat.defaultAudioModel || resolvedId;
      return {
        model: {
          id: compatDefault,
          name: compatDefault,
          displayName: compatDefault,
          providerId: compat.id,
          providerKind: 'openai-compatible',
          modality: fallbackModality,
          categories: [],
          costTier: 'standard',
        },
        provider: compat,
      };
    }

    if (atlas) {
      return {
        model: curated ?? {
          id: resolvedId,
          name: resolvedId,
          displayName: resolvedId,
          providerId: atlas.id,
          providerKind: 'atlascloud',
          modality: fallbackModality,
          categories: [],
          costTier: 'standard',
        },
        provider: atlas,
      };
    }

    throw new MissingProviderCredentialsError(`No enabled provider available for model "${rawId || fallbackModality}". Configure AtlasCloud API key or sign in to OpenDesign in Settings.`);
  }

  async generateText(req: TextGenerationRequest): Promise<TextGenerationResult> {
    const requested = req.model || (await this.getUserSettings()).defaultModels?.text;
    let resolved: { model: ModelDescriptor; provider: ProviderConfig };
    try {
      resolved = await this.resolveModel(requested, 'text', req.providerId, req.signal);
    } catch (error) {
      if (!req.model && error instanceof ModelUnavailableError) {
        resolved = await this.resolveModel(undefined, 'text', req.providerId, req.signal);
      } else {
        throw error;
      }
    }
    const { model, provider } = resolved;
    checkProviderSupport(provider, 'text');
    await req.beforeDispatch?.();

    if (provider.kind === 'atlascloud') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('AtlasCloud API key is missing. Set ATLASCLOUD_API_KEY or configure it in Settings.');
      const res = await generateAtlasText({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        messages: req.messages,
        tools: req.tools,
        temperature: req.temperature,
        maxTokens: req.maxTokens,
        stream: req.stream,
        responseFormat: req.responseFormat,
        onDelta: req.onDelta,
        signal: req.signal,
      });
      return {
        ...res,
        modelId: model.id,
        providerId: provider.id,
        estimatedCostUsd: computeEstimatedCostUsd(model.id),
      };
    }

    if (provider.kind === 'openai-compatible') {
      if (!provider.baseUrl) throw new Error(`Provider "${provider.id}" is missing baseUrl.`);
      const res = await generateCompatibleText({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        conversationKey: req.conversationKey,
        model: model.id,
        messages: req.messages,
        tools: req.tools,
        temperature: req.temperature,
        maxTokens: req.maxTokens,
        stream: req.stream,
        responseFormat: req.responseFormat,
        onDelta: req.onDelta,
        signal: req.signal,
      });
      return {
        ...res,
        modelId: model.id,
        providerId: provider.id,
        estimatedCostUsd: 0,
      };
    }

    if (provider.kind === 'opendesign-account') {
      const scope = await this.getOpenDesignScopeOptions();
      const res = await generateOpenDesignText({ ...req, model: model.id, ...scope });
      return {
        ...res,
        modelId: model.id,
        providerId: provider.id,
        estimatedCostUsd: estimateModelGenerationCostUsd(model, {
          actualCostUsd: res.usage?.costUsd,
          totalTokens: res.usage?.totalTokens,
        }),
      };
    }

    throw new Error(`Provider "${provider.id}" (${provider.kind}) does not support text generation.`);
  }

  async generateImage(req: ImageGenerationRequest): Promise<MediaGenerationResult> {
    const { model, provider } = await this.resolveModel(
      req.model, 'image', req.requiredProviderId ?? req.providerId, req.signal, req.requiredProviderId !== undefined,
    );
    checkProviderSupport(provider, 'image');
    // OpenDesign validates the catalog and uploads references before submitting a task.
    if (provider.kind !== 'opendesign-account') await req.beforeDispatch?.();

    if (provider.kind === 'atlascloud') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('AtlasCloud API key is missing.');
      const res = await generateAtlasImage({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        prompt: req.prompt,
        negativePrompt: req.negativePrompt,
        aspectRatio: req.aspectRatio,
        resolution: req.resolution,
        referenceImages: req.referenceImages,
        extraParams: req.extraParams,
        onProgress: req.onProgress,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: computeEstimatedCostUsd(model.id, { count: outputs.length }),
        outputs,
      };
    }

    if (provider.kind === 'opendesign-account') {
      const scope = await this.getOpenDesignScopeOptions();
      const res = await generateOpenDesignImage({
        beforeDispatch: req.beforeDispatch,
        model: model.id,
        prompt: req.prompt,
        aspectRatio: req.aspectRatio,
        resolution: req.resolution,
        referenceImages: req.referenceImages,
        idempotencyKey: req.idempotencyKey,
        ...scope,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.taskId,
        estimatedCostUsd: estimateModelGenerationCostUsd(model, {
          actualCostUsd: res.actualCostUsd,
          count: outputs.length,
        }),
        outputs,
      };
    }

    if (provider.kind === 'openai-compatible') {
      if (!provider.baseUrl) throw new Error(`Provider "${provider.id}" is missing baseUrl.`);
      const imgs = await generateCompatibleImage({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        prompt: req.prompt,
        signal: req.signal,
      });
      const outputs = await saveOutputIfRequested(imgs, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'fal') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('fal API key is missing.');
      const res = await generateFalMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'image',
        prompt: req.prompt,
        image: req.referenceImages?.[0],
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.requestId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'wavespeed') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('WaveSpeed API key is missing.');
      const res = await generateWaveSpeedMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'image',
        prompt: req.prompt,
        image: req.referenceImages?.[0],
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'local-video') {
      const res = await generateLocalImage({
        baseUrl: provider.baseUrl || DEFAULT_LOCAL_H3_URL,
        apiKey: provider.apiKey,
        notes: provider.notes,
        model: model.id,
        prompt: req.prompt,
        aspectRatio: req.aspectRatio,
        resolution: req.resolution,
        signal: req.signal,
        onProgress: req.onProgress,
      });
      const outputs = await saveOutputIfRequested(res.outputs, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    throw new Error(`Provider "${provider.id}" does not support image generation.`);
  }

  async generateVideo(req: VideoGenerationRequest): Promise<MediaGenerationResult> {
    const { model, provider } = await this.resolveModel(
      req.model, 'video', req.requiredProviderId ?? req.providerId, req.signal, req.requiredProviderId !== undefined,
    );
    checkProviderSupport(provider, 'video', model.id);
    const referenceOnly = normalizeVideoMode(req.mode) === 'reference-to-video';
    const engine = provider.kind === 'local-video' ? detectLocalVideoEngine(provider) : undefined;
    const singleInput = provider.kind === 'fal' || provider.kind === 'wavespeed' || engine === 'sglang';
    if (referenceOnly && (singleInput || engine === 'comfyui' || engine === 'freevideo') && (req.referenceImages?.length ?? 0) > 1) {
      throw new Error('当前视频通道仅支持一张参考图，请移除多余图片或切换到支持多参考图的通道。');
    }
    const image = referenceOnly && singleInput ? req.referenceImages?.[0] : req.image;
    if (provider.kind === 'openai-compatible' && provider.baseUrl) {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('Volcengine Ark API key is missing.');
      const result = await generateArkVideo({ ...req, baseUrl: provider.baseUrl, apiKey: provider.apiKey, model: model.id }, this.arkTasks);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: result.predictionId,
        estimatedCostUsd: 0,
        outputs: await saveOutputIfRequested(result.outputs, req.saveToPath),
      };
    }

    if (provider.kind !== 'opendesign-account') await req.beforeDispatch?.();
    if (provider.kind === 'atlascloud') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('AtlasCloud API key is missing.');
      const res = await generateAtlasVideo({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        referenceOnly,
        prompt: req.prompt,
        image: req.image,
        lastImage: req.lastImage,
        referenceImages: req.referenceImages,
        video: req.video,
        audio: req.audio,
        duration: req.duration,
        resolution: req.resolution,
        aspectRatio: req.aspectRatio,
        generateAudio: req.generateAudio,
        extraParams: req.extraParams,
        onProgress: req.onProgress,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: computeEstimatedCostUsd(model.id, { durationSec: req.duration ?? 5 }),
        outputs,
      };
    }

    if (provider.kind === 'opendesign-account') {
      const scope = await this.getOpenDesignScopeOptions();
      const res = await generateOpenDesignVideo({
        beforeDispatch: req.beforeDispatch,
        model: model.id,
        prompt: req.prompt,
        image: req.image,
        lastImage: req.lastImage,
        referenceImages: req.referenceImages,
        video: req.video,
        duration: req.duration,
        resolution: req.resolution,
        aspectRatio: req.aspectRatio,
        generateAudio: req.generateAudio,
        idempotencyKey: req.idempotencyKey,
        ...scope,
        signal: req.signal,
      });
      const outputs = await saveOutputIfRequested(
        res.buffers.map((buffer) => ({ buffer, mimeType: 'video/mp4' })),
        req.saveToPath,
      );
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.taskId,
        estimatedCostUsd: estimateModelGenerationCostUsd(model, {
          actualCostUsd: res.actualCostUsd,
          durationSec: req.duration ?? 5,
          count: outputs.length,
        }),
        outputs,
      };
    }

    if (provider.kind === 'fal') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('fal API key is missing.');
      const res = await generateFalMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'video',
        prompt: req.prompt,
        image,
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.requestId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'wavespeed') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('WaveSpeed API key is missing.');
      const res = await generateWaveSpeedMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'video',
        prompt: req.prompt,
        image,
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'local-video') {
      const res = await generateLocalVideo({
        baseUrl: provider.baseUrl || DEFAULT_LOCAL_H3_URL,
        apiKey: provider.apiKey,
        notes: provider.notes,
        model: model.id,
        prompt: req.prompt,
        image,
        lastImage: req.lastImage,
        referenceImages: req.referenceImages,
        duration: req.duration,
        resolution: req.resolution,
        aspectRatio: req.aspectRatio,
        seed: typeof req.extraParams?.seed === 'number' ? req.extraParams.seed : undefined,
        signal: req.signal,
        onProgress: req.onProgress,
      });
      const outputs = await saveOutputIfRequested(res.outputs, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    throw new Error(`Provider "${provider.id}" does not support video generation.`);
  }

  async generateAudio(req: AudioGenerationRequest): Promise<MediaGenerationResult> {
    const { model, provider } = await this.resolveModel(
      req.model, 'audio', req.requiredProviderId ?? req.providerId, req.signal, req.requiredProviderId !== undefined,
    );
    checkProviderSupport(provider, 'audio');
    if (provider.kind !== 'opendesign-account') await req.beforeDispatch?.();

    if (provider.kind === 'atlascloud') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('AtlasCloud API key is missing.');
      const res = await generateAtlasAudio({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        prompt: req.prompt,
        voice: req.voice,
        duration: req.duration,
        categories: model.categories,
        extraParams: req.extraParams,
        onProgress: req.onProgress,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: computeEstimatedCostUsd(model.id, { count: outputs.length }),
        outputs,
      };
    }

    if (provider.kind === 'opendesign-account') {
      const scope = await this.getOpenDesignScopeOptions();
      const res = await generateOpenDesignAudio({
        beforeDispatch: req.beforeDispatch,
        model: model.id,
        prompt: req.prompt,
        voice: req.voice,
        duration: req.duration,
        categories: model.categories,
        idempotencyKey: req.idempotencyKey,
        ...scope,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.taskId,
        estimatedCostUsd: estimateModelGenerationCostUsd(model, {
          actualCostUsd: res.actualCostUsd,
          durationSec: req.duration,
          charCount: req.prompt.length,
          count: outputs.length,
        }),
        outputs,
      };
    }

    if (provider.kind === 'openai-compatible') {
      if (!provider.baseUrl) throw new Error(`Provider "${provider.id}" is missing baseUrl.`);
      const speech = await generateCompatibleSpeech({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: model.id,
        input: req.prompt,
        voice: req.voice,
        signal: req.signal,
      });
      const outputs = await saveOutputIfRequested([speech], req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'fal') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('fal API key is missing.');
      const res = await generateFalMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'audio',
        prompt: req.prompt,
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.requestId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    if (provider.kind === 'wavespeed') {
      if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('WaveSpeed API key is missing.');
      const res = await generateWaveSpeedMedia({
        apiKey: provider.apiKey,
        model: model.id,
        modality: 'audio',
        prompt: req.prompt,
        extraParams: req.extraParams,
        baseUrl: provider.baseUrl,
        signal: req.signal,
      });
      const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
      const outputs = await saveOutputIfRequested(downloaded, req.saveToPath);
      return {
        modelId: model.id,
        providerId: provider.id,
        predictionId: res.predictionId,
        estimatedCostUsd: 0,
        outputs,
      };
    }

    throw new Error(`Provider "${provider.id}" does not support audio generation.`);
  }
}

let defaultProviderService: ProviderService | null = null;

export function getProviderService(): ProviderService {
  if (!defaultProviderService) {
    defaultProviderService = new ProviderService();
  }
  return defaultProviderService;
}

/**
 * Adapts `ProviderService` to `WorkflowExecutor`'s `ProviderGatewayLike` interface.
 */
export function createWorkflowProviderAdapter(service: ProviderService = getProviderService()) {
  return {
    checksDispatch: true,
    async generateText(input: {
      beforeDispatch?: () => Promise<void>;
      model?: string;
      providerId?: string;
      conversationKey?: string;
      prompt: string;
      systemPrompt?: string;
      temperature?: number;
      maxTokens?: number;
      responseFormatJson?: boolean;
      signal?: AbortSignal;
    }) {
      const messages: ChatMessage[] = [];
      if (input.systemPrompt?.trim()) {
        messages.push({ role: 'system', content: input.systemPrompt });
      }
      messages.push({ role: 'user', content: input.prompt });
      const res = await service.generateText({
        beforeDispatch: input.beforeDispatch,
        model: input.model,
        providerId: input.providerId,
        conversationKey: input.conversationKey,
        messages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        signal: input.signal,
        ...(input.responseFormatJson ? { responseFormat: { type: 'json_object' } } : {}),
      });
      return {
        text: res.content,
        model: res.modelId,
        providerId: res.providerId,
        costUsd: res.estimatedCostUsd,
      };
    },

    async generateImage(input: {
      beforeDispatch?: () => Promise<void>;
      requiredProviderId?: string;
      model?: string;
      providerId?: string;
      prompt: string;
      negativePrompt?: string;
      aspectRatio?: string;
      resolution?: string;
      imagePaths?: string[];
      seed?: number;
      mode?: string;
      idempotencyKey?: string;
      signal?: AbortSignal;
    }) {
      const res = await service.generateImage({
        beforeDispatch: input.beforeDispatch,
        requiredProviderId: input.requiredProviderId,
        model: input.model,
        providerId: input.providerId,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
        aspectRatio: input.aspectRatio,
        resolution: input.resolution,
        referenceImages: input.imagePaths,
        extraParams: input.seed !== undefined ? { seed: input.seed } : undefined,
        idempotencyKey: input.idempotencyKey,
        signal: input.signal,
      });
      return {
        outputs: res.outputs.map((o) => ({
          buffer: o.buffer,
          mimeType: o.mimeType,
          url: o.sourceUrl,
        })),
        model: res.modelId,
        providerId: res.providerId,
        costUsd: res.estimatedCostUsd,
      };
    },

    async generateVideo(input: {
      beforeDispatch?: () => Promise<void>;
      requiredProviderId?: string;
      model?: string;
      providerId?: string;
      prompt: string;
      negativePrompt?: string;
      aspectRatio?: string;
      resolution?: string;
      durationSec?: number;
      generateAudio?: boolean;
      firstFramePath?: string;
      lastFramePath?: string;
      referenceImagePaths?: string[];
      videoPath?: string;
      audioPath?: string;
      mode?: string;
      seed?: number;
      idempotencyKey?: string;
      signal?: AbortSignal;
    }) {
      const res = await service.generateVideo({
        beforeDispatch: input.beforeDispatch,
        requiredProviderId: input.requiredProviderId,
        model: input.model,
        mode: input.mode,
        providerId: input.providerId,
        prompt: input.prompt,
        image: input.firstFramePath,
        lastImage: input.lastFramePath,
        referenceImages: input.referenceImagePaths,
        video: input.videoPath,
        audio: input.audioPath,
        duration: input.durationSec,
        resolution: input.resolution,
        aspectRatio: input.aspectRatio,
        generateAudio: input.generateAudio,
        extraParams: {
          ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
          ...(input.seed !== undefined ? { seed: input.seed } : {}),
        },
        idempotencyKey: input.idempotencyKey,
        signal: input.signal,
      });
      return {
        outputs: res.outputs.map((o) => ({
          buffer: o.buffer,
          mimeType: o.mimeType,
          url: o.sourceUrl,
        })),
        model: res.modelId,
        providerId: res.providerId,
        costUsd: res.estimatedCostUsd,
      };
    },

    async generateAudio(input: {
      beforeDispatch?: () => Promise<void>;
      requiredProviderId?: string;
      model?: string;
      providerId?: string;
      prompt?: string;
      text?: string;
      voiceId?: string;
      mode?: string;
      durationSec?: number;
      idempotencyKey?: string;
      signal?: AbortSignal;
    }) {
      const promptText = (input.text || input.prompt || '').trim();
      const res = await service.generateAudio({
        beforeDispatch: input.beforeDispatch,
        requiredProviderId: input.requiredProviderId,
        model: input.model,
        providerId: input.providerId,
        prompt: promptText,
        voice: input.voiceId,
        duration: input.durationSec,
        idempotencyKey: input.idempotencyKey,
        signal: input.signal,
      });
      return {
        outputs: res.outputs.map((o) => ({
          buffer: o.buffer,
          mimeType: o.mimeType,
          url: o.sourceUrl,
        })),
        model: res.modelId,
        providerId: res.providerId,
        costUsd: res.estimatedCostUsd,
      };
    },
  };
}
