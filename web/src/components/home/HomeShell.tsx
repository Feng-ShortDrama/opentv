import { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  BarChart3,
  Coins,
  FolderKanban,
  Gem,
  HelpCircle,
  Images,
  Keyboard,
  Languages,
  LogIn,
  LogOut,
  MessageSquare,
  Palette,
  Plug,
  Puzzle,
  Settings,
  Sparkles,
  SquarePen,
} from 'lucide-react';
import { Avatar } from 'open-design-ui/avatar';
import { Button } from 'open-design-ui/button';
import { DarkMode } from 'open-design-ui/dark-mode';
import { Divider } from 'open-design-ui/divider';
import { IconButton } from 'open-design-ui/icon-button';
import { Popover, PopoverContent, PopoverTrigger } from 'open-design-ui/popover';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { homeTabToPath, pathToHomeTab } from '../../router/paths';
import { showAccountAction, planLabel, showPricing, useAppStore, useI18n, type HomeTab } from '../../store/useAppStore';
import { isHostChromeMode } from '../../utils/hostChrome';
import { LazyBoundary } from '../common/RouteBoundary';

function SidebarUsage() {
  const t = useI18n();
  const locale = useAppStore(s => s.locale);
  const usage = useAppStore(s => s.usageAnalytics);
  const projectCount = useAppStore(s => s.projectsLoaded ? s.projects.length : null);
  const refreshUsage = useAppStore(s => s.refreshUsageAnalytics);

  useEffect(() => {
    // UsageView already refreshes the same summary on a direct visit.
    if (projectCount !== null && useAppStore.getState().homeTab !== 'usage') void refreshUsage();
  }, [projectCount, refreshUsage]);

  const count = usage?.totalGenerations;
  const cost = usage?.totalCostUsd;
  const amount = cost === undefined ? '' : '$' + cost.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const runs = count === undefined ? '' : locale === 'zh-CN'
    ? `${count.toLocaleString(locale)} 次生成`
    : `${count.toLocaleString(locale)} ${count === 1 ? 'run' : 'runs'}`;
  const summary = usage ? `${runs} · ${amount}` : '—';

  return (
    <NavLink
      to={homeTabToPath('usage')}
      className={({ isActive }) => `otv-nav-item otv-sidebar-usage ${isActive ? 'active' : ''}`}
      data-testid="nav-usage"
      title={`${t.app.localUsage} · ${summary}`}
    >
      <BarChart3 size={15} strokeWidth={1.7} aria-hidden="true" />
      <span>
        {t.app.localUsage}
        <span className="otv-sidebar-usage-summary">{summary}</span>
      </span>
    </NavLink>
  );
}

