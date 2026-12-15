import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { getNodeTypeIcon } from '../../drawers/NodeListDrawer';
import { NodeActions } from './NodeActions';

interface NodeFrameProps {
  id: string;
  nodeType: NodeType;
  data: CanvasNodeData;
  selected?: boolean;
  wide?: boolean;
  mediaFrameless?: boolean;
  widthOverride?: number;
  eyebrowRight?: string;
  onPreview?: () => void;
  children: React.ReactNode;
}

export const NodeFrame: React.FC<NodeFrameProps> = ({
  id,
  nodeType,
  data,
  selected,
  wide,
  mediaFrameless = false,
  widthOverride,
  eyebrowRight,
  onPreview,
  children,
}) => {
  const locale = useAppStore((s) => s.locale);
  const [hovered, setHovered] = React.useState(false);
  const active = useAppStore(s => s.selectedNodeId === id);
  const isZh = locale === 'zh-CN';

  const isRunning = data.status === 'running' || data.status === 'queued';
  const isError = data.status === 'error';

  return (
    <div
      className={`otv-node ${mediaFrameless ? 'otv-node-frameless' : ''} ${wide ? 'wide' : ''} ${selected ? 'selected' : ''} ${isRunning ? 'running' : ''} ${isError ? 'error' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={widthOverride ? { width: widthOverride } : undefined}
    >
      {/* LibTV-style Floating Eyebrow Header outside the card */}
      <div className="otv-node-eyebrow">
        <div className="otv-node-eyebrow-left">
          <span className="otv-node-eyebrow-icon">
            {isRunning ? <Loader2 size={12} className="otv-spin" /> : getNodeTypeIcon(nodeType)}
          </span>
          <span className="otv-node-eyebrow-title" title={data.label}>
            {data.label}
          </span>
        </div>

        {eyebrowRight && <span className="otv-node-eyebrow-meta">{eyebrowRight}</span>}
      </div>

      {(hovered || active) && (
        <NodeActions id={id} hovered={hovered} busy={isRunning} onPreview={onPreview} />
      )}

      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className="otv-handle otv-handle-left"
        title={isZh ? '连入参考/上游节点' : 'Input handle'}
      >
        +
      </Handle>

      {/* Main Immersive Card Surface */}
      <div className={`otv-node-surface ${mediaFrameless ? 'frameless' : ''}`}>
        {children}

        {isRunning && (
          <div className="otv-node-running-veil">
            <div role="status" className="otv-node-running-pill">
              <Loader2 size={13} className="otv-spin" />
              <span>{data.status === 'queued' ? (isZh ? '排队中…' : 'Queued…') : isZh ? '生成中…' : 'Generating…'}</span>
            </div>
          </div>
        )}
      </div>

      {isError && (
        <div role="alert" className="otv-node-error-strip nodrag" title={data.errorMessage}>
          <AlertCircle size={12} style={{ flexShrink: 0, marginTop: 'var(--od-space-2)' }} />
          <span>{data.errorMessage || (isZh ? '生成失败，请重试' : 'Generation failed. Try again.')}</span>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        id="out"
        className="otv-handle otv-handle-right"
        title={isZh ? '拖拽连接到下游节点' : 'Output handle'}
      >
        +
      </Handle>
    </div>
  );
};
