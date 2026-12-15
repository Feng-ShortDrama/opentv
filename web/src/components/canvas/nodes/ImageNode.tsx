import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { ChevronRight, Image as ImageIcon, Maximize2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { normalizeImageMode } from '@shared/node-validation';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, getMediaNodeDimensions, openMediaLightbox } from '@/utils/nodeVisuals';
import { getUploadPreviewUrl } from '@/utils/uploadPreviewCache';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? api.getAssetFileUrl(activeProjectId, output)
    : nodeData.uploadState === 'uploading'
      ? (getUploadPreviewUrl(id) ?? '')
      : '';
  const eyebrowRight =
    output?.width && output?.height ? `${output.width} × ${output.height}` : undefined;

  const { width, cssAspect } = getMediaNodeDimensions(nodeData.aspectRatio);
  const modelShort = formatShortModelName(nodeData.model, models);
  const previewSubtitle = [modelShort, nodeData.aspectRatio, nodeData.resolution?.toUpperCase()]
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
    >
      {imgUrl ? (
        <div
          className="otv-media-stage"
          style={{ aspectRatio: output?.width && output?.height ? `${output.width} / ${output.height}` : cssAspect }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            preview();
          }}
        >
          <img src={imgUrl} alt={nodeData.label} draggable={false} />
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
