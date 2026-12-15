import React from 'react';
import type { NodeProps } from '@xyflow/react';
import type { CanvasNodeData } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const TextNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const updateNode = useAppStore((s) => s.updateNode);
  const isZh = locale === 'zh-CN';

  return (
    <NodeFrame id={id} nodeType="text" data={nodeData} selected={selected}>
      <textarea
        className="otv-textarea nodrag nowheel"
        rows={4}
        value={nodeData.prompt ?? ''}
        onChange={(e) => updateNode(id, { prompt: e.target.value })}
        placeholder={isZh ? '输入故事创意、角色设定或画面提示词...' : 'Enter story premise, character bio, or prompt...'}
        style={{ fontSize: 12, padding: '8px 10px' }}
      />
      {nodeData.outputText && (
        <div
          className="otv-muted nodrag nowheel"
          style={{
            fontSize: 11.5,
            padding: '7px 9px',
            borderRadius: 'var(--otv-radius-xs)',
            background: 'var(--otv-inset)',
            maxHeight: 110,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
          }}
        >
          {nodeData.outputText}
        </div>
      )}
    </NodeFrame>
  );
};
