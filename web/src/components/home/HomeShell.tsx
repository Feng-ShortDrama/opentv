import { PortalContainer } from '../../productRoot';
import { use, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Cloud,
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
import { preloadHomeTab } from '../../router/lazyPages';
import { homeTabToPath, pathToHomeTab } from '../../router/paths';
import { showAccountAction, planLabel, showPricing, useAppStore, type HomeTab } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { trackUiClick } from '../../tracking/tracert';
import { isHostChromeMode } from '../../utils/hostChrome';
import { formatWorkspaceScope } from '../../utils/accountBilling';
import { LazyBoundary } from '../common/RouteBoundary';

function sidebarPlanLabel(plan: string | undefined, isZh: boolean) {
  const tier = plan?.trim();
  if (!tier) return null;
  if (tier.toLowerCase() === 'free') return isZh ? '免费版' : 'Free plan';
  const name = tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase();
  return isZh ? `${name} 套餐` : `${name} plan`;
}

function SidebarUsage({ balance }: { balance?: number }) {
  const standalone = useAppStore(s => s.standalone);
  const hostBalance = useAppStore(s => s.billing.available ? s.billing.balance : null);
  const t = useI18n();
  const locale = useAppStore(s => s.locale);
  const amount = !standalone ? hostBalance : balance == null ? null : '$' + balance.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const description = amount
    ? `${t.app.cloudBalance} ${amount} · ${t.app.usageDetails}`
    : t.app.usageDetails;

  return (
    <NavLink
      to={homeTabToPath('usage')}
      className="otv-sidebar-usage"
      data-testid="account-usage"
      title={description}
      aria-label={description}
      data-long-amount={(amount && amount.length > 6) || undefined}
      onMouseEnter={() => void preloadHomeTab('usage')}
      onFocus={() => void preloadHomeTab('usage')}
      onClick={() => trackUiClick('sidebar', 'open_usage_balance')}
    >
      {amount ? <><span>{t.app.sidebarBalance} </span>{amount}</> : t.app.usageDetails}
    </NavLink>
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
  const scope = formatWorkspaceScope(accountStatus, isZh);
  const accountPlan = accountStatus?.signedIn ? sidebarPlanLabel(plan, isZh) : null;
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
                onClick={() =>
                  trackUiClick('sidebar', 'nav_item', {
                    option_value: item.id,
                    nav_target: item.id,
                  })
                }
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
                onClick={() =>
                  trackUiClick('sidebar', 'nav_item', {
                    option_value: item.id,
                    nav_target: item.id,
                  })
                }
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
            onMouseEnter={() => void preloadHomeTab('usage')}
            onFocus={() => void preloadHomeTab('usage')}
            onClick={() =>
              trackUiClick('sidebar', 'nav_item', {
                option_value: 'usage',
                nav_target: 'usage',
              })
            }
          >
            <Coins size={15} strokeWidth={1.7} />
            <span>{t.app.creditsCost}</span>
          </NavLink>
          <Button
            type="button"
            variant="plain"
            className="otv-nav-item otv-nav-item--member"
            disabled={!pricing}
            title={pricing ? undefined : t.app.hostBillingUnavailable}
            data-testid="sidebar-pricing-btn"
            onClick={() => {
              trackUiClick('sidebar', 'open_pricing', { hook_id: 'sidebar_pricing' });
              openModal('pricing', undefined, 'sidebar_pricing');
            }}
          >
            <span className="otv-nav-item--member-left">
              <Gem size={15} strokeWidth={1.7} />
              <span>{t.app.memberCenter}</span>
            </span>
            {!accountPlan && standalone && (
              <span className="otv-member-micro-pill">{accountStatus?.signedIn ? 'CLOUD' : '1/10'}</span>
            )}
          </Button>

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

          <Popover
            open={showUserMenu}
            onOpenChange={(nextOpen) => {
              if (nextOpen) trackUiClick('sidebar', 'open_account_menu');
              setShowUserMenu(nextOpen);
            }}
          >
            <div className="otv-sidebar-account">
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="plain"
                    className="otv-nav-item otv-sidebar-user"
                    data-testid="sidebar-user-btn"
                  >
                    <Avatar className="otv-sidebar-avatar" size={28} variant="accent" fallback={avatarInitial} alt="" />
                    <span className="otv-sidebar-identity">
                      <span className="otv-sidebar-name" title={userLabel}>
                        {accountStatus?.signedIn ? userLabel : standalone ? t.app.localKeys : userLabel}
                      </span>
                      {accountPlan && <span className="otv-sidebar-plan" title={accountPlan}>{accountPlan}</span>}
                    </span>
                  </Button>
                }
              />
              <SidebarUsage balance={accountStatus?.signedIn ? accountStatus.billing?.balanceUsd : undefined} />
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
                  onValueChange={(mode) => {
                    trackUiClick('sidebar', 'switch_theme', { option_value: mode });
                    setTheme(mode);
                  }}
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
                    onClick={() => {
                      trackUiClick('sidebar', 'switch_locale', { option_value: 'zh-CN' });
                      setLocale('zh-CN');
                    }}
                    data-testid="locale-zh-btn"
                  >
                    中文
                  </Button>
                  <Button
                    type="button"
                    variant="plain"
                    className={`otv-locale-segment-btn ${locale === 'en-US' ? 'active' : ''}`}
                    onClick={() => {
                      trackUiClick('sidebar', 'switch_locale', { option_value: 'en-US' });
                      setLocale('en-US');
                    }}
                    data-testid="locale-en-btn"
                  >
                    EN
                  </Button>
                </div>
              </div>

              <Divider hairline="subtle" />

              {pricing && (
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  data-testid="sidebar-membership-btn"
                  onClick={() => {
                    setShowUserMenu(false);
                    trackUiClick('sidebar', 'open_pricing', { hook_id: 'sidebar_pricing' });
                    openModal('pricing', undefined, 'sidebar_pricing');
                  }}
                >
                  <Gem size={14} style={{ color: 'var(--otv-member-ink)' }} aria-hidden="true" />
                  <span>{t.app.memberCenter}</span>
                </Button>
              )}
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                data-testid="sidebar-settings-btn"
                onClick={() => {
                  setShowUserMenu(false);
                  trackUiClick('sidebar', 'open_settings', { option_value: 'models' });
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
                  trackUiClick('sidebar', 'open_shortcuts');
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
                  trackUiClick('sidebar', 'open_feedback');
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
                    onMouseEnter={() => void preloadHomeTab(item.id)}
                    onFocus={() => void preloadHomeTab(item.id)}
                    onClick={() => {
                      trackUiClick('sidebar', 'nav_item', {
                        option_value: item.id,
                        nav_target: item.id,
                        trigger: 'host_pills',
                      });
                      void navigate(homeTabToPath(item.id));
                    }}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Button>
                );
              })}
            </div>
          )}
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
        onClick={() => {
          trackUiClick('sidebar', 'open_help');
          openModal('help');
        }}
      />
    </div>
  );
}
