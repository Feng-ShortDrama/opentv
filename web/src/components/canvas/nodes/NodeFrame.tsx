import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { AlertCircle, ArrowUpRight, KeyRound, Loader2, LogIn } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { AttributedOutboundLink } from '../../common/AttributedOutboundLink';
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
  const openSettings = useAppStore((s) => s.openSettings);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-6)', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--od-space-6)' }}>
              <AlertCircle size={12} style={{ flexShrink: 0, marginTop: 'var(--od-space-2)' }} />
              <span>
                {data.errorCode === 'insufficient_balance'
                  ? isZh
                    ? 'OpenDesign 额度不足，本次未扣费'
                    : 'OpenDesign credits exhausted (not charged)'
                  : data.errorCode === 'tier_limit_exceeded'
                    ? isZh
                      ? '当前套餐不含该多模态权益（Go Plus 起解锁图/视/音）'
                      : 'Current plan does not include this multimodal tier (Go Plus+)'
                    : data.errorCode === 'auth_expired'
                      ? isZh
                        ? 'OpenDesign 登录已过期，提示词已保留'
                        : 'OpenDesign session expired (prompt preserved)'
                      : data.errorMessage || (isZh ? '生成失败，请重试' : 'Generation failed. Try again.')}
              </span>
            </div>
            {(data.errorCode === 'insufficient_balance' ||
              data.errorCode === 'tier_limit_exceeded' ||
              data.errorCode === 'auth_expired') && (
              <div
                style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--od-space-6)' }}
                data-testid={`node-error-cta-${data.errorCode}`}
              >
                {data.errorCode === 'insufficient_balance' && (
                  <AttributedOutboundLink
                    targetKind="billing_recharge"
                    hookId="node_402_topup"
                    area="canvas_node_error"
                    element="node_402_topup"
                    variant="primary"
                    size="sm"
                    icon={<ArrowUpRight size={11} aria-hidden="true" />}
                  >
                    <span>{isZh ? '充值 / 升级' : 'Top up / Upgrade'}</span>
                  </AttributedOutboundLink>
                )}
                {data.errorCode === 'tier_limit_exceeded' && (
                  <AttributedOutboundLink
                    targetKind="billing_plan"
                    hookId="node_403_upgrade"
                    area="canvas_node_error"
                    element="node_403_upgrade"
                    recommendedPlan="plus"
                    variant="primary"
                    size="sm"
                    icon={<ArrowUpRight size={11} aria-hidden="true" />}
                  >
                    <span>{isZh ? '升级 Plus 解锁' : 'Upgrade to Plus'}</span>
                  </AttributedOutboundLink>
                )}
                {data.errorCode === 'auth_expired' && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={<LogIn size={11} aria-hidden="true" />}
                    onClick={() => void loginOpenDesign({ hookId: 'session_expired_401' })}
                  >
                    <span>{isZh ? '重新登录' : 'Sign in again'}</span>
                  </Button>
                )}
                {data.errorCode !== 'auth_expired' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<KeyRound size={11} aria-hidden="true" />}
                    onClick={() => openSettings('providers')}
                  >
                    <span>{isZh ? '切 BYOK' : 'Use BYOK'}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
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
