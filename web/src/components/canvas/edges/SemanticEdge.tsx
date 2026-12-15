import React, { useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';
import { X } from 'lucide-react';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
import type { PortChannel } from '@shared/canvas-ports';

export interface SemanticEdgeData extends Record<string, unknown> {
  channel?: PortChannel;
  semanticLabel?: string;
  onDelete?: (edgeId: string) => void;
}

export const SemanticEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  label,
  data,
}) => {
  const [hovered, setHovered] = useState(false);

  const edgeData = data as SemanticEdgeData | undefined;
  const channel: PortChannel = edgeData?.channel ?? 'text';
  const semanticLabel =
    edgeData?.semanticLabel ??
    (typeof label === 'string' && label.trim().length > 0 ? label.trim() : undefined);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <g
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <BaseEdge
          id={id}
          path={edgePath}
          markerEnd={markerEnd}
          style={style}
          interactionWidth={24}
          className={cn('otv-semantic-edge-path', `otv-edge-ch-${channel}`)}
        />
      </g>

      <EdgeLabelRenderer>
        <div
          className={cn(
            'otv-edge-label-pill nodrag nopan',
            `otv-edge-pill-ch-${channel}`,
            selected && 'selected',
            hovered && 'hovered',
            !semanticLabel && 'otv-edge-pill-empty',
          )}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          {semanticLabel && (
            <span className="otv-edge-label-text">
              <span className={cn('otv-port-dot', `otv-port-ch-${channel}`)} aria-hidden="true" />
              <span>{semanticLabel}</span>
            </span>
          )}
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            className="otv-edge-delete-btn"
            aria-label={semanticLabel ? `断开「${semanticLabel}」连线` : '断开连线'}
            title={semanticLabel ? `${semanticLabel} · 断开连线` : '断开连线'}
            icon={<X size={11} aria-hidden="true" />}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              edgeData?.onDelete?.(id);
            }}
          />
        </div>
      </EdgeLabelRenderer>
    </>
  );
};
