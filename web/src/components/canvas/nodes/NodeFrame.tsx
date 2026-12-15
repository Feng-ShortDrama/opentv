import React, { useEffect, useRef, useState } from 'react';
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
  const updateNode = useAppStore((s) => s.updateNode);
  const duplicateNode = useAppStore((s) => s.duplicateNode);
  const branchNode = useAppStore((s) => s.branchNode);
  const selectNodeTake = useAppStore((s) => s.selectNodeTake);
  const deleteNode = useAppStore((s) => s.deleteNode);
  const isZh = locale === 'zh-CN';

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(data.label);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const handleDownPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setDraftTitle(data.label);
  }, [data.label]);

  useEffect(() => {
    const onRename = (ev: Event) => {
      const detail = (ev as CustomEvent<{ nodeId?: string }>).detail;
      if (detail?.nodeId === id) {
        setDraftTitle(data.label);
        setEditingTitle(true);
      }
    };
    window.addEventListener('opentv:rename-node', onRename);
    return () => window.removeEventListener('opentv:rename-node', onRename);
  }, [id, data.label]);

  useEffect(() => {
    if (!editingTitle) return;
    const input = titleInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingTitle]);

  const commitTitle = () => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== data.label) {
      updateNode(id, { label: trimmed });
    } else {
      setDraftTitle(data.label);
    }
    setEditingTitle(false);
  };

  const isRunning = data.status === 'running' || data.status === 'queued';
  const isError = data.status === 'error';
  const isCompleted = data.status === 'completed';
  const takes = data.takeHistory ?? [];
  const activeTakeIndex = data.activeTakeIndex ?? (takes.length > 0 ? takes.length - 1 : 0);

  const specParts = [
    data.aspectRatio && data.aspectRatio !== 'auto' ? data.aspectRatio : null,
    data.durationSec ? `${data.durationSec}s` : null,
    data.resolution && nodeType !== 'text' && nodeType !== 'audio' ? data.resolution.toUpperCase() : null,
    typeof data.lastCostUsd === 'number' && data.lastCostUsd > 0 ? `$${data.lastCostUsd.toFixed(4)}` : null,
  ].filter((part): part is string => Boolean(part));

  const statusPill = () => {
    if (isRunning) {
      return (
        <span className="otv-badge otv-badge-cyan">
          <Loader2 size={10} style={{ animation: 'spin 1s linear infinite' }} />
          {data.status === 'queued' ? (isZh ? '排队中' : 'Queued') : isZh ? '生成中' : 'Running'}
        </span>
      );
    }
    if (isError) {
      return <span className="otv-badge otv-badge-danger">{isZh ? '失败' : 'Error'}</span>;
    }
    return null;
  };

  const hasMetaRow = specParts.length > 0 || takes.length > 1 || isRunning || isError;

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
          {editingTitle ? (
            <input
              ref={titleInputRef}
              type="text"
              className="otv-node-title-input nodrag nowheel"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTitle();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftTitle(data.label);
                  setEditingTitle(false);
                }
              }}
            />
          ) : (
            <span
              className="otv-node-title"
              title={isZh ? `${data.label}（双击重命名）` : `${data.label} (Double-click to rename)`}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setDraftTitle(data.label);
                setEditingTitle(true);
              }}
            >
              {data.label}
            </span>
          )}
          {isCompleted && !editingTitle && (
            <span className="otv-node-done-dot" title={isZh ? '已完成' : 'Done'} />
          )}
        </div>

        <div className="otv-node-actions nodrag">
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '运行此节点' : 'Run node'}
            aria-label={isZh ? '运行此节点' : 'Run node'}
            icon={<Play size={12} aria-hidden="true" />}
            onClick={(e: React.MouseEvent) => {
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
            onClick={(e: React.MouseEvent) => {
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
            onClick={(e: React.MouseEvent) => {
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
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              deleteNode(id);
            }}
          />
        </div>
      </div>

      {hasMetaRow && (
        <div className="otv-node-meta">
          {specParts.length > 0 && (
            <span className="otv-node-meta-line">{specParts.join(' · ')}</span>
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
                  onClick={(e: React.MouseEvent) => {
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
      )}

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
        title={isZh ? '点击快速创建下游节点，或拖拽连线' : 'Click to add next node or drag to connect'}
        onPointerDown={(e) => {
          handleDownPosRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const down = handleDownPosRef.current;
          handleDownPosRef.current = null;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 6) {
            return;
          }
          e.stopPropagation();
          window.dispatchEvent(
            new CustomEvent('opentv:open-spawn-from-node', {
              detail: {
                nodeId: id,
                nodeType,
                clientX: e.clientX,
                clientY: e.clientY,
              },
            }),
          );
        }}
      >
        +
      </Handle>
    </div>
  );
};
