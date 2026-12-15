import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clapperboard,
  Hand,
  Laptop,
  LayoutGrid,
  Maximize2,
  Mouse,
  MousePointer2,
  Play,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
import { Slider } from 'open-design-ui/slider';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore, type ViewMode } from '@/store/useAppStore';
import type { CanvasInputMode } from '@/utils/canvasInput';
import { useDismissable } from '@/utils/useDismissable';

interface CanvasBottomBarProps {
  zoomPercent: number;
  onSetZoom: (zoom: number, immediate?: boolean) => void;
  onFitView: () => void;
  onAutoLayout: () => void;
}

export const CanvasBottomBar: React.FC<CanvasBottomBarProps> = ({
  zoomPercent,
  onSetZoom,
  onFitView,
  onAutoLayout,
}) => {
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const canvasToolMode = useAppStore((s) => s.canvasToolMode);
  const setCanvasToolMode = useAppStore((s) => s.setCanvasToolMode);
  const canvasInputMode = useAppStore((s) => s.canvasInputMode);
  const setCanvasInputMode = useAppStore((s) => s.setCanvasInputMode);
  const viewMode = useAppStore((s) => s.viewMode);
  const setViewMode = useAppStore((s) => s.setViewMode);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const runWorkflow = useAppStore((s) => s.runWorkflow);

  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [inputMenuOpen, setInputMenuOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  const closeMenus = useCallback(() => {
    setViewMenuOpen(false);
    setZoomMenuOpen(false);
    setInputMenuOpen(false);
  }, []);

  useDismissable(viewMenuOpen || zoomMenuOpen || inputMenuOpen, closeMenus, barRef);

  const handleSwitchViewMode = (mode: ViewMode) => {
    setViewMenuOpen(false);
    setViewMode(mode);
    if (activeProjectId) {
      void navigate(buildWorkspacePath(activeProjectId, mode, activeCanvasId));
    }
  };

  const isZh = locale === 'zh-CN';
  const nodeCount = canvas?.nodes.length ?? 0;

  const inputModes: Array<{ id: CanvasInputMode; label: string; icon: React.ReactNode }> = [
    { id: 'auto', label: isZh ? '自动识别' : 'Auto', icon: <SlidersHorizontal size={13} /> },
    { id: 'trackpad', label: isZh ? '触控板 (Mac)' : 'Trackpad (Mac)', icon: <Laptop size={13} /> },
    { id: 'mouse', label: isZh ? '鼠标 (Win)' : 'Mouse (Win)', icon: <Mouse size={13} /> },
  ];

  const activeInputIcon =
    canvasInputMode === 'trackpad' ? (
      <Laptop size={13} />
    ) : canvasInputMode === 'mouse' ? (
      <Mouse size={13} />
    ) : (
      <SlidersHorizontal size={13} />
    );

  return (
    <div ref={barRef} className="otv-canvas-bottom-bar nowheel">
      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        className={cn(canvasToolMode === 'select' && 'otv-tool-active')}
        title={isZh ? '选择模式 (V)' : 'Select Mode (V)'}
        aria-label={isZh ? '选择模式' : 'Select Mode'}
        icon={<MousePointer2 size={14} aria-hidden="true" />}
        onClick={() => setCanvasToolMode('select')}
      />
      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        className={cn(canvasToolMode === 'pan' && 'otv-tool-active')}
        title={isZh ? '抓手平移 (H / Space)' : 'Pan Mode (H / Space)'}
        aria-label={isZh ? '抓手平移' : 'Pan Mode'}
        icon={<Hand size={14} aria-hidden="true" />}
        onClick={() => setCanvasToolMode('pan')}
      />

      {/* Mac Trackpad / Windows Mouse Input Switcher */}
      <div className="otv-popover-anchor">
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          title={
            isZh
              ? '画布交互模式（触控板 / 鼠标）'
              : 'Canvas Input Mode (Trackpad / Mouse)'
          }
          aria-label={isZh ? '画布交互模式' : 'Canvas Input Mode'}
          data-testid="canvas-input-mode-btn"
          icon={activeInputIcon}
          onClick={() => {
            setInputMenuOpen((v) => !v);
            setViewMenuOpen(false);
            setZoomMenuOpen(false);
          }}
        />

        {inputMenuOpen && (
          <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ minWidth: 190 }}>
            <div className="otv-subtle" style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }}>
              {isZh ? 'Mac / Win 操作方式' : 'Mac / Win Input Mode'}
            </div>
            {inputModes.map((item) => (
              <Button
                key={item.id}
                type="button"
                variant="plain"
                className={cn('otv-mention-item', canvasInputMode === item.id && 'active')}
                data-testid={`canvas-input-mode-option-${item.id}`}
                onClick={() => {
                  setCanvasInputMode(item.id);
                  setInputMenuOpen(false);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {canvasInputMode === item.id && <Check size={13} aria-hidden="true" />}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div style={{ width: 1, height: 14, background: 'var(--otv-border-subtle)', margin: '0 2px' }} />

      {/* View Switcher Popover (节点画布 <-> 故事板) */}
      <div className="otv-popover-anchor">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setViewMenuOpen((v) => !v);
            setZoomMenuOpen(false);
            setInputMenuOpen(false);
          }}
        >
          {viewMode === 'storyboard' ? (
            <Clapperboard size={13} aria-hidden="true" />
          ) : (
            <Workflow size={13} aria-hidden="true" />
          )}
          <span>{viewMode === 'storyboard' ? (isZh ? '故事板' : 'Storyboard') : isZh ? '节点画布' : 'Node Canvas'}</span>
          <ChevronDown size={11} aria-hidden="true" />
        </Button>

        {viewMenuOpen && (
          <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ minWidth: 180 }}>
            <Button
              type="button"
              variant="plain"
              className={cn('otv-mention-item', viewMode === 'canvas' && 'active')}
              onClick={() => handleSwitchViewMode('canvas')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Workflow size={14} aria-hidden="true" />
                {isZh ? '节点画布' : 'Node Canvas'}
              </span>
              {viewMode === 'canvas' && <Check size={13} aria-hidden="true" />}
            </Button>
            <Button
              type="button"
              variant="plain"
              className={cn('otv-mention-item', viewMode === 'storyboard' && 'active')}
              onClick={() => handleSwitchViewMode('storyboard')}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Clapperboard size={14} aria-hidden="true" />
                {isZh ? '故事板' : 'Storyboard'}
              </span>
              {viewMode === 'storyboard' && <Check size={13} aria-hidden="true" />}
            </Button>
          </div>
        )}
      </div>

      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        title={isZh ? '自动整理节点布局' : 'Auto-Layout DAG'}
        aria-label={isZh ? '自动整理节点布局' : 'Auto-Layout DAG'}
        icon={<LayoutGrid size={14} aria-hidden="true" />}
        onClick={onAutoLayout}
      />

      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        title={isZh ? '适应画布视图' : 'Fit View'}
        aria-label={isZh ? '适应画布视图' : 'Fit View'}
        icon={<Maximize2 size={14} aria-hidden="true" />}
        onClick={onFitView}
      />

      {/* Zoom % Popover */}
      <div className="otv-popover-anchor">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setZoomMenuOpen((v) => !v);
            setViewMenuOpen(false);
            setInputMenuOpen(false);
          }}
        >
          <span>{zoomPercent}%</span>
          <ChevronDown size={11} aria-hidden="true" />
        </Button>

        {zoomMenuOpen && (
          <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ minWidth: 180 }}>
            <div style={{ padding: '4px 6px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                <span className="otv-subtle">{isZh ? '缩放比例' : 'Zoom'}</span>
                <span style={{ fontFamily: 'var(--otv-font-mono)', fontWeight: 600 }}>{zoomPercent}%</span>
              </div>
              <Slider
                label={isZh ? '画布缩放比例' : 'Canvas zoom'}
                value={Math.min(200, Math.max(25, zoomPercent))}
                min={25}
                max={200}
                step={5}
                onPreview={(val: number) => onSetZoom(val / 100, true)}
                onCommit={(val: number) => onSetZoom(val / 100, true)}
              />
            </div>
            <div className="otv-divider" style={{ margin: '2px 0 4px' }} />
            {[50, 75, 100, 125, 150].map((pct) => (
              <Button
                key={pct}
                type="button"
                variant="plain"
                className={cn('otv-mention-item', zoomPercent === pct && 'active')}
                onClick={() => {
                  onSetZoom(pct / 100);
                  setZoomMenuOpen(false);
                }}
              >
                <span>{pct}%</span>
              </Button>
            ))}
            <Button
              type="button"
              variant="plain"
              className="otv-mention-item"
              onClick={() => {
                onFitView();
                setZoomMenuOpen(false);
              }}
            >
              <span>{isZh ? '适应画面' : 'Fit View'}</span>
            </Button>
          </div>
        )}
      </div>

      {nodeCount > 0 && (
        <>
          <div style={{ width: 1, height: 14, background: 'var(--otv-border-subtle)', margin: '0 2px' }} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="otv-bottom-run-btn"
            icon={<Play size={12} aria-hidden="true" />}
            onClick={() => void runWorkflow()}
            title={isZh ? '按 DAG 拓扑顺序运行整条工作流' : 'Run full DAG workflow'}
          >
            <span>{isZh ? '运行' : 'Run'}</span>
          </Button>
        </>
      )}
    </div>
  );
};
