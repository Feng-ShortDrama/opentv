import React, { useCallback, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import RiMicLine from 'open-design-ui/icons/mic-line';
import RiMusic2Line from 'open-design-ui/icons/music-2-line';
import RiPauseLine from 'open-design-ui/icons/pause-line';
import RiPlayLine from 'open-design-ui/icons/play-line';
import RiRhythmLine from 'open-design-ui/icons/rhythm-line';
import RiVolumeMuteLine from 'open-design-ui/icons/volume-mute-line';
import RiVolumeUpLine from 'open-design-ui/icons/volume-up-line';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Slider } from 'open-design-ui/slider';
import { normalizeAudioMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { resolveSpeechVoice, speechVoiceLabel } from '@shared/model-capabilities';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { audioEditorPrompt } from '@shared/node-validation';
import { selectAudioNodeModel, useAppStore } from '@/store/useAppStore';
import { getUploadPreviewUrl } from '@/utils/uploadPreviewCache';
import { usePreviewRetry } from './RecoverableMedia';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';

const WAVE_BARS = [9, 17, 13, 22, 16, 25, 14, 19, 11, 21, 15, 18, 10, 16, 12, 20];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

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
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const models = useAppStore((s) => s.models);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const output = nodeData.outputAssets?.[0];
  const src = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : nodeData.uploadState === 'uploading'
      ? (getUploadPreviewUrl(id) ?? '')
      : '';
  const { url: audioUrl, retryPreview } = usePreviewRetry(src);

  // A take can reuse the same file, and different canvases can reuse a node id.
  const take = nodeData.takeHistory?.at(nodeData.activeTakeIndex ?? -1);
  const previewKey = JSON.stringify([activeProjectId, activeCanvasId, output?.id, take?.id, audioUrl]);
  const attachAudio = useCallback((el: HTMLAudioElement | null) => {
    if (!el) return;
    audioRef.current = el;
    setPlaying(false);
    setReady(false);
    setMuted(false);
    setCurrentTime(0);
    setDuration(0);
    const stopWhenHidden = () => {
      if (document.hidden) el.pause();
    };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      el.pause();
      audioRef.current = null;
    };
  }, []);
  const muteLabel = muted
    ? (isZh ? '恢复试听声音' : 'Unmute preview')
    : (isZh ? '静音试听' : 'Mute preview');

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

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  const applyQuickAudioMode = (
    mode: 'text-to-speech' | 'text-to-music' | 'text-to-sfx',
    audioTrackKind: 'voiceover' | 'bgm' | 'sfx',
    fallbackModel: string,
  ) => {
    const currentModel = models.find((m) => m.id === nodeData.model);
    const supported = (currentModel?.supportedModes ?? []).map((m) => normalizeAudioMode(m));
    const patch: Partial<CanvasNodeData> = { mode, audioTrackKind };
    if (!supported.includes(mode)) {
      patch.model = fallbackModel;
    }
    updateNode(id, patch);
    selectNode(id);
  };

  const quickTryItems: Array<{
    mode: 'text-to-speech' | 'text-to-music' | 'text-to-sfx';
    audioTrackKind: 'voiceover' | 'bgm' | 'sfx';
    model: string;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'text-to-speech',
      audioTrackKind: 'voiceover',
      model: 'google/gemini-2.5-flash-tts',
      label: isZh ? '配音旁白' : 'Voiceover TTS',
      icon: <RiMicLine size={13} aria-hidden="true" />,
    },
    {
      mode: 'text-to-music',
      audioTrackKind: 'bgm',
      model: 'minimax/music-3.0',
      label: isZh ? '音乐配乐' : 'Background Music',
      icon: <RiMusic2Line size={13} aria-hidden="true" />,
    },
    {
      mode: 'text-to-sfx',
      audioTrackKind: 'sfx',
      model: 'elevenlabs/sfx-v3/text-to-sound-effects',
      label: isZh ? '场景音效' : 'Scene SFX',
      icon: <RiRhythmLine size={13} aria-hidden="true" />,
    },
  ];

  const activeAudioMode =
    nodeData.mode === 'text-to-music' || nodeData.mode === 'text-to-sfx'
      ? nodeData.mode
      : 'text-to-speech';

  return (
    <NodeFrame
      id={id}
      nodeType="audio"
      retryPreview={retryPreview}
      data={nodeData}
      selected={selected}
      widthOverride={400}
      eyebrowRight={eyebrowRight}
    >
      {audioUrl ? (
        <div className="otv-audio-player nodrag">
          <audio
            key={previewKey}
            ref={attachAudio}
            muted={muted}
            src={audioUrl}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => {
              setReady(false);
              setPlaying(false);
            }}
            onLoadedMetadata={(e) => {
              setReady(true);
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          />
          <Button
            type="button"
            variant="plain"
            className="otv-audio-play-btn"
            onClick={togglePlay}
            aria-label={playing ? (isZh ? '暂停音频' : 'Pause audio') : (isZh ? '播放音频' : 'Play audio')}
          >
            {playing ? <RiPauseLine size={13} aria-hidden="true" /> : <RiPlayLine size={13} aria-hidden="true" />}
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
              label={isZh ? '试听进度' : 'Seek audio'}
              className="otv-audio-scrubber"
              min={0}
              max={duration || 1}
              step={0.05}
              value={Math.min(currentTime, duration || 1)}
              onPreview={(next) => {
                if (audioRef.current && Number.isFinite(next)) {
                  audioRef.current.currentTime = next;
                  setCurrentTime(next);
                }
              }}
              onCommit={(next) => {
                if (audioRef.current && Number.isFinite(next)) {
                  audioRef.current.currentTime = next;
                  setCurrentTime(next);
                }
              }}
            />
          </div>

          <span className="otv-audio-time">{fmtTime(playing ? currentTime : duration)}</span>
          {ready && (
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              className="otv-audio-mute-btn"
              icon={muted ? <RiVolumeMuteLine size={16} /> : <RiVolumeUpLine size={16} />}
              aria-label={muteLabel}
              title={muteLabel}
              onClick={(event) => {
                event.stopPropagation();
                setMuted(value => !value);
              }}
            />
          )}
        </div>
      ) : (
        <div className="otv-audio-empty otv-audio-empty-rich">
          <div className="otv-empty-header">
            <span className="otv-empty-icon-badge otv-empty-icon-badge--audio" aria-hidden="true">
              {activeAudioMode === 'text-to-music' ? (
                <RiMusic2Line size={16} />
              ) : activeAudioMode === 'text-to-sfx' ? (
                getMaterialCategoryIcon('rhythm', 16)
              ) : (
                <RiVolumeUpLine size={16} />
              )}
            </span>
            <span className="otv-empty-title">
              {isZh ? '配音、配乐或场景音效' : 'Voiceover, BGM, or SFX'}
            </span>
            {audioEditorPrompt(nodeData) && (
              <div className="otv-audio-dialogue">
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
                    applyQuickAudioMode(item.mode, item.audioTrackKind, item.model);
                  }}
                >
                  {item.icon}
                  <span className="otv-empty-try-label">{item.label}</span>
                  <RiArrowRightSLine size={12} className="otv-empty-try-arrow" aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
