import { useCallback, useRef, useState } from 'react';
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
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAppStore, useI18n, type HomeTab } from '../../store/useAppStore';
import { useDismissable } from '../../utils/useDismissable';
import { AssetsView } from './AssetsView';
import { CommunityView } from './CommunityView';
import { HomeView } from './HomeView';
import { PluginsView } from './PluginsView';
import { ProjectsView } from './ProjectsView';
import { UsageView } from './UsageView';

export function HomeShell() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const homeTab = useAppStore((s) => s.homeTab);
  const setHomeTab = useAppStore((s) => s.setHomeTab);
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
      <aside className="otv-home-sidebar">
        <div className="otv-sidebar-scroll">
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
                <Icon size={15} strokeWidth={1.7} />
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
                <Icon size={15} strokeWidth={1.7} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="otv-sidebar-footer">
          <button
            type="button"
            className={`otv-nav-item ${homeTab === 'usage' ? 'active' : ''}`}
            aria-current={homeTab === 'usage' ? 'page' : undefined}
            onClick={() => setHomeTab('usage')}
            data-testid="nav-usage"
          >
            <Coins size={15} strokeWidth={1.7} />
            <span>{t.app.creditsCost}</span>
          </button>

          <button
            type="button"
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
          </button>

          <div className="otv-divider" style={{ margin: '6px 0' }} />

          <div ref={userMenuRef} className="otv-user-menu-anchor">
            <button
              type="button"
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
            </button>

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
                    openModal('pricing');
                  }}
                >
                  <Gem size={14} style={{ color: 'var(--otv-member-ink)' }} />
                  <span>{t.app.memberCenter}</span>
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
                <div className="otv-divider" style={{ margin: '4px 0' }} />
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
        </div>
      </aside>

      <main className="otv-home-main">
        <div className="otv-home-container">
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

      <button
        type="button"
        className="otv-home-help-fab"
        title={t.app.help}
        aria-label={t.app.help}
        onClick={() => openModal('help')}
      >
        <HelpCircle size={16} strokeWidth={1.7} />
      </button>
    </div>
  );
}
