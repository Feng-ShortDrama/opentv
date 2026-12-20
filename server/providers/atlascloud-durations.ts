import type { ModelDescriptor } from '../../shared/types.ts';
import type { AtlasCloudModelSchemaProperty } from './atlascloud.ts';
export function withDurationSchema(model: ModelDescriptor, schema: Record<string, AtlasCloudModelSchemaProperty> | null): ModelDescriptor {
  if (model.modality !== 'video' || !schema?.duration) return model;
  const durations = Array.from(new Set((schema.duration.enum ?? []).map(value => Number(value)).filter(value => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
  if (!durations.length) return model;
  const defaultDuration = typeof schema.duration.default === 'number' && durations.includes(schema.duration.default) ? schema.duration.default : durations[0];
  return { ...model, capabilities: { ...model.capabilities, durations, defaultDuration }, defaultParams: { ...model.defaultParams, duration: defaultDuration } };
}

export const ATLAS_VIDEO_TIMEOUT_CAP_MS = 1_800_000;
export function atlasVideoTimeoutMs(durationSec?: number): number {
  const seconds = Number.isFinite(durationSec) && (durationSec ?? 0) > 0 ? durationSec! : 5;
  return Math.min(ATLAS_VIDEO_TIMEOUT_CAP_MS, Math.max(300_000, 120_000 + seconds * 15_000));
}
