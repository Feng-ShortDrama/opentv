import type { ModelDescriptor, ModelModality, ProviderConfig, ProviderKind } from '../../shared/types.ts';
import { buildProviderConnectionFailure, classifyProviderConnectionError } from '../../shared/provider-errors.ts';
import { downloadMediaOutput } from './atlascloud.ts';
import { checkSavedKey } from './desktop-secrets.ts';
import { MissingProviderCredentialsError, ModelUnavailableError } from './errors.ts';
import { DEFAULT_IMAGINEART_BASE_URL, generateImagineArtMedia, listImagineArtModels, prepareImagineArtInput } from './imagineart.ts';
import type { ImagineArtMediaOptions } from './imagineart.ts';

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

function imagineArtImageOptions(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtMediaRequest & { referenceImages?: Array<string | Buffer> },
): ImagineArtMediaOptions {
  if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('ImagineArt API key is missing.');
  return {
    apiKey: provider.apiKey,
    model: model.id,
    modality: 'image',
    prompt: req.prompt,
    images: req.referenceImages,
    aspectRatio: req.aspectRatio,
    resolution: req.resolution,
    extraParams: req.extraParams,
    baseUrl: provider.baseUrl,
    signal: req.signal,
  };
}

export async function validateImagineArtImage(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtMediaRequest & { referenceImages?: Array<string | Buffer> },
) {
  await prepareImagineArtInput(imagineArtImageOptions(provider, model, req));
}

export async function generateImagineArtImage<T>(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtMediaRequest & { referenceImages?: Array<string | Buffer> },
  save: SaveOutputs<T>,
) {
  const res = await generateImagineArtMedia(imagineArtImageOptions(provider, model, req));
  return finishImagineArt(provider, model, res, req, save);
}

type ImagineArtVideoRequest = ImagineArtMediaRequest & {
  referenceImages?: Array<string | Buffer>;
  lastImage?: string | Buffer;
  audio?: string | Buffer;
  video?: string | Buffer;
  duration?: number;
  generateAudio?: boolean;
};

function imagineArtVideoOptions(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtVideoRequest,
  image: string | Buffer | undefined,
): ImagineArtMediaOptions {
  if (!provider.apiKey?.trim()) throw new MissingProviderCredentialsError('ImagineArt API key is missing.');
  // In reference-to-video mode the store passes the first reference as
  // `image`; keep the remaining references instead of dropping them.
  const references = req.referenceImages ?? [];
  const extraReferences = image && references[0] === image ? references.slice(1) : references;
  return {
    apiKey: provider.apiKey,
    model: model.id,
    modality: 'video',
    prompt: req.prompt,
    image,
    images: extraReferences,
    lastImage: req.lastImage,
    audio: req.audio,
    video: req.video,
    aspectRatio: req.aspectRatio,
    resolution: req.resolution,
    duration: req.duration,
    generateAudio: req.generateAudio,
    extraParams: req.extraParams,
    baseUrl: provider.baseUrl,
    signal: req.signal,
  };
}

export async function validateImagineArtVideo(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtVideoRequest,
  image: string | Buffer | undefined,
) {
  await prepareImagineArtInput(imagineArtVideoOptions(provider, model, req, image));
}

export async function generateImagineArtVideo<T>(
  provider: ProviderConfig,
  model: ModelDescriptor,
  req: ImagineArtVideoRequest,
  image: string | Buffer | undefined,
  save: SaveOutputs<T>,
) {
  const res = await generateImagineArtMedia(imagineArtVideoOptions(provider, model, req, image));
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

// ImagineArt only accepts public HTTPS media URLs. Reject local canvas
// files during workflow preflight, before earlier paid nodes run, instead
// of failing when the run reaches this node.
export function checkImagineArtLocalMedia(
  modelId: string,
  label: string,
  media: Array<string | undefined>,
) {
  const local = media.find((value) => value !== undefined && value.trim() !== '' &&
    !/^https:\/\//i.test(value.trim()));
  if (local !== undefined) {
    throw new ModelUnavailableError(
      modelId || 'imagineart',
      `${label}: ImagineArt needs public https:// URLs for input media, so local canvas files cannot be used yet. Remove the local input or choose another provider.`,
    );
  }
}
