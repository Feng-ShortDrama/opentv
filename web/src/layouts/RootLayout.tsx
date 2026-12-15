import { useEffect } from 'react';
import { X } from 'lucide-react';
import { IconButton } from 'open-design-ui/icon-button';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { subscribeEvents } from '../api/sse';
import { ProjectTabBar } from '../components/chrome/ProjectTabBar';
import { LazyBoundary } from '../components/common/RouteBoundary';
import { LazyModalHost } from '../components/modals/LazyModalHost';
import { registerAppNavigate } from '../router/navigation';
import { useDocumentMeta } from '../seo/useDocumentMeta';
import { useAppStore } from '../store/useAppStore';

export function RootLayout() {
  useDocumentMeta();
  const location = useLocation();
  const navigate = useNavigate();

  const route = useAppStore((s) => s.route);
  const locale = useAppStore((s) => s.locale);
  const modal = useAppStore((s) => s.modal);
  const toasts = useAppStore((s) => s.toasts);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const handleAppEvent = useAppStore((s) => s.handleAppEvent);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const openSettings = useAppStore((s) => s.openSettings);
  const closeSettings = useAppStore((s) => s.closeSettings);
  const closeModal = useAppStore((s) => s.closeModal);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  useEffect(() => {
    registerAppNavigate(navigate);
    return () => registerAppNavigate(null);
  }, [navigate]);

  useEffect(() => {
    void bootstrap();
    const unsub = subscribeEvents((evt) => {
      handleAppEvent(evt);
    });
    return unsub;
  }, [bootstrap, handleAppEvent]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );

      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && e.key === ',') {
        e.preventDefault();
        openSettings();
        return;
      }

      if (e.key === 'Escape' && !isEditable) {
        if (modal) {
          e.preventDefault();
          closeModal();
          return;
        }
        if (route === 'settings') {
          e.preventDefault();
          closeSettings();
          return;
        }
      }

      if (route !== 'workspace' || isEditable || !isMod) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [route, modal, openSettings, closeSettings, closeModal, undo, redo]);

  return (
    <div className="otv-app">
      <ProjectTabBar />

      <LazyBoundary
        variant="page"
        resetKey={location.pathname}
        onGoHome={() => void navigate('/')}
      >
        <Outlet />
      </LazyBoundary>

      <LazyModalHost />

      {toasts.length > 0 && (
        <div className="otv-toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className="otv-toast">
              <span>{toast.message}</span>
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                aria-label={locale === 'zh-CN' ? '关闭提示' : 'Dismiss notification'}
                icon={<X size={12} aria-hidden="true" />}
                onClick={() => dismissToast(toast.id)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default RootLayout;
