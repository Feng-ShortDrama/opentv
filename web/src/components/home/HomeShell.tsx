import { PortalContainer } from '../../productRoot';
import { use, useEffect, useState } from 'react';
import {
  Cloud,
  FolderKanban,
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
import { preloadHomeTab } from '../../router/lazyPages';
import { homeTabToPath, pathToHomeTab } from '../../router/paths';
import { showAccountAction, planLabel, showPricing, useAppStore, type HomeTab } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { isHostChromeMode } from '../../utils/hostChrome';
import { formatWorkspaceScope } from '../../utils/accountBilling';
import { LazyBoundary } from '../common/RouteBoundary';

function SidebarUsage({
  balance,
  workspaceLabel,
}: {
  balance?: number;
  workspaceLabel?: string;
}) {
  const standalone = useAppStore(s => s.standalone);
  const hostBalance = useAppStore(s => s.billing.available ? s.billing.balance : null);
  const t = useI18n();
  const locale = useAppStore(s => s.locale);
  const signedIn = useAppStore(s => Boolean(s.accountStatus?.signedIn));
  const amount = !standalone ? hostBalance : balance == null ? null : '$' + balance.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const fallbackLabel = signedIn ? 'OpenDesign Cloud' : t.app.byokMode;
  const scopePrefix = workspaceLabel ? `${workspaceLabel} · ` : '';
  const description = amount
    ? `${scopePrefix}${t.app.cloudBalance} ${amount}`
    : `${scopePrefix}${fallbackLabel}`;

  return (
    <span
      className="otv-sidebar-usage"
      data-testid="account-usage"
      title={description}
      data-long-amount={(amount && amount.length > 6) || undefined}
    >
      {amount ? <><span>{workspaceLabel ?? t.app.balance} </span>{amount}</> : fallbackLabel}
    </span>
  );
}

export function HomeShell({ hostChrome: hostChromeProp }: { hostChrome?: boolean } = {}) {
  const portalContainer = use(PortalContainer);
  const hostChrome = hostChromeProp ?? (!portalContainer && isHostChromeMode());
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

  const communityNav: Array<{ id: HomeTab; label: string; icon: typeof Sparkles }> = [
    { id: 'featured', label: t.app.featured, icon: Sparkles },
  ];

  const isZh = locale === 'zh-CN';
  const scope = formatWorkspaceScope(accountStatus, isZh);
  const avatarInitial = accountStatus?.signedIn
    ? (accountStatus.displayName || accountStatus.email || 'O').slice(0, 1).toUpperCase()
    : 'L';
  const userLabel = accountStatus?.signedIn
    ? accountStatus.displayName || accountStatus.email || 'OpenDesign'
    : standalone ? t.app.byokMode : t.app.signIn;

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
                onMouseEnter={() => void preloadHomeTab(item.id)}
                onFocus={() => void preloadHomeTab(item.id)}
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
                onMouseEnter={() => void preloadHomeTab(item.id)}
                onFocus={() => void preloadHomeTab(item.id)}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>

        <div className="otv-sidebar-footer" style={{ position: 'relative' }}>
          {!accountStatus?.signedIn && (
            <Button
              type="button"
              variant="primary"
              size="md"
              style={{ width: '100%', justifyContent: 'center', marginTop: 'var(--od-space-4)' }}
              icon={<LogIn size={13} aria-hidden="true" />}
              disabled={!accountAction}
              title={accountAction ? undefined : t.app.hostSignInUnavailable}
              data-testid="sidebar-quick-signin-btn"
              onClick={() => void loginOpenDesign({ hookId: 'sidebar_signin' })}
            >
              <span>{t.app.signIn}</span>
            </Button>
          )}

          <Divider hairline="subtle" className="my-1.5 otv-sidebar-divider" />

          <Popover open={showUserMenu} onOpenChange={setShowUserMenu}>
            <div className="otv-sidebar-account">
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="plain"
                    className="otv-nav-item otv-sidebar-user"
                    data-testid="sidebar-user-btn"
                  >
                    <Avatar size={28} variant="accent" fallback={avatarInitial} alt="" />
                    <span className="otv-sidebar-name" title={userLabel}>
                      {accountStatus?.signedIn ? userLabel : standalone ? t.app.localKeys : userLabel}
                    </span>
                    {accountStatus?.signedIn && plan && (
                      <span className="otv-member-micro-pill">{plan.toUpperCase()}</span>
                    )}
                  </Button>
                }
              />
              <SidebarUsage
                balance={accountStatus?.signedIn ? accountStatus.billing?.balanceUsd : undefined}
                workspaceLabel={accountStatus?.signedIn && scope.isTeam ? scope.shortBadge : undefined}
              />
            </div>

            <PopoverContent
              container={portalContainer}
              placement="top-start"
              arrow={false}
              sideOffset={6}
              positionerClassName="otv-od-positioner"
              className="otv-user-popover"
            >
              {accountStatus?.signedIn && (
                <>
                  <div className="otv-user-pref-row">
                    <span className="otv-user-pref-title">
                      <Cloud size={14} aria-hidden="true" />
                      {scope.isTeam
                        ? `${isZh ? '团队' : 'Team'} · ${scope.displayName}`
                        : 'OpenDesign Cloud'}
                    </span>
                  </div>
                  <Divider hairline="subtle" />
                </>
              )}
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

              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                data-testid="sidebar-settings-btn"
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
          <LazyBoundary
            variant="content"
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
