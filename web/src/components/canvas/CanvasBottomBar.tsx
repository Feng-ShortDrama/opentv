import { animateSpinner } from '@/utils/animateSpinner';
import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Clapperboard,
  Hand,
  Laptop,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Mouse,
  MousePointer2,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react';
import { getStaleNodeIds } from '@shared/canvas-graph';
import { validateCanvasWorkflowInputs } from '@shared/node-validation';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { Divider } from 'open-design-ui/divider';
import { IconButton } from 'open-design-ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from 'open-design-ui/popover';
import { Slider } from 'open-design-ui/slider';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore, type ViewMode } from '@/store/useAppStore';
import type { CanvasInputMode } from '@/utils/canvasInput';
import { useNodeAvailabilityEvaluator } from './useMissingAccountModel';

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
  const activeEntities = useAppStore((s) => s.getActiveProject()?.entities);
  const canvasMediaHealth = useAppStore((s) =>
    activeProjectId && activeCanvasId
      ? s.canvasMediaHealth[`${activeProjectId}:${activeCanvasId}`]
      : undefined,
  );
  const minimapVisible = useAppStore((s) => s.minimapVisible);
  const toggleMinimap = useAppStore((s) => s.toggleMinimap);
  const runWorkflow = useAppStore((s) => s.runWorkflow);
  const runStaleNodes = useAppStore((s) => s.runStaleNodes);
  const evaluateAvailability = useNodeAvailabilityEvaluator();

  const [barEl, setBarEl] = useState<HTMLDivElement | null>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [inputMenuOpen, setInputMenuOpen] = useState(false);

  const handleSwitchViewMode = (mode: ViewMode) => {
    setViewMenuOpen(false);
    setViewMode(mode);
    if (activeProjectId) {
      void navigate(buildWorkspacePath(activeProjectId, mode, activeCanvasId));
    }
  };

  const isZh = locale === 'zh-CN';
  const nodeCount = canvas?.nodes.length ?? 0;
  const isWorkflowRunning = Boolean(
    canvas?.nodes.some((n) => n.data.status === 'running' || n.data.status === 'queued'),
  );
  const staleIds = canvas ? getStaleNodeIds(canvas.nodes) : [];
  const staleCount = staleIds.length;
  const hasMediaHealthIssues = Boolean(canvasMediaHealth && Object.keys(canvasMediaHealth).length > 0);
  const workflowDisabledReason = (() => {
    for (const node of canvas?.nodes ?? []) {
      const availability = evaluateAvailability(node);
      if (!availability.ready) return availability.reason;
    }
    if (canvas && hasMediaHealthIssues) {
      const wfIssue = validateCanvasWorkflowInputs(canvas, undefined, locale, activeEntities, undefined, canvasMediaHealth);
      if (wfIssue?.code.startsWith('media_input_')) return wfIssue.message;
    }
    return undefined;
  })();
  const staleDisabledReason = (() => {
    for (const id of staleIds) {
      const node = canvas?.nodes.find((item) => item.id === id);
      if (!node) continue;
      const availability = evaluateAvailability(node);
      if (!availability.ready) return availability.reason;
    }
    if (canvas && hasMediaHealthIssues && staleIds.length > 0) {
      const wfIssue = validateCanvasWorkflowInputs(canvas, staleIds, locale, activeEntities, undefined, canvasMediaHealth);
      if (wfIssue?.code.startsWith('media_input_')) return wfIssue.message;
    }
    return undefined;
  })();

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

  const anyMenuOpen = inputMenuOpen || viewMenuOpen || zoomMenuOpen;

  return (
    <div
      ref={setBarEl}
      className="otv-canvas-bottom-bar nowheel"
      style={anyMenuOpen ? { zIndex: 85 } : undefined}
    >
      <div className="otv-canvas-bottom-bar-track">
      <IconButton
        type="button"
        variant={canvasToolMode === 'select' ? 'primary' : 'ghost'}
        size="xs"
        title={isZh ? '选择模式 (V)' : 'Select Mode (V)'}
        aria-label={isZh ? '选择模式' : 'Select Mode'}
        icon={<MousePointer2 size={14} aria-hidden="true" />}
        onClick={() => setCanvasToolMode('select')}
      />
      <IconButton
        type="button"
        variant={canvasToolMode === 'pan' ? 'primary' : 'ghost'}
        size="xs"
        title={isZh ? '抓手平移 (H / Space)' : 'Pan Mode (H / Space)'}
        aria-label={isZh ? '抓手平移' : 'Pan Mode'}
        icon={<Hand size={14} aria-hidden="true" />}
        onClick={() => setCanvasToolMode('pan')}
      />

      {/* Mac Trackpad / Windows Mouse Input Switcher */}
      <Popover
        open={inputMenuOpen}
        onOpenChange={(open) => {
          setInputMenuOpen(open);
          if (open) {
            setViewMenuOpen(false);
            setZoomMenuOpen(false);
          }
        }}
      >
        <PopoverTrigger
          render={
            <IconButton
              type="button"
              variant="ghost"
              size="xs"
              title={
                isZh
                  ? '画布交互模式（触控板 / 鼠标）'
                  : 'Canvas Input Mode (Trackpad / Mouse)'
              }
              aria-label={isZh ? '画布交互模式' : 'Canvas Input Mode'}
              data-testid="canvas-input-mode-btn"
              icon={activeInputIcon}
            />
          }
        />
        <PopoverContent
          placement="top-start"
          arrow={false}
          sideOffset={8}
          container={barEl}
          positionerClassName="otv-od-positioner"
          className="otv-popover"
          style={{
            minWidth: 190,
            padding: 'var(--od-space-6)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--od-space-2)',
          }}
        >
          <div
            className="otv-subtle"
            style={{ fontSize: 'var(--od-text-xs)', fontWeight: 600, padding: 'var(--od-space-4) var(--od-space-6)' }}
          >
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
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
                {item.icon}
                <span>{item.label}</span>
              </span>
              {canvasInputMode === item.id && <Check size={13} aria-hidden="true" />}
            </Button>
          ))}
        </PopoverContent>
      </Popover>

      <Divider orientation="vertical" hairline="subtle" className="h-4" style={{ margin: '0 var(--od-space-2)' }} />

      {/* View Switcher Popover (节点画布 <-> 故事板) */}
      <Popover
        open={viewMenuOpen}
        onOpenChange={(open) => {
          setViewMenuOpen(open);
          if (open) {
            setZoomMenuOpen(false);
            setInputMenuOpen(false);
          }
        }}
      >
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="xs"
              title={viewMode === 'storyboard' ? (isZh ? '故事板视图' : 'Storyboard View') : isZh ? '节点画布视图' : 'Node Canvas View'}
              aria-label={viewMode === 'storyboard' ? (isZh ? '故事板' : 'Storyboard') : isZh ? '节点画布' : 'Node Canvas'}
            >
              {viewMode === 'storyboard' ? (
                <Clapperboard size={14} aria-hidden="true" />
              ) : (
                <Workflow size={14} aria-hidden="true" />
              )}
              <span className="otv-bar-view-label">
                {viewMode === 'storyboard' ? (isZh ? '故事板' : 'Storyboard') : isZh ? '节点画布' : 'Node Canvas'}
              </span>
              <ChevronDown size={12} className="otv-btn-chevron" aria-hidden="true" />
            </Button>
          }
        />
        <PopoverContent
          placement="top-start"
          arrow={false}
          sideOffset={8}
          container={barEl}
          positionerClassName="otv-od-positioner"
          className="otv-popover"
          style={{
            minWidth: 180,
            padding: 'var(--od-space-6)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--od-space-2)',
          }}
        >
          <Button
            type="button"
            variant="plain"
            className={cn('otv-mention-item', viewMode === 'canvas' && 'active')}
            onClick={() => handleSwitchViewMode('canvas')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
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
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
              <Clapperboard size={14} aria-hidden="true" />
              {isZh ? '故事板' : 'Storyboard'}
            </span>
            {viewMode === 'storyboard' && <Check size={13} aria-hidden="true" />}
          </Button>
        </PopoverContent>
      </Popover>

      <IconButton
        type="button"
        variant="ghost"
        size="xs"
        title={isZh ? '自动整理节点布局' : 'Auto-Layout DAG'}
        aria-label={isZh ? '自动整理节点布局' : 'Auto-Layout DAG'}
        icon={<LayoutGrid size={14} aria-hidden="true" />}
        onClick={onAutoLayout}
      />

      <IconButton
        type="button"
        variant="ghost"
        size="xs"
        title={isZh ? '适应画布视图' : 'Fit View'}
        aria-label={isZh ? '适应画布视图' : 'Fit View'}
        icon={<Maximize2 size={14} aria-hidden="true" />}
        onClick={onFitView}
      />

      <IconButton
        type="button"
        variant={minimapVisible ? 'primary' : 'ghost'}
        size="xs"
        title={isZh ? '小地图导航' : 'Toggle MiniMap'}
        aria-label={isZh ? '小地图导航' : 'Toggle MiniMap'}
        icon={<MapIcon size={14} aria-hidden="true" />}
        onClick={toggleMinimap}
      />

      {/* Zoom % Popover */}
      <Popover
        open={zoomMenuOpen}
        onOpenChange={(open) => {
          setZoomMenuOpen(open);
          if (open) {
            setViewMenuOpen(false);
            setInputMenuOpen(false);
          }
        }}
      >
        <PopoverTrigger
          render={
            <Button type="button" variant="ghost" size="xs">
              <span>{zoomPercent}%</span>
              <ChevronDown size={11} className="otv-btn-chevron" aria-hidden="true" />
            </Button>
          }
        />
        <PopoverContent
          placement="top-end"
          arrow={false}
          sideOffset={8}
          container={barEl}
          positionerClassName="otv-od-positioner"
          className="otv-popover"
          style={{
            minWidth: 184,
            padding: 'var(--od-space-6)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--od-space-2)',
          }}
        >
          <div
            style={{
              padding: 'var(--od-space-4) var(--od-space-6) var(--od-space-8)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-6)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--od-text-xs)' }}>
              <span className="otv-subtle">{isZh ? '缩放比例' : 'Zoom'}</span>
              <span style={{ fontFamily: 'var(--otv-font-mono)', fontWeight: 600 }}>{zoomPercent}%</span>
            </div>
            <Slider
              label={isZh ? '画布缩放比例' : 'Canvas zoom'}
              value={Math.min(200, Math.max(25, zoomPercent))}
              min={25}
              max={200}
              step={5}
              onPreview={(val) => onSetZoom(val / 100, true)}
              onCommit={(val) => onSetZoom(val / 100, true)}
            />
          </div>
          <Divider hairline="subtle" className="my-1" />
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
        </PopoverContent>
      </Popover>

      {nodeCount > 0 && (
        <>
          <Divider orientation="vertical" hairline="subtle" className="h-4" style={{ margin: '0 var(--od-space-2)' }} />
          {staleCount > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="otv-badge-stale"
              icon={<RefreshCw size={12} aria-hidden="true" />}
              disabled={Boolean(staleDisabledReason)}
              onClick={() => void runStaleNodes()}
              title={staleDisabledReason ?? (isZh ? '仅重新运行上游已变更的过期节点' : 'Refresh only stale downstream nodes')}
            >
              <span>{isZh ? `刷新过期 (${staleCount})` : `Refresh Stale (${staleCount})`}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="xs"
            disabled={isWorkflowRunning || Boolean(workflowDisabledReason)}
            icon={
              isWorkflowRunning ? (
                <Loader2 ref={animateSpinner} size={13} className="otv-spin" aria-hidden="true" />
              ) : (
                <Play size={13} aria-hidden="true" />
              )
            }
            onClick={() => void runWorkflow({ all: true })}
            title={workflowDisabledReason ?? (isZh ? '按 DAG 拓扑顺序运行整条工作流' : 'Run full DAG workflow')}
          >
            <span className="otv-bar-run-label">
              {isWorkflowRunning ? (isZh ? '运行中…' : 'Running…') : isZh ? '运行工作流' : 'Run DAG'}
            </span>
          </Button>
        </>
      )}
      </div>
    </div>
  );
};
