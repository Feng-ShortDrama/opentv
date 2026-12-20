import type { ModelDescriptor, ModelModality, ProviderConfig, ProviderKind } from '../../shared/types.ts';
import { buildProviderConnectionFailure, classifyProviderConnectionError } from '../../shared/provider-errors.ts';
import { downloadMediaOutput } from './atlascloud.ts';
import { checkSavedKey } from './desktop-secrets.ts';
import { MissingProviderCredentialsError } from './errors.ts';
import { DEFAULT_IMAGINEART_BASE_URL, generateImagineArtMedia, listImagineArtModels } from './imagineart.ts';

// ImagineArt wiring for ProviderService, kept out of store.ts so the store
// stays inside its size budget. The client itself lives in imagineart.ts.

export function imagineArtDefaultProvider(env: NodeJS.ProcessEnv, now: string): ProviderConfig {
  const apiKey = env.IMAGINE_API_KEY?.trim() || '';
  return {
    id: 'imagineart',
    kind: 'imagineart',
    name: 'ImagineArt',
    enabled: Boolean(apiKey),
    baseUrl: DEFAULT_IMAGINEART_BASE_URL,
    ...(apiKey ? { apiKey } : {}),
    defaultImageModel: 'imagineart:imagineart-2.0',
    notes: 'ImagineArt image and video models, plus partner models (Kling, Seedance, Nano Banana) through one key.',
    updatedAt: now,
  };
}

export async function testImagineArtConnection(apiKey: string | undefined, baseUrl: string | undefined, started: number) {
  let catalogError: unknown;
  const models = await listImagineArtModels({
    apiKey,
    baseUrl,
    preview: true,
    onCatalogError: (error) => { catalogError = error; },
  });
  const failure = !models.length && catalogError !== undefined && classifyProviderConnectionError(catalogError)
    ? buildProviderConnectionFailure(catalogError, {
        providerKind: 'imagineart',
        baseUrl,
        apiKey,
        latencyMs: Date.now() - started,
      })
    : undefined;
  return { models, failure };
}

export function resolveImagineArtModel(
  providers: ProviderConfig[],
  pinned: ProviderConfig | undefined,
  pickProvider: (id: string, kind: ProviderKind) => ProviderConfig | undefined,
  resolvedId: string,
  modality: ModelModality,
): { model: ModelDescriptor; provider: ProviderConfig } {
  if (pinned?.kind !== 'imagineart') checkSavedKey(providers, 'imagineart');
  const provider = pinned?.kind === 'imagineart' ? pinned : pickProvider('imagineart', 'imagineart');
  if (!provider?.apiKey?.trim()) throw new MissingProviderCredentialsError('ImagineArt API key is missing.');
  return {
    model: {
      id: resolvedId,
      name: resolvedId,
      displayName: resolvedId,
      providerId: provider.id,
      providerKind: 'imagineart',
      modality,
      categories: [],
      costTier: 'standard',
    },
    provider,
  };
}

interface ImagineArtMediaRequest {
  prompt: string;
  aspectRatio?: string;
  resolution?: string;
  extraParams?: Record<string, unknown>;
  saveToPath?: string;
  signal?: AbortSignal;
}

type SaveOutputs<T> = (outputs: T[], saveToPath?: string) => Promise<T[]>;

async function finishImagineArt<T>(
  provider: ProviderConfig,
  model: ModelDescriptor,
  res: { urls: string[]; predictionId?: string },
  req: ImagineArtMediaRequest,
  save: SaveOutputs<T>,
) {
  const downloaded = await Promise.all(res.urls.map((u) => downloadMediaOutput(u, { signal: req.signal })));
  return {
    modelId: model.id,
    providerId: provider.id,
    predictionId: res.predictionId,
    estimatedCostUsd: 0,
    outputs: await save(downloaded as T[], req.saveToPath),
  };
}

export async function generateImagineArtImage<T>(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtMediaRequest & { referenceImages?: Array<string | Buffer> },
  save: SaveOutputs<T>,
) {
  if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('ImagineArt API key is missing.');
  const res = await generateImagineArtMedia({
    apiKey: provider.apiKey,
    model: model.id,
    modality: 'image',
    prompt: req.prompt,
    image: req.referenceImages?.[0],
    aspectRatio: req.aspectRatio,
    resolution: req.resolution,
    extraParams: req.extraParams,
    baseUrl: provider.baseUrl,
    signal: req.signal,
  });
  return finishImagineArt(provider, model, res, req, save);
}

export async function generateImagineArtVideo<T>(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtMediaRequest & {
    lastImage?: string | Buffer;
    audio?: string | Buffer;
    duration?: number;
    generateAudio?: boolean;
  },
  image: string | Buffer | undefined,
  save: SaveOutputs<T>,
) {
  if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('ImagineArt API key is missing.');
  const res = await generateImagineArtMedia({
    apiKey: provider.apiKey,
    model: model.id,
    modality: 'video',
    prompt: req.prompt,
    image,
    lastImage: req.lastImage,
    audio: req.audio,
    aspectRatio: req.aspectRatio,
    resolution: req.resolution,
    duration: req.duration,
    generateAudio: req.generateAudio,
    extraParams: req.extraParams,
    baseUrl: provider.baseUrl,
    signal: req.signal,
  });
  return finishImagineArt(provider, model, res, req, save);
}

// Modality guard that runs before credential resolution, so a missing or
// disabled ImagineArt provider still reports the unsupported modality
// instead of a missing-provider error. Never invokes dispatch hooks.
export function checkImagineArtPreflight(modelId: string | undefined, providerId: string | undefined, modality: ModelModality) {
  if ((modality === 'text' || modality === 'audio') &&
    (providerId === 'imagineart' || modelId?.startsWith('imagineart:'))) {
    throw new MissingProviderCredentialsError(`Provider "imagineart" does not support ${modality} generation.`);
  }
}
