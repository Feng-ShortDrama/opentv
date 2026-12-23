import { NodeValidationError } from '../../shared/node-validation.ts';
import { localFailure } from './local-diagnostics.ts';

export type ComfyObjectInfo = Record<string, {
  input?: { required?: Record<string, unknown[]>; optional?: Record<string, unknown[]> };
  output?: string[];
}>;

export function prepareComfyVideoOutput(info: ComfyObjectInfo) {
  const freeVideoNode = Object.keys(info).find((k) =>
    /^(FreeVideoMiniMaxH3|FreeVideoGenerate|MiniMaxH3Generate)$/i.test(k),
  );
  // Keep the legacy fallback when discovery supplied no node schemas.
  if (!freeVideoNode && Object.values(info).some(node => node?.input || node?.output)) {
    const missing = ['MiniMaxH3Loader', 'MiniMaxH3Sampler'].filter(name => !info[name]);
    if (missing.length) {
      throw localFailure(new NodeValidationError(
        `ComfyUI is missing ${missing.join(' and ')}. Install the H3 nodes or set OPENTV_LOCAL_H3_WORKFLOW.`,
      ), 'unsupported');
    }
  }
  const generator = freeVideoNode ?? 'MiniMaxH3Sampler';
  const outputs = info[generator]?.output;
  const slots = Array.isArray(outputs) ? outputs : [];
  const video = slots.indexOf('VIDEO');
  const image = slots.length ? slots.indexOf('IMAGE') : 0;
  const audio = slots.indexOf('AUDIO');
  const saver = info.SaveVideo?.input?.required;
  const native = saver?.video?.[0] === 'VIDEO';
  if (image < 0 && !(native && video >= 0)) {
    throw localFailure(new NodeValidationError('ComfyUI needs an IMAGE output or a VIDEO output with native SaveVideo.'), 'unsupported');
  }
  if (native && video < 0 && !info.CreateVideo && !info.VHS_VideoCombine) {
    throw localFailure(new NodeValidationError('ComfyUI needs CreateVideo or VHS_VideoCombine to save frames.'), 'unsupported');
  }
  if (info[generator] && !info.SaveVideo && !info.VHS_VideoCombine) {
    throw localFailure(new NodeValidationError('ComfyUI needs SaveVideo or VHS_VideoCombine to save video.'), 'unsupported');
  }
  return { freeVideoNode, generator, info, image, video, audio, native, saver };
}

export function addComfyVideoOutput(
  workflow: Record<string, unknown>, allocId: () => string, plan: ReturnType<typeof prepareComfyVideoOutput>,
  source: { id: string; fps: number },
) {
  const { info, image, video, audio, native, saver } = plan;
  const images = [source.id, image];
  const audioInput = (node: string) => {
    const input = info[node]?.input;
    return audio >= 0 && (input?.optional?.audio ?? input?.required?.audio)?.[0] === 'AUDIO'
      ? { audio: [source.id, audio] } : {};
  };
  if (native && (video >= 0 || info.CreateVideo)) {
    // Native SaveVideo takes VIDEO. Frame batches need CreateVideo first.
    const id = video >= 0 ? source.id : allocId();
    if (video < 0) {
      workflow[id] = {
        class_type: 'CreateVideo',
        inputs: { images, fps: source.fps, ...audioInput('CreateVideo') },
      };
    }
    const codec = saver?.format?.[0] === 'COMFY_DYNAMICCOMBO_V3' ? 'format.codec' : 'codec';
    workflow[allocId()] = {
      class_type: 'SaveVideo',
      inputs: { video: [id, Math.max(0, video)], filename_prefix: 'opentv_h3', format: 'mp4', [codec]: 'h264' },
    };
    return;
  }

  // Some custom SaveVideo nodes use the same frame inputs as VideoHelperSuite.
  const type = info.SaveVideo && !native ? 'SaveVideo' : 'VHS_VideoCombine';
  workflow[allocId()] = {
    class_type: type,
    inputs: {
      images, frame_rate: source.fps, format: 'video/h264-mp4', filename_prefix: 'opentv_h3',
      ...(type === 'VHS_VideoCombine' ? { loop_count: 0, pingpong: false, save_output: true } : {}),
      ...audioInput(type),
    },
  };
}
