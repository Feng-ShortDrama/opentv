import type { CanvasEdge, CanvasNode, NodeType } from './types.ts';

export type PortChannel = 'text' | 'image' | 'video' | 'audio';

export interface PortSpec {
  id: string;
  channel: PortChannel;
  labelZh: string;
  labelEn: string;
  multiple?: boolean;
}

export interface ConnectionCheckResult {
  valid: boolean;
  reasonZh?: string;
  reasonEn?: string;
  channel?: PortChannel;
  resolvedSourceHandle?: string;
  resolvedTargetHandle?: string;
  labelZh?: string;
  labelEn?: string;
}

export interface QuickSpawnOption {
  id: string;
  nodeType: NodeType;
  mode?: string;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  channel: PortChannel;
  targetHandle?: string;
  sourceHandle?: string;
}

const CHANNEL_LABEL_ZH: Record<PortChannel, string> = {
  text: '文本',
  image: '图片',
  video: '视频',
  audio: '音频',
};

const CHANNEL_LABEL_EN: Record<PortChannel, string> = {
  text: 'Text',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
};

const FALLBACK_HANDLE_LABELS: Record<string, { labelZh: string; labelEn: string }> = {
  prompt: { labelZh: '提示词', labelEn: 'Prompt' },
  first_frame: { labelZh: '首帧', labelEn: 'First Frame' },
  last_frame: { labelZh: '尾帧', labelEn: 'Last Frame' },
  ref_image: { labelZh: '参考图', labelEn: 'Ref Image' },
  video: { labelZh: '视频轨', labelEn: 'Video' },
  audio: { labelZh: '音轨', labelEn: 'Audio' },
};

