import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { Copy, GitBranch, Loader2, Play, Trash2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
import type { CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { getNodeTypeIcon } from '../../drawers/NodeListDrawer';

interface NodeFrameProps {
  id: string;
  nodeType: NodeType;
  data: CanvasNodeData;
  selected?: boolean;
  wide?: boolean;
  children: React.ReactNode;
}

export const NodeFrame: React.FC<NodeFrameProps> = ({
  id,
  nodeType,
  data,
  selected,
  wide,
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

  const statusPill = () => {
    if (isRunning) {
      return (
        <span className="otv-badge otv-badge-cyan">
          <Loader2 size={10} style={{ animation: 'spin 1s linear infinite' }} />
          {data.status === 'queued' ? (isZh ? '排队中' : 'Queued') : isZh ? '生成中' : 'Running'}
        </span>
      );
    }
    if (data.status === 'completed') {
      return <span className="otv-badge otv-badge-success">{isZh ? '已完成' : 'Done'}</span>;
    }
    if (isError) {
      return <span className="otv-badge otv-badge-danger">{isZh ? '失败' : 'Error'}</span>;
    }
    return null;
  };

  return (
    <div
      className={`otv-node ${wide ? 'wide' : ''} ${selected ? 'selected' : ''} ${isRunning ? 'running' : ''} ${isError ? 'error' : ''}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className="otv-handle otv-handle-left"
        title={isZh ? '连入参考/上游节点' : 'Input handle'}
      >
        +
      </Handle>

      <div className="otv-node-header">
        <div className="otv-node-title-wrap">
          <span className="otv-node-icon">{getNodeTypeIcon(nodeType)}</span>
          <span className="otv-node-title" title={data.label}>
            {data.label}
          </span>
        </div>

        <div className="otv-node-actions nodrag">
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '运行此节点' : 'Run node'}
            aria-label={isZh ? '运行此节点' : 'Run node'}
            icon={<Play size={12} aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              void runNode(id);
            }}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? 'A/B 分支对比（保留上游连线）' : 'Branch A/B Compare'}
            aria-label={isZh ? 'A/B 分支对比' : 'Branch A/B Compare'}
            icon={<GitBranch size={12} aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              branchNode(id);
            }}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '复制节点' : 'Duplicate'}
            aria-label={isZh ? '复制节点' : 'Duplicate'}
            icon={<Copy size={12} aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              duplicateNode(id);
            }}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '删除节点' : 'Delete'}
            aria-label={isZh ? '删除节点' : 'Delete'}
            icon={<Trash2 size={12} aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              deleteNode(id);
            }}
          />
        </div>
      </div>

      <div className="otv-node-meta">
        {data.aspectRatio && data.aspectRatio !== 'auto' && (
          <span className="otv-badge">{data.aspectRatio}</span>
        )}
        {data.durationSec ? <span className="otv-badge">{data.durationSec}s</span> : null}
        {data.resolution && nodeType !== 'text' && nodeType !== 'audio' && (
          <span className="otv-badge">{data.resolution.toUpperCase()}</span>
        )}
        {typeof data.lastCostUsd === 'number' && data.lastCostUsd > 0 && (
          <span className="otv-badge otv-badge-gold">${data.lastCostUsd.toFixed(4)}</span>
        )}
        {takes.length > 1 && (
          <div className="nodrag" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {takes.map((tk, idx) => (
              <Button
                key={tk.id}
                type="button"
                variant="plain"
                className={cn('otv-badge otv-badge-btn', idx === activeTakeIndex && 'otv-badge-accent')}
                style={{ padding: '0 7px', height: 20, fontSize: 10.5 }}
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
        {statusPill()}
      </div>

      <div className="otv-node-body">
        {children}
        {isError && data.errorMessage && (
          <div
            className="otv-badge otv-badge-danger"
            style={{ height: 'auto', padding: '5px 8px', whiteSpace: 'normal', borderRadius: 'var(--otv-radius-xs)' }}
          >
            {data.errorMessage}
          </div>
        )}
      </div>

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
