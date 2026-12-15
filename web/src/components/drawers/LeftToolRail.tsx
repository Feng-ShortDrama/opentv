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
    { id: 'nodes', label: isZh ? '节点列表' : 'Nodes', icon: <ListTree size={17} /> },
    { id: 'materials', label: isZh ? '素材广场' : 'Materials', icon: <Palette size={17} /> },
    { id: 'assets', label: isZh ? '资产库' : 'Assets', icon: <FolderOpen size={17} /> },
    { id: 'add', label: isZh ? '添加节点' : 'Add', icon: <PlusSquare size={17} /> },
    { id: 'tools', label: isZh ? '全部功能' : 'Tools', icon: <LayoutGrid size={17} /> },
  ];

  return (
    <>
      <nav className="otv-rail" aria-label={isZh ? '画布工具栏' : 'Canvas Tools'}>
        <div className="otv-rail-group">
          {topItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`otv-rail-btn ${activeDrawer === item.id ? 'active' : ''}`}
              onClick={() => toggleDrawer(item.id)}
              title={item.label}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <button
            type="button"
            className="otv-rail-btn"
            onClick={() => openModal('sculta-3d')}
            title={isZh ? 'Sculta 3D 建模与机位抓帧' : 'Sculta 3D Studio'}
            data-testid="rail-sculta-3d-btn"
          >
            <Box size={17} />
            <span>{isZh ? '3D 建模' : '3D'}</span>
          </button>
        </div>

        <div className="otv-rail-group">
          <button
            type="button"
            className="otv-rail-btn otv-rail-icon-only"
            title={isZh ? '设置' : 'Settings'}
            aria-label={isZh ? '设置' : 'Settings'}
            onClick={() => openModal('settings', 'general')}
          >
            <Settings size={17} />
          </button>
          <button
            type="button"
            className="otv-rail-btn otv-rail-icon-only"
            title={isZh ? '快捷键' : 'Shortcuts'}
            aria-label={isZh ? '快捷键' : 'Shortcuts'}
            onClick={() => openModal('shortcuts')}
          >
            <Keyboard size={17} />
          </button>
          <button
            type="button"
            className="otv-rail-btn otv-rail-icon-only"
            title={isZh ? '帮助' : 'Help'}
            aria-label={isZh ? '帮助' : 'Help'}
            onClick={() => openModal('help')}
          >
            <HelpCircle size={17} />
          </button>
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
