import React from 'react';
import { getBezierPath, type ConnectionLineComponentProps } from '@xyflow/react';
import { cn } from 'open-design-ui/cn';

export const FlowingConnectionLine: React.FC<ConnectionLineComponentProps> = ({
  fromX,
  fromY,
  fromPosition,
  toX,
  toY,
  toPosition,
  fromHandle,
  connectionLineStyle,
}) => {
  const [path] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition,
  });

  const isReverse = fromHandle?.type === 'target';

  return (
    <g className="otv-connection-line-group">
      <path
        d={path}
        fill="none"
        className="react-flow__connection-path"
        style={connectionLineStyle}
      />
      <path
        d={path}
        fill="none"
        className={cn('otv-connection-flow-overlay', isReverse && 'is-reverse')}
      />
    </g>
  );
};
