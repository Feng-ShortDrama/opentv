import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import RiPauseLine from 'open-design-ui/icons/pause-line';
import RiPlayFill from 'open-design-ui/icons/play-fill';
import RiPlayLine from 'open-design-ui/icons/play-line';
import RiVolumeMuteLine from 'open-design-ui/icons/volume-mute-line';
import RiVolumeUpLine from 'open-design-ui/icons/volume-up-line';
import { Button } from 'open-design-ui/button';
import { Slider } from 'open-design-ui/slider';
import { DEFAULT_MODEL_BY_MODALITY } from '@shared/model-presets';
import { normalizeVideoMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, openMediaLightbox, resolveMediaStageLayout } from '@/utils/nodeVisuals';
import { useMediaPreviewUrl } from './RecoverableMedia';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const VideoNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const { url: videoUrl, retryPreview } = useMediaPreviewUrl(activeProjectId, id, nodeData);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackDurationRef = useRef(output?.durationSec ?? nodeData.durationSec ?? 0);
  fallbackDurationRef.current = output?.durationSec ?? nodeData.durationSec ?? 0;

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(output?.durationSec ?? nodeData.durationSec ?? 0);
  const [naturalDims, setNaturalDims] = useState<{ url: string; width: number; height: number } | null>(null);

  const eyebrowRight =
    output?.width && output?.height
      ? `${output.width} × ${output.height}`
      : duration > 0
        ? fmtSec(duration)
        : undefined;

  const syncNaturalDimensions = useCallback((el: HTMLVideoElement | null, url: string) => {
    if (!el || !url) return;
    const width = el.videoWidth;
    const height = el.videoHeight;
    if (width > 0 && height > 0) {
      setNaturalDims((prev) =>
        prev && prev.url === url && prev.width === width && prev.height === height
          ? prev
          : { url, width, height },
      );
    }
  }, []);

  useLayoutEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(fallbackDurationRef.current);
    const el = videoRef.current;
    if (el && videoUrl && el.readyState >= 1) {
      syncNaturalDimensions(el, videoUrl);
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    }
  }, [videoUrl, syncNaturalDimensions]);

  const activeNatural = naturalDims?.url === videoUrl ? naturalDims : null;
  const { width, cssAspect, mediaWidth, mediaHeight } = resolveMediaStageLayout({
    aspectRatio: nodeData.aspectRatio,
    asset: videoUrl ? output : null,
    natural: activeNatural,
  });
  const activeTake = nodeData.takeHistory?.[nodeData.activeTakeIndex ?? -1];
  const take = output && activeTake?.outputAssets?.some(asset => asset.id === output.id) ? activeTake : undefined;
  const modelShort = formatShortModelName(take?.modelId ?? nodeData.model, models);
  const resolution = take?.resolution ?? nodeData.resolution;
  const durationSec = take?.durationSec ?? output?.durationSec ?? nodeData.durationSec;
  const sizeLabel = mediaWidth && mediaHeight ? `${mediaWidth}×${mediaHeight}` : nodeData.aspectRatio;
  const previewSubtitle = [modelShort, sizeLabel, resolution?.toUpperCase(), durationSec ? `${durationSec}s` : '']
    .filter(Boolean)
    .join(' · ');

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = !vid.muted;
    setMuted(vid.muted);
  };

  const handleSeek = (next: number) => {
    const vid = videoRef.current;
    if (vid && Number.isFinite(next)) {
      vid.currentTime = next;
      setCurrentTime(next);
    }
  };

  const preview = () => {
    videoRef.current?.pause();
    openMediaLightbox({ kind: 'video', url: videoUrl, title: nodeData.label, subtitle: previewSubtitle });
  };

  const applyQuickMode = (
    mode: 'image-to-video' | 'first-last-frame' | 'reference-to-video',
    fallbackModel: string,
  ) => {
    const currentModel = models.find((m) => m.id === nodeData.model);
    const supported = (currentModel?.supportedModes ?? []).map((m) => normalizeVideoMode(m));
    const patch: Partial<CanvasNodeData> = { mode };
    if (!supported.includes(mode)) {
      patch.model = fallbackModel;
    }
    updateNode(id, patch);
    selectNode(id);
  };

  const quickTryItems: Array<{
    mode: 'image-to-video' | 'first-last-frame' | 'reference-to-video';
    label: string;
    model: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'image-to-video',
      label: isZh ? '首帧生视频' : 'First Frame to Video',
      model: DEFAULT_MODEL_BY_MODALITY.video,
      icon: getMaterialCategoryIcon('composition', 13),
    },
    {
      mode: 'first-last-frame',
      label: isZh ? '首尾帧运镜' : 'First & Last Frame',
      model: 'black-forest-labs/flux-3/first-last-frame-to-video',
      icon: getMaterialCategoryIcon('camera', 13),
    },
    {
      mode: 'reference-to-video',
      label: isZh ? '参考图生视频' : 'Reference to Video',
      model: 'minimax/h3-fast/reference-to-video',
      icon: getMaterialCategoryIcon('rhythm', 13),
    },
  ];

  return (
    <NodeFrame
      id={id}
      nodeType="video"
      retryPreview={retryPreview}
      data={nodeData}
      selected={selected}
      onPreview={videoUrl ? preview : undefined}
      mediaFrameless
      widthOverride={width}
      eyebrowRight={eyebrowRight}
      layoutSignature={`${width}:${cssAspect}`}
    >
      {videoUrl ? (
        <div
          className="otv-media-stage otv-video-stage"
          style={{ aspectRatio: cssAspect }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            preview();
          }}
        >
          <video
            key={videoUrl}
            ref={videoRef}
            src={videoUrl}
            muted={muted}
            playsInline
            loop
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              syncNaturalDimensions(e.currentTarget, videoUrl);
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onClick={togglePlay}
          />

          {/* LibTV-style overlaid minimal transport bar */}
          <div className="otv-video-hud nodrag" onClick={(e) => e.stopPropagation()}>
            <Button
              type="button"
              variant="plain"
              className="otv-video-hud-btn"
              onClick={togglePlay}
              aria-label={playing ? (isZh ? '暂停' : 'Pause') : (isZh ? '播放' : 'Play')}
            >
              {playing ? <RiPauseLine size={12} aria-hidden="true" /> : <RiPlayLine size={12} aria-hidden="true" />}
            </Button>
            <span className="otv-video-hud-time">{fmtSec(currentTime)}</span>
            <Slider
              label="Seek video"
              className="otv-video-hud-scrubber"
              min={0}
              max={duration || 1}
              step={0.05}
              value={Math.min(currentTime, duration || 1)}
              onPreview={handleSeek}
              onCommit={handleSeek}
            />
            <span className="otv-video-hud-time">{fmtSec(duration)}</span>
            <Button
              type="button"
              variant="plain"
              className="otv-video-hud-btn"
              onClick={toggleMute}
              aria-label={muted ? (isZh ? '取消静音' : 'Unmute') : (isZh ? '静音' : 'Mute')}
            >
              {muted ? <RiVolumeMuteLine size={12} aria-hidden="true" /> : <RiVolumeUpLine size={12} aria-hidden="true" />}
            </Button>
          </div>
        </div>
      ) : (
        <div className="otv-media-empty otv-media-empty-rich" style={{ aspectRatio: cssAspect }}>
          <div className="otv-empty-stage-center">
            <span className="otv-empty-stage-glyph" aria-hidden="true">
              <RiPlayFill size={46} />
            </span>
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
                  data-active={nodeData.mode === item.mode ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    applyQuickMode(item.mode, item.model);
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
