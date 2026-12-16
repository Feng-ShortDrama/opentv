import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import RiPauseLine from 'open-design-ui/icons/pause-line';
import RiPlayFill from 'open-design-ui/icons/play-fill';
import RiPlayLine from 'open-design-ui/icons/play-line';
import RiSparkling2Line from 'open-design-ui/icons/sparkling-2-line';
import RiVolumeMuteLine from 'open-design-ui/icons/volume-mute-line';
import RiVolumeUpLine from 'open-design-ui/icons/volume-up-line';
import { Button } from 'open-design-ui/button';
import { Slider } from 'open-design-ui/slider';
import { normalizeVideoMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useMediaScrubber } from '@/components/common/useMediaScrubber';
import { resolveNodeModeSwitchPatch } from '@/components/canvas/nodeModeSelection';
import { videoOrders } from '@/i18n/video-orders';
import { useAppStore } from '@/store/useAppStore';
import { formatMediaTime } from '@/utils/mediaPlayback';
import {
  formatShortModelName,
  getEmptyMediaNodeLayout,
  openMediaLightbox,
  resolveMediaStageLayout,
} from '@/utils/nodeVisuals';
import { useMediaPreviewUrl } from './RecoverableMedia';
import { NodeFrame } from './NodeFrame';
import { activeVisualTake, measuredSpecs, outputDuration } from '@/utils/takeSpecs';

interface VideoTransportHudProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  duration: number;
  muted: boolean;
  isZh: boolean;
  onTogglePlay: (e: React.MouseEvent) => void;
  onToggleMute: (e: React.MouseEvent) => void;
}

const VideoTransportHud: React.FC<VideoTransportHudProps> = ({
  videoRef,
  videoUrl,
  duration,
  muted,
  isZh,
  onTogglePlay,
  onToggleMute,
}) => {
  const { playing, currentTime, scrubberStep, onSeekPreview, onSeekCommit, onSeekEnd } =
    useMediaScrubber({
      mediaRef: videoRef,
      mediaKey: videoUrl,
      duration,
    });
  const maxDuration = duration > 0 ? duration : 1;

  return (
    <div className="otv-video-hud nodrag" onClick={(e) => e.stopPropagation()}>
      <Button
        type="button"
        variant="plain"
        className="otv-video-hud-btn"
        onClick={onTogglePlay}
        aria-label={playing ? (isZh ? '暂停' : 'Pause') : (isZh ? '播放' : 'Play')}
      >
        {playing ? <RiPauseLine size={12} aria-hidden="true" /> : <RiPlayLine size={12} aria-hidden="true" />}
      </Button>
      <span className="otv-video-hud-time">{formatMediaTime(currentTime, duration)}</span>
      <Slider
        label="Seek video"
        className="otv-video-hud-scrubber"
        min={0}
        max={maxDuration}
        step={scrubberStep}
        value={Math.min(currentTime, maxDuration)}
        onPreview={onSeekPreview}
        onCommit={onSeekCommit}
        onTrack={onSeekEnd}
      />
      <span className="otv-video-hud-time">{formatMediaTime(duration, duration)}</span>
      <Button
        type="button"
        variant="plain"
        className="otv-video-hud-btn"
        onClick={onToggleMute}
        aria-label={muted ? (isZh ? '取消静音' : 'Unmute') : (isZh ? '静音' : 'Mute')}
      >
        {muted ? <RiVolumeMuteLine size={12} aria-hidden="true" /> : <RiVolumeUpLine size={12} aria-hidden="true" />}
      </Button>
    </div>
  );
};

