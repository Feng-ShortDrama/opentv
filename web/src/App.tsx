import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { subscribeEvents } from './api/sse';
import { AgentPanel } from './components/agent/AgentPanel';
import { CanvasWorkspace } from './components/canvas/CanvasWorkspace';
import { CanvasSubBar } from './components/chrome/CanvasSubBar';
import { ProjectTabBar } from './components/chrome/ProjectTabBar';
import { LeftToolRail } from './components/drawers/LeftToolRail';
import { HomeShell } from './components/home/HomeShell';
import { ExportModal } from './components/modals/ExportModal';
import { HelpModal } from './components/modals/HelpModal';
import { LinkFolderModal } from './components/modals/LinkFolderModal';
import { PricingModal } from './components/modals/PricingModal';
import { ScultaStudioModal } from './components/modals/ScultaStudioModal';
import { ShortcutsModal } from './components/modals/ShortcutsModal';
import { SettingsModal } from './components/settings/SettingsModal';
import { StoryboardView } from './components/storyboard/StoryboardView';
import { useAppStore, type HomeTab } from './store/useAppStore';

const VALID_HOME_VIEWS = new Set<HomeTab>([
  'home',
  'projects',
  'assets',
  'plugins',
  'academy',
  'featured',
  'challenge',
  'usage',
]);

export function App() {
  const route = useAppStore((s) => s.route);
  const homeTab = useAppStore((s) => s.homeTab);
  const viewMode = useAppStore((s) => s.viewMode);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const modal = useAppStore((s) => s.modal);
  const toasts = useAppStore((s) => s.toasts);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const openProject = useAppStore((s) => s.openProject);
  const createProject = useAppStore((s) => s.createProject);
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const setHomeTab = useAppStore((s) => s.setHomeTab);
  const goHome = useAppStore((s) => s.goHome);
  const openModal = useAppStore((s) => s.openModal);
  const setTheme = useAppStore((s) => s.setTheme);
  const handleAppEvent = useAppStore((s) => s.handleAppEvent);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);

  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const hostChrome = searchParams?.get('hostChrome') === '1';
  const [hostReady, setHostReady] = useState(!hostChrome);

  useEffect(() => {
    const initialTheme = searchParams?.get('theme');
    if (initialTheme === 'dark' || initialTheme === 'light') {
      setTheme(initialTheme);
    }

    const openOrCreateDefaultCanvas = async (targetProjectId?: string) => {
      if (targetProjectId) {
        await openProject(targetProjectId).catch(() => undefined);
        return;
      }
      const state = useAppStore.getState();
      if (state.activeProjectId) {
        await openProject(state.activeProjectId).catch(() => undefined);
      } else if (state.projects.length > 0) {
        await openProject(state.projects[0].id).catch(() => undefined);
      } else {
        await createProject({
          name: state.locale === 'zh-CN' ? '短剧创作画布' : 'Drama Canvas',
          kind: 'short-drama',
          aspectRatio: '9:16',
        }).catch(() => undefined);
      }
    };

    void bootstrap().then(async () => {
      const pid = searchParams?.get('projectId');
      const tplId = searchParams?.get('templateId');
      const initialView = searchParams?.get('view');
      if (pid) {
        await openProject(pid).catch(() => undefined);
      } else if (tplId && searchParams?.get('clone') === '1') {
        await createProjectFromTemplate(tplId).catch(() => undefined);
      } else if (hostChrome) {
        if (initialView && VALID_HOME_VIEWS.has(initialView as HomeTab)) {
          goHome();
          setHomeTab(initialView as HomeTab);
        } else if (initialView === 'pricing') {
          await openOrCreateDefaultCanvas();
          openModal('pricing');
        } else if (initialView === 'settings') {
          await openOrCreateDefaultCanvas();
          openModal('settings', 'models');
        } else {
          await openOrCreateDefaultCanvas();
        }
      }
      setHostReady(true);
    });
    const unsub = subscribeEvents((evt) => {
      handleAppEvent(evt);
    });
    const onHostMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        theme?: string;
        source?: string;
        view?: string;
        projectId?: string;
      } | null;
      if (!data || data.source !== 'opentv-dsh') return;
      if (data.type === 'opentv:theme' && (data.theme === 'dark' || data.theme === 'light')) {
        setTheme(data.theme);
        return;
      }
      if (data.type === 'opentv:navigate') {
        const nextView = data.view;
        if (nextView === 'canvas') {
          void openOrCreateDefaultCanvas(data.projectId);
        } else if (nextView === 'new-project') {
          const state = useAppStore.getState();
          void createProject({
            name:
              state.locale === 'zh-CN'
                ? `短剧画布 ${state.projects.length + 1}`
                : `Drama Canvas ${state.projects.length + 1}`,
            kind: 'short-drama',
            aspectRatio: '9:16',
          }).catch(() => undefined);
        } else if (nextView === 'pricing') {
          openModal('pricing');
        } else if (nextView === 'settings') {
          openModal('settings', 'models');
        } else if (nextView && VALID_HOME_VIEWS.has(nextView as HomeTab)) {
          goHome();
          setHomeTab(nextView as HomeTab);
        }
      }
    };
    window.addEventListener('message', onHostMessage);
    return () => {
      unsub();
      window.removeEventListener('message', onHostMessage);
    };
  }, [
    bootstrap,
    createProject,
    createProjectFromTemplate,
    goHome,
    handleAppEvent,
    hostChrome,
    openModal,
    openProject,
    setHomeTab,
    setTheme,
  ]);

  useEffect(() => {
    if (!hostChrome || typeof window === 'undefined' || window.parent === window) return;
    try {
      window.parent.postMessage(
        {
          source: 'opentv-studio',
          type: 'opentv:state',
          view: route === 'workspace' ? 'canvas' : homeTab,
          projectId: activeProjectId,
        },
        '*',
      );
    } catch {
      // ignore cross-frame postMessage errors
    }
  }, [activeProjectId, homeTab, hostChrome, route]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (route !== 'workspace') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod) return;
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
  }, [route, undo, redo]);

  return (
    <div className="otv-app">
      {!hostChrome && <ProjectTabBar />}

      {route === 'home' && hostReady ? (
        <HomeShell hostChrome={hostChrome} />
      ) : activeProjectId ? (
        <>
          <CanvasSubBar hostChrome={hostChrome} />
          <div className="otv-workspace">
            <LeftToolRail />
            <div className="otv-canvas-stage">
              {viewMode === 'storyboard' ? <StoryboardView /> : <CanvasWorkspace />}
            </div>
            {!hostChrome && <AgentPanel />}
          </div>
        </>
      ) : (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13,
            opacity: 0.7,
          }}
        >
          Loading OpenTV Canvas...
        </div>
      )}

      {modal?.kind === 'settings' && <SettingsModal initialSection={modal.section} />}
      {modal?.kind === 'pricing' && <PricingModal />}
      {modal?.kind === 'export' && <ExportModal />}
      {modal?.kind === 'shortcuts' && <ShortcutsModal />}
      {modal?.kind === 'help' && <HelpModal />}
      {modal?.kind === 'link-folder' && <LinkFolderModal />}
      {modal?.kind === 'sculta-3d' && (
        <ScultaStudioModal initialAssetPath={modal.initialAssetPath} />
      )}

      {toasts.length > 0 && (
        <div className="otv-toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className="otv-toast">
              <span>{toast.message}</span>
              <button
                type="button"
                className="otv-icon-btn"
                style={{ width: 22, height: 22 }}
                onClick={() => dismissToast(toast.id)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
