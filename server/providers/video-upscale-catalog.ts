import { readCompatibleDeclaration } from '../../shared/compatible-capabilities.ts';
import { fluxVideo, videoUpscaleBase } from '../../shared/video-upscale.ts';
import type { CompatibleModelDeclaration, ModelDescriptor } from '../../shared/types.ts';

type Options = { baseUrl: string; apiKey?: string; signal?: AbortSignal; customModels?: ModelDescriptor[] };

type Rows = Map<string, CompatibleModelDeclaration>;
export async function discoverUpscaler(opts: Options, rows: Rows, list: (base: string) => Promise<Rows>) {
  const protocol = 'openrouter-video-upscale';
  const base = videoUpscaleBase(opts.baseUrl, protocol);
  const prior = rows.get(fluxVideo);
  if (!base || !opts.apiKey?.trim() || (base !== 'https://openrouter.ai/api/v1' &&
      prior?.protocol !== protocol && !opts.customModels?.some(m => m.id === fluxVideo &&
        m.compatible?.source === 'manual' && m.compatible.declared.protocol === protocol))) return rows;
  if (conflicts(prior)) return rows;
  const claim = (await list(base)).get(fluxVideo);
  return claim ? new Map(rows).set(fluxVideo, { ...prior, ...claim }) : rows;
}

function conflicts(value?: CompatibleModelDeclaration) {
  return value && (value.available === false || value.maxInputVideos === 0 ||
    (value.modality && value.modality !== 'video') || (value.protocol && value.protocol !== 'openrouter-video-upscale') ||
    (value.supportedModes && !value.supportedModes.includes('upscale')));
}

export function readVideoCatalog(data: Array<{ id?: string }>): Rows {
  const rows: Rows = new Map();
  const matches = data.filter(row => row?.id === fluxVideo);
  if (matches.length !== 1) return rows;
  const row = matches[0] as Record<string, unknown>;
  const claim = readCompatibleDeclaration(row);
  const { min, max } = (row.upscale_factor ?? {}) as { min?: number; max?: number };
  const output = Array.isArray(row.output_modalities) && row.output_modalities.find(v => v?.type === 'video');
  const factor = output?.supported_parameters?.upscale_factor;
  if (factor !== undefined && (factor?.type !== 'range' || !Number.isFinite(factor.min) || !Number.isFinite(factor.max))) return rows;
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max) ||
      !Array.isArray(row.input_modalities) || (row.output_modalities !== undefined && !output) ||
      (Array.isArray(row.required_input_modalities) && row.required_input_modalities.some(v => v !== 'video')) ||
      !row.input_modalities.some(v => v?.type === 'video') || conflicts(claim)) return rows;
  return rows.set(fluxVideo, { modality: 'video', protocol: 'openrouter-video-upscale',
    upscaleRange: [Math.max(min, factor?.min ?? min), Math.min(max, factor?.max ?? max)] });
}
