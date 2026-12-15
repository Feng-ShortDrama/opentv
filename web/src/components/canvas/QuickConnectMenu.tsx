import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import type { QuickSpawnOption } from '@shared/canvas-ports';
import { getNodeTypeIcon } from '../drawers/NodeListDrawer';

export interface QuickConnectMenuProps {
  screenX: number;
  screenY: number;
  stageWidth: number;
  stageHeight: number;
  direction: 'downstream' | 'upstream';
  anchorLabel?: string;
  options: QuickSpawnOption[];
  isZh: boolean;
  onSelect: (option: QuickSpawnOption) => void;
  onClose: () => void;
}

export const QuickConnectMenu: React.FC<QuickConnectMenuProps> = ({
  screenX,
  screenY,
  stageWidth,
  stageHeight,
  direction,
  anchorLabel,
  options,
  isZh,
  onSelect,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [options]);

  useEffect(() => {
    const handleMouseDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
        return;
      }

      if (options.length === 0) return;

      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        setActiveIndex((prev) => (prev + 1) % options.length);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      } else if (ev.key === 'Enter') {
        const activeEl = document.activeElement;
        if (menuRef.current && activeEl && menuRef.current.contains(activeEl)) {
          return;
        }
        const chosen = options[activeIndex];
        if (chosen) {
          ev.preventDefault();
          onSelect(chosen);
        }
      }
    };

    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [activeIndex, onClose, onSelect, options]);

  const left = Math.min(Math.max(12, screenX), Math.max(12, stageWidth - 268));
  const top = Math.min(Math.max(12, screenY), Math.max(12, stageHeight - 340));

  const headerTitle =
    direction === 'downstream'
      ? isZh
        ? anchorLabel
          ? `从「${anchorLabel}」继续创建`
          : '继续创建下游节点'
        : anchorLabel
          ? `Continue from "${anchorLabel}"`
          : 'Add downstream node'
      : isZh
        ? anchorLabel
          ? `为「${anchorLabel}」添加上游输入`
          : '添加上游输入节点'
        : anchorLabel
          ? `Add upstream input for "${anchorLabel}"`
          : 'Add upstream input';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={headerTitle}
      className="otv-quick-connect-menu nowheel"
      style={{ left, top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="otv-quick-connect-header">
        <span className="otv-quick-connect-title" title={headerTitle}>
          {direction === 'downstream' ? (
            <ArrowRight size={12} aria-hidden="true" />
          ) : (
            <ArrowLeft size={12} aria-hidden="true" />
          )}
          <span className="otv-quick-connect-title-text">{headerTitle}</span>
        </span>
        <span className="otv-ctx-shortcut">Esc</span>
      </div>

      <div className="otv-quick-connect-list">
        {options.length === 0 ? (
          <div className="otv-quick-connect-empty">
            {isZh ? '暂无可连接的推荐节点' : 'No compatible nodes available'}
          </div>
        ) : (
          options.map((opt, idx) => (
            <Button
              key={opt.id}
              type="button"
              role="menuitem"
              variant="plain"
              className={cn('otv-quick-connect-item', idx === activeIndex && 'active')}
              onMouseEnter={() => setActiveIndex(idx)}
              onFocus={() => setActiveIndex(idx)}
              onClick={() => onSelect(opt)}
            >
              <span className="otv-node-icon" aria-hidden="true">
                {getNodeTypeIcon(opt.nodeType)}
              </span>
              <span className="otv-quick-connect-body">
                <span className="otv-quick-connect-label-row">
                  <span className="otv-quick-connect-label">{isZh ? opt.labelZh : opt.labelEn}</span>
                  <span
                    className={cn('otv-port-dot', `otv-port-ch-${opt.channel}`)}
                    aria-hidden="true"
                  />
                </span>
                <span className="otv-quick-connect-desc">{isZh ? opt.descZh : opt.descEn}</span>
              </span>
            </Button>
          ))
        )}
      </div>
    </div>
  );
};
