import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { AlertCircle, Copy, GitBranch, Loader2, Play, Trash2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { formatNodeSpecSummary } from '@/utils/nodeVisuals';
import { getNodeTypeIcon } from '../../drawers/NodeListDrawer';

interface NodeFrameProps {
  id: string;
  nodeType: NodeType;
  data: CanvasNodeData;
  selected?: boolean;
  wide?: boolean;
  mediaFrameless?: boolean;
  widthOverride?: number;
  eyebrowRight?: string;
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
  children,
}) => {
  const locale = useAppStore((s) => s.locale);
  const runNode = useAppStore((s) => s.runNode);
  const duplicateNode = useAppStore((s) => s.duplicateNode);
  const branchNode = useAppStore((s) => s.branchNode);
  const selectNodeTake = useAppStore((s) => s.selectNodeTake);
  const deleteNode = useAppStore((s) => s.deleteNode);
  const isZh = locale === 'zh-CN';

  const isRunning = data.status === 'running' || data.status === 'queued';
  const isError = data.status === 'error';
  const takes = data.takeHistory ?? [];
  const activeTakeIndex = data.activeTakeIndex ?? (takes.length > 0 ? takes.length - 1 : 0);

  const primaryOutput = data.outputAssets?.[0];
  const dimsLabel =
    primaryOutput?.width && primaryOutput?.height
      ? `${primaryOutput.width} × ${primaryOutput.height}`
      : '';
  const rightMeta = eyebrowRight || dimsLabel || formatNodeSpecSummary(data, nodeType);

  return (
    <div
      className={`otv-node ${mediaFrameless ? 'otv-node-frameless' : ''} ${wide ? 'wide' : ''} ${selected ? 'selected' : ''} ${isRunning ? 'running' : ''} ${isError ? 'error' : ''}`}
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

        <div className="otv-node-eyebrow-right">
          {rightMeta && <span className="otv-node-eyebrow-meta">{rightMeta}</span>}

          <div className="otv-node-actions nodrag">
            {takes.length > 1 && (
              <div className="otv-node-takes">
                {takes.map((tk, idx) => (
                  <Button
                    key={tk.id}
                    type="button"
                    variant="plain"
                    className={`otv-node-take-btn ${idx === activeTakeIndex ? 'active' : ''}`}
                    title={isZh ? `切换到版本 v${idx + 1}` : `Switch to take v${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void selectNodeTake(id, idx);
                    }}
                  >
                    v{idx + 1}
                  </Button>
                ))}
              </div>
            )}
            <Button
              type="button"
              variant="plain"
              className="otv-node-icon-btn"
              title={isZh ? '运行此节点' : 'Run node'}
              aria-label={isZh ? '运行此节点' : 'Run node'}
              onClick={(e) => {
                e.stopPropagation();
                void runNode(id);
              }}
            >
              <Play size={11} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="plain"
              className="otv-node-icon-btn"
              title={isZh ? 'A/B 分支对比（保留上游连线）' : 'Branch A/B Compare'}
              aria-label={isZh ? 'A/B 分支对比' : 'Branch A/B Compare'}
              onClick={(e) => {
                e.stopPropagation();
                branchNode(id);
              }}
            >
              <GitBranch size={11} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="plain"
              className="otv-node-icon-btn"
              title={isZh ? '复制节点' : 'Duplicate'}
              aria-label={isZh ? '复制节点' : 'Duplicate'}
              onClick={(e) => {
                e.stopPropagation();
                duplicateNode(id);
              }}
            >
              <Copy size={11} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="plain"
              className="otv-node-icon-btn"
              title={isZh ? '删除节点' : 'Delete'}
              aria-label={isZh ? '删除节点' : 'Delete'}
              onClick={(e) => {
                e.stopPropagation();
                deleteNode(id);
              }}
            >
              <Trash2 size={11} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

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
            <div className="otv-node-running-pill">
              <Loader2 size={13} className="otv-spin" />
              <span>{data.status === 'queued' ? (isZh ? '排队中…' : 'Queued…') : isZh ? '生成中…' : 'Generating…'}</span>
            </div>
          </div>
        )}
      </div>

      {isError && data.errorMessage && (
        <div className="otv-node-error-strip nodrag" title={data.errorMessage}>
          <AlertCircle size={12} style={{ flexShrink: 0, marginTop: 'var(--od-space-2)' }} />
          <span>{data.errorMessage}</span>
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
