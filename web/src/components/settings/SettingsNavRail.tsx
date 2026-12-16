import { useMemo, useRef, useState } from 'react';
import RiArchiveStackLine from 'open-design-ui/icons/archive-stack-line';
import RiArrowLeftLine from 'open-design-ui/icons/arrow-left-line';
import RiBankCardLine from 'open-design-ui/icons/bank-card-line';
import RiCloseLine from 'open-design-ui/icons/close-line';
import RiComputerLine from 'open-design-ui/icons/computer-line';
import RiCpuLine from 'open-design-ui/icons/cpu-line';
import RiEqualizerLine from 'open-design-ui/icons/equalizer-line';
import RiInformationLine from 'open-design-ui/icons/information-line';
import RiPaletteLine from 'open-design-ui/icons/palette-line';
import RiPlugLine from 'open-design-ui/icons/plug-line';
import RiQuestionLine from 'open-design-ui/icons/question-line';
import RiSearchLine from 'open-design-ui/icons/search-line';
import RiShieldLine from 'open-design-ui/icons/shield-line';
import RiStackLine from 'open-design-ui/icons/stack-line';
import RiUserLine from 'open-design-ui/icons/user-line';
import { Button } from 'open-design-ui/button';
import { Menu } from 'open-design-ui/menu';
import type { SettingsSection } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';

type NavGroupKey = 'personal' | 'modelsConnections' | 'preferences' | 'resources';

interface NavItemDef {
  id: SettingsSection;
  testId?: string;
  icon: typeof RiUserLine;
}

interface NavGroupDef {
  id: NavGroupKey;
  items: NavItemDef[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'personal',
    items: [
      { id: 'account', icon: RiUserLine },
      { id: 'usage', icon: RiBankCardLine },
    ],
  },
  {
    id: 'modelsConnections',
    items: [
      { id: 'providers', testId: 'settings-nav-models', icon: RiArchiveStackLine },
      { id: 'local-h3', testId: 'settings-nav-local-h3', icon: RiCpuLine },
      { id: 'defaults', testId: 'settings-nav-defaults', icon: RiStackLine },
      { id: 'local', testId: 'settings-nav-agents', icon: RiComputerLine },
      { id: 'mcp', testId: 'settings-nav-mcp', icon: RiPlugLine },
    ],
  },
  {
    id: 'preferences',
    items: [
      { id: 'general', icon: RiEqualizerLine },
      { id: 'appearance', icon: RiPaletteLine },
      { id: 'privacy', icon: RiShieldLine },
    ],
  },
  {
    id: 'resources',
    items: [
      { id: 'help', icon: RiQuestionLine },
      { id: 'about', icon: RiInformationLine },
    ],
  },
];

interface SettingsNavRailProps {
  section: SettingsSection;
  onSelectSection: (section: SettingsSection) => void;
  onClose: () => void;
}

export function SettingsNavRail({ section, onSelectSection, onClose }: SettingsNavRailProps) {
  const t = useI18n();
  const [navSearch, setNavSearch] = useState('');
  const navSearchInputRef = useRef<HTMLInputElement | null>(null);

  const filteredGroups = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => {
      const groupTitle = t.settings.nav.groups[g.id].toLowerCase();
      if (groupTitle.includes(q)) return g;
      return {
        ...g,
        items: g.items.filter((item) => {
          const label = t.settings.nav.items[item.id].toLowerCase();
          const keywords = t.settings.nav.keywords[item.id].toLowerCase();
          return label.includes(q) || keywords.includes(q);
        }),
      };
    }).filter((g) => g.items.length > 0);
  }, [navSearch, t]);

  const clearNavSearch = () => {
    setNavSearch('');
    navSearchInputRef.current?.focus();
  };

  return (
    <aside className="otv-sc-nav" aria-label={t.settings.nav.navigationAria}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        style={{ alignSelf: 'flex-start', flexShrink: 0 }}
        icon={<RiArrowLeftLine size={14} aria-hidden="true" />}
        data-testid="settings-go-back"
        aria-label={t.settings.nav.goBack}
        onClick={onClose}
      >
        <span>{t.settings.nav.goBack}</span>
      </Button>

      <div
        className={`otv-sc-search-wrap${navSearch.length > 0 ? ' otv-sc-search-wrap--has-value' : ''}`}
      >
        <RiSearchLine size={13} className="otv-sc-search-icon" aria-hidden="true" />
        <input
          ref={navSearchInputRef}
          type="text"
          className="otv-sc-search-input"
          data-testid="settings-nav-search-input"
          aria-label={t.settings.searchPlaceholder}
          value={navSearch}
          onChange={(e) => setNavSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing && navSearch.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              setNavSearch('');
            }
          }}
          placeholder={t.settings.searchPlaceholder}
        />
        {navSearch.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="otv-sc-search-clear"
            data-testid="settings-nav-search-clear"
            aria-label={t.settings.clearSearch}
            title={t.settings.clearSearch}
            icon={<RiCloseLine size={13} aria-hidden="true" />}
            onClick={clearNavSearch}
          />
        )}
      </div>

      {filteredGroups.length > 0 ? (
        <Menu
          mode="vertical"
          variant="subtle"
          size="md"
          value={section}
          onValueChange={(value) => onSelectSection(value as SettingsSection)}
          aria-label={t.settings.nav.sectionsAria}
        >
          {filteredGroups.map((group) => (
            <Menu.Group key={group.id} label={t.settings.nav.groups[group.id]}>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Menu.Item
                    key={item.id}
                    value={item.id}
                    icon={<Icon size={14} aria-hidden="true" />}
                    data-testid={item.testId ?? `settings-nav-${item.id}`}
                  >
                    {t.settings.nav.items[item.id]}
                  </Menu.Item>
                );
              })}
            </Menu.Group>
          ))}
        </Menu>
      ) : (
        <div className="otv-sc-nav-empty" data-testid="settings-nav-empty">
          <RiSearchLine size={18} className="otv-sc-nav-empty-icon" aria-hidden="true" />
          <div className="otv-sc-nav-empty-status" role="status">
            <div className="otv-sc-nav-empty-title">{t.settings.noMatchingSettings}</div>
            <div className="otv-sc-nav-empty-desc">{t.settings.noMatchingSettingsHint}</div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="settings-nav-empty-clear"
            onClick={clearNavSearch}
          >
            <span>{t.settings.clearSearch}</span>
          </Button>
        </div>
      )}
    </aside>
  );
}
