import { readCompatibleDeclaration } from '../../shared/compatible-capabilities.ts';
import { fluxVideo, videoUpscaleBase } from '../../shared/video-upscale.ts';
import type { CompatibleModelDeclaration, ModelDescriptor } from '../../shared/types.ts';
import { compatibleFetch, compatHeaders } from './compatible.ts';
import { readBoundedResponse } from '../projects/prism-templates.ts';

type Options = { baseUrl: string; apiKey?: string; signal?: AbortSignal; customModels?: ModelDescriptor[] };

export async function discoverUpscaler(opts: Options, rows: Map<string, CompatibleModelDeclaration>) {
  const protocol = 'openrouter-video-upscale';
  const base = videoUpscaleBase(opts.baseUrl, protocol);
  const prior = rows.get(fluxVideo);
  if (!base || !opts.apiKey?.trim() || (base !== 'https://openrouter.ai/api/v1' &&
      prior?.protocol !== protocol && !opts.customModels?.some(m => m.id === fluxVideo &&
        m.compatible?.source === 'manual' && m.compatible.declared.protocol === protocol))) return rows;
  try {
    const response = await compatibleFetch(base + '/videos/models', {
      headers: compatHeaders(opts.apiKey), redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(10_000), ...(opts.signal ? [opts.signal] : [])]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return rows;
    }
    const data = JSON.parse((await readBoundedResponse(response, 4 * 1024 * 1024)).toString()).data;
    const matches = Array.isArray(data) && data.filter(row => row?.id === fluxVideo);
    if (!matches || matches.length !== 1) return rows;
    const row = matches[0];
    const claim = readCompatibleDeclaration(row);
    const { min, max } = row.upscale_factor ?? {};
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Array.isArray(row.input_modalities) ||
        !row.input_modalities.some((v: { type?: string }) => v?.type === 'video') ||
        [claim, prior].some(value => value && (value.available === false || value.maxInputVideos === 0 ||
          (value.modality && value.modality !== 'video') || (value.protocol && value.protocol !== protocol) ||
          (value.supportedModes && !value.supportedModes.includes('upscale'))))) return rows;
    return new Map(rows).set(fluxVideo, { ...prior, modality: 'video', protocol, upscaleRange: [min, max] });
  } catch {
    opts.signal?.throwIfAborted();
    return rows;
  }
}
