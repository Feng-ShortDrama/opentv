import type { ModelDescriptor, ModelParamSpec } from '../../shared/types.ts';
import type { AtlasCloudModelSchemaProperty } from './atlascloud.ts';

export function withSpeechSchema(model: ModelDescriptor, schema: Record<string, AtlasCloudModelSchemaProperty> | null): ModelDescriptor {
  const spec = schema?.voice;
  if (!spec) return model;
  const voices = Array.isArray(spec.enum) ? [...new Set(spec.enum.map(id => String(id).trim()).filter(Boolean))] : [];
  const preferred = typeof spec.default === 'string' ? spec.default.trim() : '';
  const defaultVoice = voices.length ? voices.find(id => id.toLowerCase() === preferred.toLowerCase()) : preferred || undefined;
  return { ...model, capabilities: {
    ...model.capabilities, voices, defaultVoice, voiceRequired: spec.required === true,
    acceptsVoiceId: !voices.length && spec.type === 'string',
  } };
}

export function withUpscaleSchema(model: ModelDescriptor, schema: Record<string, AtlasCloudModelSchemaProperty> | null): ModelDescriptor {
  if (!schema) return model;
  const caps = model.capabilities;
  if (model.modality === 'image') {
    const spec = schema.outscale;
    const outscales = caps?.outscales?.filter(scale => spec &&
      scale >= (spec.minimum ?? 1) && scale <= (spec.maximum ?? 4) &&
      (!spec.enum || spec.enum.some(value => Number(value) === scale)));
    return { ...model, capabilities: { ...caps, outscales } };
  }
  const spec = schema.target_resolution;
  const resolutions = caps?.resolutions?.filter(target => spec &&
    (!spec.enum || spec.enum.some(value => String(value).toLowerCase() === target)));
  return { ...model, capabilities: { ...caps, resolutions } };
}

export function buildParamSpecsFromSchema(props: Record<string, AtlasCloudModelSchemaProperty>): ModelParamSpec[] {
  const specs: ModelParamSpec[] = [];
  const skip = new Set(['model', 'prompt', 'text', 'image', 'images', 'reference_images', 'end_image', 'last_image', 'mask_image']);
  for (const [key, prop] of Object.entries(props)) {
    if (skip.has(key) || !prop || typeof prop !== 'object') continue;
    if (Array.isArray(prop.enum) && prop.enum.length > 0) {
      specs.push({
        key, label: key, type: 'select',
        options: prop.enum.filter((v): v is string | number => typeof v === 'string' || typeof v === 'number'),
        ...(prop.default !== undefined ? { defaultValue: prop.default } : {}),
        ...(prop.description ? { description: prop.description } : {}),
      });
    } else if (prop.type === 'boolean') {
      specs.push({ key, label: key, type: 'boolean', ...(prop.default !== undefined ? { defaultValue: prop.default } : {}) });
    } else if (prop.type === 'number' || prop.type === 'integer') {
      specs.push({
        key, label: key, type: 'number',
        ...(prop.default !== undefined ? { defaultValue: prop.default } : {}),
        ...(prop.minimum !== undefined ? { min: prop.minimum } : {}),
        ...(prop.maximum !== undefined ? { max: prop.maximum } : {}),
      });
    }
  }
  return specs;
}
