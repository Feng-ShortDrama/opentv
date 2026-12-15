import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { Film, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { Slider } from 'open-design-ui/slider';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, openMediaLightbox, resolveMediaStageLayout } from '@/utils/nodeVisuals';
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
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const videoUrl = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : '';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackDurationRef = useRef(output?.durationSec ?? nodeData.durationSec ?? 0);
  fallbackDurationRef.current = output?.durationSec ?? nodeData.durationSec ?? 0;

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(output?.durationSec ?? nodeData.durationSec ?? 0);
  const [naturalDims, setNaturalDims] = useState<{ url: string; width: number; height: number } | null>(null);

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
  const modelShort = formatShortModelName(nodeData.model, models);
  const sizeLabel = mediaWidth && mediaHeight ? `${mediaWidth}×${mediaHeight}` : nodeData.aspectRatio;
  const previewSubtitle = [modelShort, sizeLabel, nodeData.resolution?.toUpperCase(), nodeData.durationSec ? `${nodeData.durationSec}s` : '']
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

  return (
    <NodeFrame
      id={id}
      nodeType="video"
      data={nodeData}
      selected={selected}
      onPreview={videoUrl ? preview : undefined}
      mediaFrameless
      widthOverride={width}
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
              {playing ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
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
              {muted ? <VolumeX size={12} aria-hidden="true" /> : <Volume2 size={12} aria-hidden="true" />}
            </Button>
          </div>
        </div>
      ) : (
        <div className="otv-media-empty" style={{ aspectRatio: cssAspect }}>
          <Film size={24} strokeWidth={1.5} className="otv-subtle" />
          <div className="otv-media-empty-prompt" data-has-prompt={!!nodeData.prompt}>
            {nodeData.prompt
              ? nodeData.prompt
              : isZh
                ? '连接首帧画面或描述动态运镜'
                : 'Connect keyframe or describe camera motion'}
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
