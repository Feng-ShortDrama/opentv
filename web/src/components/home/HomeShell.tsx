import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  ChevronsUpDown,
  Coins,
  FolderKanban,
  Gem,
  HelpCircle,
  Home,
  Images,
  LogIn,
  LogOut,
  Moon,
  Plug,
  Puzzle,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { homeTabToPath, pathToHomeTab } from '../../router/paths';
import { useAppStore, useI18n, type HomeTab } from '../../store/useAppStore';
import { useDismissable } from '../../utils/useDismissable';
import { LazyBoundary } from '../common/RouteBoundary';

export function HomeShell() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const location = useLocation();
  const navigate = useNavigate();

  const syncHomeRoute = useAppStore((s) => s.syncHomeRoute);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const logoutOpenDesign = useAppStore((s) => s.logoutOpenDesign);
  const openModal = useAppStore((s) => s.openModal);

  const [showUserMenu, setShowUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const closeUserMenu = useCallback(() => setShowUserMenu(false), []);
  useDismissable(showUserMenu, closeUserMenu, userMenuRef);

  const matchedTab = pathToHomeTab(location.pathname);

  useEffect(() => {
    syncHomeRoute(matchedTab ?? 'home');
  }, [matchedTab, syncHomeRoute]);

  const mainNav: Array<{ id: HomeTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: t.app.home, icon: Home },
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

  const avatarInitial = accountStatus?.signedIn
    ? (accountStatus.displayName || accountStatus.email || 'O').slice(0, 1).toUpperCase()
    : 'L';

  return (
    <div className="otv-home-shell" data-testid="home-shell">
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

        <div className="otv-sidebar-footer">
          <NavLink
            to={homeTabToPath('usage')}
            className={({ isActive }) => `otv-nav-item ${isActive ? 'active' : ''}`}
            data-testid="nav-usage"
          >
            <Coins size={15} strokeWidth={1.7} />
            <span>{t.app.creditsCost}</span>
          </NavLink>

          <Button
            type="button"
            variant="plain"
            className="otv-nav-item otv-nav-item--member"
            onClick={() => openModal('pricing')}
          >
            <span className="otv-nav-item--member-left">
              <Gem size={15} strokeWidth={1.7} />
              <span>{t.app.memberCenter}</span>
            </span>
            <span className="otv-member-micro-pill">
              {accountStatus?.signedIn ? 'PRO' : '1/10'}
            </span>
          </Button>

          <div className="otv-divider" style={{ margin: '6px 0' }} />

          <div ref={userMenuRef} className="otv-user-menu-anchor">
            <Button
              type="button"
              variant="plain"
              className="otv-nav-item otv-user-trigger"
              onClick={() => setShowUserMenu((v) => !v)}
              aria-expanded={showUserMenu}
              data-testid="sidebar-user-btn"
            >
              <span className={`otv-avatar ${accountStatus?.signedIn ? 'otv-avatar--member' : ''}`}>
                {avatarInitial}
              </span>
              <div style={{ minWidth: 0, flex: '1 1 auto', textAlign: 'left' }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--otv-text-1)' }}>
                  {accountStatus?.signedIn
                    ? accountStatus.displayName || accountStatus.email
                    : locale === 'zh-CN'
                      ? '本地创作版'
                      : 'Local Studio'}
                </div>
                <div className="otv-subtle" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {accountStatus?.signedIn ? 'OpenDesign Cloud' : locale === 'zh-CN' ? '自配密钥模式' : 'Local Keys'}
                </div>
              </div>
              <ChevronsUpDown size={13} className="otv-subtle" style={{ flexShrink: 0 }} />
            </Button>

            {showUserMenu && (
              <div className="otv-popover otv-user-menu-popover" data-testid="sidebar-user-menu">
                <div className="otv-user-menu-header">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {accountStatus?.signedIn
                        ? accountStatus.displayName || accountStatus.email
                        : locale === 'zh-CN'
                          ? '本地创作版'
                          : 'Local Studio'}
                    </div>
                    <div className="otv-subtle" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {accountStatus?.signedIn ? 'OpenDesign Cloud' : locale === 'zh-CN' ? '开源免费 · 自配密钥' : 'Free · Own Keys'}
                    </div>
                  </div>
                  <span className="otv-member-micro-pill">
                    {accountStatus?.signedIn ? 'Cloud' : 'Free'}
                  </span>
                </div>
                <div className="otv-divider" style={{ margin: '2px 0 4px' }} />
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    toggleTheme();
                  }}
                >
                  {theme === 'dark' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
                  <span>{theme === 'dark' ? t.app.lightMode : t.app.darkMode}</span>
                </Button>
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    openModal('pricing');
                  }}
                >
                  <Gem size={14} style={{ color: 'var(--otv-member-ink)' }} aria-hidden="true" />
                  <span>{t.app.memberCenter}</span>
                </Button>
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
                <div className="otv-divider" style={{ margin: '4px 0' }} />
                {accountStatus?.signedIn ? (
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
                      void loginOpenDesign();
                    }}
                  >
                    <LogIn size={14} aria-hidden="true" />
                    <span>{t.app.signIn}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      <main className="otv-home-main">
        <div className="otv-home-container">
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
