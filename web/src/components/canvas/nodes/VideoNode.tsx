import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Film } from 'lucide-react';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const VideoNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const models = useAppStore((s) => s.models);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const videoUrl = output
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
    <NodeFrame id={id} nodeType="video" data={nodeData} selected={selected}>
      {videoUrl ? (
        <div
          className="otv-node-media nodrag"
          title={isZh ? '双击放大播放' : 'Double-click to preview'}
          onDoubleClick={(e) => {
            e.stopPropagation();
            window.dispatchEvent(
              new CustomEvent('opentv:preview-media', {
                detail: { kind: 'video', url: videoUrl, title: nodeData.label },
              }),
            );
          }}
        >
          <video src={videoUrl} controls playsInline preload="metadata" />
        </div>
      ) : (
        <div
          className="otv-node-placeholder"
          onDoubleClick={(e) => {
            e.stopPropagation();
            focusPrompt();
          }}
        >
          <Film size={20} className="otv-subtle" />
          <div className="otv-muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>
            {nodeData.prompt
              ? nodeData.prompt.slice(0, 90) + (nodeData.prompt.length > 90 ? '...' : '')
              : isZh
                ? '双击输入提示词，或拖入首帧图'
                : 'Double-click for prompt, or connect keyframe'}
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
