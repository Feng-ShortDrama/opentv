import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { ChevronRight, Image as ImageIcon, Maximize2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { normalizeImageMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, openMediaLightbox, resolveMediaStageLayout } from '@/utils/nodeVisuals';
import { getUploadPreviewUrl } from '@/utils/uploadPreviewCache';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';
import { activeVisualTake, measuredSpecs } from '@/utils/takeSpecs';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ url: string; width: number; height: number } | null>(null);

  const take = activeVisualTake(nodeData);
  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : nodeData.uploadState === 'uploading'
      ? (getUploadPreviewUrl(id) ?? '')
      : '';
  const eyebrowRight =
    output?.width && output?.height ? `${output.width} × ${output.height}` : undefined;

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
    aspectRatio: take?.aspectRatio ?? nodeData.aspectRatio,
    asset: imgUrl ? output : null,
    natural: activeNatural,
  });
  const previewSubtitle = [
    formatShortModelName(take?.modelId, models),
    measuredSpecs('image', isZh, mediaWidth, mediaHeight),
  ]
    .filter(Boolean)
    .join(' · ');

  const preview = () => {
    openMediaLightbox({ kind: 'image', url: imgUrl, title: nodeData.label, subtitle: previewSubtitle });
  };

  const applyQuickMode = (mode: 'image-to-image' | 'upscale', fallbackModel: string) => {
    const currentModel = models.find((m) => m.id === nodeData.model);
    const supported = (currentModel?.supportedModes ?? []).map((m) => normalizeImageMode(m));
    const patch: Partial<CanvasNodeData> = { mode };
    if (!supported.includes(mode)) {
      patch.model = fallbackModel;
    }
    updateNode(id, patch);
    selectNode(id);
  };

  const quickTryItems: Array<{
    mode: 'image-to-image' | 'upscale';
    label: string;
    model: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'image-to-image',
      label: isZh ? '图生图参考' : 'Image-to-Image Ref',
      model: 'google/nano-banana-3/edit',
      icon: getMaterialCategoryIcon('style', 13),
    },
    {
      mode: 'upscale',
      label: isZh ? '图片高清放大' : 'HD Image Upscale',
      model: 'atlascloud/image-upscaler',
      icon: <Maximize2 size={13} aria-hidden="true" />,
    },
  ];

  return (
    <NodeFrame
      id={id}
      nodeType="image"
      data={nodeData}
      selected={selected}
      onPreview={imgUrl ? preview : undefined}
      mediaFrameless
      widthOverride={width}
      eyebrowRight={eyebrowRight}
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
        <div className="otv-media-empty otv-media-empty-rich" style={{ aspectRatio: cssAspect }}>
          <div className="otv-empty-stage-center">
            <span className="otv-empty-stage-glyph" aria-hidden="true">
              <ImageIcon size={50} strokeWidth={1.25} />
            </span>
            {nodeData.prompt && (
              <div className="otv-media-empty-prompt" data-has-prompt="true">
                {nodeData.prompt}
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
                  data-active={nodeData.mode === item.mode ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    applyQuickMode(item.mode, item.model);
                  }}
                >
                  {item.icon}
                  <span className="otv-empty-try-label">{item.label}</span>
                  <ChevronRight size={12} className="otv-empty-try-arrow" aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
