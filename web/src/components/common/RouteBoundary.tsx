import { animateSpinner } from '@/utils/animateSpinner';
import React, { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { PortalContainer } from '../../productRoot';
import { navigateApp } from '../../router/navigation';
import { useAppStore } from '../../store/useAppStore';

export type BoundaryVariant = 'page' | 'panel' | 'modal';

export interface RouteLoadingFallbackProps {
  variant?: BoundaryVariant;
  label?: string;
}

export function RouteLoadingFallback({ variant = 'page', label }: RouteLoadingFallbackProps) {
  const locale = useAppStore((s) => s.locale);
  const text = label ?? (locale === 'zh-CN' ? '正在加载模块…' : 'Loading module…');

  if (variant === 'modal') {
    return (
      <div className="otv-modal-backdrop" role="status" aria-busy="true" data-testid="modal-loading">
        <div className="otv-route-loading-pill">
          <Loader2 ref={animateSpinner} size={16} className="otv-spin" />
          <span>{text}</span>
        </div>
      </div>
    );
  }

  if (variant === 'panel') {
    return (
      <aside className="otv-route-panel-loading" role="status" aria-busy="true" data-testid="panel-loading">
        <Loader2 ref={animateSpinner} size={16} className="otv-spin" />
        <span className="otv-muted" style={{ fontSize: 12 }}>
          {text}
        </span>
      </aside>
    );
  }

  return (
    <div className="otv-route-loading" role="status" aria-busy="true" data-testid="route-loading">
      <Loader2 ref={animateSpinner} size={18} className="otv-spin" />
      <span className="otv-muted" style={{ fontSize: 13 }}>
        {text}
      </span>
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
}

function isChunkLoadError(error: Error): boolean {
  const msg = error.message || '';
  return (
    error.name === 'ChunkLoadError' ||
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk')
  );
}

export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  static contextType = PortalContainer;
  declare context: React.ContextType<typeof PortalContainer>;

  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[OpenTV RouteErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  private handleReload = () => {
    if (!this.context) window.location.reload();
  };

  private handleClose = () => {
    this.setState({ error: null });
    this.props.onClose?.();
  };

  private handleGoHome = () => {
    this.setState({ error: null });
    if (this.props.onGoHome) {
      this.props.onGoHome();
    } else if (this.context) {
      navigateApp('/');
    } else {
      window.location.assign('/');
    }
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const { variant = 'page', onClose } = this.props;
    const isZh = useAppStore.getState().locale === 'zh-CN';
    const chunkError = isChunkLoadError(error);

    const chunkHint = this.context
      ? onClose
        ? (isZh ? '请关闭此窗口，稍后再试。' : 'Close this window and try again later.')
        : (isZh ? '请返回首页，稍后再试。' : 'Go back to Home and try again later.')
      : isZh
        ? '可能是前端资源已更新或网络连接中断，请刷新页面以获取最新资源。'
        : 'A lazy-loaded bundle could not be fetched. Reload the page to fetch the latest assets.';

    const card = (
      <div
        className="otv-card otv-card-pad otv-route-error-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="otv-form-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <AlertTriangle size={18} style={{ color: 'var(--otv-warning)', flexShrink: 0 }} />
            <strong style={{ fontSize: 15 }}>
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
        <p className="otv-muted" style={{ margin: 0, fontSize: 12.5 }}>
          {chunkError
            ? chunkHint
            : error.message || (isZh ? '发生了未预期的界面错误。' : 'An unexpected rendering error occurred.')}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {!chunkError && (
            <Button type="button" variant="primary" size="lg" onClick={this.handleRetry}>
              <RefreshCw size={13} aria-hidden="true" />
              <span>{isZh ? '重试' : 'Retry'}</span>
            </Button>
          )}
          {!this.context && (
            <Button type="button" variant={chunkError ? 'primary' : 'secondary'} size="lg" onClick={this.handleReload}>
              {chunkError && <RefreshCw size={13} aria-hidden="true" />}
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
  resetKey,
  label,
  onGoHome,
  onClose,
}: {
  children: ReactNode;
  variant?: BoundaryVariant;
  resetKey?: string;
  label?: string;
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
      <Suspense fallback={<RouteLoadingFallback variant={variant} label={label} />}>
        {children}
      </Suspense>
    </RouteErrorBoundary>
  );
}
