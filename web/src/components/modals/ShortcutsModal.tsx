import { Keyboard, X } from 'lucide-react';
import { IconButton } from 'open-design-ui/icon-button';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { detectClientPlatform, getModKeyLabel } from '../../utils/canvasInput';

export function ShortcutsModal() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const closeModal = useAppStore((s) => s.closeModal);

  const platform = detectClientPlatform();
  const mod = getModKeyLabel(platform);
  const isZh = locale === 'zh-CN';

  const items = [
    {
      key: isZh ? '双指滑动 (触控板)' : '2-Finger Scroll',
      desc: isZh ? '触控板自由上下左右平移画布' : 'Pan canvas freely on Mac / Win trackpad',
    },
    {
      key: `${isZh ? '双指捏合' : 'Pinch'} / ${mod} + Scroll`,
      desc: isZh ? '以光标为中心平滑缩放画布' : 'Zoom canvas around cursor',
    },
    {
      key: 'Shift + Scroll',
      desc: isZh ? '鼠标滚轮水平平移画布' : 'Horizontal canvas pan with mouse wheel',
    },
    {
      key: 'Space + Drag / Mid-Click',
      desc: isZh ? '任意工具下临时抓手平移画布' : 'Temporary hand pan in any tool mode',
    },
    { key: 'V / H', desc: isZh ? '切换选择指针 / 抓手平移工具' : 'Switch Select / Hand tool' },
    { key: `${mod} + 0 / 1 / +/-`, desc: isZh ? '适应画面 / 100% / 放大缩小' : 'Fit view / 100% / Zoom in & out' },
    { key: `${mod} + Z / Shift+Z`, desc: isZh ? '撤销 / 重做画布修改' : 'Undo / Redo canvas changes' },
    { key: `${mod} + D`, desc: isZh ? '复制选中节点' : 'Duplicate selected node' },
    { key: isZh ? '双击画布' : 'Double-Click Canvas', desc: isZh ? '在光标处快速创建节点 (支持 1–7 / ↑↓)' : 'Create node at cursor (1–7 / ↑↓)' },
    { key: isZh ? '拖线 / 点击 +' : 'Drag Wire / Click +', desc: isZh ? '从节点右端拉线到空白处自动连线建节点' : 'Drag + handle to empty space to spawn & connect' },
    { key: isZh ? '双击节点元素' : 'Double-Click Node', desc: isZh ? '双击标题重命名 / 双击画面预览 / 双击空体写提示词' : 'Rename title / preview media / focus prompt' },
    { key: isZh ? '双击连线' : 'Double-Click Edge', desc: isZh ? '快速断开节点连线' : 'Disconnect wire between nodes' },
    { key: isZh ? '右键菜单' : 'Right-Click', desc: isZh ? '画布整理或节点快捷操作菜单' : 'Canvas or node quick context menu' },
    { key: 'Delete / Backspace', desc: isZh ? '删除选中节点或连线' : 'Delete selected node or edge' },
    { key: `${mod} + Enter`, desc: isZh ? '生成当前节点 / 发送 Agent 指令' : 'Run selected node / Send Agent prompt' },
    { key: '@', desc: isZh ? '在提示词或 Agent 输入框唤起 @ 引用补全' : 'Open @model / @node / @asset autocomplete' },
  ];

  return (
    <div className="otv-modal-backdrop" onClick={closeModal}>
      <div className="otv-modal otv-modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="otv-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} />
            <h2 className="otv-modal-title">{t.modals.shortcutsTitle}</h2>
          </div>
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            aria-label={isZh ? '关闭' : 'Close'}
            icon={<X size={16} aria-hidden="true" />}
            onClick={closeModal}
          />
        </div>
        <div className="otv-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((item) => (
            <div
              key={item.key}
              className="otv-form-row"
              style={{
                padding: '8px 12px',
                borderRadius: 'var(--otv-radius-sm)',
                background: 'var(--otv-surface-2)',
              }}
            >
              <span style={{ fontSize: 12 }}>{item.desc}</span>
              <span className="otv-badge" style={{ fontFamily: 'var(--otv-font-mono)' }}>{item.key}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