export const VideoNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const providers = useAppStore((s) => s.providers);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const defaultModels = useAppStore((s) => s.userSettings.defaultModels);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const order = useAppStore(s => s.getActiveProject()?.videoOrders?.findLast(o =>
    o.canvasId === s.activeCanvasId && o.nodeId === id && o.waitTimedOut &&
    (o.status === 'pending' || o.status === 'succeeded')));
  const recoverVideoOrder = useAppStore(s => s.recoverVideoOrder);
  const [checking, setChecking] = useState(false);
  const copy = videoOrders[locale];
  const take = activeVisualTake(nodeData);
  const output = nodeData.outputAssets?.[0];
  const { url: videoUrl, retryPreview } = useMediaPreviewUrl(activeProjectId, id, nodeData);
  const videoSrc =
    videoUrl && !videoUrl.startsWith('data:') && !videoUrl.includes('#')
      ? `${videoUrl}#t=0.001`
      : videoUrl;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileDuration = outputDuration(nodeData) ?? 0;

  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(fileDuration);
  const [naturalDims, setNaturalDims] = useState<{ url: string; width: number; height: number } | null>(null);

  const eyebrowRight =
    output?.width && output?.height
      ? `${output.width} × ${output.height}`
      : duration > 0
        ? formatMediaTime(duration, duration)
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
    setDuration(fileDuration);
    const el = videoRef.current;
    if (el && videoUrl && el.readyState >= 1) {
      syncNaturalDimensions(el, videoUrl);
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    }
  }, [videoUrl, fileDuration, syncNaturalDimensions]);

  const activeNatural = naturalDims?.url === videoUrl ? naturalDims : null;
  const { width, cssAspect, mediaWidth, mediaHeight } = videoUrl
    ? resolveMediaStageLayout({
        aspectRatio: take?.aspectRatio ?? nodeData.aspectRatio,
        asset: output,
        natural: activeNatural,
      })
    : getEmptyMediaNodeLayout('video');
  const previewSubtitle = [
    formatShortModelName(take?.modelId, models),
    measuredSpecs('video', isZh, mediaWidth, mediaHeight, duration),
    take && [isZh ? '提交规格' : 'Submitted', take.resolution?.toUpperCase(),
      take.durationSec ? take.durationSec + 's' : undefined].filter(Boolean).join(' · '),
  ]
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

  const preview = () => {
    videoRef.current?.pause();
    openMediaLightbox({ kind: 'video', url: videoUrl, title: nodeData.label, subtitle: previewSubtitle });
  };

  const applyQuickMode = (
    mode: 'image-to-video' | 'first-last-frame' | 'reference-to-video',
  ) => {
    const patch = resolveNodeModeSwitchPatch({
      nodeType: 'video',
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
    mode: 'image-to-video' | 'first-last-frame' | 'reference-to-video';
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'first-last-frame',
      label: isZh ? '首尾帧生成视频' : 'First & Last Frame',
      icon: getMaterialCategoryIcon('camera', 13),
    },
    {
      mode: 'image-to-video',
      label: isZh ? '首帧生成视频' : 'First Frame to Video',
      icon: getMaterialCategoryIcon('composition', 13),
    },
    {
      mode: 'reference-to-video',
      label: isZh ? '参考图生视频' : 'Reference to Video',
      icon: <RiSparkling2Line size={13} aria-hidden="true" />,
    },
  ];
  const activeVideoMode = nodeData.mode ? normalizeVideoMode(nodeData.mode) : '';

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
      {order && nodeData.status !== 'running' && (
        <div role="status" className="nodrag" style={{ padding: 'var(--od-space-12)', overflowWrap: 'anywhere', fontSize: 'var(--od-text-sm)' }}>
          <div>{order.status === 'pending' ? copy.timedOut : copy.ready}</div>
          <div className="otv-muted">{order.taskId}</div>
          <Button type="button" size="sm" variant="secondary" disabled={checking}
            data-testid="check-video-task"
            onClick={async e => {
              e.stopPropagation();
              setChecking(true);
              try { await recoverVideoOrder(order.id); } finally { setChecking(false); }
            }}>
            {order.status === 'pending' ? copy.query : copy.recover}
          </Button>
        </div>
      )}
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
            src={videoSrc}
            muted={muted}
            playsInline
            loop
            preload="metadata"
            onLoadedMetadata={(e) => {
              syncNaturalDimensions(e.currentTarget, videoUrl);
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onClick={togglePlay}
          />

          {/* LibTV-style overlaid minimal transport bar */}
          <VideoTransportHud
            videoRef={videoRef}
            videoUrl={videoUrl}
            duration={duration}
            muted={muted}
            isZh={isZh}
            onTogglePlay={togglePlay}
            onToggleMute={toggleMute}
          />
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
                  data-active={activeVideoMode === item.mode ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    applyQuickMode(item.mode);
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
