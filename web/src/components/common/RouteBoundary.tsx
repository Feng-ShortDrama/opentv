import React, { Component, Fragment, Suspense, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw, X } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { PortalContainer } from '../../productRoot';
import { navigateApp } from '../../router/navigation';
import { useAppStore } from '../../store/useAppStore';
import { isHostChromeMode } from '../../utils/hostChrome';
import {
  allocateLazyBoundaryEpoch,
  isChunkLoadError,
  LazyBoundaryEpochContext,
  resetFailedLazyModuleForError,
  resetFailedLazyModules,
} from '../../utils/lazyWithRetry';
import { readSavedAgentWidth } from '../../utils/workspaceLayoutPrefs';
import { OpenTvBrandLoader } from './LoadingStates';

export type BoundaryVariant =
  | 'page'
  | 'content'
  | 'workspace'
  | 'canvas'
  | 'storyboard'
  | 'panel'
  | 'floating-panel'
  | 'modal';

export interface RouteLoadingFallbackProps {
  variant?: BoundaryVariant;
  stageMode?: 'canvas' | 'storyboard';
  label?: string;
  testId?: string;
}

function StageSkeleton({ mode }: { mode: 'canvas' | 'storyboard' }) {
  if (mode === 'storyboard') {
    return (
      <div className="otv-skel-storyboard" aria-hidden="true">
        <div className="otv-skel-storyboard-sidebar">
          <div className="otv-skel-sb-head">
            <span className="otv-skeleton-line" style={{ width: '48%' }} />
            <span className="otv-skeleton-block otv-skel-sb-tabs" />
          </div>
          <div className="otv-skel-sb-grid">
            <span className="otv-skeleton-block otv-skel-sb-card" />
            <span className="otv-skeleton-block otv-skel-sb-card" />
            <span className="otv-skeleton-block otv-skel-sb-card" />
            <span className="otv-skeleton-block otv-skel-sb-card" />
          </div>
        </div>
        <div className="otv-skel-storyboard-main">
          <div className="otv-skel-sb-toolbar">
            <span className="otv-skeleton-line" style={{ width: 160, height: 14 }} />
            <div className="otv-skel-sb-toolbar-actions">
              <span className="otv-skeleton-block otv-skel-pill-sm" />
              <span className="otv-skeleton-block otv-skel-pill-md" />
            </div>
          </div>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="otv-skel-shot-card">
              <span className="otv-skeleton-block otv-skel-shot-thumb" />
              <span className="otv-skeleton-block otv-skel-shot-thumb" />
              <div className="otv-skel-shot-lines">
                <span className="otv-skeleton-line" style={{ width: '44%', height: 12 }} />
                <span className="otv-skeleton-line" style={{ width: '92%' }} />
                <span className="otv-skeleton-line" style={{ width: '76%' }} />
                <span className="otv-skeleton-line" style={{ width: '58%' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="otv-skel-canvas" aria-hidden="true">
      <div className="otv-skel-canvas-nodes">
        <div className="otv-skel-node-card otv-skel-node-card--a">
          <span className="otv-skeleton-line" style={{ width: '56%' }} />
          <span className="otv-skeleton-block otv-skel-node-body" />
          <span className="otv-skeleton-line" style={{ width: '78%' }} />
        </div>
        <div className="otv-skel-node-card otv-skel-node-card--b">
          <span className="otv-skeleton-line" style={{ width: '48%' }} />
          <span className="otv-skeleton-block otv-skel-node-media" />
        </div>
        <div className="otv-skel-node-card otv-skel-node-card--c">
          <span className="otv-skeleton-line" style={{ width: '62%' }} />
          <span className="otv-skeleton-block otv-skel-node-media" />
        </div>
      </div>
      <div className="otv-skel-canvas-dock">
        <span className="otv-skeleton-block otv-skel-dock-chip" />
        <span className="otv-skeleton-block otv-skel-dock-chip otv-skel-dock-chip--wide" />
        <span className="otv-skeleton-block otv-skel-dock-chip" />
      </div>
    </div>
  );
}

function AgentPanelSkeleton({
  floating = false,
  label,
  testId,
}: {
  floating?: boolean;
  label?: string;
  testId?: string;
}) {
  return (
    <aside
      className={floating ? 'otv-route-panel-skeleton otv-route-panel-skeleton--floating' : 'otv-route-panel-skeleton'}
      role={testId ? 'status' : undefined}
      aria-busy={testId ? 'true' : undefined}
      aria-hidden={testId ? undefined : 'true'}
      data-testid={testId}
    >
      {testId && label && <span className="otv-sr-only">{label}</span>}
      <div className="otv-skel-panel-header" aria-hidden="true">
        <span className="otv-skeleton-line" style={{ width: '46%', height: 12 }} />
        <div className="otv-skel-panel-actions">
          <span className="otv-skeleton-block otv-skel-icon-dot" />
          <span className="otv-skeleton-block otv-skel-icon-dot" />
          <span className="otv-skeleton-block otv-skel-icon-dot" />
        </div>
      </div>
      <div className="otv-skel-panel-stream" aria-hidden="true">
        <span className="otv-skeleton-block otv-skel-user-bubble" />
        <div className="otv-skel-assistant-lines">
          <span className="otv-skeleton-line" style={{ width: '88%' }} />
          <span className="otv-skeleton-line" style={{ width: '96%' }} />
          <span className="otv-skeleton-line" style={{ width: '74%' }} />
          <span className="otv-skeleton-line" style={{ width: '52%' }} />
        </div>
      </div>
      <div className="otv-skel-panel-composer" aria-hidden="true">
        <span className="otv-skeleton-line" style={{ width: '64%' }} />
        <div className="otv-skel-composer-bar">
          <span className="otv-skeleton-block otv-skel-pill-md" />
          <span className="otv-skeleton-block otv-skel-send-dot" />
        </div>
      </div>
    </aside>
  );
}

function WorkspaceShellSkeleton({
  stageMode = 'canvas',
  label,
  testId,
}: {
  stageMode?: 'canvas' | 'storyboard';
  label: string;
  testId: string;
}) {
  const hostChrome = isHostChromeMode();
  const agentDock = useAppStore((s) => s.agentDock);
  const showDockedAgent = !hostChrome && agentDock === 'sidebar';
  const savedAgentWidth = showDockedAgent ? readSavedAgentWidth() : null;
  const workspaceStyle =
    savedAgentWidth !== null
      ? ({ '--otv-agent-w': `${savedAgentWidth}px` } as CSSProperties)
      : undefined;

  return (
    <div
      className="otv-workspace-skeleton-shell"
      role="status"
      aria-busy="true"
      data-testid={testId}
    >
      <span className="otv-sr-only">{label}</span>
      {!hostChrome && (
        <div className="otv-skel-subbar" aria-hidden="true">
          <div className="otv-skel-subbar-left">
            <span className="otv-skeleton-block otv-skel-subbar-logo" />
            <span className="otv-skeleton-line" style={{ width: 96, height: 13 }} />
            <span className="otv-skeleton-block otv-skel-pill-sm" />
          </div>
          <div className="otv-skel-subbar-right">
            <span className="otv-skeleton-block otv-skel-pill-sm" />
            <span className="otv-skeleton-block otv-skel-pill-sm" />
            <span className="otv-skeleton-block otv-skel-pill-md" />
            <span className="otv-skeleton-block otv-skel-pill-md" />
          </div>
        </div>
      )}
      <div className="otv-workspace" style={workspaceStyle}>
        <div className="otv-skel-rail" aria-hidden="true">
          <div className="otv-skel-rail-group">
            <span className="otv-skeleton-block otv-skel-rail-item" />
            <span className="otv-skeleton-block otv-skel-rail-item" />
            <span className="otv-skeleton-block otv-skel-rail-item" />
            <span className="otv-skel-rail-sep" />
            <span className="otv-skeleton-block otv-skel-rail-item" />
            <span className="otv-skeleton-block otv-skel-rail-item" />
          </div>
          <div className="otv-skel-rail-bottom">
            <span className="otv-skeleton-block otv-skel-rail-dot" />
            <span className="otv-skeleton-block otv-skel-rail-dot" />
            <span className="otv-skeleton-block otv-skel-rail-dot" />
          </div>
        </div>
        <div className="otv-canvas-stage">
          <StageSkeleton mode={stageMode} />
        </div>
        {showDockedAgent && (
          <>
            <div className="otv-skel-splitter" aria-hidden="true" />
            <AgentPanelSkeleton />
          </>
        )}
      </div>
    </div>
  );
}

export function RouteLoadingFallback({
  variant = 'page',
  stageMode = 'canvas',
  label,
  testId,
}: RouteLoadingFallbackProps) {
  const locale = useAppStore((s) => s.locale);
  const text = label ?? (locale === 'zh-CN' ? '正在加载模块…' : 'Loading module…');

  if (variant === 'modal') {
    return (
      <div
        className="otv-modal-backdrop"
        role="status"
        aria-busy="true"
        data-testid={testId ?? 'modal-loading'}
      >
        <div className="otv-route-modal-card">
          <OpenTvBrandLoader size="sm" compact label={text} />
        </div>
      </div>
    );
  }

  if (variant === 'panel' || variant === 'floating-panel') {
    return (
      <AgentPanelSkeleton
        floating={variant === 'floating-panel'}
        label={text}
        testId={testId ?? 'panel-loading'}
      />
    );
  }

  if (variant === 'workspace') {
    return (
      <WorkspaceShellSkeleton
        stageMode={stageMode}
        label={text}
        testId={testId ?? 'route-loading'}
      />
    );
  }

  if (variant === 'canvas' || variant === 'storyboard') {
    return (
      <div
        className="otv-skel-stage-wrap"
        role="status"
        aria-busy="true"
        data-testid={testId ?? 'route-loading'}
      >
        <span className="otv-sr-only">{text}</span>
        <StageSkeleton mode={variant} />
      </div>
    );
  }

  if (variant === 'content') {
    return (
      <div
        className="otv-skel-content"
        role="status"
        aria-busy="true"
        data-testid={testId ?? 'route-loading'}
      >
        <span className="otv-sr-only">{text}</span>
        <div className="otv-skel-content-head" aria-hidden="true">
          <div className="otv-skel-content-titles">
            <span className="otv-skeleton-line" style={{ width: 180, height: 18 }} />
            <span className="otv-skeleton-line" style={{ width: 280, height: 11 }} />
          </div>
          <span className="otv-skeleton-block otv-skel-pill-md" />
        </div>
        <div className="otv-skel-content-grid" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="otv-skel-content-card">
              <span className="otv-skeleton-block otv-skel-content-thumb" />
              <span className="otv-skeleton-line" style={{ width: '68%', height: 12 }} />
              <span className="otv-skeleton-line" style={{ width: '44%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="otv-skel-page"
      role="status"
      aria-busy="true"
      data-testid={testId ?? 'route-loading'}
    >
      <span className="otv-sr-only">{text}</span>
      <div className="otv-skel-page-inner" aria-hidden="true">
        <div className="otv-skel-content-head">
          <div className="otv-skel-content-titles">
            <span className="otv-skeleton-line" style={{ width: 200, height: 18 }} />
            <span className="otv-skeleton-line" style={{ width: 320, height: 11 }} />
          </div>
          <span className="otv-skeleton-block otv-skel-pill-md" />
        </div>
        <div className="otv-skel-page-card">
          <span className="otv-skeleton-line" style={{ width: '42%', height: 14 }} />
          <span className="otv-skeleton-line" style={{ width: '88%' }} />
          <span className="otv-skeleton-line" style={{ width: '72%' }} />
        </div>
        <div className="otv-skel-page-card">
          <span className="otv-skeleton-line" style={{ width: '36%', height: 14 }} />
          <span className="otv-skeleton-line" style={{ width: '82%' }} />
          <span className="otv-skeleton-line" style={{ width: '64%' }} />
        </div>
      </div>
    </div>
  );
}

interface RouteErrorBoundaryProps {
  children: ReactNode;
  variant?: BoundaryVariant;
  resetKey?: string;
  onGoHome?: () => void;
  onClose?: () => void;
}

interface RouteErrorBoundaryState {
  error: Error | null;
  prevResetKey: string | undefined;
  retryNonce: number;
  boundaryEpoch: number;
}

export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  static contextType = PortalContainer;
  declare context: React.ContextType<typeof PortalContainer>;

  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = {
      error: null,
      prevResetKey: props.resetKey,
      retryNonce: 0,
      boundaryEpoch: allocateLazyBoundaryEpoch(),
    };
  }

  static getDerivedStateFromProps(
    props: RouteErrorBoundaryProps,
    state: RouteErrorBoundaryState,
  ): Partial<RouteErrorBoundaryState> | null {
    if (props.resetKey !== state.prevResetKey) {
      return {
        prevResetKey: props.resetKey,
        error: null,
        boundaryEpoch: allocateLazyBoundaryEpoch(),
      };
    }
    return null;
  }

  static getDerivedStateFromError(error: Error): Partial<RouteErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    resetFailedLazyModuleForError(error);
    console.error('[OpenTV RouteErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps, prevState: RouteErrorBoundaryState): void {
    if (prevState.error && prevProps.resetKey !== this.props.resetKey) {
      resetFailedLazyModuleForError(prevState.error);
    }
  }

  private handleRetry = () => {
    resetFailedLazyModules();
    this.setState((prev) => ({
      error: null,
      retryNonce: prev.retryNonce + 1,
      boundaryEpoch: allocateLazyBoundaryEpoch(),
    }));
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleClose = () => {
    resetFailedLazyModuleForError(this.state.error);
    this.setState({
      error: null,
      boundaryEpoch: allocateLazyBoundaryEpoch(),
    });
    this.props.onClose?.();
  };

  private handleGoHome = () => {
    resetFailedLazyModuleForError(this.state.error);
    this.setState({
      error: null,
      boundaryEpoch: allocateLazyBoundaryEpoch(),
    });
    if (this.props.onGoHome) {
      this.props.onGoHome();
    } else if (this.context) {
      navigateApp('/');
    } else {
      window.location.assign('/');
    }
  };

  render(): ReactNode {
    const { error, retryNonce, boundaryEpoch } = this.state;
    if (!error) {
      return (
        <LazyBoundaryEpochContext.Provider value={boundaryEpoch}>
          <Fragment key={retryNonce}>{this.props.children}</Fragment>
        </LazyBoundaryEpochContext.Provider>
      );
    }

    const { variant = 'page', onClose } = this.props;
    const isZh = useAppStore.getState().locale === 'zh-CN';
    const chunkError = isChunkLoadError(error);
    const chunkHint = onClose
      ? (isZh ? '请关闭此窗口，稍后再试。' : 'Close this window and try again later.')
      : (isZh ? '请返回首页，稍后再试。' : 'Go back to Home and try again later.');

    const card = (
      <div
        className="otv-card otv-card-pad otv-route-error-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="otv-form-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-10)', minWidth: 0 }}>
            <AlertTriangle size={18} style={{ color: 'var(--otv-warning)', flexShrink: 0 }} />
            <strong style={{ fontSize: 'var(--od-text-body)' }}>
              {chunkError
                ? isZh
                  ? '页面模块加载失败'
                  : 'Failed to load page module'
                : isZh
                  ? '页面渲染出现异常'
                  : 'Something went wrong rendering this view'}
            </strong>
          </div>
          {onClose && (
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              onClick={this.handleClose}
              aria-label={isZh ? '关闭' : 'Close'}
              icon={<X size={15} aria-hidden="true" />}
            />
          )}
        </div>
        <p className="otv-muted" style={{ margin: 0, fontSize: 'var(--od-text-md)' }}>
          {chunkError
            ? this.context ? chunkHint : isZh
              ? '可能是前端资源已更新或网络连接中断，可先点击重试，或刷新页面获取最新资源。'
              : 'A lazy-loaded bundle could not be fetched. Try retrying or reload the page to fetch the latest assets.'
            : error.message || (isZh ? '发生了未预期的界面错误。' : 'An unexpected rendering error occurred.')}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="primary"
            size="lg"
            onClick={this.handleRetry}
            data-testid="route-error-retry"
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>{isZh ? '重试' : 'Retry'}</span>
          </Button>
          {!this.context && (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={this.handleReload}
              data-testid="route-error-reload"
            >
              <span>{isZh ? '刷新页面' : 'Reload Page'}</span>
            </Button>
          )}
          {onClose ? (
            <Button type="button" variant="ghost" size="lg" onClick={this.handleClose}>
              <span>{isZh ? '关闭' : 'Close'}</span>
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="lg" onClick={this.handleGoHome}>
              <Home size={13} aria-hidden="true" />
              <span>{isZh ? '返回首页' : 'Back to Home'}</span>
            </Button>
          )}
        </div>
      </div>
    );

    if (variant === 'modal') {
      return (
        <div
          className="otv-modal-backdrop"
          role="alert"
          onClick={onClose ? this.handleClose : undefined}
          data-testid="route-error-boundary"
        >
          {card}
        </div>
      );
    }

    return (
      <div className="otv-route-error" role="alert" data-testid="route-error-boundary">
        {card}
      </div>
    );
  }
}

export function LazyBoundary({
  children,
  variant = 'page',
  stageMode,
  resetKey,
  label,
  testId,
  onGoHome,
  onClose,
}: {
  children: ReactNode;
  variant?: BoundaryVariant;
  stageMode?: 'canvas' | 'storyboard';
  resetKey?: string;
  label?: string;
  testId?: string;
  onGoHome?: () => void;
  onClose?: () => void;
}) {
  return (
    <RouteErrorBoundary
      variant={variant}
      resetKey={resetKey}
      onGoHome={onGoHome}
      onClose={onClose}
    >
      <Suspense fallback={<RouteLoadingFallback variant={variant} stageMode={stageMode} label={label} testId={testId} />}>
        {children}
      </Suspense>
    </RouteErrorBoundary>
  );
}