export function getNodeInputPorts(nodeType: NodeType, mode?: string): PortSpec[] {
  const normalizedMode = (mode ?? '').trim().toLowerCase();

  switch (nodeType) {
    case 'text':
      return [
        { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
      ];
    case 'script':
      return [
        { id: 'prompt', channel: 'text', labelZh: '创意/文本', labelEn: 'Brief', multiple: true },
      ];
    case 'director':
      return [
        { id: 'prompt', channel: 'text', labelZh: '故事/指令', labelEn: 'Brief', multiple: true },
        { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
      ];
    case 'image':
      if (
        normalizedMode === 'image-to-image' ||
        normalizedMode === 'image_to_image' ||
        normalizedMode === 'edit' ||
        normalizedMode === 'upscale' ||
        normalizedMode === 'multi_ref_i2i'
      ) {
        return [
          { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      return [
        { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
      ];
    case 'video':
      if (normalizedMode === 'first-last-frame' || normalizedMode === 'first_last_frame') {
        return [
          { id: 'first_frame', channel: 'image', labelZh: '首帧', labelEn: 'First Frame' },
          { id: 'last_frame', channel: 'image', labelZh: '尾帧', labelEn: 'Last Frame' },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      if (
        normalizedMode === 'lipsync' ||
        normalizedMode === 'lip-sync' ||
        normalizedMode === 'lip_sync'
      ) {
        return [
          { id: 'video', channel: 'video', labelZh: '视频', labelEn: 'Video' },
          { id: 'audio', channel: 'audio', labelZh: '配音', labelEn: 'Audio' },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      if (
        normalizedMode === 'video-to-video' ||
        normalizedMode === 'video_to_video' ||
        normalizedMode === 'v2v'
      ) {
        return [
          { id: 'video', channel: 'video', labelZh: '参考视频', labelEn: 'Ref Video' },
          { id: 'ref_image', channel: 'image', labelZh: '风格参考图', labelEn: 'Style Ref', multiple: true },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      if (
        normalizedMode === 'upscale' ||
        normalizedMode === 'video-extend' ||
        normalizedMode === 'extend' ||
        normalizedMode === 'video_extend'
      ) {
        return [
          { id: 'video', channel: 'video', labelZh: '源视频', labelEn: 'Source Video' },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      if (
        normalizedMode === 'reference-to-video' ||
        normalizedMode === 'reference_to_video' ||
        normalizedMode === 'ref2v'
      ) {
        return [
          { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
          { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
        ];
      }
      return [
        { id: 'first_frame', channel: 'image', labelZh: '首帧', labelEn: 'First Frame' },
        { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
        { id: 'prompt', channel: 'text', labelZh: '提示词', labelEn: 'Prompt', multiple: true },
      ];
    case 'audio':
      return [
        { id: 'prompt', channel: 'text', labelZh: '台词/文本', labelEn: 'Script/Text', multiple: true },
      ];
    case 'editor':
      return [
        { id: 'video', channel: 'video', labelZh: '视频轨', labelEn: 'Video Clips', multiple: true },
        { id: 'audio', channel: 'audio', labelZh: '音轨', labelEn: 'Audio Tracks', multiple: true },
        { id: 'ref_image', channel: 'image', labelZh: '画面图', labelEn: 'Stills', multiple: true },
      ];
    case 'stage3d':
      return [
        { id: 'prompt', channel: 'text', labelZh: '场景指令', labelEn: 'Stage Brief', multiple: true },
        { id: 'ref_image', channel: 'image', labelZh: '参考图', labelEn: 'Ref Image', multiple: true },
      ];
  }
}

export function getNodeOutputPorts(nodeType: NodeType): PortSpec[] {
  switch (nodeType) {
    case 'text':
    case 'script':
    case 'director':
      return [
        { id: 'out_text', channel: 'text', labelZh: '文本输出', labelEn: 'Text Output', multiple: true },
      ];
    case 'image':
      return [
        { id: 'out_image', channel: 'image', labelZh: '图片输出', labelEn: 'Image Output', multiple: true },
      ];
    case 'stage3d':
      return [
        { id: 'out_image', channel: 'image', labelZh: '机位画面', labelEn: 'Camera View', multiple: true },
      ];
    case 'video':
    case 'editor':
      return [
        { id: 'out_video', channel: 'video', labelZh: '视频输出', labelEn: 'Video Output', multiple: true },
      ];
    case 'audio':
      return [
        { id: 'out_audio', channel: 'audio', labelZh: '音频输出', labelEn: 'Audio Output', multiple: true },
      ];
  }
}

export function canConnectPorts(
  sourceType: NodeType,
  sourceHandle: string | null | undefined,
  targetType: NodeType,
  targetHandle: string | null | undefined,
  targetMode?: string,
): ConnectionCheckResult {
  const sourcePorts = getNodeOutputPorts(sourceType);
  const trimmedSource = sourceHandle?.trim();
  const srcPort =
    !trimmedSource || trimmedSource === 'out'
      ? sourcePorts[0]
      : sourcePorts.find((p) => p.id === trimmedSource) ?? sourcePorts[0];

  if (!srcPort) {
    return {
      valid: false,
      reasonZh: '源节点没有可用的输出端口',
      reasonEn: 'Source node has no available output port',
    };
  }

  const targetPorts = getNodeInputPorts(targetType, targetMode);
  const trimmedTarget = targetHandle?.trim();

  let tgtPort: PortSpec | undefined;
  if (!trimmedTarget || trimmedTarget === 'in') {
    tgtPort = targetPorts.find((p) => p.channel === srcPort.channel);
    if (!tgtPort) {
      return {
        valid: false,
        reasonZh: `无法连接：目标节点不支持接收${CHANNEL_LABEL_ZH[srcPort.channel]}输入`,
        reasonEn: `Incompatible: target node does not accept ${CHANNEL_LABEL_EN[srcPort.channel].toLowerCase()} input`,
      };
    }
  } else {
    tgtPort = targetPorts.find((p) => p.id === trimmedTarget);
    if (!tgtPort) {
      return {
        valid: false,
        reasonZh: `无法连接：目标节点当前模式不存在端口「${trimmedTarget}」`,
        reasonEn: `Incompatible: target port "${trimmedTarget}" does not exist in current mode`,
      };
    }
  }

  if (srcPort.channel !== tgtPort.channel) {
    return {
      valid: false,
      reasonZh: `通道不匹配：${CHANNEL_LABEL_ZH[srcPort.channel]}输出不能连接到「${tgtPort.labelZh}」（${CHANNEL_LABEL_ZH[tgtPort.channel]}）端口`,
      reasonEn: `Channel mismatch: ${CHANNEL_LABEL_EN[srcPort.channel]} output cannot connect to "${tgtPort.labelEn}" (${CHANNEL_LABEL_EN[tgtPort.channel]}) port`,
    };
  }

  return {
    valid: true,
    channel: srcPort.channel,
    resolvedSourceHandle: srcPort.id,
    resolvedTargetHandle: tgtPort.id,
    labelZh: tgtPort.labelZh,
    labelEn: tgtPort.labelEn,
  };
}

function buildUpstreamOptionsForPort(port: PortSpec): QuickSpawnOption[] {
  const targetHandle = port.id;
  switch (port.channel) {
    case 'image': {
      const isFirst = port.id === 'first_frame';
      const isLast = port.id === 'last_frame';
      return [
        {
          id: `up-image-${targetHandle}`,
          nodeType: 'image',
          mode: 'text-to-image',
          labelZh: isFirst
            ? '文生图（首帧）'
            : isLast
              ? '文生图（尾帧）'
              : '文生图（参考图）',
          labelEn: isFirst
            ? 'Generate First Frame'
            : isLast
              ? 'Generate Last Frame'
              : 'Generate Ref Image',
          descZh: isFirst
            ? '生成首帧画面并连入此端口'
            : isLast
              ? '生成尾帧画面并连入此端口'
              : '生成参考图或关键帧并连入此端口',
          descEn: isFirst
            ? 'Generate a first-frame image for this port'
            : isLast
              ? 'Generate a last-frame image for this port'
              : 'Generate a reference or keyframe image',
          channel: 'image',
          sourceHandle: 'out_image',
          targetHandle,
        },
      ];
    }
    case 'text':
      return [
        {
          id: `up-text-${targetHandle}`,
          nodeType: 'text',
          labelZh: '文本提示词',
          labelEn: 'Text Prompt',
          descZh: '编写或润色画面与剧情提示词',
          descEn: 'Write or refine prompt text',
          channel: 'text',
          sourceHandle: 'out_text',
          targetHandle,
        },
        {
          id: `up-script-${targetHandle}`,
          nodeType: 'script',
          mode: 'chat',
          labelZh: '剧本分镜',
          labelEn: 'Storyboard Script',
          descZh: '拆解结构化分镜与台词脚本',
          descEn: 'Break down structured shots and dialogue',
          channel: 'text',
          sourceHandle: 'out_text',
          targetHandle,
        },
        {
          id: `up-director-${targetHandle}`,
          nodeType: 'director',
          mode: 'director',
          labelZh: 'AI 导演台',
          labelEn: 'AI Director',
          descZh: '从创意自动策划分镜并输出指令',
          descEn: 'Plan storyboards and direct downstream nodes',
          channel: 'text',
          sourceHandle: 'out_text',
          targetHandle,
        },
      ];
    case 'video':
      return [
        {
          id: `up-video-${targetHandle}`,
          nodeType: 'video',
          mode: 'image-to-video',
          labelZh: '视频片段',
          labelEn: 'Video Clip',
          descZh: '生成新的视频片段作为上游输入',
          descEn: 'Generate a video clip as upstream input',
          channel: 'video',
          sourceHandle: 'out_video',
          targetHandle,
        },
        {
          id: `up-editor-${targetHandle}`,
          nodeType: 'editor',
          labelZh: '已合成片段',
          labelEn: 'Stitched Clip',
          descZh: '先通过剪辑器合成多段素材再输入',
          descEn: 'Combine clips in an editor before feeding here',
          channel: 'video',
          sourceHandle: 'out_video',
          targetHandle,
        },
      ];
    case 'audio':
      return [
        {
          id: `up-audio-tts-${targetHandle}`,
          nodeType: 'audio',
          mode: 'text-to-speech',
          labelZh: '语音配音 (TTS)',
          labelEn: 'Voiceover (TTS)',
          descZh: '生成角色台词或旁白配音',
          descEn: 'Synthesize speech or dialogue audio',
          channel: 'audio',
          sourceHandle: 'out_audio',
          targetHandle,
        },
        {
          id: `up-audio-bgm-${targetHandle}`,
          nodeType: 'audio',
          mode: 'text-to-music',
          labelZh: '背景音乐 (BGM)',
          labelEn: 'Background Music (BGM)',
          descZh: '生成情绪氛围配乐音轨',
          descEn: 'Generate atmospheric background music',
          channel: 'audio',
          sourceHandle: 'out_audio',
          targetHandle,
        },
        {
          id: `up-audio-sfx-${targetHandle}`,
          nodeType: 'audio',
          mode: 'text-to-sfx',
          labelZh: '音效 (SFX)',
          labelEn: 'Sound Effects (SFX)',
          descZh: '生成环境音与动作拟音',
          descEn: 'Generate ambient or action sound effects',
          channel: 'audio',
          sourceHandle: 'out_audio',
          targetHandle,
        },
      ];
  }
}

export function getQuickSpawnOptions(
  anchorType: NodeType,
  direction: 'downstream' | 'upstream',
  handleId?: string | null,
  anchorMode?: string,
): QuickSpawnOption[] {
  if (direction === 'upstream') {
    const inputPorts = getNodeInputPorts(anchorType, anchorMode);
    const trimmed = handleId?.trim();

    if (trimmed && trimmed !== 'in') {
      const targetPort = inputPorts.find((p) => p.id === trimmed);
      if (targetPort) {
        return buildUpstreamOptionsForPort(targetPort);
      }
    }

    const seenChannels = new Set<PortChannel>();
    const options: QuickSpawnOption[] = [];
    for (const port of inputPorts) {
      if (seenChannels.has(port.channel)) continue;
      seenChannels.add(port.channel);
      options.push(...buildUpstreamOptionsForPort(port));
    }
    return options;
  }

  const outputPorts = getNodeOutputPorts(anchorType);
  const trimmedOut = handleId?.trim();
  const srcPort =
    !trimmedOut || trimmedOut === 'out'
      ? outputPorts[0]
      : outputPorts.find((p) => p.id === trimmedOut) ?? outputPorts[0];
  const sourceHandle = srcPort?.id ?? 'out_text';

  switch (anchorType) {
    case 'text':
    case 'script':
    case 'director': {
      const options: QuickSpawnOption[] = [
        {
          id: 'down-image-t2i',
          nodeType: 'image',
          mode: 'text-to-image',
          labelZh: '文生图',
          labelEn: 'Text to Image',
          descZh: '根据提示词生成关键帧或角色画面',
          descEn: 'Generate keyframe or character still from prompt',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
        {
          id: 'down-video-t2v',
          nodeType: 'video',
          mode: 'text-to-video',
          labelZh: '文生视频',
          labelEn: 'Text to Video',
          descZh: '直接根据提示词生成动态视频片段',
          descEn: 'Generate video clip directly from prompt',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
        {
          id: 'down-script-chat',
          nodeType: 'script',
          mode: 'chat',
          labelZh: '剧本分镜',
          labelEn: 'Storyboard Script',
          descZh: '扩写或拆解多镜头分镜脚本',
          descEn: 'Expand or break down multi-shot script',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
        {
          id: 'down-stage3d-brief',
          nodeType: 'stage3d',
          labelZh: '3D 导演台',
          labelEn: '3D Director Stage',
          descZh: '将场景描述接入 3D 虚拟片场进行走位与多机位拍摄',
          descEn: 'Send scene brief into 3D Director Stage',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
      ];
      if (anchorType !== 'director') {
        options.push({
          id: 'down-director',
          nodeType: 'director',
          mode: 'director',
          labelZh: 'AI 导演台',
          labelEn: 'AI Director',
          descZh: '自动策划分镜并串联后续制作流',
          descEn: 'Plan shots and auto-wire production pipeline',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        });
      }
      options.push(
        {
          id: 'down-audio-tts',
          nodeType: 'audio',
          mode: 'text-to-speech',
          labelZh: '语音配音',
          labelEn: 'Voiceover TTS',
          descZh: '将文本台词合成为配音音轨',
          descEn: 'Synthesize script or dialogue into voiceover',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
        {
          id: 'down-text',
          nodeType: 'text',
          labelZh: '文本节点',
          labelEn: 'Text Node',
          descZh: '基于上游内容续写、润色或拆解提示词',
          descEn: 'Refine, expand, or rewrite prompt text',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
        {
          id: 'down-stage3d-brief',
          nodeType: 'stage3d',
          labelZh: '3D 虚拟片场',
          labelEn: '3D Director Stage',
          descZh: '根据场景指令搭建 3D 白模与机位构图',
          descEn: 'Build 3D set blocking & camera framing from brief',
          channel: 'text',
          sourceHandle,
          targetHandle: 'prompt',
        },
      );
      return options;
    }
    case 'image':
      return [
        {
          id: 'down-video-i2v',
          nodeType: 'video',
          mode: 'image-to-video',
          labelZh: '首帧生视频',
          labelEn: 'Image to Video',
          descZh: '以此图作为首帧驱动视频运动',
          descEn: 'Animate this image as the first frame',
          channel: 'image',
          sourceHandle,
          targetHandle: 'first_frame',
        },
        {
          id: 'down-video-flf',
          nodeType: 'video',
          mode: 'first-last-frame',
          labelZh: '首尾帧生视频',
          labelEn: 'First-Last Frame',
          descZh: '指定首尾两帧生成平滑过渡镜头',
          descEn: 'Generate transition clip from first & last frames',
          channel: 'image',
          sourceHandle,
          targetHandle: 'first_frame',
        },
        {
          id: 'down-video-ref2v',
          nodeType: 'video',
          mode: 'reference-to-video',
          labelZh: '参考图生视频',
          labelEn: 'Reference to Video',
          descZh: '保持角色外观与画风一致生成视频',
          descEn: 'Generate video preserving subject consistency',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-image-i2i',
          nodeType: 'image',
          mode: 'image-to-image',
          labelZh: '图生图 / 编辑',
          labelEn: 'Image Edit / I2I',
          descZh: '基于当前参考图重绘、换装或调整视角',
          descEn: 'Restyle or edit from this reference image',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-image-upscale',
          nodeType: 'image',
          mode: 'upscale',
          labelZh: '图片高清放大',
          labelEn: 'Upscale Image',
          descZh: '超分放大并增强画面细节清晰度',
          descEn: 'Upscale image clarity and resolution',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-editor-still',
          nodeType: 'editor',
          labelZh: '画面进剪辑器',
          labelEn: 'Send Still to Editor',
          descZh: '作为画面素材送入剪辑器合成成片',
          descEn: 'Add still image into the editor timeline',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-director-ref',
          nodeType: 'director',
          mode: 'director',
          labelZh: 'AI 导演台',
          labelEn: 'AI Director',
          descZh: '以此参考图作为视觉设定交给 AI 导演拆解分镜',
          descEn: 'Use reference image to guide AI Director storyboard',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-stage3d-ref',
          nodeType: 'stage3d',
          labelZh: '3D 导演台',
          labelEn: '3D Director Stage',
          descZh: '将参考图接入 3D 虚拟片场用于机位精绘与风格参考',
          descEn: 'Send reference image into 3D Director Stage',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
      ];
    case 'video':
      return [
        {
          id: 'down-editor-video',
          nodeType: 'editor',
          labelZh: '送入剪辑器合成',
          labelEn: 'Send to Editor',
          descZh: '将视频片段加入时间线并混音导出成片',
          descEn: 'Stitch clip with audio and subtitles in editor',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
        {
          id: 'down-video-extend',
          nodeType: 'video',
          mode: 'video-extend',
          labelZh: '视频续写',
          labelEn: 'Extend Video',
          descZh: '延续当前画面动作继续生成后续镜头',
          descEn: 'Extend motion beyond the end of this clip',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
        {
          id: 'down-video-lipsync',
          nodeType: 'video',
          mode: 'lipsync',
          labelZh: '唇形同步',
          labelEn: 'Lip-Sync',
          descZh: '结合配音音轨驱动视频人物对口型',
          descEn: 'Sync character mouth movement with audio',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
        {
          id: 'down-video-upscale',
          nodeType: 'video',
          mode: 'upscale',
          labelZh: '视频超分放大',
          labelEn: 'Upscale Video',
          descZh: '提升视频分辨率与细节锐度',
          descEn: 'Enhance video resolution and sharpness',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
        {
          id: 'down-video-v2v',
          nodeType: 'video',
          mode: 'video-to-video',
          labelZh: '视频重绘 (V2V)',
          labelEn: 'Video to Video (V2V)',
          descZh: '基于源视频运动轨迹重绘画面风格与质感',
          descEn: 'Restyle motion video while preserving trajectory',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
      ];
    case 'audio':
      return [
        {
          id: 'down-editor-audio',
          nodeType: 'editor',
          labelZh: '音轨送入剪辑器',
          labelEn: 'Send Audio to Editor',
          descZh: '作为配音、BGM 或音效混入成片时间线',
          descEn: 'Mix voiceover, BGM or SFX into editor timeline',
          channel: 'audio',
          sourceHandle,
          targetHandle: 'audio',
        },
        {
          id: 'down-video-lipsync-audio',
          nodeType: 'video',
          mode: 'lipsync',
          labelZh: '驱动唇形同步',
          labelEn: 'Drive Lip-Sync',
          descZh: '使用此配音驱动视频人物口型同步',
          descEn: 'Drive lip-sync on a talking video clip',
          channel: 'audio',
          sourceHandle,
          targetHandle: 'audio',
        },
      ];
    case 'editor':
      return [
        {
          id: 'down-editor-upscale',
          nodeType: 'video',
          mode: 'upscale',
          labelZh: '成片超分',
          labelEn: 'Upscale Final',
          descZh: '对剪辑成片进行超分辨率画质增强',
          descEn: 'Upscale stitched final video resolution',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
        {
          id: 'down-editor-extend',
          nodeType: 'video',
          mode: 'video-extend',
          labelZh: '成片续写',
          labelEn: 'Extend Final',
          descZh: '在成片末尾继续延展后续镜头',
          descEn: 'Continue motion beyond the stitched video',
          channel: 'video',
          sourceHandle,
          targetHandle: 'video',
        },
      ];
    case 'stage3d':
      return [
        {
          id: 'down-stage3d-image',
          nodeType: 'image',
          mode: 'image-to-image',
          labelZh: '机位精绘（图生图）',
          labelEn: 'Render Camera Frame',
          descZh: '基于 3D 机位构图与站位精绘电影级关键帧',
          descEn: 'Render cinematic keyframe from 3D camera framing',
          channel: 'image',
          sourceHandle,
          targetHandle: 'ref_image',
        },
        {
          id: 'down-stage3d-i2v',
          nodeType: 'video',
          mode: 'image-to-video',
          labelZh: '机位生视频',
          labelEn: 'Animate Camera View',
          descZh: '直接以 3D 片场机位图作为首帧生成视频',
          descEn: 'Animate 3D stage camera view as first frame',
          channel: 'image',
          sourceHandle,
          targetHandle: 'first_frame',
        },
        {
          id: 'down-stage3d-flf',
          nodeType: 'video',
          mode: 'first-last-frame',
          labelZh: '首尾帧运镜视频',
          labelEn: 'First-Last Camera Move',
          descZh: '接入起幅与落幅机位生成平滑运镜过渡',
          descEn: 'Generate smooth camera transition between pins',
          channel: 'image',
          sourceHandle,
          targetHandle: 'first_frame',
        },
      ];
  }
}

export function getEdgeSemanticBadge(
  edge: CanvasEdge,
  nodesById: Map<string, CanvasNode>,
  isZh: boolean,
): { label?: string; channel: PortChannel } {
  const sourceNode = nodesById.get(edge.source);
  const targetNode = nodesById.get(edge.target);

  if (sourceNode && targetNode) {
    const check = canConnectPorts(
      sourceNode.type,
      edge.sourceHandle,
      targetNode.type,
      edge.targetHandle,
      targetNode.data.mode,
    );
    if (check.valid && check.channel) {
      return {
        label: isZh ? check.labelZh : check.labelEn,
        channel: check.channel,
      };
    }

    const fallbackChannel = getNodeOutputPorts(sourceNode.type)[0]?.channel ?? 'text';
    const trimmedTarget = edge.targetHandle?.trim();
    const fallbackHandleMeta = trimmedTarget ? FALLBACK_HANDLE_LABELS[trimmedTarget] : undefined;
    return {
      label: fallbackHandleMeta
        ? isZh
          ? fallbackHandleMeta.labelZh
          : fallbackHandleMeta.labelEn
        : edge.label,
      channel: fallbackChannel,
    };
  }

  if (sourceNode) {
    const channel = getNodeOutputPorts(sourceNode.type)[0]?.channel ?? 'text';
    return { label: edge.label, channel };
  }

  return { label: edge.label, channel: 'text' };
}

export interface ReconcileModeEdgesResult {
  edges: CanvasEdge[];
  remappedCount: number;
  removedCount: number;
}

export function reconcileEdgesForNodeMode(
  targetNode: CanvasNode,
  edges: CanvasEdge[],
  nodesById: Map<string, CanvasNode>,
): ReconcileModeEdgesResult {
  const inputPorts = getNodeInputPorts(targetNode.type, targetNode.data.mode);
  const inputPortById = new Map(inputPorts.map((p) => [p.id, p]));
  const occupiedSingleSlots = new Set<string>();
  let remappedCount = 0;
  let removedCount = 0;
  const nextEdges: CanvasEdge[] = [];

  for (const edge of edges) {
    if (edge.target !== targetNode.id) {
      nextEdges.push(edge);
      continue;
    }

    const srcNode = nodesById.get(edge.source);
    if (!srcNode) {
      nextEdges.push(edge);
      continue;
    }

    const srcPorts = getNodeOutputPorts(srcNode.type);
    const srcPort =
      (edge.sourceHandle && edge.sourceHandle !== 'out'
        ? srcPorts.find((p) => p.id === edge.sourceHandle)
        : undefined) ?? srcPorts[0];
    if (!srcPort) {
      removedCount += 1;
      continue;
    }

    const existingPort = edge.targetHandle ? inputPortById.get(edge.targetHandle) : undefined;
    if (existingPort && existingPort.channel === srcPort.channel) {
      if (!existingPort.multiple) {
        if (occupiedSingleSlots.has(existingPort.id)) {
          removedCount += 1;
          continue;
        }
        occupiedSingleSlots.add(existingPort.id);
      }
      nextEdges.push(edge);
      continue;
    }

    const candidate =
      inputPorts.find(
        (p) => p.channel === srcPort.channel && (p.multiple || !occupiedSingleSlots.has(p.id)),
      ) ?? null;

    if (!candidate) {
      removedCount += 1;
      continue;
    }

    if (!candidate.multiple) {
      occupiedSingleSlots.add(candidate.id);
    }
    remappedCount += 1;
    nextEdges.push({
      ...edge,
      sourceHandle: srcPort.id,
      targetHandle: candidate.id,
    });
  }

  return {
    edges: remappedCount > 0 || removedCount > 0 ? nextEdges : edges,
    remappedCount,
    removedCount,
  };
}

export type ConnectionPlanResult =
  | { status: 'invalid'; check: ConnectionCheckResult }
  | {
      status: 'duplicate';
      resolvedSourceHandle: string | null;
      resolvedTargetHandle: string | null;
    }
  | {
      status: 'connect';
      resolvedSourceHandle: string | null;
      resolvedTargetHandle: string | null;
      replaceEdgeIds: string[];
    };

function resolveEffectiveOutputPort(
  sourceType: NodeType,
  sourceHandle: string | null | undefined,
): PortSpec | undefined {
  const sourcePorts = getNodeOutputPorts(sourceType);
  const trimmed = sourceHandle?.trim();
  if (!trimmed || trimmed === 'out') return sourcePorts[0];
  return sourcePorts.find((p) => p.id === trimmed) ?? sourcePorts[0];
}

function resolveEffectiveTargetPort(
  targetPorts: PortSpec[],
  sourceChannel: PortChannel | undefined,
  targetHandle: string | null | undefined,
): PortSpec | undefined {
  const trimmed = targetHandle?.trim();
  if (!trimmed || trimmed === 'in') {
    return sourceChannel ? targetPorts.find((p) => p.channel === sourceChannel) : undefined;
  }
  return targetPorts.find((p) => p.id === trimmed);
}

export function resolveConnectionPlan(
  edges: CanvasEdge[],
  srcNode: CanvasNode,
  tgtNode: CanvasNode,
  sourceHandle?: string | null,
  targetHandle?: string | null,
  nodesById?: Map<string, CanvasNode>,
): ConnectionPlanResult {
  const check = canConnectPorts(
    srcNode.type,
    sourceHandle,
    tgtNode.type,
    targetHandle,
    tgtNode.data.mode,
  );
  if (!check.valid) {
    return { status: 'invalid', check };
  }

  const resolvedSourceHandle = check.resolvedSourceHandle ?? sourceHandle ?? null;
  let resolvedTargetHandle = check.resolvedTargetHandle ?? targetHandle ?? null;
  const tgtInputPorts = getNodeInputPorts(tgtNode.type, tgtNode.data.mode);
  const hasExplicitTargetHandle = Boolean(targetHandle?.trim() && targetHandle.trim() !== 'in');

  const effectiveTargetHandleForEdge = (edge: CanvasEdge): string | null => {
    const raw = edge.targetHandle?.trim();
    if (raw && raw !== 'in') return raw;
    const edgeSrc = edge.source === srcNode.id ? srcNode : nodesById?.get(edge.source);
    const edgeSrcPort = edgeSrc ? resolveEffectiveOutputPort(edgeSrc.type, edge.sourceHandle) : undefined;
    return (
      resolveEffectiveTargetPort(tgtInputPorts, edgeSrcPort?.channel, edge.targetHandle)?.id ?? null
    );
  };

  if (!hasExplicitTargetHandle && resolvedTargetHandle && check.channel) {
    const alreadyConnectedSameChannel = edges.some((e) => {
      if (e.source !== srcNode.id || e.target !== tgtNode.id) return false;
      const existingSrcPort = resolveEffectiveOutputPort(srcNode.type, e.sourceHandle);
      if ((existingSrcPort?.id ?? null) !== resolvedSourceHandle) return false;
      const existingTgtPort = resolveEffectiveTargetPort(
        tgtInputPorts,
        existingSrcPort?.channel,
        e.targetHandle,
      );
      return existingTgtPort?.channel === check.channel;
    });
    if (alreadyConnectedSameChannel) {
      return { status: 'duplicate', resolvedSourceHandle, resolvedTargetHandle };
    }

    const initialPort = tgtInputPorts.find((p) => p.id === resolvedTargetHandle);
    const isInitialOccupied =
      initialPort &&
      !initialPort.multiple &&
      edges.some(
        (e) => e.target === tgtNode.id && effectiveTargetHandleForEdge(e) === resolvedTargetHandle,
      );
    if (isInitialOccupied) {
      const freeSameChannel = tgtInputPorts.find(
        (p) =>
          p.channel === check.channel &&
          p.id !== resolvedTargetHandle &&
          (p.multiple ||
            !edges.some((e) => e.target === tgtNode.id && effectiveTargetHandleForEdge(e) === p.id)),
      );
      if (freeSameChannel) {
        resolvedTargetHandle = freeSameChannel.id;
      }
    }
  }

  const exists = edges.some((e) => {
    if (e.source !== srcNode.id || e.target !== tgtNode.id) return false;
    const existingSrcId = resolveEffectiveOutputPort(srcNode.type, e.sourceHandle)?.id ?? null;
    const existingTgtId = effectiveTargetHandleForEdge(e);
    return existingSrcId === resolvedSourceHandle && existingTgtId === resolvedTargetHandle;
  });
  if (exists) {
    return { status: 'duplicate', resolvedSourceHandle, resolvedTargetHandle };
  }

  const tgtPort = resolvedTargetHandle
    ? tgtInputPorts.find((p) => p.id === resolvedTargetHandle)
    : undefined;
  const replaceEdgeIds =
    tgtPort && !tgtPort.multiple
      ? edges
          .filter(
            (e) => e.target === tgtNode.id && effectiveTargetHandleForEdge(e) === resolvedTargetHandle,
          )
          .map((e) => e.id)
      : [];

  return {
    status: 'connect',
    resolvedSourceHandle,
    resolvedTargetHandle,
    replaceEdgeIds,
  };
}
