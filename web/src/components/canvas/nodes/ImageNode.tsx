import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Image as ImageIcon } from 'lucide-react';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? output.url || (activeProjectId ? api.getAssetFileUrl(activeProjectId, output.relativePath) : '')
    : '';

  const modelLabel = nodeData.model
    ? models.find((m) => m.id === nodeData.model)?.displayName ?? nodeData.model.split('/').pop() ?? nodeData.model
    : '';

  const focusPrompt = () => {
    selectNode(id);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('opentv:focus-dock-prompt', { detail: { nodeId: id } }));
    }, 30);
  };

  return (
    <NodeFrame id={id} nodeType="image" data={nodeData} selected={selected}>
      {imgUrl ? (
        <div
          className="otv-node-media"
          title={isZh ? '双击查看大图' : 'Double-click to preview'}
          onDoubleClick={(e) => {
            e.stopPropagation();
            window.dispatchEvent(
              new CustomEvent('opentv:preview-media', {
                detail: { kind: 'image', url: imgUrl, title: nodeData.label },
              }),
            );
          }}
        >
          <img src={imgUrl} alt={nodeData.label} />
        </div>
      ) : (
        <div
          className="otv-node-placeholder"
          onDoubleClick={(e) => {
            e.stopPropagation();
            focusPrompt();
          }}
        >
          <ImageIcon size={20} className="otv-subtle" />
          <div className="otv-muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>
            {nodeData.prompt
              ? nodeData.prompt.slice(0, 90) + (nodeData.prompt.length > 90 ? '...' : '')
              : isZh
                ? '双击输入提示词生成图片'
                : 'Double-click to write prompt'}
          </div>
        </div>
      )}

      {modelLabel && (
        <div className="otv-subtle" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {modelLabel}
        </div>
      )}
    </NodeFrame>
  );
};
