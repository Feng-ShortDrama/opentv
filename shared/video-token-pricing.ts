import type { ModelDescriptor } from './types.ts';

export interface VideoTokenOptions {
  aspectRatio?: string;
  hasVideoInput?: boolean;
  inputVideoSeconds?: number;
}

// AMR's Seedance video_tokens estimator uses a dimension table, including non-standard cinema sizes.
const dimensions: Record<string, Record<string, [number, number]>> = {
  '720p': { '16:9': [1280, 720], '4:3': [1112, 834], '1:1': [960, 960], '21:9': [1470, 630] },
  '1080p': { '16:9': [1920, 1080], '4:3': [1664, 1248], '1:1': [1440, 1440], '21:9': [2206, 946] },
  '4k': { '16:9': [3840, 2160], '4:3': [3326, 2494], '1:1': [2880, 2880], '21:9': [4398, 1886] },
};

export function quoteVideoTokensUsd(
  model: Pick<ModelDescriptor, 'videoTokenRatesUsd' | 'capabilities'> & { id?: string },
  resolution: string | undefined,
  opts: VideoTokenOptions & { durationSec?: number },
  count: number,
) {
  if (model.id !== 'opendesign:doubao-seedance-2-6-261215' || !resolution) return;
  const duration = opts.durationSec ?? model.capabilities?.defaultDuration;
  const input = opts.inputVideoSeconds ?? 0;
  const hasVideo = opts.hasVideoInput ?? input > 0;
  if (!duration || !Number.isSafeInteger(duration) || duration <= 0 ||
      !Number.isSafeInteger(input) || input < 0 || hasVideo !== (input > 0)) return;
  const rate = model.videoTokenRatesUsd?.[resolution]?.[hasVideo ? 'true' : 'false'];
  if (!rate || !Number.isFinite(rate) || rate <= 0) return;
  const aspect = opts.aspectRatio?.trim();
  const ratio = !aspect || aspect === 'adaptive' || aspect === '9:16' ? '16:9' : aspect === '3:4' ? '4:3' : aspect;
  const size = dimensions[resolution]?.[ratio];
  if (!Array.isArray(size)) return;
  const [width, height] = size;
  const fps = 24;
  const tokens = Math.floor(width * height * fps * (duration + input * 0.6) / 1024);
  const cost = rate * tokens * count / 1_000_000;
  if (Number.isSafeInteger(tokens) && Number.isFinite(cost) && cost > 0) return Number(cost.toFixed(6));
}
