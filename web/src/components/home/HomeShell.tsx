import { useState } from 'react';
import {
  Award,
  BookOpen,
  Coins,
  Film,
  FolderKanban,
  Gem,
  Home,
  Images,
  LogIn,
  LogOut,
  Moon,
  Plug,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAppStore, useI18n, type HomeTab } from '../../store/useAppStore';
import { AssetsView } from './AssetsView';
import { CommunityView } from './CommunityView';
import { HomeView } from './HomeView';
import { PluginsView } from './PluginsView';
import { ProjectsView } from './ProjectsView';
import { UsageView } from './UsageView';

export function HomeShell({ hostChrome = false }: { hostChrome?: boolean }) {
  const t = useI18n();
  const homeTab = useAppStore((s) => s.homeTab);
  const setHomeTab = useAppStore((s) => s.setHomeTab);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const logoutOpenDesign = useAppStore((s) => s.logoutOpenDesign);
  const openModal = useAppStore((s) => s.openModal);

  const [showUserMenu, setShowUserMenu] = useState(false);

  const mainNav: Array<{ id: HomeTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: t.app.home, icon: Home },
    { id: 'projects', label: t.app.projects, icon: FolderKanban },
    { id: 'assets', label: t.app.assets, icon: Images },
    { id: 'plugins', label: t.app.plugins, icon: Plug },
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
          <div style={{ padding: '6px 10px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="otv-brand-icon">
              <Film size={15} />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.1 }}>OpenTV</div>
              <div className="otv-subtle" style={{ fontSize: 10 }}>Local AI Studio</div>
            </div>
          </div>

          {mainNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`otv-nav-item ${homeTab === item.id ? 'active' : ''}`}
                aria-current={homeTab === item.id ? 'page' : undefined}
                onClick={() => setHomeTab(item.id)}
                data-testid={`nav-${item.id}`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="otv-nav-section-label">{t.app.community}</div>
          {communityNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`otv-nav-item ${homeTab === item.id ? 'active' : ''}`}
                aria-current={homeTab === item.id ? 'page' : undefined}
                onClick={() => setHomeTab(item.id)}
                data-testid={`nav-${item.id}`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="otv-nav-group" style={{ position: 'relative' }}>
          <button
            type="button"
            className={`otv-nav-item ${homeTab === 'usage' ? 'active' : ''}`}
            aria-current={homeTab === 'usage' ? 'page' : undefined}
            onClick={() => setHomeTab('usage')}
            data-testid="nav-usage"
          >
            <Coins size={16} />
            <span>{t.app.creditsCost}</span>
          </button>

          <button
            type="button"
            className="otv-nav-item"
            onClick={() => openModal('pricing')}
          >
            <Gem size={16} />
            <span>{t.app.memberCenter}</span>
          </button>

          <div className="otv-divider" style={{ margin: '6px 0' }} />

          <button
            type="button"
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
          </button>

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
              <button
                type="button"
                className="otv-nav-item"
                onClick={() => {
                  toggleTheme();
                }}
              >
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                <span>{theme === 'dark' ? t.app.lightMode : t.app.darkMode}</span>
              </button>
              <button
                type="button"
                className="otv-nav-item"
                onClick={() => {
                  setShowUserMenu(false);
                  openModal('settings', 'models');
                }}
              >
                <Settings size={14} />
                <span>{t.app.settings}</span>
              </button>
              {accountStatus?.signedIn ? (
                <button
                  type="button"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    void logoutOpenDesign();
                  }}
                >
                  <LogOut size={14} />
                  <span>{t.app.signOut}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowUserMenu(false);
                    void loginOpenDesign();
                  }}
                >
                  <LogIn size={14} />
                  <span>{t.app.signIn}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
      )}

      <main className="otv-home-main" style={hostChrome ? { padding: '18px 20px' } : undefined}>
        <div className="otv-home-container">
          {hostChrome && (homeTab === 'academy' || homeTab === 'featured' || homeTab === 'challenge') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
              {communityNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`otv-btn ${homeTab === item.id ? 'otv-btn-primary' : ''}`}
                    style={{ height: 30, fontSize: 12, padding: '0 12px' }}
                    onClick={() => setHomeTab(item.id)}
                  >
                    <Icon size={13} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {homeTab === 'home' && <HomeView />}
          {homeTab === 'projects' && <ProjectsView />}
          {homeTab === 'assets' && <AssetsView />}
          {homeTab === 'plugins' && <PluginsView />}
          {homeTab === 'usage' && <UsageView />}
          {(homeTab === 'academy' || homeTab === 'featured' || homeTab === 'challenge') && (
            <CommunityView mode={homeTab} />
          )}
        </div>
      </main>
    </div>
  );
}
