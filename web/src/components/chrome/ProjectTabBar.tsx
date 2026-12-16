import { API_ENV } from '@shared/api-environment';
import { Badge } from 'open-design-ui/badge';
import { PortalContainer } from "../../productRoot";
import { getHost, titleBar } from '../../host';
import { use, useEffect, useState } from 'react';
import RiArrowDownSLine from 'open-design-ui/icons/arrow-down-s-line';
import RiArrowRightLine from 'open-design-ui/icons/arrow-right-line';
import RiChat3Line from 'open-design-ui/icons/chat-3-line';
import RiCloseLine from 'open-design-ui/icons/close-line';
import RiGitBranchLine from 'open-design-ui/icons/git-branch-line';
import RiHome4Line from 'open-design-ui/icons/home-4-line';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import { ProjectSwitcher } from '@/components/chrome/ProjectSwitcherEntry';
import { IconButton } from 'open-design-ui/icon-button';
import GitHubIcon from 'open-design-ui/icons/github-fill';
import { Link, useLocation, useNavigate } from 'react-router';
import { buildWorkspacePath, parseWorkspacePath, pathToHomeTab } from '../../router/paths';
import { confirmCanvasLeave, showPricing, useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { trackUiClick } from '../../tracking/tracert';
import { useElementViewed } from '../../tracking/useElementViewed';
import { OpenTvMark } from '../common/OpenTvMark';
import { GlobalAccountMenu } from './GlobalAccountMenu';
import { useProjectActions } from './ProjectActions';

// Private builds can provide a count without exposing a GitHub token.
const starSnapshot = import.meta.env.VITE_OPENTV_GITHUB_STARS;
const compactStars = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
let starRequest: { expires: number; count: Promise<number | undefined> } | undefined;

function getGitHubStars() {
  if (starRequest && starRequest.expires > Date.now()) return starRequest.count;
  const count = fetch('https://api.github.com/repos/nexu-io/opendesign-tv', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5000),
  }).then(async (res) => {
    if (!res.ok) return;
    const { stargazers_count: stars } = await res.json();
    return Number.isSafeInteger(stars) && stars >= 0 ? Number(stars) : undefined;
  }).catch(() => undefined);
  starRequest = { expires: Date.now() + 10 * 60_000, count };
  return count;
}

function GitHubStarLink() {
  const mounted = use(PortalContainer) !== undefined;
  const locale = useAppStore((s) => s.locale);
  const [stars, setStars] = useState<number | undefined>(
    /^\d+$/.test(starSnapshot) ? Number(starSnapshot) : undefined,
  );
  useEffect(() => {
    if (mounted) return;
    let active = true;
    void getGitHubStars().then(count => {
      if (active && count !== undefined) setStars(count);
    });
    return () => { active = false; };
  }, [mounted]);

  const action = locale === 'zh-CN' ? '在 GitHub 上为 OpenDesign TV 点 Star' : 'Star OpenDesign TV on GitHub';
  const label = stars === undefined ? action : `${action} · ${stars.toLocaleString(locale)}`;
  return (
    <a
      className={buttonClasses('ghost', buttonSizes.xs, 'otv-github-stars')}
      data-odui-component="link-button"
      href="https://github.com/nexu-io/opendesign-tv"
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      aria-label={label}
      onClick={() => trackUiClick('project_tab_bar', 'open_github')}
    >
      <GitHubIcon size={18} aria-hidden="true" />
      {stars !== undefined && compactStars.format(stars)}
    </a>
  );
}