export function HomeShell({ hostChrome: hostChromeProp }: { hostChrome?: boolean } = {}) {
  const hostChrome = hostChromeProp ?? isHostChromeMode();
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const location = useLocation();
  const navigate = useNavigate();

  const syncHomeRoute = useAppStore((s) => s.syncHomeRoute);
  const setLocale = useAppStore((s) => s.setLocale);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const accountAction = useAppStore(showAccountAction);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const logoutOpenDesign = useAppStore((s) => s.logoutOpenDesign);
  const openModal = useAppStore((s) => s.openModal);
  const pricing = useAppStore(showPricing);
  const plan = useAppStore(planLabel);
  const standalone = useAppStore(s => s.standalone);

  const [showUserMenu, setShowUserMenu] = useState(false);

  const matchedTab = pathToHomeTab(location.pathname);

  useEffect(() => {
    syncHomeRoute(matchedTab ?? 'home');
  }, [matchedTab, syncHomeRoute]);

  const mainNav: Array<{ id: HomeTab; label: string; icon: typeof SquarePen }> = [
    { id: 'home', label: t.app.home, icon: SquarePen },
    { id: 'projects', label: t.app.projects, icon: FolderKanban },
    { id: 'assets', label: t.app.assets, icon: Images },
    { id: 'mcp', label: t.app.mcp, icon: Plug },
    { id: 'plugins', label: t.app.plugins, icon: Puzzle },
  ];

  const communityNav: Array<{ id: HomeTab; label: string; icon: typeof BookOpen }> = [
    { id: 'academy', label: t.app.academy, icon: BookOpen },
    { id: 'featured', label: t.app.featured, icon: Sparkles },
    { id: 'challenge', label: t.app.challenge, icon: Award },
  ];

  const isZh = locale === 'zh-CN';
  const avatarInitial = accountStatus?.signedIn
    ? (accountStatus.displayName || accountStatus.email || 'O').slice(0, 1).toUpperCase()
    : 'L';
  const userLabel = accountStatus?.signedIn
    ? accountStatus.displayName || accountStatus.email || 'OpenDesign'
    : t.app.byokMode;

  return (
    <div className="otv-home-shell" data-testid="home-shell">
      {!hostChrome && (
      <aside className="otv-home-sidebar">
        <div className="otv-sidebar-scroll">
          {mainNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={homeTabToPath(item.id)}
                end={item.id === 'home'}
                className={({ isActive }) => `otv-nav-item ${isActive ? 'active' : ''}`}
                data-testid={`nav-${item.id}`}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          <div className="otv-nav-section-label">{t.app.community}</div>
          {communityNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={homeTabToPath(item.id)}
                className={({ isActive }) => `otv-nav-item ${isActive ? 'active' : ''}`}
                data-testid={`nav-${item.id}`}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>

        <div className="otv-sidebar-footer" style={{ position: 'relative' }}>
          <NavLink
            to={homeTabToPath('usage')}
            className={({ isActive }) => `otv-nav-item ${isActive ? 'active' : ''}`}
            data-testid="nav-usage"
          >
            <Coins size={15} strokeWidth={1.7} />
            <span>{t.app.creditsCost}</span>
          </NavLink>
          {pricing && (
          <Button
            type="button"
            variant="plain"
            className="otv-nav-item otv-nav-item--member"
            data-testid="sidebar-pricing-btn"
            onClick={() => openModal('pricing', undefined, 'sidebar_pricing')}
          >
            <span className="otv-nav-item--member-left">
              <Gem size={15} strokeWidth={1.7} />
              <span>{t.app.memberCenter}</span>
            </span>
            <span className="otv-member-micro-pill">
              {plan || (standalone ? accountStatus?.signedIn ? 'PRO' : '1/10' : '')}
            </span>
          </Button>
          )}

          <Divider hairline="subtle" className="my-1.5 otv-sidebar-divider" />

          <SidebarUsage />

          <Popover open={showUserMenu} onOpenChange={setShowUserMenu}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  style={{ height: 42 }}
                  data-testid="sidebar-user-btn"
                >
                  <Avatar
                    size={28}
                    variant="accent"
                    fallback={avatarInitial}
                    alt={userLabel}
                  />
                  <div className="otv-sidebar-user-meta" style={{ minWidth: 0, textAlign: 'left' }}>
                    <div
                      style={{
                        fontSize: 'var(--od-text-sm)',
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {userLabel}
                    </div>
                    <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                      {plan || (standalone ? accountStatus?.signedIn ? 'OpenDesign Cloud' : locale === 'zh-CN' ? '自配密钥模式' : 'Local Keys' : '')}
                    </div>
                  </div>
                </Button>
              }
            />

            <PopoverContent
              placement="top-start"
              arrow={false}
              sideOffset={6}
              positionerClassName="otv-od-positioner"
              className="otv-user-popover"
            >
              <div className="otv-user-pref-row">
                <span className="otv-user-pref-title">
                  <Palette size={14} aria-hidden="true" />
                  <span>{isZh ? '外观' : 'Theme'}</span>
                </span>
                <DarkMode
                  size="sm"
                  value={theme}
                  onValueChange={(mode) => setTheme(mode)}
                  aria-label={isZh ? '切换主题模式' : 'Switch theme mode'}
                  labels={
                    isZh
                      ? { system: '跟随系统', light: '浅色', dark: '深色' }
                      : { system: 'System', light: 'Light', dark: 'Dark' }
                  }
                />
              </div>

              <div className="otv-user-pref-row">
                <span className="otv-user-pref-title">
                  <Languages size={14} aria-hidden="true" />
                  <span>{t.app.language}</span>
                </span>
                <div className="otv-locale-segment" role="group" aria-label={t.app.language}>
                  <Button
                    type="button"
                    variant="plain"
                    className={`otv-locale-segment-btn ${locale === 'zh-CN' ? 'active' : ''}`}
                    onClick={() => setLocale('zh-CN')}
                    data-testid="locale-zh-btn"
                  >
                    中文
                  </Button>
                  <Button
                    type="button"
                    variant="plain"
                    className={`otv-locale-segment-btn ${locale === 'en-US' ? 'active' : ''}`}
                    onClick={() => setLocale('en-US')}
                    data-testid="locale-en-btn"
                  >
                    EN
                  </Button>
                </div>
              </div>

              <Divider hairline="subtle" />

              {pricing && (<Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                data-testid="sidebar-settings-btn"
                onClick={() => {
                  setShowUserMenu(false);
                  openModal('pricing');
                }}
              >
                <Gem size={14} style={{ color: 'var(--otv-member-ink)' }} aria-hidden="true" />
                <span>{t.app.memberCenter}</span>
              </Button>)}
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                onClick={() => {
                  setShowUserMenu(false);
                  openModal('settings', 'models');
                }}
              >
                <Settings size={14} aria-hidden="true" />
                <span>{t.app.settings}</span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                data-testid="sidebar-shortcuts-btn"
                onClick={() => {
                  setShowUserMenu(false);
                  openModal('shortcuts');
                }}
              >
                <Keyboard size={14} aria-hidden="true" />
                <span>{t.app.shortcuts}</span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                data-testid="sidebar-feedback-btn"
                onClick={() => {
                  setShowUserMenu(false);
                  openModal('settings', 'feedback');
                }}
              >
                <MessageSquare size={14} aria-hidden="true" />
                <span>{t.app.feedback}</span>
              </Button>
              <Divider hairline="subtle" />
              {accountAction && (accountStatus?.signedIn ? (
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    void logoutOpenDesign();
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>{t.app.signOut}</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    void loginOpenDesign({ hookId: 'sidebar_signin' });
                  }}
                >
                  <LogIn size={14} aria-hidden="true" />
                  <span>{t.app.signIn}</span>
                </Button>
              ))}
            </PopoverContent>
          </Popover>
        </div>
      </aside>
      )}

      <main
        className="otv-home-main"
        style={hostChrome ? { padding: 'var(--od-space-16) var(--od-space-20)' } : undefined}
      >
        <div className="otv-home-container">
          {hostChrome && (matchedTab === 'academy' || matchedTab === 'featured' || matchedTab === 'challenge') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', marginBottom: 'var(--od-space-14)' }}>
              {communityNav.map((item) => {
                const Icon = item.icon;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant={matchedTab === item.id ? 'primary' : 'secondary'}
                    size="md"
                    onClick={() => void navigate(homeTabToPath(item.id))}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Button>
                );
              })}
            </div>
          )}
          <LazyBoundary
            variant="page"
            resetKey={location.pathname}
            onGoHome={() => void navigate('/')}
          >
            <Outlet />
          </LazyBoundary>
        </div>
      </main>

      <IconButton
        type="button"
        variant="plain"
        className="otv-home-help-fab"
        title={t.app.help}
        aria-label={t.app.help}
        icon={<HelpCircle size={16} strokeWidth={1.7} aria-hidden="true" />}
        onClick={() => openModal('help')}
      />
    </div>
  );
}
