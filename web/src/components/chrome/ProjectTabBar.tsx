import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  FolderOpen,
  GitBranch,
  Home,
  Keyboard,
  Languages,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { resolveThemeMode } from 'open-design-ui/dark-mode';
import { Divider } from 'open-design-ui/divider';
import {
  Dropdown,
  DropdownContent,
  DropdownGroup,
  DropdownGroupLabel,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from 'open-design-ui/dropdown';
import { IconButton } from 'open-design-ui/icon-button';
import { useLocation, useNavigate } from 'react-router';
import { buildWorkspacePath, parseWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';

interface DesktopHint {
  platform?: 'darwin' | 'win32' | 'linux';
  insetLeft?: number;
}

export function ProjectTabBar() {
  const t = useI18n();
  const location = useLocation();
  const navigate = useNavigate();

  const announcementDismissed = useAppStore((s) => s.announcementDismissed);
  const dismissAnnouncement = useAppStore((s) => s.dismissAnnouncement);
  const isHome = location.pathname === '/';
  const showAnnouncement = isHome && !announcementDismissed;

  const theme = useAppStore((s) => s.theme);
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const openProjectIds = useAppStore((s) => s.openProjectIds);

  const closeProjectTab = useAppStore((s) => s.closeProjectTab);
  const createProject = useAppStore((s) => s.createProject);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const setLocale = useAppStore((s) => s.setLocale);
  const openModal = useAppStore((s) => s.openModal);

  const [creating, setCreating] = useState(false);

  const desktop = (window as unknown as { __OPENTV_DESKTOP__?: DesktopHint }).__OPENTV_DESKTOP__;
  const parsedWorkspace = parseWorkspacePath(location.pathname);
  const resolvedTheme = resolveThemeMode(theme);
  const isElectron =
    Boolean(desktop) ||
    (typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('electron'));

  const windowInsets: React.CSSProperties | undefined = isElectron
    ? desktop?.platform === 'win32'
      ? { paddingRight: 138 }
      : { paddingLeft: desktop?.insetLeft ?? 76 }
    : undefined;

  const navigateToProject = (projectId: string, canvasId?: string | null) => {
    const proj = projects.find((p) => p.id === projectId);
    const targetCanvas = canvasId ?? proj?.activeCanvasId ?? proj?.canvases?.[0]?.id;
    void navigate(buildWorkspacePath(projectId, 'canvas', targetCanvas));
  };

  const handleQuickNew = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const num = projects.length + 1;
      const created = await createProject({
        name: locale === 'zh-CN' ? `新建项目 ${num}` : `Project ${num}`,
        kind: 'short-drama',
        aspectRatio: '9:16',
      });
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
    } finally {
      setCreating(false);
    }
  };

  const handleCloseTab = (pid: string) => {
    const result = closeProjectTab(pid);
    if (!result.wasActive) return;
    if (result.nextProjectId) {
      void navigate(buildWorkspacePath(result.nextProjectId, 'canvas', result.nextCanvasId));
    } else {
      void navigate('/');
    }
  };

  const tabBar = (
    <header
      className="otv-row1"
      style={showAnnouncement ? undefined : windowInsets}
      data-testid="project-tab-bar"
    >
      <div className="otv-row1-left">
        {isHome ? (
          <span className="otv-wordmark">OpenTV</span>
        ) : (
          <>
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              onClick={() => void navigate('/')}
              title={t.app.home}
              aria-label={t.app.home}
              icon={<Home size={14} strokeWidth={1.7} aria-hidden="true" />}
              data-testid="tab-home-btn"
            />
            <Divider orientation="vertical" style={{ height: 14, margin: '0 var(--od-space-2)' }} />
          </>
        )}

        <div className="otv-row1-tabs" role="tablist" aria-label="Open projects">
          {openProjectIds.map((pid) => {
            const proj = projects.find((p) => p.id === pid);
            if (!proj) return null;
            const isActive = parsedWorkspace?.projectId === pid;
            return (
              <div
                key={pid}
                role="tab"
                aria-selected={isActive}
                className={`otv-tab-pill ${isActive ? 'active' : ''}`}
                onClick={() => navigateToProject(pid)}
                style={{ cursor: 'pointer' }}
                title={proj.name}
              >
                <GitBranch size={12} strokeWidth={1.7} aria-hidden="true" />
                <span className="otv-tab-label">{proj.name}</span>
                <Button
                  type="button"
                  variant="plain"
                  className="otv-tab-close"
                  aria-label={`Close ${proj.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(pid);
                  }}
                >
                  <X size={11} aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>

        {!isHome && (
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            disabled={creating}
            onClick={() => void handleQuickNew()}
            title={t.app.newProject}
            aria-label={t.app.newProject}
            icon={<Plus size={14} strokeWidth={1.8} aria-hidden="true" />}
            data-testid="tab-add-project-btn"
          />
        )}
      </div>

      <div className="otv-row1-right">
        <Dropdown>
          <DropdownTrigger
            render={
              <IconButton
                type="button"
                variant="ghost"
                size="md"
                title={t.app.projectSwitcher}
                aria-label={t.app.projectSwitcher}
                icon={<ChevronDown size={14} strokeWidth={1.7} aria-hidden="true" />}
                data-testid="tab-switcher-btn"
              />
            }
          />
          <DropdownContent
            placement="bottom-end"
            positionerClassName="otv-od-positioner"
            style={{ width: 240 }}
          >
            <DropdownItem
              disabled={creating}
              icon={<Plus size={14} aria-hidden="true" />}
              onClick={() => void handleQuickNew()}
            >
              {t.app.newProject}
            </DropdownItem>
            <DropdownItem
              icon={<FolderOpen size={14} aria-hidden="true" />}
              onClick={() => openModal('link-folder')}
            >
              {t.home.linkFolder}
            </DropdownItem>
            {projects.length > 0 && (
              <>
                <DropdownSeparator />
                <DropdownGroup>
                  <DropdownGroupLabel>{t.home.recentProjects}</DropdownGroupLabel>
                  {projects.slice(0, 8).map((p) => (
                    <DropdownItem
                      key={p.id}
                      icon={<GitBranch size={13} aria-hidden="true" />}
                      onClick={() => navigateToProject(p.id)}
                    >
                      <span className="otv-tab-label">{p.name}</span>
                    </DropdownItem>
                  ))}
                </DropdownGroup>
              </>
            )}
          </DropdownContent>
        </Dropdown>

        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
          title={t.app.language}
          icon={<Languages size={13} strokeWidth={1.7} aria-hidden="true" />}
          data-testid="locale-toggle-btn"
        >
          <span>{locale === 'zh-CN' ? '中文' : 'EN'}</span>
        </Button>

        <IconButton
          type="button"
          variant="ghost"
          size="md"
          onClick={toggleTheme}
          title={resolvedTheme === 'dark' ? t.app.lightMode : t.app.darkMode}
          aria-label={resolvedTheme === 'dark' ? t.app.lightMode : t.app.darkMode}
          icon={
            resolvedTheme === 'dark' ? (
              <Sun size={14} strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Moon size={14} strokeWidth={1.7} aria-hidden="true" />
            )
          }
          data-testid="theme-toggle-btn"
        />

        <IconButton
          type="button"
          variant="ghost"
          size="md"
          onClick={() => openModal('shortcuts')}
          title={t.app.shortcuts}
          aria-label={t.app.shortcuts}
          icon={<Keyboard size={14} strokeWidth={1.7} aria-hidden="true" />}
        />

        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={() => openModal('settings', 'feedback')}
          icon={<MessageSquare size={13} strokeWidth={1.7} aria-hidden="true" />}
        >
          <span>{t.app.feedback}</span>
        </Button>

        <IconButton
          type="button"
          variant="ghost"
          size="md"
          onClick={() => openModal('settings', 'models')}
          title={t.app.settings}
          aria-label={t.app.settings}
          icon={<Settings size={14} strokeWidth={1.7} aria-hidden="true" />}
          data-testid="header-settings-btn"
        />
      </div>
    </header>
  );

  return (
    <>
      {showAnnouncement && (
        <aside className="otv-announcement" style={isElectron ? { ...windowInsets, minHeight: 'var(--otv-row-1-h)' } : undefined}>
          <div className="otv-announcement-content">
            <span className="otv-announcement-copy">{t.home.announcement}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => openModal('pricing')}>
              {t.home.viewModels}
              <ArrowRight size={13} aria-hidden="true" />
            </Button>
          </div>
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={dismissAnnouncement}
            aria-label={t.home.dismissBanner}
            data-testid="dismiss-banner"
            icon={<X size={14} aria-hidden="true" />}
          />
        </aside>
      )}
      {tabBar}
    </>
  );
}
