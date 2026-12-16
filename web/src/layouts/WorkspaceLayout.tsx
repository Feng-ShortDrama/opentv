import {
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import RiKanbanView from 'open-design-ui/icons/kanban-view';
import RiAlertLine from 'open-design-ui/icons/alert-line';
import RiHome4Line from 'open-design-ui/icons/home-4-line';
import RiSparkling2Line from 'open-design-ui/icons/sparkling-2-line';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { CanvasSubBar } from '../components/chrome/CanvasSubBar';
import { LazyBoundary, RouteLoadingFallback } from '../components/common/RouteBoundary';
import { LeftToolRail } from '../components/drawers/LeftToolRail';
import { buildWorkspacePath, parseWorkspacePath } from '../router/paths';
import { useAppStore } from '../store/useAppStore';
import { PortalContainer } from '../productRoot';
import { isHostChromeMode } from '../utils/hostChrome';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import {
  DEFAULT_AGENT_WIDTH,
  MAX_AGENT_WIDTH,
  MIN_AGENT_WIDTH,
  readSavedAgentWidth,
  writeSavedAgentWidth,
} from '../utils/workspaceLayoutPrefs';

const AgentPanel = lazyWithRetry(
  () => import('../components/agent/AgentPanel').then((m) => ({ default: m.AgentPanel })),
  { name: 'AgentPanel' },
);

const MIN_CANVAS_STAGE_WIDTH = 340;
const SPLITTER_STEP_PX = 24;
const SPLITTER_SHIFT_STEP_PX = 64;

export function WorkspaceLayout() {
  const { projectId, canvasId } = useParams<{ projectId: string; canvasId?: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const drawerPinned = useAppStore((s) => s.drawerPinned);
  const agentDock = useAppStore((s) => s.agentDock);
  const setAgentDock = useAppStore((s) => s.setAgentDock);
  const openProject = useAppStore((s) => s.openProject);
  const openCanvas = useAppStore((s) => s.openCanvas);
  const syncWorkspaceView = useAppStore((s) => s.syncWorkspaceView);

  const parsed = parseWorkspacePath(location.pathname);
  const viewMode = parsed?.viewMode ?? null;
  const isTargetProjectActive = Boolean(
    projectId && activeProjectId === projectId && activeCanvasId,
  );

  const [errorState, setErrorState] = useState<{ projectId: string; message: string } | null>(null);
  const [savedAgentWidth, setSavedAgentWidth] = useState<number | null>(() => readSavedAgentWidth());
  const [dragAgentWidth, setDragAgentWidth] = useState<number | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [maxAgentWidth, setMaxAgentWidth] = useState(MAX_AGENT_WIDTH);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    maxWidth: number;
    latestWidth: number;
  } | null>(null);

  const computeMaxAgentWidth = useCallback(() => {
    const ws = workspaceRef.current;
    if (!ws) return MAX_AGENT_WIDTH;
    const wsRect = ws.getBoundingClientRect();
    const rail = ws.querySelector<HTMLElement>('.otv-rail');
    const drawer = ws.querySelector<HTMLElement>('.otv-drawer');
    const railWidth = rail ? rail.getBoundingClientRect().width : 0;
    const drawerInFlow = drawer && window.getComputedStyle(drawer).position !== 'absolute';
    const drawerWidth = drawerInFlow ? drawer.getBoundingClientRect().width + 8 : 0;
    const available = Math.floor(wsRect.width - railWidth - drawerWidth - MIN_CANVAS_STAGE_WIDTH - 20);
    return Math.max(MIN_AGENT_WIDTH, Math.min(MAX_AGENT_WIDTH, available));
  }, [drawerPinned]);

  const clampAgentWidth = useCallback((width: number, maxW: number) => {
    return Math.round(Math.min(Math.max(width, MIN_AGENT_WIDTH), Math.max(MIN_AGENT_WIDTH, maxW)));
  }, []);

  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws) return;
    const syncBounds = () => {
      const nextMax = computeMaxAgentWidth();
      setMaxAgentWidth(nextMax);
    };
    syncBounds();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', syncBounds);
      return () => window.removeEventListener('resize', syncBounds);
    }
    const observer = new ResizeObserver(syncBounds);
    observer.observe(ws);
    return () => observer.disconnect();
  }, [computeMaxAgentWidth, agentDock, activeDrawer, isTargetProjectActive, viewMode]);

  const finishPointerDrag = useCallback((commit: boolean) => {
    const active = dragStateRef.current;
    dragStateRef.current = null;
    setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    if (commit && active) {
      setSavedAgentWidth(active.latestWidth);
      writeSavedAgentWidth(active.latestWidth);
    }
    setDragAgentWidth(null);
  }, []);

  useEffect(() => {
    return () => {
      if (dragStateRef.current) {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        dragStateRef.current = null;
      }
    };
  }, []);

  const handleSplitterPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const ws = workspaceRef.current;
      const sidebar = ws?.querySelector<HTMLElement>('.otv-agent-sidebar');
      const currentWidth = sidebar
        ? Math.round(sidebar.getBoundingClientRect().width)
        : (savedAgentWidth ?? DEFAULT_AGENT_WIDTH);
      const nextMax = computeMaxAgentWidth();
      setMaxAgentWidth(nextMax);
      const startWidth = clampAgentWidth(currentWidth, nextMax);

      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startWidth,
        maxWidth: nextMax,
        latestWidth: startWidth,
      };
      setIsResizing(true);
      setDragAgentWidth(startWidth);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [clampAgentWidth, computeMaxAgentWidth, savedAgentWidth],
  );

  const handleSplitterPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const active = dragStateRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      const deltaX = active.startX - e.clientX;
      const nextWidth = clampAgentWidth(active.startWidth + deltaX, active.maxWidth);
      if (nextWidth !== active.latestWidth) {
        active.latestWidth = nextWidth;
        setDragAgentWidth(nextWidth);
      }
    },
    [clampAgentWidth],
  );

  const handleSplitterPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const active = dragStateRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      finishPointerDrag(true);
    },
    [finishPointerDrag],
  );

  const handleSplitterPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const active = dragStateRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      finishPointerDrag(false);
    },
    [finishPointerDrag],
  );

  const handleSplitterReset = useCallback(() => {
    setSavedAgentWidth(null);
    setDragAgentWidth(null);
    writeSavedAgentWidth(null);
  }, []);

  const handleSplitterKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const ws = workspaceRef.current;
      const sidebar = ws?.querySelector<HTMLElement>('.otv-agent-sidebar');
      const currentWidth = sidebar
        ? Math.round(sidebar.getBoundingClientRect().width)
        : (savedAgentWidth ?? DEFAULT_AGENT_WIDTH);
      const nextMax = computeMaxAgentWidth();
      setMaxAgentWidth(nextMax);
      const step = e.shiftKey ? SPLITTER_SHIFT_STEP_PX : SPLITTER_STEP_PX;

      let nextWidth: number | null = null;
      if (e.key === 'ArrowLeft') {
        nextWidth = clampAgentWidth(currentWidth + step, nextMax);
      } else if (e.key === 'ArrowRight') {
        nextWidth = clampAgentWidth(currentWidth - step, nextMax);
      } else if (e.key === 'Home') {
        nextWidth = MIN_AGENT_WIDTH;
      } else if (e.key === 'End') {
        nextWidth = nextMax;
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSplitterReset();
        return;
      } else {
        return;
      }

      e.preventDefault();
      setSavedAgentWidth(nextWidth);
      writeSavedAgentWidth(nextWidth);
    },
    [clampAgentWidth, computeMaxAgentWidth, handleSplitterReset, savedAgentWidth],
  );

  useEffect(() => {
    if (!projectId || !viewMode) {
      return;
    }

    let cancelled = false;
    syncWorkspaceView(viewMode);

    const hydrate = async () => {
      const state = useAppStore.getState();
      const targetCanvasId = canvasId ?? state.activeCanvasId ?? undefined;
      const hasCachedProject = state.projects.some((p) => p.id === projectId);
      const hasCachedCanvas = Boolean(
        targetCanvasId && state.canvases[`${projectId}:${targetCanvasId}`],
      );

      // Already hydrated on the exact active project + canvas (e.g. just created or switched canvas/storyboard view)
      if (
        state.activeProjectId === projectId &&
        hasCachedProject &&
        hasCachedCanvas &&
        (!canvasId || state.activeCanvasId === canvasId)
      ) {
        setErrorState((prev) => (prev?.projectId === projectId ? null : prev));
        if (!canvasId && state.activeCanvasId) {
          void navigate(buildWorkspacePath(projectId, viewMode, state.activeCanvasId), {
            replace: true,
          });
        }
        return;
      }

      // Same active project, switching canvas tab or navigating history across canvases
      if (
        state.activeProjectId === projectId &&
        hasCachedProject &&
        canvasId &&
        canvasId !== state.activeCanvasId
      ) {
        const canvasRes = await openCanvas(projectId, canvasId);
        if (cancelled || canvasRes.stale) return;
        if (canvasRes.ok) {
          setErrorState((prev) => (prev?.projectId === projectId ? null : prev));
          return;
        }
        // Fallback: reload project to recover default valid canvas if requested canvas was deleted
        const projRes = await openProject(projectId);
        if (cancelled || projRes.stale) return;
        if (projRes.ok) {
          setErrorState((prev) => (prev?.projectId === projectId ? null : prev));
          if (projRes.canvasId) {
            void navigate(buildWorkspacePath(projectId, viewMode, projRes.canvasId), {
              replace: true,
            });
          }
        } else {
          setErrorState({ projectId, message: projRes.error ?? 'Failed to open project' });
        }
        return;
      }

      // Cold deep-link load or switching to another project
      setErrorState((prev) => (prev?.projectId === projectId ? null : prev));

      const res = await openProject(projectId, canvasId);
      if (cancelled || res.stale) return;
      if (!res.ok) {
        setErrorState({ projectId, message: res.error ?? 'Failed to open project' });
        return;
      }

      setErrorState((prev) => (prev?.projectId === projectId ? null : prev));

      if (res.canvasId && res.canvasId !== canvasId) {
        void navigate(buildWorkspacePath(projectId, viewMode, res.canvasId), {
          replace: true,
        });
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [projectId, canvasId, viewMode, openProject, openCanvas, syncWorkspaceView, navigate]);

  // Valid index route `/projects/:projectId` redirects immediately via child <Outlet />
  if (parsed && parsed.viewMode === null) {
    return <Outlet />;
  }

  const isZh = locale === 'zh-CN';
  const projectError =
    !parsed || !projectId
      ? isZh
        ? `无效的项目路由路径「${location.pathname}」。`
        : `Invalid project route "${location.pathname}".`
      : errorState?.projectId === projectId
        ? errorState.message
        : null;

  if (projectError) {
    return (
      <div className="otv-workspace otv-workspace-state" data-testid="workspace-not-found">
        <div className="otv-card otv-card-pad otv-route-error-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RiAlertLine size={18} style={{ color: 'var(--otv-warning)', flexShrink: 0 }} />
            <strong style={{ fontSize: 15 }}>
              {isZh ? '无法打开该项目' : 'Unable to Open Project'}
            </strong>
          </div>
          <p className="otv-muted" style={{ margin: 0, fontSize: 12.5 }}>
            {projectError ||
              (isZh
                ? `项目「${projectId ?? ''}」不存在或已被移除。`
                : `Project "${projectId ?? ''}" does not exist or could not be loaded.`)}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Link
              to="/projects"
              data-odui-component="button"
              className={buttonClasses('primary', buttonSizes.lg)}
            >
              <RiKanbanView size={13} aria-hidden="true" />
              <span>{isZh ? '返回全部项目' : 'All Projects'}</span>
            </Link>
            <Link
              to="/"
              data-odui-component="button"
              className={buttonClasses('secondary', buttonSizes.lg)}
            >
              <RiHome4Line size={13} aria-hidden="true" />
              <span>{isZh ? '返回首页' : 'Back to Home'}</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isTargetProjectActive) {
    return (
      <RouteLoadingFallback
        variant="workspace"
        stageMode={viewMode === 'storyboard' ? 'storyboard' : 'canvas'}
        testId="workspace-loading"
        label={isZh ? '正在加载项目画布…' : 'Loading project workspace…'}
      />
    );
  }

  const hostChrome = !use(PortalContainer) && isHostChromeMode();
  const showDockedAgent = !hostChrome && agentDock === 'sidebar';
  const rawActiveWidth = dragAgentWidth ?? savedAgentWidth;
  const effectiveAgentWidth =
    showDockedAgent && rawActiveWidth !== null
      ? clampAgentWidth(rawActiveWidth, maxAgentWidth)
      : null;
  const workspaceStyle =
    effectiveAgentWidth !== null
      ? ({ '--otv-agent-w': `${effectiveAgentWidth}px` } as CSSProperties)
      : undefined;

  return (
    <>
      <CanvasSubBar hostChrome={hostChrome} />
      <div
        ref={workspaceRef}
        className="otv-workspace"
        style={workspaceStyle}
        data-agent-open={!hostChrome && agentDock !== 'closed' ? 'true' : 'false'}
        data-agent-dock={!hostChrome ? agentDock : 'closed'}
        data-drawer-pinned={drawerPinned ? 'true' : 'false'}
        data-resizing={isResizing ? 'true' : undefined}
      >
        {viewMode !== 'storyboard' && <LeftToolRail />}
        <div className="otv-canvas-stage">
          <LazyBoundary
            variant={viewMode === 'storyboard' ? 'storyboard' : 'canvas'}
            resetKey={`${projectId ?? ''}:${canvasId ?? ''}:${viewMode ?? ''}`}
            onGoHome={() => void navigate('/')}
          >
            <Outlet />
          </LazyBoundary>
        </div>
        {showDockedAgent && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={isZh ? '拖动调整画布与对话面板宽度' : 'Drag to resize canvas and chat panel'}
            aria-valuenow={effectiveAgentWidth ?? DEFAULT_AGENT_WIDTH}
            aria-valuemin={MIN_AGENT_WIDTH}
            aria-valuemax={maxAgentWidth}
            tabIndex={0}
            className="otv-workspace-splitter"
            data-testid="workspace-agent-splitter"
            data-dragging={isResizing ? 'true' : undefined}
            title={isZh ? '拖动调整两侧大小（双击重置）' : 'Drag to resize panels (double-click to reset)'}
            onPointerDown={handleSplitterPointerDown}
            onPointerMove={handleSplitterPointerMove}
            onPointerUp={handleSplitterPointerUp}
            onPointerCancel={handleSplitterPointerCancel}
            onDoubleClick={handleSplitterReset}
            onKeyDown={handleSplitterKeyDown}
          >
            <span className="otv-workspace-splitter-pill" aria-hidden="true" />
          </div>
        )}
        {!hostChrome && agentDock === 'closed' && (
          <Button
            variant="primary"
            size="sm"
            type="button"
            className="otv-agent-reopen-pill"
            data-testid="floating-reopen-agent-btn"
            onClick={() => setAgentDock('sidebar')}
            title={isZh ? '打开 Agent 导演助手' : 'Open Super Agent'}
            aria-label={isZh ? '打开 Agent 导演助手' : 'Open Super Agent'}
          >
            <RiSparkling2Line size={15} aria-hidden="true" />
            <span>Agent</span>
          </Button>
        )}
        {!hostChrome && agentDock !== 'closed' && (
          <LazyBoundary
            variant={agentDock === 'sidebar' ? 'panel' : 'floating-panel'}
            resetKey={`agent:${projectId ?? ''}`}
            label={isZh ? '正在加载 Agent 面板…' : 'Loading Agent Panel…'}
            onGoHome={() => void navigate('/')}
          >
            <AgentPanel />
          </LazyBoundary>
        )}
      </div>
    </>
  );
}

export default WorkspaceLayout;
