import React from 'react';
import {
  Box,
  FolderOpen,
  HelpCircle,
  Keyboard,
  LayoutGrid,
  ListTree,
  Palette,
  PlusSquare,
  Settings,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
import { useAppStore, type DrawerKind } from '@/store/useAppStore';
import { AddNodeDrawer } from './AddNodeDrawer';
import { AllToolsDrawer } from './AllToolsDrawer';
import { AssetLibraryDrawer } from './AssetLibraryDrawer';
import { MaterialSquareDrawer } from './MaterialSquareDrawer';
import { NodeListDrawer } from './NodeListDrawer';
import '../canvas/workspace-panels.css';

export { NodeListDrawer, MaterialSquareDrawer, AssetLibraryDrawer, AddNodeDrawer, AllToolsDrawer };

export const LeftToolRail: React.FC = () => {
  const locale = useAppStore((s) => s.locale);
  const activeDrawer = useAppStore((s) => s.activeDrawer);
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const openModal = useAppStore((s) => s.openModal);
  const isZh = locale === 'zh-CN';

  const topItems: Array<{ id: Exclude<DrawerKind, null>; label: string; icon: React.ReactNode }> = [
    { id: 'nodes', label: isZh ? '节点列表' : 'Nodes', icon: <ListTree size={16} strokeWidth={1.6} /> },
    { id: 'materials', label: isZh ? '素材广场' : 'Materials', icon: <Palette size={16} strokeWidth={1.6} /> },
    { id: 'assets', label: isZh ? '资产库' : 'Assets', icon: <FolderOpen size={16} strokeWidth={1.6} /> },
    { id: 'add', label: isZh ? '添加节点' : 'Add', icon: <PlusSquare size={16} strokeWidth={1.6} /> },
    { id: 'tools', label: isZh ? '全部功能' : 'Tools', icon: <LayoutGrid size={16} strokeWidth={1.6} /> },
  ];

  return (
    <>
      <nav className="otv-rail" aria-label={isZh ? '画布工具栏' : 'Canvas Tools'}>
        <div className="otv-rail-group">
          {topItems.map((item) => (
            <Button
              key={item.id}
              type="button"
              variant="plain"
              className={cn('otv-rail-btn', activeDrawer === item.id && 'active')}
              onClick={() => toggleDrawer(item.id)}
              title={item.label}
              aria-label={item.label}
            >
              {item.icon}
              <span>{item.label}</span>
            </Button>
          ))}
          <Button
            type="button"
            variant="plain"
            className="otv-rail-btn"
            onClick={() => openModal('sculta-3d')}
            title={isZh ? 'Sculta 3D 建模与机位抓帧' : 'Sculta 3D Studio'}
            aria-label={isZh ? '3D 建模' : '3D'}
            data-testid="rail-sculta-3d-btn"
          >
            <Box size={17} aria-hidden="true" />
            <span>{isZh ? '3D 建模' : '3D'}</span>
          </Button>
        </div>

        <div className="otv-rail-group">
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '设置' : 'Settings'}
            aria-label={isZh ? '设置' : 'Settings'}
            icon={<Settings size={16} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => openModal('settings', 'general')}
            data-testid="rail-settings-btn"
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '快捷键' : 'Shortcuts'}
            aria-label={isZh ? '快捷键' : 'Shortcuts'}
            icon={<Keyboard size={16} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => openModal('shortcuts')}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            title={isZh ? '帮助' : 'Help'}
            aria-label={isZh ? '帮助' : 'Help'}
            icon={<HelpCircle size={16} strokeWidth={1.6} aria-hidden="true" />}
            onClick={() => openModal('help')}
          />
        </div>
      </nav>

      {activeDrawer === 'nodes' && <NodeListDrawer />}
      {activeDrawer === 'materials' && <MaterialSquareDrawer />}
      {activeDrawer === 'assets' && <AssetLibraryDrawer />}
      {activeDrawer === 'add' && <AddNodeDrawer />}
      {activeDrawer === 'tools' && <AllToolsDrawer />}
    </>
  );
};
