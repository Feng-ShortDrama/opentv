import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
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
import { isHostChromeMode } from '../../utils/hostChrome';
import { LazyBoundary } from '../common/RouteBoundary';

export function HomeShell({ hostChrome: hostChromeProp }: { hostChrome?: boolean } = {}) {
  const hostChrome = hostChromeProp ?? isHostChromeMode();
  const t = useI18n();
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
      {!hostChrome && (
      <aside className="otv-home-sidebar">
        <div className="otv-nav-group">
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

        <div ref={userMenuRef} className="otv-nav-group" style={{ position: 'relative' }}>
          <NavLink
            to={homeTabToPath('usage')}
            className={({ isActive }) => `otv-nav-item ${isActive ? 'active' : ''}`}
            data-testid="nav-usage"
          >
            <Coins size={15} strokeWidth={1.7} style={{ color: 'var(--otv-cyan)' }} />
            <span>{t.app.creditsCost}</span>
          </NavLink>

          <Button
            type="button"
            variant="plain"
            className="otv-nav-item"
            onClick={() => openModal('pricing')}
          >
            <Gem size={15} strokeWidth={1.7} style={{ color: 'var(--otv-cyan)' }} aria-hidden="true" />
            <span>{t.app.memberCenter}</span>
          </Button>

          <div className="otv-divider" style={{ margin: '6px 0' }} />

          <Button
            type="button"
            variant="plain"
            className="otv-nav-item"
            style={{ height: 42 }}
            onClick={() => setShowUserMenu((v) => !v)}
            data-testid="sidebar-user-btn"
          >
            <span className="otv-avatar">{avatarInitial}</span>
            <div style={{ minWidth: 0, textAlign: 'left' }}>
              <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {accountStatus?.signedIn
                  ? accountStatus.displayName || accountStatus.email
                  : t.app.byokMode}
              </div>
              <div className="otv-subtle" style={{ fontSize: 11 }}>
                {accountStatus?.signedIn ? 'OpenDesign Cloud' : 'AtlasCloud / Local'}
              </div>
            </div>
          </Button>

          {showUserMenu && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                bottom: 48,
                left: 0,
                width: 220,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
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
                  openModal('settings', 'models');
                }}
              >
                <Settings size={14} aria-hidden="true" />
                <span>{t.app.settings}</span>
              </Button>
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
      </aside>
      )}

      <main className="otv-home-main" style={hostChrome ? { padding: '18px 20px' } : undefined}>
        <div className="otv-home-container">
          {hostChrome && (matchedTab === 'academy' || matchedTab === 'featured' || matchedTab === 'challenge') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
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
