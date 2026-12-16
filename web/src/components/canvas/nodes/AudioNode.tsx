import React, { useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { AudioLines, ChevronRight, Film, Mic, Music, Pause, Play } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { Slider } from 'open-design-ui/slider';
import { computeQuickSpawnPosition } from '@shared/canvas-graph';
import { normalizeAudioMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { resolveSpeechVoice, speechVoiceLabel } from '@shared/model-capabilities';
import { useMediaScrubber } from '@/components/common/useMediaScrubber';
import { resolveNodeModeSwitchPatch } from '@/components/canvas/nodeModeSelection';
import { audioEditorPrompt } from '@shared/node-validation';
import { selectAudioNodeModel, useAppStore } from '@/store/useAppStore';
import { formatMediaTime } from '@/utils/mediaPlayback';
import { getUploadPreviewUrl } from '@/utils/uploadPreviewCache';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';

const WAVE_BARS = [9, 17, 13, 22, 16, 25, 14, 19, 11, 21, 15, 18, 10, 16, 12, 20];

interface AudioNodePlayerProps {
  audioUrl: string;
  durationHint?: number;
  isZh: boolean;
}

const AudioNodePlayer: React.FC<AudioNodePlayerProps> = ({ audioUrl, durationHint, isZh }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fallbackDurationRef = useRef(durationHint ?? 0);
  fallbackDurationRef.current = durationHint ?? 0;
  const [duration, setDuration] = useState(durationHint ?? 0);

  useLayoutEffect(() => {
    setDuration(fallbackDurationRef.current);
    const el = audioRef.current;
    if (el && audioUrl && el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration);
    }
  }, [audioUrl]);

  const { playing, currentTime, scrubberStep, onSeekPreview, onSeekCommit, onSeekEnd } =
    useMediaScrubber({
      mediaRef: audioRef,
      mediaKey: audioUrl,
      duration,
    });

  const maxDuration = duration > 0 ? duration : 1;
  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  return (
    <div className="otv-audio-player nodrag">
      <audio
        key={audioUrl}
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
      />
      <Button
        type="button"
        variant="plain"
        className="otv-audio-play-btn"
        onClick={togglePlay}
        aria-label={playing ? (isZh ? '暂停音频' : 'Pause audio') : (isZh ? '播放音频' : 'Play audio')}
      >
        {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
      </Button>

      <div className="otv-audio-wave-wrap">
        <div className="otv-audio-wave-bars">
          {WAVE_BARS.map((h, idx) => {
            const active = idx / WAVE_BARS.length <= progressRatio;
            return (
              <span
                key={idx}
                className={`otv-audio-bar ${active ? 'active' : ''}`}
                style={{ height: h }}
              />
            );
          })}
        </div>
        <Slider
          label="Seek audio"
          className="otv-audio-scrubber"
          min={0}
          max={maxDuration}
          step={scrubberStep}
          value={Math.min(currentTime, maxDuration)}
          onPreview={onSeekPreview}
          onCommit={onSeekCommit}
          onTrack={onSeekEnd}
        />
      </div>

      <span className="otv-audio-time">
        {formatMediaTime(playing ? currentTime : duration, duration)}
      </span>
    </div>
  );
};

function formatVoiceDisplay(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes('_') || trimmed.length > 18) return undefined;
  return trimmed;
}

export const AudioNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const providers = useAppStore((s) => s.providers);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const defaultModels = useAppStore((s) => s.userSettings.defaultModels);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const addNode = useAppStore((s) => s.addNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const audioUrl = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : nodeData.uploadState === 'uploading'
      ? (getUploadPreviewUrl(id) ?? '')
      : '';

  const model = useAppStore(state => selectAudioNodeModel(state, nodeData.model, nodeData.providerId));
  const mode = model?.supportedModes?.length === 1 ? model.supportedModes[0] : nodeData.mode;
  const modeLabel =
    !nodeData.model && output
      ? isZh
        ? '音频素材'
        : 'Audio'
      : mode === 'text-to-music'
        ? isZh
          ? '背景配乐'
          : 'Music'
        : mode === 'text-to-sfx' || mode === 'text-to-sound-effects'
          ? isZh
            ? '环境音效'
            : 'Sound Effect'
          : isZh
            ? '角色配音'
            : 'Voiceover';
  const isTts = Boolean(nodeData.model || !output) && mode !== 'text-to-music' && mode !== 'text-to-sfx' && mode !== 'text-to-sound-effects';
  const voice = isTts && resolveSpeechVoice(model, nodeData.speakerVoice || nodeData.voiceId);
  const voiceDisplay = voice ? speechVoiceLabel(voice, isZh) : formatVoiceDisplay(nodeData.voiceId || nodeData.speakerVoice);
  const eyebrowRight = [modeLabel, isTts ? voiceDisplay : ''].filter(Boolean).join(' · ');

  const applyQuickAudioMode = (mode: 'text-to-speech' | 'text-to-music' | 'text-to-sfx') => {
    const patch = resolveNodeModeSwitchPatch({
      nodeType: 'audio',
      nodeData,
      modeId: mode,
      models,
      providers,
      accountStatus,
      defaultModels,
    });
    updateNode(id, patch);
    selectNode(id);
  };

  const quickTryItems: Array<{
    mode: 'text-to-speech' | 'text-to-music' | 'text-to-sfx';
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'text-to-speech',
      label: isZh ? '配音旁白' : 'Voiceover TTS',
      icon: <Mic size={13} aria-hidden="true" />,
    },
    {
      mode: 'text-to-music',
      label: isZh ? '音乐配乐' : 'Background Music',
      icon: <Music size={13} aria-hidden="true" />,
    },
    {
      mode: 'text-to-sfx',
      label: isZh ? '场景音效' : 'Scene SFX',
      icon: <AudioLines size={13} aria-hidden="true" />,
    },
  ];

  const activeAudioMode = normalizeAudioMode(
    nodeData.mode,
    nodeData.audioTrackKind,
    nodeData.model,
  );

  const spawnAudioToVideo = () => {
    const activeCanvas = useAppStore.getState().getActiveCanvas();
    const anchor = activeCanvas?.nodes.find((n) => n.id === id);
    const position = anchor
      ? computeQuickSpawnPosition(activeCanvas?.nodes ?? [], anchor, 'downstream', 'video')
      : undefined;
    addNode('video', {
      position,
      data: { mode: 'lipsync' },
      connectFromId: id,
      sourceHandle: 'out_audio',
      targetHandle: 'audio',
    });
  };

  return (
    <NodeFrame
      id={id}
      nodeType="audio"
      data={nodeData}
      selected={selected}
      mediaFrameless={!audioUrl}
      widthOverride={audioUrl ? 400 : 292}
      layoutSignature={audioUrl ? 'player' : 'empty'}
      eyebrowRight={eyebrowRight}
    >
      {audioUrl ? (
        <AudioNodePlayer audioUrl={audioUrl} durationHint={output?.durationSec ?? nodeData.durationSec} isZh={isZh} />
      ) : (
        <div className="otv-media-empty otv-media-empty-rich otv-audio-empty-rich" style={{ minHeight: 244 }}>
          <div className="otv-empty-stage-center">
            <span className="otv-empty-stage-glyph" aria-hidden="true">
              <AudioLines size={46} strokeWidth={1.3} />
            </span>
            {audioEditorPrompt(nodeData) && (
              <div className="otv-media-empty-prompt" data-has-prompt="true">
                {audioEditorPrompt(nodeData)}
              </div>
            )}
          </div>

          <div className="otv-empty-try-section nodrag">
            <span className="otv-empty-try-kicker">{isZh ? '尝试：' : 'Try:'}</span>
            <div className="otv-empty-try-list">
              {quickTryItems.map((item) => (
                <Button
                  key={item.mode}
                  type="button"
                  variant="plain"
                  size="xs"
                  className="otv-empty-try-row"
                  data-active={activeAudioMode === item.mode ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    applyQuickAudioMode(item.mode);
                  }}
                >
                  {item.icon}
                  <span className="otv-empty-try-label">{item.label}</span>
                  <ChevronRight size={12} className="otv-empty-try-arrow" aria-hidden="true" />
                </Button>
              ))}
              <Button
                type="button"
                variant="plain"
                size="xs"
                className="otv-empty-try-row"
                onClick={(e) => {
                  e.stopPropagation();
                  spawnAudioToVideo();
                }}
              >
                <Film size={13} aria-hidden="true" />
                <span className="otv-empty-try-label">
                  {isZh ? '音频生视频' : 'Audio to Video'}
                </span>
                <ChevronRight size={12} className="otv-empty-try-arrow" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
