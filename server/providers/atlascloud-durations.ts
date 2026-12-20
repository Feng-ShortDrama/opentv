import type { ModelDescriptor } from '../../shared/types.ts';
import type { AtlasCloudModelSchemaProperty } from './atlascloud.ts';
export function withDurationSchema(model: ModelDescriptor, schema: Record<string, AtlasCloudModelSchemaProperty> | null): ModelDescriptor {
  if (model.modality !== 'video' || !schema?.duration) return model;
  const durations = Array.from(new Set((schema.duration.enum ?? []).map(value => Number(value)).filter(value => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
  if (!durations.length) return model;
  const defaultDuration = typeof schema.duration.default === 'number' && durations.includes(schema.duration.default) ? schema.duration.default : durations[0];
  return { ...model, capabilities: { ...model.capabilities, durations, defaultDuration }, defaultParams: { ...model.defaultParams, duration: defaultDuration } };
}
