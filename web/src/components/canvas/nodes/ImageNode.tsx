import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { Image as ImageIcon } from 'lucide-react';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, openMediaLightbox, resolveMediaStageLayout } from '@/utils/nodeVisuals';
import { NodeFrame } from './NodeFrame';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const isZh = locale === 'zh-CN';

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ url: string; width: number; height: number } | null>(null);

  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : '';

  const syncNaturalDimensions = useCallback((el: HTMLImageElement | null, url: string) => {
    if (!el || !url) return;
    const width = el.naturalWidth;
    const height = el.naturalHeight;
    if (width > 0 && height > 0) {
      setNaturalDims((prev) =>
        prev && prev.url === url && prev.width === width && prev.height === height
          ? prev
          : { url, width, height },
      );
    }
  }, []);

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && imgUrl && el.complete) {
      syncNaturalDimensions(el, imgUrl);
    }
  }, [imgUrl, syncNaturalDimensions]);

  const activeNatural = naturalDims?.url === imgUrl ? naturalDims : null;
  const { width, cssAspect, mediaWidth, mediaHeight } = resolveMediaStageLayout({
    aspectRatio: nodeData.aspectRatio,
    asset: imgUrl ? output : null,
    natural: activeNatural,
  });
  const modelShort = formatShortModelName(nodeData.model, models);
  const sizeLabel = mediaWidth && mediaHeight ? `${mediaWidth}×${mediaHeight}` : nodeData.aspectRatio;
  const previewSubtitle = [modelShort, sizeLabel, nodeData.resolution?.toUpperCase()]
    .filter(Boolean)
    .join(' · ');

  const preview = () => {
    openMediaLightbox({ kind: 'image', url: imgUrl, title: nodeData.label, subtitle: previewSubtitle });
  };

  return (
    <NodeFrame
      id={id}
      nodeType="image"
      data={nodeData}
      selected={selected}
      onPreview={imgUrl ? preview : undefined}
      mediaFrameless
      widthOverride={width}
      layoutSignature={`${width}:${cssAspect}`}
    >
      {imgUrl ? (
        <div
          className="otv-media-stage"
          style={{ aspectRatio: cssAspect }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            preview();
          }}
        >
          <img
            key={imgUrl}
            ref={imgRef}
            src={imgUrl}
            alt={nodeData.label}
            draggable={false}
            onLoad={(e) => syncNaturalDimensions(e.currentTarget, imgUrl)}
          />
        </div>
      ) : (
        <div className="otv-media-empty" style={{ aspectRatio: cssAspect }}>
          <ImageIcon size={24} strokeWidth={1.5} className="otv-subtle" />
          <div className="otv-media-empty-prompt" data-has-prompt={!!nodeData.prompt}>
            {nodeData.prompt
              ? nodeData.prompt
              : isZh
                ? '选中后在下方输入画面描述'
                : 'Select and describe the frame below'}
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
