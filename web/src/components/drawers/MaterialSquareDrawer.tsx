import React, { useMemo, useState } from 'react';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from 'open-design-ui/tabs';
import { MATERIAL_CATEGORY_TABS, OFFICIAL_MATERIAL_PRESETS } from '@shared/material-presets';
import type { MaterialCategory, MaterialPreset, NodeStylePresets } from '@shared/types';
import { MaterialVisualPreview, getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useAppStore } from '@/store/useAppStore';
import { OPENTV_PRESET_MIME } from '@/utils/canvasDrop';
import { FloatingDrawerShell } from './FloatingDrawerShell';

export const MaterialSquareDrawer: React.FC = () => {
  const locale = useAppStore((s) => s.locale);
  const userPresets = useAppStore((s) => s.userPresets);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const addNode = useAppStore((s) => s.addNode);
  const updateNode = useAppStore((s) => s.updateNode);
  const addUserPreset = useAppStore((s) => s.addUserPreset);
  const deleteUserPreset = useAppStore((s) => s.deleteUserPreset);
  const pushToast = useAppStore((s) => s.pushToast);

  const [category, setCategory] = useState<MaterialCategory>('character');
  const [sourceFilter, setSourceFilter] = useState<'official' | 'user'>('official');
  const [creatingChar, setCreatingChar] = useState(false);

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAppearance, setNewAppearance] = useState('');
  const [newWardrobe, setNewWardrobe] = useState('');
  const [newVoice, setNewVoice] = useState('');

  const isZh = locale === 'zh-CN';
  const selectedNode = canvas?.nodes.find((n) => n.id === selectedNodeId);

  const presets = useMemo(() => {
    const base = sourceFilter === 'official' ? OFFICIAL_MATERIAL_PRESETS : userPresets;
    return base.filter((p) => p.category === category);
  }, [sourceFilter, userPresets, category]);

  const applyPreset = (preset: MaterialPreset) => {
    if (selectedNode) {
      const currentPresets: NodeStylePresets = { ...(selectedNode.data.presets ?? {}) };
      if (preset.category === 'style') currentPresets.styleId = preset.id;
      else if (preset.category === 'palette') currentPresets.paletteId = preset.id;
      else if (preset.category === 'composition') currentPresets.compositionId = preset.id;
      else if (preset.category === 'rhythm') currentPresets.rhythmId = preset.id;
      else if (preset.category === 'camera') currentPresets.cameraId = preset.id;
      else if (preset.category === 'character') {
        const ids = currentPresets.characterIds ?? [];
        if (!ids.includes(preset.id)) currentPresets.characterIds = [...ids, preset.id];
      }

      const prevPrompt = (selectedNode.data.prompt ?? '').trim();
      const nextPrompt = prevPrompt
        ? prevPrompt.includes(preset.promptSnippet)
          ? prevPrompt
          : `${prevPrompt}, ${preset.promptSnippet}`
        : preset.promptSnippet;

      updateNode(selectedNode.id, {
        presets: currentPresets,
        prompt: nextPrompt,
        ...(preset.aspectHint ? { aspectRatio: preset.aspectHint } : {}),
      }, true, true);
      pushToast(
        isZh
          ? `已将「${preset.name}」应用到 ${selectedNode.data.label}`
          : `Applied "${preset.nameEn}" to ${selectedNode.data.label}`,
        'success',
      );
      return;
    }

    const targetType = preset.category === 'character' ? 'image' : 'text';
    addNode(targetType, {
      data: {
        label: preset.category === 'character' ? `${isZh ? '角色' : 'Character'}: ${preset.name}` : preset.name,
        prompt: preset.promptSnippet,
        aspectRatio: preset.aspectHint ?? '9:16',
        presets: {
          ...(preset.category === 'character' ? { characterIds: [preset.id] } : {}),
          ...(preset.category === 'style' ? { styleId: preset.id } : {}),
          ...(preset.category === 'palette' ? { paletteId: preset.id } : {}),
          ...(preset.category === 'composition' ? { compositionId: preset.id } : {}),
          ...(preset.category === 'rhythm' ? { rhythmId: preset.id } : {}),
          ...(preset.category === 'camera' ? { cameraId: preset.id } : {}),
        },
      },
    });
    pushToast(
      isZh ? `已在画布创建「${preset.name}」参考节点` : `Created reference node for "${preset.nameEn}"`,
      'success',
    );
  };

  const handleCreatePreset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const promptSnippet = [newAppearance.trim(), newWardrobe.trim(), newDesc.trim()].filter(Boolean).join(', ');
    addUserPreset({
      category,
      name: newName.trim(),
      nameEn: newName.trim(),
      description: newDesc.trim() || (isZh ? '自定义创作预设' : 'Custom creative preset'),
      promptSnippet: promptSnippet || newName.trim(),
      tags: [isZh ? '我的预设' : 'Custom'],
      aspectHint: '9:16',
      ...(category === 'character'
        ? {
            characterSheet: {
              appearance: newAppearance.trim() || newName.trim(),
              wardrobe: newWardrobe.trim() || 'Default outfit',
              voiceStyle: newVoice.trim() || undefined,
            },
          }
        : {}),
    });
    setNewName('');
    setNewDesc('');
    setNewAppearance('');
    setNewWardrobe('');
    setNewVoice('');
    setCreatingChar(false);
    setSourceFilter('user');
    pushToast(isZh ? '已保存到我的预设' : 'Saved to My Presets', 'success');
  };

  return (
    <FloatingDrawerShell
      ariaLabel={isZh ? '素材广场' : 'Material Square'}
      title={isZh ? '素材广场' : 'Material Square'}
      expandable
    >
      <Tabs
        variant="line"
        size="sm"
        value={category}
        onValueChange={(value) => setCategory(value as MaterialCategory)}
      >
        <TabsList scrollable aria-label={isZh ? '素材分类' : 'Material categories'}>
          <TabsIndicator />
          {MATERIAL_CATEGORY_TABS.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              icon={getMaterialCategoryIcon(tab.id, 14)}
            >
              {isZh ? tab.label : tab.labelEn}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="otv-drawer-row-between">
        <Tabs
          variant="pill"
          size="sm"
          value={sourceFilter}
          onValueChange={(value) => setSourceFilter(value as 'user' | 'official')}
          className="flex-1 min-w-0"
        >
          <TabsList className="w-full" aria-label={isZh ? '预设来源' : 'Preset source'}>
            <TabsIndicator />
            <TabsTrigger value="user" className="flex-1">
              {isZh ? '我的' : 'Mine'} ({userPresets.filter((p) => p.category === category).length})
            </TabsTrigger>
            <TabsTrigger value="official" className="flex-1">
              {isZh ? '官方预设' : 'Official'}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Button
          type="button"
          variant="primary"
          size="sm"
          icon={
            category === 'character' ? (
              <UserPlus size={13} aria-hidden="true" />
            ) : (
              <Plus size={13} aria-hidden="true" />
            )
          }
          onClick={() => setCreatingChar((v) => !v)}
        >
          <span>{category === 'character' ? (isZh ? '创建角色' : 'New Role') : isZh ? '新建' : 'New'}</span>
        </Button>
      </div>

      {creatingChar && (
        <form onSubmit={handleCreatePreset} className="otv-card otv-card-pad otv-material-form">
          <div className="otv-material-form-title">
            {category === 'character'
              ? isZh
                ? '新建角色设定卡'
                : 'Create Character Sheet'
              : isZh
                ? '新建自定义预设'
                : 'Create Custom Preset'}
          </div>
          <input
            className="otv-input"
            placeholder={isZh ? '名称（如：沈清 · 赛博剑客）' : 'Preset name'}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          {category === 'character' && (
            <>
              <input
                className="otv-input"
                placeholder={isZh ? '外貌特征（英文/中文提示词）' : 'Appearance prompt'}
                value={newAppearance}
                onChange={(e) => setNewAppearance(e.target.value)}
              />
              <input
                className="otv-input"
                placeholder={isZh ? '服装道具（如：玄黑金纹风衣）' : 'Wardrobe details'}
                value={newWardrobe}
                onChange={(e) => setNewWardrobe(e.target.value)}
              />
              <input
                className="otv-input"
                placeholder={isZh ? '音色风格（可选）' : 'Voice style (optional)'}
                value={newVoice}
                onChange={(e) => setNewVoice(e.target.value)}
              />
            </>
          )}
          <textarea
            className="otv-textarea"
            rows={2}
            placeholder={isZh ? '描述与补充提示词...' : 'Description & prompt snippet...'}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />
          <div className="otv-drawer-row-end">
            <Button type="button" variant="ghost" size="xs" onClick={() => setCreatingChar(false)}>
              {isZh ? '取消' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="xs">
              {isZh ? '保存' : 'Save'}
            </Button>
          </div>
        </form>
      )}

      <div className="otv-subtle otv-drawer-hint">
        {selectedNode
          ? isZh
            ? `点击卡片将直接应用到当前选中节点：${selectedNode.data.label}`
            : `Click any card to apply to selected node: ${selectedNode.data.label}`
          : isZh
            ? '未选中节点时，点击卡片将在画布新建参考节点'
            : 'No node selected: clicking a card creates a new reference node'}
      </div>

      {presets.length === 0 ? (
        <div className="otv-muted otv-drawer-empty">
          {isZh ? '该分类暂无自定义预设，点击上方按钮创建一个。' : 'No custom presets here yet.'}
        </div>
      ) : (
        <div className="otv-material-grid">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className="otv-material-card"
              role="button"
              tabIndex={0}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(OPENTV_PRESET_MIME, JSON.stringify(preset));
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => applyPreset(preset)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  applyPreset(preset);
                }
              }}
            >
              <div className="otv-material-card-visual">
                <MaterialVisualPreview preset={preset} category={category} variant="card" />
                {preset.source === 'user' && (
                  <div className="otv-material-card-actions">
                    <IconButton
                      type="button"
                      variant="secondary"
                      size="xs"
                      aria-label={isZh ? '删除预设' : 'Delete preset'}
                      icon={<Trash2 size={12} aria-hidden="true" />}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteUserPreset(preset.id);
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="otv-material-card-body">
                <span className="otv-material-card-title" title={isZh ? preset.name : preset.nameEn}>
                  {isZh ? preset.name : preset.nameEn}
                </span>
                <span className="otv-material-card-desc">
                  {preset.characterSheet ? preset.characterSheet.wardrobe : preset.description}
                </span>
                <div className="otv-material-card-tags">
                  {preset.tags.slice(0, 2).map((tag) => (
                    <span key={tag} className="otv-badge otv-drawer-badge-sm">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </FloatingDrawerShell>
  );
};
