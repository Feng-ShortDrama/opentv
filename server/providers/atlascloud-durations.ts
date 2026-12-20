import type { ModelDescriptor } from '../../shared/types.ts';
import type { AtlasCloudModelSchemaProperty } from './atlascloud.ts';
export function withDurationSchema(model: ModelDescriptor, schema: Record<string, AtlasCloudModelSchemaProperty> | null): ModelDescriptor {
  if (model.modality !== 'video' || !schema?.duration) return model;
  const spec = schema.duration;
  const durations = Array.from(new Set((spec.enum ?? []).map(value => Number(value)).filter(value => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
  if (!durations.length && spec.minimum !== undefined && spec.maximum !== undefined) {
    const minimum = Math.max(1, Math.ceil(spec.minimum));
    const maximum = Math.min(120, Math.floor(spec.maximum));
    if (maximum >= minimum && maximum - minimum <= 120) {
      durations.push(...Array.from({ length: maximum - minimum + 1 }, (_, index) => minimum + index));
    }
  }
  if (!durations.length) return model;
  const schemaDefault = typeof spec.default === 'boolean' || spec.default === undefined ? undefined : Number(spec.default);
  const curatedDefault = model.capabilities?.defaultDuration ?? Number(model.defaultParams?.duration);
  const defaultDuration = [schemaDefault, curatedDefault].find(value => Number.isFinite(value) && durations.includes(value!)) ?? durations[0];
  return { ...model, capabilities: { ...model.capabilities, durations, defaultDuration }, defaultParams: { ...model.defaultParams, duration: defaultDuration } };
}

export const ATLAS_VIDEO_TIMEOUT_CAP_MS = 1_800_000;
export function atlasVideoTimeoutMs(durationSec?: number): number {
  const seconds = Number.isFinite(durationSec) && (durationSec ?? 0) > 0 ? durationSec! : 5;
  return Math.min(ATLAS_VIDEO_TIMEOUT_CAP_MS, Math.max(300_000, 120_000 + seconds * 15_000));
}

export async function forEachBounded<T>(
  items: readonly T[],
  limit: number,
  callback: (item: T) => Promise<void>,
  signal?: AbortSignal,
) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      signal?.throwIfAborted();
      await callback(items[cursor++]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
