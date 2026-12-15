import type {
  AspectRatio,
  CanvasNodeData,
  ModelDescriptor,
  ModelModality,
  ModelOutputProfile,
  NodeType,
} from './types.ts';

const DEFAULT_VIDEO_DURATIONS = [4, 5, 8, 10];
const DEFAULT_VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'];
const DEFAULT_IMAGE_RESOLUTIONS = ['1K', '2K', '4K'];
const DEFAULT_ASPECT_RATIOS: AspectRatio[] = ['auto', '9:16', '16:9', '1:1'];
const COMMON_ASPECT_ORDER = ['auto', '9:16', '16:9', '1:1', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9', '9:21'];

export function isModelAvailable(
  model?: Pick<ModelDescriptor, 'available'> | null,
): boolean {
  return model != null && model.available !== false;
}

const EXCLUSIVE_FRAME_MODELS = new Map([
  ['opendesign:happywan', 'HappyWan'],
  ['alibaba/happywan/image-to-video', 'HappyWan'],
  ['opendesign:magi-2', 'Magi-2'],
  ['sand-ai/magi-2/image-to-video', 'Magi-2'],
]);

export function getFrameReferenceConflictModel(modelId?: string, model?: ModelDescriptor): string | undefined {
  const known = EXCLUSIVE_FRAME_MODELS.get(modelId?.trim() ?? '');
  if (known) return known;
  const limit = model?.capabilities?.maxInputImages;
  if (limit !== undefined && limit <= 1) return model?.displayName || modelId;
  return undefined;
}

export function isVideoResolution(res?: string): boolean {
  return Boolean(res && /^\d+p$/i.test(res.trim()));
}

export function normalizeImageResolution(res?: string): string | undefined {
  if (!res) return undefined;
  const trimmed = res.trim();
  if (!trimmed || isVideoResolution(trimmed)) return undefined;
  const match = /^(\d+(?:\.\d+)?)k$/i.exec(trimmed);
  if (match) return `${match[1]}K`;
  return trimmed;
}

export function getActiveImageProfiles(
  model?: ModelDescriptor,
  mode?: string,
): { profiles: ModelOutputProfile[]; defaultProfile?: ModelOutputProfile } {
  const caps = model?.capabilities;
  if (!caps) return { profiles: [] };
  const isEdit = mode === 'image-to-image' || mode === 'edit' || mode === 'multi_ref_i2i';
  if (isEdit && caps.imageEditProfiles?.length) {
    return {
      profiles: caps.imageEditProfiles,
      defaultProfile: caps.defaultImageEditProfile ?? caps.defaultImageProfile,
    };
  }
  if (caps.imageProfiles?.length) {
    return {
      profiles: caps.imageProfiles,
      defaultProfile: caps.defaultImageProfile,
    };
  }
  return { profiles: [] };
}

function sortAspectRatios(ratios: string[]): string[] {
  const unique = Array.from(new Set(ratios.filter(Boolean)));
  return unique.sort((a, b) => {
    const ia = COMMON_ASPECT_ORDER.indexOf(a);
    const ib = COMMON_ASPECT_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

export function getAllowedAspectRatios(
  nodeType: NodeType,
  model?: ModelDescriptor,
  mode?: string,
): string[] {
  if (nodeType === 'audio') return [];
  if (nodeType === 'image') {
    const { profiles } = getActiveImageProfiles(model, mode);
    if (profiles.length > 0) {
      const ratios = profiles.map((p) => p.aspectRatio);
      return sortAspectRatios(['auto', ...ratios]);
    }
    if (model?.capabilities?.aspectRatios?.length) {
      const mapped = model.capabilities.aspectRatios.map((r) => (r === 'adaptive' ? 'auto' : r));
      return sortAspectRatios(mapped);
    }
    return [...DEFAULT_ASPECT_RATIOS];
  }
  if (nodeType === 'video') {
    if (model?.capabilities?.aspectRatios?.length) {
      const mapped = model.capabilities.aspectRatios.map((r) => (r === 'adaptive' ? 'auto' : r));
      return sortAspectRatios(mapped);
    }
    return [...DEFAULT_ASPECT_RATIOS];
  }
  return [...DEFAULT_ASPECT_RATIOS];
}

export function getAllowedResolutions(
  nodeType: NodeType,
  model?: ModelDescriptor,
  aspectRatio?: string,
  mode?: string,
): string[] {
  if (nodeType === 'image') {
    const { profiles } = getActiveImageProfiles(model, mode);
    if (profiles.length > 0) {
      const filtered =
        aspectRatio && aspectRatio !== 'auto'
          ? profiles.filter((p) => p.aspectRatio === aspectRatio)
          : profiles;
      const source = filtered.length > 0 ? filtered : profiles;
      const unique = Array.from(new Set(source.map((p) => p.resolution)));
      if (unique.length > 0) return unique;
    }
    if (model?.capabilities?.resolutions?.length) {
      return Array.from(new Set(model.capabilities.resolutions));
    }
    return [...DEFAULT_IMAGE_RESOLUTIONS];
  }
  if (nodeType === 'video') {
    if (model?.capabilities?.resolutions?.length) {
      return Array.from(new Set(model.capabilities.resolutions));
    }
    return [...DEFAULT_VIDEO_RESOLUTIONS];
  }
  return [];
}

export function getAllowedDurations(model?: ModelDescriptor): number[] {
  const durations = model?.capabilities?.durations;
  if (durations && durations.length > 0) {
    return Array.from(new Set(durations.filter((d) => Number.isFinite(d) && d > 0))).sort((a, b) => a - b);
  }
  return [...DEFAULT_VIDEO_DURATIONS];
}

export function getSpeechVoices(model?: ModelDescriptor): string[] {
  if (model?.capabilities?.voices?.length) return model.capabilities.voices;
  if (model?.providerKind === 'atlascloud' && model.id.startsWith('google/gemini-') && model.id.endsWith('-tts')) {
    return ['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Aoede'];
  }
  return [];
}

export function resolveSpeechVoice(model?: ModelDescriptor, ...candidates: unknown[]): string | undefined {
  const voices = getSpeechVoices(model);
  for (const candidate of [...candidates, model?.capabilities?.defaultVoice]) {
    if (typeof candidate === 'string' && voices.includes(candidate.trim())) return candidate.trim();
  }
  return voices[0];
}

export function speechVoiceLabel(id: string, isZh: boolean): string {
  const parts = /^(zh|en)_(female|male)_(.+)_uranus_bigtts$/.exec(id);
  if (!parts) return id.length > 16 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
  const [, language, gender, name] = parts;
  return isZh
    ? `${language === 'zh' ? '中文' : '英语'}${gender === 'female' ? '女声' : '男声'} · ${name}`
    : `${language.toUpperCase()} ${gender} · ${name}`;
}

export function findResolutionMatch(allowed: string[], candidate?: string): string | undefined {
  if (!candidate) return undefined;
  const exact = allowed.find((r) => r === candidate);
  if (exact) return exact;
  const lower = candidate.trim().toLowerCase();
  return allowed.find((r) => r.trim().toLowerCase() === lower);
}

export function pickClosestDuration(allowed: number[], candidate?: number, defaultDuration?: number): number {
  if (allowed.length === 0) return candidate ?? defaultDuration ?? 5;
  if (candidate !== undefined && allowed.includes(candidate)) return candidate;
  if (defaultDuration !== undefined && allowed.includes(defaultDuration)) return defaultDuration;
  if (candidate !== undefined) {
    // Pick nearest supported value, preferring <= candidate on ties so we never exceed tier caps
    let best = allowed[0];
    let bestDiff = Math.abs(allowed[0] - candidate);
    for (const val of allowed) {
      const diff = Math.abs(val - candidate);
      if (diff < bestDiff || (diff === bestDiff && val < best)) {
        best = val;
        bestDiff = diff;
      }
    }
    return best;
  }
  return allowed[0];
}

type NodeModelParams = Pick<CanvasNodeData, 'aspectRatio' | 'resolution' | 'durationSec' | 'voiceId' | 'speakerVoice'>;

export function reconcileNodeParamsForModel(
  nodeType: NodeType,
  current: NodeModelParams & Pick<CanvasNodeData, 'mode'>,
  model?: ModelDescriptor,
): NodeModelParams {
  const patch: NodeModelParams = {};
  if (nodeType === 'audio' && model) {
    const voice = resolveSpeechVoice(model, current.voiceId, current.speakerVoice);
    if (voice !== current.voiceId || voice !== current.speakerVoice) {
      return { voiceId: voice, speakerVoice: voice };
    }
  }
  if (nodeType !== 'image' && nodeType !== 'video') return patch;

  const caps = model?.capabilities;
  const allowedRatios = getAllowedAspectRatios(nodeType, model, current.mode);

  let effectiveRatio: string | undefined = current.aspectRatio;
  if (allowedRatios.length > 0 && effectiveRatio && !allowedRatios.includes(effectiveRatio)) {
    const defRatioRaw =
      nodeType === 'image'
        ? getActiveImageProfiles(model, current.mode).defaultProfile?.aspectRatio ?? caps?.defaultAspectRatio
        : caps?.defaultAspectRatio;
    const defRatio = defRatioRaw === 'adaptive' ? 'auto' : defRatioRaw;
    const nextRatio = (defRatio && allowedRatios.includes(defRatio) ? defRatio : allowedRatios[0]) as AspectRatio;
    patch.aspectRatio = nextRatio;
    effectiveRatio = nextRatio;
  }

  if (nodeType === 'image') {
    const { profiles, defaultProfile } = getActiveImageProfiles(model, current.mode);
    const allowedRes = getAllowedResolutions('image', model, effectiveRatio, current.mode);
    const normalizedCurrent = normalizeImageResolution(current.resolution);
    const matchedRes = findResolutionMatch(allowedRes, normalizedCurrent);

    if (matchedRes) {
      if (current.resolution !== matchedRes) {
        patch.resolution = matchedRes;
      }
    } else if (
      allowedRes.length > 0 &&
      (profiles.length > 0 ||
        caps?.resolutions?.length ||
        model?.providerKind === 'opendesign-account' ||
        isVideoResolution(current.resolution) ||
        !current.resolution)
    ) {
      const preferredDefault =
        findResolutionMatch(allowedRes, defaultProfile?.resolution) ??
        findResolutionMatch(allowedRes, caps?.defaultResolution) ??
        allowedRes[0];
      if (preferredDefault && current.resolution !== preferredDefault) {
        patch.resolution = preferredDefault;
      }
    }
    return patch;
  }

  // Video node
  if (caps?.resolutions?.length) {
    const allowedRes = getAllowedResolutions('video', model);
    const matchedRes = findResolutionMatch(allowedRes, current.resolution);
    if (matchedRes) {
      if (current.resolution !== matchedRes) {
        patch.resolution = matchedRes;
      }
    } else {
      const nextRes = findResolutionMatch(allowedRes, caps.defaultResolution) ?? allowedRes[0];
      if (nextRes && current.resolution !== nextRes) {
        patch.resolution = nextRes;
      }
    }
  }

  if (caps?.durations?.length) {
    const allowedDurations = getAllowedDurations(model);
    if (current.durationSec === undefined || !allowedDurations.includes(current.durationSec)) {
      const nextDur =
        caps.defaultDuration !== undefined && allowedDurations.includes(caps.defaultDuration)
          ? caps.defaultDuration
          : pickClosestDuration(allowedDurations, current.durationSec, caps.defaultDuration);
      if (nextDur !== current.durationSec) {
        patch.durationSec = nextDur;
      }
    }
  }

  return patch;
}

const MODE_SEGMENTS = new Set([
  'text-to-image',
  'image-to-image',
  'edit',
  'text-to-video',
  'image-to-video',
  'first-last-frame-to-video',
  'reference-to-video',
  'video-extend',
  'text-to-speech',
  'text-to-sound-effects',
  'text-to-music',
  'tts',
  'i2v',
  't2v',
  't2i',
  'i2i',
]);

function normalizeModelSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/^opendesign:/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractCoreModelSlug(modelId: string): string {
  const clean = modelId.trim().replace(/^opendesign:/i, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return normalizeModelSlug(parts[0]);
  const last = parts[parts.length - 1].toLowerCase();
  if (parts.length >= 3 && MODE_SEGMENTS.has(last)) {
    return normalizeModelSlug(parts[parts.length - 2]);
  }
  if (parts.length === 2 && !MODE_SEGMENTS.has(last)) {
    return normalizeModelSlug(parts[1]);
  }
  return normalizeModelSlug(parts[parts.length - 1]);
}

function stripVersionSuffixTokens(slug: string): string {
  return slug
    .replace(/-preview$/, '')
    .replace(/-\d{6}$/, '')
    .replace(/^doubao-/, '');
}

/**
 * Matches a requested (typically curated/AtlasCloud) model ID or alias to its equivalent
 * model in the currently signed-in OpenDesign catalog.
 *
 * Returns undefined when no equivalent OpenDesign model exists (e.g. `minimax/h3-developer`),
 * rather than silently falling back to an unrelated model.
 */
export function matchOpenDesignModel(
  rawId: string,
  resolvedId: string,
  modality: ModelModality,
  odModels: ModelDescriptor[],
): ModelDescriptor | undefined {
  const candidates = odModels.filter((m) => m.modality === modality && isModelAvailable(m));
  if (candidates.length === 0) return undefined;

  const queries = Array.from(new Set([rawId, resolvedId].map((s) => s.trim()).filter(Boolean)));
  if (queries.length === 0) return undefined;

  // 1. Direct exact ID match (`opendesign:<slug>` or bare `<slug>`).
  for (const q of queries) {
    const qLower = q.toLowerCase();
    const direct = candidates.find(
      (m) => m.id.toLowerCase() === qLower || m.id.toLowerCase() === `opendesign:${qLower}`,
    );
    if (direct) return direct;
  }

  // 2. Normalized core slug match (e.g. `google/nano-banana-3/text-to-image` -> `nano-banana-3`).
  const coreSlugs = Array.from(new Set(queries.map(extractCoreModelSlug).filter(Boolean)));
  for (const slug of coreSlugs) {
    const exactSlug = candidates.find((m) => normalizeModelSlug(m.id) === slug);
    if (exactSlug) return exactSlug;
  }

  // 3. Stripped-suffix family match (e.g. `seedance-2.5` -> `doubao-seedance-2-5-260628`,
  //    `kling-4.5` -> `kling-4-5-preview`). Prefer non-flash/non-lite unless requested.
  for (const slug of coreSlugs) {
    const wantsFlash = slug.includes('flash');
    const wantsLite = slug.includes('lite');
    const wantsPro = slug.includes('pro');
    const slugStripped = stripVersionSuffixTokens(slug);
    const familyMatches = candidates.filter((m) => {
      const mSlug = normalizeModelSlug(m.id);
      const mStripped = stripVersionSuffixTokens(mSlug);
      return mStripped === slugStripped || (slugStripped.length >= 5 && mStripped.startsWith(`${slugStripped}-`));
    });
    if (familyMatches.length > 0) {
      familyMatches.sort((a, b) => {
        const aSlug = normalizeModelSlug(a.id);
        const bSlug = normalizeModelSlug(b.id);
        const score = (s: string) =>
          (s.includes('flash') === wantsFlash ? 0 : 2) +
          (s.includes('lite') === wantsLite ? 0 : 2) +
          (s.includes('pro') === wantsPro ? 0 : 1) +
          s.length * 0.01;
        return score(aSlug) - score(bSlug);
      });
      return familyMatches[0];
    }
  }

  // 4. Audio sub-modality mapping (SFX / Music / default generic TTS).
  if (modality === 'audio') {
    const joined = queries.join(' ').toLowerCase();
    if (joined.includes('sfx') || joined.includes('sound-effects') || joined.includes('sound_effects')) {
      return candidates.find((m) => m.categories.includes('TEXT-TO-SFX') || m.id.includes('sound'));
    }
    if (joined.includes('music')) {
      return candidates.find((m) => m.categories.includes('TEXT-TO-MUSIC') || m.id.includes('music'));
    }
    if (
      joined.includes('elevenlabs') ||
      joined.includes('byteplus') ||
      joined.includes('gemini-2.5-flash-tts')
    ) {
      if (joined.includes('elevenlabs')) {
        return candidates.find((m) => m.id.includes('elevenlabs') && m.categories.includes('TEXT-TO-SPEECH'));
      }
      if (joined.includes('byteplus')) {
        return candidates.find((m) => m.id.includes('byteplus'));
      }
      return candidates.find((m) => m.categories.includes('TEXT-TO-SPEECH'));
    }
  }

  return undefined;
}
