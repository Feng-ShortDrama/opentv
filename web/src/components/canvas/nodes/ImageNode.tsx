import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Image as ImageIcon, Maximize2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { formatShortModelName, getMediaNodeDimensions, openMediaLightbox } from '@/utils/nodeVisuals';
import { NodeFrame } from './NodeFrame';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? output.url || (activeProjectId ? api.getAssetFileUrl(activeProjectId, output.relativePath) : '')
    : '';

  const { width, cssAspect } = getMediaNodeDimensions(nodeData.aspectRatio);
  const modelShort = formatShortModelName(nodeData.model, models);
  const previewSubtitle = [modelShort, nodeData.aspectRatio, nodeData.resolution?.toUpperCase()]
    .filter(Boolean)
    .join(' · ');

  return (
    <NodeFrame
      id={id}
      nodeType="image"
      data={nodeData}
      selected={selected}
      mediaFrameless
      widthOverride={width}
    >
      {imgUrl ? (
        <div
          className="otv-media-stage"
          style={{ aspectRatio: output?.width && output?.height ? `${output.width} / ${output.height}` : cssAspect }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            openMediaLightbox({ kind: 'image', url: imgUrl, title: nodeData.label, subtitle: previewSubtitle });
          }}
        >
          <img src={imgUrl} alt={nodeData.label} draggable={false} />

          <Button
            type="button"
            variant="plain"
            className="otv-media-expand-btn nodrag"
            title={isZh ? '放大预览' : 'Expand preview'}
            aria-label={isZh ? '放大预览' : 'Expand preview'}
            onClick={(e) => {
              e.stopPropagation();
              openMediaLightbox({ kind: 'image', url: imgUrl, title: nodeData.label, subtitle: previewSubtitle });
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
          </Button>

          {modelShort && <span className="otv-media-corner-tag">{modelShort}</span>}
        </div>
      ) : (
        <div className="otv-media-empty" style={{ aspectRatio: cssAspect }}>
          <ImageIcon size={24} strokeWidth={1.5} className="otv-subtle" />
          <div className="otv-media-empty-prompt">
            {nodeData.prompt
              ? nodeData.prompt
              : isZh
                ? '选中后在下方输入画面描述'
                : 'Select and describe the frame below'}
          </div>
          {modelShort && <span className="otv-media-empty-model">{modelShort}</span>}
        </div>
      )}
    </NodeFrame>
  );
};