export function ProjectTabBar() {
  const t = useI18n();
  const location = useLocation();
  const navigate = useNavigate();

  const showAnnouncement = useAppStore((s) => !s.announcementDismissed);
  const dismissAnnouncement = useAppStore((s) => s.dismissAnnouncement);
  const homeTab = pathToHomeTab(location.pathname);
  const isHome = homeTab === 'home';

  const { projects, navigateToProject, busy, handleQuickNew } = useProjectActions();
  const openProjectIds = useAppStore((s) => s.openProjectIds);
  const updateProject = useAppStore((s) => s.updateProject);
  const locale = useAppStore((s) => s.locale);
  const closeProjectTab = useAppStore((s) => s.closeProjectTab);
  const openModal = useAppStore((s) => s.openModal);
  const pricing = useAppStore(showPricing);

  const parsedWorkspace = parseWorkspacePath(location.pathname);
  const host = getHost();
  const windowInsets = host.available(titleBar) ? host.insets : undefined;
  useElementViewed(
    showAnnouncement,
    showAnnouncement ? 'home_banner:promo' : null,
    'home_banner',
    'promo_banner',
    { hook_id: 'home_banner_pricing' },
  );

  const handleCloseTab = async (pid: string) => {
    if (useAppStore.getState().activeProjectId === pid && !await confirmCanvasLeave()) return;
    const result = closeProjectTab(pid);
    if (!result.wasActive) return;
    if (result.nextProjectId) {
      void navigate(buildWorkspacePath(result.nextProjectId, 'canvas', result.nextCanvasId));
    } else {
      void navigate('/');
    }
  };

  // Keep space for window controls when the desktop title bar has no announcement.
  const sidebarOnly = homeTab && !isHome && (!windowInsets || showAnnouncement)
    && !projects.some(project => openProjectIds.includes(project.id));

  const tabBar = (
    <header
      className={homeTab ? 'otv-row1 otv-row1-with-sidebar' : 'otv-row1'}
      data-sidebar-only={(sidebarOnly && API_ENV !== 'test') || undefined}
      style={showAnnouncement ? undefined : { paddingRight: windowInsets?.paddingRight }}
      data-testid="project-tab-bar"
    >
      <div className="otv-row1-left">
        <div
          className="otv-row1-start"
          style={showAnnouncement ? undefined : { paddingLeft: windowInsets?.paddingLeft }}
          // Window controls share this row when the announcement is closed; the full
          // "OpenDesign TV" wordmark no longer fits, so only the mark is shown.
          data-window-inset={(!showAnnouncement && Boolean(windowInsets?.paddingLeft)) || undefined}
        >
          {homeTab ? (
            <Link
              to="/"
              className="otv-brand-lockup"
              aria-label="OpenDesign TV"
              data-testid="sidebar-brand-link"
              onClick={() => trackUiClick('sidebar', 'brand_logo')}
            >
              <OpenTvMark size={20} className="otv-brand-lockup-mark" />
              <span className="otv-wordmark">OpenDesign TV</span>
            </Link>
          ) : (
            <IconButton
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                trackUiClick('project_tab_bar', 'back_home');
                void navigate('/');
              }}
              title={t.app.backToCreate}
              aria-label={t.app.backToCreate}
              icon={<RiHome4Line size={14} aria-hidden="true" />}
              data-testid="tab-home-btn"
            />
          )}
        </div>
        {API_ENV === 'test' && <Badge variant="warning" size="sm" data-testid="api-environment-badge">
          {locale === 'zh-CN' ? 'TEST 环境' : 'TEST'}
        </Badge>}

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
                onClick={() => {
                  trackUiClick('project_tab_bar', 'switch_project_tab', {
                    work_id: pid,
                    trigger: 'tab',
                  });
                  navigateToProject(pid);
                }}
                style={{ cursor: 'pointer' }}
                title={proj.name}
              >
                <RiGitBranchLine size={12} aria-hidden="true" />
                {isActive ? (
                  <input
                    key={proj.name}
                    className="otv-tab-label otv-project-title"
                    defaultValue={proj.name}
                    aria-label={locale === 'zh-CN' ? '项目名称' : 'Project title'}
                    data-testid="project-title-input"
                    onClick={(event) => event.stopPropagation()}
                    onBlur={(event) => {
                      const name = event.currentTarget.value.trim() || proj.name;
                      event.currentTarget.value = name;
                      if (name !== proj.name) {
                        trackUiClick('canvas_header', 'rename_project', { work_id: pid });
                        void updateProject(pid, { name });
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === 'Escape') event.currentTarget.value = proj.name;
                      if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
                    }}
                  />
                ) : (
                  <span className="otv-tab-label">{proj.name}</span>
                )}
                <Button
                  type="button"
                  variant="plain"
                  className="otv-tab-close"
                  aria-label={`${t.app.close} ${proj.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    trackUiClick('project_tab_bar', 'close_project_tab', { work_id: pid });
                    handleCloseTab(pid);
                  }}
                >
                  <RiCloseLine size={11} aria-hidden="true" />
                </Button>
              </div>
            );
          })}
        </div>

        {!homeTab && (
          <ProjectSwitcher
            creating={busy}
            handleQuickNew={handleQuickNew}
            navigateToProject={navigateToProject}
            trigger={
              <IconButton
                type="button"
                variant="ghost"
                size="xs"
                title={t.app.projectSwitcher}
                aria-label={t.app.projectSwitcher}
                icon={<RiArrowDownSLine size={14} aria-hidden="true" />}
                data-testid="tab-switcher-btn"
              />
            }
          />
        )}
      </div>

      <div className="otv-row1-right">
        {isHome && <GitHubStarLink />}

        {parsedWorkspace && (
          <>
            <IconButton
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                trackUiClick('project_tab_bar', 'open_feedback');
                openModal('settings', 'feedback');
              }}
              title={t.app.feedback}
              aria-label={t.app.feedback}
              icon={<RiChat3Line size={14} aria-hidden="true" />}
            />
            <Divider orientation="vertical" style={{ height: 14, margin: '0 var(--od-space-2)' }} />
            <GlobalAccountMenu />
          </>
        )}
      </div>
    </header>
  );

  return (
    <>
      {showAnnouncement && (
        <aside className="otv-announcement" style={windowInsets}>
          <div className="otv-announcement-content">
            <span className="otv-announcement-copy">{t.home.announcement}</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={!pricing}
              title={pricing ? undefined : t.app.hostBillingUnavailable}
              onClick={() => {
                trackUiClick('home_banner', 'open_pricing', { hook_id: 'home_banner_pricing' });
                openModal('pricing', undefined, 'home_banner_pricing');
              }}
            >
              {t.home.viewModels}
              <RiArrowRightLine size={13} aria-hidden="true" />
            </Button>
          </div>
          <IconButton
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              trackUiClick('home_banner', 'dismiss');
              dismissAnnouncement();
            }}
            aria-label={t.home.dismissBanner}
            data-testid="dismiss-banner"
            icon={<RiCloseLine size={14} aria-hidden="true" />}
          />
        </aside>
      )}
      {tabBar}
    </>
  );
}
